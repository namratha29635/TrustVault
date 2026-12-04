import crypto from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { DocumentShare } from '../models/DocumentShare.js';
import { requireAuth, getClientIp } from '../middleware/auth.js';
import {
  findDocumentByUuid,
  canManageDocument,
  resolveShareTokenForUser,
} from '../services/authzService.js';
import { streamGridFsToResponse } from '../services/storageService.js';
import { recordAudit } from '../services/auditService.js';

const router = express.Router();

// List shares for a document (owner or admin only - G4)
router.get('/documents/:uuid', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    if (!canManageDocument(req.user, doc)) {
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
        createdAt: s.createdAt,
        revokedAt: s.revokedAt,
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

    if (!canManageDocument(req.user, doc)) {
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

    if (!targetEmail) {
      return res.status(400).json({ error: 'Recipient email is required.' });
    }
    if (permission !== 'view' && permission !== 'download') {
      return res.status(400).json({ error: "Permission must be 'view' or 'download'." });
    }

    const targetUser = await User.findOne({ email: targetEmail });
    if (!targetUser) {
      return res.status(404).json({ error: 'No user found with that email address.' });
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
      // Rotate share token on permission change so old links reflect updated posture
      share.shareToken = crypto.randomBytes(32).toString('hex');
      await share.save();
    } else {
      share = await DocumentShare.create({
        documentId: doc._id,
        ownerId: doc.ownerId,
        sharedWithUserId: targetUser._id,
        permission,
      });
    }

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'SHARE',
      document: doc,
      targetUser,
      permission,
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({
      share: {
        id: share._id,
        permission: share.permission,
        shareToken: share.shareToken,
        createdAt: share.createdAt,
        revokedAt: share.revokedAt,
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

// Immediately revoke a share (owner or admin only - G2, G4)
router.delete('/documents/:uuid/:shareId', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    if (!canManageDocument(req.user, doc)) {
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
  if (result.status === 'forbidden_wrong_user' || result.status === 'revoked') {
    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'ACCESS_DENIED',
      document: result.doc,
      details: `Share token ${actionLabel} rejected (${result.status})`,
      ipAddress: getClientIp(req),
    });
    res.status(403).json({
      error:
        result.status === 'revoked'
          ? 'Access via this share link has been revoked.'
          : 'This share link is not authorized for your account.',
    });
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

    if (result.share.permission !== 'download') {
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
