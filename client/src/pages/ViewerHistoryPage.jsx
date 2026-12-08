import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatBytes, formatDateTime } from '../api/client.js';

export default function ViewerHistoryPage() {
  const [entries, setEntries] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadHistory() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/documents/viewer-history');
      setEntries(res.history || []);
    } catch (err) {
      setError(err.message || 'Failed to load document history.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadHistory();
  }, []);

  const q = query.trim().toLowerCase();
  const filtered = entries.filter(
    (e) =>
      !q ||
      (e.documentName || '').toLowerCase().includes(q) ||
      (e.originalName || '').toLowerCase().includes(q) ||
      (e.uploadedByEmail || '').toLowerCase().includes(q) ||
      (e.note || '').toLowerCase().includes(q) ||
      (e.project?.name || '').toLowerCase().includes(q)
  );

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h1 className="card-title">View Document History ({filtered.length} revisions)</h1>
          <div className="muted">
            Read-only revision history across all shared and project documents authorized for your
            account. Downloads are permitted only where explicitly granted.
          </div>
        </div>
        <div className="row-actions">
          <input
            type="search"
            className="input"
            placeholder="Search document, uploader, or note…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: 'auto', minWidth: 230 }}
          />
          <button type="button" className="btn btn-secondary" onClick={loadHistory}>
            Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <p className="muted">Loading document revision history…</p>
      ) : filtered.length === 0 ? (
        <p className="muted">
          {entries.length === 0
            ? 'No authorized document revisions available yet.'
            : 'No document revisions match your filter.'}
        </p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Document</th>
                <th>Revision</th>
                <th>Project / Owner</th>
                <th>Updated By</th>
                <th>Note</th>
                <th>Date</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={`${item.documentUuid}-v${item.versionNumber}`}>
                  <td>
                    <strong>{item.documentName}</strong>
                    <div className="mono muted">{item.documentUuid}</div>
                    <div className="muted">{formatBytes(item.sizeBytes)}</div>
                  </td>
                  <td>
                    <span className="badge badge-neutral">v{item.versionNumber}</span>
                    {item.versionNumber === item.currentVersion && (
                      <div style={{ marginTop: 4 }}>
                        <span className="badge badge-info">Current</span>
                      </div>
                    )}
                  </td>
                  <td>
                    <div>
                      {item.project ? (
                        <span className="badge badge-info">{item.project.name}</span>
                      ) : (
                        <span className="muted">Direct Share</span>
                      )}
                    </div>
                    <div className="muted">{item.ownerEmail}</div>
                  </td>
                  <td>{item.uploadedByEmail}</td>
                  <td>{item.note}</td>
                  <td>{formatDateTime(item.createdAt)}</td>
                  <td>
                    <div className="row-actions">
                      <a
                        className="btn btn-primary btn-sm"
                        href={`/api/documents/${item.documentUuid}/view?version=${item.versionNumber}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Preview
                      </a>
                      <Link
                        className="btn btn-secondary btn-sm"
                        to={`/documents/${item.documentUuid}#version-history`}
                      >
                        Details
                      </Link>
                      {item.canDownload ? (
                        <a
                          className="btn btn-secondary btn-sm"
                          href={`/api/documents/${item.documentUuid}/download?version=${item.versionNumber}`}
                        >
                          Download
                        </a>
                      ) : (
                        <span className="badge badge-warn">View Only</span>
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
