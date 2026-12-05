import { useEffect, useState } from 'react';
import { apiRequest, formatDateTime } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function AdminSecurityEventsPage() {
  const { showFlash } = useAuth();
  const [events, setEvents] = useState([]);
  const [severity, setSeverity] = useState('');
  const [reviewed, setReviewed] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [noteById, setNoteById] = useState({});

  async function loadEvents() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (severity) params.set('severity', severity);
      if (reviewed) params.set('reviewed', reviewed);
      if (q.trim()) params.set('q', q.trim());

      const res = await apiRequest(`/api/admin/security-events?${params.toString()}`);
      setEvents(res.events || []);
    } catch (err) {
      setError(err.message || 'Failed to load security events.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadEvents();
  }, [severity, reviewed]);

  async function handleMarkReviewed(eventId) {
    setError('');
    try {
      await apiRequest(`/api/admin/security-events/${eventId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ resolutionNote: noteById[eventId] || '' }),
      });
      showFlash('Security event marked as reviewed.', 'success');
      await loadEvents();
    } catch (err) {
      setError(err.message || 'Failed to update security event.');
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h1 className="card-title">Security Events & Intrusion Monitoring ({events.length})</h1>
          <div className="muted">
            Tracks failed logins, unauthorized access attempts, suspended user activity, and
            repeated permission violations.
          </div>
        </div>
        <button type="button" className="btn btn-secondary" onClick={loadEvents}>
          Refresh
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadEvents();
        }}
        style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}
      >
        <input
          type="search"
          className="input"
          placeholder="Search actor email, type, or details…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: '2 1 220px' }}
        />
        <select
          className="select"
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          style={{ flex: '1 1 140px' }}
        >
          <option value="">All Severities</option>
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>
        <select
          className="select"
          value={reviewed}
          onChange={(e) => setReviewed(e.target.value)}
          style={{ flex: '1 1 140px' }}
        >
          <option value="">All Statuses</option>
          <option value="false">Open (Unreviewed)</option>
          <option value="true">Reviewed</option>
        </select>
        <button type="submit" className="btn btn-primary">
          Search
        </button>
      </form>

      {loading ? (
        <p className="muted">Loading security events…</p>
      ) : events.length === 0 ? (
        <p className="muted">No security events match your filters.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Severity</th>
                <th>Event Type</th>
                <th>Actor / IP</th>
                <th>Details</th>
                <th>Timestamp</th>
                <th>Investigation</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev._id}>
                  <td>
                    <span
                      className={`badge ${
                        ev.severity === 'High'
                          ? 'badge-danger'
                          : ev.severity === 'Medium'
                            ? 'badge-warn'
                            : 'badge-neutral'
                      }`}
                    >
                      {ev.severity}
                    </span>
                  </td>
                  <td className="mono">{ev.type}</td>
                  <td>
                    <div>{ev.actorEmail || 'Unknown'}</div>
                    <div className="mono muted">{ev.ipAddress || '—'}</div>
                  </td>
                  <td>
                    <div>{ev.details}</div>
                    {ev.documentUuid && (
                      <div className="mono muted">Doc: {ev.documentUuid}</div>
                    )}
                  </td>
                  <td>{formatDateTime(ev.timestamp)}</td>
                  <td>
                    {ev.reviewed ? (
                      <div>
                        <span className="badge badge-success">Reviewed</span>
                        <div className="muted" style={{ marginTop: 4 }}>
                          {ev.reviewedByEmail}: {ev.resolutionNote}
                        </div>
                      </div>
                    ) : (
                      <div className="row-actions">
                        <input
                          type="text"
                          className="input"
                          placeholder="Resolution note"
                          value={noteById[ev._id] || ''}
                          onChange={(e) =>
                            setNoteById({ ...noteById, [ev._id]: e.target.value })
                          }
                          style={{ padding: '4px 8px', fontSize: '0.82rem', width: 150 }}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleMarkReviewed(ev._id)}
                        >
                          Mark Reviewed
                        </button>
                      </div>
                    )}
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
