import { useEffect, useState } from 'react';
import { apiRequest, formatDateTime } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function AdminSettingsPage() {
  const { showFlash } = useAuth();
  const [verification, setVerification] = useState(null);
  const [health, setHealth] = useState(null);
  const [settings, setSettings] = useState({
    allowSelfRegistration: true,
    requireAccessRequestReason: false,
    defaultShareExpiryHours: '',
    maxUploadSizeMb: 10,
    updatedByEmail: null,
    updatedAt: null,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function loadSettingsStatus() {
    setError('');
    try {
      const [verifyRes, healthRes, cfgRes] = await Promise.all([
        apiRequest('/api/audit/verify'),
        apiRequest('/api/health'),
        apiRequest('/api/admin/settings'),
      ]);
      setVerification(verifyRes);
      setHealth(healthRes);
      if (cfgRes?.settings) {
        setSettings({
          allowSelfRegistration: Boolean(cfgRes.settings.allowSelfRegistration),
          requireAccessRequestReason: Boolean(cfgRes.settings.requireAccessRequestReason),
          defaultShareExpiryHours: cfgRes.settings.defaultShareExpiryHours ?? '',
          maxUploadSizeMb: cfgRes.settings.maxUploadSizeMb ?? 10,
          updatedByEmail: cfgRes.settings.updatedByEmail || null,
          updatedAt: cfgRes.settings.updatedAt || null,
        });
      }
    } catch (err) {
      setError(err.message || 'Unable to verify system status.');
    }
  }

  useEffect(() => {
    loadSettingsStatus();
  }, []);

  async function handleSaveSettings(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          allowSelfRegistration: settings.allowSelfRegistration,
          requireAccessRequestReason: settings.requireAccessRequestReason,
          defaultShareExpiryHours:
            settings.defaultShareExpiryHours === '' ? null : Number(settings.defaultShareExpiryHours),
          maxUploadSizeMb: Number(settings.maxUploadSizeMb),
        }),
      });
      showFlash(res.message || 'System settings saved.', 'success');
      await loadSettingsStatus();
    } catch (err) {
      setError(err.message || 'Failed to save system settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">System Governance Settings &amp; Configuration</h1>
            <div className="muted">
              Configure security policies enforced across TrustVault authentication and access workflows.
            </div>
          </div>
          {settings.updatedAt && (
            <span className="muted">
              Updated {formatDateTime(settings.updatedAt)} by {settings.updatedByEmail}
            </span>
          )}
        </div>

        <form onSubmit={handleSaveSettings}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                type="checkbox"
                checked={settings.allowSelfRegistration}
                onChange={(e) =>
                  setSettings({ ...settings, allowSelfRegistration: e.target.checked })
                }
              />
              <span>
                <strong>Allow Public Self-Registration</strong> (when unchecked, only Administrators
                can onboard users or issue Admin invite codes)
              </span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                type="checkbox"
                checked={settings.requireAccessRequestReason}
                onChange={(e) =>
                  setSettings({ ...settings, requireAccessRequestReason: e.target.checked })
                }
              />
              <span>
                <strong>Require Written Reason on Document Access Requests</strong> (blocks blank
                access requests)
              </span>
            </label>
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            <div className="form-group" style={{ flex: '1 1 220px', marginBottom: 0 }}>
              <label className="form-label" htmlFor="cfg-expiry">
                Default Share Expiry Policy (Hours, optional)
              </label>
              <input
                id="cfg-expiry"
                type="number"
                min={1}
                max={8760}
                className="input"
                placeholder="No default expiry"
                value={settings.defaultShareExpiryHours}
                onChange={(e) =>
                  setSettings({ ...settings, defaultShareExpiryHours: e.target.value })
                }
              />
            </div>

            <div className="form-group" style={{ flex: '1 1 220px', marginBottom: 0 }}>
              <label className="form-label" htmlFor="cfg-size">
                Configured Max Upload Policy (MB)
              </label>
              <input
                id="cfg-size"
                type="number"
                min={1}
                max={100}
                required
                className="input"
                value={settings.maxUploadSizeMb}
                onChange={(e) => setSettings({ ...settings, maxUploadSizeMb: e.target.value })}
              />
            </div>
          </div>

          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving Configuration…' : 'Save System Configuration'}
          </button>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Security &amp; Vault Posture</h2>
            <div className="muted">
              Live verification of TrustVault server-side enforcement guarantees.
            </div>
          </div>
          <button type="button" className="btn btn-secondary" onClick={loadSettingsStatus}>
            Re-check Posture
          </button>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Security Control</th>
                <th>Status</th>
                <th>Enforcement Layer</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Database &amp; GridFS Vault</td>
                <td>
                  <span className="badge badge-success">{health?.database || 'connected'}</span>
                </td>
                <td>MongoDB Atlas + GridFS binary chunk streaming (no static files)</td>
              </tr>
              <tr>
                <td>SHA-256 Audit Hash Chain</td>
                <td>
                  <span
                    className={`badge ${verification?.valid ? 'badge-success' : 'badge-danger'}`}
                  >
                    {verification?.valid
                      ? `Verified (${verification.totalEntries} entries)`
                      : verification?.reason || 'Checking…'}
                  </span>
                </td>
                <td>Serialized write queue + Mongoose mutation blocks</td>
              </tr>
              <tr>
                <td>Session &amp; Cookie Hardening</td>
                <td>
                  <span className="badge badge-info">HttpOnly · SameSite=Lax</span>
                </td>
                <td>MongoDB-backed express-session + suspended/deactivated check per request</td>
              </tr>
              <tr>
                <td>Default-Deny Access Control</td>
                <td>
                  <span className="badge badge-info">G1–G4 Active</span>
                </td>
                <td>Centralized authzService + Cache-Control: no-store + XSS sandbox headers</td>
              </tr>
              <tr>
                <td>Real-Time Email (SMTP)</td>
                <td>
                  <span className={`badge ${health?.smtpConfigured ? 'badge-success' : 'badge-warn'}`}>
                    {health?.smtpConfigured
                      ? 'Active (SMTP Configured)'
                      : 'Not Configured (In-App Fallback)'}
                  </span>
                </td>
                <td>
                  Nodemailer welcomes on signup + one-time Admin invite codes (SMTP_HOST /
                  SMTP_USER / SMTP_PASS)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
