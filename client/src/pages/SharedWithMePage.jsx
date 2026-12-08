import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatBytes, formatDateTime } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

function formatWorkStatus(status) {
  if (status === 'in_progress') return 'In Process';
  if (status === 'submitted') return 'Submitted';
  return 'Not Started';
}

function workStatusBadgeClass(status) {
  if (status === 'submitted') return 'badge-success';
  if (status === 'in_progress') return 'badge-info';
  return 'badge-neutral';
}

export default function SharedWithMePage() {
  const { user } = useAuth();
  const [sharedDocs, setSharedDocs] = useState([]);
  const [projectDocs, setProjectDocs] = useState([]);
  const [projects, setProjects] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadShared() {
    setError('');
    try {
      const [sharedRes, projDocsRes, projRes] = await Promise.all([
        apiRequest('/api/documents/shared-with-me'),
        apiRequest('/api/documents/accessible-projects').catch(() => ({ documents: [] })),
        apiRequest('/api/projects').catch(() => ({ projects: [] })),
      ]);
      setSharedDocs(sharedRes.documents || []);
      setProjectDocs(projDocsRes.documents || []);
      setProjects(projRes.projects || []);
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
  const filteredDirect = sharedDocs.filter(
    (d) =>
      !q ||
      d.originalName.toLowerCase().includes(q) ||
      (d.owner?.email || '').toLowerCase().includes(q) ||
      (d.project?.name || '').toLowerCase().includes(q) ||
      d.uuid.toLowerCase().includes(q)
  );
  const filteredProjDocs = projectDocs.filter(
    (d) =>
      !q ||
      d.originalName.toLowerCase().includes(q) ||
      (d.owner?.email || '').toLowerCase().includes(q) ||
      (d.project?.name || '').toLowerCase().includes(q) ||
      d.uuid.toLowerCase().includes(q)
  );

  const projectMap = new Map(projects.map((p) => [p.uuid, p]));
  const downloadableCount = sharedDocs.filter(
    (d) => d.permission === 'download' || (user?.role !== 'viewer' && d.permission === 'edit')
  ).length;

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">
              {user?.role === 'viewer'
                ? 'Viewer Portal — Authorized Shared & Project Documents'
                : 'Shared With Me'}{' '}
              ({sharedDocs.length})
            </h1>
            <div className="muted">
              {user?.role === 'viewer'
                ? 'Read-only access enforced by the server. Shows documents shared directly with you plus your assigned project documents & team assignments (unshared private docs remain hidden under Zero-Trust G1).'
                : 'Documents colleagues shared with your account. Every open, edit, or download is checked live on the server.'}
            </div>
          </div>
          <div className="row-actions">
            <input
              type="search"
              className="input"
              placeholder="Filter by file, owner, or project…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ width: 'auto', minWidth: 220 }}
            />
            {user?.role === 'viewer' && (
              <Link className="btn btn-secondary" to="/audit">
                My Activity History
              </Link>
            )}
            <Link className="btn btn-secondary" to="/requests">
              Request Access
            </Link>
          </div>
        </div>

        {user?.role === 'viewer' && (
          <div className="stat-grid">
            <div className="stat-card">
              <div className="muted">Direct Shared Docs</div>
              <div className="stat-value">{sharedDocs.length}</div>
            </div>
            <div className="stat-card">
              <div className="muted">Assigned Project Docs</div>
              <div className="stat-value" style={{ color: 'var(--primary)' }}>
                {projectDocs.length}
              </div>
            </div>
            <div className="stat-card">
              <div className="muted">Download Permitted</div>
              <div className="stat-value" style={{ color: 'var(--success)' }}>
                {downloadableCount}
              </div>
            </div>
            <div className="stat-card">
              <div className="muted">Assigned Projects</div>
              <div className="stat-value">{projects.length}</div>
            </div>
          </div>
        )}

        {loading ? (
          <p className="muted">Loading shared documents…</p>
        ) : filteredDirect.length === 0 ? (
          <p className="muted">
            {sharedDocs.length === 0
              ? 'No documents are currently shared directly with you.'
              : 'No direct shares match your filter.'}
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Shared By</th>
                  <th>Project / Scope</th>
                  <th>Size</th>
                  <th>Your Permission</th>
                  <th>Shared / Expires</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredDirect.map((doc) => {
                  const canDownload =
                    doc.permission === 'download' ||
                    (user?.role !== 'viewer' && doc.permission === 'edit');
                  return (
                    <tr key={doc.uuid}>
                      <td>
                        <div>
                          <strong>{doc.originalName}</strong>{' '}
                          <span className="badge badge-neutral">v{doc.currentVersion || 1}</span>
                        </div>
                        <div className="mono muted">{doc.uuid}</div>
                        {doc.personalMessage && (
                          <div style={{ marginTop: 4, fontSize: '0.85rem' }}>
                            <strong>Message:</strong> &ldquo;{doc.personalMessage}&rdquo;
                          </div>
                        )}
                      </td>
                      <td>
                        <div>{doc.owner?.name}</div>
                        <div className="muted">{doc.owner?.email}</div>
                      </td>
                      <td>
                        {doc.project ? (
                          <span className="badge badge-info">{doc.project.name}</span>
                        ) : (
                          <span className="muted">Direct Share</span>
                        )}
                      </td>
                      <td>{formatBytes(doc.sizeBytes)}</td>
                      <td>
                        <span
                          className={`badge ${
                            doc.canEdit
                              ? 'badge-info'
                              : doc.permission === 'download'
                                ? 'badge-success'
                                : 'badge-warn'
                          }`}
                        >
                          {doc.canEdit
                            ? 'View, Download & Edit'
                            : doc.permission === 'download'
                              ? 'View & Download'
                              : 'View Only'}
                        </span>
                      </td>
                      <td>
                        <div>Shared {formatDateTime(doc.sharedAt)}</div>
                        <div className="muted">
                          {doc.expiresAt ? `Expires ${formatDateTime(doc.expiresAt)}` : 'No expiry'}
                        </div>
                      </td>
                      <td>
                        <div className="row-actions">
                          <Link className="btn btn-primary btn-sm" to={`/documents/${doc.uuid}`}>
                            {doc.canEdit ? 'Edit / Replace' : 'Open'}
                          </Link>
                          <Link
                            className="btn btn-secondary btn-sm"
                            to={`/documents/${doc.uuid}#version-history`}
                          >
                            View History
                          </Link>
                          {canDownload && (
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(user?.role === 'viewer' || filteredProjDocs.length > 0) && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Authorized Project Documents &amp; Assignments ({filteredProjDocs.length})
              </h2>
              <div className="muted">
                Documents, owners, and team member assignments across projects you are assigned to.
              </div>
            </div>
            <Link className="btn btn-secondary btn-sm" to="/projects">
              Open Project Workspace
            </Link>
          </div>

          {filteredProjDocs.length === 0 ? (
            <p className="muted">
              No project documents available yet. Visit <strong>Assigned Projects</strong> to see or
              request project assignments.
            </p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Project &amp; Deadline</th>
                    <th>Uploaded By</th>
                    <th>Assigned Members &amp; Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProjDocs.map((d) => {
                    const proj = d.project ? projectMap.get(d.project.uuid) : null;
                    return (
                      <tr key={d.uuid}>
                        <td>
                          <strong>{d.originalName}</strong>{' '}
                          <span className="badge badge-neutral">v{d.currentVersion}</span>
                          <div className="mono muted">
                            {d.folder || '/'} · {d.uuid}
                          </div>
                        </td>
                        <td>
                          <div>
                            <strong>{d.project?.name || 'Project'}</strong>
                          </div>
                          <div className="muted">
                            {proj?.deadline ? `Due ${formatDateTime(proj.deadline)}` : 'No deadline'}
                          </div>
                        </td>
                        <td>
                          <div>{d.owner?.name}</div>
                          <div className="muted">{d.owner?.email}</div>
                        </td>
                        <td>
                          {(proj?.members || []).length === 0 ? (
                            <span className="muted">—</span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              {proj.members.map((m) => (
                                <div key={m.userId} style={{ fontSize: '0.84rem' }}>
                                  <span>{m.email}</span> ({m.projectRole}){' '}
                                  <span className={`badge ${workStatusBadgeClass(m.workStatus)}`}>
                                    {formatWorkStatus(m.workStatus)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="row-actions">
                            <Link className="btn btn-primary btn-sm" to={`/documents/${d.uuid}`}>
                              {d.canEdit ? 'Edit / Replace' : 'Preview'}
                            </Link>
                            <Link
                              className="btn btn-secondary btn-sm"
                              to={`/documents/${d.uuid}#version-history`}
                            >
                              View History
                            </Link>
                            {d.canDownload && (
                              <a
                                className="btn btn-secondary btn-sm"
                                href={`/api/documents/${d.uuid}/download`}
                              >
                                Download
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
