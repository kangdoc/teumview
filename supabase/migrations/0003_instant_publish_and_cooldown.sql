-- ============================================================================
-- 틈뷰 (TeumView) 0003_instant_publish_and_cooldown.sql
--
-- 변경 내용 (방안 1 + 제안 1):
--   1. 방안 1: 승인된 병원이 등록/수정하는 시술(treatments)과 할인(discounts)은
--      별도 대기 없이 즉시 공개(approved)됩니다.
--      (반려된 항목을 수정하는 경우에만 관리자 재검수를 위해 pending으로 전환)
--   2. 제안 1: 시술/할인 수정 쿨타임 (24시간) + 등록 직후 10분 오타 유예
--      - 등록 후 10분 이내에는 오타 수정을 자유롭게 허용
--      - 이후 수정 시에는 24시간이 지나야 다시 수정 가능 (반려 항목 수정은 예외)
-- ============================================================================

-- 1. 쿨타임 추적용 컬럼 추가
alter table public.treatments
  add column if not exists last_owner_edited_at timestamptz;

alter table public.discounts
  add column if not exists last_owner_edited_at timestamptz;

-- 2. treatments 쓰기 보호 트리거 업데이트
create or replace function public.guard_treatment_write()
returns trigger
language plpgsql
as $$
declare
  v_is_privileged boolean;
  v_clinic_status text;
  v_next_edit_at timestamptz;
  v_has_content_change boolean;
begin
  v_is_privileged := (current_user in ('postgres', 'supabase_admin') or public.is_admin());

  perform public.assert_no_prohibited_words('시술명', new.name);
  perform public.assert_no_prohibited_words('부작용·주의사항', new.caution);

  if tg_op = 'INSERT' then
    if not v_is_privileged then
      if new.reject_reason is not null then
        raise exception '반려 사유(reject_reason)는 관리자만 설정할 수 있습니다.' using errcode = '42501';
      end if;

      -- 클라이언트가 임의로 status를 지정하지 못하도록 트리거가 소속 병원 상태에 따라 강제 결정
      select c.status
        into v_clinic_status
      from public.clinics c
      where c.id = new.clinic_id;

      if v_clinic_status = 'approved' then
        new.status := 'approved';
      else
        new.status := 'pending';
      end if;
      new.last_owner_edited_at := null;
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
    if new.last_owner_edited_at is distinct from old.last_owner_edited_at then
      raise exception '수정 이력 시간은 직접 변경할 수 없습니다.' using errcode = '42501';
    end if;

    v_has_content_change := (
      new.name is distinct from old.name
      or new.category is distinct from old.category
      or new.duration_min is distinct from old.duration_min
      or new.price is distinct from old.price
      or new.caution is distinct from old.caution
    );

    if v_has_content_change then
      -- 24시간 수정 쿨타임 검사 (반려 항목 수정 및 등록 후 10분 오타 유예는 제외)
      if old.status <> 'rejected'
         and (now() - old.created_at) > interval '10 minutes'
         and old.last_owner_edited_at is not null
         and (now() - old.last_owner_edited_at) < interval '24 hours' then
        v_next_edit_at := old.last_owner_edited_at + interval '24 hours';
        raise exception '잦은 변경 방지를 위해 시술 수정 후 24시간 동안 다시 수정할 수 없습니다. 다음 수정 가능 시간: % (한국 시간)',
          to_char(v_next_edit_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI')
          using errcode = '22023';
      end if;

      if (now() - old.created_at) > interval '10 minutes' then
        new.last_owner_edited_at := now();
      end if;

      -- 반려된 시술을 수정한 경우에만 관리자 재검수(pending), 승인된 시술은 즉시 유지
      if old.status = 'rejected' then
        new.status := 'pending';
        new.reject_reason := null;
      end if;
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

-- 3. discounts 쓰기 보호 트리거 업데이트
create or replace function public.guard_discount_write()
returns trigger
language plpgsql
as $$
declare
  v_is_privileged boolean;
  v_treatment_price integer;
  v_treatment_status text;
  v_clinic_status text;
  v_next_edit_at timestamptz;
  v_has_content_change boolean;
begin
  v_is_privileged := (current_user in ('postgres', 'supabase_admin') or public.is_admin());

  perform public.assert_no_prohibited_words('할인 대상', new.target);

  select t.price, t.status, c.status
    into v_treatment_price, v_treatment_status, v_clinic_status
  from public.treatments t
  join public.clinics c on c.id = t.clinic_id
  where t.id = new.treatment_id;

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
      if new.reject_reason is not null then
        raise exception '반려 사유(reject_reason)는 관리자만 설정할 수 있습니다.' using errcode = '42501';
      end if;

      -- 병원과 시술이 모두 승인 상태이면 할인도 즉시 승인
      if v_clinic_status = 'approved' and v_treatment_status = 'approved' then
        new.status := 'approved';
      else
        new.status := 'pending';
      end if;
      new.last_owner_edited_at := null;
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
    if new.last_owner_edited_at is distinct from old.last_owner_edited_at then
      raise exception '수정 이력 시간은 직접 변경할 수 없습니다.' using errcode = '42501';
    end if;

    v_has_content_change := (
      new.discount_price is distinct from old.discount_price
      or new.target is distinct from old.target
      or new.start_date is distinct from old.start_date
      or new.end_date is distinct from old.end_date
      or new.weekdays is distinct from old.weekdays
      or new.start_time is distinct from old.start_time
      or new.end_time is distinct from old.end_time
    );

    if v_has_content_change then
      -- 24시간 수정 쿨타임 검사 (반려 항목 수정 및 등록 후 10분 오타 유예는 제외)
      if old.status <> 'rejected'
         and (now() - old.created_at) > interval '10 minutes'
         and old.last_owner_edited_at is not null
         and (now() - old.last_owner_edited_at) < interval '24 hours' then
        v_next_edit_at := old.last_owner_edited_at + interval '24 hours';
        raise exception '잦은 변경 방지를 위해 할인 수정 후 24시간 동안 다시 수정할 수 없습니다. 다음 수정 가능 시간: % (한국 시간)',
          to_char(v_next_edit_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI')
          using errcode = '22023';
      end if;

      if (now() - old.created_at) > interval '10 minutes' then
        new.last_owner_edited_at := now();
      end if;

      -- 반려된 할인을 수정한 경우에만 관리자 재검수(pending), 승인된 할인은 즉시 유지
      if old.status = 'rejected' then
        new.status := 'pending';
        new.reject_reason := null;
      end if;
    end if;
  else
    if new.status = 'approved' then
      new.reject_reason := null;
    end if;
  end if;

  return new;
end;
$$;

-- 4. INSERT RLS 정책 조정 (트리거가 status를 강제하므로 본인 소유 여부만 검사)
drop policy if exists treatments_insert_owner on public.treatments;
create policy treatments_insert_owner
  on public.treatments
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.clinics c
      where c.id = treatments.clinic_id
        and c.owner_id = auth.uid()
    )
  );

drop policy if exists discounts_insert_owner on public.discounts;
create policy discounts_insert_owner
  on public.discounts
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.treatments t
      join public.clinics c on c.id = t.clinic_id
      where t.id = discounts.treatment_id
        and c.owner_id = auth.uid()
    )
  );
