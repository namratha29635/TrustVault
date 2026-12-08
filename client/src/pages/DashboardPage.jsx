import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest, formatBytes, formatDateTime } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function DashboardPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [myDocs, setMyDocs] = useState([]);
  const [sharedToEditDocs, setSharedToEditDocs] = useState([]);
  const [projects, setProjects] = useState([]);
  const [selectedProjectUuid, setSelectedProjectUuid] = useState(
    () => searchParams.get('project') || ''
  );
  const [folder, setFolder] = useState('/');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileInputRef = useRef(null);

  async function loadDocuments() {
    setError('');
    try {
      const [mineRes, projRes, sharedRes] = await Promise.all([
        apiRequest('/api/documents/mine'),
        apiRequest('/api/projects'),
        apiRequest('/api/documents/shared-with-me').catch(() => ({ documents: [] })),
      ]);
      setMyDocs(mineRes.documents);
      setSharedToEditDocs((sharedRes.documents || []).filter((d) => d.canEdit));
      setProjects(
        (projRes.projects || []).filter(
          (p) =>
            user?.role === 'admin' ||
            p.myProjectRole === 'manager' ||
            p.myProjectRole === 'editor'
        )
      );
    } catch (err) {
      setError(err.message || 'Failed to load documents.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDocuments();
  }, []);

  async function handleUpload(e) {
    e.preventDefault();
    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      setError('Please pick a file to upload.');
      return;
    }

    setError('');
    setNotice('');
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      if (selectedProjectUuid) {
        formData.append('projectUuid', selectedProjectUuid);
      }
      if (folder.trim()) {
        formData.append('folder', folder.trim());
      }
      const res = await apiRequest('/api/documents', {
        method: 'POST',
        body: formData,
      });
      setNotice(`Uploaded "${res.document.originalName}" (v${res.document.currentVersion || 1}).`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadDocuments();
    } catch (err) {
      setError(err.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(uuid, name) {
    if (!window.confirm(`Delete "${name}" permanently? All active shares will stop immediately.`)) {
      return;
    }
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/documents/${uuid}`, { method: 'DELETE' });
      setNotice(`Deleted "${name}".`);
      await loadDocuments();
    } catch (err) {
      setError(err.message || 'Delete failed.');
    }
  }

  const normalizedQuery = query.trim().toLowerCase();
  const filteredMine = myDocs.filter(
    (d) =>
      !normalizedQuery ||
      d.originalName.toLowerCase().includes(normalizedQuery) ||
      d.uuid.toLowerCase().includes(normalizedQuery) ||
      (d.project?.name || '').toLowerCase().includes(normalizedQuery)
  );

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">Upload Confidential Document</h1>
            <div className="muted">
              Stored privately in MongoDB GridFS. No one else can reach it until you grant access.
            </div>
          </div>
        </div>

        {user?.role === 'viewer' ? (
          <div>
            <div className="alert alert-info">
              Your account role is <strong>VIEWER</strong> (read-only). Uploading, editing, and
              deleting documents are blocked on the server.
            </div>
            <div className="row-actions">
              <Link className="btn btn-primary" to="/shared">
                Open Shared With Me
              </Link>
              <Link className="btn btn-secondary" to="/projects">
                Open Assigned Projects
              </Link>
              <Link className="btn btn-secondary" to="/requests">
                Request Document Access
              </Link>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleUpload}
            style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}
          >
            <input ref={fileInputRef} type="file" className="input" style={{ flex: '2 1 240px' }} />
            {projects.length > 0 && (
              <select
                className="select"
                value={selectedProjectUuid}
                onChange={(e) => setSelectedProjectUuid(e.target.value)}
                style={{ flex: '1 1 180px' }}
                aria-label="Target Project"
              >
                <option value="">Personal Vault (Private)</option>
                {projects.map((p) => (
                  <option key={p.uuid} value={p.uuid}>
                    Project: {p.name}
                  </option>
                ))}
              </select>
            )}
            <input
              type="text"
              className="input"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              placeholder="Folder (e.g. /contracts)"
              style={{ flex: '1 1 140px', maxWidth: 180 }}
              aria-label="Folder"
            />
            <button type="submit" className="btn btn-primary" disabled={uploading}>
              {uploading ? 'Uploading…' : 'Upload Privately'}
            </button>
          </form>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">My Documents ({myDocs.length})</h2>
            <div className="muted">
              Copy a Document UUID to let colleagues request access, or click Open / Manage to
              share directly.
            </div>
          </div>

          <input
            type="search"
            className="input"
            placeholder="Filter by filename, UUID, or project…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: 'auto', minWidth: 240 }}
          />
        </div>

        {loading ? (
          <p className="muted">Loading documents…</p>
        ) : filteredMine.length === 0 ? (
          <p className="muted">
            {myDocs.length === 0
              ? 'You have not uploaded any documents yet.'
              : 'No documents match your filter.'}
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Project / Folder</th>
                  <th>Size</th>
                  <th>Sharing</th>
                  <th>Uploaded</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMine.map((doc) => (
                  <tr key={doc.uuid}>
                    <td>
                      <div>
                        <strong>{doc.originalName}</strong>{' '}
                        <span className="badge badge-neutral">v{doc.currentVersion || 1}</span>
                      </div>
                      <div className="mono muted">{doc.uuid}</div>
                    </td>
                    <td>
                      {doc.project ? (
                        <span className="badge badge-info">{doc.project.name}</span>
                      ) : (
                        <span className="muted">Personal</span>
                      )}
                      <div className="mono muted">{doc.folder || '/'}</div>
                    </td>
                    <td>{formatBytes(doc.sizeBytes)}</td>
                    <td>
                      {doc.activeShareCount > 0 ? (
                        <span className="badge badge-info">
                          Shared ({doc.activeShareCount})
                        </span>
                      ) : (
                        <span className="badge badge-neutral">Private</span>
                      )}
                    </td>
                    <td>{formatDateTime(doc.createdAt)}</td>
                    <td>
                      <div className="row-actions">
                        <Link className="btn btn-primary btn-sm" to={`/documents/${doc.uuid}`}>
                          Open / Manage
                        </Link>
                        <a className="btn btn-secondary btn-sm" href={`/api/documents/${doc.uuid}/download`}>
                          Download
                        </a>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(doc.uuid, doc.originalName)}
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

      {user?.role !== 'viewer' && (user?.role === 'editor' || sharedToEditDocs.length > 0) && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Edit Received Docs ({sharedToEditDocs.length})
              </h2>
              <div className="muted">
                Documents received from other users with Edit permission so you can edit text,
                rename, replace files, or add feedback.
              </div>
            </div>
            <Link className="btn btn-secondary btn-sm" to="/shared">
              Open All Shared Docs
            </Link>
          </div>
          {sharedToEditDocs.length === 0 ? (
            <p className="muted">
              No received documents have Edit permission yet. Ask a colleague or Admin to share a
              document with &ldquo;View, Download &amp; Edit&rdquo; access (or open your Editor
              Projects).
            </p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Shared By</th>
                    <th>Project / Folder</th>
                    <th>Permission</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sharedToEditDocs.map((doc) => (
                    <tr key={doc.uuid}>
                      <td>
                        <strong>{doc.originalName}</strong>{' '}
                        <span className="badge badge-neutral">v{doc.currentVersion || 1}</span>
                        <div className="mono muted">{doc.uuid}</div>
                      </td>
                      <td>{doc.owner?.email}</td>
                      <td>
                        {doc.project ? (
                          <span className="badge badge-info">{doc.project.name}</span>
                        ) : (
                          <span className="muted">Direct Share</span>
                        )}
                        <div className="mono muted">{doc.folder || '/'}</div>
                      </td>
                      <td>
                        <span className="badge badge-info">Can Edit</span>
                      </td>
                      <td>
                        <Link className="btn btn-primary btn-sm" to={`/documents/${doc.uuid}`}>
                          Edit / Replace &amp; Feedback
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
