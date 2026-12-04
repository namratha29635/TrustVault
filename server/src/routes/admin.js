import express from 'express';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Document } from '../models/Document.js';
import { DocumentShare } from '../models/DocumentShare.js';
import { AuditLog } from '../models/AuditLog.js';
import { requireAuth, requireAdmin, getClientIp } from '../middleware/auth.js';
import { verifyAuditChain, recordAudit } from '../services/auditService.js';
import { notifyUser } from '../services/notificationService.js';

const router = express.Router();
const ALLOWED_ROLES = new Set(['user', 'viewer', 'editor', 'admin']);

router.use(requireAuth, requireAdmin);

router.get('/overview', async (_req, res, next) => {
  try {
    const now = new Date();

    const [users, docs, activeSharesAgg, docCountsAgg, deniedCount, verification] =
      await Promise.all([
        User.find({}).sort({ createdAt: -1 }).select('name email role createdAt').lean(),
        Document.find({})
          .sort({ createdAt: -1 })
          .populate('ownerId', 'name email')
          .lean(),
        DocumentShare.aggregate([
          {
            $match: {
              revokedAt: null,
              $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
            },
          },
          { $group: { _id: '$documentId', count: { $sum: 1 } } },
        ]),
        Document.aggregate([{ $group: { _id: '$ownerId', count: { $sum: 1 } } }]),
        AuditLog.countDocuments({ action: 'ACCESS_DENIED' }),
        verifyAuditChain(),
      ]);

    const shareCountMap = new Map(activeSharesAgg.map((s) => [String(s._id), s.count]));
    const docCountMap = new Map(docCountsAgg.map((d) => [String(d._id), d.count]));

    const totalActiveShares = activeSharesAgg.reduce((sum, s) => sum + s.count, 0);

    return res.status(200).json({
      stats: {
        totalUsers: users.length,
        totalDocuments: docs.length,
        activeShares: totalActiveShares,
        deniedAttempts: deniedCount,
      },
      verification,
      users: users.map((u) => ({
        id: u._id,
        name: u.name,
        email: u.email,
        role: u.role,
        createdAt: u.createdAt,
        documentCount: docCountMap.get(String(u._id)) || 0,
      })),
      documents: docs.map((d) => ({
        uuid: d.uuid,
        originalName: d.originalName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        createdAt: d.createdAt,
        owner: d.ownerId
          ? { name: d.ownerId.name, email: d.ownerId.email }
          : { name: 'Unknown', email: '' },
        activeShareCount: shareCountMap.get(String(d._id)) || 0,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/users/:userId/role', async (req, res, next) => {
  try {
    const { userId } = req.params;
    const role = req.body?.role;

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (!ALLOWED_ROLES.has(role)) {
      return res.status(400).json({ error: 'Role must be user, viewer, editor, or admin.' });
    }
    if (req.user._id.equals(userId)) {
      return res.status(400).json({ error: 'You cannot change your own admin role.' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const previousRole = targetUser.role;
    targetUser.role = role;
    await targetUser.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'ROLE_CHANGE',
      targetUser,
      details: `Role changed from ${previousRole} to ${role}`,
      ipAddress: getClientIp(req),
    });

    await notifyUser({
      userId: targetUser._id,
      email: targetUser.email,
      type: 'ROLE_CHANGED',
      title: `Account role updated to ${role.toUpperCase()}`,
      message: `An administrator (${req.user.email}) updated your workspace role from "${previousRole}" to "${role}".`,
    });

    return res.status(200).json({
      user: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
      },
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
