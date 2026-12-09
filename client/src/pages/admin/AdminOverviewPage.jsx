import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatDateTime } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import CreateUserModal from './CreateUserModal.jsx';

export default function AdminOverviewPage() {
  const { user, showFlash, refreshUnreadCount } = useAuth();
  const [overview, setOverview] = useState(null);
  const [projects, setProjects] = useState([]);
  const [recentNotifs, setRecentNotifs] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [inviteInfo, setInviteInfo] = useState('');

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [ov, proj, notifRes] = await Promise.all([
        apiRequest('/api/admin/overview'),
        apiRequest('/api/projects'),
        apiRequest('/api/notifications').catch(() => ({ notifications: [], unreadCount: 0 })),
      ]);
      setOverview(ov);
      setProjects(proj.projects || []);
      const progressTypes = new Set([
        'PROJECT_STATUS_UPDATED',
        'DOCUMENT_PROGRESS',
        'DOCUMENT_COMMENT',
        'ACCESS_REQUEST',
      ]);
      setRecentNotifs(
        (notifRes.notifications || []).filter((n) => progressTypes.has(n.type)).slice(0, 6)
      );
      setUnreadCount(notifRes.unreadCount || 0);
      await refreshUnreadCount?.();
    } catch (err) {
      setError(err.message || 'Unable to load Admin Dashboard.');
    } finally {
      setLoading(false);
    }
  }

  async function handleMarkNotificationRead(id) {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not update notification.');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  if (user?.role !== 'admin') {
    return (
      <div className="card">
        <div className="alert alert-error">Admin access required.</div>
        <Link className="btn btn-secondary" to="/">
          Back to My Documents
        </Link>
      </div>
    );
  }

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {inviteInfo && <div className="alert alert-info">{inviteInfo}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">Administrative Overview</h1>
            <div className="muted">
              Enterprise governance across users, projects, documents, audit logs, and security
              events.
            </div>
          </div>

          <div className="row-actions">
            <button type="button" className="btn btn-secondary" onClick={loadAll}>
              Refresh
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowCreateModal(true)}
            >
              + Create New User
            </button>
          </div>
        </div>

        {loading || !overview ? (
          <p className="muted">Loading administrative overview…</p>
        ) : (
          <>
            <div className="stat-grid">
              <div className="stat-card">
                <div className="muted">Total Users</div>
                <div className="stat-value">{overview.stats.totalUsers}</div>
              </div>
              <div className="stat-card">
                <div className="muted">Active Users</div>
                <div className="stat-value" style={{ color: 'var(--success)' }}>
                  {overview.stats.activeUsers}
                </div>
              </div>
              <div className="stat-card">
                <div className="muted">Suspended Users</div>
                <div className="stat-value" style={{ color: 'var(--danger)' }}>
                  {overview.stats.suspendedUsers}
                </div>
              </div>
              <div className="stat-card">
                <div className="muted">Total Projects</div>
                <div className="stat-value" style={{ color: 'var(--primary)' }}>
                  {overview.stats.totalProjects}
                </div>
              </div>
            </div>

            <div
              className={`alert ${
                overview.verification?.valid ? 'alert-success' : 'alert-error'
              }`}
              style={{ marginBottom: 0 }}
            >
              {overview.verification?.valid ? (
                <>
                  <strong>Audit Chain Verified:</strong> {overview.verification.totalEntries}{' '}
                  hash-chained entries · {overview.stats.totalDocuments} documents ·{' '}
                  {overview.stats.activeShares} active shares · {overview.stats.deniedAttempts}{' '}
                  blocked access attempts.
                </>
              ) : (
                <>
                  <strong>Integrity Alert:</strong> {overview.verification?.reason}
                </>
              )}
            </div>
          </>
        )}
      </div>

      {overview && (
        <>
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">
                  Incoming Role Progress &amp; Notifications{' '}
                  {unreadCount > 0 && <span className="badge badge-warn">{unreadCount} unread</span>}
                </h2>
                <div className="muted">
                  Status updates, document uploads/edits, and feedback sent by Managers, Editors,
                  Viewers, and Users.
                </div>
              </div>
              <Link className="btn btn-primary btn-sm" to="/notifications">
                Open Notifications
              </Link>
            </div>
            {recentNotifs.length === 0 ? (
              <p className="muted">No role progress notifications yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {recentNotifs.map((n) => (
                  <div
                    key={n.id}
                    className={`card ${!n.read ? 'notif-unread' : ''}`}
                    style={{ marginBottom: 0, padding: '12px 14px' }}
                  >
                    <div className="card-header" style={{ marginBottom: 4 }}>
                      <div className="row-actions">
                        <span className="badge badge-info">{n.type}</span>
                        <strong>{n.title}</strong>
                        {!n.read && <span className="badge badge-warn">New</span>}
                      </div>
                      <div className="row-actions">
                        <span className="muted" style={{ fontSize: '0.8rem' }}>
                          {formatDateTime(n.createdAt)}
                        </span>
                        {!n.read && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleMarkNotificationRead(n.id)}
                          >
                            Mark Read
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: '0.9rem' }}>{n.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Recent Security Events</h2>
              <Link className="btn btn-secondary btn-sm" to="/admin/security">
                Open Security Events
              </Link>
            </div>
            {overview.recentSecurityEvents.length === 0 ? (
              <p className="muted">No security alerts recorded.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Severity</th>
                      <th>Type</th>
                      <th>Actor</th>
                      <th>Details</th>
                      <th>Time</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.recentSecurityEvents.map((ev) => (
                      <tr key={ev._id}>
                        <td>
                          <span
                            className={`badge ${
                              ev.severity === 'High'
                                ? 'badge-danger'
                                : ev.severity === 'Medium'
                                  ? 'badge-warn'
                                  : 'badge-neutral'
                            }`}
                          >
                            {ev.severity}
                          </span>
                        </td>
                        <td className="mono">{ev.type}</td>
                        <td>{ev.actorEmail || 'Unknown'}</td>
                        <td>{ev.details}</td>
                        <td>{formatDateTime(ev.timestamp)}</td>
                        <td>
                          <span className={`badge ${ev.reviewed ? 'badge-success' : 'badge-warn'}`}>
                            {ev.reviewed ? 'Reviewed' : 'Open'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">User Activity Overview</h2>
              <Link className="btn btn-secondary btn-sm" to="/admin/audit">
                View Full Audit Logs
              </Link>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>User</th>
                    <th>Action</th>
                    <th>Resource</th>
                    <th>Details</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.recentActivity.map((log) => (
                    <tr key={log._id || log.sequence}>
                      <td className="mono">{log.sequence}</td>
                      <td>{log.actorEmail}</td>
                      <td>
                        <span className="badge badge-info">{log.action}</span>
                      </td>
                      <td>{log.documentName || log.projectUuid || '—'}</td>
                      <td>{log.details || '—'}</td>
                      <td>{formatDateTime(log.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {showCreateModal && (
        <CreateUserModal
          projects={projects}
          onClose={() => setShowCreateModal(false)}
          onCreated={async (res) => {
            setShowCreateModal(false);
            showFlash(res.message, 'success');
            if (res.inviteCode) {
              setInviteInfo(
                `One-Time Admin Invite Code for ${res.email}: ${res.inviteCode} · Signup Link: ${window.location.origin}${res.registerPath} (Email delivery: ${res.emailStatus})`
              );
            } else if (res.invitePath) {
              setInviteInfo(
                `Invitation setup link for ${res.user.email}: ${window.location.origin}${res.invitePath} (Email delivery: ${res.emailStatus || 'skipped'})`
              );
            }
            await loadAll();
          }}
        />
      )}
    </div>
  );
}
