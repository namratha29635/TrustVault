import { User } from '../models/User.js';
import { recordSecurityEvent } from '../services/securityEventService.js';

export function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || null;
}

export async function requireAuth(req, res, next) {
  try {
    const userId = req.session?.userId;
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const user = await User.findById(userId);
    if (!user) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: 'Session is no longer valid.' });
    }

    if (user.status === 'deactivated' || user.status === 'suspended') {
      await recordSecurityEvent({
        type: 'SUSPENDED_ACCOUNT_ACCESS',
        severity: 'High',
        actorId: user._id,
        actorEmail: user.email,
        ipAddress: getClientIp(req),
        details: `${user.status} account attempted to access ${req.method} ${req.originalUrl}`,
      });
      req.session.destroy(() => {});
      res.clearCookie('tv.sid');
      const message =
        user.status === 'deactivated'
          ? 'Your account has been deactivated. Please contact your administrator.'
          : 'Your account has been suspended. Please contact your administrator.';
      return res.status(403).json({ error: message });
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireRoles(...allowedRoles) {
  const roleSet = new Set(allowedRoles);
  return (req, res, next) => {
    if (!req.user || !roleSet.has(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions for this action.' });
    }
    return next();
  };
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  return next();
}
