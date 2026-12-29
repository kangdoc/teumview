import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Building2, Clock, Percent, Stethoscope, BarChart3, LogOut, ShieldCheck, Search } from 'lucide-react';
import { SITE_CONFIG } from '../config/site';
import { useAuth } from '../contexts/AuthContext';

export function ClinicLayout() {
  const { user, clinic, isAdmin, signOut } = useAuth();
  const navigate = useNavigate();

  async function handleSignOut() {
    await signOut();
    navigate('/clinic/login');
  }

  const navItems = [
    { to: '/clinic/slots', label: '빈 시간', icon: Clock },
    { to: '/clinic/treatments', label: '시술', icon: Stethoscope },
    { to: '/clinic/discounts', label: '할인', icon: Percent },
    { to: '/clinic/profile', label: '병원정보', icon: Building2 },
    { to: '/clinic/stats', label: '통계', icon: BarChart3 },
  ];

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-lg font-bold tracking-tight text-slate-900">
              {SITE_CONFIG.name}
            </span>
            <span className="text-xs font-medium text-brand">{SITE_CONFIG.nameEn}</span>
            <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
              병원
            </span>
          </Link>

          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              to="/"
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              aria-label="환자 검색 화면으로 이동"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              환자 화면
            </Link>
            {isAdmin && (
              <Link
                to="/admin"
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-brand-border bg-brand-light px-2.5 text-xs font-semibold text-brand-dark"
                aria-label="관리자 화면으로 이동"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                관리자
              </Link>
            )}
            {user && (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                aria-label="로그아웃"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                로그아웃
              </button>
            )}
          </div>
        </div>
        {clinic && (
          <div className="mx-auto max-w-md border-t border-slate-100 px-4 py-1.5 text-xs text-slate-600 truncate">
            현재 병원: <strong className="text-slate-800">{clinic.name}</strong>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-5 pb-24">
        <Outlet />
      </main>

      {user && (
        <nav
          aria-label="병원 관리 메뉴"
          className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white"
        >
          <div className="mx-auto grid max-w-md grid-cols-5">
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-medium transition ${
                    isActive
                      ? 'text-brand border-t-2 border-brand bg-brand-light/40 font-semibold'
                      : 'text-slate-500 border-t-2 border-transparent hover:text-slate-800'
                  }`
                }
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
