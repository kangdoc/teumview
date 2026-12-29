import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  XCircle,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  LogOut,
  Search,
  Building2,
  Info,
} from 'lucide-react';
import { SITE_CONFIG } from '../../config/site';
import { formatClinicRegion } from '../../config/regions';
import { supabase } from '../../lib/supabase';
import {
  formatKrw,
  formatShortDate,
  formatTimeShort,
  formatWeekdays,
} from '../../lib/time';
import {
  CLICK_DISCLAIMER,
  STATS_PERIOD_LABELS,
  emptyClickCounts,
  getKst30DaysStartIso,
  isEventInPeriod,
  type ClickCounts,
  type StatsPeriod,
} from '../../lib/clicks';
import { toKoreanErrorMessage } from '../../lib/validation';
import { useAuth } from '../../contexts/AuthContext';
import type { ClickEvent, Clinic, Discount, Treatment } from '../../types/database';
import { StatusBadge } from '../../components/StatusBadge';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateViews';

type ApprovalTable = 'clinics' | 'treatments' | 'discounts';
type AdminTab = ApprovalTable | 'clicks';
type FilterMode = 'pending' | 'all';

export default function AdminPage() {
  const { user, isAdmin, loading: authLoading, clinicLoading, signOut } = useAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState<AdminTab>('clinics');
  const [filterMode, setFilterMode] = useState<FilterMode>('pending');

  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [clickEvents, setClickEvents] = useState<ClickEvent[]>([]);
  const [statsPeriod, setStatsPeriod] = useState<StatsPeriod>('30d');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [rejectTargetKey, setRejectTargetKey] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    if (!supabase || !isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const [clinicsRes, treatmentsRes, discountsRes, clicksRes] = await Promise.all([
        supabase.from('clinics').select('*').order('created_at', { ascending: false }),
        supabase.from('treatments').select('*').order('updated_at', { ascending: false }),
        supabase.from('discounts').select('*').order('updated_at', { ascending: false }),
        supabase
          .from('click_events')
          .select('id, clinic_id, treatment_id, type, created_at')
          .gte('created_at', getKst30DaysStartIso())
          .order('created_at', { ascending: false }),
      ]);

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

      setClinics((clinicsRes.data as Clinic[]) ?? []);
      setTreatments((treatmentsRes.data as Treatment[]) ?? []);
      setDiscounts((discountsRes.data as Discount[]) ?? []);
      setClickEvents(clicksRes.error ? [] : ((clicksRes.data as ClickEvent[]) ?? []));
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) {
      void fetchAll();
    }
  }, [isAdmin, fetchAll]);

  const clinicMap = useMemo(() => {
    const map = new Map<string, Clinic>();
    for (const c of clinics) map.set(c.id, c);
    return map;
  }, [clinics]);

  const treatmentMap = useMemo(() => {
    const map = new Map<string, Treatment>();
    for (const t of treatments) map.set(t.id, t);
    return map;
  }, [treatments]);

  const pendingCounts = useMemo(
    () => ({
      clinics: clinics.filter((c) => c.status === 'pending').length,
      treatments: treatments.filter((t) => t.status === 'pending').length,
      discounts: discounts.filter((d) => d.status === 'pending').length,
    }),
    [clinics, treatments, discounts]
  );

  const visibleClinics = useMemo(
    () => (filterMode === 'pending' ? clinics.filter((c) => c.status === 'pending') : clinics),
    [clinics, filterMode]
  );

  const visibleTreatments = useMemo(
    () =>
      filterMode === 'pending' ? treatments.filter((t) => t.status === 'pending') : treatments,
    [treatments, filterMode]
  );

  const visibleDiscounts = useMemo(
    () =>
      filterMode === 'pending' ? discounts.filter((d) => d.status === 'pending') : discounts,
    [discounts, filterMode]
  );

  const clinicClickRows = useMemo(() => {
    const map = new Map<string, ClickCounts>();
    for (const ev of clickEvents) {
      if (!isEventInPeriod(ev.created_at, statsPeriod)) continue;
      const cur = map.get(ev.clinic_id) ?? emptyClickCounts();
      if (ev.type === 'call') cur.call += 1;
      else if (ev.type === 'booking') cur.booking += 1;
      cur.total = cur.call + cur.booking;
      map.set(ev.clinic_id, cur);
    }

    const rows = clinics.map((c) => ({
      clinic: c,
      counts: map.get(c.id) ?? emptyClickCounts(),
    }));
    rows.sort((a, b) => {
      if (b.counts.total !== a.counts.total) return b.counts.total - a.counts.total;
      return a.clinic.name.localeCompare(b.clinic.name, 'ko');
    });
    return rows;
  }, [clinics, clickEvents, statsPeriod]);

  async function handleApprove(table: ApprovalTable, id: string, label: string) {
    if (!supabase) return;
    const key = `${table}:${id}`;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    setRejectTargetKey(null);
    try {
      const { error: updateError } = await supabase
        .from(table)
        .update({ status: 'approved', reject_reason: null })
        .eq('id', id);
      if (updateError) {
        setError(toKoreanErrorMessage(updateError));
        return;
      }
      setNotice(`"${label}" 항목을 승인했습니다.`);
      await fetchAll();
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  function openRejectForm(table: ApprovalTable, id: string) {
    setRejectTargetKey(`${table}:${id}`);
    setRejectReason('');
    setRejectError(null);
    setNotice(null);
  }

  async function handleConfirmReject(table: ApprovalTable, id: string, label: string) {
    if (!supabase) return;
    const trimmed = rejectReason.trim();
    if (!trimmed) {
      setRejectError('반려 사유를 입력해 주세요.');
      return;
    }

    const key = `${table}:${id}`;
    setBusyKey(key);
    setRejectError(null);
    setError(null);
    setNotice(null);
    try {
      const { error: updateError } = await supabase
        .from(table)
        .update({ status: 'rejected', reject_reason: trimmed })
        .eq('id', id);
      if (updateError) {
        setRejectError(toKoreanErrorMessage(updateError));
        return;
      }
      setRejectTargetKey(null);
      setRejectReason('');
      setNotice(`"${label}" 항목을 반려했습니다.`);
      await fetchAll();
    } catch (err) {
      setRejectError(toKoreanErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSignOut() {
    await signOut();
    navigate('/clinic/login');
  }

  function renderActionButtons(table: ApprovalTable, id: string, label: string, status: string) {
    const key = `${table}:${id}`;
    const isBusy = busyKey === key;
    const isRejecting = rejectTargetKey === key;

    return (
      <div className="space-y-2.5 pt-2 border-t border-slate-100">
        {isRejecting ? (
          <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3">
            <label
              htmlFor={`reject-reason-${key}`}
              className="block text-xs font-semibold text-red-900"
            >
              반려 사유 (필수)
            </label>
            <textarea
              id={`reject-reason-${key}`}
              rows={2}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="예: 부작용·주의사항 설명을 구체적으로 보완해 주세요."
              className="w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-200"
            />
            {rejectError && (
              <p role="alert" className="text-xs font-medium text-red-700">
                {rejectError}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setRejectTargetKey(null);
                  setRejectError(null);
                }}
                className="min-h-10 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                취소
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleConfirmReject(table, id, label)}
                className="min-h-10 rounded-lg bg-red-600 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {isBusy ? '처리 중...' : '반려 확정'}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isBusy || status === 'approved'}
              onClick={() => void handleApprove(table, id, label)}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand px-3 text-sm font-semibold text-white transition hover:bg-brand-dark disabled:bg-slate-200 disabled:text-slate-500"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {status === 'approved' ? '승인됨' : isBusy ? '처리 중...' : '승인'}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => openRejectForm(table, id)}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-red-300 bg-white px-3 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60"
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              반려
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-lg font-bold tracking-tight text-slate-900">
              {SITE_CONFIG.name}
            </span>
            <span className="text-xs font-medium text-brand">{SITE_CONFIG.nameEn}</span>
            <span className="ml-1 rounded bg-brand-light px-1.5 py-0.5 text-[11px] font-semibold text-brand-dark">
              관리자
            </span>
          </Link>

          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              to="/"
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700"
              aria-label="환자 화면으로 이동"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              환자
            </Link>
            <Link
              to="/clinic/slots"
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700"
              aria-label="병원 화면으로 이동"
            >
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              병원
            </Link>
            {user && (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-2 text-xs font-medium text-slate-700"
                aria-label="로그아웃"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-5 space-y-5">
        {authLoading || clinicLoading ? (
          <LoadingView label="관리자 권한을 확인하는 중입니다..." />
        ) : !user ? (
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center">
            <ShieldAlert className="mx-auto h-9 w-9 text-brand" aria-hidden="true" />
            <h1 className="text-lg font-bold text-slate-900">관리자 로그인이 필요합니다</h1>
            <p className="text-sm leading-relaxed text-slate-600">
              Supabase <code>admins</code> 테이블에 등록된 관리자 계정으로 로그인해 주세요.
            </p>
            <Link
              to="/clinic/login"
              state={{ from: '/admin' }}
              className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-4 text-base font-semibold text-white hover:bg-brand-dark"
            >
              관리자 계정으로 로그인
            </Link>
          </section>
        ) : !isAdmin ? (
          <section
            role="alert"
            className="space-y-4 rounded-2xl border border-red-200 bg-red-50 p-5 text-center"
          >
            <ShieldAlert className="mx-auto h-9 w-9 text-red-600" aria-hidden="true" />
            <h1 className="text-lg font-bold text-red-900">관리자 권한이 없습니다</h1>
            <p className="text-sm leading-relaxed text-red-800">
              현재 로그인한 계정(<strong>{user.email}</strong>)은 관리자로 등록되어 있지 않습니다.
              다른 계정으로 로그인해 주세요.
            </p>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-red-600 px-5 text-sm font-semibold text-white"
            >
              로그아웃 후 다시 로그인
            </button>
          </section>
        ) : (
          <section aria-labelledby="admin-heading" className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <h1 id="admin-heading" className="text-xl font-bold text-slate-900">
                  승인 관리
                </h1>
                <p className="text-xs text-slate-600">
                  병원은 최초 1회 승인하고, 즉시 공개되는 시술·할인은 사후 검수합니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchAll()}
                disabled={loading}
                className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                새로고침
              </button>
            </div>

            {/* 분류 탭 */}
            <div
              role="tablist"
              aria-label="관리 항목 선택"
              className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
            >
              {(
                [
                  { id: 'clinics', label: '병원', count: pendingCounts.clinics },
                  { id: 'treatments', label: '시술', count: pendingCounts.treatments },
                  { id: 'discounts', label: '할인', count: pendingCounts.discounts },
                  { id: 'clicks', label: '클릭 수', count: null },
                ] as const
              ).map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setTab(item.id);
                      if (item.id !== 'clicks') {
                        setFilterMode(item.id === 'clinics' ? 'pending' : 'all');
                      }
                      setRejectTargetKey(null);
                      setRejectError(null);
                    }}
                    className={`flex min-h-11 items-center justify-center gap-1 rounded-lg px-1 text-xs font-semibold transition ${
                      active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.count !== null && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          item.count > 0
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* 승인 대기 / 전체 필터 (클릭 수 탭에서는 기간 필터 표시) */}
            {tab === 'clicks' ? (
              <div className="space-y-3">
                <p
                  role="note"
                  className="flex items-start gap-2 rounded-xl border border-brand-border bg-brand-light px-3.5 py-3 text-xs font-medium leading-relaxed text-brand-dark"
                >
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                  <span>
                    {CLICK_DISCLAIMER} 클릭 수는 검색 정렬과 과금에 사용되지 않습니다.
                  </span>
                </p>
                <div className="flex items-center gap-2">
                  {(['today', '7d', '30d'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={statsPeriod === p}
                      onClick={() => setStatsPeriod(p)}
                      className={`min-h-10 rounded-full border px-4 text-xs font-semibold transition ${
                        statsPeriod === p
                          ? 'border-brand bg-brand text-white'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {STATS_PERIOD_LABELS[p]}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={filterMode === 'pending'}
                  onClick={() => setFilterMode('pending')}
                  className={`min-h-10 rounded-full border px-4 text-xs font-semibold transition ${
                    filterMode === 'pending'
                      ? 'border-brand bg-brand text-white'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  승인 대기만
                </button>
                <button
                  type="button"
                  aria-pressed={filterMode === 'all'}
                  onClick={() => setFilterMode('all')}
                  className={`min-h-10 rounded-full border px-4 text-xs font-semibold transition ${
                    filterMode === 'all'
                      ? 'border-brand bg-brand text-white'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  전체 보기
                </button>
              </div>
            )}

            {notice && (
              <p
                role="status"
                className="flex items-start gap-2 rounded-xl border border-brand-border bg-brand-light px-3.5 py-3 text-sm font-medium text-brand-dark"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                <span>{notice}</span>
              </p>
            )}

            {error && <ErrorView message={error} onRetry={() => void fetchAll()} />}

            {loading ? (
              <LoadingView label="목록을 불러오는 중입니다..." />
            ) : tab === 'clicks' ? (
              clinicClickRows.length === 0 ? (
                <EmptyView title="등록된 병원이 없습니다" />
              ) : (
                <ul className="space-y-2.5" aria-label="병원별 클릭 수 합계">
                  {clinicClickRows.map(({ clinic, counts }) => (
                    <li
                      key={clinic.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {formatClinicRegion(clinic.sido, clinic.district, clinic.dong)}
                          </span>
                          <h2 className="mt-1 text-base font-bold text-slate-900 break-words">
                            {clinic.name}
                          </h2>
                        </div>
                        <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-900">
                          합계 {counts.total}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-slate-50 px-3 py-2 text-slate-700">
                          전화 클릭 <strong className="ml-1 text-slate-900">{counts.call}</strong>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-3 py-2 text-slate-700">
                          예약 클릭 <strong className="ml-1 text-slate-900">{counts.booking}</strong>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            ) : tab === 'clinics' ? (
              visibleClinics.length === 0 ? (
                <EmptyView
                  title={
                    filterMode === 'pending'
                      ? '승인 대기 중인 병원이 없습니다'
                      : '등록된 병원이 없습니다'
                  }
                />
              ) : (
                <ul className="space-y-3" aria-label="병원 승인 목록">
                  {visibleClinics.map((c) => (
                    <li
                      key={c.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                            {formatClinicRegion(c.sido, c.district, c.dong)}
                          </span>
                          <h2 className="mt-1 text-base font-bold text-slate-900 break-words">
                            {c.name}
                          </h2>
                        </div>
                        <StatusBadge status={c.status} />
                      </div>

                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-slate-700">
                        <dt className="font-semibold text-slate-500">주소</dt>
                        <dd className="break-words">{c.address}</dd>
                        <dt className="font-semibold text-slate-500">전화</dt>
                        <dd>{c.phone}</dd>
                        <dt className="font-semibold text-slate-500">위치</dt>
                        <dd>
                          {c.lat !== null && c.lng !== null
                            ? `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`
                            : '미등록 (지역 검색만 사용)'}
                        </dd>
                        <dt className="font-semibold text-slate-500">예약링크</dt>
                        <dd className="min-w-0">
                          <a
                            href={c.booking_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 break-all text-brand-dark underline"
                          >
                            {c.booking_url}
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        </dd>
                      </dl>

                      {c.status === 'rejected' && c.reject_reason && (
                        <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-800">
                          <strong>기존 반려 사유:</strong> {c.reject_reason}
                        </p>
                      )}

                      {renderActionButtons('clinics', c.id, c.name, c.status)}
                    </li>
                  ))}
                </ul>
              )
            ) : tab === 'treatments' ? (
              visibleTreatments.length === 0 ? (
                <EmptyView
                  title={
                    filterMode === 'pending'
                      ? '승인 대기 중인 시술이 없습니다'
                      : '등록된 시술이 없습니다'
                  }
                />
              ) : (
                <ul className="space-y-3" aria-label="시술 승인 목록">
                  {visibleTreatments.map((t) => {
                    const clinic = clinicMap.get(t.clinic_id);
                    return (
                      <li
                        key={t.id}
                        className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-500 truncate">
                              {clinic?.name ?? '알 수 없는 병원'} · {t.category}
                            </p>
                            <h2 className="mt-0.5 text-base font-bold text-slate-900 break-words">
                              {t.name}
                            </h2>
                          </div>
                          <StatusBadge status={t.status} />
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
                          <span>
                            가격: <strong className="text-slate-900">{formatKrw(t.price)}</strong>{' '}
                            (부가세 포함)
                          </span>
                          <span>
                            소요시간: <strong className="text-slate-900">{t.duration_min}분</strong>{' '}
                            (상담 포함)
                          </span>
                        </div>

                        <p className="rounded-lg bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-700 break-words">
                          <strong>부작용·주의사항:</strong> {t.caution}
                        </p>

                        {t.status === 'rejected' && t.reject_reason && (
                          <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-800">
                            <strong>기존 반려 사유:</strong> {t.reject_reason}
                          </p>
                        )}

                        {renderActionButtons('treatments', t.id, t.name, t.status)}
                      </li>
                    );
                  })}
                </ul>
              )
            ) : visibleDiscounts.length === 0 ? (
              <EmptyView
                title={
                  filterMode === 'pending'
                    ? '승인 대기 중인 할인이 없습니다'
                    : '등록된 할인이 없습니다'
                }
              />
            ) : (
              <ul className="space-y-3" aria-label="할인 승인 목록">
                {visibleDiscounts.map((d) => {
                  const treatment = treatmentMap.get(d.treatment_id);
                  const clinic = treatment ? clinicMap.get(treatment.clinic_id) : undefined;
                  const label = `${treatment?.name ?? '시술'} 할인`;

                  return (
                    <li
                      key={d.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-500 truncate">
                            {clinic?.name ?? '알 수 없는 병원'}
                          </p>
                          <h2 className="mt-0.5 text-base font-bold text-slate-900 break-words">
                            {treatment?.name ?? '삭제된 시술'}
                          </h2>
                          <div className="mt-1 flex flex-wrap items-baseline gap-2">
                            {treatment && (
                              <span className="text-xs text-slate-400 line-through">
                                정가 {formatKrw(treatment.price)}
                              </span>
                            )}
                            <span className="text-base font-bold text-brand-dark">
                              할인가 {formatKrw(d.discount_price)}
                            </span>
                          </div>
                        </div>
                        <StatusBadge status={d.status} />
                      </div>

                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                        <dt className="font-semibold text-slate-500">대상</dt>
                        <dd className="break-words">{d.target}</dd>
                        <dt className="font-semibold text-slate-500">기간</dt>
                        <dd>
                          {formatShortDate(d.start_date)} ~ {formatShortDate(d.end_date)}
                        </dd>
                        <dt className="font-semibold text-slate-500">요일</dt>
                        <dd>{formatWeekdays(d.weekdays)}</dd>
                        <dt className="font-semibold text-slate-500">시간</dt>
                        <dd>
                          {formatTimeShort(d.start_time)} ~ {formatTimeShort(d.end_time)}
                        </dd>
                      </dl>

                      {d.status === 'rejected' && d.reject_reason && (
                        <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-800">
                          <strong>기존 반려 사유:</strong> {d.reject_reason}
                        </p>
                      )}

                      {renderActionButtons('discounts', d.id, label, d.status)}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
