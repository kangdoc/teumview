import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Phone,
  ExternalLink,
  Clock,
  MapPin,
  AlertCircle,
} from 'lucide-react';
import { SITE_CONFIG } from '../../config/site';
import { formatClinicRegion } from '../../config/regions';
import { supabase } from '../../lib/supabase';
import {
  formatKrw,
  formatKstSlotLabel,
  formatShortDate,
  formatTimeShort,
  formatWeekdays,
} from '../../lib/time';
import { findApplicableDiscount } from '../../lib/discount';
import { recordClickNonBlocking } from '../../lib/clicks';
import { toKoreanErrorMessage } from '../../lib/validation';
import type { Clinic, Discount, Slot, Treatment } from '../../types/database';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateViews';

interface DetailData {
  slot: Slot;
  clinic: Clinic;
  treatment: Treatment;
  discount: Discount | null;
}

export default function DetailPage() {
  const { slotId } = useParams<{ slotId: string }>();
  const [data, setData] = useState<DetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  const fetchDetail = useCallback(async () => {
    if (!supabase || !slotId) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setNotFound(false);

    try {
      const nowIso = new Date().toISOString();
      const { data: slotData, error: slotError } = await supabase
        .from('slots')
        .select('*')
        .eq('id', slotId)
        .eq('is_open', true)
        .gt('starts_at', nowIso)
        .maybeSingle();

      if (slotError) {
        setError(toKoreanErrorMessage(slotError));
        return;
      }
      if (!slotData) {
        setNotFound(true);
        return;
      }

      const slot = slotData as Slot;

      const [clinicRes, treatmentRes, discountRes] = await Promise.all([
        supabase
          .from('clinics')
          .select('*')
          .eq('id', slot.clinic_id)
          .eq('status', 'approved')
          .maybeSingle(),
        supabase
          .from('treatments')
          .select('*')
          .eq('id', slot.treatment_id)
          .eq('status', 'approved')
          .maybeSingle(),
        supabase
          .from('discounts')
          .select('*')
          .eq('treatment_id', slot.treatment_id)
          .eq('status', 'approved'),
      ]);

      if (clinicRes.error) {
        setError(toKoreanErrorMessage(clinicRes.error));
        return;
      }
      if (treatmentRes.error) {
        setError(toKoreanErrorMessage(treatmentRes.error));
        return;
      }
      if (discountRes.error) {
        setError(toKoreanErrorMessage(discountRes.error));
        return;
      }

      if (!clinicRes.data || !treatmentRes.data) {
        setNotFound(true);
        return;
      }

      const clinic = clinicRes.data as Clinic;
      const treatment = treatmentRes.data as Treatment;
      const applicableDiscount = findApplicableDiscount(
        (discountRes.data as Discount[]) ?? [],
        slot.starts_at,
        treatment.price
      );

      setData({
        slot,
        clinic,
        treatment,
        discount: applicableDiscount,
      });
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [slotId]);

  useEffect(() => {
    void fetchDetail();
  }, [fetchDetail]);

  const safeBookingUrl =
    data?.clinic.booking_url && data.clinic.booking_url.startsWith('https://')
      ? data.clinic.booking_url
      : null;

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-md items-center gap-2 px-4 py-3">
          <Link
            to="/"
            aria-label="검색 목록으로 돌아가기"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
          <h1 className="text-base font-bold text-slate-900">시술 · 병원 상세</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-5 space-y-5">
        {loading ? (
          <LoadingView label="상세 정보를 불러오는 중입니다..." />
        ) : error ? (
          <ErrorView message={error} onRetry={() => void fetchDetail()} />
        ) : notFound || !data ? (
          <EmptyView
            title="조회할 수 없는 빈 시간입니다"
            description="이미 마감되었거나 지난 시간일 수 있습니다. 다른 빈 시간을 찾아보세요."
            action={
              <Link
                to="/"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-5 text-sm font-semibold text-white"
              >
                빈 시간 다시 찾기
              </Link>
            }
          />
        ) : (
          <>
            {/* 시술 및 빈 시간 정보 */}
            <section aria-labelledby="detail-treatment-heading" className="space-y-3">
              <div className="space-y-1.5">
                <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                  {data.treatment.category}
                </span>
                <h2
                  id="detail-treatment-heading"
                  className="text-2xl font-bold text-slate-900 break-words"
                >
                  {data.treatment.name}
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">빈 시간 (한국 시간)</p>
                  <p className="mt-1 flex items-center gap-1 text-sm font-bold text-brand-dark">
                    <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {formatKstSlotLabel(data.slot.starts_at)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">총 소요시간</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">
                    {data.treatment.duration_min}분 (상담 포함)
                  </p>
                </div>
              </div>
            </section>

            {/* 가격 / 할인 상세 */}
            <section
              aria-labelledby="detail-price-heading"
              className={`rounded-2xl border p-4 space-y-2.5 ${
                data.discount
                  ? 'border-brand-border bg-brand-light/50'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <h2 id="detail-price-heading" className="text-sm font-bold text-slate-900">
                가격 안내 (비급여 총액 · 부가세 포함)
              </h2>

              {data.discount ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className="text-sm text-slate-500 line-through">
                      할인 전 {formatKrw(data.treatment.price)}
                    </span>
                    <span className="text-2xl font-bold text-brand-dark">
                      {formatKrw(data.discount.discount_price)}
                    </span>
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-white p-3 text-xs text-slate-700 border border-brand-border/60">
                    <dt className="font-semibold text-slate-500">적용 대상</dt>
                    <dd className="break-words">{data.discount.target}</dd>
                    <dt className="font-semibold text-slate-500">적용 기간</dt>
                    <dd>
                      {formatShortDate(data.discount.start_date)} ~{' '}
                      {formatShortDate(data.discount.end_date)}
                    </dd>
                    <dt className="font-semibold text-slate-500">적용 요일</dt>
                    <dd>{formatWeekdays(data.discount.weekdays)}</dd>
                    <dt className="font-semibold text-slate-500">적용 시간</dt>
                    <dd>
                      {formatTimeShort(data.discount.start_time)} ~{' '}
                      {formatTimeShort(data.discount.end_time)}
                    </dd>
                  </dl>
                </div>
              ) : (
                <p className="text-2xl font-bold text-slate-900">
                  {formatKrw(data.treatment.price)}
                </p>
              )}
            </section>

            {/* 부작용 · 주의사항 */}
            <section
              aria-labelledby="detail-caution-heading"
              className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-1.5"
            >
              <h2
                id="detail-caution-heading"
                className="flex items-center gap-1.5 text-sm font-bold text-amber-900"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                부작용 · 주의사항
              </h2>
              <p className="text-sm leading-relaxed text-amber-950 whitespace-pre-line break-words">
                {data.treatment.caution}
              </p>
            </section>

            {/* 병원 정보 */}
            <section
              aria-labelledby="detail-clinic-heading"
              className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5"
            >
              <h2 id="detail-clinic-heading" className="text-sm font-bold text-slate-900">
                병원 정보
              </h2>
              <p className="text-base font-bold text-slate-900 break-words">{data.clinic.name}</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm text-slate-700">
                <dt className="font-medium text-slate-500">지역</dt>
                <dd>{formatClinicRegion(data.clinic.sido, data.clinic.district, data.clinic.dong)}</dd>
                <dt className="font-medium text-slate-500">주소</dt>
                <dd className="flex items-start gap-1 break-words">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                  <span>{data.clinic.address}</span>
                </dd>
                <dt className="font-medium text-slate-500">전화</dt>
                <dd>{data.clinic.phone}</dd>
              </dl>
            </section>

            {/* 필수 안내 문구 */}
            <p
              role="note"
              className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs font-medium leading-relaxed text-slate-700"
            >
              {SITE_CONFIG.bookingDisclaimer}
            </p>

            {/* 연락 / 예약 링크 버튼 */}
            <div className="space-y-2.5 pb-6">
              <a
                href={`tel:${data.clinic.phone.replace(/[^\d+]/g, '')}`}
                onClick={() => recordClickNonBlocking(data.treatment.id, 'call')}
                className="flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-base font-semibold text-white transition hover:bg-brand-dark"
              >
                <Phone className="h-5 w-5" aria-hidden="true" />
                전화하기 ({data.clinic.phone})
              </a>

              {safeBookingUrl && (
                <a
                  href={safeBookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => recordClickNonBlocking(data.treatment.id, 'booking')}
                  className="flex min-h-13 w-full items-center justify-center gap-2 rounded-xl border border-brand bg-white px-4 text-base font-semibold text-brand-dark transition hover:bg-brand-light"
                >
                  예약 페이지 열기
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
