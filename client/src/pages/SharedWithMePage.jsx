import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatBytes, formatDateTime } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function SharedWithMePage() {
  const { user } = useAuth();
  const [sharedDocs, setSharedDocs] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadShared() {
    setError('');
    try {
      const res = await apiRequest('/api/documents/shared-with-me');
      setSharedDocs(res.documents);
    } catch (err) {
      setError(err.message || 'Failed to load shared documents.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadShared();
  }, []);

  const q = query.trim().toLowerCase();
  const filtered = sharedDocs.filter(
    (d) =>
      !q ||
      d.originalName.toLowerCase().includes(q) ||
      d.owner.email.toLowerCase().includes(q) ||
      d.uuid.toLowerCase().includes(q)
  );
  const downloadableCount = sharedDocs.filter((d) => d.permission === 'download').length;

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h1 className="card-title">
            {user?.role === 'viewer' ? 'Viewer Portal — Shared Documents' : 'Shared With Me'} (
            {sharedDocs.length})
          </h1>
          <div className="muted">
            {user?.role === 'viewer'
              ? 'Read-only access enforced by the server. Downloads require explicit download permission.'
              : 'Documents colleagues shared with your account. Every open/download is checked live on the server.'}
          </div>
        </div>
        <div className="row-actions">
          <input
            type="search"
            className="input"
            placeholder="Filter by file or owner…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: 'auto', minWidth: 220 }}
          />
          <Link className="btn btn-secondary" to="/requests">
            Request Access
          </Link>
        </div>
      </div>

      {user?.role === 'viewer' && (
        <div className="stat-grid">
          <div className="stat-card">
            <div className="muted">Authorized Shared Docs</div>
            <div className="stat-value">{sharedDocs.length}</div>
          </div>
          <div className="stat-card">
            <div className="muted">Download Permitted</div>
            <div className="stat-value" style={{ color: 'var(--success)' }}>
              {downloadableCount}
            </div>
          </div>
          <div className="stat-card">
            <div className="muted">View-Only Docs</div>
            <div className="stat-value" style={{ color: 'var(--warn)' }}>
              {sharedDocs.length - downloadableCount}
            </div>
          </div>
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <p className="muted">Loading shared documents…</p>
      ) : filtered.length === 0 ? (
        <p className="muted">
          {sharedDocs.length === 0
            ? 'No documents are currently shared with you.'
            : 'No shared documents match your filter.'}
        </p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Document</th>
                <th>Owner</th>
                <th>Size</th>
                <th>Your Permission</th>
                <th>Expires</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((doc) => (
                <tr key={doc.uuid}>
                  <td>
                    <div>
                      <strong>{doc.originalName}</strong>
                    </div>
                    <div className="mono muted">{doc.uuid}</div>
                    {doc.personalMessage && (
                      <div style={{ marginTop: 4, fontSize: '0.85rem' }}>
                        <strong>Message:</strong> "{doc.personalMessage}"
                      </div>
                    )}
                  </td>
                  <td>
                    <div>{doc.owner.name}</div>
                    <div className="muted">{doc.owner.email}</div>
                  </td>
                  <td>{formatBytes(doc.sizeBytes)}</td>
                  <td>
                    <span
                      className={`badge ${
                        doc.permission === 'download' ? 'badge-success' : 'badge-warn'
                      }`}
                    >
                      {doc.permission === 'download' ? 'View & Download' : 'View Only'}
                    </span>
                  </td>
                  <td>{doc.expiresAt ? formatDateTime(doc.expiresAt) : 'No expiry'}</td>
                  <td>
                    <div className="row-actions">
                      <Link className="btn btn-primary btn-sm" to={`/documents/${doc.uuid}`}>
                        Open
                      </Link>
                      {doc.permission === 'download' && (
                        <a
                          className="btn btn-secondary btn-sm"
                          href={`/api/documents/${doc.uuid}/download`}
                        >
                          Download
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
