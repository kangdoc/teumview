import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Pencil, Trash2, Info, CheckCircle2, RotateCcw } from 'lucide-react';
import { SITE_CONFIG, getDefaultCaution } from '../../config/site';
import { supabase } from '../../lib/supabase';
import { formatKrw, getEditCooldownInfo } from '../../lib/time';
import { toKoreanErrorMessage, validateProhibitedField } from '../../lib/validation';
import { useAuth } from '../../contexts/AuthContext';
import type { Treatment } from '../../types/database';
import { StatusBadge } from '../../components/StatusBadge';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateViews';

export default function ClinicTreatmentsPage() {
  const { clinic, clinicLoading } = useAuth();
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Treatment | null>(null);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>(SITE_CONFIG.categories[0]);
  const [durationMin, setDurationMin] = useState('30');
  const [price, setPrice] = useState('');
  const [caution, setCaution] = useState('');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchTreatments = useCallback(async () => {
    if (!supabase || !clinic) return;
    setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase
        .from('treatments')
        .select('*')
        .eq('clinic_id', clinic.id)
        .order('created_at', { ascending: false });
      if (error) {
        setLoadError(toKoreanErrorMessage(error));
        return;
      }
      setTreatments((data as Treatment[]) ?? []);
    } catch (err) {
      setLoadError(toKoreanErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [clinic]);

  useEffect(() => {
    void fetchTreatments();
  }, [fetchTreatments]);

  function openNewForm() {
    const initialCategory = SITE_CONFIG.categories[0];
    setEditing(null);
    setName('');
    setCategory(initialCategory);
    setDurationMin('30');
    setPrice('');
    setCaution(getDefaultCaution(initialCategory));
    setFormError(null);
    setNotice(null);
    setFormOpen(true);
  }

  function handleCategoryChange(nextCategory: string) {
    const prevDefault = getDefaultCaution(category);
    const trimmedCaution = caution.trim();
    const shouldAutoFill =
      !trimmedCaution || (!editing && trimmedCaution === prevDefault);

    setCategory(nextCategory);
    if (shouldAutoFill) {
      setCaution(getDefaultCaution(nextCategory));
    }
  }

  function openEditForm(item: Treatment) {
    setEditing(item);
    setName(item.name);
    setCategory(item.category);
    setDurationMin(String(item.duration_min));
    setPrice(String(item.price));
    setCaution(item.caution);
    setFormError(null);
    setNotice(null);
    setFormOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !clinic) return;

    setFormError(null);
    setNotice(null);

    const trimmedName = name.trim();
    const trimmedCaution = caution.trim();
    const durationNum = Number(durationMin);
    const priceNum = Number(price);

    if (!trimmedName) {
      setFormError('시술 이름을 입력해 주세요.');
      return;
    }
    const nameBlocked = validateProhibitedField('시술명', trimmedName);
    if (nameBlocked) {
      setFormError(nameBlocked);
      return;
    }
    if (!Number.isInteger(durationNum) || durationNum <= 0) {
      setFormError('총 소요시간(상담 포함)은 1분 이상의 정수로 입력해 주세요.');
      return;
    }
    if (!Number.isInteger(priceNum) || priceNum <= 0) {
      setFormError('비급여 총액(부가세 포함)은 1원 이상의 정수로 입력해 주세요.');
      return;
    }
    if (!trimmedCaution) {
      setFormError('부작용·주의사항은 필수 입력 항목입니다.');
      return;
    }
    const cautionBlocked = validateProhibitedField('부작용·주의사항', trimmedCaution);
    if (cautionBlocked) {
      setFormError(cautionBlocked);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: trimmedName,
        category,
        duration_min: durationNum,
        price: priceNum,
        caution: trimmedCaution,
      };

      if (editing) {
        // 보안: status, reject_reason, clinic_id는 전송하지 않음 (DB 트리거가 관리)
        const { error } = await supabase
          .from('treatments')
          .update(payload)
          .eq('id', editing.id);
        if (error) {
          setFormError(toKoreanErrorMessage(error));
          return;
        }
        setNotice(
          editing.status === 'rejected'
            ? '시술이 수정되어 관리자 재검수(승인 대기) 상태로 전환되었습니다.'
            : '시술 정보가 즉시 반영되었습니다. (다음 수정은 24시간 후 가능)'
        );
      } else {
        const { error } = await supabase.from('treatments').insert({
          clinic_id: clinic.id,
          ...payload,
        });
        if (error) {
          setFormError(toKoreanErrorMessage(error));
          return;
        }
        setNotice(
          clinic.status === 'approved'
            ? '새 시술이 등록되어 바로 공개되었습니다!'
            : '새 시술이 등록되었습니다. 병원 승인 완료 후 공개됩니다.'
        );
      }

      setFormOpen(false);
      setEditing(null);
      await fetchTreatments();
    } catch (err) {
      setFormError(toKoreanErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!supabase) return;
    setDeletingId(id);
    setNotice(null);
    setLoadError(null);
    try {
      const { error } = await supabase.from('treatments').delete().eq('id', id);
      if (error) {
        setLoadError(toKoreanErrorMessage(error));
        return;
      }
      setConfirmDeleteId(null);
      setNotice('시술이 삭제되었습니다.');
      await fetchTreatments();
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
        description="시술을 등록하려면 먼저 병원 기본 정보를 입력해야 합니다."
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
    <section aria-labelledby="treatments-heading" className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 id="treatments-heading" className="text-xl font-bold text-slate-900">
            시술 관리
          </h1>
          <p className="text-sm text-slate-600">비급여 총액(부가세 포함)과 주의사항을 등록합니다.</p>
        </div>
        {!formOpen && (
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl bg-brand px-3.5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            시술 추가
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
              {editing ? '시술 수정' : '새 시술 등록'}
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
                잦은 가격·내용 변경을 막기 위해, 등록 후 10분이 지난 뒤 수정하면 24시간 동안 다시
                수정할 수 없습니다.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="treat-name" className="block text-sm font-semibold text-slate-800">
              시술 이름 *
            </label>
            <input
              id="treat-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 턱 보톡스 (국산)"
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="treat-category" className="block text-sm font-semibold text-slate-800">
              시술 분류 *
            </label>
            <select
              id="treat-category"
              value={category}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            >
              {SITE_CONFIG.categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="treat-duration" className="block text-sm font-semibold text-slate-800">
                총 소요시간(분) *
              </label>
              <input
                id="treat-duration"
                type="number"
                min={1}
                step={1}
                required
                value={durationMin}
                onChange={(e) => setDurationMin(e.target.value)}
                placeholder="상담 포함"
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              />
              <p className="text-xs text-slate-500">상담 시간 포함</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="treat-price" className="block text-sm font-semibold text-slate-800">
                비급여 총액(원) *
              </label>
              <input
                id="treat-price"
                type="number"
                min={1}
                step={1}
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="55000"
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              />
              <p className="text-xs text-slate-500">부가세 포함</p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="treat-caution" className="block text-sm font-semibold text-slate-800">
                부작용·주의사항 (필수) *
              </label>
              <button
                type="button"
                onClick={() => setCaution(getDefaultCaution(category))}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                기본 문구 불러오기
              </button>
            </div>
            <textarea
              id="treat-caution"
              required
              rows={4}
              value={caution}
              onChange={(e) => setCaution(e.target.value)}
              placeholder="예: 시술 후 붓기, 멍이 일시적으로 나타날 수 있습니다. 당일 사우나, 음주는 피해 주세요."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
            <p className="text-xs text-slate-500">
              선택한 시술 분류({category})의 기본 안내가 자동 입력되며, 병원 상황에 맞게 자유롭게
              수정할 수 있습니다.
            </p>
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

      {loadError && <ErrorView message={loadError} onRetry={() => void fetchTreatments()} />}

      {loading ? (
        <LoadingView label="시술 목록을 불러오는 중입니다..." />
      ) : treatments.length === 0 ? (
        <EmptyView
          title="등록된 시술이 없습니다"
          description="시술을 등록하면 빈 시간을 바로 열 수 있습니다."
          action={
            <button
              type="button"
              onClick={openNewForm}
              className="min-h-11 rounded-xl bg-brand px-5 text-sm font-semibold text-white"
            >
              첫 시술 등록하기
            </button>
          }
        />
      ) : (
        <ul className="space-y-3" aria-label="등록된 시술 목록">
          {treatments.map((item) => {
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
                  <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    {item.category}
                  </span>
                  <h3 className="mt-1 text-base font-bold text-slate-900 break-words">
                    {item.name}
                  </h3>
                </div>
                <StatusBadge status={item.status} />
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
                <span>
                  가격: <strong className="text-slate-900">{formatKrw(item.price)}</strong> (부가세 포함)
                </span>
                <span>
                  소요시간: <strong className="text-slate-900">{item.duration_min}분</strong> (상담 포함)
                </span>
              </div>

              <p className="rounded-lg bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-600 break-words">
                <strong className="text-slate-700">주의사항:</strong> {item.caution}
              </p>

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
