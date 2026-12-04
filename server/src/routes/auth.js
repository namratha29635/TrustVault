import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { User } from '../models/User.js';
import { requireAuth, getClientIp } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { notifyUser } from '../services/notificationService.js';
import { getEnv } from '../config/env.js';

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SELF_SIGNUP_ROLES = new Set(['user', 'editor', 'viewer']);
const ALL_ROLES = new Set(['user', 'editor', 'viewer', 'admin']);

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
      return res.status(400).json({ error: 'Role must be user, editor, viewer, or admin.' });
    }

    let assignedRole = 'user';
    if (requestedRole === 'admin') {
      const { adminSignupCode } = getEnv();
      if (!adminSignupCode || !safeEqualStrings(adminInviteCode, adminSignupCode)) {
        return res.status(403).json({
          error: 'A valid Admin Invite Code is required to create an admin account.',
        });
      }
      assignedRole = 'admin';
    } else if (SELF_SIGNUP_ROLES.has(requestedRole)) {
      assignedRole = requestedRole;
    }

    const existing = await User.findOne({ email: rawEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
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
      details: `Registered with role: ${assignedRole}`,
      ipAddress: getClientIp(req),
    });

    await notifyUser({
      userId: user._id,
      email: user.email,
      type: 'WELCOME',
      title: `Welcome to TrustVault (${assignedRole.toUpperCase()})`,
      message: `Hello ${user.name}, your TrustVault account has been registered with the "${assignedRole}" role. Please sign in to access your vault.`,
    });

    return res.status(201).json({
      message: `Account created successfully as ${assignedRole.toUpperCase()}! Please sign in to continue.`,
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
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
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
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({
      message: 'Signed in successfully.',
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

router.get('/me', requireAuth, (req, res) => {
  return res.status(200).json({
    user: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
    },
  });
});

export default router;
