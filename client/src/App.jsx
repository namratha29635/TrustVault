import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import Navbar from './components/Navbar.jsx';
import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import DocumentDetailPage from './pages/DocumentDetailPage.jsx';
import SharedTokenPage from './pages/SharedTokenPage.jsx';
import AuditPage from './pages/AuditPage.jsx';
import AdminPage from './pages/AdminPage.jsx';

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

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Navbar />
        <main className="container">
          <FlashBanner />
          <Routes>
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
              path="/"
              element={
                <ProtectedRoute>
                  <DashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/documents/:uuid"
              element={
                <ProtectedRoute>
                  <DocumentDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/shared/:token"
              element={
                <ProtectedRoute>
                  <SharedTokenPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/audit"
              element={
                <ProtectedRoute>
                  <AuditPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <ProtectedRoute>
                  <AdminPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </BrowserRouter>
    </AuthProvider>
  );
}
