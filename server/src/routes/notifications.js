import crypto from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { DocumentShare } from '../models/DocumentShare.js';
import { requireAuth, getClientIp } from '../middleware/auth.js';
import {
  findDocumentByUuid,
  resolveDocumentAccess,
  canManageDocument,
} from '../services/authzService.js';
import { recordAudit } from '../services/auditService.js';
import {
  notifyUser,
  registerSseClient,
  unregisterSseClient,
} from '../services/notificationService.js';

const router = express.Router();

function formatNotification(n) {
  return {
    id: n._id,
    type: n.type,
    title: n.title,
    message: n.message,
    documentUuid: n.documentUuid || null,
    projectUuid: n.projectUuid || null,
    senderEmail: n.senderEmail || null,
    senderName: n.senderName || null,
    read: n.read,
    emailStatus: n.emailStatus,
    createdAt: n.createdAt,
  };
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [notifications, sentNotifications, unreadCount] = await Promise.all([
      Notification.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(100).lean(),
      Notification.find({ senderId: req.user._id })
        .sort({ createdAt: -1 })
        .limit(50)
        .populate('userId', 'name email role')
        .lean(),
      Notification.countDocuments({ userId: req.user._id, read: false }),
    ]);

    return res.status(200).json({
      unreadCount,
      notifications: notifications.map(formatNotification),
      sentMessages: sentNotifications.map((n) => ({
        ...formatNotification(n),
        recipientEmail: n.userId?.email || null,
        recipientName: n.userId?.name || null,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// Personal message & optional document share — eligible for ALL active users (Admin, Manager, Editor, Viewer, User)
router.post('/message', requireAuth, async (req, res, next) => {
  try {
    const recipientEmail =
      typeof req.body?.recipientEmail === 'string'
        ? req.body.recipientEmail.trim().toLowerCase()
        : '';
    const subject =
      typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 100) : '';
    const rawMessage =
      typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 420) : '';
    const documentUuid =
      typeof req.body?.documentUuid === 'string' ? req.body.documentUuid.trim() : '';
    const grantPermission =
      req.body?.grantPermission === 'view' ||
      req.body?.grantPermission === 'download' ||
      req.body?.grantPermission === 'edit'
        ? req.body.grantPermission
        : '';

    if (!recipientEmail) {
      return res.status(400).json({ error: 'Recipient email is required.' });
    }
    if (rawMessage.length < 2) {
      return res.status(400).json({ error: 'Personal message must be at least 2 characters.' });
    }

    const targetUser = await User.findOne({ email: recipientEmail });
    if (!targetUser || (targetUser.status || 'active') !== 'active') {
      return res.status(404).json({ error: 'Active recipient account not found with that email.' });
    }

    let doc = null;
    let sharedGranted = false;
    if (documentUuid) {
      doc = await findDocumentByUuid(documentUuid);
      if (!doc) {
        return res.status(404).json({ error: 'Selected document not found.' });
      }

      const access = await resolveDocumentAccess(req.user, doc);
      if (!access.canView) {
        return res.status(403).json({ error: 'You do not have access to reference this document.' });
      }

      if (grantPermission) {
        const project = doc.projectId ? await Project.findById(doc.projectId).lean() : null;
        if (!canManageDocument(req.user, doc, project)) {
          return res.status(403).json({
            error: 'Only document owner, Admin, Project Manager, or share-permitted collaborators can grant access.',
          });
        }
        if (targetUser.role === 'viewer' && grantPermission === 'edit') {
          return res.status(400).json({
            error: 'Viewer accounts are read-only and cannot be granted edit access.',
          });
        }
        if (!targetUser._id.equals(doc.ownerId)) {
          let share = await DocumentShare.findOne({
            documentId: doc._id,
            sharedWithUserId: targetUser._id,
            revokedAt: null,
          });
          if (share) {
            share.permission = grantPermission;
            share.message = rawMessage;
            share.shareToken = crypto.randomBytes(32).toString('hex');
            await share.save();
          } else {
            await DocumentShare.create({
              documentId: doc._id,
              ownerId: doc.ownerId,
              sharedWithUserId: targetUser._id,
              permission: grantPermission,
              message: rawMessage,
            });
          }
          sharedGranted = true;
          await recordAudit({
            actorId: req.user._id,
            actorEmail: req.user.email,
            action: 'SHARE',
            document: doc,
            targetUser,
            permission: grantPermission,
            details: `Shared via personal message: "${rawMessage}"`,
            ipAddress: getClientIp(req),
          });
        }
      }
    }

    const title = subject
      ? `Message from ${req.user.name}: ${subject}`.slice(0, 140)
      : doc
        ? `Message from ${req.user.name} about "${doc.originalName}"`.slice(0, 140)
        : `Personal message from ${req.user.name} (${req.user.role})`.slice(0, 140);

    const bodyText = doc
      ? `${rawMessage}${sharedGranted ? ` (Granted ${grantPermission} access to "${doc.originalName}")` : ` (Document: "${doc.originalName}")`} — From ${req.user.name} (${req.user.email})`
      : `${rawMessage} — From ${req.user.name} (${req.user.email})`;

    const notif = await notifyUser({
      userId: targetUser._id,
      email: targetUser.email,
      type: sharedGranted ? 'DOCUMENT_SHARED' : 'PERSONAL_MESSAGE',
      title,
      message: bodyText.slice(0, 500),
      documentUuid: doc?.uuid || null,
      senderId: req.user._id,
      senderEmail: req.user.email,
      senderName: req.user.name,
    });

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PERSONAL_MESSAGE',
      document: doc || null,
      targetUser,
      details: `Sent personal message to ${targetUser.email}`,
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({
      message: sharedGranted
        ? `Personal message and ${grantPermission} access sent to ${targetUser.email}.`
        : `Personal message sent to ${targetUser.email}.`,
      emailStatus: notif.emailStatus,
      notification: formatNotification(notif),
    });
  } catch (err) {
    return next(err);
  }
});

// Real-time Server-Sent Events stream scoped strictly to req.user._id
router.get('/stream', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-store');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write('event: connected\ndata: {"ok":true}\n\n');
  registerSseClient(req.user._id, res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unregisterSseClient(req.user._id, res);
  });
});

router.patch('/read-all', requireAuth, async (req, res, next) => {
  try {
    await Notification.updateMany({ userId: req.user._id, read: false }, { $set: { read: true } });
    return res.status(200).json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/read', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: 'Notification not found.' });
    }

    const updated = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { $set: { read: true } },
      { new: true }
    );

    if (!updated) {
      return res.status(404).json({ error: 'Notification not found.' });
    }

    return res.status(200).json({ id: updated._id, read: updated.read });
  } catch (err) {
    return next(err);
  }
});

export default router;
