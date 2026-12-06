import express from 'express';
import mongoose from 'mongoose';
import { Project } from '../models/Project.js';
import { ProjectRequest } from '../models/ProjectRequest.js';
import { Document } from '../models/Document.js';
import { User } from '../models/User.js';
import { requireAuth, requireRoles, getClientIp } from '../middleware/auth.js';
import {
  findProjectByUuid,
  findDocumentByUuid,
  canManageProject,
  getProjectMemberRole,
} from '../services/authzService.js';
import { recordAudit } from '../services/auditService.js';
import { recordAccessViolationSecurityEvent } from '../services/securityEventService.js';
import { notifyUser } from '../services/notificationService.js';

const router = express.Router();
const VALID_WORK_STATUSES = new Set(['not_started', 'in_progress', 'submitted']);

function parseOptionalDate(raw) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return { ok: false, value: null };
  return { ok: true, value: parsed };
}

function formatWorkStatusLabel(status) {
  if (status === 'in_progress') return 'In Process';
  if (status === 'submitted') return 'Submitted';
  return 'Not Started';
}

function getCallerMembership(project, userId) {
  if (!project || !userId) return null;
  return project.members?.find((m) => String(m.userId?._id || m.userId) === String(userId)) || null;
}

// List projects visible to current user (Admin sees all; others see only assigned projects)
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const query =
      req.user.role === 'admin' ? {} : { 'members.userId': req.user._id };

    const projects = await Project.find(query)
      .sort({ createdAt: -1 })
      .populate('members.userId', 'name email role status')
      .populate('createdBy', 'name email')
      .lean();

    const projectIds = projects.map((p) => p._id);
    const docCounts = await Document.aggregate([
      { $match: { projectId: { $in: projectIds } } },
      { $group: { _id: '$projectId', count: { $sum: 1 } } },
    ]);
    const docCountMap = new Map(docCounts.map((d) => [String(d._id), d.count]));

    return res.status(200).json({
      projects: projects.map((p) => {
        const myMembership = getCallerMembership(p, req.user._id);
        return {
          id: p._id,
          uuid: p.uuid,
          name: p.name,
          description: p.description,
          status: p.status,
          deadline: p.deadline || null,
          createdAt: p.createdAt,
          myProjectRole: myMembership?.projectRole || null,
          myWorkStatus: myMembership?.workStatus || 'not_started',
          myDeadline: myMembership?.deadline || p.deadline || null,
          myAssignmentNote: myMembership?.assignmentNote || '',
          myStatusNote: myMembership?.statusNote || '',
          mySubmittedAt: myMembership?.submittedAt || null,
          documentCount: docCountMap.get(String(p._id)) || 0,
          memberCount: p.members.length,
          members: p.members
            .filter((m) => m.userId)
            .map((m) => ({
              userId: m.userId._id,
              name: m.userId.name,
              email: m.userId.email,
              accountRole: m.userId.role,
              status: m.userId.status,
              projectRole: m.projectRole,
              workStatus: m.workStatus || 'not_started',
              deadline: m.deadline || p.deadline || null,
              assignmentNote: m.assignmentNote || '',
              statusNote: m.statusNote || '',
              statusUpdatedAt: m.statusUpdatedAt || m.addedAt,
              submittedAt: m.submittedAt || null,
              addedAt: m.addedAt,
            })),
        };
      }),
    });
  } catch (err) {
    return next(err);
  }
});

// Admin creates a new project
router.post('/', requireAuth, requireRoles('admin'), async (req, res, next) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : '';
    const initialMembers = Array.isArray(req.body?.members) ? req.body.members : [];
    const deadlineCheck = parseOptionalDate(req.body?.deadline);

    if (name.length < 2 || name.length > 120) {
      return res.status(400).json({ error: 'Project name must be between 2 and 120 characters.' });
    }
    if (!deadlineCheck.ok) {
      return res.status(400).json({ error: 'Invalid project deadline date.' });
    }

    const members = [];
    const seen = new Set();
    for (const item of initialMembers) {
      if (!item?.userId || !mongoose.isValidObjectId(item.userId)) continue;
      if (!['manager', 'editor', 'viewer'].includes(item.projectRole)) continue;
      const uid = String(item.userId);
      if (seen.has(uid)) continue;
      seen.add(uid);
      members.push({
        userId: item.userId,
        projectRole: item.projectRole,
        deadline: deadlineCheck.value,
      });
    }

    const project = await Project.create({
      name,
      description,
      deadline: deadlineCheck.value,
      createdBy: req.user._id,
      members,
    });

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PROJECT_CREATED',
      projectUuid: project.uuid,
      details: `Created project "${project.name}"${deadlineCheck.value ? ` (deadline ${deadlineCheck.value.toISOString()})` : ''}`,
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({
      project: {
        id: project._id,
        uuid: project.uuid,
        name: project.name,
        description: project.description,
        status: project.status,
        deadline: project.deadline || null,
        createdAt: project.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// List project assignment requests (Admin sees all; non-admin sees their own outgoing requests)
router.get('/assignment-requests', requireAuth, async (req, res, next) => {
  try {
    const filter = req.user.role === 'admin' ? {} : { requesterId: req.user._id };
    const requests = await ProjectRequest.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    return res.status(200).json({
      requests: requests.map((r) => ({
        id: r._id,
        requesterId: r.requesterId,
        requesterEmail: r.requesterEmail,
        requesterName: r.requesterName,
        requesterRole: r.requesterRole,
        requestedProjectName: r.requestedProjectName,
        requestedRole: r.requestedRole,
        reason: r.reason || '',
        status: r.status,
        assignedProjectUuid: r.assignedProjectUuid || null,
        assignedProjectName: r.assignedProjectName || null,
        decisionNote: r.decisionNote || '',
        decidedAt: r.decidedAt || null,
        createdAt: r.createdAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// Non-admin users (User, Manager, Editor, Viewer) ask Admin to assign them a project
router.post('/request-assignment', requireAuth, async (req, res, next) => {
  try {
    const requestedProjectName =
      typeof req.body?.projectName === 'string' ? req.body.projectName.trim().slice(0, 120) : '';
    const requestedRole =
      typeof req.body?.requestedRole === 'string'
        ? req.body.requestedRole.trim().toLowerCase()
        : 'editor';
    const reason =
      typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';

    if (requestedProjectName.length < 2) {
      return res
        .status(400)
        .json({ error: 'Please enter the project name or task you want assigned (min 2 chars).' });
    }
    if (!['editor', 'viewer', 'manager'].includes(requestedRole)) {
      return res.status(400).json({ error: 'Requested role must be editor, viewer, or manager.' });
    }

    const existingPending = await ProjectRequest.findOne({
      requesterId: req.user._id,
      requestedProjectName,
      status: 'pending',
    });
    if (existingPending) {
      return res
        .status(409)
        .json({ error: 'You already have a pending request for this project name.' });
    }

    const created = await ProjectRequest.create({
      requesterId: req.user._id,
      requesterEmail: req.user.email,
      requesterName: req.user.name,
      requesterRole: req.user.role,
      requestedProjectName,
      requestedRole,
      reason,
    });

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PROJECT_ASSIGNMENT_REQUESTED',
      details: `Requested project "${requestedProjectName}" as ${requestedRole}${reason ? `: ${reason}` : ''}`,
      ipAddress: getClientIp(req),
    });

    const activeAdmins = await User.find({ role: 'admin', status: 'active' })
      .select('_id email')
      .lean();
    for (const adm of activeAdmins) {
      await notifyUser({
        userId: adm._id,
        email: adm.email,
        type: 'ACCESS_REQUEST',
        title: `Project request from ${req.user.name}: "${requestedProjectName}"`.slice(0, 140),
        message: `${req.user.name} (${req.user.email}, role: ${req.user.role}) asked to be assigned project "${requestedProjectName}" (${requestedRole} access).${
          reason ? ` Note: "${reason}"` : ''
        }`.slice(0, 500),
        senderId: req.user._id,
        senderEmail: req.user.email,
        senderName: req.user.name,
      });
    }

    return res.status(201).json({
      message: `Project assignment request "${requestedProjectName}" sent to Administrator.`,
      request: {
        id: created._id,
        requestedProjectName: created.requestedProjectName,
        requestedRole: created.requestedRole,
        reason: created.reason,
        status: created.status,
        createdAt: created.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// View project details, members, and project documents (Admin or assigned member only)
router.get('/:uuid', requireAuth, async (req, res, next) => {
  try {
    const project = await findProjectByUuid(req.params.uuid);
    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    const memberRole = getProjectMemberRole(project, req.user._id);
    if (req.user.role !== 'admin' && !memberRole) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ACCESS_DENIED',
        projectUuid: project.uuid,
        details: 'Unauthorized project access attempt',
        ipAddress: getClientIp(req),
      });
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        projectUuid: project.uuid,
        ipAddress: getClientIp(req),
        details: `Non-member attempted to access project ${project.uuid}`,
      });
      return res.status(403).json({ error: 'You are not assigned to this project.' });
    }

    await project.populate('members.userId', 'name email role status');

    const docs = await Document.find({ projectId: project._id })
      .sort({ updatedAt: -1 })
      .populate('ownerId', 'name email')
      .lean();

    const myMembership = getCallerMembership(project, req.user._id);

    return res.status(200).json({
      project: {
        id: project._id,
        uuid: project.uuid,
        name: project.name,
        description: project.description,
        status: project.status,
        deadline: project.deadline || null,
        createdAt: project.createdAt,
        canManage: canManageProject(req.user, project),
        myProjectRole: memberRole,
        myWorkStatus: myMembership?.workStatus || 'not_started',
        myDeadline: myMembership?.deadline || project.deadline || null,
        myAssignmentNote: myMembership?.assignmentNote || '',
        myStatusNote: myMembership?.statusNote || '',
        mySubmittedAt: myMembership?.submittedAt || null,
        members: project.members
          .filter((m) => m.userId)
          .map((m) => ({
            userId: m.userId._id,
            name: m.userId.name,
            email: m.userId.email,
            accountRole: m.userId.role,
            status: m.userId.status,
            projectRole: m.projectRole,
            workStatus: m.workStatus || 'not_started',
            deadline: m.deadline || project.deadline || null,
            assignmentNote: m.assignmentNote || '',
            statusNote: m.statusNote || '',
            statusUpdatedAt: m.statusUpdatedAt || m.addedAt,
            submittedAt: m.submittedAt || null,
            addedAt: m.addedAt,
          })),
      },
      documents: docs.map((d) => ({
        uuid: d.uuid,
        originalName: d.originalName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        folder: d.folder || '/',
        currentVersion: d.currentVersion || 1,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        owner: d.ownerId
          ? { name: d.ownerId.name, email: d.ownerId.email }
          : { name: 'Unknown', email: '' },
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// Edit project details (Admin or assigned Project Manager)
router.patch('/:uuid', requireAuth, async (req, res, next) => {
  try {
    const project = await findProjectByUuid(req.params.uuid);
    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    if (!canManageProject(req.user, project)) {
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        projectUuid: project.uuid,
        ipAddress: getClientIp(req),
        baseType: 'PERMISSION_VIOLATION',
        details: 'Unauthorized attempt to modify project details',
      });
      return res.status(403).json({ error: 'Only Admin or an assigned Manager can update this project.' });
    }

    if (typeof req.body?.name === 'string') {
      const name = req.body.name.trim();
      if (name.length < 2 || name.length > 120) {
        return res.status(400).json({ error: 'Project name must be between 2 and 120 characters.' });
      }
      project.name = name;
    }

    if (typeof req.body?.description === 'string') {
      project.description = req.body.description.trim().slice(0, 500);
    }

    if (req.body?.status === 'active' || req.body?.status === 'archived') {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Only Admin can archive or reactivate projects.' });
      }
      project.status = req.body.status;
    }

    if (req.body?.deadline !== undefined) {
      const deadlineCheck = parseOptionalDate(req.body.deadline);
      if (!deadlineCheck.ok) {
        return res.status(400).json({ error: 'Invalid deadline date.' });
      }
      project.deadline = deadlineCheck.value;
    }

    await project.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PROJECT_UPDATED',
      projectUuid: project.uuid,
      details: `Updated project "${project.name}" (${project.status})`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({
      project: {
        id: project._id,
        uuid: project.uuid,
        name: project.name,
        description: project.description,
        status: project.status,
        deadline: project.deadline || null,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Add or update project member role (Admin: manager/editor/viewer; Manager: editor/viewer only)
router.post('/:uuid/members', requireAuth, async (req, res, next) => {
  try {
    const project = await findProjectByUuid(req.params.uuid);
    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    if (!canManageProject(req.user, project)) {
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        projectUuid: project.uuid,
        ipAddress: getClientIp(req),
        baseType: 'PERMISSION_VIOLATION',
        details: 'Unauthorized attempt to manage project members',
      });
      return res.status(403).json({ error: 'Only Admin or an assigned Manager can manage members.' });
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const projectRole = req.body?.projectRole;
    const deadlineCheck = parseOptionalDate(req.body?.deadline);
    const assignmentNote =
      typeof req.body?.assignmentNote === 'string'
        ? req.body.assignmentNote.trim().slice(0, 500)
        : '';

    if (!email) {
      return res.status(400).json({ error: 'Member email is required.' });
    }
    if (!['manager', 'editor', 'viewer'].includes(projectRole)) {
      return res.status(400).json({ error: 'Project role must be manager, editor, or viewer.' });
    }
    if (!deadlineCheck.ok) {
      return res.status(400).json({ error: 'Invalid deadline date.' });
    }

    if (req.user.role !== 'admin' && projectRole === 'manager') {
      await recordAccessViolationSecurityEvent({
        actorId: req.user._id,
        actorEmail: req.user.email,
        projectUuid: project.uuid,
        ipAddress: getClientIp(req),
        baseType: 'ROLE_ESCALATION_ATTEMPT',
        details: 'Project Manager attempted to assign manager role',
      });
      return res
        .status(403)
        .json({ error: 'Managers can only assign Editor or Viewer access within their project.' });
    }

    const targetUser = await User.findOne({ email });
    if (!targetUser) {
      return res.status(404).json({ error: 'No user found with that email address.' });
    }

    const existing = project.members.find((m) => String(m.userId) === String(targetUser._id));
    if (existing) {
      existing.projectRole = projectRole;
      if (req.body?.deadline !== undefined) existing.deadline = deadlineCheck.value;
      if (assignmentNote) existing.assignmentNote = assignmentNote;
    } else {
      project.members.push({
        userId: targetUser._id,
        projectRole,
        workStatus: 'not_started',
        deadline: deadlineCheck.value || project.deadline || null,
        assignmentNote,
      });
    }

    await project.save();

    const effectiveDeadline =
      (existing ? existing.deadline : deadlineCheck.value || project.deadline) || null;

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PROJECT_MEMBER_UPDATED',
      projectUuid: project.uuid,
      targetUser,
      details: `Assigned ${targetUser.email} as ${projectRole} in project "${project.name}"${effectiveDeadline ? ` (deadline ${effectiveDeadline.toISOString()})` : ''}`,
      ipAddress: getClientIp(req),
    });

    await notifyUser({
      userId: targetUser._id,
      email: targetUser.email,
      type: 'PROJECT_ASSIGNED',
      title: `Assigned to project "${project.name}" (${projectRole})`.slice(0, 140),
      message: `${req.user.name} (${req.user.email}) assigned you to project "${project.name}" as ${projectRole}.${
        effectiveDeadline ? ` Deadline: ${effectiveDeadline.toISOString().slice(0, 16).replace('T', ' ')} UTC.` : ''
      }${assignmentNote ? ` Instructions: "${assignmentNote}"` : ''}`.slice(0, 500),
      projectUuid: project.uuid,
      senderId: req.user._id,
      senderEmail: req.user.email,
      senderName: req.user.name,
    });

    return res.status(200).json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// Assigned member (User, Editor, Viewer, Manager) updates their project deliverable status & notifies Admin/Manager
router.patch('/:uuid/my-status', requireAuth, async (req, res, next) => {
  try {
    const project = await findProjectByUuid(req.params.uuid);
    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    const membership = project.members.find((m) => String(m.userId) === String(req.user._id));
    if (!membership && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You are not assigned to this project.' });
    }

    const workStatus =
      typeof req.body?.workStatus === 'string' ? req.body.workStatus.trim() : '';
    const statusNote =
      typeof req.body?.statusNote === 'string' ? req.body.statusNote.trim().slice(0, 500) : '';

    if (!VALID_WORK_STATUSES.has(workStatus)) {
      return res
        .status(400)
        .json({ error: 'Status must be not_started, in_progress, or submitted.' });
    }

    if (membership) {
      membership.workStatus = workStatus;
      membership.statusNote = statusNote;
      membership.statusUpdatedAt = new Date();
      membership.submittedAt = workStatus === 'submitted' ? new Date() : null;
      await project.save();
    }

    const label = formatWorkStatusLabel(workStatus);
    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PROJECT_STATUS_UPDATED',
      projectUuid: project.uuid,
      details: `Updated project "${project.name}" work status to ${label}${statusNote ? `: ${statusNote}` : ''}`,
      ipAddress: getClientIp(req),
    });

    // Notify all active Admins + Project Managers assigned to this project (saved in Notification History)
    const managerIds = project.members
      .filter((m) => m.projectRole === 'manager')
      .map((m) => m.userId);
    const recipients = await User.find({
      status: 'active',
      $or: [
        { role: 'admin' },
        { _id: { $in: managerIds } },
        ...(project.createdBy ? [{ _id: project.createdBy }] : []),
      ],
    })
      .select('_id email')
      .lean();

    const seen = new Set();
    for (const r of recipients) {
      const rid = String(r._id);
      if (seen.has(rid) || rid === String(req.user._id)) continue;
      seen.add(rid);
      await notifyUser({
        userId: r._id,
        email: r.email,
        type: 'PROJECT_STATUS_UPDATED',
        title: `Project "${project.name}": ${label}`.slice(0, 140),
        message: `${req.user.name} (${req.user.email}) updated project "${project.name}" status to ${label}.${
          statusNote ? ` Note: "${statusNote}"` : ''
        }`.slice(0, 500),
        projectUuid: project.uuid,
        senderId: req.user._id,
        senderEmail: req.user.email,
        senderName: req.user.name,
      });
    }

    return res.status(200).json({
      workStatus,
      label,
      statusNote,
      submittedAt: membership?.submittedAt || null,
    });
  } catch (err) {
    return next(err);
  }
});

// Remove a member from a project
router.delete('/:uuid/members/:userId', requireAuth, async (req, res, next) => {
  try {
    const project = await findProjectByUuid(req.params.uuid);
    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    if (!canManageProject(req.user, project)) {
      return res.status(403).json({ error: 'Only Admin or an assigned Manager can remove members.' });
    }

    if (!mongoose.isValidObjectId(req.params.userId)) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const member = project.members.find((m) => String(m.userId) === req.params.userId);
    if (!member) {
      return res.status(404).json({ error: 'Member is not in this project.' });
    }

    if (req.user.role !== 'admin' && member.projectRole === 'manager') {
      return res.status(403).json({ error: 'Only Admin can remove a Project Manager.' });
    }

    project.members = project.members.filter((m) => String(m.userId) !== req.params.userId);
    await project.save();

    const targetUser = await User.findById(req.params.userId).select('email').lean();
    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PROJECT_MEMBER_UPDATED',
      projectUuid: project.uuid,
      targetUser: targetUser || null,
      details: `Removed member from project "${project.name}"`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({ removed: true });
  } catch (err) {
    return next(err);
  }
});

// Manage project-level granular document permissions (Admin or assigned Project Manager)
router.put('/:uuid/documents/:docUuid/permissions', requireAuth, async (req, res, next) => {
  try {
    const project = await findProjectByUuid(req.params.uuid);
    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    if (!canManageProject(req.user, project)) {
      return res.status(403).json({ error: 'Only Admin or an assigned Manager can configure permissions.' });
    }

    const doc = await findDocumentByUuid(req.params.docUuid);
    if (!doc || !doc.projectId || !doc.projectId.equals(project._id)) {
      return res.status(404).json({ error: 'Document not found in this project.' });
    }

    const { userId, view, upload, edit, download, share, delete: canDel } = req.body || {};
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ error: 'Valid userId is required.' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const entry = {
      userId: targetUser._id,
      view: Boolean(view),
      upload: Boolean(upload),
      edit: Boolean(edit),
      download: Boolean(download),
      share: Boolean(share),
      delete: Boolean(canDel),
    };

    const idx = doc.permissionOverrides.findIndex(
      (p) => String(p.userId) === String(targetUser._id)
    );
    if (idx >= 0) {
      doc.permissionOverrides[idx] = entry;
    } else {
      doc.permissionOverrides.push(entry);
    }

    await doc.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PERMISSION_UPDATED',
      document: doc,
      projectUuid: project.uuid,
      targetUser,
      details: `Updated granular permissions for ${targetUser.email}`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({ permissions: entry });
  } catch (err) {
    return next(err);
  }
});

export default router;
