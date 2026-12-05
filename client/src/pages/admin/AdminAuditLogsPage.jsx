import { useEffect, useState } from 'react';
import { apiRequest } from '../../api/client.js';
import AuditTable from '../../components/AuditTable.jsx';

const AUDIT_ACTION_OPTIONS = [
  'ALL',
  'LOGIN',
  'LOGIN_FAILED',
  'LOGOUT',
  'REGISTER',
  'USER_CREATED',
  'USER_UPDATED',
  'ROLE_CHANGE',
  'USER_STATUS_CHANGE',
  'PROJECT_CREATED',
  'PROJECT_UPDATED',
  'PROJECT_MEMBER_UPDATED',
  'UPLOAD',
  'UPDATE_DOCUMENT',
  'DOCUMENT_VERSION_UPLOAD',
  'DOCUMENT_COMMENT',
  'SHARE',
  'REVOKE',
  'VIEW',
  'DOWNLOAD',
  'DELETE',
  'PERMISSION_UPDATED',
  'ACCESS_REQUEST',
  'ACCESS_APPROVED',
  'ACCESS_DENIED_REQUEST',
  'SECURITY_EVENT_REVIEWED',
  'ACCESS_DENIED',
];

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [verification, setVerification] = useState(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [userQuery, setUserQuery] = useState('');
  const [action, setAction] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadAudit(targetPage = page) {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(targetPage), limit: '25' });
      if (userQuery.trim()) params.set('user', userQuery.trim());
      if (action && action !== 'ALL') params.set('action', action);
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (q.trim()) params.set('q', q.trim());

      const res = await apiRequest(`/api/admin/audit?${params.toString()}`);
      setLogs(res.logs);
      setVerification(res.verification);
      setTotal(res.total);
      setPage(res.page);
      setTotalPages(res.totalPages);
    } catch (err) {
      setError(err.message || 'Failed to load audit logs.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAudit(1);
  }, [action]);

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h1 className="card-title">System Audit Logs ({total})</h1>
          <div className="muted">
            Tamper-evident, append-only ledger with search and filtering by user, action, and date.
          </div>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => loadAudit(page)}>
          Verify Chain & Refresh
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadAudit(1);
        }}
        style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}
      >
        <input
          type="text"
          className="input"
          placeholder="Filter by user email…"
          value={userQuery}
          onChange={(e) => setUserQuery(e.target.value)}
          style={{ flex: '1 1 180px' }}
        />
        <select
          className="select"
          value={action}
          onChange={(e) => setAction(e.target.value)}
          style={{ flex: '1 1 180px' }}
        >
          {AUDIT_ACTION_OPTIONS.map((a) => (
            <option key={a} value={a}>
              {a === 'ALL' ? 'All Actions' : a}
            </option>
          ))}
        </select>
        <input
          type="date"
          className="input"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          aria-label="From date"
          style={{ flex: '1 1 140px' }}
        />
        <input
          type="date"
          className="input"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          aria-label="To date"
          style={{ flex: '1 1 140px' }}
        />
        <input
          type="search"
          className="input"
          placeholder="Resource / details…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: '1 1 180px' }}
        />
        <button type="submit" className="btn btn-primary">
          Filter
        </button>
      </form>

      {loading ? (
        <p className="muted">Loading and verifying audit chain…</p>
      ) : (
        <>
          <AuditTable logs={logs} verification={verification} />
          <div className="row-actions" style={{ justifyContent: 'space-between', marginTop: 14 }}>
            <span className="muted">
              Page {page} of {totalPages}
            </span>
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page <= 1}
                onClick={() => loadAudit(page - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page >= totalPages}
                onClick={() => loadAudit(page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
