import { useState } from 'react';
import { apiRequest } from '../../api/client.js';

export default function CreateUserModal({ projects = [], onClose, onCreated }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('viewer');
  const [setupMode, setSetupMode] = useState('invite');
  const [password, setPassword] = useState('');
  const [selectedProjects, setSelectedProjects] = useState([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function toggleProject(uuid) {
    setSelectedProjects((prev) =>
      prev.includes(uuid) ? prev.filter((p) => p !== uuid) : [...prev, uuid]
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (role === 'admin' && setupMode === 'admin_code') {
        const res = await apiRequest('/api/admin/admin-invites', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        onCreated(res);
        return;
      }

      const payload = {
        name,
        email,
        role,
        sendInvite: setupMode === 'invite',
        password: setupMode === 'password' ? password : '',
        projectUuids: selectedProjects,
      };
      const res = await apiRequest('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onCreated(res);
    } catch (err) {
      setError(err.message || 'Could not create user.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="create-user-title">
      <div className="modal-card">
        <div className="card-header">
          <h2 id="create-user-title" className="card-title">
            + Create New User
          </h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          {!(role === 'admin' && setupMode === 'admin_code') && (
            <div className="form-group">
              <label className="form-label" htmlFor="cu-name">
                Full Name
              </label>
              <input
                id="cu-name"
                type="text"
                className="input"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}

          <div className="form-group">
            <label className="form-label" htmlFor="cu-email">
              Corporate Email
            </label>
            <input
              id="cu-email"
              type="email"
              className="input"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="cu-role">
              Assign Role
            </label>
            <select
              id="cu-role"
              className="select"
              value={role}
              onChange={(e) => {
                const nextRole = e.target.value;
                setRole(nextRole);
                if (nextRole !== 'admin' && setupMode === 'admin_code') {
                  setSetupMode('invite');
                }
              }}
            >
              <option value="viewer">Viewer (Read-only)</option>
              <option value="editor">Editor (Upload & Edit)</option>
              <option value="manager">Manager (Project Management)</option>
              <option value="user">User (Standard Vault Owner)</option>
              <option value="admin">Admin (Full System Access)</option>
            </select>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="cu-setup">
              Account Invitation / Password Setup
            </label>
            <select
              id="cu-setup"
              className="select"
              value={setupMode}
              onChange={(e) => setSetupMode(e.target.value)}
            >
              <option value="invite">Generate Secure Password-Setup Invitation Link</option>
              {role === 'admin' && (
                <option value="admin_code">
                  Send One-Time Admin Invite Code to Email (for /register)
                </option>
              )}
              <option value="password">Set Initial Password Now (Hashed Server-Side)</option>
            </select>
            {role === 'admin' && setupMode === 'admin_code' && (
              <div className="muted" style={{ marginTop: 4, fontSize: '0.8rem' }}>
                Emails a single-use, email-bound Admin Invite Code so this person can create their own
                Admin account on the signup page.
              </div>
            )}
          </div>

          {setupMode === 'password' && (
            <div className="form-group">
              <label className="form-label" htmlFor="cu-password">
                Initial Password (min 8 chars)
              </label>
              <input
                id="cu-password"
                type="password"
                className="input"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          )}

          {projects.length > 0 && !(role === 'admin' && setupMode === 'admin_code') && (
            <div className="form-group">
              <span className="form-label">Project Assignment (Optional)</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 140, overflowY: 'auto' }}>
                {projects.map((p) => (
                  <label key={p.uuid} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
                    <input
                      type="checkbox"
                      checked={selectedProjects.includes(p.uuid)}
                      onChange={() => toggleProject(p.uuid)}
                    />
                    <span>{p.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="row-actions" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? 'Sending…'
                : role === 'admin' && setupMode === 'admin_code'
                  ? 'Send Admin Invite Code'
                  : 'Create User'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
