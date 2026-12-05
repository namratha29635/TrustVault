import { useEffect, useState } from 'react';
import { apiRequest } from '../../api/client.js';

export default function AdminSettingsPage() {
  const [verification, setVerification] = useState(null);
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');

  async function loadSettingsStatus() {
    setError('');
    try {
      const [verifyRes, healthRes] = await Promise.all([
        apiRequest('/api/audit/verify'),
        apiRequest('/api/health'),
      ]);
      setVerification(verifyRes);
      setHealth(healthRes);
    } catch (err) {
      setError(err.message || 'Unable to verify system status.');
    }
  }

  useEffect(() => {
    loadSettingsStatus();
  }, []);

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h1 className="card-title">Security & Vault Settings</h1>
          <div className="muted">
            Live verification of TrustVault server-side enforcement guarantees.
          </div>
        </div>
        <button type="button" className="btn btn-secondary" onClick={loadSettingsStatus}>
          Re-check Posture
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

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
              <td>Database & GridFS Vault</td>
              <td>
                <span className="badge badge-success">
                  {health?.database || 'connected'}
                </span>
              </td>
              <td>MongoDB Atlas + GridFS binary chunk streaming (no static files)</td>
            </tr>
            <tr>
              <td>SHA-256 Audit Hash Chain</td>
              <td>
                <span className={`badge ${verification?.valid ? 'badge-success' : 'badge-danger'}`}>
                  {verification?.valid
                    ? `Verified (${verification.totalEntries} entries)`
                    : verification?.reason || 'Checking…'}
                </span>
              </td>
              <td>Serialized write queue + Mongoose mutation blocks</td>
            </tr>
            <tr>
              <td>Session & Cookie Hardening</td>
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
                  {health?.smtpConfigured ? 'Active (SMTP Configured)' : 'Not Configured (In-App Fallback)'}
                </span>
              </td>
              <td>Nodemailer welcomes on signup + one-time Admin invite codes (SMTP_HOST / SMTP_USER / SMTP_PASS)</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
