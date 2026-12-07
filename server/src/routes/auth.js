import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { User } from '../models/User.js';
import { AdminInvite } from '../models/AdminInvite.js';
import { getSystemConfig } from '../models/SystemConfig.js';
import { requireAuth, getClientIp } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { notifyUser } from '../services/notificationService.js';
import {
  recordFailedLoginSecurityEvent,
  recordSecurityEvent,
} from '../services/securityEventService.js';
import { getEnv } from '../config/env.js';

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SELF_SIGNUP_ROLES = new Set(['user', 'editor', 'viewer', 'manager']);
const ALL_ROLES = new Set(['user', 'editor', 'viewer', 'manager', 'admin']);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function safeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashInviteCode(code) {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

function getAppBaseUrl(req) {
  const configured = process.env.APP_BASE_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  const host = req.get('host');
  return host ? `${req.protocol}://${host}` : '';
}

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const requestedRole = typeof req.body?.role === 'string' ? req.body.role.trim().toLowerCase() : 'user';
    const adminInviteCode =
      typeof req.body?.adminInviteCode === 'string' ? req.body.adminInviteCode.trim() : '';

    if (rawName.length < 2 || rawName.length > 80) {
      return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
    }
    if (!EMAIL_REGEX.test(rawEmail) || rawEmail.length > 254) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    }
    if (!ALL_ROLES.has(requestedRole)) {
      return res.status(400).json({ error: 'Role must be user, editor, viewer, manager, or admin.' });
    }

    let assignedRole = 'user';
    let pendingInviteId = null;
    const sysConfig = await getSystemConfig();

    if (requestedRole === 'admin') {
      const { adminSignupCode } = getEnv();
      const matchesStaticCode =
        Boolean(adminSignupCode) && safeEqualStrings(adminInviteCode, adminSignupCode);

      if (!matchesStaticCode) {
        const matchedInvite = adminInviteCode
          ? await AdminInvite.findOne({
              email: rawEmail,
              codeHash: hashInviteCode(adminInviteCode),
              usedAt: null,
              expiresAt: { $gt: new Date() },
            })
              .select('_id')
              .lean()
          : null;

        if (!matchedInvite) {
          await recordSecurityEvent({
            type: 'ROLE_ESCALATION_ATTEMPT',
            severity: 'High',
            actorEmail: rawEmail,
            ipAddress: getClientIp(req),
            details: 'Uninvited admin registration attempt blocked',
          });
          return res.status(403).json({
            error: 'A valid Admin Invite Code is required to create an admin account.',
          });
        }
        pendingInviteId = matchedInvite._id;
      }
      assignedRole = 'admin';
    } else if (!sysConfig.allowSelfRegistration) {
      return res.status(403).json({
        error: 'Public self-registration is currently disabled by the administrator.',
      });
    } else if (SELF_SIGNUP_ROLES.has(requestedRole)) {
      assignedRole = requestedRole;
    }

    const existing = await User.findOne({ email: rawEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    if (pendingInviteId) {
      const claimed = await AdminInvite.findOneAndUpdate(
        {
          _id: pendingInviteId,
          usedAt: null,
          expiresAt: { $gt: new Date() },
        },
        { $set: { usedAt: new Date() } },
        { new: true }
      );
      if (!claimed) {
        return res.status(403).json({
          error: 'This Admin Invite Code has expired or already been used.',
        });
      }
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user = await User.create({
      name: rawName,
      email: rawEmail,
      passwordHash,
      role: assignedRole,
    });

    await recordAudit({
      actorId: user._id,
      actorEmail: user.email,
      action: 'REGISTER',
      details: `Registered with role: ${assignedRole}${pendingInviteId ? ' (via one-time admin invite)' : ''}`,
      ipAddress: getClientIp(req),
    });

    const baseUrl = getAppBaseUrl(req);
    const loginUrl = baseUrl ? `${baseUrl}/login` : '/login';
    const welcomeNotif = await notifyUser({
      userId: user._id,
      email: user.email,
      type: 'WELCOME',
      title: `Thank You for Creating Your TrustVault Account (${assignedRole.toUpperCase()})`,
      message: `Hello ${user.name}, thank you for creating your TrustVault account! Your account has been registered with the "${assignedRole}" role. Sign in anytime at: ${loginUrl}`,
    });

    return res.status(201).json({
      message: `Account created successfully as ${assignedRole.toUpperCase()}! Please sign in to continue.`,
      emailStatus: welcomeNotif.emailStatus,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const expectedRole =
      typeof req.body?.expectedRole === 'string' ? req.body.expectedRole.trim().toLowerCase() : '';

    if (!rawEmail || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await User.findOne({ email: rawEmail }).select('+passwordHash');
    const ip = getClientIp(req);

    if (!user) {
      await recordAudit({
        actorId: null,
        actorEmail: rawEmail,
        action: 'LOGIN_FAILED',
        details: 'Unknown account email',
        ipAddress: ip,
      });
      await recordFailedLoginSecurityEvent({
        actorEmail: rawEmail,
        ipAddress: ip,
        reason: 'Unknown email',
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (user.status === 'deactivated') {
      await recordAudit({
        actorId: user._id,
        actorEmail: user.email,
        action: 'LOGIN_FAILED',
        details: 'Deactivated account attempted login',
        ipAddress: ip,
      });
      await recordSecurityEvent({
        type: 'SUSPENDED_ACCOUNT_ACCESS',
        severity: 'High',
        actorId: user._id,
        actorEmail: user.email,
        ipAddress: ip,
        details: 'Deactivated user attempted to sign in',
      });
      return res.status(403).json({
        error: 'Your account has been deactivated. Please contact your administrator.',
      });
    }

    if (user.status === 'suspended') {
      await recordAudit({
        actorId: user._id,
        actorEmail: user.email,
        action: 'LOGIN_FAILED',
        details: 'Suspended account attempted login',
        ipAddress: ip,
      });
      await recordSecurityEvent({
        type: 'SUSPENDED_ACCOUNT_ACCESS',
        severity: 'High',
        actorId: user._id,
        actorEmail: user.email,
        ipAddress: ip,
        details: 'Suspended user attempted to sign in',
      });
      return res.status(403).json({
        error: 'Your account has been suspended. Please contact your administrator.',
      });
    }

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
      await recordAudit({
        actorId: user._id,
        actorEmail: user.email,
        action: 'LOGIN_FAILED',
        details: 'Invalid password',
        ipAddress: ip,
      });
      await recordFailedLoginSecurityEvent({
        actorId: user._id,
        actorEmail: user.email,
        ipAddress: ip,
        reason: 'Invalid password',
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (expectedRole && expectedRole !== 'all') {
      if (!ALL_ROLES.has(expectedRole) || user.role !== expectedRole) {
        return res.status(403).json({
          error: `Role mismatch: your account role is '${user.role}', not '${expectedRole}'.`,
        });
      }
    }

    await regenerateSession(req);
    req.session.userId = user._id.toString();
    await saveSession(req);

    await recordAudit({
      actorId: user._id,
      actorEmail: user.email,
      action: 'LOGIN',
      ipAddress: ip,
    });

    return res.status(200).json({
      message: 'Signed in successfully.',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'LOGOUT',
      ipAddress: getClientIp(req),
    });

    req.session.destroy((err) => {
      if (err) return next(err);
      res.clearCookie('tv.sid');
      return res.status(200).json({ ok: true });
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/setup-password', authLimiter, async (req, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return res.status(400).json({ error: 'Invalid invitation token.' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    }

    const user = await User.findOne({
      inviteToken: token,
      inviteExpiresAt: { $gt: new Date() },
    }).select('+inviteToken');

    if (!user) {
      return res.status(400).json({ error: 'Invitation link is invalid or has expired.' });
    }

    if (user.status === 'deactivated' || user.status === 'suspended') {
      return res.status(403).json({
        error: 'Your account is currently disabled. Please contact your administrator.',
      });
    }

    user.passwordHash = await bcrypt.hash(password, 12);
    user.inviteToken = null;
    user.inviteExpiresAt = null;
    await user.save();

    await recordAudit({
      actorId: user._id,
      actorEmail: user.email,
      action: 'USER_UPDATED',
      details: 'Password configured via secure invitation link',
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({
      message: 'Password set successfully! Please sign in to continue.',
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  return res.status(200).json({
    user: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      status: req.user.status,
    },
  });
});

// Personal profile update (display name only; strictly prevents role or status self-escalation)
router.patch('/profile', requireAuth, async (req, res, next) => {
  try {
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (rawName.length < 2 || rawName.length > 80) {
      return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    user.name = rawName;
    await user.save();

    await recordAudit({
      actorId: user._id,
      actorEmail: user.email,
      action: 'USER_UPDATED',
      details: `Updated personal profile name to "${user.name}"`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({
      message: 'Profile updated successfully.',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Change own password (verifies current password + records audit & security notification)
router.post('/change-password', requireAuth, authLimiter, async (req, res, next) => {
  try {
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required.' });
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
    }
    if (currentPassword === newPassword) {
      return res
        .status(400)
        .json({ error: 'New password must be different from your current password.' });
    }

    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    await user.save();

    await recordAudit({
      actorId: user._id,
      actorEmail: user.email,
      action: 'USER_UPDATED',
      details: 'Password changed via personal security settings',
      ipAddress: getClientIp(req),
    });

    await notifyUser({
      userId: user._id,
      email: user.email,
      type: 'ROLE_CHANGED',
      title: 'TrustVault password updated',
      message:
        'Your TrustVault account password was changed from Profile & Security Settings. If you did not perform this change, contact your administrator immediately.',
    });

    return res.status(200).json({ message: 'Password updated successfully.' });
  } catch (err) {
    return next(err);
  }
});

export default router;
