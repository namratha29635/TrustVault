import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatBytes, formatDateTime } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function AdminPage() {
  const { user, showFlash } = useAuth();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadOverview() {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/admin/overview');
      setOverview(data);
    } catch (err) {
      setError(err.message || 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  async function handleRevokeAll(uuid, name) {
    if (!window.confirm(`Revoke ALL active shares on "${name}" immediately?`)) return;
    try {
      const res = await apiRequest(`/api/shares/documents/${uuid}`, { method: 'DELETE' });
      showFlash(`Revoked ${res.revokedCount} active share(s) on "${name}".`, 'success');
      await loadOverview();
    } catch (err) {
      setError(err.message || 'Revoke all failed.');
    }
  }

  async function handleRoleChange(userId, email, nextRole) {
    setError('');
    try {
      await apiRequest(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      showFlash(`Updated ${email} role to ${nextRole.toUpperCase()}.`, 'success');
      await loadOverview();
    } catch (err) {
      setError(err.message || 'Role update failed.');
    }
  }

  async function handleDeleteDoc(uuid, name) {
    if (!window.confirm(`Permanently delete "${name}"?`)) return;
    try {
      await apiRequest(`/api/documents/${uuid}`, { method: 'DELETE' });
      showFlash(`Deleted "${name}".`, 'success');
      await loadOverview();
    } catch (err) {
      setError(err.message || 'Delete failed.');
    }
  }

  if (user?.role !== 'admin') {
    return (
      <div className="card">
        <h1 className="card-title">Access Denied</h1>
        <div className="alert alert-error">Admin privileges are required to view this console.</div>
        <Link className="btn btn-secondary" to="/">
          Back to My Documents
        </Link>
      </div>
    );
  }

  if (loading) {
    return <p className="muted">Loading admin governance overview…</p>;
  }

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      {overview && (
        <>
          <div className="card">
            <div className="card-header">
              <div>
                <h1 className="card-title">Admin Governance Console</h1>
                <div className="muted">
                  System-wide oversight (G4). Admins can govern roles, shares, delete documents,
                  and inspect audit trails without bypassing private document content.
                </div>
              </div>
              <button type="button" className="btn btn-secondary" onClick={loadOverview}>
                Refresh
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: 12,
                marginBottom: 16,
              }}
            >
              <div className="card" style={{ marginBottom: 0, background: 'var(--surface-muted)' }}>
                <div className="muted">Registered Accounts</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{overview.stats.totalUsers}</div>
              </div>
              <div className="card" style={{ marginBottom: 0, background: 'var(--surface-muted)' }}>
                <div className="muted">Stored Documents</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>
                  {overview.stats.totalDocuments}
                </div>
              </div>
              <div className="card" style={{ marginBottom: 0, background: 'var(--surface-muted)' }}>
                <div className="muted">Active Shares</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>
                  {overview.stats.activeShares}
                </div>
              </div>
              <div className="card" style={{ marginBottom: 0, background: 'var(--surface-muted)' }}>
                <div className="muted">Blocked Attempts</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--danger)' }}>
                  {overview.stats.deniedAttempts}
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
                  <strong>Audit Chain Healthy:</strong> {overview.verification.totalEntries}{' '}
                  hash-chained events verified.
                </>
              ) : (
                <>
                  <strong>Integrity Alert:</strong> {overview.verification?.reason}
                </>
              )}
            </div>
          </div>

          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>
              Users & Role Assignment ({overview.users.length})
            </h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Assign Role</th>
                    <th>Owned Docs</th>
                    <th>Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.name}</td>
                      <td>{u.email}</td>
                      <td>
                        <span
                          className={`badge ${
                            u.role === 'admin'
                              ? 'badge-warn'
                              : u.role === 'editor'
                                ? 'badge-info'
                                : u.role === 'viewer'
                                  ? 'badge-danger'
                                  : 'badge-success'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td>
                        {u.id === user.id ? (
                          <span className="muted">Current Admin</span>
                        ) : (
                          <select
                            className="select"
                            value={u.role}
                            onChange={(e) => handleRoleChange(u.id, u.email, e.target.value)}
                            style={{ width: 'auto', padding: '4px 8px', fontSize: '0.84rem' }}
                          >
                            <option value="user">user</option>
                            <option value="editor">editor</option>
                            <option value="viewer">viewer</option>
                            <option value="admin">admin</option>
                          </select>
                        )}
                      </td>
                      <td>{u.documentCount}</td>
                      <td>{formatDateTime(u.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>
              All Documents Metadata ({overview.documents.length})
            </h2>
            {overview.documents.length === 0 ? (
              <p className="muted">No documents uploaded yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Document</th>
                      <th>Owner</th>
                      <th>Size</th>
                      <th>Active Shares</th>
                      <th>Uploaded</th>
                      <th>Governance Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.documents.map((doc) => (
                      <tr key={doc.uuid}>
                        <td>
                          <div>
                            <strong>{doc.originalName}</strong>
                          </div>
                          <div className="mono muted">{doc.uuid}</div>
                        </td>
                        <td>
                          <div>{doc.owner.name}</div>
                          <div className="muted">{doc.owner.email}</div>
                        </td>
                        <td>{formatBytes(doc.sizeBytes)}</td>
                        <td>
                          {doc.activeShareCount > 0 ? (
                            <span className="badge badge-info">{doc.activeShareCount}</span>
                          ) : (
                            <span className="badge badge-neutral">Private</span>
                          )}
                        </td>
                        <td>{formatDateTime(doc.createdAt)}</td>
                        <td>
                          <div className="row-actions">
                            {doc.activeShareCount > 0 && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleRevokeAll(doc.uuid, doc.originalName)}
                              >
                                Revoke All
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleDeleteDoc(doc.uuid, doc.originalName)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
