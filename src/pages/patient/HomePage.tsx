import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  MapPin,
  Clock,
  ArrowUpDown,
  Building2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { SITE_CONFIG } from '../../config/site';
import {
  SIDO_LIST,
  formatClinicRegion,
  getDistrictsBySido,
} from '../../config/regions';
import { supabase } from '../../lib/supabase';
import {
  formatKrw,
  formatKstSlotLabel,
  formatShortDate,
  formatTimeShort,
  formatWeekdays,
  getKstDateString,
  getKstParts,
} from '../../lib/time';
import {
  calculateDistanceKm,
  formatDistance,
  type Coordinates,
} from '../../lib/distance';
import { findApplicableDiscount } from '../../lib/discount';
import { toKoreanErrorMessage } from '../../lib/validation';
import { useAuth } from '../../contexts/AuthContext';
import type { Clinic, Discount, Slot, Treatment } from '../../types/database';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateViews';

type TimeFilter = '2h' | 'today' | 'tomorrow';

interface SlotOption {
  slot: Slot;
  discount: Discount | null;
}

interface GroupedResultItem {
  key: string;
  clinic: Clinic;
  treatment: Treatment;
  distanceKm: number | null;
  slotOptions: SlotOption[];
  representativeDiscount: Discount | null;
}

const TIME_FILTER_LABELS: Record<TimeFilter, string> = {
  '2h': '2시간 이내',
  today: '오늘',
  tomorrow: '내일',
};

export default function HomePage() {
  const { isAdmin } = useAuth();

  // 전국 시/도 · 시/군/구 · 읍/면/동 필터
  const [sidoFilter, setSidoFilter] = useState<string>('all');
  const [districtFilter, setDistrictFilter] = useState<string>('all');
  const [dongFilter, setDongFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('today');

  // 환자 위치는 브라우저 메모리에서만 유지 (저장소/DB/검색 기록에 절대 저장하지 않음)
  const [userCoords, setUserCoords] = useState<Coordinates | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);

  const [slots, setSlots] = useState<Slot[]>([]);
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [discounts, setDiscounts] = useState<Discount[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const districtOptions = useMemo(
    () => (sidoFilter === 'all' ? [] : getDistrictsBySido(sidoFilter)),
    [sidoFilter]
  );

  // 선택된 시/도/시/군/구 안에서 실제 승인된 병원들의 읍/면/동 자동 제안 목록
  const suggestedDongs = useMemo(() => {
    const set = new Set<string>();
    for (const c of clinics) {
      if (sidoFilter !== 'all' && c.sido !== sidoFilter) continue;
      if (districtFilter !== 'all' && c.district !== districtFilter) continue;
      const trimmed = c.dong?.trim();
      if (trimmed) set.add(trimmed);
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'ko'));
  }, [clinics, sidoFilter, districtFilter]);

  const fetchPublicData = useCallback(async () => {
    if (!supabase) {
      setError('Supabase 연결 설정(.env)이 완료되지 않았습니다.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const nowIso = new Date().toISOString();

      // 보안 심층 방어: 로그인한 병원/관리자가 환자 화면을 볼 때도
      // 승인된 정보와 아직 지나지 않은 열린 빈 시간만 조회하도록 명시적으로 필터링합니다.
      const [slotsRes, clinicsRes, treatmentsRes, discountsRes] = await Promise.all([
        supabase
          .from('slots')
          .select('*')
          .eq('is_open', true)
          .gt('starts_at', nowIso)
          .order('starts_at', { ascending: true }),
        supabase.from('clinics').select('*').eq('status', 'approved'),
        supabase.from('treatments').select('*').eq('status', 'approved'),
        supabase.from('discounts').select('*').eq('status', 'approved'),
      ]);

      if (slotsRes.error) {
        setError(toKoreanErrorMessage(slotsRes.error));
        return;
      }
      if (clinicsRes.error) {
        setError(toKoreanErrorMessage(clinicsRes.error));
        return;
      }
      if (treatmentsRes.error) {
        setError(toKoreanErrorMessage(treatmentsRes.error));
        return;
      }
      if (discountsRes.error) {
        setError(toKoreanErrorMessage(discountsRes.error));
        return;
      }

      setSlots((slotsRes.data as Slot[]) ?? []);
      setClinics((clinicsRes.data as Clinic[]) ?? []);
      setTreatments((treatmentsRes.data as Treatment[]) ?? []);
      setDiscounts((discountsRes.data as Discount[]) ?? []);
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPublicData();
  }, [fetchPublicData]);

  function handleSidoChange(nextSido: string) {
    setSidoFilter(nextSido);
    setDistrictFilter('all');
    setDongFilter('');
  }

  function handleDistrictChange(nextDistrict: string) {
    setDistrictFilter(nextDistrict);
    setDongFilter('');
  }

  function handleUseLocation() {
    setLocationNotice(null);

    if (!navigator.geolocation) {
      setUserCoords(null);
      setLocationNotice('이 브라우저에서는 위치 기능을 사용할 수 없어 시작 시간순으로 표시합니다.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setLocating(false);
        setLocationNotice(
          '현재 위치를 기준으로 가까운 거리순으로 정렬했습니다. (위치 정보는 저장되지 않습니다)'
        );
      },
      () => {
        setUserCoords(null);
        setLocating(false);
        setLocationNotice('위치 사용이 거부되어 시작 시간순으로 정렬합니다.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }

  function handleClearLocation() {
    setUserCoords(null);
    setLocationNotice('위치 기준 정렬을 해제하고 시작 시간순으로 표시합니다.');
  }

  const { groupedResults, totalSlotCount } = useMemo(() => {
    const clinicMap = new Map<string, Clinic>();
    for (const c of clinics) clinicMap.set(c.id, c);

    const treatmentMap = new Map<string, Treatment>();
    for (const t of treatments) treatmentMap.set(t.id, t);

    const discountByTreatment = new Map<string, Discount[]>();
    for (const d of discounts) {
      const list = discountByTreatment.get(d.treatment_id) ?? [];
      list.push(d);
      discountByTreatment.set(d.treatment_id, list);
    }

    const nowMs = Date.now();
    const twoHoursMs = nowMs + 2 * 60 * 60 * 1000;
    const todayStr = getKstDateString(0);
    const tomorrowStr = getKstDateString(1);
    const normalizedDongQuery = dongFilter.trim().replace(/\s+/g, '');

    const groupMap = new Map<string, GroupedResultItem>();
    let matchedSlots = 0;

    for (const slot of slots) {
      if (!slot.is_open) continue;
      const slotMs = new Date(slot.starts_at).getTime();
      if (slotMs <= nowMs) continue;

      const clinic = clinicMap.get(slot.clinic_id);
      const treatment = treatmentMap.get(slot.treatment_id);
      if (!clinic || !treatment) continue;

      // 필터: 시/도
      if (sidoFilter !== 'all' && clinic.sido !== sidoFilter) continue;

      // 필터: 시/군/구
      if (districtFilter !== 'all' && clinic.district !== districtFilter) continue;

      // 필터: 읍/면/동 (부분 일치 검색 지원)
      if (normalizedDongQuery) {
        const clinicDong = (clinic.dong ?? '').replace(/\s+/g, '');
        if (!clinicDong.includes(normalizedDongQuery)) continue;
      }

      // 필터: 시술 분류
      if (categoryFilter !== 'all' && treatment.category !== categoryFilter) continue;

      // 필터: 시간 (Asia/Seoul 기준)
      const kstParts = getKstParts(slot.starts_at);
      if (timeFilter === '2h' && slotMs > twoHoursMs) continue;
      if (timeFilter === 'today' && kstParts.dateStr !== todayStr) continue;
      if (timeFilter === 'tomorrow' && kstParts.dateStr !== tomorrowStr) continue;

      const applicableDiscount = findApplicableDiscount(
        discountByTreatment.get(treatment.id) ?? [],
        slot.starts_at,
        treatment.price
      );

      matchedSlots += 1;
      const key = `${clinic.id}:${treatment.id}`;
      let group = groupMap.get(key);
      if (!group) {
        const distanceKm =
          userCoords && clinic.lat !== null && clinic.lng !== null
            ? calculateDistanceKm(userCoords, { lat: clinic.lat, lng: clinic.lng })
            : null;

        group = {
          key,
          clinic,
          treatment,
          distanceKm,
          slotOptions: [],
          representativeDiscount: null,
        };
        groupMap.set(key, group);
      }

      group.slotOptions.push({ slot, discount: applicableDiscount });
      if (
        applicableDiscount &&
        (!group.representativeDiscount ||
          applicableDiscount.discount_price < group.representativeDiscount.discount_price)
      ) {
        group.representativeDiscount = applicableDiscount;
      }
    }

    const items = Array.from(groupMap.values());
    for (const item of items) {
      item.slotOptions.sort(
        (a, b) => new Date(a.slot.starts_at).getTime() - new Date(b.slot.starts_at).getTime()
      );
    }

    // 정렬: 위치 허용 시 거리순 (좌표 없는 병원은 뒤로, 가장 빠른 빈 시간순), 아니면 가장 빠른 빈 시간순
    if (userCoords) {
      items.sort((a, b) => {
        const distDiff = (a.distanceKm ?? Number.MAX_VALUE) - (b.distanceKm ?? Number.MAX_VALUE);
        if (distDiff !== 0) return distDiff;
        const aTime = new Date(a.slotOptions[0].slot.starts_at).getTime();
        const bTime = new Date(b.slotOptions[0].slot.starts_at).getTime();
        return aTime - bTime;
      });
    } else {
      items.sort((a, b) => {
        const aTime = new Date(a.slotOptions[0].slot.starts_at).getTime();
        const bTime = new Date(b.slotOptions[0].slot.starts_at).getTime();
        return aTime - bTime;
      });
    }

    return { groupedResults: items, totalSlotCount: matchedSlots };
  }, [
    slots,
    clinics,
    treatments,
    discounts,
    sidoFilter,
    districtFilter,
    dongFilter,
    categoryFilter,
    timeFilter,
    userCoords,
  ]);

  const sortLabel = userCoords ? '거리순' : '시작 시간순';
  const hasRegionOrCategoryFilter =
    sidoFilter !== 'all' ||
    districtFilter !== 'all' ||
    dongFilter.trim() !== '' ||
    categoryFilter !== 'all';

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4 py-3.5">
          <Link to="/" className="flex items-baseline gap-1.5 min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              {SITE_CONFIG.name}
            </h1>
            <span className="text-xs font-semibold text-brand">{SITE_CONFIG.nameEn}</span>
          </Link>

          <nav aria-label="바로가기 메뉴" className="flex items-center gap-1.5 shrink-0">
            <Link
              to="/clinic/login"
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              병원
            </Link>
            {isAdmin && (
              <Link
                to="/admin"
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-brand-border bg-brand-light px-2.5 text-xs font-semibold text-brand-dark"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                관리자
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-5 space-y-5">
        <p className="text-sm leading-relaxed text-slate-600">{SITE_CONFIG.tagline}</p>

        {/* 검색 필터 영역 */}
        <section
          aria-label="검색 조건"
          className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
        >
          {/* 시간 필터 */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-semibold text-slate-700">방문 희망 시간 (한국 시간)</legend>
            <div className="grid grid-cols-3 gap-1.5">
              {(['2h', 'today', 'tomorrow'] as const).map((key) => {
                const active = timeFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTimeFilter(key)}
                    className={`min-h-11 rounded-xl border text-sm font-semibold transition ${
                      active
                        ? 'border-brand bg-brand text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {TIME_FILTER_LABELS[key]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* 전국 시/도 · 시/군/구 */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="filter-sido" className="block text-xs font-semibold text-slate-700">
                시 · 도
              </label>
              <select
                id="filter-sido"
                value={sidoFilter}
                onChange={(e) => handleSidoChange(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              >
                <option value="all">전국 전체</option>
                {SIDO_LIST.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="filter-district" className="block text-xs font-semibold text-slate-700">
                시 · 군 · 구
              </label>
              <select
                id="filter-district"
                disabled={sidoFilter === 'all'}
                value={districtFilter}
                onChange={(e) => handleDistrictChange(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100 disabled:text-slate-400"
              >
                <option value="all">
                  {sidoFilter === 'all' ? '시·도 먼저 선택' : '전체 시·군·구'}
                </option>
                {districtOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 읍/면/동 · 시술 분류 */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="filter-dong" className="block text-xs font-semibold text-slate-700">
                읍 · 면 · 동
              </label>
              <input
                id="filter-dong"
                type="text"
                list="dong-options"
                value={dongFilter}
                onChange={(e) => setDongFilter(e.target.value)}
                placeholder="예: 역삼동, 우동"
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              />
              <datalist id="dong-options">
                {suggestedDongs.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1">
              <label htmlFor="filter-category" className="block text-xs font-semibold text-slate-700">
                시술 분류
              </label>
              <select
                id="filter-category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              >
                <option value="all">전체 분류</option>
                {SITE_CONFIG.categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 내 위치 사용 버튼 */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUseLocation}
              disabled={locating}
              className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition disabled:opacity-60 ${
                userCoords
                  ? 'border-brand bg-brand-light text-brand-dark'
                  : 'border-slate-300 bg-white text-slate-800 hover:border-brand hover:text-brand-dark'
              }`}
            >
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
              {locating ? '위치 확인 중...' : userCoords ? '내 위치 다시 확인' : '내 위치 사용'}
            </button>
            {userCoords && (
              <button
                type="button"
                onClick={handleClearLocation}
                aria-label="위치 기준 정렬 해제"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {locationNotice && (
            <p role="status" className="text-xs leading-relaxed text-slate-600">
              {locationNotice}
            </p>
          )}
        </section>

        {/* 현재 정렬 기준 & 결과 수 */}
        <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            검색 결과 <strong className="text-slate-900">{groupedResults.length}건</strong>
            {totalSlotCount > groupedResults.length && (
              <span className="text-slate-500"> (총 {totalSlotCount}개 시간)</span>
            )}
          </span>
          <span
            aria-live="polite"
            className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700"
          >
            <ArrowUpDown className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            정렬 기준: {sortLabel}
          </span>
        </div>

        {/* 결과 영역 */}
        {error ? (
          <ErrorView message={error} onRetry={() => void fetchPublicData()} />
        ) : loading ? (
          <LoadingView label="지금 비어 있는 시간을 찾는 중입니다..." />
        ) : groupedResults.length === 0 ? (
          <EmptyView
            title="조건에 맞는 빈 시간이 없습니다"
            description="시간 범위를 넓혀 보시거나 지역·시술 분류 조건을 초기화해 다시 확인해 보세요."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {timeFilter !== 'today' && (
                  <button
                    type="button"
                    onClick={() => setTimeFilter('today')}
                    className="min-h-10 rounded-xl border border-brand bg-brand-light px-4 text-sm font-semibold text-brand-dark"
                  >
                    오늘로 넓혀 보기
                  </button>
                )}
                {timeFilter !== 'tomorrow' && (
                  <button
                    type="button"
                    onClick={() => setTimeFilter('tomorrow')}
                    className="min-h-10 rounded-xl bg-brand px-4 text-sm font-semibold text-white"
                  >
                    내일로 넓혀 보기
                  </button>
                )}
                {hasRegionOrCategoryFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setSidoFilter('all');
                      setDistrictFilter('all');
                      setDongFilter('');
                      setCategoryFilter('all');
                    }}
                    className="min-h-10 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700"
                  >
                    필터 초기화
                  </button>
                )}
              </div>
            }
          />
        ) : (
          <ul className="space-y-3" aria-label="검색된 빈 시간 목록">
            {groupedResults.map(
              ({ key, clinic, treatment, distanceKm, slotOptions, representativeDiscount }) => (
                <li key={key}>
                  <article className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                    {/* 상단: 병원명 / 전국 시·도·구·동 / 거리 */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 break-words">
                          {clinic.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {formatClinicRegion(clinic.sido, clinic.district, clinic.dong)}
                        </p>
                      </div>
                      {distanceKm !== null && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-brand-light px-2.5 py-1 text-xs font-semibold text-brand-dark">
                          <MapPin className="h-3 w-3" aria-hidden="true" />
                          {formatDistance(distanceKm)}
                        </span>
                      )}
                    </div>

                    {/* 중단: 시술명 / 총 소요시간 */}
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                          {treatment.category}
                        </span>
                        <h2 className="text-base font-bold text-slate-900 break-words">
                          {treatment.name}
                        </h2>
                      </div>
                      <p className="text-xs text-slate-600">
                        총 소요시간 <strong className="text-slate-800">{treatment.duration_min}분</strong> (상담 포함)
                      </p>
                    </div>

                    {/* 가능 시간 목록 (시간 탭 시 해당 시간 상세 페이지로 이동) */}
                    <div className="space-y-1.5">
                      <p className="flex items-center gap-1 text-xs font-semibold text-slate-700">
                        <Clock className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                        예약 가능 빈 시간 ({slotOptions.length}개) — 시간을 눌러 상세 보기
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {slotOptions.map(({ slot, discount }) => (
                          <Link
                            key={slot.id}
                            to={`/slots/${slot.id}`}
                            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-brand ${
                              discount
                                ? 'border-brand bg-brand-light text-brand-dark hover:bg-brand hover:text-white'
                                : 'border-slate-300 bg-white text-slate-800 hover:border-brand hover:text-brand-dark'
                            }`}
                          >
                            <span>{formatKstSlotLabel(slot.starts_at)}</span>
                            {discount && (
                              <span className="rounded bg-brand px-1.5 py-0.5 text-[10px] font-bold text-white">
                                할인
                              </span>
                            )}
                          </Link>
                        ))}
                      </div>
                    </div>

                    {/* 하단: 가격 (할인 조건 충족 시간이 있을 때만 할인 정보 함께 표시) */}
                    {representativeDiscount ? (
                      <div className="space-y-1.5 rounded-xl border border-brand-border bg-brand-light/50 p-3">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-xs text-slate-500 line-through">
                            정가 {formatKrw(treatment.price)}
                          </span>
                          <span className="text-lg font-bold text-brand-dark">
                            {formatKrw(representativeDiscount.discount_price)}
                          </span>
                          <span className="text-[11px] text-slate-600">(부가세 포함)</span>
                        </div>
                        <dl className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 text-[11px] text-slate-700">
                          <dt className="font-semibold text-slate-600">대상</dt>
                          <dd className="break-words">{representativeDiscount.target}</dd>
                          <dt className="font-semibold text-slate-600">기간</dt>
                          <dd>
                            {formatShortDate(representativeDiscount.start_date)} ~{' '}
                            {formatShortDate(representativeDiscount.end_date)}
                          </dd>
                          <dt className="font-semibold text-slate-600">요일</dt>
                          <dd>{formatWeekdays(representativeDiscount.weekdays)}</dd>
                          <dt className="font-semibold text-slate-600">시간</dt>
                          <dd>
                            {formatTimeShort(representativeDiscount.start_time)} ~{' '}
                            {formatTimeShort(representativeDiscount.end_time)}
                          </dd>
                        </dl>
                      </div>
                    ) : (
                      <div className="flex items-baseline gap-1.5 pt-0.5">
                        <span className="text-lg font-bold text-slate-900">
                          {formatKrw(treatment.price)}
                        </span>
                        <span className="text-xs text-slate-500">비급여 총액 (부가세 포함)</span>
                      </div>
                    )}
                  </article>
                </li>
              )
            )}
          </ul>
        )}
      </main>

      <footer className="border-t border-slate-100 bg-white">
        <div className="mx-auto max-w-md px-4 py-5 space-y-2.5 text-center">
          <p className="text-[11px] leading-relaxed text-slate-400">
            {SITE_CONFIG.bookingDisclaimer}
          </p>
          <div className="flex items-center justify-center gap-2 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-700">
              {SITE_CONFIG.name} {SITE_CONFIG.nameEn}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>검색·연결 전용</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <a
              href="https://teumview-guide.vercel.app/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-slate-300 underline-offset-2 hover:text-brand-dark"
            >
              이용 안내
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
