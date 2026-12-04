import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatBytes, formatDateTime } from '../api/client.js';

export default function DashboardPage() {
  const [tab, setTab] = useState('mine');
  const [query, setQuery] = useState('');
  const [myDocs, setMyDocs] = useState([]);
  const [sharedDocs, setSharedDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileInputRef = useRef(null);

  async function loadDocuments() {
    setError('');
    try {
      const [mineRes, sharedRes] = await Promise.all([
        apiRequest('/api/documents/mine'),
        apiRequest('/api/documents/shared-with-me'),
      ]);
      setMyDocs(mineRes.documents);
      setSharedDocs(sharedRes.documents);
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
      const res = await apiRequest('/api/documents', {
        method: 'POST',
        body: formData,
      });
      setNotice(`Uploaded "${res.document.originalName}" (private by default).`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setTab('mine');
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
      d.uuid.toLowerCase().includes(normalizedQuery)
  );
  const filteredShared = sharedDocs.filter(
    (d) =>
      !normalizedQuery ||
      d.originalName.toLowerCase().includes(normalizedQuery) ||
      d.owner.email.toLowerCase().includes(normalizedQuery)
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

        <form onSubmit={handleUpload} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <input ref={fileInputRef} type="file" className="input" style={{ flex: '1 1 280px' }} />
          <button type="submit" className="btn btn-primary" disabled={uploading}>
            {uploading ? 'Uploading…' : 'Upload Privately'}
          </button>
        </form>
      </div>

      <div className="card">
        <div className="card-header" style={{ marginBottom: 8 }}>
          <div className="tabs" style={{ marginBottom: 0, borderBottom: 'none' }}>
            <button
              type="button"
              className={`tab ${tab === 'mine' ? 'active' : ''}`}
              onClick={() => setTab('mine')}
            >
              My Documents ({myDocs.length})
            </button>
            <button
              type="button"
              className={`tab ${tab === 'shared' ? 'active' : ''}`}
              onClick={() => setTab('shared')}
            >
              Shared With Me ({sharedDocs.length})
            </button>
          </div>

          <input
            type="search"
            className="input"
            placeholder="Filter by filename, UUID, or owner…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: 'auto', minWidth: 240 }}
          />
        </div>

        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
          {loading ? (
            <p className="muted">Loading documents…</p>
          ) : tab === 'mine' ? (
            filteredMine.length === 0 ? (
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
                            <strong>{doc.originalName}</strong>
                          </div>
                          <div className="mono muted">{doc.uuid}</div>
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
            )
          ) : filteredShared.length === 0 ? (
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
                    <th>Your Permission</th>
                    <th>Expires</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredShared.map((doc) => (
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
      </div>
    </div>
  );
}
