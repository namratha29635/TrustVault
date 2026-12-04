export function errorHandler(err, _req, res, _next) {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Uploaded file exceeds the maximum allowed size.' });
  }

  if (err?.name === 'ValidationError') {
    return res.status(400).json({ error: err.message });
  }

  if (err?.code === 11000) {
    return res.status(409).json({ error: 'A conflicting record already exists.' });
  }

  const status = err?.status || 500;
  const message =
    status >= 500 && process.env.NODE_ENV === 'production'
      ? 'Internal server error.'
      : err?.message || 'Internal server error.';

  if (status >= 500 && process.env.NODE_ENV !== 'test') {
    console.error('[TrustVault Error]', err);
  }

  return res.status(status).json({ error: message });
}
