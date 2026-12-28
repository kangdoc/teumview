-- ============================================================================
-- 틈뷰 (TeumView) 예시 데이터 (seed.sql)
--
-- 실행 전 준비 (Supabase 대시보드 > Authentication > Users > Add user):
--   아래 테스트 이메일 계정을 먼저 만든 뒤 실행하세요. (Auto Confirm User 체크!)
--   1. 관리자:   admin@example.com
--   2. 병원 A:   clinic-a@example.com
--   3. 병원 B:   clinic-b@example.com
--   4. (선택) 병원 C (승인 대기 예시): clinic-c@example.com
--
-- 주의: 예시 병원명에는 모두 "[예시]"가 붙습니다.
--       다른 이메일을 쓰고 싶다면 아래 v_*_email 값만 바꾸시면 됩니다.
-- ============================================================================

do $$
declare
  -- 필요 시 아래 이메일을 실제 만든 테스트 계정 이메일로 수정하세요.
  v_admin_email    constant text := 'ksyses0301@naver.com';
  v_clinic_a_email constant text := 'kkclinic@naver.com';
  v_clinic_b_email constant text := 'k1@naver.com';
  v_clinic_c_email constant text := 'k2@naver.com';

  v_admin_id    uuid;
  v_clinic_a_owner uuid;
  v_clinic_b_owner uuid;
  v_clinic_c_owner uuid;

  v_clinic_a_id uuid;
  v_clinic_b_id uuid;
  v_clinic_c_id uuid;

  v_treat_a_botox   uuid;
  v_treat_a_toning  uuid;
  v_treat_a_pending uuid;
  v_treat_b_rejuran uuid;
  v_treat_b_waxing  uuid;

  v_today_kst date := (now() at time zone 'Asia/Seoul')::date;
  v_tomorrow_kst date := ((now() at time zone 'Asia/Seoul')::date + 1);
  v_tomorrow_11 timestamptz;
  v_tomorrow_15 timestamptz;
  v_soon_90m timestamptz;
  v_closed_3h timestamptz;
  v_past_2h timestamptz;
begin
  -- 1. 테스트 계정 UUID 조회
  select id into v_admin_id from auth.users where email = v_admin_email;
  select id into v_clinic_a_owner from auth.users where email = v_clinic_a_email;
  select id into v_clinic_b_owner from auth.users where email = v_clinic_b_email;
  select id into v_clinic_c_owner from auth.users where email = v_clinic_c_email;

  if v_admin_id is null then
    raise exception '관리자 계정(%)을 먼저 Authentication > Users에서 만들어 주세요.', v_admin_email;
  end if;
  if v_clinic_a_owner is null then
    raise exception '병원 A 계정(%)을 먼저 Authentication > Users에서 만들어 주세요.', v_clinic_a_email;
  end if;
  if v_clinic_b_owner is null then
    raise exception '병원 B 계정(%)을 먼저 Authentication > Users에서 만들어 주세요.', v_clinic_b_email;
  end if;

  -- 2. 관리자 등록
  insert into public.admins (user_id)
  values (v_admin_id)
  on conflict (user_id) do nothing;

  -- 3. 예시 병원 등록
  -- 병원 A (강남구, 승인됨)
  insert into public.clinics (
    owner_id, name, address, sido, district, dong, lat, lng, phone, booking_url, status
  )
  values (
    v_clinic_a_owner,
    '[예시] 틈뷰 강남의원',
    '서울특별시 강남구 테헤란로 123 (예시 주소)',
    '서울특별시',
    '강남구',
    '역삼동',
    37.497952,
    127.027619,
    '02-0000-1001',
    'https://example.com/teumview-gangnam',
    'approved'
  )
  on conflict (owner_id) do update
    set name = excluded.name
  returning id into v_clinic_a_id;

  -- 병원 B (마포구, 승인됨)
  insert into public.clinics (
    owner_id, name, address, sido, district, dong, lat, lng, phone, booking_url, status
  )
  values (
    v_clinic_b_owner,
    '[예시] 틈뷰 마포클리닉',
    '서울특별시 마포구 양화로 45 (예시 주소)',
    '서울특별시',
    '마포구',
    '서교동',
    37.556785,
    126.923775,
    '02-0000-2002',
    'https://example.com/teumview-mapo',
    'approved'
  )
  on conflict (owner_id) do update
    set name = excluded.name
  returning id into v_clinic_b_id;

  -- 병원 C (선택: 계정이 있으면 승인 대기 병원 예시로 추가)
  if v_clinic_c_owner is not null then
    insert into public.clinics (
      owner_id, name, address, sido, district, dong, lat, lng, phone, booking_url, status
    )
    values (
      v_clinic_c_owner,
      '[예시] 틈뷰 송파의원',
      '서울특별시 송파구 올림픽로 300 (예시 주소)',
      '서울특별시',
      '송파구',
      '잠실동',
      37.513261,
      127.100133,
      '02-0000-3003',
      'https://example.com/teumview-songpa',
      'pending'
    )
    on conflict (owner_id) do update
      set name = excluded.name
    returning id into v_clinic_c_id;
  else
    raise notice '선택 계정(%)이 없어 승인 대기 예시 병원은 건너뛰었습니다.', v_clinic_c_email;
  end if;

  -- 4. 예시 시술 등록 (중복 방지 체크 후 삽입)
  select id into v_treat_a_botox
    from public.treatments
   where clinic_id = v_clinic_a_id and name = '턱 보톡스 (국산)'
   limit 1;
  if v_treat_a_botox is null then
    insert into public.treatments (clinic_id, name, category, duration_min, price, caution, status)
    values (
      v_clinic_a_id,
      '턱 보톡스 (국산)',
      '보톡스',
      30,
      55000,
      '시술 후 붓기, 멍, 저작 시 불편감이 일시적으로 나타날 수 있습니다. 당일 사우나, 음주, 과도한 마사지는 피해 주세요.',
      'approved'
    )
    returning id into v_treat_a_botox;
  end if;

  select id into v_treat_a_toning
    from public.treatments
   where clinic_id = v_clinic_a_id and name = '피코토닝'
   limit 1;
  if v_treat_a_toning is null then
    insert into public.treatments (clinic_id, name, category, duration_min, price, caution, status)
    values (
      v_clinic_a_id,
      '피코토닝',
      '레이저/토닝',
      40,
      99000,
      '시술 후 붉은기, 건조함, 가벼운 따가움이 있을 수 있습니다. 자외선 차단제와 보습제를 충분히 사용해 주세요.',
      'approved'
    )
    returning id into v_treat_a_toning;
  end if;

  -- 비로그인 차단 및 관리자 승인 테스트용 (pending)
  select id into v_treat_a_pending
    from public.treatments
   where clinic_id = v_clinic_a_id and name = '고강도 초음파 리프팅 (승인 대기 예시)'
   limit 1;
  if v_treat_a_pending is null then
    insert into public.treatments (clinic_id, name, category, duration_min, price, caution, status)
    values (
      v_clinic_a_id,
      '고강도 초음파 리프팅 (승인 대기 예시)',
      '리프팅',
      60,
      390000,
      '시술 후 열감, 붓기, 일시적 감각 둔화가 생길 수 있습니다. 시술 가능 여부는 의료진 상담 후 결정됩니다.',
      'pending'
    )
    returning id into v_treat_a_pending;
  end if;

  select id into v_treat_b_rejuran
    from public.treatments
   where clinic_id = v_clinic_b_id and name = '리쥬란 힐러 2cc'
   limit 1;
  if v_treat_b_rejuran is null then
    insert into public.treatments (clinic_id, name, category, duration_min, price, caution, status)
    values (
      v_clinic_b_id,
      '리쥬란 힐러 2cc',
      '스킨부스터',
      50,
      220000,
      '주사 부위에 엠보싱 현상, 멍, 붓기가 며칠간 지속될 수 있습니다. 당일 세안과 화장은 주의해 주세요.',
      'approved'
    )
    returning id into v_treat_b_rejuran;
  end if;

  select id into v_treat_b_waxing
    from public.treatments
   where clinic_id = v_clinic_b_id and name = '겨드랑이 제모'
   limit 1;
  if v_treat_b_waxing is null then
    insert into public.treatments (clinic_id, name, category, duration_min, price, caution, status)
    values (
      v_clinic_b_id,
      '겨드랑이 제모',
      '제모',
      20,
      33000,
      '시술 부위에 열감이나 모낭염이 생길 수 있습니다. 당일 뜨거운 샤워나 땀을 많이 흘리는 운동은 삼가 주세요.',
      'approved'
    )
    returning id into v_treat_b_waxing;
  end if;

  -- 5. 예시 할인 등록
  -- (1) 승인된 할인: 매일 14:00~17:00 사이 시작하는 턱 보톡스에만 적용
  --     (내일 11:00 슬롯은 조건 밖 -> 정가만 표시, 내일 15:00 슬롯은 조건 안 -> 할인 표시!)
  if not exists (
    select 1 from public.discounts
     where treatment_id = v_treat_a_botox and status = 'approved'
  ) then
    insert into public.discounts (
      treatment_id, discount_price, target, start_date, end_date, weekdays, start_time, end_time, status
    )
    values (
      v_treat_a_botox,
      45000,
      '해당 시간대 방문 성인',
      v_today_kst,
      v_today_kst + 30,
      array[1, 2, 3, 4, 5, 6, 7]::smallint[],
      '14:00'::time,
      '17:00'::time,
      'approved'
    );
  end if;

  -- (2) 승인 대기 할인: 관리자 화면 테스트 및 비로그인 차단 테스트용
  if not exists (
    select 1 from public.discounts
     where treatment_id = v_treat_a_toning and status = 'pending'
  ) then
    insert into public.discounts (
      treatment_id, discount_price, target, start_date, end_date, weekdays, start_time, end_time, status
    )
    values (
      v_treat_a_toning,
      79000,
      '평일 오전 방문 성인 (승인 대기 예시)',
      v_today_kst,
      v_today_kst + 14,
      array[1, 2, 3, 4, 5]::smallint[],
      '10:00'::time,
      '12:00'::time,
      'pending'
    );
  end if;

  -- 6. 예시 빈 시간 슬롯 등록 (Asia/Seoul 기준 동적 생성)
  v_tomorrow_11 := ((v_tomorrow_kst::text || ' 11:00:00')::timestamp at time zone 'Asia/Seoul');
  v_tomorrow_15 := ((v_tomorrow_kst::text || ' 15:00:00')::timestamp at time zone 'Asia/Seoul');
  -- 1시간 30분 뒤 (30분 단위로 올림)
  v_soon_90m := date_trunc('hour', now() + interval '90 minutes')
    + case when extract(minute from (now() + interval '90 minutes')) >= 30 then interval '30 minutes' else interval '0 minutes' end;
  v_closed_3h := date_trunc('hour', now() + interval '3 hours');
  v_past_2h := date_trunc('hour', now() - interval '2 hours');

  -- 병원 A 슬롯
  insert into public.slots (clinic_id, treatment_id, starts_at, is_open) values
    (v_clinic_a_id, v_treat_a_botox, v_soon_90m, true),     -- 2시간 이내 검색 확인용
    (v_clinic_a_id, v_treat_a_botox, v_tomorrow_11, true),  -- 할인 시간대 밖(정가만 표시)
    (v_clinic_a_id, v_treat_a_botox, v_tomorrow_15, true),  -- 할인 시간대 안(할인가 표시)
    (v_clinic_a_id, v_treat_a_toning, v_tomorrow_11, true), -- 승인된 시술(할인 없음)
    (v_clinic_a_id, v_treat_a_botox, v_closed_3h, false),   -- 마감된 시간(노출 X)
    (v_clinic_a_id, v_treat_a_botox, v_past_2h, true),      -- 지난 시간(노출 X)
    (v_clinic_a_id, v_treat_a_pending, v_tomorrow_15, true) -- 미승인 시술(노출 X)
  on conflict (clinic_id, treatment_id, starts_at) do nothing;

  -- 병원 B 슬롯
  insert into public.slots (clinic_id, treatment_id, starts_at, is_open) values
    (v_clinic_b_id, v_treat_b_waxing, v_soon_90m, true),     -- 2시간 이내 검색 확인용
    (v_clinic_b_id, v_treat_b_rejuran, v_tomorrow_11, true), -- 내일 검색 확인용
    (v_clinic_b_id, v_treat_b_rejuran, v_tomorrow_15, true)  -- 내일 검색 확인용
  on conflict (clinic_id, treatment_id, starts_at) do nothing;

  raise notice '예시 데이터 입력이 완료되었습니다! (병원 A/B, 시술, 할인, 빈 시간 슬롯)';
end;
$$;
