export default function DocumentViewer({ viewUrl, mimeType, originalName, canDownload, downloadUrl }) {
  const isRasterImage =
    mimeType?.startsWith('image/') && mimeType !== 'image/svg+xml';
  const isInlineFrameable =
    mimeType === 'application/pdf' ||
    mimeType?.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/xml' ||
    mimeType === 'image/svg+xml';

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">Document Preview</h2>
          <div className="muted">
            Streamed directly from server with <code>Cache-Control: no-store</code>.
          </div>
        </div>
        <div className="row-actions">
          {canDownload ? (
            <a className="btn btn-primary" href={downloadUrl}>
              Download File
            </a>
          ) : (
            <span className="badge badge-warn">View-only (download disabled on server)</span>
          )}
        </div>
      </div>

      {isRasterImage ? (
        <div style={{ textAlign: 'center', padding: 12, background: '#f8fafc', borderRadius: 8 }}>
          <img
            src={viewUrl}
            alt={originalName}
            style={{ maxWidth: '100%', maxHeight: 540, borderRadius: 6 }}
          />
        </div>
      ) : isInlineFrameable ? (
        <iframe src={viewUrl} title={originalName} className="viewer-frame" />
      ) : (
        <div className="alert alert-info" style={{ marginBottom: 0 }}>
          Inline browser preview is not supported for <code>{mimeType}</code>.{' '}
          {canDownload
            ? 'Use the Download File button above to save it.'
            : 'Your current permission is view-only.'}
        </div>
      )}
    </div>
  );
}
