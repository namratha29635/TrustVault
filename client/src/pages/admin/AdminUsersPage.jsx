import { useEffect, useState } from 'react';
import { apiRequest, formatDateTime } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import CreateUserModal from './CreateUserModal.jsx';
import DeadlinePicker, { parseDeadlineToIso } from '../../components/DeadlinePicker.jsx';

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

export default function AdminUsersPage() {
  const { user, showFlash } = useAuth();
  const [users, setUsers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [inviteInfo, setInviteInfo] = useState('');
  const [detailData, setDetailData] = useState(null);
  const [editingUser, setEditingUser] = useState(null);
  const [assignTarget, setAssignTarget] = useState(null);
  const [assignSubmitting, setAssignSubmitting] = useState(false);
  const [assignForm, setAssignForm] = useState({
    projectUuid: '',
    newProjectName: '',
    newProjectDesc: '',
    projectRole: 'editor',
    deadline: '',
    assignmentNote: '',
  });
  const [editForm, setEditForm] = useState({
    name: '',
    email: '',
    role: 'user',
    status: 'active',
    projectUuids: [],
  });

  async function loadUsers(targetPage = page) {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(targetPage), limit: '10' });
      if (q.trim()) params.set('q', q.trim());
      if (roleFilter) params.set('role', roleFilter);
      if (statusFilter) params.set('status', statusFilter);

      const [usersRes, projRes] = await Promise.all([
        apiRequest(`/api/admin/users?${params.toString()}`),
        apiRequest('/api/projects'),
      ]);
      setUsers(usersRes.users);
      setTotal(usersRes.total);
      setPage(usersRes.page);
      setTotalPages(usersRes.totalPages);
      setProjects(projRes.projects || []);
    } catch (err) {
      setError(err.message || 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers(1);
  }, [roleFilter, statusFilter]);

  async function openUserDetails(userId) {
    setError('');
    try {
      const res = await apiRequest(`/api/admin/users/${userId}`);
      setDetailData(res);
    } catch (err) {
      setError(err.message || 'Could not load user details.');
    }
  }

  function openEditUser(u) {
    setEditingUser(u);
    setEditForm({
      name: u.name,
      email: u.email,
      role: u.role,
      status: u.status || 'active',
      projectUuids: (u.assignedProjects || []).map((p) => p.uuid),
    });
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`/api/admin/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      showFlash(`Updated user ${editForm.email}.`, 'success');
      setEditingUser(null);
      await loadUsers(page);
    } catch (err) {
      setError(err.message || 'Could not update user.');
    }
  }

  async function handleStatusChange(u, nextStatus) {
    setError('');
    try {
      await apiRequest(`/api/admin/users/${u.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      showFlash(`Updated ${u.email} status to ${nextStatus.toUpperCase()}.`, 'success');
      await loadUsers(page);
    } catch (err) {
      setError(err.message || 'Could not update status.');
    }
  }

  async function handleDeleteUser(u) {
    if (
      !window.confirm(
        `Permanently delete user "${u.email}"? Their owned documents and active shares will be removed while audit logs remain preserved.`
      )
    ) {
      return;
    }
    setError('');
    try {
      await apiRequest(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      showFlash(`Deleted user ${u.email}.`, 'success');
      await loadUsers(page);
    } catch (err) {
      setError(err.message || 'Could not delete user.');
    }
  }

  async function handleRoleChange(u, nextRole) {
    setError('');
    try {
      await apiRequest(`/api/admin/users/${u.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      showFlash(`Updated ${u.email} role to ${nextRole.toUpperCase()}.`, 'success');
      await loadUsers(page);
    } catch (err) {
      setError(err.message || 'Could not update role.');
    }
  }

  function openAssignProjectModal(u) {
    setAssignTarget(u);
    const defaultRole =
      u.role === 'manager' ? 'manager' : u.role === 'viewer' ? 'viewer' : 'editor';
    setAssignForm({
      projectUuid: projects[0]?.uuid || '__new__',
      newProjectName: '',
      newProjectDesc: '',
      projectRole: defaultRole,
      deadline: '',
      assignmentNote: '',
    });
  }

  async function handleAssignProjectSubmit(e) {
    e.preventDefault();
    if (!assignTarget || assignSubmitting) return;
    setError('');
    setAssignSubmitting(true);
    try {
      let targetProjectUuid = assignForm.projectUuid;
      const deadlineIso = parseDeadlineToIso(assignForm.deadline, null);

      if (targetProjectUuid === '__new__') {
        const created = await apiRequest('/api/projects', {
          method: 'POST',
          body: JSON.stringify({
            name: assignForm.newProjectName,
            description: assignForm.newProjectDesc,
            deadline: deadlineIso,
          }),
        });
        targetProjectUuid = created.project.uuid;
      }

      const res = await apiRequest(`/api/admin/users/${assignTarget.id}/assign-project`, {
        method: 'POST',
        body: JSON.stringify({
          projectUuid: targetProjectUuid,
          projectRole: assignForm.projectRole,
          deadline: deadlineIso,
          assignmentNote: assignForm.assignmentNote,
        }),
      });
      showFlash(res.message, 'success');
      setAssignTarget(null);
      await loadUsers(page);
    } catch (err) {
      setError(err.message || 'Could not assign project.');
    } finally {
      setAssignSubmitting(false);
    }
  }

  function toggleEditProject(uuid) {
    setEditForm((prev) => ({
      ...prev,
      projectUuids: prev.projectUuids.includes(uuid)
        ? prev.projectUuids.filter((p) => p !== uuid)
        : [...prev.projectUuids, uuid],
    }));
  }

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {inviteInfo && <div className="alert alert-info">{inviteInfo}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">Users Management ({total})</h1>
            <div className="muted">
              Create accounts, assign roles/projects, and suspend, activate, or deactivate users.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowCreateModal(true)}
          >
            + Create New User
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadUsers(1);
          }}
          style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}
        >
          <input
            type="search"
            className="input"
            placeholder="Search name or email…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ flex: '2 1 220px' }}
          />
          <select
            className="select"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            style={{ flex: '1 1 140px' }}
          >
            <option value="">All Roles</option>
            <option value="admin">Admin</option>
            <option value="manager">Manager</option>
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
            <option value="user">User</option>
          </select>
          <select
            className="select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ flex: '1 1 140px' }}
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="deactivated">Deactivated</option>
          </select>
          <button type="submit" className="btn btn-secondary">
            Search
          </button>
        </form>

        {loading ? (
          <p className="muted">Loading users…</p>
        ) : users.length === 0 ? (
          <p className="muted">No users match your filters.</p>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>User Name</th>
                    <th>Corporate Email</th>
                    <th>Role</th>
                    <th>Account Status</th>
                    <th>Assigned Projects</th>
                    <th>Created Date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.name}</strong>
                      </td>
                      <td>{u.email}</td>
                      <td>
                        {u.id === user.id ? (
                          <span className="badge badge-warn">{u.role}</span>
                        ) : (
                          <select
                            className="select"
                            value={u.role}
                            onChange={(e) => handleRoleChange(u, e.target.value)}
                            style={{ width: 'auto', padding: '4px 8px', fontSize: '0.84rem' }}
                          >
                            <option value="user">user</option>
                            <option value="viewer">viewer</option>
                            <option value="editor">editor</option>
                            <option value="manager">manager</option>
                            <option value="admin">admin</option>
                          </select>
                        )}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            u.status === 'active'
                              ? 'badge-success'
                              : u.status === 'suspended'
                                ? 'badge-warn'
                                : 'badge-danger'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td>
                        {(u.assignedProjects || []).length === 0 ? (
                          <span className="muted">None</span>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {u.assignedProjects.map((p) => (
                              <div
                                key={p.uuid}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  fontSize: '0.84rem',
                                }}
                                title={`${p.projectRole}${p.deadline ? ` · Due ${formatDateTime(p.deadline)}` : ''}${p.statusNote ? ` · Note: ${p.statusNote}` : ''}`}
                              >
                                <strong>{p.name}</strong>
                                <span className={`badge ${workStatusBadgeClass(p.workStatus)}`}>
                                  {formatWorkStatus(p.workStatus)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>{formatDateTime(u.createdAt)}</td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openAssignProjectModal(u)}
                            title="Assign an existing project or create a new one with role & deadline"
                          >
                            Assign Project
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openUserDetails(u.id)}
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openEditUser(u)}
                          >
                            Edit
                          </button>
                          {u.id !== user.id && (
                            <>
                              {u.status !== 'active' && (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => handleStatusChange(u, 'active')}
                                >
                                  Activate
                                </button>
                              )}
                              {u.status === 'active' && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => handleStatusChange(u, 'suspended')}
                                >
                                  Suspend
                                </button>
                              )}
                              {u.status !== 'deactivated' && (
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => handleStatusChange(u, 'deactivated')}
                                >
                                  Deactivate
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => handleDeleteUser(u)}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="row-actions" style={{ justifyContent: 'space-between', marginTop: 14 }}>
              <span className="muted">
                Page {page} of {totalPages}
              </span>
              <div className="row-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page <= 1}
                  onClick={() => loadUsers(page - 1)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= totalPages}
                  onClick={() => loadUsers(page + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {showCreateModal && (
        <CreateUserModal
          projects={projects}
          onClose={() => setShowCreateModal(false)}
          onCreated={async (res) => {
            setShowCreateModal(false);
            showFlash(res.message, 'success');
            if (res.inviteCode) {
              setInviteInfo(
                `One-Time Admin Invite Code for ${res.email}: ${res.inviteCode} · Signup Link: ${window.location.origin}${res.registerPath} (Email delivery: ${res.emailStatus})`
              );
            } else if (res.invitePath) {
              setInviteInfo(
                `Invitation setup link for ${res.user.email}: ${window.location.origin}${res.invitePath} (Email delivery: ${res.emailStatus || 'skipped'})`
              );
            }
            await loadUsers(1);
          }}
        />
      )}

      {editingUser && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="card-header">
              <h2 className="card-title">Edit User: {editingUser.email}</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setEditingUser(null)}
              >
                Close
              </button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="form-group">
                <label className="form-label">Full Name</label>
                <input
                  type="text"
                  className="input"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Corporate Email</label>
                <input
                  type="email"
                  className="input"
                  required
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Role</label>
                <select
                  className="select"
                  value={editForm.role}
                  disabled={editingUser.id === user.id}
                  onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                >
                  <option value="user">user</option>
                  <option value="viewer">viewer</option>
                  <option value="editor">editor</option>
                  <option value="manager">manager</option>
                  <option value="admin">admin</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Account Status</label>
                <select
                  className="select"
                  value={editForm.status}
                  disabled={editingUser.id === user.id}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                >
                  <option value="active">active</option>
                  <option value="suspended">suspended</option>
                  <option value="deactivated">deactivated</option>
                </select>
              </div>
              {projects.length > 0 && (
                <div className="form-group">
                  <span className="form-label">Assign Projects</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 140, overflowY: 'auto' }}>
                    {projects.map((p) => (
                      <label key={p.uuid} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="checkbox"
                          checked={editForm.projectUuids.includes(p.uuid)}
                          onChange={() => toggleEditProject(p.uuid)}
                        />
                        <span>{p.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div className="row-actions" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setEditingUser(null)}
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

      {detailData && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="card-header">
              <h2 className="card-title">User Details: {detailData.user.name}</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setDetailData(null)}
              >
                Close
              </button>
            </div>
            <p>
              <strong>Email:</strong> {detailData.user.email}
              <br />
              <strong>Role:</strong> {detailData.user.role} · <strong>Status:</strong>{' '}
              {detailData.user.status}
              <br />
              <strong>Joined:</strong> {formatDateTime(detailData.user.createdAt)}
            </p>
            <h3 style={{ fontSize: '0.95rem' }}>
              Assigned Projects ({detailData.user.assignedProjects.length})
            </h3>
            {detailData.user.assignedProjects.length === 0 ? (
              <p className="muted">No assigned projects.</p>
            ) : (
            <ul>
                {detailData.user.assignedProjects.map((p) => (
                  <li key={p.uuid}>
                    <strong>{p.name}</strong> ({p.projectRole}) —{' '}
                    <span className={`badge ${workStatusBadgeClass(p.workStatus)}`}>
                      {formatWorkStatus(p.workStatus)}
                    </span>
                    {p.deadline ? ` · Due ${formatDateTime(p.deadline)}` : ''}
                    {p.statusNote ? ` · Note: "${p.statusNote}"` : ''}
                  </li>
                ))}
              </ul>
            )}
            <h3 style={{ fontSize: '0.95rem' }}>Recent Activity</h3>
            {detailData.recentActivity.length === 0 ? (
              <p className="muted">No recent activity.</p>
            ) : (
              <ul style={{ maxHeight: 160, overflowY: 'auto' }}>
                {detailData.recentActivity.map((l) => (
                  <li key={l.sequence}>
                    <strong>{l.action}</strong> {l.documentName || ''} ·{' '}
                    <span className="muted">{formatDateTime(l.timestamp)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {assignTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="card-header">
              <h2 className="card-title">Assign Project to {assignTarget.name}</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setAssignTarget(null)}
              >
                Close
              </button>
            </div>
            <p className="muted" style={{ marginTop: 0 }}>
              Account: <strong>{assignTarget.email}</strong> ({assignTarget.role}). Assign them to a
              project with an explicit project permission, optional deadline, and instructions.
            </p>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleAssignProjectSubmit}>
              <div className="form-group">
                <label className="form-label" htmlFor="ap-project">
                  Select Project
                </label>
                <select
                  id="ap-project"
                  className="select"
                  required
                  value={assignForm.projectUuid}
                  onChange={(e) => setAssignForm({ ...assignForm, projectUuid: e.target.value })}
                >
                  {projects.map((p) => (
                    <option key={p.uuid} value={p.uuid}>
                      {p.name} ({p.status})
                    </option>
                  ))}
                  <option value="__new__">+ Create New Project &amp; Assign Now</option>
                </select>
              </div>
              {assignForm.projectUuid === '__new__' && (
                <>
                  <div className="form-group">
                    <label className="form-label" htmlFor="ap-new-name">
                      New Project Name
                    </label>
                    <input
                      id="ap-new-name"
                      type="text"
                      className="input"
                      required
                      minLength={2}
                      placeholder="e.g. Q4 Security Review"
                      value={assignForm.newProjectName}
                      onChange={(e) =>
                        setAssignForm({ ...assignForm, newProjectName: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="ap-new-desc">
                      New Project Description (Optional)
                    </label>
                    <input
                      id="ap-new-desc"
                      type="text"
                      className="input"
                      maxLength={500}
                      placeholder="Short summary of deliverables"
                      value={assignForm.newProjectDesc}
                      onChange={(e) =>
                        setAssignForm({ ...assignForm, newProjectDesc: e.target.value })
                      }
                    />
                  </div>
                </>
              )}
              <div className="form-group">
                <label className="form-label" htmlFor="ap-role">
                  Project Permission / Role
                </label>
                <select
                  id="ap-role"
                  className="select"
                  value={assignForm.projectRole}
                  onChange={(e) => setAssignForm({ ...assignForm, projectRole: e.target.value })}
                >
                  <option value="editor">Editor (Upload, Edit, Version & Complete Work)</option>
                  <option value="viewer">Viewer (Read-Only Access)</option>
                  <option value="manager">Manager (Manage Project Members & Review)</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="ap-deadline">
                  Deadline (Optional — picking a date defaults time to 11:59 PM)
                </label>
                <DeadlinePicker
                  id="ap-deadline"
                  value={assignForm.deadline}
                  onChange={(val) => setAssignForm({ ...assignForm, deadline: val })}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="ap-note">
                  Instructions / Message for Assignee (Optional)
                </label>
                <input
                  id="ap-note"
                  type="text"
                  className="input"
                  maxLength={500}
                  placeholder="e.g. Review contract documents and mark Submitted by Friday"
                  value={assignForm.assignmentNote}
                  onChange={(e) => setAssignForm({ ...assignForm, assignmentNote: e.target.value })}
                />
              </div>
              <div className="row-actions" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setAssignTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={assignSubmitting}>
                  {assignSubmitting ? 'Assigning…' : 'Assign & Notify User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
