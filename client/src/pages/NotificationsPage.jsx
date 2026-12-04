import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatDateTime } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

function emailBadge(status) {
  if (status === 'sent') return <span className="badge badge-success">Email Sent</span>;
  if (status === 'failed') return <span className="badge badge-danger">Email Failed</span>;
  return <span className="badge badge-neutral">In-App</span>;
}

export default function NotificationsPage() {
  const { refreshUnreadCount } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadNotifications() {
    setError('');
    try {
      const res = await apiRequest('/api/notifications');
      setItems(res.notifications);
      await refreshUnreadCount();
    } catch (err) {
      setError(err.message || 'Failed to load notifications.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadNotifications();
  }, []);

  async function handleMarkRead(id) {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      await loadNotifications();
    } catch (err) {
      setError(err.message || 'Could not update notification.');
    }
  }

  async function handleMarkAllRead() {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      await loadNotifications();
    } catch (err) {
      setError(err.message || 'Could not mark all read.');
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h1 className="card-title">Real-Time Notifications</h1>
          <div className="muted">
            Live alerts for account registration, shared documents, revocations, access requests,
            and role updates (with optional SMTP email delivery).
          </div>
        </div>
        <div className="row-actions">
          <button type="button" className="btn btn-secondary" onClick={handleMarkAllRead}>
            Mark All Read
          </button>
          <button type="button" className="btn btn-secondary" onClick={loadNotifications}>
            Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <p className="muted">Loading notifications…</p>
      ) : items.length === 0 ? (
        <p className="muted">No notifications yet.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.map((n) => (
            <div
              key={n.id}
              className="card"
              style={{
                marginBottom: 0,
                background: n.read ? 'var(--surface)' : '#eff6ff',
                borderColor: n.read ? 'var(--border)' : '#93c5fd',
              }}
            >
              <div className="card-header" style={{ marginBottom: 6 }}>
                <div className="row-actions">
                  <strong>{n.title}</strong>
                  {!n.read && <span className="badge badge-info">New</span>}
                  {emailBadge(n.emailStatus)}
                </div>
                <span className="muted">{formatDateTime(n.createdAt)}</span>
              </div>

              <div style={{ marginBottom: 10 }}>{n.message}</div>

              <div className="row-actions">
                {n.documentUuid && n.type !== 'ACCESS_REVOKED' && (
                  <Link className="btn btn-primary btn-sm" to={`/documents/${n.documentUuid}`}>
                    Open Document
                  </Link>
                )}
                {!n.read && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleMarkRead(n.id)}
                  >
                    Mark as Read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
