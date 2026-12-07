import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatBytes, formatDateTime } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function AdminDocumentsPage() {
  const { user, showFlash } = useAuth();
  const [docs, setDocs] = useState([]);
  const [projects, setProjects] = useState([]);
  const [q, setQ] = useState('');
  const [projectUuid, setProjectUuid] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadDocs() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (projectUuid) params.set('projectUuid', projectUuid);

      const [docsRes, projRes] = await Promise.all([
        apiRequest(`/api/admin/documents?${params.toString()}`),
        apiRequest('/api/projects'),
      ]);
      setDocs(docsRes.documents || []);
      setProjects(projRes.projects || []);
    } catch (err) {
      setError(err.message || 'Failed to load documents.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDocs();
  }, [projectUuid]);

  async function handleRevokeAll(uuid, name) {
    if (!window.confirm(`Revoke ALL active shares on "${name}" immediately?`)) return;
    try {
      const res = await apiRequest(`/api/shares/documents/${uuid}`, { method: 'DELETE' });
      showFlash(`Revoked ${res.revokedCount} active share(s) on "${name}".`, 'success');
      await loadDocs();
    } catch (err) {
      setError(err.message || 'Revoke failed.');
    }
  }

  async function handleDelete(uuid, name) {
    if (!window.confirm(`Permanently delete "${name}"?`)) return;
    try {
      await apiRequest(`/api/documents/${uuid}`, { method: 'DELETE' });
      showFlash(`Deleted "${name}".`, 'success');
      await loadDocs();
    } catch (err) {
      setError(err.message || 'Delete failed.');
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h1 className="card-title">Admin Document Governance ({docs.length})</h1>
          <div className="muted">
            Monitor all documents, owners, projects, versions, sharing, and access activity without
            bypassing private file encryption/authorization.
          </div>
        </div>
        <div className="row-actions">
          <Link className="btn btn-secondary" to="/admin/permissions">
            Manage Permissions
          </Link>
          <Link className="btn btn-primary" to="/">
            + Upload Document
          </Link>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadDocs();
        }}
        style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}
      >
        <input
          type="search"
          className="input"
          placeholder="Search filename or UUID…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: '2 1 240px' }}
        />
        <select
          className="select"
          value={projectUuid}
          onChange={(e) => setProjectUuid(e.target.value)}
          style={{ flex: '1 1 180px' }}
        >
          <option value="">All Projects</option>
          {projects.map((p) => (
            <option key={p.uuid} value={p.uuid}>
              {p.name}
            </option>
          ))}
        </select>
        <button type="submit" className="btn btn-secondary">
          Search
        </button>
      </form>

      {loading ? (
        <p className="muted">Loading documents…</p>
      ) : docs.length === 0 ? (
        <p className="muted">No documents found.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Document</th>
                <th>Owner</th>
                <th>Project</th>
                <th>Versions</th>
                <th>Shares & Overrides</th>
                <th>Activity (V / D / E / Denied)</th>
                <th>Uploaded</th>
                <th>Governance</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.uuid}>
                  <td>
                    <strong>{d.originalName}</strong>
                    <div className="mono muted">{d.uuid}</div>
                    <div className="muted">{formatBytes(d.sizeBytes)}</div>
                  </td>
                  <td>
                    <div>{d.owner.name}</div>
                    <div className="muted">{d.owner.email}</div>
                  </td>
                  <td>{d.project ? d.project.name : <span className="muted">Personal</span>}</td>
                  <td>
                    <span className="badge badge-neutral">v{d.currentVersion}</span>
                    <div className="muted">{d.versionsCount} saved</div>
                  </td>
                  <td>
                    <div>Shares: {d.activeShares.length}</div>
                    <div className="muted">Overrides: {d.permissionOverrides.length}</div>
                  </td>
                  <td className="mono">
                    {d.activity.views} / {d.activity.downloads} / {d.activity.edits} /{' '}
                    <span style={{ color: d.activity.denied > 0 ? 'var(--danger)' : 'inherit' }}>
                      {d.activity.denied}
                    </span>
                  </td>
                  <td>{formatDateTime(d.createdAt)}</td>
                  <td>
                    <div className="row-actions">
                      {d.owner?.email === user?.email && (
                        <Link className="btn btn-primary btn-sm" to={`/documents/${d.uuid}`}>
                          Open / Share
                        </Link>
                      )}
                      {d.activeShares.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleRevokeAll(d.uuid, d.originalName)}
                        >
                          Revoke All
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete(d.uuid, d.originalName)}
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
  );
}
