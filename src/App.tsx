import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ClinicLayout } from './components/Layout';
import { RequireAuth } from './components/Guard';
import HomePage from './pages/patient/HomePage';
import DetailPage from './pages/patient/DetailPage';
import ClinicLoginPage from './pages/clinic/ClinicLoginPage';
import ClinicProfilePage from './pages/clinic/ClinicProfilePage';
import ClinicTreatmentsPage from './pages/clinic/ClinicTreatmentsPage';
import ClinicSlotsPage from './pages/clinic/ClinicSlotsPage';
import ClinicDiscountsPage from './pages/clinic/ClinicDiscountsPage';
import ClinicStatsPage from './pages/clinic/ClinicStatsPage';
import AdminPage from './pages/admin/AdminPage';

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        {/* 환자 화면 (로그인 없음) */}
        <Route path="/" element={<HomePage />} />
        <Route path="/slots/:slotId" element={<DetailPage />} />

        {/* 관리자 화면 */}
        <Route path="/admin" element={<AdminPage />} />

        {/* 병원 화면 */}
        <Route path="/clinic" element={<ClinicLayout />}>
          <Route index element={<Navigate to="/clinic/slots" replace />} />
          <Route path="login" element={<ClinicLoginPage />} />
          <Route
            path="profile"
            element={
              <RequireAuth>
                <ClinicProfilePage />
              </RequireAuth>
            }
          />
          <Route
            path="treatments"
            element={
              <RequireAuth>
                <ClinicTreatmentsPage />
              </RequireAuth>
            }
          />
          <Route
            path="slots"
            element={
              <RequireAuth>
                <ClinicSlotsPage />
              </RequireAuth>
            }
          />
          <Route
            path="discounts"
            element={
              <RequireAuth>
                <ClinicDiscountsPage />
              </RequireAuth>
            }
          />
          <Route
            path="stats"
            element={
              <RequireAuth>
                <ClinicStatsPage />
              </RequireAuth>
            }
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
