import { useEffect, useState } from 'react';
import { apiRequest, formatDateTime } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function AccessRequestsPage() {
  const { user } = useAuth();
  const [incoming, setIncoming] = useState([]);
  const [outgoing, setOutgoing] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [documentUuid, setDocumentUuid] = useState('');
  const [requestedPermission, setRequestedPermission] = useState('view');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function loadRequests() {
    setError('');
    try {
      const res = await apiRequest('/api/requests');
      setIncoming(res.incoming);
      setOutgoing(res.outgoing);
    } catch (err) {
      setError(err.message || 'Failed to load access requests.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadRequests();
  }, []);

  async function handleSubmitRequest(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/requests', {
        method: 'POST',
        body: JSON.stringify({ documentUuid, requestedPermission, reason }),
      });
      setNotice(res.message);
      setDocumentUuid('');
      setReason('');
      await loadRequests();
    } catch (err) {
      setError(err.message || 'Failed to submit request.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecide(requestId, decision, permission) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/requests/${requestId}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision, permission }),
      });
      setNotice(`Request ${decision === 'approve' ? 'approved and share granted' : 'denied'}.`);
      await loadRequests();
    } catch (err) {
      setError(err.message || 'Failed to update request.');
    }
  }

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <div className="card">
        <h1 className="card-title" style={{ marginBottom: 6 }}>
          Request Access to a Document
        </h1>
        <p className="muted" style={{ marginTop: 0, marginBottom: 16 }}>
          Enter a Document UUID shared by a colleague. For zero-trust privacy, submitting a request
          never reveals whether a document exists until the owner approves it.
        </p>

        <form
          onSubmit={handleSubmitRequest}
          style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}
        >
          <input
            type="text"
            className="input mono"
            placeholder="Document UUID (e.g. 550e8400-e29b-41d4-a716-446655440000)"
            required
            value={documentUuid}
            onChange={(e) => setDocumentUuid(e.target.value)}
            style={{ flex: '2 1 280px' }}
          />
          <select
            className="select"
            value={requestedPermission}
            onChange={(e) => setRequestedPermission(e.target.value)}
            style={{ flex: '1 1 140px' }}
          >
            <option value="view">View only</option>
            <option value="download">View & Download</option>
            <option value="edit">Edit Access</option>
          </select>
          <input
            type="text"
            className="input"
            placeholder="Reason (optional)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            style={{ flex: '2 1 200px' }}
          />
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Sending…' : 'Send Request'}
          </button>
        </form>
      </div>

      {user?.role !== 'viewer' && (
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            Incoming Requests for Your Documents ({incoming.length})
          </h2>
        {loading ? (
          <p className="muted">Loading…</p>
        ) : incoming.length === 0 ? (
          <p className="muted">No incoming access requests.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Project</th>
                  <th>Requester</th>
                  <th>Requested</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Decision</th>
                </tr>
              </thead>
              <tbody>
                {incoming.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div>
                        <strong>{r.documentName}</strong>
                      </div>
                      <div className="mono muted">{r.documentUuid}</div>
                    </td>
                    <td>{r.projectName || <span className="muted">Personal</span>}</td>
                    <td>
                      <div>{r.requester?.name}</div>
                      <div className="muted">
                        {r.requester?.email} ({r.requester?.role})
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-info">{r.requestedPermission}</span>
                    </td>
                    <td>{r.reason || <span className="muted">—</span>}</td>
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
                            onClick={() => handleDecide(r.id, 'approve', 'view')}
                          >
                            Approve View
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleDecide(r.id, 'approve', 'download')}
                          >
                            Approve Download
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleDecide(r.id, 'approve', 'edit')}
                          >
                            Approve Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDecide(r.id, 'deny')}
                          >
                            Deny
                          </button>
                        </div>
                      ) : (
                        <span className="muted">{formatDateTime(r.decidedAt)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        </div>
      )}

      <div className="card">
        <h2 className="card-title" style={{ marginBottom: 12 }}>
          Your Outgoing Requests ({outgoing.length})
        </h2>
        {loading ? (
          <p className="muted">Loading…</p>
        ) : outgoing.length === 0 ? (
          <p className="muted">You have not requested access to any documents yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Document UUID</th>
                  <th>Requested</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {outgoing.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.documentUuid}</td>
                    <td>
                      <span className="badge badge-info">{r.requestedPermission}</span>
                    </td>
                    <td>{r.reason || <span className="muted">—</span>}</td>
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
                    <td>{formatDateTime(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
