import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { LoadingView } from './StateViews';

/**
 * 병원(로그인 사용자) 전용 라우트 보호 컴포넌트
 * 실제 데이터 보안은 Supabase RLS와 트리거가 담당합니다.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <LoadingView label="로그인 상태를 확인하는 중입니다..." />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/clinic/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}
