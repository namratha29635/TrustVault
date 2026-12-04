import { Readable } from 'node:stream';
import { getGridFsBucket } from '../config/db.js';

const ACTIVE_OR_SCRIPT_MIME_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'application/xml',
  'text/xml',
  'application/javascript',
  'text/javascript',
]);

export function sanitizeFilename(filename) {
  if (typeof filename !== 'string' || !filename.trim()) {
    return 'document';
  }
  // Strip directory components, control chars, quotes, and newlines
  const base = filename.split(/[/\\]/).pop() || 'document';
  const cleaned = base
    .replace(/[\r\n\t\0-\x1f\x7f"<>|:*?]/g, '_')
    .trim()
    .slice(0, 200);
  return cleaned || 'document';
}

export function uploadBufferToGridFS({ buffer, filename, mimeType, metadata = {} }) {
  return new Promise((resolve, reject) => {
    const bucket = getGridFsBucket();
    const uploadStream = bucket.openUploadStream(filename, {
      contentType: mimeType,
      metadata,
    });

    uploadStream.on('error', reject);
    uploadStream.on('finish', () => {
      resolve(uploadStream.id);
    });

    Readable.from(buffer).pipe(uploadStream);
  });
}

export async function deleteFromGridFS(fileId) {
  const bucket = getGridFsBucket();
  await bucket.delete(fileId);
}

export function streamGridFsToResponse({
  fileId,
  res,
  disposition,
  filename,
  mimeType,
}) {
  return new Promise((resolve, reject) => {
    const bucket = getGridFsBucket();
    const safeName = sanitizeFilename(filename);

    // Prevent browser/proxy caching so revoked access takes effect immediately (G2)
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (disposition === 'attachment') {
      res.setHeader('Content-Type', mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
      );
    } else {
      // Inline viewing: neutralize active HTML/SVG/XML uploads so they cannot execute Stored XSS
      const normalizedMime = (mimeType || 'application/octet-stream').toLowerCase().split(';')[0].trim();
      if (ACTIVE_OR_SCRIPT_MIME_TYPES.has(normalizedMime)) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      } else {
        res.setHeader('Content-Type', mimeType || 'application/octet-stream');
      }
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
      );
    }

    const downloadStream = bucket.openDownloadStream(fileId);
    downloadStream.on('error', (err) => {
      if (!res.headersSent) {
        reject(err);
      } else {
        res.end();
        resolve();
      }
    });
    downloadStream.on('end', resolve);
    downloadStream.pipe(res);
  });
}
