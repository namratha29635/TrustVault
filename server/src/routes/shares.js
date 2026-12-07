import crypto from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { DocumentShare } from '../models/DocumentShare.js';
import { Project } from '../models/Project.js';
import { requireAuth, getClientIp } from '../middleware/auth.js';
import {
  findDocumentByUuid,
  canManageDocument,
  resolveShareTokenForUser,
} from '../services/authzService.js';
import { streamGridFsToResponse } from '../services/storageService.js';
import { recordAudit } from '../services/auditService.js';
import { notifyUser } from '../services/notificationService.js';

const router = express.Router();

async function canManageWithProject(user, doc) {
  const project = doc.projectId ? await Project.findById(doc.projectId).lean() : null;
  return canManageDocument(user, doc, project);
}

// List shares for a document (owner or admin only - G4)
router.get('/documents/:uuid', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    if (!(await canManageWithProject(req.user, doc))) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: 'Unauthorized attempt to list document shares',
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({ error: 'Only the document owner can view sharing settings.' });
    }

    const shares = await DocumentShare.find({ documentId: doc._id })
      .sort({ createdAt: -1 })
      .populate('sharedWithUserId', 'name email')
      .lean();

    return res.status(200).json({
      shares: shares.map((s) => ({
        id: s._id,
        permission: s.permission,
        shareToken: s.revokedAt ? null : s.shareToken,
        message: s.message || '',
        createdAt: s.createdAt,
        revokedAt: s.revokedAt,
        expiresAt: s.expiresAt || null,
        sharedWith: s.sharedWithUserId
          ? {
              id: s.sharedWithUserId._id,
              name: s.sharedWithUserId.name,
              email: s.sharedWithUserId.email,
            }
          : null,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// Grant or update share for a specific user (owner or admin only - G4)
router.post('/documents/:uuid', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    if (!(await canManageWithProject(req.user, doc))) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: 'Unauthorized attempt to share document',
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({ error: 'Only the document owner can share this document.' });
    }

    const targetEmail =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const permission = req.body?.permission;
    const rawHours = req.body?.expiresInHours;
    const personalMessage =
      typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 500) : '';

    if (!targetEmail) {
      return res.status(400).json({ error: 'Recipient email is required.' });
    }
    if (permission !== 'view' && permission !== 'download' && permission !== 'edit') {
      return res.status(400).json({ error: "Permission must be 'view', 'download', or 'edit'." });
    }

    let expiresAt = null;
    if (rawHours !== undefined && rawHours !== null && rawHours !== '') {
      const hours = Number(rawHours);
      if (!Number.isFinite(hours) || hours <= 0 || hours > 8760) {
        return res
          .status(400)
          .json({ error: 'Expiration hours must be between 0.01 and 8760 (1 year).' });
      }
      expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);
    }

    const targetUser = await User.findOne({ email: targetEmail });
    if (!targetUser) {
      return res.status(404).json({ error: 'No user found with that email address.' });
    }
    if (targetUser.role === 'viewer' && permission === 'edit') {
      return res.status(400).json({
        error: 'Viewer accounts are read-only and cannot be granted edit permission.',
      });
    }

    if (targetUser._id.equals(doc.ownerId)) {
      return res.status(400).json({ error: 'Cannot share a document with its owner.' });
    }

    let share = await DocumentShare.findOne({
      documentId: doc._id,
      sharedWithUserId: targetUser._id,
      revokedAt: null,
    });

    if (share) {
      share.permission = permission;
      share.expiresAt = expiresAt;
      share.message = personalMessage;
      // Rotate share token on permission/expiry change so old links reflect updated posture
      share.shareToken = crypto.randomBytes(32).toString('hex');
      await share.save();
    } else {
      share = await DocumentShare.create({
        documentId: doc._id,
        ownerId: doc.ownerId,
        sharedWithUserId: targetUser._id,
        permission,
        expiresAt,
        message: personalMessage,
      });
    }

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'SHARE',
      document: doc,
      targetUser,
      permission,
      details: personalMessage
        ? `Personal note: "${personalMessage}"${expiresAt ? ` (Expires ${expiresAt.toISOString()})` : ''}`
        : expiresAt
          ? `Expires at ${expiresAt.toISOString()}`
          : null,
      ipAddress: getClientIp(req),
    });

    await notifyUser({
      userId: targetUser._id,
      email: targetUser.email,
      type: 'DOCUMENT_SHARED',
      title: `Document shared with you (${permission})`,
      message: `${req.user.name} (${req.user.email}) shared "${doc.originalName}" with you (${permission} access).${
        personalMessage ? ` Personal message: "${personalMessage}"` : ''
      }`.slice(0, 500),
      documentUuid: doc.uuid,
      senderId: req.user._id,
      senderEmail: req.user.email,
      senderName: req.user.name,
    });

    return res.status(201).json({
      share: {
        id: share._id,
        permission: share.permission,
        shareToken: share.shareToken,
        message: share.message || '',
        createdAt: share.createdAt,
        revokedAt: share.revokedAt,
        expiresAt: share.expiresAt || null,
        sharedWith: {
          id: targetUser._id,
          name: targetUser.name,
          email: targetUser.email,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Immediately revoke ALL active shares on a document (owner or admin only - G2, G4)
router.delete('/documents/:uuid', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    if (!(await canManageWithProject(req.user, doc))) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: 'Unauthorized attempt to revoke all shares',
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({ error: 'Only the document owner can revoke access.' });
    }

    const activeShares = await DocumentShare.find({
      documentId: doc._id,
      revokedAt: null,
    }).populate('sharedWithUserId', 'email name');

    if (activeShares.length === 0) {
      return res.status(200).json({ revokedCount: 0 });
    }

    const now = new Date();
    await DocumentShare.updateMany(
      { _id: { $in: activeShares.map((s) => s._id) } },
      { $set: { revokedAt: now, revokedBy: req.user._id } }
    );

    for (const share of activeShares) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'REVOKE',
        document: doc,
        targetUser: share.sharedWithUserId || null,
        permission: share.permission,
        details: 'Revoked via Revoke All',
        ipAddress: getClientIp(req),
      });
      if (share.sharedWithUserId) {
        await notifyUser({
          userId: share.sharedWithUserId._id,
          email: share.sharedWithUserId.email,
          type: 'ACCESS_REVOKED',
          title: 'Document access revoked',
          message: `Your access to "${doc.originalName}" was revoked by ${req.user.email}.`,
          documentUuid: doc.uuid,
        });
      }
    }

    return res.status(200).json({ revokedCount: activeShares.length });
  } catch (err) {
    return next(err);
  }
});

// Immediately revoke a single share (owner or admin only - G2, G4)
router.delete('/documents/:uuid/:shareId', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    if (!(await canManageWithProject(req.user, doc))) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: 'Unauthorized attempt to revoke share',
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({ error: 'Only the document owner can revoke access.' });
    }

    if (!mongoose.isValidObjectId(req.params.shareId)) {
      return res.status(404).json({ error: 'Share record not found.' });
    }

    const share = await DocumentShare.findOne({
      _id: req.params.shareId,
      documentId: doc._id,
      revokedAt: null,
    }).populate('sharedWithUserId', 'email name');

    if (!share) {
      return res.status(404).json({ error: 'Active share record not found.' });
    }

    share.revokedAt = new Date();
    share.revokedBy = req.user._id;
    await share.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'REVOKE',
      document: doc,
      targetUser: share.sharedWithUserId || null,
      permission: share.permission,
      ipAddress: getClientIp(req),
    });

    if (share.sharedWithUserId) {
      await notifyUser({
        userId: share.sharedWithUserId._id,
        email: share.sharedWithUserId.email,
        type: 'ACCESS_REVOKED',
        title: 'Document access revoked',
        message: `Your access to "${doc.originalName}" was revoked by ${req.user.email}.`,
        documentUuid: doc.uuid,
      });
    }

    return res.status(200).json({ revoked: true, shareId: share._id });
  } catch (err) {
    return next(err);
  }
});

async function resolveAndGuardShareToken(req, res, actionLabel) {
  const result = await resolveShareTokenForUser(req.user, req.params.token);
  if (result.status === 'not_found') {
    res.status(404).json({ error: 'Share link not found.' });
    return null;
  }
  if (
    result.status === 'forbidden_wrong_user' ||
    result.status === 'revoked' ||
    result.status === 'expired'
  ) {
    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'ACCESS_DENIED',
      document: result.doc,
      details: `Share token ${actionLabel} rejected (${result.status})`,
      ipAddress: getClientIp(req),
    });
    const errorMessage =
      result.status === 'revoked'
        ? 'Access via this share link has been revoked.'
        : result.status === 'expired'
          ? 'This share link has expired.'
          : 'This share link is not authorized for your account.';
    res.status(403).json({ error: errorMessage });
    return null;
  }
  return result;
}

// Direct share-token access routes (must still be authenticated as recipient & not revoked - G1, G2, G3)
router.get('/token/:token', requireAuth, async (req, res, next) => {
  try {
    const result = await resolveAndGuardShareToken(req, res, 'metadata');
    if (!result) return;

    return res.status(200).json({
      document: {
        uuid: result.doc.uuid,
        originalName: result.doc.originalName,
        mimeType: result.doc.mimeType,
        sizeBytes: result.doc.sizeBytes,
        createdAt: result.doc.createdAt,
      },
      permission: result.share.permission,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/token/:token/view', requireAuth, async (req, res, next) => {
  try {
    const result = await resolveAndGuardShareToken(req, res, 'view');
    if (!result) return;

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'VIEW',
      document: result.doc,
      permission: result.share.permission,
      ipAddress: getClientIp(req),
    });

    await streamGridFsToResponse({
      fileId: result.doc.gridFsFileId,
      res,
      disposition: 'inline',
      filename: result.doc.originalName,
      mimeType: result.doc.mimeType,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/token/:token/download', requireAuth, async (req, res, next) => {
  try {
    const result = await resolveAndGuardShareToken(req, res, 'download');
    if (!result) return;

    const allowDownload =
      result.share.permission === 'download' ||
      (result.share.permission === 'edit' && req.user.role !== 'viewer');
    if (!allowDownload) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: result.doc,
        permission: 'view',
        details: 'Share token download blocked: view-only permission',
        ipAddress: getClientIp(req),
      });
      return res
        .status(403)
        .json({ error: 'Download denied. You only have view permission for this document.' });
    }

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'DOWNLOAD',
      document: result.doc,
      permission: result.share.permission,
      ipAddress: getClientIp(req),
    });

    await streamGridFsToResponse({
      fileId: result.doc.gridFsFileId,
      res,
      disposition: 'attachment',
      filename: result.doc.originalName,
      mimeType: result.doc.mimeType,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
