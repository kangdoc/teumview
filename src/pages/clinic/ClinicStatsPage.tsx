import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Info, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  CLICK_DISCLAIMER,
  STATS_PERIOD_LABELS,
  emptyClickCounts,
  getKst30DaysStartIso,
  isEventInPeriod,
  summarizeClicks,
  type ClickCounts,
  type StatsPeriod,
} from '../../lib/clicks';
import { toKoreanErrorMessage } from '../../lib/validation';
import { useAuth } from '../../contexts/AuthContext';
import type { ClickEvent, Treatment } from '../../types/database';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateViews';

export default function ClinicStatsPage() {
  const { clinic, clinicLoading } = useAuth();
  const [events, setEvents] = useState<ClickEvent[]>([]);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [period, setPeriod] = useState<StatsPeriod>('30d');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    if (!supabase || !clinic) return;
    setLoading(true);
    setError(null);
    try {
      const startIso = getKst30DaysStartIso();
      const [eventsRes, treatsRes] = await Promise.all([
        supabase
          .from('click_events')
          .select('id, clinic_id, treatment_id, type, created_at')
          .eq('clinic_id', clinic.id)
          .gte('created_at', startIso)
          .order('created_at', { ascending: false }),
        supabase
          .from('treatments')
          .select('*')
          .eq('clinic_id', clinic.id)
          .order('name', { ascending: true }),
      ]);

      if (eventsRes.error) {
        setError(toKoreanErrorMessage(eventsRes.error));
        return;
      }
      if (treatsRes.error) {
        setError(toKoreanErrorMessage(treatsRes.error));
        return;
      }

      setEvents((eventsRes.data as ClickEvent[]) ?? []);
      setTreatments((treatsRes.data as Treatment[]) ?? []);
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [clinic]);

  useEffect(() => {
    void fetchStats();
  }, [fetchStats]);

  const summaries = useMemo(
    () => ({
      today: summarizeClicks(events, 'today'),
      '7d': summarizeClicks(events, '7d'),
      '30d': summarizeClicks(events, '30d'),
    }),
    [events]
  );

  const treatmentStats = useMemo(() => {
    const map = new Map<string, ClickCounts>();
    for (const ev of events) {
      if (!isEventInPeriod(ev.created_at, period)) continue;
      const cur = map.get(ev.treatment_id) ?? emptyClickCounts();
      if (ev.type === 'call') cur.call += 1;
      else if (ev.type === 'booking') cur.booking += 1;
      cur.total = cur.call + cur.booking;
      map.set(ev.treatment_id, cur);
    }

    const rows = treatments.map((t) => ({
      treatment: t,
      counts: map.get(t.id) ?? emptyClickCounts(),
    }));
    rows.sort((a, b) => {
      if (b.counts.total !== a.counts.total) return b.counts.total - a.counts.total;
      return a.treatment.name.localeCompare(b.treatment.name, 'ko');
    });
    return rows;
  }, [events, treatments, period]);

  if (clinicLoading) {
    return <LoadingView label="병원 정보를 확인하는 중입니다..." />;
  }

  if (!clinic) {
    return (
      <EmptyView
        title="병원 정보를 먼저 등록해 주세요"
        description="병원을 등록하면 전화·예약 버튼 클릭 수를 확인할 수 있습니다."
        action={
          <Link
            to="/clinic/profile"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-5 text-sm font-semibold text-white"
          >
            병원 정보 등록하기
          </Link>
        }
      />
    );
  }

  return (
    <section aria-labelledby="stats-heading" className="space-y-5">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h1 id="stats-heading" className="text-xl font-bold text-slate-900">
            클릭 수 집계
          </h1>
          <p className="text-xs text-slate-600">한국 시간(Asia/Seoul) 기준 단순 집계입니다.</p>
        </div>
        <button
          type="button"
          onClick={() => void fetchStats()}
          disabled={loading}
          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          새로고침
        </button>
      </div>

      {/* 필수 안내 문구 */}
      <p
        role="note"
        className="flex items-start gap-2 rounded-xl border border-brand-border bg-brand-light px-3.5 py-3 text-xs font-medium leading-relaxed text-brand-dark"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <span>
          {CLICK_DISCLAIMER} 클릭 수는 검색 정렬과 과금에 사용되지 않습니다.
        </span>
      </p>

      {error && <ErrorView message={error} onRetry={() => void fetchStats()} />}

      {loading ? (
        <LoadingView label="클릭 수를 불러오는 중입니다..." />
      ) : (
        <>
          {/* 기간별 요약 카드 (오늘 / 최근 7일 / 최근 30일) */}
          <div className="grid grid-cols-3 gap-2" aria-label="기간별 클릭 수 요약">
            {(['today', '7d', '30d'] as const).map((key) => {
              const s = summaries[key];
              const active = period === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPeriod(key)}
                  className={`rounded-2xl border p-3 text-left transition ${
                    active
                      ? 'border-brand bg-brand-light/60'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-600">{STATS_PERIOD_LABELS[key]}</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{s.total}</p>
                  <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-600">
                    <p>전화 {s.call}</p>
                    <p>예약 {s.booking}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* 시술별 합계 */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">시술별 합계</h2>
              <span className="text-xs font-semibold text-brand-dark">
                기준: {STATS_PERIOD_LABELS[period]}
              </span>
            </div>

            {treatments.length === 0 ? (
              <EmptyView
                title="등록된 시술이 없습니다"
                description="시술을 등록하면 시술별 버튼 클릭 수가 집계됩니다."
              />
            ) : (
              <ul className="space-y-2.5" aria-label="시술별 클릭 수 합계">
                {treatmentStats.map(({ treatment, counts }) => (
                  <li
                    key={treatment.id}
                    className="rounded-2xl border border-slate-200 bg-white p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                          {treatment.category}
                        </span>
                        <h3 className="mt-1 text-sm font-bold text-slate-900 break-words">
                          {treatment.name}
                        </h3>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-900">
                        합계 {counts.total}
                      </span>
                    </div>
                    <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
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
            )}
          </div>
        </>
      )}
    </section>
  );
}
