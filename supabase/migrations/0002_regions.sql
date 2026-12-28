-- ============================================================================
-- 틈뷰 (TeumView) 0002_regions.sql — 전국 시/도 · 시/군/구 · 읍/면/동 확장 마이그레이션
--
-- 변경 내용:
--   1. clinics 테이블에 sido(시/도), dong(읍/면/동) 컬럼 추가 및 기존 예시 데이터 채우기
--   2. clinics.lat, clinics.lng 를 선택값(nullable)으로 변경
--      (병원정보에서 위도/경도 직접 입력 없이 시/도/구/동으로 등록 가능)
--   3. guard_clinic_write() 트리거에 sido, dong 변경 감지 및 금지어 검사 추가
--   4. 전국 지역 검색 성능용 인덱스 추가
-- ============================================================================

-- 1. 컬럼 추가
alter table public.clinics
  add column if not exists sido text,
  add column if not exists dong text;

-- 2. 기존 예시 데이터 보정 (기존 서울 데이터가 비어 있으면 채워 둠)
update public.clinics
set
  sido = coalesce(nullif(btrim(sido), ''), '서울특별시'),
  dong = coalesce(
    nullif(btrim(dong), ''),
    case district
      when '강남구' then '역삼동'
      when '마포구' then '서교동'
      when '송파구' then '잠실동'
      else '미입력'
    end
  )
where sido is null or btrim(sido) = '' or dong is null or btrim(dong) = '';

-- 3. NOT NULL 및 공백 방지 제약 추가
alter table public.clinics
  alter column sido set not null,
  alter column dong set not null;

alter table public.clinics
  drop constraint if exists clinics_sido_nonempty_check,
  add constraint clinics_sido_nonempty_check check (btrim(sido) <> '');

alter table public.clinics
  drop constraint if exists clinics_dong_nonempty_check,
  add constraint clinics_dong_nonempty_check check (btrim(dong) <> '');

-- 4. 위도/경도는 선택값(nullable)으로 변경 (거리순 정렬용 선택 기능)
alter table public.clinics
  alter column lat drop not null,
  alter column lng drop not null;

-- 5. 지역 검색 인덱스 추가
create index if not exists idx_clinics_status_region
  on public.clinics (status, sido, district, dong);

-- 6. guard_clinic_write() 트리거 함수 업데이트 (sido, dong 포함)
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
  perform public.assert_no_prohibited_words('읍·면·동', new.dong);

  if tg_op = 'INSERT' then
    if not v_is_privileged then
      if auth.uid() is null then
        raise exception '로그인이 필요합니다.' using errcode = '42501';
      end if;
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
      or new.sido is distinct from old.sido
      or new.district is distinct from old.district
      or new.dong is distinct from old.dong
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
