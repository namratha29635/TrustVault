import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { ThemeToggleButton } from '../context/ThemeContext.jsx';

function roleBadgeStyle(role) {
  switch (role) {
    case 'admin':
      return 'badge-warn';
    case 'manager':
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
      return 'Full system governance, RBAC, audit & security';
    case 'manager':
      return 'Project management, member roles & approvals';
    case 'editor':
      return 'Upload, edit, version & collaborate on projects';
    case 'viewer':
      return 'Read-only access to authorized documents';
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
      navigate('/');
    } catch {
      navigate('/');
    }
  }

  return (
    <aside className="sidebar" aria-label="Primary Sidebar Navigation">
      <div className="sidebar-brand">
        <span className="sidebar-logo">TrustVault</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <ThemeToggleButton compact variant="sidebar" />
          <span className="badge badge-info">Zero-Trust</span>
        </div>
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
          to="/projects"
          className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
        >
          <span>
            {user.role === 'manager'
              ? 'Manager Workspace'
              : user.role === 'viewer'
                ? 'Viewer Portal'
                : 'Projects'}
          </span>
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

        <div className="sidebar-section-label">Activity</div>
        <NavLink
          to="/audit"
          className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
        >
          <span>Audit Trail</span>
        </NavLink>

        {user.role === 'admin' && (
          <>
            <div className="sidebar-section-label">Admin Module</div>
            <NavLink
              to="/admin"
              end
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <span>Overview</span>
            </NavLink>
            <NavLink
              to="/admin/users"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <span>Users</span>
            </NavLink>
            <NavLink
              to="/admin/projects"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <span>Projects</span>
            </NavLink>
            <NavLink
              to="/admin/documents"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <span>Documents</span>
            </NavLink>
            <NavLink
              to="/admin/permissions"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <span>Access & Permissions</span>
            </NavLink>
            <NavLink
              to="/admin/requests"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <span>Access Requests</span>
            </NavLink>
            <NavLink
              to="/admin/audit"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <span>Audit Logs</span>
            </NavLink>
            <NavLink
              to="/admin/security"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <span>Security Events</span>
            </NavLink>
            <NavLink
              to="/admin/settings"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <span>Settings</span>
            </NavLink>
          </>
        )}
      </nav>

      <div className="sidebar-footer">
        <ThemeToggleButton variant="sidebar" />
        <div style={{ fontSize: '0.76rem', color: 'var(--sidebar-muted)' }}>
          Server-verified sessions · SHA-256 append-only audit log
        </div>
        <button type="button" className="btn btn-secondary" onClick={handleLogout}>
          Sign out
        </button>
      </div>
    </aside>
  );
}
