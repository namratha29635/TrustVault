import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatDateTime } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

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

export default function AdminProjectsPage() {
  const { showFlash } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedUuid, setSelectedUuid] = useState('');
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [projectDeadline, setProjectDeadline] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState('editor');
  const [memberDeadline, setMemberDeadline] = useState('');
  const [assignmentNote, setAssignmentNote] = useState('');
  const [projectRequests, setProjectRequests] = useState([]);
  const [approvalModalReq, setApprovalModalReq] = useState(null);
  const [approvalForm, setApprovalForm] = useState({
    projectUuid: '__new__',
    createProjectName: '',
    projectRole: 'editor',
    deadline: '',
    decisionNote: '',
  });
  const [editingProj, setEditingProj] = useState(null);
  const [editProjForm, setEditProjForm] = useState({
    name: '',
    description: '',
    deadline: '',
  });

  async function loadProjects() {
    setError('');
    try {
      const [res, reqRes] = await Promise.all([
        apiRequest('/api/projects'),
        apiRequest('/api/projects/assignment-requests').catch(() => ({ requests: [] })),
      ]);
      const list = res.projects || [];
      setProjects(list);
      setProjectRequests(reqRes.requests || []);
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
        body: JSON.stringify({
          name,
          description,
          deadline: projectDeadline ? new Date(projectDeadline).toISOString() : null,
        }),
      });
      showFlash(`Created project "${res.project.name}".`, 'success');
      setName('');
      setDescription('');
      setProjectDeadline('');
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
        body: JSON.stringify({
          email: memberEmail,
          projectRole: memberRole,
          deadline: memberDeadline ? new Date(memberDeadline).toISOString() : undefined,
          assignmentNote,
        }),
      });
      showFlash(`Assigned ${memberEmail} as ${memberRole}.`, 'success');
      setMemberEmail('');
      setMemberDeadline('');
      setAssignmentNote('');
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

  function openApproveModal(reqItem) {
    setApprovalModalReq(reqItem);
    setApprovalForm({
      projectUuid: projects[0]?.uuid || '__new__',
      createProjectName: reqItem.requestedProjectName,
      projectRole: reqItem.requestedRole || 'editor',
      deadline: '',
      decisionNote: '',
    });
  }

  async function handleApproveProjectRequest(e) {
    e.preventDefault();
    if (!approvalModalReq) return;
    setError('');
    try {
      const res = await apiRequest(`/api/admin/project-requests/${approvalModalReq.id}/decide`, {
        method: 'POST',
        body: JSON.stringify({
          decision: 'approve',
          projectUuid: approvalForm.projectUuid,
          createProjectName: approvalForm.createProjectName,
          projectRole: approvalForm.projectRole,
          deadline: approvalForm.deadline ? new Date(approvalForm.deadline).toISOString() : null,
          decisionNote: approvalForm.decisionNote,
        }),
      });
      showFlash(res.message, 'success');
      setApprovalModalReq(null);
      await loadProjects();
      if (res.projectUuid) setSelectedUuid(res.projectUuid);
    } catch (err) {
      setError(err.message || 'Could not approve project request.');
    }
  }

  async function handleDenyProjectRequest(reqId) {
    setError('');
    try {
      const res = await apiRequest(`/api/admin/project-requests/${reqId}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision: 'deny', decisionNote: 'Declined by Administrator' }),
      });
      showFlash(res.message, 'info');
      await loadProjects();
    } catch (err) {
      setError(err.message || 'Could not decline project request.');
    }
  }

  function openEditProjectModal(proj) {
    setEditingProj(proj);
    setEditProjForm({
      name: proj.name || '',
      description: proj.description || '',
      deadline: proj.deadline ? new Date(proj.deadline).toISOString().slice(0, 16) : '',
    });
  }

  async function handleSaveProjectEdit(e) {
    e.preventDefault();
    if (!editingProj) return;
    setError('');
    try {
      await apiRequest(`/api/projects/${editingProj.uuid}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editProjForm.name,
          description: editProjForm.description,
          deadline: editProjForm.deadline ? new Date(editProjForm.deadline).toISOString() : null,
        }),
      });
      showFlash(`Updated project "${editProjForm.name}".`, 'success');
      setEditingProj(null);
      await loadProjects();
      if (selectedUuid === editingProj.uuid) await loadDetail(editingProj.uuid);
    } catch (err) {
      setError(err.message || 'Could not update project.');
    }
  }

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      {projectRequests.length > 0 && (
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>
            User Project Assignment Requests (
            {projectRequests.filter((r) => r.status === 'pending').length} pending)
          </h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Requester</th>
                  <th>Requested Project</th>
                  <th>Role</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {projectRequests.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.requesterName}</strong>
                      <div className="muted">
                        {r.requesterEmail} ({r.requesterRole})
                      </div>
                    </td>
                    <td>{r.requestedProjectName}</td>
                    <td>{r.requestedRole}</td>
                    <td>{r.reason || '—'}</td>
                    <td>
                      <span
                        className={`badge ${
                          r.status === 'approved'
                            ? 'badge-success'
                            : r.status === 'denied'
                              ? 'badge-danger'
                              : 'badge-warn'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td>
                      {r.status === 'pending' ? (
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => openApproveModal(r)}
                          >
                            Approve &amp; Assign
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDenyProjectRequest(r.id)}
                          >
                            Deny
                          </button>
                        </div>
                      ) : (
                        <span className="muted">
                          {r.assignedProjectName ? `Assigned: ${r.assignedProjectName}` : 'Reviewed'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
            style={{ flex: '2 1 220px' }}
          />
          <input
            type="datetime-local"
            className="input"
            title="Optional project deadline"
            value={projectDeadline}
            onChange={(e) => setProjectDeadline(e.target.value)}
            style={{ flex: '1 1 190px' }}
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
                  <th>Deadline</th>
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
                    <td>{p.deadline ? formatDateTime(p.deadline) : 'No deadline'}</td>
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
                          onClick={() => openEditProjectModal(p)}
                        >
                          Edit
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
              style={{ flex: '1 1 130px' }}
            >
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
              <option value="manager">Manager</option>
            </select>
            <input
              type="datetime-local"
              className="input"
              title="Optional member deadline"
              value={memberDeadline}
              onChange={(e) => setMemberDeadline(e.target.value)}
              style={{ flex: '1 1 180px' }}
            />
            <input
              type="text"
              className="input"
              placeholder="Assignment instructions (optional)"
              value={assignmentNote}
              onChange={(e) => setAssignmentNote(e.target.value)}
              style={{ flex: '2 1 200px' }}
            />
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
                  <th>Work Status</th>
                  <th>Deadline</th>
                  <th>Status Note</th>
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
                    <td>
                      <span className={`badge ${workStatusBadgeClass(m.workStatus)}`}>
                        {formatWorkStatus(m.workStatus)}
                      </span>
                    </td>
                    <td>{m.deadline ? formatDateTime(m.deadline) : '—'}</td>
                    <td>{m.statusNote || m.assignmentNote || '—'}</td>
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

      {approvalModalReq && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="card-header">
              <h2 className="card-title">Approve Project Request</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setApprovalModalReq(null)}
              >
                Close
              </button>
            </div>
            <p className="muted" style={{ marginTop: 0 }}>
              <strong>{approvalModalReq.requesterName}</strong> ({approvalModalReq.requesterEmail})
              requested <strong>"{approvalModalReq.requestedProjectName}"</strong>.
            </p>
            <form onSubmit={handleApproveProjectRequest}>
              <div className="form-group">
                <label className="form-label">Assign to Project</label>
                <select
                  className="select"
                  value={approvalForm.projectUuid}
                  onChange={(e) =>
                    setApprovalForm({ ...approvalForm, projectUuid: e.target.value })
                  }
                >
                  {projects.map((p) => (
                    <option key={p.uuid} value={p.uuid}>
                      {p.name} ({p.status})
                    </option>
                  ))}
                  <option value="__new__">
                    + Create New Project ("{approvalModalReq.requestedProjectName}")
                  </option>
                </select>
              </div>
              {approvalForm.projectUuid === '__new__' && (
                <div className="form-group">
                  <label className="form-label">New Project Name</label>
                  <input
                    type="text"
                    className="input"
                    required
                    minLength={2}
                    value={approvalForm.createProjectName}
                    onChange={(e) =>
                      setApprovalForm({ ...approvalForm, createProjectName: e.target.value })
                    }
                  />
                </div>
              )}
              <div className="form-group">
                <label className="form-label">Project Role</label>
                <select
                  className="select"
                  value={approvalForm.projectRole}
                  onChange={(e) =>
                    setApprovalForm({ ...approvalForm, projectRole: e.target.value })
                  }
                >
                  <option value="editor">Editor (Upload &amp; Edit)</option>
                  <option value="viewer">Viewer (Read-Only)</option>
                  <option value="manager">Manager</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Deadline (Optional)</label>
                <input
                  type="datetime-local"
                  className="input"
                  value={approvalForm.deadline}
                  onChange={(e) =>
                    setApprovalForm({ ...approvalForm, deadline: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label">Note to User (Optional)</label>
                <input
                  type="text"
                  className="input"
                  maxLength={500}
                  value={approvalForm.decisionNote}
                  onChange={(e) =>
                    setApprovalForm({ ...approvalForm, decisionNote: e.target.value })
                  }
                />
              </div>
              <div className="row-actions" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setApprovalModalReq(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Approve &amp; Assign Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingProj && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="card-header">
              <h2 className="card-title">Edit Project: {editingProj.name}</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setEditingProj(null)}
              >
                Close
              </button>
            </div>
            <form onSubmit={handleSaveProjectEdit}>
              <div className="form-group">
                <label className="form-label">Project Name</label>
                <input
                  type="text"
                  className="input"
                  required
                  minLength={2}
                  maxLength={120}
                  value={editProjForm.name}
                  onChange={(e) => setEditProjForm({ ...editProjForm, name: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Description</label>
                <input
                  type="text"
                  className="input"
                  maxLength={500}
                  value={editProjForm.description}
                  onChange={(e) =>
                    setEditProjForm({ ...editProjForm, description: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label">Project Deadline (Optional)</label>
                <input
                  type="datetime-local"
                  className="input"
                  value={editProjForm.deadline}
                  onChange={(e) => setEditProjForm({ ...editProjForm, deadline: e.target.value })}
                />
              </div>
              <div className="row-actions" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setEditingProj(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
