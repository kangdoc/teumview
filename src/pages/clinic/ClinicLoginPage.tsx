import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { SITE_CONFIG } from '../../config/site';
import { supabase } from '../../lib/supabase';
import { toKoreanErrorMessage } from '../../lib/validation';
import { useAuth } from '../../contexts/AuthContext';
import { LoadingView } from '../../components/StateViews';

type Mode = 'login' | 'signup';

export default function ClinicLoginPage() {
  const { user, loading, refreshClinic } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (loading) {
    return <LoadingView label="로그인 상태를 확인하는 중입니다..." />;
  }

  if (user) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== '/clinic/login' ? from : '/clinic/slots'} replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) {
      setError('Supabase 연결 설정(.env)이 완료되지 않았습니다.');
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('이메일과 비밀번호를 모두 입력해 주세요.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('비밀번호는 6자 이상으로 입력해 주세요.');
      return;
    }
    if (mode === 'signup' && password !== passwordConfirm) {
      setError('비밀번호와 비밀번호 확인이 일치하지 않습니다. 다시 확인해 주세요.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      if (mode === 'login') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (signInError) {
          setError(toKoreanErrorMessage(signInError));
          return;
        }
        const loadedClinic = await refreshClinic();
        const from = (location.state as { from?: string } | null)?.from;
        if (from && from !== '/clinic/login') {
          navigate(from, { replace: true });
        } else {
          navigate(loadedClinic ? '/clinic/slots' : '/clinic/profile', { replace: true });
        }
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
        });
        if (signUpError) {
          setError(toKoreanErrorMessage(signUpError));
          return;
        }
        if (data.session) {
          await refreshClinic();
          navigate('/clinic/profile', { replace: true });
        } else {
          setNotice(
            '가입 요청이 완료되었습니다. 이메일 인증 링크가 발송되었다면 메일함에서 인증 후 로그인해 주세요.'
          );
          setMode('login');
          setPassword('');
          setPasswordConfirm('');
        }
      }
    } catch (err) {
      setError(toKoreanErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="login-heading" className="space-y-6 pt-2">
      <div className="space-y-1.5">
        <h1 id="login-heading" className="text-2xl font-bold text-slate-900">
          {SITE_CONFIG.name} 병원 로그인
        </h1>
        <p className="text-sm text-slate-600">
          병원 정보, 시술, 빈 시간, 할인을 직접 등록하고 관리할 수 있습니다.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="로그인 또는 회원가입 선택"
        className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          onClick={() => {
            setMode('login');
            setPasswordConfirm('');
            setError(null);
            setNotice(null);
          }}
          className={`min-h-11 rounded-lg text-sm font-semibold transition ${
            mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          로그인
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          onClick={() => {
            setMode('signup');
            setPasswordConfirm('');
            setError(null);
            setNotice(null);
          }}
          className={`min-h-11 rounded-lg text-sm font-semibold transition ${
            mode === 'signup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          회원가입
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <label htmlFor="clinic-email" className="block text-sm font-semibold text-slate-800">
            이메일
          </label>
          <input
            id="clinic-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="clinic@example.com"
            className="min-h-12 w-full rounded-xl border border-slate-300 px-3.5 text-base text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="clinic-password" className="block text-sm font-semibold text-slate-800">
            비밀번호
          </label>
          <input
            id="clinic-password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'signup' ? '6자 이상 입력' : '비밀번호 입력'}
            className="min-h-12 w-full rounded-xl border border-slate-300 px-3.5 text-base text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </div>

        {mode === 'signup' && (
          <div className="space-y-1.5">
            <label
              htmlFor="clinic-password-confirm"
              className="block text-sm font-semibold text-slate-800"
            >
              비밀번호 확인
            </label>
            <input
              id="clinic-password-confirm"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              placeholder="비밀번호를 한 번 더 입력"
              className={`min-h-12 w-full rounded-xl border px-3.5 text-base text-slate-900 outline-none focus:ring-2 ${
                passwordConfirm && password !== passwordConfirm
                  ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                  : 'border-slate-300 focus:border-brand focus:ring-brand/20'
              }`}
            />
            {passwordConfirm && password !== passwordConfirm && (
              <p className="text-xs font-medium text-red-600">비밀번호가 서로 다릅니다.</p>
            )}
            {passwordConfirm && password === passwordConfirm && password.length >= 6 && (
              <p className="text-xs font-medium text-brand-dark">비밀번호가 일치합니다.</p>
            )}
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
          >
            {error}
          </p>
        )}

        {notice && (
          <p
            role="status"
            className="rounded-xl border border-brand-border bg-brand-light px-3.5 py-3 text-sm text-brand-dark"
          >
            {notice}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="min-h-12 w-full rounded-xl bg-brand px-4 text-base font-semibold text-white transition hover:bg-brand-dark disabled:opacity-60"
        >
          {submitting
            ? mode === 'login'
              ? '로그인 중...'
              : '가입 처리 중...'
            : mode === 'login'
              ? '이메일로 로그인'
              : '이메일로 회원가입'}
        </button>
      </form>
    </section>
  );
}
