import { formatDateTime } from '../api/client.js';

function actionBadgeClass(action) {
  switch (action) {
    case 'UPLOAD':
    case 'SHARE':
      return 'badge-info';
    case 'VIEW':
    case 'DOWNLOAD':
    case 'LOGIN':
    case 'REGISTER':
      return 'badge-success';
    case 'REVOKE':
    case 'DELETE':
      return 'badge-warn';
    case 'ACCESS_DENIED':
      return 'badge-danger';
    default:
      return 'badge-neutral';
  }
}

export default function AuditTable({ logs, verification }) {
  return (
    <div>
      {verification && (
        <div
          className={`alert ${verification.valid ? 'alert-success' : 'alert-error'}`}
          role="status"
        >
          {verification.valid ? (
            <>
              <strong>Append-Only Audit Chain Verified:</strong> {verification.totalEntries} sequential
              entries validated via SHA-256 hash chaining (0 gaps, 0 edits).
            </>
          ) : (
            <>
              <strong>Integrity Alert:</strong> {verification.reason}
            </>
          )}
        </div>
      )}

      {logs.length === 0 ? (
        <p className="muted">No audit events recorded yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>When</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Document</th>
                <th>Details</th>
                <th>Entry Hash</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log._id || log.sequence}>
                  <td className="mono">{log.sequence}</td>
                  <td>{formatDateTime(log.timestamp)}</td>
                  <td>{log.actorEmail}</td>
                  <td>
                    <span className={`badge ${actionBadgeClass(log.action)}`}>{log.action}</span>
                  </td>
                  <td>
                    {log.documentName ? (
                      <div>
                        <div>{log.documentName}</div>
                        <div className="mono muted">{log.documentUuid}</div>
                      </div>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    {log.targetEmail && (
                      <div>
                        Target: <strong>{log.targetEmail}</strong>
                        {log.permission ? ` (${log.permission})` : ''}
                      </div>
                    )}
                    {!log.targetEmail && log.permission && <div>Level: {log.permission}</div>}
                    {log.details && <div className="muted">{log.details}</div>}
                    {!log.targetEmail && !log.permission && !log.details && (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="mono" title={log.entryHash}>
                    {log.entryHash?.slice(0, 12)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
