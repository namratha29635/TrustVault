import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { Document } from '../models/Document.js';
import { DocumentShare } from '../models/DocumentShare.js';
import { Project } from '../models/Project.js';
import { requireAuth, getClientIp } from '../middleware/auth.js';
import {
  findDocumentByUuid,
  findProjectByUuid,
  getProjectMemberRole,
  resolveDocumentAccess,
} from '../services/authzService.js';
import {
  sanitizeFilename,
  uploadBufferToGridFS,
  streamGridFsToResponse,
  deleteFromGridFS,
} from '../services/storageService.js';
import { recordAudit } from '../services/auditService.js';
import { recordAccessViolationSecurityEvent } from '../services/securityEventService.js';
import { notifyProjectStakeholders } from '../services/notificationService.js';
import { User } from '../models/User.js';
import { getEnv } from '../config/env.js';

const router = express.Router();

function getUploader() {
  const { maxFileSizeBytes } = getEnv();
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxFileSizeBytes },
  });
}

function sanitizeFolder(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return '/';
  const cleaned = raw.trim().replace(/[\\<>:"|?*\0-\x1f]/g, '_').slice(0, 100);
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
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
    await recordAccessViolationSecurityEvent({
      actorId: req.user._id,
      actorEmail: req.user.email,
      ipAddress: getClientIp(req),
      baseType: 'PERMISSION_VIOLATION',
      details: 'Read-only Viewer attempted to upload a document',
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

      let project = null;
      const projectUuid =
        typeof req.body?.projectUuid === 'string' ? req.body.projectUuid.trim() : '';
      if (projectUuid) {
        project = await findProjectByUuid(projectUuid);
        if (!project) {
          return res.status(404).json({ error: 'Target project not found.' });
        }
        const memberRole = getProjectMemberRole(project, req.user._id);
        const canUploadToProject =
          req.user.role === 'admin' || memberRole === 'manager' || memberRole === 'editor';
        if (!canUploadToProject) {
          await recordAccessViolationSecurityEvent({
            actorId: req.user._id,
            actorEmail: req.user.email,
            projectUuid: project.uuid,
            ipAddress: getClientIp(req),
            baseType: 'PERMISSION_VIOLATION',
            details: `Unauthorized upload attempt to project ${project.uuid}`,
          });
          return res
            .status(403)
            .json({ error: 'You do not have upload permission in this project.' });
        }
      }

      const docUuid = crypto.randomUUID();
      const safeName = sanitizeFilename(req.file.originalname);
      const mimeType = req.file.mimetype || 'application/octet-stream';
      const folder = sanitizeFolder(req.body?.folder);

      const gridFsFileId = await uploadBufferToGridFS({
        buffer: req.file.buffer,
        filename: `${docUuid}-${safeName}`,
        mimeType,
        metadata: {
          docUuid,
          ownerId: req.user._id.toString(),
          version: 1,
        },
      });

      const doc = await Document.create({
        uuid: docUuid,
        ownerId: req.user._id,
        originalName: safeName,
        mimeType,
        sizeBytes: req.file.size,
        gridFsFileId,
        projectId: project ? project._id : null,
        folder,
        currentVersion: 1,
        versions: [
          {
            versionNumber: 1,
            gridFsFileId,
            originalName: safeName,
            mimeType,
            sizeBytes: req.file.size,
            uploadedBy: req.user._id,
            uploadedByEmail: req.user.email,
            note: 'Initial upload',
            createdAt: new Date(),
          },
        ],
      });

      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'UPLOAD',
        document: doc,
        projectUuid: project?.uuid || null,
        ipAddress: getClientIp(req),
      });

      if (project) {
        await notifyProjectStakeholders({
          actor: req.user,
          project,
          type: 'DOCUMENT_PROGRESS',
          documentUuid: doc.uuid,
          title: `Document Uploaded in "${project.name}"`,
          message: `${req.user.name} (${req.user.email}, role: ${req.user.role}) uploaded "${doc.originalName}" to project "${project.name}".`,
        });
      }

      return res.status(201).json({
        document: {
          uuid: doc.uuid,
          originalName: doc.originalName,
          mimeType: doc.mimeType,
          sizeBytes: doc.sizeBytes,
          folder: doc.folder,
          currentVersion: doc.currentVersion,
          projectUuid: project?.uuid || null,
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
      .populate('projectId', 'uuid name')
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
        folder: d.folder || '/',
        currentVersion: d.currentVersion || 1,
        project: d.projectId ? { uuid: d.projectId.uuid, name: d.projectId.name } : null,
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
      .populate({
        path: 'documentId',
        populate: { path: 'projectId', select: 'uuid name' },
      })
      .populate('ownerId', 'name email')
      .lean();

    const documents = shares
      .filter((s) => s.documentId)
      .map((s) => ({
        uuid: s.documentId.uuid,
        originalName: s.documentId.originalName,
        mimeType: s.documentId.mimeType,
        sizeBytes: s.documentId.sizeBytes,
        folder: s.documentId.folder || '/',
        currentVersion: s.documentId.currentVersion || 1,
        createdAt: s.documentId.createdAt,
        project: s.documentId.projectId
          ? { uuid: s.documentId.projectId.uuid, name: s.documentId.projectId.name }
          : null,
        permission: s.permission,
        canEdit: req.user.role !== 'viewer' && s.permission === 'edit',
        shareToken: s.shareToken,
        personalMessage: s.message || '',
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

// Project documents accessible to the authenticated user (used by Editor/Viewer/Manager portals)
router.get('/accessible-projects', requireAuth, async (req, res, next) => {
  try {
    const projectQuery =
      req.user.role === 'admin'
        ? { status: 'active' }
        : { 'members.userId': req.user._id, status: 'active' };
    const projects = await Project.find(projectQuery).select('_id uuid name members').lean();
    const projectIds = projects.map((p) => p._id);

    const docs = await Document.find({ projectId: { $in: projectIds } })
      .sort({ updatedAt: -1 })
      .populate('ownerId', 'name email')
      .populate('projectId', 'uuid name')
      .lean();

    const enriched = await Promise.all(
      docs.map(async (d) => {
        const access = await resolveDocumentAccess(req.user, d);
        return {
          uuid: d.uuid,
          originalName: d.originalName,
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes,
          folder: d.folder || '/',
          currentVersion: d.currentVersion || 1,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
          project: d.projectId ? { uuid: d.projectId.uuid, name: d.projectId.name } : null,
          owner: d.ownerId
            ? { name: d.ownerId.name, email: d.ownerId.email }
            : { name: 'Unknown', email: '' },
          canDownload: access.canDownload,
          canEdit: access.canEdit,
          effectivePermission: access.effectivePermission,
        };
      })
    );

    return res.status(200).json({ documents: enriched });
  } catch (err) {
    return next(err);
  }
});

// Read-only Document Version History across all documents the caller is authorized to view (G1/G3 enforced)
router.get('/viewer-history', requireAuth, async (req, res, next) => {
  try {
    const now = new Date();
    const projectQuery =
      req.user.role === 'admin'
        ? { status: 'active' }
        : { 'members.userId': req.user._id, status: 'active' };

    const [activeShares, projects] = await Promise.all([
      DocumentShare.find({
        sharedWithUserId: req.user._id,
        revokedAt: null,
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      })
        .select('documentId')
        .lean(),
      Project.find(projectQuery).select('_id').lean(),
    ]);

    const docIds = new Set(activeShares.map((s) => String(s.documentId)));
    const projectIds = projects.map((p) => p._id);

    const docs = await Document.find({
      $or: [
        { ownerId: req.user._id },
        ...(docIds.size > 0 ? [{ _id: { $in: Array.from(docIds) } }] : []),
        ...(projectIds.length > 0 ? [{ projectId: { $in: projectIds } }] : []),
      ],
    })
      .sort({ updatedAt: -1 })
      .populate('ownerId', 'name email')
      .populate('projectId', 'uuid name')
      .lean();

    const entries = [];
    for (const d of docs) {
      const access = await resolveDocumentAccess(req.user, d);
      if (!access.canView) continue;

      const versions =
        d.versions && d.versions.length > 0
          ? d.versions
          : [
              {
                versionNumber: 1,
                originalName: d.originalName,
                mimeType: d.mimeType,
                sizeBytes: d.sizeBytes,
                uploadedByEmail: d.ownerId?.email || '',
                note: 'Initial upload',
                createdAt: d.createdAt,
              },
            ];

      for (const v of versions) {
        entries.push({
          documentUuid: d.uuid,
          documentName: d.originalName,
          currentVersion: d.currentVersion || 1,
          project: d.projectId ? { uuid: d.projectId.uuid, name: d.projectId.name } : null,
          ownerEmail: d.ownerId?.email || '',
          canDownload: access.canDownload,
          versionNumber: v.versionNumber,
          originalName: v.originalName,
          sizeBytes: v.sizeBytes,
          uploadedByEmail: v.uploadedByEmail || d.ownerId?.email || '',
          note: v.note || '—',
          createdAt: v.createdAt || d.createdAt,
        });
      }
    }

    entries.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return res.status(200).json({ history: entries });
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
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        documentUuid: doc.uuid,
        ipAddress: getClientIp(req),
        details: `Unauthorized metadata access attempt on "${doc.originalName}"`,
      });
      return res.status(403).json({ error: 'You do not have access to this document.' });
    }

    await doc.populate('ownerId', 'name email');
    if (doc.projectId) {
      await doc.populate('projectId', 'uuid name');
    }

    const versions =
      doc.versions && doc.versions.length > 0
        ? doc.versions
        : [
            {
              versionNumber: 1,
              originalName: doc.originalName,
              mimeType: doc.mimeType,
              sizeBytes: doc.sizeBytes,
              uploadedByEmail: doc.ownerId.email,
              note: 'Initial upload',
              createdAt: doc.createdAt,
            },
          ];

    return res.status(200).json({
      document: {
        uuid: doc.uuid,
        originalName: doc.originalName,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        folder: doc.folder || '/',
        currentVersion: doc.currentVersion || 1,
        project: doc.projectId ? { uuid: doc.projectId.uuid, name: doc.projectId.name } : null,
        versions: versions
          .slice()
          .sort((a, b) => b.versionNumber - a.versionNumber)
          .map((v) => ({
            versionNumber: v.versionNumber,
            originalName: v.originalName,
            mimeType: v.mimeType,
            sizeBytes: v.sizeBytes,
            uploadedByEmail: v.uploadedByEmail,
            note: v.note,
            createdAt: v.createdAt,
          })),
        comments: (doc.comments || []).slice().reverse(),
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
        canEdit: access.canEdit,
        canShare: access.canShare,
        canDelete: access.canDelete,
        canComment: access.canComment,
        canManage: access.canManage,
        effectivePermission: access.effectivePermission,
      },
    });
  } catch (err) {
    return next(err);
  }
});

function resolveRequestedVersion(doc, versionQuery) {
  if (!versionQuery) {
    return {
      fileId: doc.gridFsFileId,
      originalName: doc.originalName,
      mimeType: doc.mimeType,
    };
  }
  const num = Number.parseInt(String(versionQuery), 10);
  const found = doc.versions?.find((v) => v.versionNumber === num);
  if (!found) return null;
  return {
    fileId: found.gridFsFileId,
    originalName: found.originalName,
    mimeType: found.mimeType,
  };
}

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
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        documentUuid: doc.uuid,
        ipAddress: getClientIp(req),
        details: `Unauthorized view attempt on "${doc.originalName}"`,
      });
      return res.status(403).json({ error: 'You do not have permission to view this document.' });
    }

    const target = resolveRequestedVersion(doc, req.query.version);
    if (!target) {
      return res.status(404).json({ error: 'Requested document version not found.' });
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
      fileId: target.fileId,
      res,
      disposition: 'inline',
      filename: target.originalName,
      mimeType: target.mimeType,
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
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        documentUuid: doc.uuid,
        ipAddress: getClientIp(req),
        details: `Unauthorized download attempt on "${doc.originalName}"`,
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
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        documentUuid: doc.uuid,
        ipAddress: getClientIp(req),
        baseType: 'PERMISSION_VIOLATION',
        details: `View-only user attempted to download "${doc.originalName}"`,
      });
      return res
        .status(403)
        .json({ error: 'Download denied. You only have view permission for this document.' });
    }

    const target = resolveRequestedVersion(doc, req.query.version);
    if (!target) {
      return res.status(404).json({ error: 'Requested document version not found.' });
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
      fileId: target.fileId,
      res,
      disposition: 'attachment',
      filename: target.originalName,
      mimeType: target.mimeType,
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

    const access = await resolveDocumentAccess(req.user, doc);
    if (!access.canDelete) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: 'Unauthorized delete attempt',
        ipAddress: getClientIp(req),
      });
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        documentUuid: doc.uuid,
        ipAddress: getClientIp(req),
        baseType: 'PERMISSION_VIOLATION',
        details: `Unauthorized delete attempt on "${doc.originalName}"`,
      });
      return res.status(403).json({ error: 'Only the document owner or admin can delete it.' });
    }

    await DocumentShare.updateMany(
      { documentId: doc._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedBy: req.user._id } }
    );

    const fileIds = new Set([String(doc.gridFsFileId)]);
    for (const v of doc.versions || []) {
      fileIds.add(String(v.gridFsFileId));
    }
    for (const idStr of fileIds) {
      try {
        await deleteFromGridFS(doc.versions?.find((v) => String(v.gridFsFileId) === idStr)?.gridFsFileId || doc.gridFsFileId);
      } catch {
        // Ignore already-deleted chunk
      }
    }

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

    const access = await resolveDocumentAccess(req.user, doc);
    if (!access.canEdit) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: `Metadata edit blocked for role '${req.user.role}'`,
        ipAddress: getClientIp(req),
      });
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        documentUuid: doc.uuid,
        ipAddress: getClientIp(req),
        baseType: 'PERMISSION_VIOLATION',
        details: `Unauthorized metadata edit attempt on "${doc.originalName}"`,
      });
      return res
        .status(403)
        .json({ error: 'Editor, Manager, or Admin edit permission is required to modify this document.' });
    }

    const changes = [];
    if (typeof req.body?.originalName === 'string') {
      const rawName = req.body.originalName.trim();
      if (!rawName || rawName.length > 255) {
        return res.status(400).json({ error: 'A valid document name (1-255 chars) is required.' });
      }
      const previousName = doc.originalName;
      doc.originalName = sanitizeFilename(rawName);
      changes.push(`Renamed from "${previousName}" to "${doc.originalName}"`);
    }

    if (typeof req.body?.folder === 'string') {
      doc.folder = sanitizeFolder(req.body.folder);
      changes.push(`Moved to folder "${doc.folder}"`);
    }

    if (changes.length === 0) {
      return res.status(400).json({ error: 'Provide originalName or folder to update.' });
    }

    await doc.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'UPDATE_DOCUMENT',
      document: doc,
      details: changes.join('; '),
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({
      document: {
        uuid: doc.uuid,
        originalName: doc.originalName,
        folder: doc.folder,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        createdAt: doc.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Edit text content of an authorized document inline (creates a new version cleanly; Viewers blocked 403)
router.put('/:uuid/content', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const access = await resolveDocumentAccess(req.user, doc);
    if (!access.canEdit) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: `Inline content edit blocked for role '${req.user.role}'`,
        ipAddress: getClientIp(req),
      });
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        documentUuid: doc.uuid,
        ipAddress: getClientIp(req),
        baseType: 'PERMISSION_VIOLATION',
        details: `Unauthorized content edit attempt on "${doc.originalName}"`,
      });
      return res
        .status(403)
        .json({ error: 'Edit permission is required to modify document content.' });
    }

    const content = req.body?.content;
    if (typeof content !== 'string') {
      return res.status(400).json({ error: 'Text content string is required.' });
    }
    const buffer = Buffer.from(content, 'utf8');
    const { maxFileSizeBytes } = getEnv();
    if (buffer.length > maxFileSizeBytes) {
      return res.status(413).json({ error: 'Edited document exceeds maximum upload size.' });
    }

    const note =
      typeof req.body?.note === 'string' && req.body.note.trim()
        ? req.body.note.trim().slice(0, 240)
        : 'Edited document content inline';

    const nextVersion = (doc.currentVersion || 1) + 1;
    if (!doc.versions || doc.versions.length === 0) {
      doc.versions = [
        {
          versionNumber: 1,
          gridFsFileId: doc.gridFsFileId,
          originalName: doc.originalName,
          mimeType: doc.mimeType,
          sizeBytes: doc.sizeBytes,
          uploadedBy: doc.ownerId,
          uploadedByEmail: req.user.email,
          note: 'Initial upload',
          createdAt: doc.createdAt,
        },
      ];
    }

    const gridFsFileId = await uploadBufferToGridFS({
      buffer,
      filename: `${doc.uuid}-v${nextVersion}-${doc.originalName}`,
      mimeType: doc.mimeType || 'text/plain',
      metadata: {
        docUuid: doc.uuid,
        version: nextVersion,
        editedBy: req.user._id.toString(),
      },
    });

    doc.currentVersion = nextVersion;
    doc.gridFsFileId = gridFsFileId;
    doc.sizeBytes = buffer.length;
    doc.versions.push({
      versionNumber: nextVersion,
      gridFsFileId,
      originalName: doc.originalName,
      mimeType: doc.mimeType || 'text/plain',
      sizeBytes: buffer.length,
      uploadedBy: req.user._id,
      uploadedByEmail: req.user.email,
      note,
      createdAt: new Date(),
    });

    await doc.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'UPDATE_DOCUMENT',
      document: doc,
      details: `Edited content inline as v${nextVersion}: ${note}`,
      ipAddress: getClientIp(req),
    });

    await notifyProjectStakeholders({
      actor: req.user,
      projectId: doc.projectId || null,
      extraUserIds: [doc.ownerId],
      type: 'DOCUMENT_PROGRESS',
      documentUuid: doc.uuid,
      title: `Document Edited: "${doc.originalName}" (v${nextVersion})`,
      message: `${req.user.name} (${req.user.email}, role: ${req.user.role}) edited "${doc.originalName}" inline as v${nextVersion}${note ? `: "${note}"` : '.'}`,
    });

    return res.status(200).json({
      currentVersion: doc.currentVersion,
      sizeBytes: doc.sizeBytes,
      originalName: doc.originalName,
    });
  } catch (err) {
    return next(err);
  }
});

// Upload a new document version (requires edit permission; Viewers strictly blocked)
router.post('/:uuid/versions', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const access = await resolveDocumentAccess(req.user, doc);
    if (!access.canEdit) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: 'Unauthorized version upload attempt',
        ipAddress: getClientIp(req),
      });
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        documentUuid: doc.uuid,
        ipAddress: getClientIp(req),
        baseType: 'PERMISSION_VIOLATION',
        details: `Unauthorized version upload attempt on "${doc.originalName}"`,
      });
      return res.status(403).json({ error: 'Edit permission is required to upload new versions.' });
    }

    const upload = getUploader().single('file');
    upload(req, res, async (uploadErr) => {
      if (uploadErr) return next(uploadErr);
      try {
        if (!req.file) {
          return res.status(400).json({ error: 'Please select a file for the new version.' });
        }

        const nextVersion = (doc.currentVersion || 1) + 1;
        const safeName = sanitizeFilename(req.file.originalname);
        const mimeType = req.file.mimetype || 'application/octet-stream';
        const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 240) : '';

        if (!doc.versions || doc.versions.length === 0) {
          doc.versions = [
            {
              versionNumber: 1,
              gridFsFileId: doc.gridFsFileId,
              originalName: doc.originalName,
              mimeType: doc.mimeType,
              sizeBytes: doc.sizeBytes,
              uploadedBy: doc.ownerId,
              uploadedByEmail: req.user.email,
              note: 'Initial upload',
              createdAt: doc.createdAt,
            },
          ];
        }

        const gridFsFileId = await uploadBufferToGridFS({
          buffer: req.file.buffer,
          filename: `${doc.uuid}-v${nextVersion}-${safeName}`,
          mimeType,
          metadata: {
            docUuid: doc.uuid,
            version: nextVersion,
            uploadedBy: req.user._id.toString(),
          },
        });

        doc.currentVersion = nextVersion;
        doc.gridFsFileId = gridFsFileId;
        doc.originalName = safeName;
        doc.mimeType = mimeType;
        doc.sizeBytes = req.file.size;
        doc.versions.push({
          versionNumber: nextVersion,
          gridFsFileId,
          originalName: safeName,
          mimeType,
          sizeBytes: req.file.size,
          uploadedBy: req.user._id,
          uploadedByEmail: req.user.email,
          note: note || `Version ${nextVersion}`,
          createdAt: new Date(),
        });

        await doc.save();

        await recordAudit({
          actorId: req.user._id,
          actorEmail: req.user.email,
          action: 'DOCUMENT_VERSION_UPLOAD',
          document: doc,
          details: `Uploaded v${nextVersion}${note ? `: ${note}` : ''}`,
          ipAddress: getClientIp(req),
        });

        await notifyProjectStakeholders({
          actor: req.user,
          projectId: doc.projectId || null,
          extraUserIds: [doc.ownerId],
          type: 'DOCUMENT_PROGRESS',
          documentUuid: doc.uuid,
          title: `Document Updated: "${doc.originalName}" (v${nextVersion})`,
          message: `${req.user.name} (${req.user.email}, role: ${req.user.role}) uploaded v${nextVersion} of "${doc.originalName}"${note ? ` (${note})` : '.'}`,
        });

        return res.status(201).json({
          currentVersion: doc.currentVersion,
          originalName: doc.originalName,
        });
      } catch (err) {
        return next(err);
      }
    });
  } catch (err) {
    return next(err);
  }
});

// Add collaboration comment (requires canComment; Viewers cannot edit/comment)
router.post('/:uuid/comments', requireAuth, async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const access = await resolveDocumentAccess(req.user, doc);
    if (!access.canComment) {
      return res.status(403).json({ error: 'Comment permission denied.' });
    }

    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 500) {
      return res.status(400).json({ error: 'Comment text must be between 1 and 500 characters.' });
    }

    doc.comments.push({
      authorId: req.user._id,
      authorName: req.user.name,
      authorEmail: req.user.email,
      text,
      createdAt: new Date(),
    });
    await doc.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'DOCUMENT_COMMENT',
      document: doc,
      details: text.slice(0, 120),
      ipAddress: getClientIp(req),
    });

    await notifyProjectStakeholders({
      actor: req.user,
      projectId: doc.projectId || null,
      extraUserIds: [doc.ownerId],
      type: 'DOCUMENT_COMMENT',
      documentUuid: doc.uuid,
      title: `New feedback on "${doc.originalName}"`,
      message: `${req.user.name} (${req.user.email}, role: ${req.user.role}) commented: "${text}"`,
    });

    return res.status(201).json({ comments: doc.comments.slice().reverse() });
  } catch (err) {
    return next(err);
  }
});

export default router;
