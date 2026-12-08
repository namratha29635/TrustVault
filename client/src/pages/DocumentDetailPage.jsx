import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiRequest, formatBytes, formatDateTime } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import DocumentViewer from '../components/DocumentViewer.jsx';
import AuditTable from '../components/AuditTable.jsx';

export default function DocumentDetailPage() {
  const { user } = useAuth();
  const { uuid } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [docData, setDocData] = useState(null);
  const [shares, setShares] = useState([]);
  const [audit, setAudit] = useState({ logs: [], verification: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [shareEmail, setShareEmail] = useState('');
  const [sharePermission, setSharePermission] = useState('view');
  const [expiresInHours, setExpiresInHours] = useState('');
  const [shareMessage, setShareMessage] = useState('');
  const [sharing, setSharing] = useState(false);

  const [renameValue, setRenameValue] = useState('');
  const [folderValue, setFolderValue] = useState('/');
  const [renaming, setRenaming] = useState(false);

  const [versionNote, setVersionNote] = useState('');
  const [uploadingVersion, setUploadingVersion] = useState(false);
  const versionFileRef = useRef(null);

  const [editingText, setEditingText] = useState(false);
  const [textContent, setTextContent] = useState('');
  const [textEditNote, setTextEditNote] = useState('');
  const [loadingText, setLoadingText] = useState(false);
  const [savingText, setSavingText] = useState(false);

  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  async function loadAll() {
    setError('');
    try {
      const meta = await apiRequest(`/api/documents/${uuid}`);
      setDocData(meta);
      setRenameValue(meta.document.originalName);
      setFolderValue(meta.document.folder || '/');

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

  useEffect(() => {
    if (!loading && location.hash === '#version-history') {
      const el = document.getElementById('version-history');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [loading, location.hash]);

  function isTextEditable(doc) {
    if (!doc) return false;
    const mime = doc.mimeType || '';
    return (
      mime.startsWith('text/') ||
      mime === 'application/json' ||
      mime === 'application/xml' ||
      /\.(txt|md|json|csv|log|yml|yaml|xml)$/i.test(doc.originalName || '')
    );
  }

  async function handleStartTextEdit() {
    setError('');
    setNotice('');
    setLoadingText(true);
    try {
      const res = await fetch(`/api/documents/${uuid}/view?version=${docData?.document?.currentVersion || 1}`, {
        credentials: 'include',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Could not load document content for editing.');
      }
      const txt = await res.text();
      setTextContent(txt);
      setTextEditNote('');
      setEditingText(true);
    } catch (err) {
      setError(err.message || 'Could not load document text.');
    } finally {
      setLoadingText(false);
    }
  }

  async function handleSaveTextEdit(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingText(true);
    try {
      const res = await apiRequest(`/api/documents/${uuid}/content`, {
        method: 'PUT',
        body: JSON.stringify({ content: textContent, note: textEditNote }),
      });
      setNotice(`Saved edited content as v${res.currentVersion} (${res.originalName}).`);
      setEditingText(false);
      setTextEditNote('');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not save document edits.');
    } finally {
      setSavingText(false);
    }
  }

  async function handleSaveMetadata(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setRenaming(true);
    try {
      const res = await apiRequest(`/api/documents/${uuid}`, {
        method: 'PATCH',
        body: JSON.stringify({ originalName: renameValue, folder: folderValue }),
      });
      setNotice(`Updated "${res.document.originalName}" (folder: ${res.document.folder}).`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Update failed.');
    } finally {
      setRenaming(false);
    }
  }

  async function handleUploadVersion(e) {
    e.preventDefault();
    const file = versionFileRef.current?.files?.[0];
    if (!file) {
      setError('Select a file to upload as the new version.');
      return;
    }
    setError('');
    setNotice('');
    setUploadingVersion(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      if (versionNote.trim()) formData.append('note', versionNote.trim());
      const res = await apiRequest(`/api/documents/${uuid}/versions`, {
        method: 'POST',
        body: formData,
      });
      setNotice(`Uploaded version v${res.currentVersion} (${res.originalName}).`);
      setVersionNote('');
      if (versionFileRef.current) versionFileRef.current.value = '';
      await loadAll();
    } catch (err) {
      setError(err.message || 'Version upload failed.');
    } finally {
      setUploadingVersion(false);
    }
  }

  async function handleAddComment(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setPostingComment(true);
    try {
      await apiRequest(`/api/documents/${uuid}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text: commentText }),
      });
      setCommentText('');
      setNotice('Comment added.');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not add comment.');
    } finally {
      setPostingComment(false);
    }
  }

  async function handleGrantShare(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSharing(true);
    try {
      await apiRequest(`/api/shares/documents/${uuid}`, {
        method: 'POST',
        body: JSON.stringify({
          email: shareEmail,
          permission: sharePermission,
          expiresInHours: expiresInHours || null,
          message: shareMessage,
        }),
      });
      setNotice(
        `Shared with ${shareEmail} (${sharePermission}${
          expiresInHours ? `, expires in ${expiresInHours}h` : ''
        }).`
      );
      setShareEmail('');
      setShareMessage('');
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

  async function handleRevokeAll() {
    if (!window.confirm('Revoke ALL active shares on this document immediately?')) return;
    setError('');
    setNotice('');
    try {
      const res = await apiRequest(`/api/shares/documents/${uuid}`, {
        method: 'DELETE',
      });
      setNotice(`Revoked ${res.revokedCount} active share(s) immediately.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Revoke all failed.');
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

  const backTo = user?.role === 'viewer' ? '/shared' : '/';
  const backLabel = user?.role === 'viewer' ? 'Back to Shared With Me' : 'Back to My Documents';

  if (!docData) {
    return (
      <div className="card">
        <div className="alert alert-error">{error || 'Access denied.'}</div>
        <Link className="btn btn-secondary" to={backTo}>
          {backLabel}
        </Link>
      </div>
    );
  }

  const { document: doc, access } = docData;
  const now = Date.now();
  const activeShares = shares.filter(
    (s) => !s.revokedAt && (!s.expiresAt || new Date(s.expiresAt).getTime() > now)
  );
  const inactiveShares = shares.filter(
    (s) => s.revokedAt || (s.expiresAt && new Date(s.expiresAt).getTime() <= now)
  );

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <Link to={backTo}>← {backLabel}</Link>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">
              {doc.originalName}{' '}
              <span className="badge badge-neutral">v{doc.currentVersion || 1}</span>
            </h1>
            <div className="mono muted">{doc.uuid}</div>
          </div>

          <div className="row-actions">
            {doc.project && <span className="badge badge-info">Project: {doc.project.name}</span>}
            <span className="badge badge-info">
              Access: {access.effectivePermission.toUpperCase()}
            </span>
            {access.canDelete && (
              <button type="button" className="btn btn-danger btn-sm" onClick={handleDeleteDoc}>
                Delete Document
              </button>
            )}
          </div>
        </div>

        <div className="muted">
          Owner: <strong>{doc.owner.name}</strong> ({doc.owner.email}) · Folder:{' '}
          <code>{doc.folder || '/'}</code> · Size: {formatBytes(doc.sizeBytes)} · Type:{' '}
          <code>{doc.mimeType}</code> · Uploaded: {formatDateTime(doc.createdAt)}
        </div>

        {access.canEdit && (
          <form
            onSubmit={handleSaveMetadata}
            style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}
          >
            <input
              type="text"
              className="input"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              required
              placeholder="Document name"
              style={{ flex: '2 1 220px', maxWidth: 320 }}
            />
            <input
              type="text"
              className="input"
              value={folderValue}
              onChange={(e) => setFolderValue(e.target.value)}
              placeholder="/folder"
              style={{ flex: '1 1 140px', maxWidth: 180 }}
            />
            <button type="submit" className="btn btn-secondary btn-sm" disabled={renaming}>
              {renaming ? 'Saving…' : 'Update Name / Folder'}
            </button>
          </form>
        )}
      </div>

      {access.canView && (
        <DocumentViewer
          key={`${doc.uuid}-v${doc.currentVersion || 1}`}
          viewUrl={`/api/documents/${doc.uuid}/view?version=${doc.currentVersion || 1}`}
          downloadUrl={`/api/documents/${doc.uuid}/download?version=${doc.currentVersion || 1}`}
          mimeType={doc.mimeType}
          originalName={doc.originalName}
          canDownload={access.canDownload}
        />
      )}

      {access.canEdit && isTextEditable(doc) && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Edit Authorized Document Content</h2>
              <div className="muted">
                Edit text directly inside TrustVault and save as a new revision (preserves previous versions).
              </div>
            </div>
            {!editingText ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleStartTextEdit}
                disabled={loadingText}
              >
                {loadingText ? 'Loading Text…' : 'Open Inline Text Editor'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setEditingText(false)}
              >
                Close Editor
              </button>
            )}
          </div>

          {editingText && (
            <form onSubmit={handleSaveTextEdit}>
              <div className="form-group">
                <label className="form-label" htmlFor="inline-doc-editor">
                  Document Content ({doc.originalName})
                </label>
                <textarea
                  id="inline-doc-editor"
                  className="input mono"
                  rows={10}
                  value={textContent}
                  onChange={(e) => setTextContent(e.target.value)}
                  style={{ resize: 'vertical' }}
                />
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="text"
                  className="input"
                  placeholder="Edit note (e.g. Updated section 2)"
                  value={textEditNote}
                  onChange={(e) => setTextEditNote(e.target.value)}
                  style={{ flex: '2 1 240px' }}
                />
                <button type="submit" className="btn btn-primary" disabled={savingText}>
                  {savingText ? 'Saving New Version…' : 'Save Edited Content (New Version)'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <div id="version-history" className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              Update / Replace &amp; Document History ({doc.versions?.length || 1} revisions)
            </h2>
            {!access.canEdit && (
              <div className="muted">
                Read-only document history. Download per revision is enabled only if download permission is granted.
              </div>
            )}
          </div>
        </div>

        {access.canEdit && (
          <form
            onSubmit={handleUploadVersion}
            style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}
          >
            <input ref={versionFileRef} type="file" className="input" style={{ flex: '2 1 220px' }} />
            <input
              type="text"
              className="input"
              placeholder="Update/replacement note (optional)"
              value={versionNote}
              onChange={(e) => setVersionNote(e.target.value)}
              style={{ flex: '2 1 200px' }}
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={uploadingVersion}>
              {uploadingVersion ? 'Replacing…' : 'Update & Replace File (New Version)'}
            </button>
          </form>
        )}

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Version</th>
                <th>File Name</th>
                <th>Size</th>
                <th>Uploaded By</th>
                <th>Note</th>
                <th>Date</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {(doc.versions || []).map((v) => (
                <tr key={v.versionNumber}>
                  <td>
                    <span className="badge badge-neutral">v{v.versionNumber}</span>
                  </td>
                  <td>{v.originalName}</td>
                  <td>{formatBytes(v.sizeBytes)}</td>
                  <td>{v.uploadedByEmail}</td>
                  <td>{v.note || '—'}</td>
                  <td>{formatDateTime(v.createdAt)}</td>
                  <td>
                    <div className="row-actions">
                      <a
                        className="btn btn-secondary btn-sm"
                        href={`/api/documents/${doc.uuid}/view?version=${v.versionNumber}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Preview
                      </a>
                      {access.canDownload && (
                        <a
                          className="btn btn-secondary btn-sm"
                          href={`/api/documents/${doc.uuid}/download?version=${v.versionNumber}`}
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
      </div>

      <div className="card">
        <h2 className="card-title" style={{ marginBottom: 12 }}>
          Comments &amp; Feedback ({doc.comments?.length || 0})
        </h2>

        {access.canComment && (
          <form
            onSubmit={handleAddComment}
            style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}
          >
            <input
              type="text"
              className="input"
              placeholder="Add review comment or feedback (notifies document owner)…"
              required
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              style={{ flex: '1 1 260px' }}
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={postingComment}>
              {postingComment ? 'Posting…' : 'Post Feedback'}
            </button>
          </form>
        )}

        {!doc.comments || doc.comments.length === 0 ? (
          <p className="muted">No comments yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {doc.comments.map((c, idx) => (
              <div
                key={c._id || idx}
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-muted)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <strong>
                    {c.authorName} ({c.authorEmail})
                  </strong>
                  <span className="muted">{formatDateTime(c.createdAt)}</span>
                </div>
                <div>{c.text}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {access.canManage && (
        <>
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Share & Access Control (Owner / Manager / Admin)</h2>
              {activeShares.length > 0 && (
                <button type="button" className="btn btn-danger btn-sm" onClick={handleRevokeAll}>
                  Revoke All Access ({activeShares.length})
                </button>
              )}
            </div>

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
                style={{ flex: '2 1 220px' }}
              />
              <select
                className="select"
                value={sharePermission}
                onChange={(e) => setSharePermission(e.target.value)}
                style={{ flex: '1 1 160px' }}
              >
                <option value="view">View only</option>
                <option value="download">View &amp; Download</option>
                <option value="edit">View, Download &amp; Edit</option>
              </select>
              <select
                className="select"
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(e.target.value)}
                style={{ flex: '1 1 150px' }}
              >
                <option value="">No expiry</option>
                <option value="1">Expires in 1 hour</option>
                <option value="24">Expires in 24 hours</option>
                <option value="168">Expires in 7 days</option>
              </select>
              <input
                type="text"
                className="input"
                maxLength={500}
                placeholder="Personal message (optional)"
                value={shareMessage}
                onChange={(e) => setShareMessage(e.target.value)}
                style={{ flex: '2 1 220px' }}
              />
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
                      <th>Expires</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeShares.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <div>{s.sharedWith?.name}</div>
                          <div className="muted">{s.sharedWith?.email}</div>
                          {s.message && (
                            <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2 }}>
                              Note: "{s.message}"
                            </div>
                          )}
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              s.permission === 'edit'
                                ? 'badge-info'
                                : s.permission === 'download'
                                  ? 'badge-success'
                                  : 'badge-warn'
                            }`}
                          >
                            {s.permission}
                          </span>
                        </td>
                        <td>{formatDateTime(s.createdAt)}</td>
                        <td>{s.expiresAt ? formatDateTime(s.expiresAt) : 'Never'}</td>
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

            {inactiveShares.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <h3 style={{ fontSize: '0.96rem', marginBottom: 8 }}>
                  Revoked / Expired History ({inactiveShares.length})
                </h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Recipient</th>
                        <th>Prior Level</th>
                        <th>Status</th>
                        <th>Ended At</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inactiveShares.map((s) => (
                        <tr key={s.id}>
                          <td>{s.sharedWith?.email}</td>
                          <td>
                            <span className="badge badge-neutral">{s.permission}</span>
                          </td>
                          <td>
                            <span className="badge badge-danger">
                              {s.revokedAt ? 'Revoked' : 'Expired'}
                            </span>
                          </td>
                          <td>{formatDateTime(s.revokedAt || s.expiresAt)}</td>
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
