-- ============================================================================
-- 틈뷰 (TeumView) 초기 데이터베이스 마이그레이션 (0001_init.sql)
-- 포함 내용:
--   1. 테이블 & 제약조건 (clinics, treatments, discounts, slots, admins)
--   2. 인덱스
--   3. 보조 함수 (is_admin, 금지어 검사, updated_at)
--   4. 보안/무결성 트리거 (상태 보호, 재승인 대기 자동 전환, 정가/할인가 검증, 금지어 차단)
--   5. Row Level Security (RLS) 활성화 및 정책
--   6. anon / authenticated 역할 GRANT 명시
-- ============================================================================

-- 0. 확장 모듈 (UUID 생성용)
create extension if not exists pgcrypto;

-- ============================================================================
-- 1. 테이블 생성
-- ============================================================================

-- 관리자 목록 (앱에서 추가/수정/삭제 불가. 첫 관리자는 SQL Editor에서 직접 등록)
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 병원 정보 (1계정 = 1병원)
create table if not exists public.clinics (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  address text not null check (btrim(address) <> ''),
  district text not null check (btrim(district) <> ''),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  phone text not null check (btrim(phone) <> ''),
  booking_url text not null check (booking_url ~ '^https://[^[:space:]]+$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clinics_reject_reason_check check (
    status <> 'rejected' or (reject_reason is not null and btrim(reject_reason) <> '')
  )
);

-- 시술 정보
create table if not exists public.treatments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  category text not null check (btrim(category) <> ''),
  duration_min integer not null check (duration_min > 0),
  price integer not null check (price > 0),
  caution text not null check (btrim(caution) <> ''),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint treatments_clinic_id_id_unique unique (clinic_id, id),
  constraint treatments_reject_reason_check check (
    status <> 'rejected' or (reject_reason is not null and btrim(reject_reason) <> '')
  )
);

-- 할인 설정 (선택 항목, 등록 시 모든 필드 필수)
create table if not exists public.discounts (
  id uuid primary key default gen_random_uuid(),
  treatment_id uuid not null references public.treatments(id) on delete cascade,
  discount_price integer not null check (discount_price > 0),
  target text not null check (btrim(target) <> ''),
  start_date date not null,
  end_date date not null,
  -- 요일 배열: 월=1, 화=2, 수=3, 목=4, 금=5, 토=6, 일=7 (Asia/Seoul 기준)
  weekdays smallint[] not null,
  start_time time not null,
  end_time time not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint discounts_date_range_check check (end_date >= start_date),
  constraint discounts_time_range_check check (end_time > start_time),
  constraint discounts_weekdays_check check (
    coalesce(array_length(weekdays, 1), 0) >= 1
    and weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]
  ),
  constraint discounts_reject_reason_check check (
    status <> 'rejected' or (reject_reason is not null and btrim(reject_reason) <> '')
  )
);

-- 빈 시간 슬롯
-- 복합 FK(clinic_id, treatment_id) -> treatments(clinic_id, id)로
-- 다른 병원의 시술 ID를 연결하는 것을 DB에서 원천 차단합니다.
create table if not exists public.slots (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  treatment_id uuid not null,
  starts_at timestamptz not null,
  is_open boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint slots_clinic_treatment_fk
    foreign key (clinic_id, treatment_id)
    references public.treatments(clinic_id, id)
    on delete cascade,
  constraint slots_unique_time unique (clinic_id, treatment_id, starts_at)
);

-- ============================================================================
-- 2. 검색 성능용 인덱스
-- ============================================================================

create index if not exists idx_clinics_status_district
  on public.clinics (status, district);

create index if not exists idx_treatments_clinic_status_category
  on public.treatments (clinic_id, status, category);

create index if not exists idx_discounts_treatment_status_dates
  on public.discounts (treatment_id, status, start_date, end_date);

create index if not exists idx_slots_open_starts_at
  on public.slots (starts_at)
  where is_open = true;

create index if not exists idx_slots_clinic_starts_at
  on public.slots (clinic_id, starts_at);

create index if not exists idx_slots_treatment_id
  on public.slots (treatment_id);

-- ============================================================================
-- 3. 보조 함수
-- ============================================================================

-- 현재 로그인 사용자가 관리자인지 확인 (RLS 무한 재귀 방지를 위해 SECURITY DEFINER)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admins
    where user_id = auth.uid()
  );
$$;

-- updated_at 자동 갱신
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 의료법 관련 금지어 검사 (공백/대소문자 우회 방지)
create or replace function public.assert_no_prohibited_words(
  p_field_label text,
  p_value text
)
returns void
language plpgsql
immutable
as $$
declare
  v_normalized text;
  v_word text;
  v_prohibited constant text[] := array[
    '선착순',
    '마감임박',
    '파격',
    '최저가',
    '1위',
    '최고',
    '보장',
    '부작용없음'
  ];
begin
  v_normalized := regexp_replace(lower(coalesce(p_value, '')), '\s+', '', 'g');

  foreach v_word in array v_prohibited loop
    if position(v_word in v_normalized) > 0 then
      raise exception '% 항목에 사용할 수 없는 표현("%")이 포함되어 있습니다. 의료법 기준에 맞게 수정해 주세요.',
        p_field_label, v_word
        using errcode = '22023';
    end if;
  end loop;
end;
$$;

-- ============================================================================
-- 4. 보안 및 무결성 트리거 (SECURITY INVOKER로 실행하여 current_user 위조 불가)
-- ============================================================================

-- 4-1. clinics 쓰기 보호 트리거
create or replace function public.guard_clinic_write()
returns trigger
language plpgsql
as $$
declare
  v_is_privileged boolean;
begin
  v_is_privileged := (current_user in ('postgres', 'supabase_admin') or public.is_admin());

  perform public.assert_no_prohibited_words('병원명', new.name);
  perform public.assert_no_prohibited_words('주소', new.address);

  if tg_op = 'INSERT' then
    if not v_is_privileged then
      if auth.uid() is null then
        raise exception '로그인이 필요합니다.' using errcode = '42501';
      end if;
      -- 본인 소유로 강제 지정
      new.owner_id := auth.uid();

      if new.status <> 'pending' then
        raise exception '승인 상태(status)는 관리자만 설정할 수 있습니다.' using errcode = '42501';
      end if;
      if new.reject_reason is not null then
        raise exception '반려 사유(reject_reason)는 관리자만 설정할 수 있습니다.' using errcode = '42501';
      end if;
    end if;

    if new.status = 'approved' then
      new.reject_reason := null;
    end if;
    return new;
  end if;

  -- UPDATE
  if not v_is_privileged then
    if new.owner_id is distinct from old.owner_id then
      raise exception '병원 소유자(owner_id)는 변경할 수 없습니다.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      raise exception '승인 상태(status)는 관리자만 변경할 수 있습니다.' using errcode = '42501';
    end if;
    if new.reject_reason is distinct from old.reject_reason then
      raise exception '반려 사유(reject_reason)는 관리자만 변경할 수 있습니다.' using errcode = '42501';
    end if;

    -- 승인(또는 반려)된 병원 내용을 수정하면 자동으로 pending으로 복귀
    if old.status in ('approved', 'rejected') and (
      new.name is distinct from old.name
      or new.address is distinct from old.address
      or new.district is distinct from old.district
      or new.lat is distinct from old.lat
      or new.lng is distinct from old.lng
      or new.phone is distinct from old.phone
      or new.booking_url is distinct from old.booking_url
    ) then
      new.status := 'pending';
      new.reject_reason := null;
    end if;
  else
    if new.status = 'approved' then
      new.reject_reason := null;
    end if;
  end if;

  return new;
end;
$$;

-- 4-2. treatments 쓰기 보호 트리거
create or replace function public.guard_treatment_write()
returns trigger
language plpgsql
as $$
declare
  v_is_privileged boolean;
begin
  v_is_privileged := (current_user in ('postgres', 'supabase_admin') or public.is_admin());

  perform public.assert_no_prohibited_words('시술명', new.name);
  perform public.assert_no_prohibited_words('부작용·주의사항', new.caution);

  if tg_op = 'INSERT' then
    if not v_is_privileged then
      if new.status <> 'pending' then
        raise exception '승인 상태(status)는 관리자만 설정할 수 있습니다.' using errcode = '42501';
      end if;
      if new.reject_reason is not null then
        raise exception '반려 사유(reject_reason)는 관리자만 설정할 수 있습니다.' using errcode = '42501';
      end if;
    end if;

    if new.status = 'approved' then
      new.reject_reason := null;
    end if;
    return new;
  end if;

  -- UPDATE
  if not v_is_privileged then
    if new.clinic_id is distinct from old.clinic_id then
      raise exception '소속 병원(clinic_id)은 변경할 수 없습니다.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      raise exception '승인 상태(status)는 관리자만 변경할 수 있습니다.' using errcode = '42501';
    end if;
    if new.reject_reason is distinct from old.reject_reason then
      raise exception '반려 사유(reject_reason)는 관리자만 변경할 수 있습니다.' using errcode = '42501';
    end if;

    -- 승인(또는 반려)된 시술 내용을 수정하면 자동으로 pending으로 복귀
    if old.status in ('approved', 'rejected') and (
      new.name is distinct from old.name
      or new.category is distinct from old.category
      or new.duration_min is distinct from old.duration_min
      or new.price is distinct from old.price
      or new.caution is distinct from old.caution
    ) then
      new.status := 'pending';
      new.reject_reason := null;
    end if;
  else
    if new.status = 'approved' then
      new.reject_reason := null;
    end if;
  end if;

  -- 정가를 기존 할인가 이하로 낮추지 못하도록 방지
  if new.price is distinct from old.price then
    if exists (
      select 1
      from public.discounts d
      where d.treatment_id = new.id
        and d.discount_price >= new.price
    ) then
      raise exception '기존 할인 가격보다 정가를 낮거나 같게 수정할 수 없습니다. 먼저 할인가를 수정하거나 삭제해 주세요.'
        using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

-- 4-3. discounts 쓰기 보호 트리거
create or replace function public.guard_discount_write()
returns trigger
language plpgsql
as $$
declare
  v_is_privileged boolean;
  v_treatment_price integer;
begin
  v_is_privileged := (current_user in ('postgres', 'supabase_admin') or public.is_admin());

  perform public.assert_no_prohibited_words('할인 대상', new.target);

  select price
    into v_treatment_price
  from public.treatments
  where id = new.treatment_id;

  if v_treatment_price is null then
    raise exception '대상 시술을 찾을 수 없습니다.' using errcode = '23503';
  end if;

  if new.discount_price >= v_treatment_price then
    raise exception '할인가(%원)는 시술 정가(%원)보다 작아야 합니다.',
      new.discount_price, v_treatment_price
      using errcode = '22023';
  end if;

  if tg_op = 'INSERT' then
    if not v_is_privileged then
      if new.status <> 'pending' then
        raise exception '승인 상태(status)는 관리자만 설정할 수 있습니다.' using errcode = '42501';
      end if;
      if new.reject_reason is not null then
        raise exception '반려 사유(reject_reason)는 관리자만 설정할 수 있습니다.' using errcode = '42501';
      end if;
    end if;

    if new.status = 'approved' then
      new.reject_reason := null;
    end if;
    return new;
  end if;

  -- UPDATE
  if not v_is_privileged then
    if new.treatment_id is distinct from old.treatment_id then
      raise exception '대상 시술(treatment_id)은 변경할 수 없습니다.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      raise exception '승인 상태(status)는 관리자만 변경할 수 있습니다.' using errcode = '42501';
    end if;
    if new.reject_reason is distinct from old.reject_reason then
      raise exception '반려 사유(reject_reason)는 관리자만 변경할 수 있습니다.' using errcode = '42501';
    end if;

    -- 승인(또는 반려)된 할인 내용을 수정하면 자동으로 pending으로 복귀
    if old.status in ('approved', 'rejected') and (
      new.discount_price is distinct from old.discount_price
      or new.target is distinct from old.target
      or new.start_date is distinct from old.start_date
      or new.end_date is distinct from old.end_date
      or new.weekdays is distinct from old.weekdays
      or new.start_time is distinct from old.start_time
      or new.end_time is distinct from old.end_time
    ) then
      new.status := 'pending';
      new.reject_reason := null;
    end if;
  else
    if new.status = 'approved' then
      new.reject_reason := null;
    end if;
  end if;

  return new;
end;
$$;

-- 트리거 연결 (재실행 안전)
drop trigger if exists trg_clinics_updated_at on public.clinics;
create trigger trg_clinics_updated_at
  before update on public.clinics
  for each row execute function public.set_updated_at();

drop trigger if exists trg_treatments_updated_at on public.treatments;
create trigger trg_treatments_updated_at
  before update on public.treatments
  for each row execute function public.set_updated_at();

drop trigger if exists trg_discounts_updated_at on public.discounts;
create trigger trg_discounts_updated_at
  before update on public.discounts
  for each row execute function public.set_updated_at();

drop trigger if exists trg_slots_updated_at on public.slots;
create trigger trg_slots_updated_at
  before update on public.slots
  for each row execute function public.set_updated_at();

drop trigger if exists trg_clinics_guard on public.clinics;
create trigger trg_clinics_guard
  before insert or update on public.clinics
  for each row execute function public.guard_clinic_write();

drop trigger if exists trg_treatments_guard on public.treatments;
create trigger trg_treatments_guard
  before insert or update on public.treatments
  for each row execute function public.guard_treatment_write();

drop trigger if exists trg_discounts_guard on public.discounts;
create trigger trg_discounts_guard
  before insert or update on public.discounts
  for each row execute function public.guard_discount_write();

-- ============================================================================
-- 5. Row Level Security (RLS) 활성화 및 정책
-- ============================================================================

alter table public.admins enable row level security;
alter table public.clinics enable row level security;
alter table public.treatments enable row level security;
alter table public.discounts enable row level security;
alter table public.slots enable row level security;

-- ---- admins ----
-- 본인 관리자 여부만 조회 가능. 추가/수정/삭제 정책은 의도적으로 만들지 않음.
drop policy if exists admins_select_self on public.admins;
create policy admins_select_self
  on public.admins
  for select
  to authenticated
  using (user_id = auth.uid());

-- ---- clinics ----
drop policy if exists clinics_select_public on public.clinics;
create policy clinics_select_public
  on public.clinics
  for select
  to anon, authenticated
  using (status = 'approved');

drop policy if exists clinics_select_owner_or_admin on public.clinics;
create policy clinics_select_owner_or_admin
  on public.clinics
  for select
  to authenticated
  using (owner_id = auth.uid() or public.is_admin());

drop policy if exists clinics_insert_owner on public.clinics;
create policy clinics_insert_owner
  on public.clinics
  for insert
  to authenticated
  with check (owner_id = auth.uid() and status = 'pending');

drop policy if exists clinics_update_owner_or_admin on public.clinics;
create policy clinics_update_owner_or_admin
  on public.clinics
  for update
  to authenticated
  using (owner_id = auth.uid() or public.is_admin())
  with check (owner_id = auth.uid() or public.is_admin());

drop policy if exists clinics_delete_owner_or_admin on public.clinics;
create policy clinics_delete_owner_or_admin
  on public.clinics
  for delete
  to authenticated
  using (owner_id = auth.uid() or public.is_admin());

-- ---- treatments ----
drop policy if exists treatments_select_public on public.treatments;
create policy treatments_select_public
  on public.treatments
  for select
  to anon, authenticated
  using (
    status = 'approved'
    and exists (
      select 1
      from public.clinics c
      where c.id = treatments.clinic_id
        and c.status = 'approved'
    )
  );

drop policy if exists treatments_select_owner_or_admin on public.treatments;
create policy treatments_select_owner_or_admin
  on public.treatments
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.clinics c
      where c.id = treatments.clinic_id
        and c.owner_id = auth.uid()
    )
  );

drop policy if exists treatments_insert_owner on public.treatments;
create policy treatments_insert_owner
  on public.treatments
  for insert
  to authenticated
  with check (
    status = 'pending'
    and exists (
      select 1
      from public.clinics c
      where c.id = treatments.clinic_id
        and c.owner_id = auth.uid()
    )
  );

drop policy if exists treatments_update_owner_or_admin on public.treatments;
create policy treatments_update_owner_or_admin
  on public.treatments
  for update
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.clinics c
      where c.id = treatments.clinic_id
        and c.owner_id = auth.uid()
    )
  )
  with check (
    public.is_admin()
    or exists (
      select 1
      from public.clinics c
      where c.id = treatments.clinic_id
        and c.owner_id = auth.uid()
    )
  );

drop policy if exists treatments_delete_owner_or_admin on public.treatments;
create policy treatments_delete_owner_or_admin
  on public.treatments
  for delete
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.clinics c
      where c.id = treatments.clinic_id
        and c.owner_id = auth.uid()
    )
  );

-- ---- discounts ----
drop policy if exists discounts_select_public on public.discounts;
create policy discounts_select_public
  on public.discounts
  for select
  to anon, authenticated
  using (
    status = 'approved'
    and exists (
      select 1
      from public.treatments t
      join public.clinics c on c.id = t.clinic_id
      where t.id = discounts.treatment_id
        and t.status = 'approved'
        and c.status = 'approved'
    )
  );

drop policy if exists discounts_select_owner_or_admin on public.discounts;
create policy discounts_select_owner_or_admin
  on public.discounts
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.treatments t
      join public.clinics c on c.id = t.clinic_id
      where t.id = discounts.treatment_id
        and c.owner_id = auth.uid()
    )
  );

drop policy if exists discounts_insert_owner on public.discounts;
create policy discounts_insert_owner
  on public.discounts
  for insert
  to authenticated
  with check (
    status = 'pending'
    and exists (
      select 1
      from public.treatments t
      join public.clinics c on c.id = t.clinic_id
      where t.id = discounts.treatment_id
        and c.owner_id = auth.uid()
    )
  );

drop policy if exists discounts_update_owner_or_admin on public.discounts;
create policy discounts_update_owner_or_admin
  on public.discounts
  for update
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.treatments t
      join public.clinics c on c.id = t.clinic_id
      where t.id = discounts.treatment_id
        and c.owner_id = auth.uid()
    )
  )
  with check (
    public.is_admin()
    or exists (
      select 1
      from public.treatments t
      join public.clinics c on c.id = t.clinic_id
      where t.id = discounts.treatment_id
        and c.owner_id = auth.uid()
    )
  );

drop policy if exists discounts_delete_owner_or_admin on public.discounts;
create policy discounts_delete_owner_or_admin
  on public.discounts
  for delete
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.treatments t
      join public.clinics c on c.id = t.clinic_id
      where t.id = discounts.treatment_id
        and c.owner_id = auth.uid()
    )
  );

-- ---- slots ----
drop policy if exists slots_select_public on public.slots;
create policy slots_select_public
  on public.slots
  for select
  to anon, authenticated
  using (
    is_open = true
    and starts_at > now()
    and exists (
      select 1
      from public.clinics c
      where c.id = slots.clinic_id
        and c.status = 'approved'
    )
    and exists (
      select 1
      from public.treatments t
      where t.id = slots.treatment_id
        and t.status = 'approved'
    )
  );

drop policy if exists slots_select_owner_or_admin on public.slots;
create policy slots_select_owner_or_admin
  on public.slots
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.clinics c
      where c.id = slots.clinic_id
        and c.owner_id = auth.uid()
    )
  );

drop policy if exists slots_insert_owner on public.slots;
create policy slots_insert_owner
  on public.slots
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.clinics c
      where c.id = slots.clinic_id
        and c.owner_id = auth.uid()
    )
  );

drop policy if exists slots_update_owner_or_admin on public.slots;
create policy slots_update_owner_or_admin
  on public.slots
  for update
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.clinics c
      where c.id = slots.clinic_id
        and c.owner_id = auth.uid()
    )
  )
  with check (
    public.is_admin()
    or exists (
      select 1
      from public.clinics c
      where c.id = slots.clinic_id
        and c.owner_id = auth.uid()
    )
  );

drop policy if exists slots_delete_owner_or_admin on public.slots;
create policy slots_delete_owner_or_admin
  on public.slots
  for delete
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.clinics c
      where c.id = slots.clinic_id
        and c.owner_id = auth.uid()
    )
  );

-- ============================================================================
-- 6. 역할 권한(GRANT / REVOKE) 명시
-- ============================================================================

revoke all on table public.admins from anon, authenticated;
revoke all on table public.clinics from anon, authenticated;
revoke all on table public.treatments from anon, authenticated;
revoke all on table public.discounts from anon, authenticated;
revoke all on table public.slots from anon, authenticated;

-- 비로그인(anon): 읽기 전용 (RLS로 승인된 정보 + 미래 열린 빈 시간만 허용)
grant select on table public.clinics to anon;
grant select on table public.treatments to anon;
grant select on table public.discounts to anon;
grant select on table public.slots to anon;

-- 로그인(authenticated): 본인 병원 데이터 및 관리자 작업 (RLS + 트리거로 통제)
grant select on table public.admins to authenticated;
grant select, insert, update, delete on table public.clinics to authenticated;
grant select, insert, update, delete on table public.treatments to authenticated;
grant select, insert, update, delete on table public.discounts to authenticated;
grant select, insert, update, delete on table public.slots to authenticated;

-- 함수 실행 권한 명시
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
