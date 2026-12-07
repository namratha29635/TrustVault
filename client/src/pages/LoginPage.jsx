import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const explicitNext = searchParams.get('next');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [expectedRole, setExpectedRole] = useState('all');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function defaultHomeForRole(role) {
    if (role === 'admin') return '/admin';
    if (role === 'manager' || role === 'editor') return '/projects';
    if (role === 'viewer') return '/shared';
    return '/';
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const signedInUser = await login(email, password, expectedRole);
      navigate(explicitNext || defaultHomeForRole(signedInUser?.role), { replace: true });
    } catch (err) {
      setError(err.message || 'Login failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="card">
        <h1 className="card-title" style={{ marginBottom: 6 }}>
          Sign in to TrustVault
        </h1>
        <p className="muted" style={{ marginTop: 0, marginBottom: 18 }}>
          Server-verified sessions and per-document access control.
        </p>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="login-role">
              Sign in as (Role)
            </label>
            <select
              id="login-role"
              className="select"
              value={expectedRole}
              onChange={(e) => setExpectedRole(e.target.value)}
            >
              <option value="all">Auto-detect account role</option>
              <option value="user">User</option>
              <option value="manager">Manager</option>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="login-email">
              Email
            </label>
            <input
              id="login-email"
              className="input"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="login-password">
              Password
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="login-password"
                className="input"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowPassword((s) => !s)}
                style={{ flexShrink: 0 }}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="muted" style={{ marginTop: 16, marginBottom: 0 }}>
          Need an account? <Link to="/register">Create one</Link>
        </p>
      </div>
    </div>
  );
}
