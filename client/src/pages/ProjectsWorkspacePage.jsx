import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatBytes, formatDateTime } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import AuditTable from '../components/AuditTable.jsx';
import DeadlinePicker, {
  isoToLocalDeadline,
  parseDeadlineToIso,
} from '../components/DeadlinePicker.jsx';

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

export default function ProjectsWorkspacePage() {
  const { user, showFlash } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedUuid, setSelectedUuid] = useState('');
  const [detail, setDetail] = useState(null);
  const [projectAudit, setProjectAudit] = useState(null);
  const [query, setQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState('viewer');
  const [memberDeadline, setMemberDeadline] = useState('');
  const [memberNote, setMemberNote] = useState('');
  const [myWorkStatus, setMyWorkStatus] = useState('not_started');
  const [myStatusNote, setMyStatusNote] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [statusJustUpdated, setStatusJustUpdated] = useState(false);

  const [editingProjectModal, setEditingProjectModal] = useState(false);
  const [editProjectForm, setEditProjectForm] = useState({ name: '', description: '', deadline: '' });

  const [permDoc, setPermDoc] = useState(null);
  const [permUserId, setPermUserId] = useState('');
  const [permFlags, setPermFlags] = useState({
    view: true,
    upload: false,
    edit: false,
    download: false,
    share: false,
    delete: false,
  });

  const [showCreateProject, setShowCreateProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectDesc, setNewProjectDesc] = useState('');
  const [newProjectDeadline, setNewProjectDeadline] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);

  const [assignmentRequests, setAssignmentRequests] = useState([]);
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [reqProjectName, setReqProjectName] = useState('');
  const [reqRole, setReqRole] = useState('editor');
  const [reqReason, setReqReason] = useState('');
  const [requestingProject, setRequestingProject] = useState(false);

  async function loadProjects() {
    setError('');
    try {
      const [res, reqRes] = await Promise.all([
        apiRequest('/api/projects'),
        apiRequest('/api/projects/assignment-requests').catch(() => ({ requests: [] })),
      ]);
      const list = res.projects || [];
      setProjects(list);
      setAssignmentRequests(reqRes.requests || []);
      if (list.length > 0 && !selectedUuid) {
        setSelectedUuid(list[0].uuid);
      }
    } catch (err) {
      setError(err.message || 'Failed to load projects.');
    } finally {
      setLoading(false);
    }
  }

  async function loadSelectedProject(uuid) {
    if (!uuid) {
      setDetail(null);
      setProjectAudit(null);
      return;
    }
    setError('');
    try {
      const res = await apiRequest(`/api/projects/${uuid}`);
      setDetail(res);
      setMyWorkStatus(res.project.myWorkStatus || 'not_started');
      setMyStatusNote(res.project.myStatusNote || '');
      if (res.project.canManage) {
        const auditRes = await apiRequest(`/api/audit/projects/${uuid}`);
        setProjectAudit(auditRes);
      } else {
        setProjectAudit(null);
      }
    } catch (err) {
      setError(err.message || 'Unable to load project details.');
    }
  }

  async function handleUpdateWorkStatus(e) {
    e.preventDefault();
    if (!selectedUuid) return;
    setError('');
    setNotice('');
    setUpdatingStatus(true);
    try {
      const res = await apiRequest(`/api/projects/${selectedUuid}/my-status`, {
        method: 'PATCH',
        body: JSON.stringify({ workStatus: myWorkStatus, statusNote: myStatusNote }),
      });
      const msg = `Project status updated to "${res.label}" and sent to Admin / Manager notification history.`;
      setStatusJustUpdated(true);
      setNotice(msg);
      showFlash?.(msg, 'success');
      await Promise.all([loadProjects(), loadSelectedProject(selectedUuid)]);
    } catch (err) {
      setError(err.message || 'Could not update project status.');
    } finally {
      setUpdatingStatus(false);
    }
  }

  useEffect(() => {
    loadProjects();
  }, []);

  useEffect(() => {
    setStatusJustUpdated(false);
    loadSelectedProject(selectedUuid);
  }, [selectedUuid]);

  async function handleAddMember(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/projects/${selectedUuid}/members`, {
        method: 'POST',
        body: JSON.stringify({
          email: memberEmail,
          projectRole: memberRole,
          deadline: parseDeadlineToIso(memberDeadline, undefined),
          assignmentNote: memberNote,
        }),
      });
      setNotice(`Assigned ${memberEmail} as ${memberRole}.`);
      setMemberEmail('');
      setMemberDeadline('');
      setMemberNote('');
      await loadSelectedProject(selectedUuid);
    } catch (err) {
      setError(err.message || 'Failed to add member.');
    }
  }

  async function handleMemberRoleSwitch(member, nextRole) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/projects/${selectedUuid}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: member.email, projectRole: nextRole }),
      });
      setNotice(`Updated ${member.email} to ${nextRole}.`);
      await loadSelectedProject(selectedUuid);
    } catch (err) {
      setError(err.message || 'Could not change member role.');
    }
  }

  function openEditProjectDetails() {
    if (!detail?.project) return;
    setEditProjectForm({
      name: detail.project.name || '',
      description: detail.project.description || '',
      deadline: isoToLocalDeadline(detail.project.deadline),
    });
    setEditingProjectModal(true);
  }

  async function handleSaveProjectDetails(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/projects/${selectedUuid}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editProjectForm.name,
          description: editProjectForm.description,
          deadline: parseDeadlineToIso(editProjectForm.deadline, null),
        }),
      });
      setNotice(`Updated project "${editProjectForm.name}".`);
      setEditingProjectModal(false);
      await Promise.all([loadProjects(), loadSelectedProject(selectedUuid)]);
    } catch (err) {
      setError(err.message || 'Could not update project.');
    }
  }

  function openPermModal(doc) {
    setPermDoc(doc);
    setPermUserId(detail?.project?.members?.[0]?.userId || '');
    setPermFlags({
      view: true,
      upload: false,
      edit: false,
      download: false,
      share: false,
      delete: false,
    });
  }

  async function handleSaveDocPermissions(e) {
    e.preventDefault();
    if (!permDoc || !permUserId) return;
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/projects/${selectedUuid}/documents/${permDoc.uuid}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ userId: permUserId, ...permFlags }),
      });
      setNotice(`Updated granular permissions on "${permDoc.originalName}".`);
      setPermDoc(null);
      await loadSelectedProject(selectedUuid);
    } catch (err) {
      setError(err.message || 'Could not update document permissions.');
    }
  }

  async function handleRemoveMember(userId, email) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/projects/${selectedUuid}/members/${userId}`, {
        method: 'DELETE',
      });
      setNotice(`Removed ${email} from project.`);
      await loadSelectedProject(selectedUuid);
    } catch (err) {
      setError(err.message || 'Could not remove member.');
    }
  }

  async function handleAdminCreateProject(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setCreatingProject(true);
    try {
      const res = await apiRequest('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: newProjectName,
          description: newProjectDesc,
          deadline: parseDeadlineToIso(newProjectDeadline, null),
        }),
      });
      const msg = `Created project "${res.project.name}".`;
      setNotice(msg);
      showFlash?.(msg, 'success');
      setNewProjectName('');
      setNewProjectDesc('');
      setNewProjectDeadline('');
      setShowCreateProject(false);
      await loadProjects();
      setSelectedUuid(res.project.uuid);
    } catch (err) {
      setError(err.message || 'Failed to create project.');
    } finally {
      setCreatingProject(false);
    }
  }

  async function handleRequestAssignment(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setRequestingProject(true);
    try {
      const res = await apiRequest('/api/projects/request-assignment', {
        method: 'POST',
        body: JSON.stringify({
          projectName: reqProjectName,
          requestedRole: reqRole,
          reason: reqReason,
        }),
      });
      setNotice(res.message);
      showFlash?.(res.message, 'success');
      setReqProjectName('');
      setReqReason('');
      setShowRequestForm(false);
      await loadProjects();
    } catch (err) {
      setError(err.message || 'Failed to submit project request.');
    } finally {
      setRequestingProject(false);
    }
  }

  const heading =
    user?.role === 'manager'
      ? 'Manager Project Workspace'
      : user?.role === 'editor'
        ? 'Editor Collaborative Workspace'
        : user?.role === 'viewer'
          ? 'Viewer Assigned Projects (Read-Only)'
          : 'Projects & Collaborative Documents';

  const inProgressCount = projects.filter((p) => p.myWorkStatus === 'in_progress').length;
  const submittedCount = projects.filter((p) => p.myWorkStatus === 'submitted').length;
  const totalProjectDocs = projects.reduce((sum, p) => sum + (p.documentCount || 0), 0);

  const docs = detail?.documents || [];
  const folders = ['ALL', ...Array.from(new Set(docs.map((d) => d.folder || '/')))];
  const q = query.trim().toLowerCase();
  const filteredDocs = docs.filter((d) => {
    const matchesFolder = folderFilter === 'ALL' || (d.folder || '/') === folderFilter;
    const matchesQuery =
      !q || d.originalName.toLowerCase().includes(q) || d.uuid.toLowerCase().includes(q);
    return matchesFolder && matchesQuery;
  });

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">{heading}</h1>
            <div className="muted">
              Project-level isolation enforced on the server. Only assigned members can view
              project documents.
            </div>
          </div>
          <div className="row-actions">
            {projects.length > 0 && (
              <select
                className="select"
                value={selectedUuid}
                onChange={(e) => setSelectedUuid(e.target.value)}
                style={{ width: 'auto', minWidth: 220 }}
              >
                {projects.map((p) => (
                  <option key={p.uuid} value={p.uuid}>
                    {p.name} ({p.myProjectRole || user?.role})
                  </option>
                ))}
              </select>
            )}
            {user?.role === 'admin' ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowCreateProject((prev) => !prev)}
              >
                {showCreateProject ? 'Close Create Form' : '+ Create Project'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowRequestForm((prev) => !prev)}
              >
                {showRequestForm ? 'Hide Request Form' : '+ Ask Admin for Project'}
              </button>
            )}
          </div>
        </div>

        {user?.role === 'admin' && showCreateProject && (
          <form
            onSubmit={handleAdminCreateProject}
            style={{
              display: 'flex',
              gap: 10,
              flexWrap: 'wrap',
              alignItems: 'center',
              marginBottom: 16,
              padding: 14,
              borderRadius: 10,
              background: 'var(--surface-muted)',
              border: '1px solid var(--border)',
            }}
          >
            <input
              type="text"
              className="input"
              placeholder="New project name"
              required
              minLength={2}
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              style={{ flex: '1 1 200px' }}
            />
            <input
              type="text"
              className="input"
              placeholder="Description (optional)"
              value={newProjectDesc}
              onChange={(e) => setNewProjectDesc(e.target.value)}
              style={{ flex: '2 1 220px' }}
            />
            <DeadlinePicker
              compact
              title="Optional deadline"
              value={newProjectDeadline}
              onChange={setNewProjectDeadline}
              style={{ flex: '1 1 250px' }}
            />
            <button type="submit" className="btn btn-primary" disabled={creatingProject}>
              {creatingProject ? 'Creating…' : 'Create Project'}
            </button>
          </form>
        )}

        {loading ? (
          <p className="muted">Loading assigned projects…</p>
        ) : projects.length === 0 ? (
          <p className="muted">
            {user?.role === 'admin'
              ? 'No projects created yet. Click "+ Create Project" above to create your first project.'
              : 'You are not assigned to any projects yet. Submit a project request below to notify the Administrator.'}
          </p>
        ) : (
          <div className="stat-grid" style={{ marginBottom: 4 }}>
            <div className="stat-card">
              <div className="muted">Assigned Projects</div>
              <div className="stat-value">{projects.length}</div>
            </div>
            <div className="stat-card">
              <div className="muted">In Process</div>
              <div className="stat-value" style={{ color: 'var(--primary)' }}>
                {inProgressCount}
              </div>
            </div>
            <div className="stat-card">
              <div className="muted">Submitted</div>
              <div className="stat-value" style={{ color: 'var(--success)' }}>
                {submittedCount}
              </div>
            </div>
            <div className="stat-card">
              <div className="muted">Project Documents</div>
              <div className="stat-value">{totalProjectDocs}</div>
            </div>
          </div>
        )}

        {user?.role !== 'admin' && (projects.length === 0 || showRequestForm) && (
          <form
            onSubmit={handleRequestAssignment}
            style={{
              marginTop: 12,
              padding: 14,
              borderRadius: 10,
              background: 'var(--surface-muted)',
              border: '1px solid var(--border)',
            }}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: '0.96rem' }}>
              Ask Administrator to Assign You a Project
            </h3>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                className="input"
                required
                minLength={2}
                maxLength={120}
                placeholder="Project name or task you want assigned"
                value={reqProjectName}
                onChange={(e) => setReqProjectName(e.target.value)}
                style={{ flex: '2 1 220px' }}
              />
              <select
                className="select"
                value={reqRole}
                onChange={(e) => setReqRole(e.target.value)}
                style={{ flex: '1 1 150px' }}
              >
                <option value="editor">Editor (Upload &amp; Edit)</option>
                <option value="viewer">Viewer (Read-Only)</option>
                <option value="manager">Manager</option>
              </select>
              <input
                type="text"
                className="input"
                maxLength={500}
                placeholder="Reason / message for Admin (optional)"
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
                style={{ flex: '2 1 220px' }}
              />
              <button type="submit" className="btn btn-primary" disabled={requestingProject}>
                {requestingProject ? 'Sending…' : 'Send Project Request to Admin'}
              </button>
            </div>
          </form>
        )}

        {user?.role !== 'admin' && assignmentRequests.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '0.95rem' }}>
              My Project Assignment Requests ({assignmentRequests.length})
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Requested Project</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Admin Decision / Assigned Project</th>
                    <th>Requested At</th>
                  </tr>
                </thead>
                <tbody>
                  {assignmentRequests.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.requestedProjectName}</strong>
                        {r.reason && <div className="muted">{r.reason}</div>}
                      </td>
                      <td>{r.requestedRole}</td>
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
                        {r.assignedProjectName ? <strong>{r.assignedProjectName}</strong> : '—'}
                        {r.decisionNote && <div className="muted">{r.decisionNote}</div>}
                      </td>
                      <td>{formatDateTime(r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {detail && (
        <>
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">{detail.project.name} — Assignment, Deadline & Status</h2>
                <div className="muted">
                  Your Role:{' '}
                  <strong>{detail.project.myProjectRole || user?.role}</strong> · Deadline:{' '}
                  <strong>
                    {detail.project.myDeadline || detail.project.deadline
                      ? formatDateTime(detail.project.myDeadline || detail.project.deadline)
                      : 'No deadline'}
                  </strong>{' '}
                  · Current Status:{' '}
                  <span className={`badge ${workStatusBadgeClass(detail.project.myWorkStatus)}`}>
                    {formatWorkStatus(detail.project.myWorkStatus)}
                  </span>
                </div>
                {detail.project.myAssignmentNote && (
                  <div style={{ marginTop: 6 }}>
                    <strong>Admin Instructions:</strong> {detail.project.myAssignmentNote}
                  </div>
                )}
              </div>
              <div className="row-actions">
                {detail.project.canManage && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={openEditProjectDetails}
                  >
                    Edit Project
                  </button>
                )}
                {detail.project.mySubmittedAt && (
                  <span className="badge badge-success">
                    Submitted {formatDateTime(detail.project.mySubmittedAt)}
                  </span>
                )}
              </div>
            </div>

            {detail.project.myProjectRole && (() => {
              const savedWorkStatus = detail.project.myWorkStatus || 'not_started';
              const savedStatusNote = (detail.project.myStatusNote || '').trim();
              const isStatusSynced =
                myWorkStatus === savedWorkStatus &&
                myStatusNote.trim() === savedStatusNote &&
                (savedWorkStatus !== 'not_started' || savedStatusNote.length > 0 || statusJustUpdated);
              return (
                <form
                  onSubmit={handleUpdateWorkStatus}
                  style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}
                >
                  <select
                    className="select"
                    value={myWorkStatus}
                    onChange={(e) => {
                      setMyWorkStatus(e.target.value);
                      setStatusJustUpdated(false);
                    }}
                    style={{ flex: '1 1 170px' }}
                  >
                    <option value="not_started">Not Started</option>
                    <option value="in_progress">In Process</option>
                    <option value="submitted">Submitted</option>
                  </select>
                  <input
                    type="text"
                    className="input"
                    maxLength={500}
                    placeholder="Progress or submission note for Admin / Editor / Manager…"
                    value={myStatusNote}
                    onChange={(e) => {
                      setMyStatusNote(e.target.value);
                      setStatusJustUpdated(false);
                    }}
                    style={{ flex: '3 1 260px' }}
                  />
                  <button
                    type="submit"
                    className={`btn ${isStatusSynced ? 'btn-success' : 'btn-primary'}`}
                    disabled={updatingStatus || isStatusSynced}
                    title={
                      isStatusSynced
                        ? 'Your current status is saved. Change status or note to send another update.'
                        : 'Save progress and notify Admin & Project Manager'
                    }
                  >
                    {updatingStatus
                      ? 'Updating…'
                      : isStatusSynced
                        ? 'Updated ✓'
                        : 'Update Status & Notify Admin'}
                  </button>
                </form>
              );
            })()}
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">{detail.project.name} — Documents ({filteredDocs.length})</h2>
                <div className="muted">{detail.project.description || 'No description'}</div>
              </div>
              <div className="row-actions">
                {user?.role !== 'viewer' &&
                  (user?.role === 'admin' ||
                    detail.project.myProjectRole === 'manager' ||
                    detail.project.myProjectRole === 'editor') && (
                    <Link
                      className="btn btn-primary btn-sm"
                      to={`/?project=${detail.project.uuid}`}
                    >
                      + Upload to Project
                    </Link>
                  )}
                <select
                  className="select"
                  value={folderFilter}
                  onChange={(e) => setFolderFilter(e.target.value)}
                  style={{ width: 'auto' }}
                >
                  {folders.map((f) => (
                    <option key={f} value={f}>
                      Folder: {f}
                    </option>
                  ))}
                </select>
                <input
                  type="search"
                  className="input"
                  placeholder="Search documents…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  style={{ width: 'auto', minWidth: 200 }}
                />
              </div>
            </div>

            {filteredDocs.length === 0 ? (
              <p className="muted">No documents in this project match your filter.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Document</th>
                      <th>Folder</th>
                      <th>Version</th>
                      <th>Owner</th>
                      <th>Size</th>
                      <th>Updated</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDocs.map((d) => (
                      <tr key={d.uuid}>
                        <td>
                          <strong>{d.originalName}</strong>
                          <div className="mono muted">{d.uuid}</div>
                        </td>
                        <td className="mono">{d.folder}</td>
                        <td>
                          <span className="badge badge-neutral">v{d.currentVersion}</span>
                        </td>
                        <td>{d.owner.email}</td>
                        <td>{formatBytes(d.sizeBytes)}</td>
                        <td>{formatDateTime(d.updatedAt)}</td>
                        <td>
                          <div className="row-actions">
                            <Link className="btn btn-primary btn-sm" to={`/documents/${d.uuid}`}>
                              Open
                            </Link>
                            <Link
                              className="btn btn-secondary btn-sm"
                              to={`/documents/${d.uuid}#version-history`}
                            >
                              View History
                            </Link>
                            {detail.project.canManage && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => openPermModal(d)}
                              >
                                Permissions
                              </button>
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

          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>
              Project Members ({detail.project.members.length})
            </h2>

            {detail.project.canManage && (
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
                  <option value="viewer">Viewer</option>
                  <option value="editor">Editor</option>
                  {user?.role === 'admin' && <option value="manager">Manager</option>}
                </select>
                <DeadlinePicker
                  compact
                  title="Optional deadline for this member"
                  value={memberDeadline}
                  onChange={setMemberDeadline}
                  style={{ flex: '1 1 250px' }}
                />
                <input
                  type="text"
                  className="input"
                  placeholder="Instructions (optional)"
                  value={memberNote}
                  onChange={(e) => setMemberNote(e.target.value)}
                  style={{ flex: '2 1 180px' }}
                />
                <button type="submit" className="btn btn-primary btn-sm">
                  Assign Member
                </button>
              </form>
            )}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Project Role</th>
                    <th>Work Status</th>
                    <th>Deadline</th>
                    <th>Status</th>
                    {detail.project.canManage && <th>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {detail.project.members.map((m) => (
                    <tr key={m.userId}>
                      <td>{m.name}</td>
                      <td>{m.email}</td>
                      <td>
                        {detail.project.canManage &&
                        (user?.role === 'admin' || m.projectRole !== 'manager') ? (
                          <select
                            className="select"
                            value={m.projectRole}
                            onChange={(e) => handleMemberRoleSwitch(m, e.target.value)}
                            style={{ width: 'auto', padding: '4px 8px', fontSize: '0.84rem' }}
                          >
                            <option value="viewer">viewer</option>
                            <option value="editor">editor</option>
                            {user?.role === 'admin' && <option value="manager">manager</option>}
                          </select>
                        ) : (
                          <span className="badge badge-info">{m.projectRole}</span>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${workStatusBadgeClass(m.workStatus)}`}>
                          {formatWorkStatus(m.workStatus)}
                        </span>
                        {m.statusNote && (
                          <div className="muted" style={{ fontSize: '0.8rem' }}>
                            {m.statusNote}
                          </div>
                        )}
                      </td>
                      <td>{m.deadline ? formatDateTime(m.deadline) : '—'}</td>
                      <td>{m.status}</td>
                      {detail.project.canManage && (
                        <td>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleRemoveMember(m.userId, m.email)}
                          >
                            Remove
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {projectAudit && (
            <div className="card">
              <h2 className="card-title" style={{ marginBottom: 12 }}>
                Project Audit Activity (Manager / Admin)
              </h2>
              <AuditTable logs={projectAudit.logs} verification={projectAudit.verification} />
            </div>
          )}
        </>
      )}

      {editingProjectModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="card-header">
              <h2 className="card-title">Edit Assigned Project</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setEditingProjectModal(false)}
              >
                Close
              </button>
            </div>
            <form onSubmit={handleSaveProjectDetails}>
              <div className="form-group">
                <label className="form-label">Project Name</label>
                <input
                  type="text"
                  className="input"
                  required
                  minLength={2}
                  maxLength={120}
                  value={editProjectForm.name}
                  onChange={(e) =>
                    setEditProjectForm({ ...editProjectForm, name: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label">Description</label>
                <input
                  type="text"
                  className="input"
                  maxLength={500}
                  value={editProjectForm.description}
                  onChange={(e) =>
                    setEditProjectForm({ ...editProjectForm, description: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label">
                  Project Deadline (Optional — picking a date defaults time to 11:59 PM)
                </label>
                <DeadlinePicker
                  value={editProjectForm.deadline}
                  onChange={(val) => setEditProjectForm({ ...editProjectForm, deadline: val })}
                />
              </div>
              <div className="row-actions" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setEditingProjectModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {permDoc && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="card-header">
              <h2 className="card-title">Document Access: {permDoc.originalName}</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPermDoc(null)}
              >
                Close
              </button>
            </div>
            <form onSubmit={handleSaveDocPermissions}>
              <div className="form-group">
                <label className="form-label">Project Member</label>
                <select
                  className="select"
                  required
                  value={permUserId}
                  onChange={(e) => setPermUserId(e.target.value)}
                >
                  {(detail?.project?.members || []).map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name} ({m.email}) — {m.projectRole}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <span className="form-label">Permissions</span>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  {['view', 'upload', 'edit', 'download', 'share', 'delete'].map((flag) => (
                    <label key={flag} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(permFlags[flag])}
                        onChange={(e) =>
                          setPermFlags({ ...permFlags, [flag]: e.target.checked })
                        }
                      />
                      <span style={{ textTransform: 'capitalize' }}>{flag}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="row-actions" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setPermDoc(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Apply Permissions
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
