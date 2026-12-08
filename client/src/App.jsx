import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import Navbar from './components/Navbar.jsx';
import Sidebar from './components/Sidebar.jsx';
import VaultBackground3D from './components/VaultBackground3D.jsx';
import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import SetupPasswordPage from './pages/SetupPasswordPage.jsx';
import LandingPage from './pages/LandingPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import ProjectsWorkspacePage from './pages/ProjectsWorkspacePage.jsx';
import SharedWithMePage from './pages/SharedWithMePage.jsx';
import AccessRequestsPage from './pages/AccessRequestsPage.jsx';
import DocumentDetailPage from './pages/DocumentDetailPage.jsx';
import SharedTokenPage from './pages/SharedTokenPage.jsx';
import AuditPage from './pages/AuditPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import ViewerHistoryPage from './pages/ViewerHistoryPage.jsx';
import AdminOverviewPage from './pages/admin/AdminOverviewPage.jsx';
import AdminUsersPage from './pages/admin/AdminUsersPage.jsx';
import AdminProjectsPage from './pages/admin/AdminProjectsPage.jsx';
import AdminDocumentsPage from './pages/admin/AdminDocumentsPage.jsx';
import AdminPermissionsPage from './pages/admin/AdminPermissionsPage.jsx';
import AdminAuditLogsPage from './pages/admin/AdminAuditLogsPage.jsx';
import AdminSecurityEventsPage from './pages/admin/AdminSecurityEventsPage.jsx';
import AdminSettingsPage from './pages/admin/AdminSettingsPage.jsx';

function FlashBanner() {
  const { flash, clearFlash } = useAuth();
  if (!flash) return null;

  const alertClass =
    flash.type === 'error'
      ? 'alert-error'
      : flash.type === 'info'
        ? 'alert-info'
        : 'alert-success';

  return (
    <div
      className={`alert ${alertClass}`}
      role="status"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
    >
      <span>{flash.message}</span>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={clearFlash}
        aria-label="Dismiss notification"
      >
        Dismiss
      </button>
    </div>
  );
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <p className="muted">Checking session…</p>;
  }
  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return children;
}

function AdminRoute({ children }) {
  const { user } = useAuth();
  if (user?.role !== 'admin') {
    return (
      <div className="card">
        <div className="alert alert-error">Admin access required.</div>
      </div>
    );
  }
  return children;
}

function GuestOnlyRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return <p className="muted">Checking session…</p>;
  }
  if (user) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function AppShell() {
  const { user } = useAuth();

  if (!user) {
    return (
      <div className="public-stage-3d">
        <VaultBackground3D />
        <Navbar />
        <main className="container stage-content">
          <FlashBanner />
          <Routes>
            <Route
              path="/"
              element={
                <GuestOnlyRoute>
                  <LandingPage />
                </GuestOnlyRoute>
              }
            />
            <Route
              path="/login"
              element={
                <GuestOnlyRoute>
                  <LoginPage />
                </GuestOnlyRoute>
              }
            />
            <Route
              path="/register"
              element={
                <GuestOnlyRoute>
                  <RegisterPage />
                </GuestOnlyRoute>
              }
            />
            <Route path="/setup-password" element={<SetupPasswordPage />} />
            <Route
              path="*"
              element={
                <ProtectedRoute>
                  <DashboardPage />
                </ProtectedRoute>
              }
            />
          </Routes>
        </main>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <VaultBackground3D subtle />
      <Sidebar />
      <main className="main-workspace stage-content">
        <FlashBanner />
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/projects" element={<ProjectsWorkspacePage />} />
          <Route path="/shared" element={<SharedWithMePage />} />
          <Route path="/history" element={<ViewerHistoryPage />} />
          <Route path="/requests" element={<AccessRequestsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/documents/:uuid" element={<DocumentDetailPage />} />
          <Route path="/shared/:token" element={<SharedTokenPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminOverviewPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/users"
            element={
              <AdminRoute>
                <AdminUsersPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/projects"
            element={
              <AdminRoute>
                <AdminProjectsPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/documents"
            element={
              <AdminRoute>
                <AdminDocumentsPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/permissions"
            element={
              <AdminRoute>
                <AdminPermissionsPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/requests"
            element={
              <AdminRoute>
                <AccessRequestsPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/audit"
            element={
              <AdminRoute>
                <AdminAuditLogsPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/security"
            element={
              <AdminRoute>
                <AdminSecurityEventsPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/settings"
            element={
              <AdminRoute>
                <AdminSettingsPage />
              </AdminRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppShell />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
