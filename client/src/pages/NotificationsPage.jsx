import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatDateTime } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

function emailBadge(status) {
  if (status === 'sent') return <span className="badge badge-success">Email Sent</span>;
  if (status === 'failed') return <span className="badge badge-danger">Email Failed</span>;
  return <span className="badge badge-neutral">In-App</span>;
}

function typeLabel(type) {
  switch (type) {
    case 'PROJECT_ASSIGNED':
      return 'Project Assigned';
    case 'PROJECT_STATUS_UPDATED':
      return 'Role Progress';
    case 'DOCUMENT_PROGRESS':
      return 'Document Progress';
    case 'PERSONAL_MESSAGE':
      return 'Personal Message';
    case 'DOCUMENT_COMMENT':
      return 'Document Feedback';
    case 'DOCUMENT_SHARED':
      return 'Document Shared';
    case 'ACCESS_REVOKED':
      return 'Access Revoked';
    case 'ACCESS_REQUEST':
      return 'Access Request';
    case 'REQUEST_DECIDED':
      return 'Request Decision';
    default:
      return type;
  }
}

export default function NotificationsPage() {
  const { user, refreshUnreadCount, showFlash } = useAuth();
  const [items, setItems] = useState([]);
  const [sentItems, setSentItems] = useState([]);
  const [accessibleDocs, setAccessibleDocs] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [recipientEmail, setRecipientEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [messageText, setMessageText] = useState('');
  const [selectedDocUuid, setSelectedDocUuid] = useState('');
  const [grantPermission, setGrantPermission] = useState('');
  const [sending, setSending] = useState(false);

  async function loadNotifications() {
    setError('');
    try {
      const [notifRes, mineRes, sharedRes, projDocsRes] = await Promise.all([
        apiRequest('/api/notifications'),
        apiRequest('/api/documents/mine').catch(() => ({ documents: [] })),
        apiRequest('/api/documents/shared-with-me').catch(() => ({ documents: [] })),
        apiRequest('/api/documents/accessible-projects').catch(() => ({ documents: [] })),
      ]);

      setItems(notifRes.notifications || []);
      setSentItems(notifRes.sentMessages || []);

      const docMap = new Map();
      for (const d of mineRes.documents || []) {
        docMap.set(d.uuid, { uuid: d.uuid, name: d.originalName, canGrant: true });
      }
      for (const d of projDocsRes.documents || []) {
        if (!docMap.has(d.uuid)) {
          docMap.set(d.uuid, {
            uuid: d.uuid,
            name: d.originalName,
            canGrant: user?.role === 'admin' || user?.role === 'manager',
          });
        }
      }
      for (const d of sharedRes.documents || []) {
        if (!docMap.has(d.uuid)) {
          docMap.set(d.uuid, { uuid: d.uuid, name: d.originalName, canGrant: false });
        }
      }
      setAccessibleDocs(Array.from(docMap.values()));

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

  async function handleSendMessage(e) {
    e.preventDefault();
    setError('');
    setSending(true);
    try {
      const res = await apiRequest('/api/notifications/message', {
        method: 'POST',
        body: JSON.stringify({
          recipientEmail,
          subject,
          message: messageText,
          documentUuid: selectedDocUuid || undefined,
          grantPermission: selectedDocUuid ? grantPermission : '',
        }),
      });
      showFlash?.(res.message, 'success');
      setRecipientEmail('');
      setSubject('');
      setMessageText('');
      setSelectedDocUuid('');
      setGrantPermission('');
      await loadNotifications();
    } catch (err) {
      setError(err.message || 'Could not send message.');
    } finally {
      setSending(false);
    }
  }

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

  const selectedDocObj = accessibleDocs.find((d) => d.uuid === selectedDocUuid) || null;

  const displayedList =
    filter === 'sent'
      ? sentItems
      : items.filter((n) => {
          if (filter === 'projects') {
            return (
              n.type === 'PROJECT_ASSIGNED' ||
              n.type === 'PROJECT_STATUS_UPDATED' ||
              n.type === 'DOCUMENT_PROGRESS' ||
              n.type === 'DOCUMENT_COMMENT'
            );
          }
          if (filter === 'messages') {
            return n.type === 'PERSONAL_MESSAGE';
          }
          if (filter === 'shares') {
            return (
              n.type === 'DOCUMENT_SHARED' ||
              n.type === 'ACCESS_REVOKED' ||
              n.type === 'ACCESS_REQUEST' ||
              n.type === 'REQUEST_DECIDED'
            );
          }
          return true;
        });

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Send Personal Message / Share Document Note</h2>
            <div className="muted">
              Available for every role (Admin, Manager, Editor, Viewer, User). Saved permanently in
              notification history and sent by email when SMTP is enabled.
            </div>
          </div>
        </div>

        <form onSubmit={handleSendMessage}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <input
              type="email"
              className="input"
              required
              placeholder="Recipient email address"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              style={{ flex: '1 1 220px' }}
            />
            <input
              type="text"
              className="input"
              maxLength={100}
              placeholder="Subject (optional)"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              style={{ flex: '1 1 200px' }}
            />
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <select
              className="select"
              value={selectedDocUuid}
              onChange={(e) => {
                setSelectedDocUuid(e.target.value);
                setGrantPermission('');
              }}
              style={{ flex: '1 1 220px' }}
            >
              <option value="">Attach accessible document (optional)</option>
              {accessibleDocs.map((d) => (
                <option key={d.uuid} value={d.uuid}>
                  {d.name}
                </option>
              ))}
            </select>

            {selectedDocObj?.canGrant && (
              <select
                className="select"
                value={grantPermission}
                onChange={(e) => setGrantPermission(e.target.value)}
                style={{ flex: '1 1 200px' }}
              >
                <option value="">Keep current sharing (note only)</option>
                <option value="view">Also grant View-Only access</option>
                <option value="download">Also grant View &amp; Download access</option>
                <option value="edit">Also grant View, Download &amp; Edit access</option>
              </select>
            )}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              className="input"
              required
              minLength={2}
              maxLength={420}
              placeholder="Write your personal message…"
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              style={{ flex: '3 1 280px' }}
            />
            <button type="submit" className="btn btn-primary" disabled={sending}>
              {sending ? 'Sending…' : 'Send Personal Message'}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">Notification History & Alerts</h1>
            <div className="muted">
              Persistent history for project assignments, deadlines, user/editor status updates (In
              Process / Submitted), shared documents, personal messages, and access requests.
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

        <div className="row-actions" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
          {[
            { id: 'all', label: `All (${items.length})` },
            { id: 'projects', label: 'Projects & Progress' },
            { id: 'messages', label: 'Personal Messages' },
            { id: 'shares', label: 'Shares & Requests' },
            { id: 'sent', label: `Sent by Me (${sentItems.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`btn btn-sm ${filter === tab.id ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="muted">Loading notification history…</p>
        ) : displayedList.length === 0 ? (
          <p className="muted">No notifications in this category yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {displayedList.map((n) => (
              <div
                key={n.id}
                className={`card ${filter !== 'sent' && !n.read ? 'notif-unread' : ''}`}
                style={{ marginBottom: 0 }}
              >
                <div className="card-header" style={{ marginBottom: 6 }}>
                  <div className="row-actions">
                    <strong>{n.title}</strong>
                    <span className="badge badge-info">{typeLabel(n.type)}</span>
                    {filter !== 'sent' && !n.read && <span className="badge badge-warn">New</span>}
                    {emailBadge(n.emailStatus)}
                  </div>
                  <span className="muted">{formatDateTime(n.createdAt)}</span>
                </div>

                <div style={{ marginBottom: 8 }}>{n.message}</div>

                {(n.senderEmail || n.recipientEmail) && (
                  <div className="muted" style={{ fontSize: '0.84rem', marginBottom: 8 }}>
                    {filter === 'sent'
                      ? `To: ${n.recipientName || ''} (${n.recipientEmail || '—'})`
                      : `From: ${n.senderName || ''} (${n.senderEmail})`}
                  </div>
                )}

                <div className="row-actions">
                  {n.projectUuid && (
                    <Link className="btn btn-primary btn-sm" to="/projects">
                      Open Project Workspace
                    </Link>
                  )}
                  {n.type === 'ACCESS_REQUEST' && !n.documentUuid && user?.role === 'admin' && (
                    <Link className="btn btn-primary btn-sm" to="/admin/projects">
                      Review Project Request
                    </Link>
                  )}
                  {n.documentUuid && n.type !== 'ACCESS_REVOKED' && (
                    <Link className="btn btn-primary btn-sm" to={`/documents/${n.documentUuid}`}>
                      Open Document
                    </Link>
                  )}
                  {filter !== 'sent' && !n.read && (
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
    </div>
  );
}
