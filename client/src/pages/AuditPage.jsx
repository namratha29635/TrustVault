import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import AuditTable from '../components/AuditTable.jsx';

const ACTION_FILTERS = [
  'ALL',
  'LOGIN',
  'REGISTER',
  'UPLOAD',
  'UPDATE_DOCUMENT',
  'DOCUMENT_VERSION_UPLOAD',
  'DOCUMENT_COMMENT',
  'SHARE',
  'VIEW',
  'DOWNLOAD',
  'REVOKE',
  'DELETE',
  'ACCESS_REQUEST',
  'ACCESS_APPROVED',
  'ACCESS_DENIED_REQUEST',
  'PROJECT_STATUS_UPDATED',
  'PERSONAL_MESSAGE',
  'ROLE_CHANGE',
  'ACCESS_DENIED',
];

export default function AuditPage() {
  const { user } = useAuth();
  const [scope, setScope] = useState('my');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [logs, setLogs] = useState([]);
  const [verification, setVerification] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadAudit(targetScope) {
    setLoading(true);
    setError('');
    try {
      const endpoint = targetScope === 'all' ? '/api/audit/all' : '/api/audit/my';
      const res = await apiRequest(endpoint);
      setLogs(res.logs);
      setVerification(res.verification);
    } catch (err) {
      setError(err.message || 'Failed to load audit trail.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAudit(scope);
  }, [scope]);

  const filteredLogs =
    actionFilter === 'ALL' ? logs : logs.filter((entry) => entry.action === actionFilter);

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h1 className="card-title">
            {user?.role === 'viewer' ? 'My Personal Activity History' : 'Security Audit Trail'}
          </h1>
          <div className="muted">
            Append-only log covering login, views, downloads, requests, comments, updates, and
            denied attempts.
          </div>
        </div>

        <div className="row-actions">
          <select
            className="select"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            style={{ width: 'auto' }}
            aria-label="Filter by action"
          >
            {ACTION_FILTERS.map((act) => (
              <option key={act} value={act}>
                {act === 'ALL' ? 'All Actions' : act}
              </option>
            ))}
          </select>

          {user?.role === 'admin' && (
            <select
              className="select"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              style={{ width: 'auto' }}
            >
              <option value="my">My Documents & Auth</option>
              <option value="all">All System Events (Admin)</option>
            </select>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => loadAudit(scope)}>
            Refresh & Verify Chain
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <p className="muted">Verifying audit chain…</p>
      ) : (
        <AuditTable logs={filteredLogs} verification={verification} />
      )}
    </div>
  );
}
