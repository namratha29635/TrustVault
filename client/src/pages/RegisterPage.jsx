import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

const ROLE_OPTIONS = [
  {
    id: 'user',
    label: 'User',
    badgeClass: 'badge-success',
    description: 'Upload private docs, share, revoke, and view your audit trail.',
  },
  {
    id: 'editor',
    label: 'Editor',
    badgeClass: 'badge-info',
    description: 'Upload, edit, version & collaborate on authorized project docs.',
  },
  {
    id: 'manager',
    label: 'Manager',
    badgeClass: 'badge-info',
    description: 'Manage assigned projects, members, permissions & requests.',
  },
  {
    id: 'viewer',
    label: 'Viewer',
    badgeClass: 'badge-danger',
    description: 'Read-only collaborator. View shared files; download if permitted.',
  },
  {
    id: 'admin',
    label: 'Admin',
    badgeClass: 'badge-warn',
    description: 'Governance, role assignment & system audit log (requires invite code).',
  },
];

export default function RegisterPage() {
  const { register, clearFlash } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialRole = ROLE_OPTIONS.some((r) => r.id === searchParams.get('role'))
    ? searchParams.get('role')
    : 'user';
  const initialEmail = searchParams.get('email') || '';

  const [name, setName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [role, setRole] = useState(initialRole);
  const [adminInviteCode, setAdminInviteCode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    clearFlash();
    setSubmitting(true);
    try {
      await register(name, email, password, role, adminInviteCode);
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.message || 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="card">
        <h1 className="card-title" style={{ marginBottom: 6 }}>
          Create TrustVault Account
        </h1>
        <p className="muted" style={{ marginTop: 0, marginBottom: 18 }}>
          Choose your workspace role below. Documents remain strictly private until shared.
        </p>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <span className="form-label">Select Account Role</span>
            <div className="role-grid" role="radiogroup" aria-label="Account Role">
              {ROLE_OPTIONS.map((opt) => {
                const isSelected = role === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`role-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => setRole(opt.id)}
                  >
                    <div className="role-card-title">
                      <span>{opt.label}</span>
                      <span className={`badge ${opt.badgeClass}`}>
                        {isSelected ? 'Selected' : opt.id.toUpperCase()}
                      </span>
                    </div>
                    <div className="role-card-desc">{opt.description}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {role === 'admin' && (
            <div className="form-group">
              <label className="form-label" htmlFor="reg-invite">
                Admin Invite Code
              </label>
              <input
                id="reg-invite"
                className="input mono"
                type="password"
                required
                placeholder="Enter server Admin Invite Code"
                value={adminInviteCode}
                onChange={(e) => setAdminInviteCode(e.target.value)}
              />
              <div className="muted" style={{ marginTop: 4, fontSize: '0.78rem' }}>
                Restricted role: requires the server-configured invite code or an invitation link
                from an existing Administrator.
              </div>
            </div>
          )}

          <div className="form-group">
            <label className="form-label" htmlFor="reg-name">
              Full Name
            </label>
            <input
              id="reg-name"
              className="input"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="reg-email">
              Email
            </label>
            <input
              id="reg-email"
              className="input"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="reg-password">
              Password (minimum 8 characters)
            </label>
            <input
              id="reg-password"
              className="input"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={submitting}>
            {submitting ? 'Creating account…' : `Create ${role.toUpperCase()} Account`}
          </button>
        </form>

        <p className="muted" style={{ marginTop: 16, marginBottom: 0 }}>
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
