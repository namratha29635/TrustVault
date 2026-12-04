import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

function roleBadgeStyle(role) {
  switch (role) {
    case 'admin':
      return 'badge-warn';
    case 'editor':
      return 'badge-info';
    case 'viewer':
      return 'badge-danger';
    default:
      return 'badge-success';
  }
}

function roleSummary(role) {
  switch (role) {
    case 'admin':
      return 'Governance, audit oversight & role management';
    case 'editor':
      return 'Upload, share & edit owned metadata';
    case 'viewer':
      return 'Read-only access to shared files';
    default:
      return 'Upload, share & revoke owned documents';
  }
}

export default function Sidebar() {
  const { user, unreadCount, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    try {
      await logout();
      navigate('/login');
    } catch {
      navigate('/login');
    }
  }

  return (
    <aside className="sidebar" aria-label="Primary Sidebar Navigation">
      <div className="sidebar-brand">
        <span className="sidebar-logo">TrustVault</span>
        <span className="badge badge-info">Zero-Trust</span>
      </div>

      <div className="sidebar-profile">
        <div className="sidebar-profile-name">{user.name}</div>
        <div className="sidebar-profile-email">{user.email}</div>
        <span className={`badge ${roleBadgeStyle(user.role)}`}>
          Role: {user.role.toUpperCase()}
        </span>
        <div style={{ fontSize: '0.76rem', color: '#94a3b8', marginTop: 6 }}>
          {roleSummary(user.role)}
        </div>
      </div>

      <nav className="sidebar-nav">
        <div className="sidebar-section-label">Workspace</div>
        <NavLink to="/" end className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
          <span>My Documents</span>
        </NavLink>
        <NavLink
          to="/shared"
          className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
        >
          <span>Shared With Me</span>
        </NavLink>
        <NavLink
          to="/requests"
          className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
        >
          <span>Access Requests</span>
        </NavLink>
        <NavLink
          to="/notifications"
          className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
        >
          <span>Notifications</span>
          {unreadCount > 0 && <span className="badge badge-warn">{unreadCount}</span>}
        </NavLink>

        <div className="sidebar-section-label">Security & Governance</div>
        <NavLink
          to="/audit"
          className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
        >
          <span>Audit Trail</span>
        </NavLink>
        {user.role === 'admin' && (
          <NavLink
            to="/admin"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <span>Admin Console</span>
          </NavLink>
        )}
      </nav>

      <div className="sidebar-footer">
        <div style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
          Server-verified sessions · SHA-256 append-only audit log
        </div>
        <button type="button" className="btn btn-secondary" onClick={handleLogout}>
          Sign out
        </button>
      </div>
    </aside>
  );
}
