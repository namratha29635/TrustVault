import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest, formatBytes, formatDateTime } from '../api/client.js';
import DocumentViewer from '../components/DocumentViewer.jsx';
import AuditTable from '../components/AuditTable.jsx';

export default function DocumentDetailPage() {
  const { uuid } = useParams();
  const navigate = useNavigate();

  const [docData, setDocData] = useState(null);
  const [shares, setShares] = useState([]);
  const [audit, setAudit] = useState({ logs: [], verification: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [shareEmail, setShareEmail] = useState('');
  const [sharePermission, setSharePermission] = useState('view');
  const [sharing, setSharing] = useState(false);

  async function loadAll() {
    setError('');
    try {
      const meta = await apiRequest(`/api/documents/${uuid}`);
      setDocData(meta);

      if (meta.access.canManage) {
        const [sharesRes, auditRes] = await Promise.all([
          apiRequest(`/api/shares/documents/${uuid}`),
          apiRequest(`/api/audit/documents/${uuid}`),
        ]);
        setShares(sharesRes.shares);
        setAudit({ logs: auditRes.logs, verification: auditRes.verification });
      }
    } catch (err) {
      setError(err.message || 'Unable to load document.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [uuid]);

  async function handleGrantShare(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSharing(true);
    try {
      await apiRequest(`/api/shares/documents/${uuid}`, {
        method: 'POST',
        body: JSON.stringify({ email: shareEmail, permission: sharePermission }),
      });
      setNotice(`Shared with ${shareEmail} (${sharePermission}).`);
      setShareEmail('');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not share document.');
    } finally {
      setSharing(false);
    }
  }

  async function handleRevoke(shareId, recipientEmail) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/shares/documents/${uuid}/${shareId}`, {
        method: 'DELETE',
      });
      setNotice(`Revoked access for ${recipientEmail}. All their links stopped working immediately.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Revoke failed.');
    }
  }

  async function handleDeleteDoc() {
    if (!window.confirm('Delete this document permanently?')) return;
    try {
      await apiRequest(`/api/documents/${uuid}`, { method: 'DELETE' });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message || 'Delete failed.');
    }
  }

  function copyShareLink(token) {
    const url = `${window.location.origin}/shared/${token}`;
    navigator.clipboard?.writeText(url);
    setNotice(`Copied recipient-bound share link: ${url}`);
  }

  if (loading) {
    return <p className="muted">Loading document…</p>;
  }

  if (!docData) {
    return (
      <div className="card">
        <div className="alert alert-error">{error || 'Access denied.'}</div>
        <Link className="btn btn-secondary" to="/">
          Back to My Documents
        </Link>
      </div>
    );
  }

  const { document: doc, access } = docData;
  const activeShares = shares.filter((s) => !s.revokedAt);
  const revokedShares = shares.filter((s) => s.revokedAt);

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <Link to="/">← Back to My Documents</Link>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">{doc.originalName}</h1>
            <div className="mono muted">{doc.uuid}</div>
          </div>

          <div className="row-actions">
            <span className="badge badge-info">
              Role: {access.effectivePermission.toUpperCase()}
            </span>
            {access.canManage && (
              <button type="button" className="btn btn-danger btn-sm" onClick={handleDeleteDoc}>
                Delete Document
              </button>
            )}
          </div>
        </div>

        <div className="muted">
          Owner: <strong>{doc.owner.name}</strong> ({doc.owner.email}) · Size:{' '}
          {formatBytes(doc.sizeBytes)} · Type: <code>{doc.mimeType}</code> · Uploaded:{' '}
          {formatDateTime(doc.createdAt)}
        </div>
      </div>

      <DocumentViewer
        viewUrl={`/api/documents/${doc.uuid}/view`}
        downloadUrl={`/api/documents/${doc.uuid}/download`}
        mimeType={doc.mimeType}
        originalName={doc.originalName}
        canDownload={access.canDownload}
      />

      {access.canManage && (
        <>
          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>
              Share & Access Control (Owner Only)
            </h2>

            <form
              onSubmit={handleGrantShare}
              style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}
            >
              <input
                type="email"
                className="input"
                placeholder="Colleague email address"
                required
                value={shareEmail}
                onChange={(e) => setShareEmail(e.target.value)}
                style={{ flex: '2 1 240px' }}
              />
              <select
                className="select"
                value={sharePermission}
                onChange={(e) => setSharePermission(e.target.value)}
                style={{ flex: '1 1 150px' }}
              >
                <option value="view">View only</option>
                <option value="download">View & Download</option>
              </select>
              <button type="submit" className="btn btn-primary" disabled={sharing}>
                {sharing ? 'Granting…' : 'Grant Access'}
              </button>
            </form>

            <h3 style={{ fontSize: '0.96rem', marginBottom: 8 }}>
              Active Shares ({activeShares.length})
            </h3>
            {activeShares.length === 0 ? (
              <p className="muted">Not currently shared with anyone (private).</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Recipient</th>
                      <th>Permission</th>
                      <th>Granted</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeShares.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <div>{s.sharedWith?.name}</div>
                          <div className="muted">{s.sharedWith?.email}</div>
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              s.permission === 'download' ? 'badge-success' : 'badge-warn'
                            }`}
                          >
                            {s.permission}
                          </span>
                        </td>
                        <td>{formatDateTime(s.createdAt)}</td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => copyShareLink(s.shareToken)}
                            >
                              Copy Share Link
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleRevoke(s.id, s.sharedWith?.email)}
                            >
                              Revoke Immediately
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {revokedShares.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <h3 style={{ fontSize: '0.96rem', marginBottom: 8 }}>
                  Revoked History ({revokedShares.length})
                </h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Recipient</th>
                        <th>Prior Level</th>
                        <th>Revoked At</th>
                      </tr>
                    </thead>
                    <tbody>
                      {revokedShares.map((s) => (
                        <tr key={s.id}>
                          <td>{s.sharedWith?.email}</td>
                          <td>
                            <span className="badge badge-neutral">{s.permission}</span>
                          </td>
                          <td>{formatDateTime(s.revokedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>
              Document Audit Trail (Append-Only)
            </h2>
            <AuditTable logs={audit.logs} verification={audit.verification} />
          </div>
        </>
      )}
    </div>
  );
}
