import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import OpportunitiesPage from './pages/OpportunitiesPage';
import OffersPage from './pages/OffersPage';
import OfferDetailPage from './pages/OfferDetailPage';
import PlanWeekPage from './pages/PlanWeekPage';
import NotesPage from './pages/NotesPage';
import ApprovalsPage from './pages/ApprovalsPage';
import AdminDashboardPage from './pages/admin/AdminDashboardPage';
import AdminRepsPage from './pages/admin/AdminRepsPage';
import AdminRepDetailPage from './pages/admin/AdminRepDetailPage';
import AdminOffersPage from './pages/admin/AdminOffersPage';
import AdminReportsPage from './pages/admin/AdminReportsPage';
import AdminAuditPage from './pages/admin/AdminAuditPage';
import AdminSettingsPage from './pages/admin/AdminSettingsPage';
import AdminCommissionsPage from './pages/admin/AdminCommissionsPage';
import AdminFireCommissionPage from './pages/admin/AdminFireCommissionPage';
import LeadsPage from './pages/LeadsPage';
import PaymentsPage from './pages/PaymentsPage';
import DistrictsPage from './pages/DistrictsPage';
import CustodyPage from './pages/CustodyPage';
import RepCommissionsPage from './pages/RepCommissionsPage';
import RepFireCommissionPage from './pages/RepFireCommissionPage';

function Protected({ children }: { children: JSX.Element }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

// FR-28: شاشات الإدارة للمدير وحده. المندوب يُعاد إلى لوحته حتى لو كتب المسار
// بيده، والخادم يرفض الطلب بعد ذلك بدور صريح.
function AdminOnly({ children }: { children: JSX.Element }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

// أدوات الميدان للمندوب. المدير لا يستخدمها، ومكانه لوحة الشركة.
function RepOnly({ children }: { children: JSX.Element }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'admin') return <Navigate to="/admin" replace />;
  return children;
}

// بعد الدخول: المدير إلى لوحة الشركة، والمندوب إلى لوحته.
function RoleHome(): JSX.Element {
  const { user } = useAuth();
  if (user?.role === 'admin') return <Navigate to="/admin" replace />;
  return <DashboardPage />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route index element={<RoleHome />} />
        {/* الفرص مفتوحة للدورين: زر «فتح» في سجل الحركة بيودّي على فرصة
            بعينها، ولازم المدير يقدر يفتحها بدل ما يترمي على لوحته. */}
        <Route path="opportunities" element={<OpportunitiesPage />} />
        <Route
          path="offers"
          element={
            <RepOnly>
              <OffersPage />
            </RepOnly>
          }
        />
        <Route path="offers/:id" element={<OfferDetailPage />} />
        <Route
          path="approvals"
          element={
            <RepOnly>
              <ApprovalsPage />
            </RepOnly>
          }
        />
        <Route
          path="leads"
          element={
            <RepOnly>
              <LeadsPage />
            </RepOnly>
          }
        />
        <Route
          path="payments"
          element={
            <RepOnly>
              <PaymentsPage />
            </RepOnly>
          }
        />
        <Route
          path="districts"
          element={
            <RepOnly>
              <DistrictsPage />
            </RepOnly>
          }
        />
        <Route
          path="custody"
          element={
            <RepOnly>
              <CustodyPage />
            </RepOnly>
          }
        />
        <Route
          path="commissions"
          element={
            <RepOnly>
              <RepCommissionsPage />
            </RepOnly>
          }
        />
        <Route
          path="fire-commission"
          element={
            <RepOnly>
              <RepFireCommissionPage />
            </RepOnly>
          }
        />
        <Route
          path="plan-week"
          element={
            <RepOnly>
              <PlanWeekPage />
            </RepOnly>
          }
        />
        <Route
          path="notes"
          element={
            <RepOnly>
              <NotesPage />
            </RepOnly>
          }
        />

        <Route
          path="admin"
          element={
            <AdminOnly>
              <AdminDashboardPage />
            </AdminOnly>
          }
        />
        <Route
          path="admin/reps"
          element={
            <AdminOnly>
              <AdminRepsPage />
            </AdminOnly>
          }
        />
        <Route
          path="admin/reps/:id"
          element={
            <AdminOnly>
              <AdminRepDetailPage />
            </AdminOnly>
          }
        />
        <Route
          path="admin/offers"
          element={
            <AdminOnly>
              <AdminOffersPage />
            </AdminOnly>
          }
        />
        <Route
          path="admin/reports"
          element={
            <AdminOnly>
              <AdminReportsPage />
            </AdminOnly>
          }
        />
        <Route
          path="admin/audit"
          element={
            <AdminOnly>
              <AdminAuditPage />
            </AdminOnly>
          }
        />
        <Route
          path="admin/commissions"
          element={
            <AdminOnly>
              <AdminCommissionsPage />
            </AdminOnly>
          }
        />
        <Route
          path="admin/fire-commission"
          element={
            <AdminOnly>
              <AdminFireCommissionPage />
            </AdminOnly>
          }
        />
        <Route
          path="admin/custody"
          element={
            <AdminOnly>
              <CustodyPage />
            </AdminOnly>
          }
        />
        <Route
          path="admin/settings"
          element={
            <AdminOnly>
              <AdminSettingsPage />
            </AdminOnly>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
