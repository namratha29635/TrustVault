import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function SetupPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const navigate = useNavigate();
  const { showFlash } = useAuth();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/auth/setup-password', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      showFlash(res.message, 'success');
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.message || 'Could not configure password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="card">
        <h1 className="card-title" style={{ marginBottom: 6 }}>
          Complete Account Setup
        </h1>
        <p className="muted" style={{ marginTop: 0, marginBottom: 18 }}>
          Choose a strong password for your invited TrustVault account.
        </p>

        {error && <div className="alert alert-error">{error}</div>}

        {!token ? (
          <div className="alert alert-error">
            Missing invitation token. Please open the full invitation link provided by your
            administrator.
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label" htmlFor="setup-pass">
                New Password (minimum 8 characters)
              </label>
              <input
                id="setup-pass"
                type="password"
                className="input"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="setup-confirm">
                Confirm Password
              </label>
              <input
                id="setup-confirm"
                type="password"
                className="input"
                required
                minLength={8}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={submitting}
            >
              {submitting ? 'Saving password…' : 'Activate Account'}
            </button>
          </form>
        )}

        <p className="muted" style={{ marginTop: 16, marginBottom: 0 }}>
          Already configured? <Link to="/login">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
