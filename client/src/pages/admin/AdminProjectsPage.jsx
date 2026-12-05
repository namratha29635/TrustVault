import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatDateTime } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function AdminProjectsPage() {
  const { showFlash } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedUuid, setSelectedUuid] = useState('');
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState('manager');

  async function loadProjects() {
    setError('');
    try {
      const res = await apiRequest('/api/projects');
      const list = res.projects || [];
      setProjects(list);
      if (list.length > 0 && !selectedUuid) {
        setSelectedUuid(list[0].uuid);
      }
    } catch (err) {
      setError(err.message || 'Failed to load projects.');
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(uuid) {
    if (!uuid) {
      setDetail(null);
      return;
    }
    try {
      const res = await apiRequest(`/api/projects/${uuid}`);
      setDetail(res);
    } catch (err) {
      setError(err.message || 'Could not load project.');
    }
  }

  useEffect(() => {
    loadProjects();
  }, []);

  useEffect(() => {
    loadDetail(selectedUuid);
  }, [selectedUuid]);

  async function handleCreateProject(e) {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ name, description }),
      });
      showFlash(`Created project "${res.project.name}".`, 'success');
      setName('');
      setDescription('');
      await loadProjects();
      setSelectedUuid(res.project.uuid);
    } catch (err) {
      setError(err.message || 'Failed to create project.');
    }
  }

  async function handleAddMember(e) {
    e.preventDefault();
    if (!selectedUuid) return;
    setError('');
    try {
      await apiRequest(`/api/projects/${selectedUuid}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: memberEmail, projectRole: memberRole }),
      });
      showFlash(`Assigned ${memberEmail} as ${memberRole}.`, 'success');
      setMemberEmail('');
      await loadProjects();
      await loadDetail(selectedUuid);
    } catch (err) {
      setError(err.message || 'Could not add project member.');
    }
  }

  async function handleRemoveMember(userId, email) {
    setError('');
    try {
      await apiRequest(`/api/projects/${selectedUuid}/members/${userId}`, {
        method: 'DELETE',
      });
      showFlash(`Removed ${email} from project.`, 'info');
      await loadProjects();
      await loadDetail(selectedUuid);
    } catch (err) {
      setError(err.message || 'Could not remove member.');
    }
  }

  async function handleToggleStatus(proj) {
    const nextStatus = proj.status === 'active' ? 'archived' : 'active';
    try {
      await apiRequest(`/api/projects/${proj.uuid}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      showFlash(`Project "${proj.name}" marked ${nextStatus}.`, 'success');
      await loadProjects();
      await loadDetail(proj.uuid);
    } catch (err) {
      setError(err.message || 'Could not update project status.');
    }
  }

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <h1 className="card-title" style={{ marginBottom: 12 }}>
          Create Project
        </h1>
        <form
          onSubmit={handleCreateProject}
          style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}
        >
          <input
            type="text"
            className="input"
            placeholder="Project Name"
            required
            minLength={2}
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ flex: '1 1 200px' }}
          />
          <input
            type="text"
            className="input"
            placeholder="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            style={{ flex: '2 1 260px' }}
          />
          <button type="submit" className="btn btn-primary">
            + Create Project
          </button>
        </form>
      </div>

      <div className="card">
        <h2 className="card-title" style={{ marginBottom: 12 }}>
          All Projects ({projects.length})
        </h2>
        {loading ? (
          <p className="muted">Loading projects…</p>
        ) : projects.length === 0 ? (
          <p className="muted">No projects created yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Status</th>
                  <th>Members</th>
                  <th>Documents</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.uuid}>
                    <td>
                      <strong>{p.name}</strong>
                      <div className="muted">{p.description || '—'}</div>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          p.status === 'active' ? 'badge-success' : 'badge-neutral'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td>{p.memberCount}</td>
                    <td>{p.documentCount}</td>
                    <td>{formatDateTime(p.createdAt)}</td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => setSelectedUuid(p.uuid)}
                        >
                          Manage
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleToggleStatus(p)}
                        >
                          {p.status === 'active' ? 'Archive' : 'Activate'}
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

      {detail && (
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            Project Members & Documents: {detail.project.name}
          </h2>

          <form
            onSubmit={handleAddMember}
            style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}
          >
            <input
              type="email"
              className="input"
              placeholder="User email address"
              required
              value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)}
              style={{ flex: '2 1 220px' }}
            />
            <select
              className="select"
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value)}
              style={{ flex: '1 1 150px' }}
            >
              <option value="manager">Manager</option>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            <button type="submit" className="btn btn-primary btn-sm">
              Assign to Project
            </button>
          </form>

          <div className="table-wrap" style={{ marginBottom: 18 }}>
            <table>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Email</th>
                  <th>Project Role</th>
                  <th>Account Role</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {detail.project.members.map((m) => (
                  <tr key={m.userId}>
                    <td>{m.name}</td>
                    <td>{m.email}</td>
                    <td>
                      <span className="badge badge-info">{m.projectRole}</span>
                    </td>
                    <td>{m.accountRole}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleRemoveMember(m.userId, m.email)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 style={{ fontSize: '0.96rem', marginBottom: 8 }}>
            Project Documents ({detail.documents.length})
          </h3>
          {detail.documents.length === 0 ? (
            <p className="muted">No documents uploaded into this project yet.</p>
          ) : (
            <ul>
              {detail.documents.map((d) => (
                <li key={d.uuid}>
                  <strong>{d.originalName}</strong> (v{d.currentVersion}, owner: {d.owner.email}){' '}
                  — <Link to={`/documents/${d.uuid}`}>Inspect</Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
