import express from 'express';
import mongoose from 'mongoose';
import { Notification } from '../models/Notification.js';
import { requireAuth } from '../middleware/auth.js';
import { registerSseClient, unregisterSseClient } from '../services/notificationService.js';

const router = express.Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(50).lean(),
      Notification.countDocuments({ userId: req.user._id, read: false }),
    ]);

    return res.status(200).json({
      unreadCount,
      notifications: notifications.map((n) => ({
        id: n._id,
        type: n.type,
        title: n.title,
        message: n.message,
        documentUuid: n.documentUuid,
        read: n.read,
        emailStatus: n.emailStatus,
        createdAt: n.createdAt,
      })),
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
