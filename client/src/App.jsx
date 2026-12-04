import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import Navbar from './components/Navbar.jsx';
import Sidebar from './components/Sidebar.jsx';
import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import LandingPage from './pages/LandingPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import SharedWithMePage from './pages/SharedWithMePage.jsx';
import AccessRequestsPage from './pages/AccessRequestsPage.jsx';
import DocumentDetailPage from './pages/DocumentDetailPage.jsx';
import SharedTokenPage from './pages/SharedTokenPage.jsx';
import AuditPage from './pages/AuditPage.jsx';
import AdminPage from './pages/AdminPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';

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
      <>
        <Navbar />
        <main className="container">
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
      </>
    );
  }

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main-workspace">
        <FlashBanner />
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/shared" element={<SharedWithMePage />} />
          <Route path="/requests" element={<AccessRequestsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/documents/:uuid" element={<DocumentDetailPage />} />
          <Route path="/shared/:token" element={<SharedTokenPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </AuthProvider>
  );
}
