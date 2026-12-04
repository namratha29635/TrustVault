import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest, formatBytes } from '../api/client.js';
import DocumentViewer from '../components/DocumentViewer.jsx';

export default function SharedTokenPage() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setError('');
      try {
        const res = await apiRequest(`/api/shares/token/${token}`);
        setData(res);
      } catch (err) {
        setError(err.message || 'Share link is invalid or revoked.');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [token]);

  if (loading) {
    return <p className="muted">Verifying share link on server…</p>;
  }

  if (!data) {
    return (
      <div className="card">
        <h1 className="card-title" style={{ marginBottom: 12 }}>
          Access Refused
        </h1>
        <div className="alert alert-error">{error}</div>
        <Link className="btn btn-secondary" to="/">
          Go to My Documents
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <Link to="/">← Back to My Documents</Link>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">{data.document.originalName}</h1>
            <div className="muted">
              {formatBytes(data.document.sizeBytes)} · <code>{data.document.mimeType}</code>
            </div>
          </div>
          <span className="badge badge-info">Shared Permission: {data.permission}</span>
        </div>
      </div>

      <DocumentViewer
        viewUrl={`/api/shares/token/${token}/view`}
        downloadUrl={`/api/shares/token/${token}/download`}
        mimeType={data.document.mimeType}
        originalName={data.document.originalName}
        canDownload={data.permission === 'download'}
      />
    </div>
  );
}
