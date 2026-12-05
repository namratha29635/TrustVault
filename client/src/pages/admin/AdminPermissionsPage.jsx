import { useEffect, useState } from 'react';
import { apiRequest } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function AdminPermissionsPage() {
  const { showFlash } = useAuth();
  const [users, setUsers] = useState([]);
  const [docs, setDocs] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedDocUuid, setSelectedDocUuid] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [perms, setPerms] = useState({
    view: true,
    upload: false,
    edit: false,
    download: false,
    share: false,
    delete: false,
  });

  const [roleUserId, setRoleUserId] = useState('');
  const [targetRole, setTargetRole] = useState('editor');

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [usersRes, docsRes, projRes] = await Promise.all([
        apiRequest('/api/admin/users?limit=50'),
        apiRequest('/api/admin/documents'),
        apiRequest('/api/projects'),
      ]);
      const uList = usersRes.users || [];
      const dList = docsRes.documents || [];
      setUsers(uList);
      setDocs(dList);
      setProjects(projRes.projects || []);
      if (dList.length > 0 && !selectedDocUuid) setSelectedDocUuid(dList[0].uuid);
      if (uList.length > 0 && !selectedUserId) setSelectedUserId(uList[0].id);
      if (uList.length > 0 && !roleUserId) setRoleUserId(uList[0].id);
    } catch (err) {
      setError(err.message || 'Failed to load permissions data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleApplyDocumentPermissions(e) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`/api/admin/permissions/documents/${selectedDocUuid}`, {
        method: 'PUT',
        body: JSON.stringify({ userId: selectedUserId, ...perms }),
      });
      showFlash('Updated granular document permissions.', 'success');
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to update permissions.');
    }
  }

  async function handleAssignRole(e) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`/api/admin/users/${roleUserId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: targetRole }),
      });
      showFlash(`Updated user role to ${targetRole.toUpperCase()}.`, 'success');
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to update role.');
    }
  }

  const currentDoc = docs.find((d) => d.uuid === selectedDocUuid);

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <h1 className="card-title" style={{ marginBottom: 6 }}>
          Access & Permissions Control
        </h1>
        <p className="muted" style={{ marginTop: 0 }}>
          Default-deny authorization: users receive no access unless granted via ownership,
          active share, project membership, or explicit permission overrides.
        </p>

        {loading ? (
          <p className="muted">Loading…</p>
        ) : (
          <form onSubmit={handleAssignRole} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
            <select
              className="select"
              value={roleUserId}
              onChange={(e) => setRoleUserId(e.target.value)}
              style={{ flex: '2 1 240px' }}
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email}) — current: {u.role}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value)}
              style={{ flex: '1 1 150px' }}
            >
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
              <option value="manager">Manager</option>
              <option value="user">User</option>
              <option value="admin">Admin</option>
            </select>
            <button type="submit" className="btn btn-primary btn-sm">
              Apply Role Permission
            </button>
          </form>
        )}
      </div>

      <div className="card">
        <h2 className="card-title" style={{ marginBottom: 12 }}>
          Granular Document Permissions (User × Document)
        </h2>

        {docs.length === 0 || users.length === 0 ? (
          <p className="muted">Upload at least one document and create users to assign permissions.</p>
        ) : (
          <form onSubmit={handleApplyDocumentPermissions}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
              <div style={{ flex: '1 1 260px' }}>
                <label className="form-label">Document</label>
                <select
                  className="select"
                  value={selectedDocUuid}
                  onChange={(e) => setSelectedDocUuid(e.target.value)}
                >
                  {docs.map((d) => (
                    <option key={d.uuid} value={d.uuid}>
                      {d.originalName} ({d.project?.name || 'Personal'})
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ flex: '1 1 260px' }}>
                <label className="form-label">Target User</label>
                <select
                  className="select"
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="row-actions" style={{ gap: 16, marginBottom: 16 }}>
              {['view', 'upload', 'edit', 'download', 'share', 'delete'].map((key) => (
                <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={perms[key]}
                    onChange={(e) => setPerms({ ...perms, [key]: e.target.checked })}
                  />
                  <span style={{ textTransform: 'capitalize', fontWeight: 600 }}>{key}</span>
                </label>
              ))}
            </div>

            <button type="submit" className="btn btn-primary">
              Save Granular Permissions
            </button>
          </form>
        )}

        {currentDoc && currentDoc.permissionOverrides.length > 0 && (
          <div style={{ marginTop: 18 }}>
            <h3 style={{ fontSize: '0.96rem', marginBottom: 8 }}>
              Explicit Permission Overrides on {currentDoc.originalName}
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>View</th>
                    <th>Upload</th>
                    <th>Edit</th>
                    <th>Download</th>
                    <th>Share</th>
                    <th>Delete</th>
                  </tr>
                </thead>
                <tbody>
                  {currentDoc.permissionOverrides.map((o) => (
                    <tr key={o.userId}>
                      <td>{o.email}</td>
                      <td>{o.view ? 'Yes' : 'No'}</td>
                      <td>{o.upload ? 'Yes' : 'No'}</td>
                      <td>{o.edit ? 'Yes' : 'No'}</td>
                      <td>{o.download ? 'Yes' : 'No'}</td>
                      <td>{o.share ? 'Yes' : 'No'}</td>
                      <td>{o.delete ? 'Yes' : 'No'}</td>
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
          Project Access Matrix ({projects.length})
        </h2>
        {projects.length === 0 ? (
          <p className="muted">No projects configured yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Status</th>
                  <th>Assigned Members & Roles</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.uuid}>
                    <td>
                      <strong>{p.name}</strong>
                    </td>
                    <td>{p.status}</td>
                    <td>
                      {(p.members || []).length === 0
                        ? 'None'
                        : p.members.map((m) => `${m.email} (${m.projectRole})`).join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
