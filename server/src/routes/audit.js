import express from 'express';
import { AuditLog } from '../models/AuditLog.js';
import { requireAuth, requireAdmin, getClientIp } from '../middleware/auth.js';
import {
  findDocumentByUuid,
  findProjectByUuid,
  canManageDocument,
  canManageProject,
} from '../services/authzService.js';
import { verifyAuditChain, recordAudit } from '../services/auditService.js';

const router = express.Router();

// Read-only audit trail for a specific document (owner or admin only)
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
        details: 'Unauthorized attempt to read document audit trail',
        ipAddress: getClientIp(req),
      });
      return res
        .status(403)
        .json({ error: 'Only the document owner or an admin can inspect its audit log.' });
    }

    const [logs, verification] = await Promise.all([
      AuditLog.find({ documentUuid: doc.uuid }).sort({ sequence: -1 }).limit(200).lean(),
      verifyAuditChain(),
    ]);

    return res.status(200).json({
      document: { uuid: doc.uuid, originalName: doc.originalName },
      logs,
      verification,
    });
  } catch (err) {
    return next(err);
  }
});

// Read-only audit trail for a project (Admin or assigned Project Manager only)
router.get('/projects/:uuid', requireAuth, async (req, res, next) => {
  try {
    const project = await findProjectByUuid(req.params.uuid);
    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    if (!canManageProject(req.user, project)) {
      return res
        .status(403)
        .json({ error: 'Only Admin or an assigned Project Manager can view project audit logs.' });
    }

    const [logs, verification] = await Promise.all([
      AuditLog.find({ projectUuid: project.uuid }).sort({ sequence: -1 }).limit(200).lean(),
      verifyAuditChain(),
    ]);

    return res.status(200).json({
      project: { uuid: project.uuid, name: project.name },
      logs,
      verification,
    });
  } catch (err) {
    return next(err);
  }
});

// Read-only audit trail for documents the current user owns + their own actions
router.get('/my', requireAuth, async (req, res, next) => {
  try {
    const [logs, verification] = await Promise.all([
      AuditLog.find({
        $or: [
          { documentOwnerId: req.user._id },
          { actorId: req.user._id },
        ],
      })
        .sort({ sequence: -1 })
        .limit(200)
        .lean(),
      verifyAuditChain(),
    ]);

    return res.status(200).json({ logs, verification });
  } catch (err) {
    return next(err);
  }
});

// Admin-only full audit trail
router.get('/all', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const [logs, verification] = await Promise.all([
      AuditLog.find({}).sort({ sequence: -1 }).limit(500).lean(),
      verifyAuditChain(),
    ]);
    return res.status(200).json({ logs, verification });
  } catch (err) {
    return next(err);
  }
});

// Chain integrity verification endpoint (returns integrity status only)
router.get('/verify', requireAuth, async (_req, res, next) => {
  try {
    const verification = await verifyAuditChain();
    return res.status(200).json(verification);
  } catch (err) {
    return next(err);
  }
});

export default router;
