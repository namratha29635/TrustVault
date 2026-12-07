import { useState } from 'react';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function ProfilePage() {
  const { user, refreshSession, showFlash } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [savingName, setSavingName] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [error, setError] = useState('');

  async function handleSaveProfile(e) {
    e.preventDefault();
    setError('');
    setSavingName(true);
    try {
      const res = await apiRequest('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      });
      await refreshSession();
      showFlash(res.message || 'Profile updated.', 'success');
    } catch (err) {
      setError(err.message || 'Could not update profile.');
    } finally {
      setSavingName(false);
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      const res = await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showFlash(res.message || 'Password updated successfully.', 'success');
    } catch (err) {
      setError(err.message || 'Could not change password.');
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">Personal Profile</h1>
            <div className="muted">
              Update your display name. Role and account status remain governed strictly by your
              Administrator.
            </div>
          </div>
          <div className="row-actions">
            <span className="badge badge-info">Role: {user?.role?.toUpperCase()}</span>
            <span className="badge badge-success">Status: {user?.status || 'active'}</span>
          </div>
        </div>

        <form onSubmit={handleSaveProfile}>
          <div className="form-group">
            <label className="form-label" htmlFor="prof-email">
              Corporate Email
            </label>
            <input id="prof-email" className="input" type="email" value={user?.email || ''} disabled />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="prof-name">
              Full Name
            </label>
            <input
              id="prof-name"
              className="input"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={savingName}>
            {savingName ? 'Saving…' : 'Save Profile'}
          </button>
        </form>
      </div>

      <div className="card">
        <h2 className="card-title" style={{ marginBottom: 6 }}>
          Security Settings — Change Password
        </h2>
        <p className="muted" style={{ marginTop: 0, marginBottom: 16 }}>
          Verify your current password to set a new bcrypt-hashed password. Password updates are
          recorded in the append-only audit trail.
        </p>

        <form onSubmit={handleChangePassword}>
          <div className="form-group">
            <label className="form-label" htmlFor="sec-cur">
              Current Password
            </label>
            <input
              id="sec-cur"
              className="input"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="sec-new">
              New Password (minimum 8 characters)
            </label>
            <input
              id="sec-new"
              className="input"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="sec-confirm">
              Confirm New Password
            </label>
            <input
              id="sec-confirm"
              className="input"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={savingPassword}>
            {savingPassword ? 'Updating…' : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
}
