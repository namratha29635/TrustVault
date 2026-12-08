import { useState } from 'react';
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

function getNavSectionsForRole(role) {
  if (role === 'admin') {
    return [
      {
        label: 'Admin Module',
        links: [
          { to: '/admin', label: 'Overview', end: true },
          { to: '/admin/users', label: 'Users' },
          { to: '/admin/projects', label: 'Projects' },
          { to: '/admin/documents', label: 'Documents' },
          { to: '/admin/permissions', label: 'Access & Permissions' },
          { to: '/admin/requests', label: 'Access Requests' },
          { to: '/admin/audit', label: 'Audit Logs' },
          { to: '/admin/security', label: 'Security Events' },
          { to: '/admin/settings', label: 'Settings' },
        ],
      },
      {
        label: 'Personal & Messaging',
        links: [
          { to: '/notifications', label: 'Notifications', showUnread: true },
          { to: '/', label: 'My Personal Vault', end: true },
          { to: '/profile', label: 'Profile & Security' },
        ],
      },
    ];
  }

  if (role === 'manager') {
    return [
      {
        label: 'Manager Workspace',
        links: [
          { to: '/projects', label: 'Manager Workspace' },
          { to: '/requests', label: 'Access Requests' },
          { to: '/', label: 'Upload & My Docs', end: true },
          { to: '/shared', label: 'Shared With Me' },
        ],
      },
      {
        label: 'Alerts & Activity',
        links: [
          { to: '/notifications', label: 'Notifications', showUnread: true },
          { to: '/audit', label: 'My Activity Log' },
          { to: '/profile', label: 'Profile & Security' },
        ],
      },
    ];
  }

  if (role === 'editor') {
    return [
      {
        label: 'Editor Workspace',
        links: [
          { to: '/projects', label: 'Editor Projects' },
          { to: '/', label: 'Upload & My Docs', end: true },
          { to: '/shared', label: 'Edit Received Docs' },
          { to: '/requests', label: 'Request Access' },
        ],
      },
      {
        label: 'Alerts & Activity',
        links: [
          { to: '/notifications', label: 'Notifications', showUnread: true },
          { to: '/audit', label: 'My Activity Log' },
          { to: '/profile', label: 'Profile & Security' },
        ],
      },
    ];
  }

  if (role === 'viewer') {
    return [
      {
        label: 'Viewer Portal',
        links: [
          { to: '/shared', label: 'View Documents' },
          { to: '/history', label: 'View Document History' },
          { to: '/projects', label: 'Assigned Projects' },
          { to: '/requests', label: 'Request Access' },
        ],
      },
      {
        label: 'Alerts & Activity',
        links: [
          { to: '/notifications', label: 'Notifications', showUnread: true },
          { to: '/audit', label: 'My Activity History' },
          { to: '/profile', label: 'Profile & Security' },
        ],
      },
    ];
  }

  // Standard User (Private Vault Owner)
  return [
    {
      label: 'Private Vault',
      links: [
        { to: '/', label: 'My Documents', end: true },
        { to: '/shared', label: 'Shared With Me' },
        { to: '/projects', label: 'Projects' },
        { to: '/requests', label: 'Access Requests' },
      ],
    },
    {
      label: 'Alerts & Activity',
      links: [
        { to: '/notifications', label: 'Notifications', showUnread: true },
        { to: '/audit', label: 'Audit Trail' },
        { to: '/profile', label: 'Profile & Security' },
      ],
    },
  ];
}

export default function Sidebar() {
  const { user, unreadCount, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  async function handleLogout() {
    setMobileOpen(false);
    try {
      await logout();
      navigate('/');
    } catch {
      navigate('/');
    }
  }

  const sections = getNavSectionsForRole(user.role);

  return (
    <aside className="sidebar" aria-label="Primary Sidebar Navigation">
      <div className="sidebar-brand">
        <span className="sidebar-logo">TrustVault</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <ThemeToggleButton compact variant="sidebar" />
          <span className="badge badge-info sidebar-zt-badge">Zero-Trust</span>
          <button
            type="button"
            className="sidebar-mobile-toggle"
            aria-expanded={mobileOpen}
            aria-controls="sidebar-mobile-drawer"
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            {mobileOpen ? 'Close' : 'Menu'}
            {!mobileOpen && unreadCount > 0 && (
              <span className="badge badge-warn">{unreadCount}</span>
            )}
          </button>
        </div>
      </div>

      <div id="sidebar-mobile-drawer" className={`sidebar-drawer ${mobileOpen ? 'open' : ''}`}>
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
          {sections.map((section) => (
            <div key={section.label} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div className="sidebar-section-label">{section.label}</div>
              {section.links.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={Boolean(item.end)}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                >
                  <span>{item.label}</span>
                  {item.showUnread && unreadCount > 0 && (
                    <span className="badge badge-warn">{unreadCount}</span>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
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
      </div>
    </aside>
  );
}
