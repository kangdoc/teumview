import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Info, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  buildKstIso,
  formatKstSlotLabel,
  getKstDateString,
  getKstParts,
  getSlotTimeOptions,
} from '../../lib/time';
import { toKoreanErrorMessage } from '../../lib/validation';
import { useAuth } from '../../contexts/AuthContext';
import type { Slot, Treatment } from '../../types/database';
import { StatusBadge } from '../../components/StatusBadge';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateViews';

type DayTab = 'today' | 'tomorrow';

export default function ClinicSlotsPage() {
  const { clinic, clinicLoading } = useAuth();
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedTreatmentId, setSelectedTreatmentId] = useState<string>('');
  const [dayTab, setDayTab] = useState<DayTab>('today');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const allTimeOptions = useMemo(() => getSlotTimeOptions(), []);
  const todayStr = getKstDateString(0);
  const tomorrowStr = getKstDateString(1);
  const targetDateStr = dayTab === 'today' ? todayStr : tomorrowStr;

  const fetchData = useCallback(async () => {
    if (!supabase || !clinic) return;
    setLoading(true);
    setError(null);
    try {
      const [treatRes, slotRes] = await Promise.all([
        supabase
          .from('treatments')
          .select('*')
          .eq('clinic_id', clinic.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('slots')
          .select('*')
          .eq('clinic_id', clinic.id)
          .gte('starts_at', new Date(Date.now() - 60_000).toISOString())
          .order('starts_at', { ascending: true }),
      ]);

      if (treatRes.error) {
        setError(toKoreanErrorMessage(treatRes.error));
        return;
      }
      if (slotRes.error) {
        setError(toKoreanErrorMessage(slotRes.error));
        return;
      }

      const loadedTreatments = (treatRes.data as Treatment[]) ?? [];
      setTreatments(loadedTreatments);
      setSlots((slotRes.data as Slot[]) ?? []);

      setSelectedTreatmentId((prev) => {
        if (prev && loadedTreatments.some((t) => t.id === prev)) return prev;
        const firstApproved = loadedTreatments.find((t) => t.status === 'approved');
        return firstApproved?.id ?? loadedTreatments[0]?.id ?? '';
      });
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [clinic]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const selectedTreatment = treatments.find((t) => t.id === selectedTreatmentId) ?? null;

  // 선택된 시술 + 선택된 날짜의 기존 슬롯 맵 (HH:MM -> Slot)
  const existingByTime = useMemo(() => {
    const map = new Map<string, Slot>();
    for (const slot of slots) {
      if (slot.treatment_id !== selectedTreatmentId) continue;
      const parts = getKstParts(slot.starts_at);
      if (parts.dateStr === targetDateStr) {
        map.set(parts.timeStr, slot);
      }
    }
    return map;
  }, [slots, selectedTreatmentId, targetDateStr]);

  // 오늘 탭에서는 이미 지난 시간을 숨김
  const visibleTimeOptions = useMemo(() => {
    const nowMs = Date.now();
    return allTimeOptions.filter((timeStr) => {
      if (dayTab === 'tomorrow') return true;
      const slotMs = new Date(buildKstIso(todayStr, timeStr)).getTime();
      return slotMs > nowMs;
    });
  }, [allTimeOptions, dayTab, todayStr]);

  const treatmentNameMap = useMemo(() => {
    const map = new Map<string, Treatment>();
    for (const t of treatments) map.set(t.id, t);
    return map;
  }, [treatments]);

  async function handleQuickRegister(timeStr: string) {
    if (!supabase || !clinic || !selectedTreatmentId) return;

    const existing = existingByTime.get(timeStr);
    const key = `${targetDateStr}-${timeStr}`;
    setBusyKey(key);
    setError(null);
    setNotice(null);

    try {
      if (existing) {
        if (!existing.is_open) {
          const { error: reopenError } = await supabase
            .from('slots')
            .update({ is_open: true })
            .eq('id', existing.id);
          if (reopenError) {
            setError(toKoreanErrorMessage(reopenError));
            return;
          }
          setNotice(`${dayTab === 'today' ? '오늘' : '내일'} ${timeStr} 빈 시간을 다시 열었습니다.`);
          await fetchData();
        }
        return;
      }

      const startsAt = buildKstIso(targetDateStr, timeStr);
      const { error: insertError } = await supabase.from('slots').insert({
        clinic_id: clinic.id,
        treatment_id: selectedTreatmentId,
        starts_at: startsAt,
        is_open: true,
      });
      if (insertError) {
        setError(toKoreanErrorMessage(insertError));
        return;
      }

      setNotice(
        `${selectedTreatment?.name ?? ''} · ${dayTab === 'today' ? '오늘' : '내일'} ${timeStr} 등록 완료!`
      );
      await fetchData();
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleOpen(slot: Slot) {
    if (!supabase) return;
    setBusyKey(slot.id);
    setError(null);
    setNotice(null);
    try {
      const nextOpen = !slot.is_open;
      const { error: updateError } = await supabase
        .from('slots')
        .update({ is_open: nextOpen })
        .eq('id', slot.id);
      if (updateError) {
        setError(toKoreanErrorMessage(updateError));
        return;
      }
      setNotice(
        nextOpen
          ? `${formatKstSlotLabel(slot.starts_at)} 빈 시간을 다시 열었습니다.`
          : `${formatKstSlotLabel(slot.starts_at)} 빈 시간을 마감했습니다.`
      );
      await fetchData();
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeleteSlot(slot: Slot) {
    if (!supabase) return;
    setBusyKey(slot.id);
    setError(null);
    setNotice(null);
    try {
      const { error: deleteError } = await supabase.from('slots').delete().eq('id', slot.id);
      if (deleteError) {
        setError(toKoreanErrorMessage(deleteError));
        return;
      }
      setNotice(`${formatKstSlotLabel(slot.starts_at)} 항목을 삭제했습니다.`);
      await fetchData();
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  if (clinicLoading) {
    return <LoadingView label="병원 정보를 확인하는 중입니다..." />;
  }

  if (!clinic) {
    return (
      <EmptyView
        title="병원 정보를 먼저 등록해 주세요"
        description="빈 시간을 등록하려면 먼저 병원 기본 정보를 저장해야 합니다."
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

  if (loading && treatments.length === 0) {
    return <LoadingView label="시술과 빈 시간을 불러오는 중입니다..." />;
  }

  if (treatments.length === 0) {
    return (
      <EmptyView
        title="등록된 시술이 없습니다"
        description="빈 시간을 등록하기 전에 먼저 시술을 1개 이상 추가해 주세요."
        action={
          <Link
            to="/clinic/treatments"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-5 text-sm font-semibold text-white"
          >
            시술 등록하러 가기
          </Link>
        }
      />
    );
  }

  const upcomingSlots = slots.filter((s) => new Date(s.starts_at).getTime() > Date.now());

  return (
    <section aria-labelledby="slots-heading" className="space-y-5">
      <div className="space-y-1">
        <h1 id="slots-heading" className="text-xl font-bold text-slate-900">
          빈 시간 빠른 등록
        </h1>
        <p className="text-sm text-slate-600">
          시술 → 오늘/내일 → 시간 버튼을 누르면 바로 등록됩니다. (한국 시간 기준)
        </p>
      </div>

      {(clinic.status !== 'approved' ||
        (selectedTreatment && selectedTreatment.status !== 'approved')) && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            현재 병원 또는 선택된 시술이 아직 <strong>승인 완료</strong> 상태가 아닙니다. 빈 시간은
            미리 등록할 수 있지만, 관리자 승인 후에 환자 검색 화면에 노출됩니다.
          </p>
        </div>
      )}

      {/* 1단계: 시술 선택 */}
      <fieldset className="space-y-2">
        <legend className="text-sm font-bold text-slate-900">1. 시술 선택</legend>
        <div className="flex flex-wrap gap-2">
          {treatments.map((t) => {
            const active = t.id === selectedTreatmentId;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedTreatmentId(t.id);
                  setNotice(null);
                }}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-semibold transition ${
                  active
                    ? 'border-brand bg-brand text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="truncate max-w-[180px]">{t.name}</span>
                {t.status !== 'approved' && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {t.status === 'pending' ? '대기' : '반려'}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* 2단계: 오늘 / 내일 */}
      <fieldset className="space-y-2">
        <legend className="text-sm font-bold text-slate-900">2. 날짜 선택</legend>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            aria-pressed={dayTab === 'today'}
            onClick={() => {
              setDayTab('today');
              setNotice(null);
            }}
            className={`min-h-12 rounded-xl border text-sm font-semibold transition ${
              dayTab === 'today'
                ? 'border-brand bg-brand-light text-brand-dark'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            오늘 ({todayStr.slice(5).replace('-', '/')})
          </button>
          <button
            type="button"
            aria-pressed={dayTab === 'tomorrow'}
            onClick={() => {
              setDayTab('tomorrow');
              setNotice(null);
            }}
            className={`min-h-12 rounded-xl border text-sm font-semibold transition ${
              dayTab === 'tomorrow'
                ? 'border-brand bg-brand-light text-brand-dark'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            내일 ({tomorrowStr.slice(5).replace('-', '/')})
          </button>
        </div>
      </fieldset>

      {/* 3단계: 시간 버튼 탭 → 즉시 등록 */}
      <fieldset className="space-y-2">
        <legend className="text-sm font-bold text-slate-900">
          3. 시간 선택 <span className="text-xs font-normal text-slate-500">(누르면 바로 등록)</span>
        </legend>

        {visibleTimeOptions.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-sm text-slate-600">
            오늘 선택 가능한 시간이 모두 지났습니다. <strong>내일</strong>을 선택해 주세요.
          </p>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {visibleTimeOptions.map((timeStr) => {
              const existing = existingByTime.get(timeStr);
              const isOpen = existing?.is_open === true;
              const isClosed = existing?.is_open === false;
              const isBusy = busyKey === `${targetDateStr}-${timeStr}`;

              return (
                <button
                  key={timeStr}
                  type="button"
                  disabled={isBusy || isOpen}
                  aria-label={`${dayTab === 'today' ? '오늘' : '내일'} ${timeStr} ${
                    isOpen ? '등록됨' : isClosed ? '다시 열기' : '등록'
                  }`}
                  onClick={() => void handleQuickRegister(timeStr)}
                  className={`flex min-h-12 flex-col items-center justify-center rounded-xl border text-sm font-semibold transition ${
                    isOpen
                      ? 'border-brand bg-brand text-white cursor-default'
                      : isClosed
                        ? 'border-slate-300 bg-slate-100 text-slate-500 hover:border-brand hover:text-brand-dark'
                        : 'border-slate-300 bg-white text-slate-800 hover:border-brand hover:bg-brand-light'
                  } disabled:opacity-90`}
                >
                  <span>{timeStr}</span>
                  {isOpen && (
                    <span className="flex items-center gap-0.5 text-[10px] font-medium">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      열림
                    </span>
                  )}
                  {isClosed && <span className="text-[10px] font-medium">마감</span>}
                </button>
              );
            })}
          </div>
        )}
      </fieldset>

      {error && <ErrorView message={error} onRetry={() => void fetchData()} />}

      {notice && (
        <p
          role="status"
          className="rounded-xl border border-brand-border bg-brand-light px-3.5 py-3 text-sm font-medium text-brand-dark"
        >
          {notice}
        </p>
      )}

      {/* 등록된 빈 시간 목록 + 마감 버튼 */}
      <div className="space-y-3 pt-2 border-t border-slate-200">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">등록된 빈 시간</h2>
          <span className="text-xs text-slate-500">앞으로 예정된 시간만 표시</span>
        </div>

        {upcomingSlots.length === 0 ? (
          <EmptyView
            title="예정된 빈 시간이 없습니다"
            description="위 시간 버튼을 눌러 첫 빈 시간을 등록해 보세요."
          />
        ) : (
          <ul className="space-y-2.5" aria-label="등록된 빈 시간 목록">
            {upcomingSlots.map((slot) => {
              const treatment = treatmentNameMap.get(slot.treatment_id);
              const busy = busyKey === slot.id;

              return (
                <li
                  key={slot.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                    slot.is_open
                      ? 'border-slate-200 bg-white'
                      : 'border-slate-200 bg-slate-50 opacity-80'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900">
                        {formatKstSlotLabel(slot.starts_at)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          slot.is_open
                            ? 'bg-brand-light text-brand-dark'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {slot.is_open ? '열림' : '마감됨'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-600">
                      <span className="truncate">{treatment?.name ?? '삭제된 시술'}</span>
                      {treatment && treatment.status !== 'approved' && (
                        <StatusBadge status={treatment.status} />
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleOpen(slot)}
                      className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold transition disabled:opacity-60 ${
                        slot.is_open
                          ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                          : 'bg-brand text-white hover:bg-brand-dark'
                      }`}
                    >
                      {slot.is_open ? '마감' : '다시 열기'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`${formatKstSlotLabel(slot.starts_at)} 빈 시간 삭제`}
                      onClick={() => void handleDeleteSlot(slot)}
                      className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-60"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
