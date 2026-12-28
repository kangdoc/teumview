import { useEffect, useState, type FormEvent } from 'react';
import { MapPin, Info, CheckCircle2, X } from 'lucide-react';
import { SIDO_LIST, getDistrictsBySido } from '../../config/regions';
import { supabase } from '../../lib/supabase';
import {
  toKoreanErrorMessage,
  validateHttpsUrl,
  validateProhibitedField,
} from '../../lib/validation';
import { useAuth } from '../../contexts/AuthContext';
import { StatusBadge } from '../../components/StatusBadge';
import { LoadingView } from '../../components/StateViews';

export default function ClinicProfilePage() {
  const { user, clinic, clinicLoading, refreshClinic } = useAuth();

  const [name, setName] = useState('');
  const [sido, setSido] = useState<string>(SIDO_LIST[0]);
  const [district, setDistrict] = useState<string>(getDistrictsBySido(SIDO_LIST[0])[0] ?? '');
  const [dong, setDong] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [bookingUrl, setBookingUrl] = useState('');
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);

  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const districtOptions = getDistrictsBySido(sido);

  useEffect(() => {
    if (!clinic) return;
    const loadedSido = clinic.sido || SIDO_LIST[0];
    setName(clinic.name);
    setSido(loadedSido);
    setDistrict(clinic.district);
    setDong(clinic.dong || '');
    setAddress(clinic.address);
    setPhone(clinic.phone);
    setBookingUrl(clinic.booking_url);
    setLat(clinic.lat ?? null);
    setLng(clinic.lng ?? null);
  }, [clinic]);

  function handleSidoChange(nextSido: string) {
    setSido(nextSido);
    const nextDistricts = getDistrictsBySido(nextSido);
    setDistrict(nextDistricts[0] ?? '');
  }

  function handleGetLocation() {
    setError(null);
    setSuccess(null);

    if (!navigator.geolocation) {
      setError('이 브라우저에서는 위치 확인 기능을 지원하지 않습니다. 시·도, 시·군·구, 읍·면·동만 입력하셔도 됩니다.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(Number(pos.coords.latitude.toFixed(6)));
        setLng(Number(pos.coords.longitude.toFixed(6)));
        setLocating(false);
        setSuccess('현재 위치 정보를 불러왔습니다. 저장 버튼을 눌러 반영해 주세요.');
      },
      () => {
        setLocating(false);
        setError('위치 권한이 거부되었거나 확인하지 못했습니다. 시·도, 시·군·구, 읍·면·동만 입력하셔도 등록됩니다.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !user) return;

    setError(null);
    setSuccess(null);

    const trimmedName = name.trim();
    const trimmedDong = dong.trim();
    const trimmedAddress = address.trim();
    const trimmedPhone = phone.trim();
    const trimmedUrl = bookingUrl.trim();

    if (!trimmedName) {
      setError('병원 이름을 입력해 주세요.');
      return;
    }
    const nameBlocked = validateProhibitedField('병원명', trimmedName);
    if (nameBlocked) {
      setError(nameBlocked);
      return;
    }
    if (!sido || !district) {
      setError('시·도와 시·군·구를 선택해 주세요.');
      return;
    }
    if (!trimmedDong) {
      setError('읍·면·동을 입력해 주세요. (예: 역삼동, 서교동, 해운대우동)');
      return;
    }
    const dongBlocked = validateProhibitedField('읍·면·동', trimmedDong);
    if (dongBlocked) {
      setError(dongBlocked);
      return;
    }
    if (!trimmedAddress) {
      setError('상세 주소를 입력해 주세요.');
      return;
    }
    const addrBlocked = validateProhibitedField('주소', trimmedAddress);
    if (addrBlocked) {
      setError(addrBlocked);
      return;
    }
    if (!trimmedPhone) {
      setError('전화번호를 입력해 주세요.');
      return;
    }
    const urlError = validateHttpsUrl(trimmedUrl);
    if (urlError) {
      setError(urlError);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: trimmedName,
        sido,
        district,
        dong: trimmedDong,
        address: trimmedAddress,
        phone: trimmedPhone,
        booking_url: trimmedUrl,
        lat,
        lng,
      };

      if (clinic) {
        // 보안: status, reject_reason, owner_id는 절대 전송하지 않음 (DB 트리거가 관리)
        const { error: updateError } = await supabase
          .from('clinics')
          .update(payload)
          .eq('id', clinic.id);
        if (updateError) {
          setError(toKoreanErrorMessage(updateError));
          return;
        }
        const updated = await refreshClinic();
        setSuccess(
          updated?.status === 'pending'
            ? '병원 정보가 저장되었습니다. 변경 사항 확인을 위해 관리자 승인 대기 상태로 전환되었습니다.'
            : '병원 정보가 저장되었습니다.'
        );
      } else {
        const { error: insertError } = await supabase.from('clinics').insert({
          owner_id: user.id,
          ...payload,
        });
        if (insertError) {
          setError(toKoreanErrorMessage(insertError));
          return;
        }
        await refreshClinic();
        setSuccess('병원 정보가 등록되었습니다. 관리자 승인 후 환자 검색에 표시됩니다.');
      }
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (clinicLoading && !clinic) {
    return <LoadingView label="병원 정보를 불러오는 중입니다..." />;
  }

  const hasCoords = lat !== null && lng !== null;

  return (
    <section aria-labelledby="profile-heading" className="space-y-5">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <h1 id="profile-heading" className="text-xl font-bold text-slate-900">
            병원 정보
          </h1>
          <p className="text-sm text-slate-600">
            전국 시·도, 시·군·구, 읍·면·동 단위로 병원 위치를 등록합니다.
          </p>
        </div>
        {clinic && <StatusBadge status={clinic.status} />}
      </div>

      {clinic?.status === 'rejected' && clinic.reject_reason && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800 space-y-1"
        >
          <p className="font-semibold">반려 사유</p>
          <p className="leading-relaxed">{clinic.reject_reason}</p>
          <p className="text-xs text-red-700 pt-1">
            내용을 수정해 저장하면 자동으로 다시 승인 대기 상태가 됩니다.
          </p>
        </div>
      )}

      {clinic?.status === 'approved' && (
        <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <p>승인된 병원 정보를 수정하면 자동으로 관리자 승인 대기 상태로 돌아갑니다.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <label htmlFor="clinic-name" className="block text-sm font-semibold text-slate-800">
            병원 이름 *
          </label>
          <input
            id="clinic-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 틈뷰 강남의원"
            className="min-h-12 w-full rounded-xl border border-slate-300 px-3.5 text-base text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </div>

        {/* 전국 시/도 · 시/군/구 · 읍/면/동 입력 */}
        <fieldset className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <legend className="px-1 text-sm font-semibold text-slate-800">병원 지역 *</legend>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="clinic-sido" className="block text-xs font-semibold text-slate-700">
                시 · 도 *
              </label>
              <select
                id="clinic-sido"
                value={sido}
                onChange={(e) => handleSidoChange(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              >
                {SIDO_LIST.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="clinic-district" className="block text-xs font-semibold text-slate-700">
                시 · 군 · 구 *
              </label>
              <select
                id="clinic-district"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              >
                {districtOptions.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="clinic-dong" className="block text-xs font-semibold text-slate-700">
              읍 · 면 · 동 *
            </label>
            <input
              id="clinic-dong"
              type="text"
              required
              value={dong}
              onChange={(e) => setDong(e.target.value)}
              placeholder="예: 역삼동, 서교동, 우동, 둔산동"
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
          </div>
        </fieldset>

        <div className="space-y-1.5">
          <label htmlFor="clinic-address" className="block text-sm font-semibold text-slate-800">
            상세 주소 *
          </label>
          <input
            id="clinic-address"
            type="text"
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="예: 서울특별시 강남구 테헤란로 123 3층"
            className="min-h-12 w-full rounded-xl border border-slate-300 px-3.5 text-base text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="clinic-phone" className="block text-sm font-semibold text-slate-800">
            전화번호 *
          </label>
          <input
            id="clinic-phone"
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="예: 02-1234-5678"
            className="min-h-12 w-full rounded-xl border border-slate-300 px-3.5 text-base text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="clinic-booking-url" className="block text-sm font-semibold text-slate-800">
            예약 페이지 링크 (https://) *
          </label>
          <input
            id="clinic-booking-url"
            type="url"
            required
            value={bookingUrl}
            onChange={(e) => setBookingUrl(e.target.value)}
            placeholder="https://example.com/booking"
            className="min-h-12 w-full rounded-xl border border-slate-300 px-3.5 text-base text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </div>

        {/* 거리순 정렬용 선택 기능 (위도/경도 직접 입력 없음) */}
        <div className="space-y-2 rounded-xl border border-dashed border-slate-300 bg-white p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              거리순 정렬용 위치 (선택 사항)
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                hasCoords
                  ? 'bg-brand-light text-brand-dark'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {hasCoords ? '등록됨' : '미등록'}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            입력하지 않아도 시·도·시·군·동 검색에 정상 노출됩니다. 버튼 한 번으로 등록하면 환자가
            가까운 거리순으로 찾을 수 있습니다.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleGetLocation}
              disabled={locating}
              className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-brand bg-white px-3 text-sm font-semibold text-brand-dark transition hover:bg-brand-light disabled:opacity-60"
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {locating ? '위치 확인 중...' : '현재 위치로 설정'}
            </button>
            {hasCoords && (
              <button
                type="button"
                aria-label="등록된 위치 정보 지우기"
                onClick={() => {
                  setLat(null);
                  setLng(null);
                }}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
          >
            {error}
          </p>
        )}

        {success && (
          <p
            role="status"
            className="flex items-start gap-2 rounded-xl border border-brand-border bg-brand-light px-3.5 py-3 text-sm text-brand-dark"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <span>{success}</span>
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="min-h-12 w-full rounded-xl bg-brand px-4 text-base font-semibold text-white transition hover:bg-brand-dark disabled:opacity-60"
        >
          {saving ? '저장 중...' : clinic ? '병원 정보 저장하기' : '병원 등록하기'}
        </button>
      </form>
    </section>
  );
}
