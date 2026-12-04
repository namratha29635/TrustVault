import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { Document } from '../models/Document.js';
import { DocumentShare } from '../models/DocumentShare.js';
import { requireAuth, getClientIp } from '../middleware/auth.js';
import {
  findDocumentByUuid,
  resolveDocumentAccess,
  canManageDocument,
} from '../services/authzService.js';
import {
  sanitizeFilename,
  uploadBufferToGridFS,
  streamGridFsToResponse,
  deleteFromGridFS,
} from '../services/storageService.js';
import { recordAudit } from '../services/auditService.js';
import { getEnv } from '../config/env.js';

const router = express.Router();

function getUploader() {
  const { maxFileSizeBytes } = getEnv();
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxFileSizeBytes },
  });
}

router.post('/', requireAuth, async (req, res, next) => {
  if (req.user.role === 'viewer') {
    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'ACCESS_DENIED',
      details: 'Upload blocked: viewer role is read-only',
      ipAddress: getClientIp(req),
    });
    return res
      .status(403)
      .json({ error: 'Viewer accounts are read-only and cannot upload documents.' });
  }

  const upload = getUploader().single('file');
  upload(req, res, async (uploadErr) => {
    if (uploadErr) return next(uploadErr);

    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Please select a file to upload.' });
      }

      const docUuid = crypto.randomUUID();
      const safeName = sanitizeFilename(req.file.originalname);
      const mimeType = req.file.mimetype || 'application/octet-stream';

      const gridFsFileId = await uploadBufferToGridFS({
        buffer: req.file.buffer,
        filename: `${docUuid}-${safeName}`,
        mimeType,
        metadata: {
          docUuid,
          ownerId: req.user._id.toString(),
        },
      });

      const doc = await Document.create({
        uuid: docUuid,
        ownerId: req.user._id,
        originalName: safeName,
        mimeType,
        sizeBytes: req.file.size,
        gridFsFileId,
      });

      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'UPLOAD',
        document: doc,
        ipAddress: getClientIp(req),
      });

      return res.status(201).json({
        document: {
          uuid: doc.uuid,
          originalName: doc.originalName,
          mimeType: doc.mimeType,
          sizeBytes: doc.sizeBytes,
          createdAt: doc.createdAt,
        },
      });
    } catch (err) {
      return next(err);
    }
  });
});

router.get('/mine', requireAuth, async (req, res, next) => {
  try {
    const docs = await Document.find({ ownerId: req.user._id })
      .sort({ createdAt: -1 })
      .lean();

    const now = new Date();
    const docIds = docs.map((d) => d._id);
    const activeShares = await DocumentShare.aggregate([
      {
        $match: {
          documentId: { $in: docIds },
          revokedAt: null,
          $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
        },
      },
      { $group: { _id: '$documentId', count: { $sum: 1 } } },
    ]);

    const countMap = new Map(activeShares.map((s) => [String(s._id), s.count]));

    return res.status(200).json({
      documents: docs.map((d) => ({
        uuid: d.uuid,
        originalName: d.originalName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        createdAt: d.createdAt,
        activeShareCount: countMap.get(String(d._id)) || 0,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/shared-with-me', requireAuth, async (req, res, next) => {
  try {
    const now = new Date();
    const shares = await DocumentShare.find({
      sharedWithUserId: req.user._id,
      revokedAt: null,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    })
      .sort({ createdAt: -1 })
      .populate('documentId')
      .populate('ownerId', 'name email')
      .lean();

    const documents = shares
      .filter((s) => s.documentId)
      .map((s) => ({
        uuid: s.documentId.uuid,
        originalName: s.documentId.originalName,
        mimeType: s.documentId.mimeType,
        sizeBytes: s.documentId.sizeBytes,
        createdAt: s.documentId.createdAt,
        permission: s.permission,
        shareToken: s.shareToken,
        sharedAt: s.createdAt,
        expiresAt: s.expiresAt || null,
        owner: s.ownerId
          ? { name: s.ownerId.name, email: s.ownerId.email }
          : { name: 'Unknown', email: '' },
      }));

    return res.status(200).json({ documents });
  } catch (err) {
    return next(err);
  }
});

router.get('/:uuid', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const access = await resolveDocumentAccess(req.user, doc);
    if (!access.canView) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: 'Unauthorized metadata access attempt',
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({ error: 'You do not have access to this document.' });
    }

    await doc.populate('ownerId', 'name email');

    return res.status(200).json({
      document: {
        uuid: doc.uuid,
        originalName: doc.originalName,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        createdAt: doc.createdAt,
        owner: {
          name: doc.ownerId.name,
          email: doc.ownerId.email,
        },
      },
      access: {
        isOwner: access.isOwner,
        canView: access.canView,
        canDownload: access.canDownload,
        canManage: access.canManage,
        effectivePermission: access.effectivePermission,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:uuid/view', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const access = await resolveDocumentAccess(req.user, doc);
    if (!access.canView) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: 'Unauthorized view attempt',
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({ error: 'You do not have permission to view this document.' });
    }

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'VIEW',
      document: doc,
      permission: access.isOwner ? null : access.effectivePermission,
      ipAddress: getClientIp(req),
    });

    await streamGridFsToResponse({
      fileId: doc.gridFsFileId,
      res,
      disposition: 'inline',
      filename: doc.originalName,
      mimeType: doc.mimeType,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:uuid/download', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const access = await resolveDocumentAccess(req.user, doc);
    if (!access.canView) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: 'Unauthorized download attempt (no share)',
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({ error: 'You do not have access to this document.' });
    }

    if (!access.canDownload) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        permission: 'view',
        details: 'Download blocked: user only holds view permission',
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
      document: doc,
      permission: access.isOwner ? null : access.effectivePermission,
      ipAddress: getClientIp(req),
    });

    await streamGridFsToResponse({
      fileId: doc.gridFsFileId,
      res,
      disposition: 'attachment',
      filename: doc.originalName,
      mimeType: doc.mimeType,
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:uuid', requireAuth, async (req, res, next) => {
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
        details: 'Unauthorized delete attempt',
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({ error: 'Only the document owner or admin can delete it.' });
    }

    // Revoke any active shares immediately before removing document & bytes
    await DocumentShare.updateMany(
      { documentId: doc._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedBy: req.user._id } }
    );

    await deleteFromGridFS(doc.gridFsFileId);
    await Document.deleteOne({ _id: doc._id });

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'DELETE',
      document: doc,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({ deleted: true, uuid: doc.uuid });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:uuid', requireAuth, async (req, res, next) => {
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
        details: 'Unauthorized attempt to edit document metadata',
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({ error: 'Only the document owner or admin can edit it.' });
    }

    if (req.user.role !== 'editor' && req.user.role !== 'admin') {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: `Metadata edit blocked for role '${req.user.role}'`,
        ipAddress: getClientIp(req),
      });
      return res
        .status(403)
        .json({ error: 'Editor or Admin role is required to rename or edit document metadata.' });
    }

    const rawName = typeof req.body?.originalName === 'string' ? req.body.originalName.trim() : '';
    if (!rawName || rawName.length > 255) {
      return res.status(400).json({ error: 'A valid document name (1-255 chars) is required.' });
    }

    const previousName = doc.originalName;
    doc.originalName = sanitizeFilename(rawName);
    await doc.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'UPDATE_DOCUMENT',
      document: doc,
      details: `Renamed from "${previousName}" to "${doc.originalName}"`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({
      document: {
        uuid: doc.uuid,
        originalName: doc.originalName,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        createdAt: doc.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
