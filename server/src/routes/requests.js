import crypto from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import { AccessRequest } from '../models/AccessRequest.js';
import { Document } from '../models/Document.js';
import { DocumentShare } from '../models/DocumentShare.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { getSystemConfig } from '../models/SystemConfig.js';
import { requireAuth, getClientIp } from '../middleware/auth.js';
import {
  isValidUuid,
  findDocumentByUuid,
  canManageDocument,
} from '../services/authzService.js';
import { recordAudit } from '../services/auditService.js';
import { notifyUser } from '../services/notificationService.js';

const router = express.Router();

// Submit an access request by Document UUID without leaking document existence/metadata (G1)
router.post('/', requireAuth, async (req, res, next) => {
  try {
    const documentUuid =
      typeof req.body?.documentUuid === 'string' ? req.body.documentUuid.trim() : '';
    const requestedPermission = req.body?.requestedPermission || 'view';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';

    if (!isValidUuid(documentUuid)) {
      return res.status(400).json({ error: 'Please provide a valid Document UUID.' });
    }
    if (!['view', 'download', 'edit'].includes(requestedPermission)) {
      return res
        .status(400)
        .json({ error: "Requested permission must be 'view', 'download', or 'edit'." });
    }

    const sysConfig = await getSystemConfig();
    if (sysConfig.requireAccessRequestReason && reason.length < 3) {
      return res.status(400).json({
        error: 'Administrator policy requires a brief reason (min 3 chars) for access requests.',
      });
    }

    const uniformResponse = {
      message: 'If the document exists, your access request has been sent to its owner.',
    };

    const doc = await findDocumentByUuid(documentUuid);
    if (!doc || doc.ownerId.equals(req.user._id)) {
      return res.status(202).json(uniformResponse);
    }

    const existingPending = await AccessRequest.findOne({
      documentId: doc._id,
      requesterId: req.user._id,
      status: 'pending',
    });

    if (!existingPending) {
      await AccessRequest.create({
        documentId: doc._id,
        documentUuid: doc.uuid,
        projectId: doc.projectId || null,
        ownerId: doc.ownerId,
        requesterId: req.user._id,
        requestedPermission,
        reason,
      });

      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_REQUEST',
        document: doc,
        permission: requestedPermission,
        details: reason || null,
        ipAddress: getClientIp(req),
      });

      const owner = await User.findById(doc.ownerId).select('email').lean();
      await notifyUser({
        userId: doc.ownerId,
        email: owner?.email || null,
        type: 'ACCESS_REQUEST',
        title: `New access request (${requestedPermission})`,
        message: `${req.user.email} requested ${requestedPermission} access to "${doc.originalName}".`,
        documentUuid: doc.uuid,
      });
    }

    return res.status(202).json(uniformResponse);
  } catch (err) {
    return next(err);
  }
});

// List incoming requests (Owner, Admin, or Project Manager) and outgoing requests
router.get('/', requireAuth, async (req, res, next) => {
  try {
    let incomingFilter = { ownerId: req.user._id };

    if (req.user.role === 'admin') {
      incomingFilter = {};
    } else if (req.user.role === 'manager') {
      const managedProjects = await Project.find({
        members: { $elemMatch: { userId: req.user._id, projectRole: 'manager' } },
      })
        .select('_id')
        .lean();
      const projectIds = managedProjects.map((p) => p._id);
      incomingFilter =
        projectIds.length > 0
          ? { $or: [{ ownerId: req.user._id }, { projectId: { $in: projectIds } }] }
          : { ownerId: req.user._id };
    }

    const [incoming, outgoing] = await Promise.all([
      AccessRequest.find(incomingFilter)
        .sort({ createdAt: -1 })
        .limit(150)
        .populate('documentId', 'uuid originalName')
        .populate('projectId', 'uuid name')
        .populate('requesterId', 'name email role')
        .lean(),
      AccessRequest.find({ requesterId: req.user._id })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
    ]);

    return res.status(200).json({
      incoming: incoming
        .filter((r) => r.documentId)
        .map((r) => ({
          id: r._id,
          documentUuid: r.documentUuid,
          documentName: r.documentId.originalName,
          projectName: r.projectId?.name || null,
          requestedPermission: r.requestedPermission,
          reason: r.reason,
          status: r.status,
          createdAt: r.createdAt,
          decidedAt: r.decidedAt,
          requester: r.requesterId
            ? {
                name: r.requesterId.name,
                email: r.requesterId.email,
                role: r.requesterId.role,
              }
            : null,
        })),
      outgoing: outgoing.map((r) => ({
        id: r._id,
        documentUuid: r.documentUuid,
        requestedPermission: r.requestedPermission,
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt,
        decidedAt: r.decidedAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// Approve or deny an access request (Owner, Admin, or assigned Project Manager - G4)
router.post('/:requestId/decide', requireAuth, async (req, res, next) => {
  try {
    const { requestId } = req.params;
    const decision = req.body?.decision;
    const overridePermission = req.body?.permission;

    if (!mongoose.isValidObjectId(requestId)) {
      return res.status(404).json({ error: 'Access request not found.' });
    }
    if (decision !== 'approve' && decision !== 'deny') {
      return res.status(400).json({ error: "Decision must be 'approve' or 'deny'." });
    }

    const accessReq = await AccessRequest.findById(requestId).populate(
      'requesterId',
      'name email'
    );
    if (!accessReq) {
      return res.status(404).json({ error: 'Access request not found.' });
    }

    const doc = await Document.findById(accessReq.documentId);
    if (!doc) {
      return res.status(404).json({ error: 'Document no longer exists.' });
    }

    const project = doc.projectId ? await Project.findById(doc.projectId).lean() : null;
    if (!canManageDocument(req.user, doc, project)) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        document: doc,
        details: 'Unauthorized attempt to decide access request',
        ipAddress: getClientIp(req),
      });
      return res
        .status(403)
        .json({ error: 'Only the document owner, project manager, or admin can decide requests.' });
    }

    if (accessReq.status !== 'pending') {
      return res.status(400).json({ error: `Request has already been ${accessReq.status}.` });
    }

    accessReq.status = decision === 'approve' ? 'approved' : 'denied';
    accessReq.decidedBy = req.user._id;
    accessReq.decidedAt = new Date();
    await accessReq.save();

    if (decision === 'approve') {
      const targetPerm = ['view', 'download', 'edit'].includes(overridePermission)
        ? overridePermission
        : accessReq.requestedPermission;

      if (targetPerm === 'edit') {
        const idx = doc.permissionOverrides.findIndex(
          (p) => String(p.userId) === String(accessReq.requesterId._id)
        );
        const entry = {
          userId: accessReq.requesterId._id,
          view: true,
          upload: false,
          edit: true,
          download: true,
          share: false,
          delete: false,
        };
        if (idx >= 0) doc.permissionOverrides[idx] = entry;
        else doc.permissionOverrides.push(entry);
        await doc.save();
      } else {
        let share = await DocumentShare.findOne({
          documentId: doc._id,
          sharedWithUserId: accessReq.requesterId._id,
          revokedAt: null,
        });

        if (share) {
          share.permission = targetPerm;
          share.shareToken = crypto.randomBytes(32).toString('hex');
          await share.save();
        } else {
          share = await DocumentShare.create({
            documentId: doc._id,
            ownerId: doc.ownerId,
            sharedWithUserId: accessReq.requesterId._id,
            permission: targetPerm,
          });
        }
      }

      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_APPROVED',
        document: doc,
        projectUuid: project?.uuid || null,
        targetUser: accessReq.requesterId,
        permission: targetPerm,
        ipAddress: getClientIp(req),
      });

      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'SHARE',
        document: doc,
        projectUuid: project?.uuid || null,
        targetUser: accessReq.requesterId,
        permission: targetPerm === 'edit' ? 'download' : targetPerm,
        details: 'Granted via access request approval',
        ipAddress: getClientIp(req),
      });

      await notifyUser({
        userId: accessReq.requesterId._id,
        email: accessReq.requesterId.email,
        type: 'REQUEST_DECIDED',
        title: `Access request approved (${targetPerm})`,
        message: `Your request for "${doc.originalName}" was approved with ${targetPerm} access.`,
        documentUuid: doc.uuid,
      });
    } else {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED_REQUEST',
        document: doc,
        projectUuid: project?.uuid || null,
        targetUser: accessReq.requesterId,
        permission: accessReq.requestedPermission,
        ipAddress: getClientIp(req),
      });

      await notifyUser({
        userId: accessReq.requesterId._id,
        email: accessReq.requesterId.email,
        type: 'REQUEST_DECIDED',
        title: 'Access request denied',
        message: `Your access request for document ${doc.uuid} was denied.`,
        documentUuid: doc.uuid,
      });
    }

    return res.status(200).json({ status: accessReq.status, id: accessReq._id });
  } catch (err) {
    return next(err);
  }
});

export default router;
