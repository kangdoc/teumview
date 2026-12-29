-- ============================================================================
-- 틈뷰 (TeumView) 0004_click_events.sql — 전화·예약 버튼 클릭 수 집계
--
-- 보안 및 개인정보 원칙:
--   - IP, 위치, 이름, 연락처, 기기 식별값, user_id 등 환자 정보를 저장하지 않습니다.
--   - anon은 click_events 테이블에 직접 읽기/쓰기를 할 수 없습니다.
--   - 기록은 record_click(treatment_id, type) DB 함수로만 가능합니다.
--   - 함수는 승인된 병원의 승인된 시술인지 확인하고 clinic_id를 DB에서 직접 채웁니다.
--   - 조회는 관리자 또는 본인 병원 소유자만 가능합니다.
-- ============================================================================

-- 1. 테이블 생성
create table if not exists public.click_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  treatment_id uuid not null,
  type text not null check (type in ('call', 'booking')),
  created_at timestamptz not null default now(),
  constraint click_events_clinic_treatment_fk
    foreign key (clinic_id, treatment_id)
    references public.treatments(clinic_id, id)
    on delete cascade
);

-- 2. 조회 성능용 인덱스
create index if not exists idx_click_events_clinic_created_at
  on public.click_events (clinic_id, created_at desc);

create index if not exists idx_click_events_treatment_created_at
  on public.click_events (treatment_id, created_at desc);

-- 3. Row Level Security (RLS) 활성화 및 정책
alter table public.click_events enable row level security;

-- anon: 정책 없음 (직접 읽기/쓰기 완전 차단)
-- authenticated: 본인 병원 소유자 또는 관리자만 SELECT 가능 (직접 INSERT/UPDATE/DELETE 불가)
drop policy if exists click_events_select_owner_or_admin on public.click_events;
create policy click_events_select_owner_or_admin
  on public.click_events
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.clinics c
      where c.id = click_events.clinic_id
        and c.owner_id = auth.uid()
    )
  );

-- 4. 역할 권한(GRANT / REVOKE) 명시
revoke all on table public.click_events from public, anon, authenticated;
grant select on table public.click_events to authenticated;

-- 5. 기록 전용 RPC 함수 (SECURITY DEFINER + search_path 고정)
create or replace function public.record_click(
  treatment_id uuid,
  type text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clinic_id uuid;
begin
  if type is null or type not in ('call', 'booking') then
    raise exception '유효하지 않은 클릭 유형입니다.' using errcode = '22023';
  end if;

  if treatment_id is null then
    raise exception '시술 ID가 필요합니다.' using errcode = '22023';
  end if;

  -- 승인된 병원의 승인된 시술인지 확인하고 clinic_id를 DB에서 직접 채움
  select t.clinic_id
    into v_clinic_id
  from public.treatments t
  join public.clinics c on c.id = t.clinic_id
  where t.id = record_click.treatment_id
    and t.status = 'approved'
    and c.status = 'approved';

  if v_clinic_id is null then
    raise exception '승인되지 않았거나 존재하지 않는 시술입니다.' using errcode = '42501';
  end if;

  insert into public.click_events (clinic_id, treatment_id, type)
  values (v_clinic_id, record_click.treatment_id, record_click.type);
end;
$$;

-- 함수 실행 권한은 anon, authenticated에만 부여
revoke all on function public.record_click(uuid, text) from public;
grant execute on function public.record_click(uuid, text) to anon, authenticated;
