import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Pencil, Trash2, Info, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  ALL_WEEKDAYS,
  formatKrw,
  formatShortDate,
  formatTimeShort,
  formatWeekdays,
  getEditCooldownInfo,
  getKstDateString,
} from '../../lib/time';
import { toKoreanErrorMessage, validateProhibitedField } from '../../lib/validation';
import { useAuth } from '../../contexts/AuthContext';
import type { Discount, Treatment } from '../../types/database';
import { StatusBadge } from '../../components/StatusBadge';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateViews';

export default function ClinicDiscountsPage() {
  const { clinic, clinicLoading } = useAuth();
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Discount | null>(null);

  const [treatmentId, setTreatmentId] = useState('');
  const [discountPrice, setDiscountPrice] = useState('');
  const [target, setTarget] = useState('');
  const [startDate, setStartDate] = useState(getKstDateString(0));
  const [endDate, setEndDate] = useState(getKstDateString(7));
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('17:00');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    if (!supabase || !clinic) return;
    setLoading(true);
    setLoadError(null);
    try {
      const { data: treatData, error: treatError } = await supabase
        .from('treatments')
        .select('*')
        .eq('clinic_id', clinic.id)
        .order('created_at', { ascending: false });

      if (treatError) {
        setLoadError(toKoreanErrorMessage(treatError));
        return;
      }

      const loadedTreatments = (treatData as Treatment[]) ?? [];
      setTreatments(loadedTreatments);

      if (loadedTreatments.length === 0) {
        setDiscounts([]);
        return;
      }

      const ids = loadedTreatments.map((t) => t.id);
      const { data: discData, error: discError } = await supabase
        .from('discounts')
        .select('*')
        .in('treatment_id', ids)
        .order('created_at', { ascending: false });

      if (discError) {
        setLoadError(toKoreanErrorMessage(discError));
        return;
      }
      setDiscounts((discData as Discount[]) ?? []);
    } catch (err) {
      setLoadError(toKoreanErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [clinic]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const treatmentMap = useMemo(() => {
    const map = new Map<string, Treatment>();
    for (const t of treatments) map.set(t.id, t);
    return map;
  }, [treatments]);

  const selectedTreatment = treatmentMap.get(treatmentId) ?? null;

  function openNewForm() {
    setEditing(null);
    setTreatmentId(treatments[0]?.id ?? '');
    setDiscountPrice('');
    setTarget('');
    setStartDate(getKstDateString(0));
    setEndDate(getKstDateString(7));
    setWeekdays([1, 2, 3, 4, 5]);
    setStartTime('10:00');
    setEndTime('17:00');
    setFormError(null);
    setNotice(null);
    setFormOpen(true);
  }

  function openEditForm(item: Discount) {
    setEditing(item);
    setTreatmentId(item.treatment_id);
    setDiscountPrice(String(item.discount_price));
    setTarget(item.target);
    setStartDate(item.start_date);
    setEndDate(item.end_date);
    setWeekdays([...item.weekdays].sort((a, b) => a - b));
    setStartTime(formatTimeShort(item.start_time));
    setEndTime(formatTimeShort(item.end_time));
    setFormError(null);
    setNotice(null);
    setFormOpen(true);
  }

  function toggleWeekday(day: number) {
    setWeekdays((prev) =>
      prev.includes(day)
        ? prev.filter((d) => d !== day)
        : [...prev, day].sort((a, b) => a - b)
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    setFormError(null);
    setNotice(null);

    const targetTreatment = treatmentMap.get(treatmentId);
    const priceNum = Number(discountPrice);
    const trimmedTarget = target.trim();

    if (!targetTreatment) {
      setFormError('할인을 적용할 시술을 선택해 주세요.');
      return;
    }
    if (!discountPrice.trim() || !Number.isInteger(priceNum) || priceNum <= 0) {
      setFormError('할인가는 0원보다 큰 정수로 입력해 주세요.');
      return;
    }
    if (priceNum >= targetTreatment.price) {
      setFormError(
        `할인가는 정가(${formatKrw(targetTreatment.price)})보다 작아야 합니다.`
      );
      return;
    }
    if (!trimmedTarget) {
      setFormError('할인 대상을 입력해 주세요.');
      return;
    }
    const targetBlocked = validateProhibitedField('할인 대상', trimmedTarget);
    if (targetBlocked) {
      setFormError(targetBlocked);
      return;
    }
    if (!startDate || !endDate) {
      setFormError('시작일과 종료일을 모두 입력해 주세요.');
      return;
    }
    if (endDate < startDate) {
      setFormError('종료일은 시작일과 같거나 그 이후여야 합니다.');
      return;
    }
    if (weekdays.length === 0) {
      setFormError('적용할 요일을 최소 1개 이상 선택해 주세요.');
      return;
    }
    if (!startTime || !endTime) {
      setFormError('적용 시작 시각과 종료 시각을 모두 입력해 주세요.');
      return;
    }
    if (endTime <= startTime) {
      setFormError('종료 시각은 시작 시각보다 늦어야 합니다.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        discount_price: priceNum,
        target: trimmedTarget,
        start_date: startDate,
        end_date: endDate,
        weekdays: [...weekdays].sort((a, b) => a - b),
        start_time: `${startTime}:00`,
        end_time: `${endTime}:00`,
      };

      if (editing) {
        // 보안: status, reject_reason, treatment_id는 전송하지 않음 (DB 트리거가 관리)
        const { error } = await supabase
          .from('discounts')
          .update(payload)
          .eq('id', editing.id);
        if (error) {
          setFormError(toKoreanErrorMessage(error));
          return;
        }
        setNotice(
          editing.status === 'rejected'
            ? '할인 정보가 수정되어 관리자 재검수(승인 대기) 상태로 전환되었습니다.'
            : '할인 정보가 즉시 반영되었습니다. (다음 수정은 24시간 후 가능)'
        );
      } else {
        const { error } = await supabase.from('discounts').insert({
          treatment_id: treatmentId,
          ...payload,
        });
        if (error) {
          setFormError(toKoreanErrorMessage(error));
          return;
        }
        const targetTreatment = treatmentMap.get(treatmentId);
        setNotice(
          clinic?.status === 'approved' && targetTreatment?.status === 'approved'
            ? '할인 설정이 등록되어 조건에 맞는 빈 시간에 바로 적용됩니다!'
            : '할인 설정이 등록되었습니다. 병원·시술 승인 완료 후 적용됩니다.'
        );
      }

      setFormOpen(false);
      setEditing(null);
      await fetchAll();
    } catch (err) {
      setFormError(toKoreanErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!supabase) return;
    setDeletingId(id);
    setLoadError(null);
    setNotice(null);
    try {
      const { error } = await supabase.from('discounts').delete().eq('id', id);
      if (error) {
        setLoadError(toKoreanErrorMessage(error));
        return;
      }
      setConfirmDeleteId(null);
      setNotice('할인 설정이 삭제되었습니다.');
      await fetchAll();
    } catch (err) {
      setLoadError(toKoreanErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  }

  if (clinicLoading) {
    return <LoadingView label="병원 정보를 확인하는 중입니다..." />;
  }

  if (!clinic) {
    return (
      <EmptyView
        title="병원 정보를 먼저 등록해 주세요"
        description="할인을 설정하려면 먼저 병원 정보와 시술을 등록해야 합니다."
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

  if (!loading && treatments.length === 0) {
    return (
      <EmptyView
        title="먼저 시술을 등록해 주세요"
        description="할인은 등록된 시술을 선택해서 설정할 수 있습니다."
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

  return (
    <section aria-labelledby="discounts-heading" className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 id="discounts-heading" className="text-xl font-bold text-slate-900">
            할인 설정 (선택)
          </h1>
          <p className="text-sm text-slate-600">등록 시 모든 조건 항목이 필수입니다.</p>
        </div>
        {!formOpen && (
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl bg-brand px-3.5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            할인 추가
          </button>
        )}
      </div>

      {notice && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-xl border border-brand-border bg-brand-light px-3.5 py-3 text-sm text-brand-dark"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              {editing ? '할인 수정' : '새 할인 등록'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditing(null);
              }}
              className="min-h-9 rounded-lg px-2.5 text-sm font-medium text-slate-600 hover:bg-slate-200"
            >
              닫기
            </button>
          </div>

          {editing && editing.status !== 'rejected' && (
            <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-600">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
              <p>
                잦은 가격·조건 변경을 막기 위해, 등록 후 10분이 지난 뒤 수정하면 24시간 동안 다시
                수정할 수 없습니다.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="disc-treatment" className="block text-sm font-semibold text-slate-800">
              대상 시술 *
            </label>
            <select
              id="disc-treatment"
              disabled={Boolean(editing)}
              value={treatmentId}
              onChange={(e) => setTreatmentId(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
            >
              {treatments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} (정가 {formatKrw(t.price)})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="disc-price" className="block text-sm font-semibold text-slate-800">
              할인가(원) *
            </label>
            <input
              id="disc-price"
              type="number"
              min={1}
              step={1}
              required
              value={discountPrice}
              onChange={(e) => setDiscountPrice(e.target.value)}
              placeholder="예: 45000"
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
            {selectedTreatment && (
              <p className="text-xs text-slate-500">
                현재 정가 {formatKrw(selectedTreatment.price)} 미만으로 입력해 주세요.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="disc-target" className="block text-sm font-semibold text-slate-800">
              적용 대상 *
            </label>
            <input
              id="disc-target"
              type="text"
              required
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="예: 해당 시간대 방문 성인"
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="disc-start-date" className="block text-sm font-semibold text-slate-800">
                시작일 *
              </label>
              <input
                id="disc-start-date"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="disc-end-date" className="block text-sm font-semibold text-slate-800">
                종료일 *
              </label>
              <input
                id="disc-end-date"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              />
            </div>
          </div>

          <fieldset className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <legend className="text-sm font-semibold text-slate-800">적용 요일 *</legend>
              <div className="flex gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setWeekdays([1, 2, 3, 4, 5, 6, 7])}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-600"
                >
                  매일
                </button>
                <button
                  type="button"
                  onClick={() => setWeekdays([1, 2, 3, 4, 5])}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-600"
                >
                  평일
                </button>
                <button
                  type="button"
                  onClick={() => setWeekdays([6, 7])}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-600"
                >
                  주말
                </button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {ALL_WEEKDAYS.map((day) => {
                const selected = weekdays.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleWeekday(day.value)}
                    className={`min-h-11 rounded-lg border text-sm font-semibold transition ${
                      selected
                        ? 'border-brand bg-brand text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="disc-start-time" className="block text-sm font-semibold text-slate-800">
                시작 시각 *
              </label>
              <input
                id="disc-start-time"
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="disc-end-time" className="block text-sm font-semibold text-slate-800">
                종료 시각 *
              </label>
              <input
                id="disc-end-time"
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              />
            </div>
          </div>

          {formError && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
            >
              {formError}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditing(null);
              }}
              className="min-h-12 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-12 rounded-xl bg-brand text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
            >
              {saving ? '저장 중...' : editing ? '수정 저장' : '등록하기'}
            </button>
          </div>
        </form>
      )}

      {loadError && <ErrorView message={loadError} onRetry={() => void fetchAll()} />}

      {loading ? (
        <LoadingView label="할인 목록을 불러오는 중입니다..." />
      ) : discounts.length === 0 ? (
        <EmptyView
          title="등록된 할인이 없습니다"
          description="할인은 선택 사항입니다. 필요한 경우 조건을 모두 입력해 등록해 주세요."
        />
      ) : (
        <ul className="space-y-3" aria-label="등록된 할인 목록">
          {discounts.map((item) => {
            const treatment = treatmentMap.get(item.treatment_id);
            const cooldown = getEditCooldownInfo(
              item.created_at,
              item.last_owner_edited_at,
              item.status
            );
            return (
              <li
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">
                      {treatment?.name ?? '삭제된 시술'}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
                      {treatment && (
                        <span className="text-sm text-slate-400 line-through">
                          {formatKrw(treatment.price)}
                        </span>
                      )}
                      <span className="text-lg font-bold text-brand-dark">
                        {formatKrw(item.discount_price)}
                      </span>
                    </div>
                  </div>
                  <StatusBadge status={item.status} />
                </div>

                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-slate-50 p-2.5 text-xs">
                  <dt className="font-semibold text-slate-600">대상</dt>
                  <dd className="text-slate-800 break-words">{item.target}</dd>
                  <dt className="font-semibold text-slate-600">기간</dt>
                  <dd className="text-slate-800">
                    {formatShortDate(item.start_date)} ~ {formatShortDate(item.end_date)}
                  </dd>
                  <dt className="font-semibold text-slate-600">요일</dt>
                  <dd className="text-slate-800">{formatWeekdays(item.weekdays)}</dd>
                  <dt className="font-semibold text-slate-600">시간</dt>
                  <dd className="text-slate-800">
                    {formatTimeShort(item.start_time)} ~ {formatTimeShort(item.end_time)}
                  </dd>
                </dl>

                {item.status === 'rejected' && item.reject_reason && (
                  <p
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800"
                  >
                    <strong>반려 사유:</strong> {item.reject_reason}
                  </p>
                )}

                {!cooldown.canEdit && cooldown.nextEditAtLabel && (
                  <p className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] text-slate-600">
                    수정 제한 중 · 다음 수정 가능: <strong>{cooldown.nextEditAtLabel}</strong>
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  {confirmDeleteId === item.id ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700"
                      >
                        취소
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleDelete(item.id)}
                        className="min-h-10 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white disabled:opacity-60"
                      >
                        {deletingId === item.id ? '삭제 중...' : '삭제 확인'}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={!cooldown.canEdit}
                        onClick={() => openEditForm(item)}
                        className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        {cooldown.canEdit ? '수정' : '24시간 제한'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-red-200 px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        삭제
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
