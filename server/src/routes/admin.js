import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Document } from '../models/Document.js';
import { DocumentShare } from '../models/DocumentShare.js';
import { AuditLog } from '../models/AuditLog.js';
import { Project } from '../models/Project.js';
import { ProjectRequest } from '../models/ProjectRequest.js';
import { AccessRequest } from '../models/AccessRequest.js';
import { Notification } from '../models/Notification.js';
import { SecurityEvent } from '../models/SecurityEvent.js';
import { AdminInvite } from '../models/AdminInvite.js';
import { SystemConfig, getSystemConfig } from '../models/SystemConfig.js';
import { requireAuth, requireAdmin, getClientIp } from '../middleware/auth.js';
import { findDocumentByUuid } from '../services/authzService.js';
import { deleteFromGridFS } from '../services/storageService.js';
import { verifyAuditChain, recordAudit } from '../services/auditService.js';
import { notifyUser, sendDirectEmail } from '../services/notificationService.js';

const router = express.Router();
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_ROLES = new Set(['user', 'viewer', 'editor', 'manager', 'admin']);
const ALLOWED_STATUSES = new Set(['active', 'suspended', 'deactivated']);

router.use(requireAuth, requireAdmin);

function getAppBaseUrl(req) {
  const configured = process.env.APP_BASE_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  const host = req.get('host');
  return host ? `${req.protocol}://${host}` : '';
}

function hashInviteCode(code) {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

async function syncUserProjectAssignments(user, projectAssignments) {
  if (!Array.isArray(projectAssignments)) return;
  const targetRole =
    user.role === 'manager' ? 'manager' : user.role === 'viewer' ? 'viewer' : 'editor';

  const selectedUuids = new Set(projectAssignments.filter((u) => typeof u === 'string'));
  const allProjects = await Project.find({});

  for (const proj of allProjects) {
    const idx = proj.members.findIndex((m) => String(m.userId) === String(user._id));
    if (selectedUuids.has(proj.uuid)) {
      if (idx === -1) {
        proj.members.push({
          userId: user._id,
          projectRole: targetRole,
          workStatus: 'not_started',
          deadline: proj.deadline || null,
        });
        await proj.save();
        await notifyUser({
          userId: user._id,
          email: user.email,
          type: 'PROJECT_ASSIGNED',
          title: `Assigned to project "${proj.name}" (${targetRole})`.slice(0, 140),
          message: `An administrator assigned you to project "${proj.name}" as ${targetRole}.${
            proj.deadline ? ` Deadline: ${proj.deadline.toISOString().slice(0, 16).replace('T', ' ')} UTC.` : ''
          }`.slice(0, 500),
          projectUuid: proj.uuid,
        });
      }
    } else if (idx >= 0) {
      proj.members.splice(idx, 1);
      await proj.save();
    }
  }
}

router.get('/overview', async (_req, res, next) => {
  try {
    const now = new Date();

    const [
      users,
      docs,
      projects,
      activeSharesAgg,
      docCountsAgg,
      deniedCount,
      recentSecurityEvents,
      recentActivity,
      verification,
    ] = await Promise.all([
      User.find({}).sort({ createdAt: -1 }).select('name email role status createdAt').lean(),
      Document.find({})
        .sort({ createdAt: -1 })
        .populate('ownerId', 'name email')
        .populate('projectId', 'uuid name')
        .lean(),
      Project.find({}).sort({ createdAt: -1 }).lean(),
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
      SecurityEvent.find({}).sort({ timestamp: -1 }).limit(10).lean(),
      AuditLog.find({}).sort({ sequence: -1 }).limit(12).lean(),
      verifyAuditChain(),
    ]);

    const shareCountMap = new Map(activeSharesAgg.map((s) => [String(s._id), s.count]));
    const docCountMap = new Map(docCountsAgg.map((d) => [String(d._id), d.count]));
    const totalActiveShares = activeSharesAgg.reduce((sum, s) => sum + s.count, 0);

    const activeUsers = users.filter((u) => (u.status || 'active') === 'active').length;
    const suspendedUsers = users.filter((u) => u.status === 'suspended').length;
    const deactivatedUsers = users.filter((u) => u.status === 'deactivated').length;

    const userProjectMap = new Map();
    for (const proj of projects) {
      for (const m of proj.members || []) {
        const uid = String(m.userId);
        if (!userProjectMap.has(uid)) userProjectMap.set(uid, []);
        userProjectMap.get(uid).push({
          uuid: proj.uuid,
          name: proj.name,
          projectRole: m.projectRole,
        });
      }
    }

    return res.status(200).json({
      stats: {
        totalUsers: users.length,
        activeUsers,
        suspendedUsers,
        deactivatedUsers,
        totalProjects: projects.length,
        totalDocuments: docs.length,
        activeShares: totalActiveShares,
        deniedAttempts: deniedCount,
        unreviewedSecurityEvents: recentSecurityEvents.filter((e) => !e.reviewed).length,
      },
      verification,
      recentSecurityEvents,
      recentActivity,
      users: users.map((u) => ({
        id: u._id,
        name: u.name,
        email: u.email,
        role: u.role,
        status: u.status || 'active',
        createdAt: u.createdAt,
        documentCount: docCountMap.get(String(u._id)) || 0,
        assignedProjects: userProjectMap.get(String(u._id)) || [],
      })),
      documents: docs.map((d) => ({
        uuid: d.uuid,
        originalName: d.originalName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        folder: d.folder || '/',
        currentVersion: d.currentVersion || 1,
        createdAt: d.createdAt,
        project: d.projectId ? { uuid: d.projectId.uuid, name: d.projectId.name } : null,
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

// Paginated, searchable, filterable Users Management list
router.get('/users', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const role = typeof req.query.role === 'string' ? req.query.role.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || '10'), 10) || 10));

    const filter = {};
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: regex }, { email: regex }];
    }
    if (role && ALLOWED_ROLES.has(role)) {
      filter.role = role;
    }
    if (status && ALLOWED_STATUSES.has(status)) {
      filter.status = status;
    }

    const projects = await Project.find({}).select('uuid name deadline members').lean();
    const docCountsAgg = await Document.aggregate([
      { $group: { _id: '$ownerId', count: { $sum: 1 } } },
    ]);

    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select('name email role status createdAt')
        .lean(),
    ]);

    const docCountMap = new Map(docCountsAgg.map((d) => [String(d._id), d.count]));
    const userProjectMap = new Map();
    for (const proj of projects) {
      for (const m of proj.members || []) {
        const uid = String(m.userId);
        if (!userProjectMap.has(uid)) userProjectMap.set(uid, []);
        userProjectMap.get(uid).push({
          uuid: proj.uuid,
          name: proj.name,
          projectRole: m.projectRole,
          workStatus: m.workStatus || 'not_started',
          deadline: m.deadline || proj.deadline || null,
          statusNote: m.statusNote || '',
        });
      }
    }

    return res.status(200).json({
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      users: users.map((u) => ({
        id: u._id,
        name: u.name,
        email: u.email,
        role: u.role,
        status: u.status || 'active',
        createdAt: u.createdAt,
        documentCount: docCountMap.get(String(u._id)) || 0,
        assignedProjects: userProjectMap.get(String(u._id)) || [],
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// Admin directly assigns a specific project + role + deadline + instructions from the Users page
router.post('/users/:userId/assign-project', async (req, res, next) => {
  try {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const projectUuid =
      typeof req.body?.projectUuid === 'string' ? req.body.projectUuid.trim() : '';
    const projectRole =
      typeof req.body?.projectRole === 'string' ? req.body.projectRole.trim().toLowerCase() : 'editor';
    const assignmentNote =
      typeof req.body?.assignmentNote === 'string'
        ? req.body.assignmentNote.trim().slice(0, 500)
        : '';

    let deadline = null;
    if (req.body?.deadline) {
      const parsed = new Date(req.body.deadline);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({ error: 'Invalid deadline date.' });
      }
      deadline = parsed;
    }

    if (!['manager', 'editor', 'viewer'].includes(projectRole)) {
      return res.status(400).json({ error: 'Project role must be manager, editor, or viewer.' });
    }

    const project = await Project.findOne({ uuid: projectUuid });
    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    const existing = project.members.find((m) => String(m.userId) === String(targetUser._id));
    if (existing) {
      existing.projectRole = projectRole;
      if (req.body?.deadline !== undefined) existing.deadline = deadline;
      if (assignmentNote) existing.assignmentNote = assignmentNote;
    } else {
      project.members.push({
        userId: targetUser._id,
        projectRole,
        workStatus: 'not_started',
        deadline: deadline || project.deadline || null,
        assignmentNote,
      });
    }

    await project.save();

    const effectiveDeadline =
      (existing ? existing.deadline : deadline || project.deadline) || null;

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PROJECT_MEMBER_UPDATED',
      projectUuid: project.uuid,
      targetUser,
      details: `Assigned ${targetUser.email} as ${projectRole} on "${project.name}"${effectiveDeadline ? ` (deadline ${effectiveDeadline.toISOString()})` : ''}`,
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

    return res.status(200).json({
      message: `Assigned ${targetUser.email} to "${project.name}" as ${projectRole}.`,
    });
  } catch (err) {
    return next(err);
  }
});

// Admin creates a new user (with direct password or secure invitation setup token)
router.post('/users', async (req, res, next) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const role = typeof req.body?.role === 'string' ? req.body.role.trim().toLowerCase() : 'viewer';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const sendInvite = Boolean(req.body?.sendInvite) || !password;
    const projectUuids = Array.isArray(req.body?.projectUuids) ? req.body.projectUuids : [];

    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
    }
    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'Please provide a valid corporate email address.' });
    }
    if (!ALLOWED_ROLES.has(role)) {
      return res.status(400).json({ error: 'Role must be admin, manager, editor, viewer, or user.' });
    }
    if (!sendInvite && (password.length < 8 || password.length > 128)) {
      return res
        .status(400)
        .json({ error: 'Password must be between 8 and 128 characters (or choose invitation link).' });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: 'A user with this email already exists.' });
    }

    const rawSecret = sendInvite ? crypto.randomBytes(32).toString('hex') : password;
    const passwordHash = await bcrypt.hash(rawSecret, 12);
    const inviteToken = sendInvite ? crypto.randomBytes(32).toString('hex') : null;
    const inviteExpiresAt = sendInvite ? new Date(Date.now() + 48 * 60 * 60 * 1000) : null;

    const created = await User.create({
      name,
      email,
      passwordHash,
      role,
      status: 'active',
      inviteToken,
      inviteExpiresAt,
    });

    await syncUserProjectAssignments(created, projectUuids);

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'USER_CREATED',
      targetUser: created,
      details: `Admin created ${created.email} with role ${role}${sendInvite ? ' (invite link)' : ''}`,
      ipAddress: getClientIp(req),
    });

    const invitePath = inviteToken ? `/setup-password?token=${inviteToken}` : null;
    const baseUrl = getAppBaseUrl(req);
    const fullInviteUrl = invitePath && baseUrl ? `${baseUrl}${invitePath}` : invitePath;

    const notif = await notifyUser({
      userId: created._id,
      email: created.email,
      type: 'WELCOME',
      title: `Your TrustVault ${role.toUpperCase()} account is ready`,
      message: fullInviteUrl
        ? `An administrator created your TrustVault account (${role}). Set your password via: ${fullInviteUrl}`
        : `An administrator created your TrustVault account with the "${role}" role.`,
    });

    return res.status(201).json({
      message: `User ${created.email} created successfully.`,
      invitePath,
      emailStatus: notif.emailStatus,
      user: {
        id: created._id,
        name: created.name,
        email: created.email,
        role: created.role,
        status: created.status,
        createdAt: created.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/users/:userId', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.userId)) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const target = await User.findById(req.params.userId).select('name email role status createdAt').lean();
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const [projects, logs] = await Promise.all([
      Project.find({ 'members.userId': target._id }).select('uuid name members status').lean(),
      AuditLog.find({ actorId: target._id }).sort({ sequence: -1 }).limit(30).lean(),
    ]);

    return res.status(200).json({
      user: {
        id: target._id,
        name: target.name,
        email: target.email,
        role: target.role,
        status: target.status || 'active',
        createdAt: target.createdAt,
        assignedProjects: projects.map((p) => {
          const membership = p.members.find((m) => String(m.userId) === String(target._id));
          return {
            uuid: p.uuid,
            name: p.name,
            status: p.status,
            projectRole: membership?.projectRole || 'viewer',
            workStatus: membership?.workStatus || 'not_started',
            deadline: membership?.deadline || p.deadline || null,
            statusNote: membership?.statusNote || '',
          };
        }),
      },
      recentActivity: logs,
    });
  } catch (err) {
    return next(err);
  }
});

// Edit user profile, role, status, and project assignments
router.patch('/users/:userId', async (req, res, next) => {
  try {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const { name, email, role, status, projectUuids } = req.body || {};

    if (typeof name === 'string') {
      const cleaned = name.trim();
      if (cleaned.length < 2 || cleaned.length > 80) {
        return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
      }
      targetUser.name = cleaned;
    }

    if (typeof email === 'string') {
      const cleanedEmail = email.trim().toLowerCase();
      if (!EMAIL_REGEX.test(cleanedEmail)) {
        return res.status(400).json({ error: 'Invalid email address.' });
      }
      if (cleanedEmail !== targetUser.email) {
        const dup = await User.findOne({ email: cleanedEmail });
        if (dup) return res.status(409).json({ error: 'Email is already in use.' });
        targetUser.email = cleanedEmail;
      }
    }

    const prevRole = targetUser.role;
    if (typeof role === 'string') {
      if (!ALLOWED_ROLES.has(role)) {
        return res.status(400).json({ error: 'Invalid role.' });
      }
      if (req.user._id.equals(userId) && role !== 'admin') {
        return res.status(400).json({ error: 'You cannot demote your own admin account.' });
      }
      targetUser.role = role;
    }

    const prevStatus = targetUser.status || 'active';
    if (typeof status === 'string') {
      if (!ALLOWED_STATUSES.has(status)) {
        return res.status(400).json({ error: 'Status must be active, suspended, or deactivated.' });
      }
      if (req.user._id.equals(userId) && status !== 'active') {
        return res.status(400).json({ error: 'You cannot suspend or deactivate your own account.' });
      }
      targetUser.status = status;
    }

    await targetUser.save();

    if (Array.isArray(projectUuids)) {
      await syncUserProjectAssignments(targetUser, projectUuids);
    }

    if (prevRole !== targetUser.role) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'ROLE_CHANGE',
        targetUser,
        details: `Role changed from ${prevRole} to ${targetUser.role}`,
        ipAddress: getClientIp(req),
      });
    }

    if (prevStatus !== targetUser.status) {
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'USER_STATUS_CHANGE',
        targetUser,
        details: `Account status changed from ${prevStatus} to ${targetUser.status}`,
        ipAddress: getClientIp(req),
      });
    }

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'USER_UPDATED',
      targetUser,
      details: `Admin updated profile/assignments for ${targetUser.email}`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({
      user: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        status: targetUser.status,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Admin permanently deletes a user account (self-deletion blocked; preserves append-only AuditLogs)
router.delete('/users/:userId', async (req, res, next) => {
  try {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (req.user._id.equals(userId)) {
      return res.status(400).json({ error: 'You cannot delete your own active admin account.' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    // Delete GridFS blobs for documents solely owned by the deleted user
    const ownedDocs = await Document.find({ ownerId: targetUser._id });
    for (const doc of ownedDocs) {
      const fileIds = new Set([String(doc.gridFsFileId)]);
      for (const v of doc.versions || []) {
        fileIds.add(String(v.gridFsFileId));
      }
      for (const idStr of fileIds) {
        try {
          const idObj =
            doc.versions?.find((v) => String(v.gridFsFileId) === idStr)?.gridFsFileId ||
            doc.gridFsFileId;
          await deleteFromGridFS(idObj);
        } catch {
          // Ignore missing GridFS chunks
        }
      }
      await DocumentShare.deleteMany({ documentId: doc._id });
      await Document.deleteOne({ _id: doc._id });
    }

    await Promise.all([
      Project.updateMany(
        { 'members.userId': targetUser._id },
        { $pull: { members: { userId: targetUser._id } } }
      ),
      Document.updateMany(
        { 'permissionOverrides.userId': targetUser._id },
        { $pull: { permissionOverrides: { userId: targetUser._id } } }
      ),
      DocumentShare.deleteMany({
        $or: [{ sharedWithUserId: targetUser._id }, { ownerId: targetUser._id }],
      }),
      AccessRequest.deleteMany({
        $or: [{ requesterId: targetUser._id }, { ownerId: targetUser._id }],
      }),
      ProjectRequest.deleteMany({ requesterId: targetUser._id }),
      Notification.deleteMany({ userId: targetUser._id }),
      AdminInvite.deleteMany({ email: targetUser.email }),
    ]);

    await User.deleteOne({ _id: targetUser._id });

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'USER_DELETED',
      details: `Admin deleted user account ${targetUser.email} (role: ${targetUser.role})`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({ deleted: true, email: targetUser.email });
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
      return res.status(400).json({ error: 'Role must be user, viewer, editor, manager, or admin.' });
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
        status: targetUser.status || 'active',
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/users/:userId/status', async (req, res, next) => {
  try {
    const { userId } = req.params;
    const status = req.body?.status;

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (!ALLOWED_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Status must be active, suspended, or deactivated.' });
    }
    if (req.user._id.equals(userId)) {
      return res.status(400).json({ error: 'You cannot suspend or deactivate your own account.' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const previousStatus = targetUser.status || 'active';
    targetUser.status = status;
    await targetUser.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'USER_STATUS_CHANGE',
      targetUser,
      details: `Account status changed from ${previousStatus} to ${status}`,
      ipAddress: getClientIp(req),
    });

    await notifyUser({
      userId: targetUser._id,
      email: targetUser.email,
      type: 'ROLE_CHANGED',
      title: `Account status changed to ${status.toUpperCase()}`,
      message: `An administrator (${req.user.email}) changed your account status to "${status}".`,
    });

    return res.status(200).json({
      user: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        status: targetUser.status,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Admin permanently deletes a user account (self-deletion blocked; preserves append-only AuditLogs)
router.delete('/users/:userId', async (req, res, next) => {
  try {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (req.user._id.equals(userId)) {
      return res.status(400).json({ error: 'You cannot delete your own active admin account.' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    // Delete GridFS blobs for documents solely owned by the deleted user
    const ownedDocs = await Document.find({ ownerId: targetUser._id });
    for (const doc of ownedDocs) {
      const fileIds = new Set([String(doc.gridFsFileId)]);
      for (const v of doc.versions || []) {
        fileIds.add(String(v.gridFsFileId));
      }
      for (const idStr of fileIds) {
        try {
          const idObj =
            doc.versions?.find((v) => String(v.gridFsFileId) === idStr)?.gridFsFileId ||
            doc.gridFsFileId;
          await deleteFromGridFS(idObj);
        } catch {
          // Ignore missing GridFS chunks
        }
      }
      await DocumentShare.deleteMany({ documentId: doc._id });
      await Document.deleteOne({ _id: doc._id });
    }

    await Promise.all([
      Project.updateMany(
        { 'members.userId': targetUser._id },
        { $pull: { members: { userId: targetUser._id } } }
      ),
      Document.updateMany(
        { 'permissionOverrides.userId': targetUser._id },
        { $pull: { permissionOverrides: { userId: targetUser._id } } }
      ),
      DocumentShare.deleteMany({
        $or: [{ sharedWithUserId: targetUser._id }, { ownerId: targetUser._id }],
      }),
      AccessRequest.deleteMany({
        $or: [{ requesterId: targetUser._id }, { ownerId: targetUser._id }],
      }),
      ProjectRequest.deleteMany({ requesterId: targetUser._id }),
      Notification.deleteMany({ userId: targetUser._id }),
      AdminInvite.deleteMany({ email: targetUser.email }),
    ]);

    await User.deleteOne({ _id: targetUser._id });

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'USER_DELETED',
      details: `Admin deleted user account ${targetUser.email} (role: ${targetUser.role})`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({ deleted: true, email: targetUser.email });
  } catch (err) {
    return next(err);
  }
});

// Admin Document Management view with search, project filter, versions, and activity counts
router.get('/documents', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const projectUuid = typeof req.query.projectUuid === 'string' ? req.query.projectUuid.trim() : '';

    const filter = {};
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ originalName: regex }, { uuid: regex }];
    }
    if (projectUuid) {
      const proj = await Project.findOne({ uuid: projectUuid }).select('_id').lean();
      if (!proj) return res.status(200).json({ documents: [] });
      filter.projectId = proj._id;
    }

    const now = new Date();
    const docs = await Document.find(filter)
      .sort({ createdAt: -1 })
      .populate('ownerId', 'name email')
      .populate('projectId', 'uuid name')
      .populate('permissionOverrides.userId', 'name email role')
      .lean();

    const docIds = docs.map((d) => d._id);
    const docUuids = docs.map((d) => d.uuid);

    const [activeShares, activityCounts] = await Promise.all([
      DocumentShare.find({
        documentId: { $in: docIds },
        revokedAt: null,
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      })
        .populate('sharedWithUserId', 'name email')
        .lean(),
      AuditLog.aggregate([
        {
          $match: {
            documentUuid: { $in: docUuids },
            action: { $in: ['UPLOAD', 'UPDATE_DOCUMENT', 'DOCUMENT_VERSION_UPLOAD', 'VIEW', 'DOWNLOAD', 'ACCESS_DENIED'] },
          },
        },
        { $group: { _id: { uuid: '$documentUuid', action: '$action' }, count: { $sum: 1 } } },
      ]),
    ]);

    const sharesByDoc = new Map();
    for (const s of activeShares) {
      const key = String(s.documentId);
      if (!sharesByDoc.has(key)) sharesByDoc.set(key, []);
      sharesByDoc.get(key).push({
        id: s._id,
        permission: s.permission,
        expiresAt: s.expiresAt,
        sharedWith: s.sharedWithUserId
          ? { name: s.sharedWithUserId.name, email: s.sharedWithUserId.email }
          : null,
      });
    }

    const statsByUuid = new Map();
    for (const row of activityCounts) {
      const u = row._id.uuid;
      if (!statsByUuid.has(u)) {
        statsByUuid.set(u, { views: 0, downloads: 0, edits: 0, denied: 0 });
      }
      const entry = statsByUuid.get(u);
      if (row._id.action === 'VIEW') entry.views += row.count;
      else if (row._id.action === 'DOWNLOAD') entry.downloads += row.count;
      else if (row._id.action === 'UPDATE_DOCUMENT' || row._id.action === 'DOCUMENT_VERSION_UPLOAD') {
        entry.edits += row.count;
      } else if (row._id.action === 'ACCESS_DENIED') entry.denied += row.count;
    }

    return res.status(200).json({
      documents: docs.map((d) => ({
        uuid: d.uuid,
        originalName: d.originalName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        folder: d.folder || '/',
        currentVersion: d.currentVersion || 1,
        versionsCount: Math.max(1, d.versions?.length || 0),
        createdAt: d.createdAt,
        owner: d.ownerId
          ? { id: d.ownerId._id, name: d.ownerId.name, email: d.ownerId.email }
          : { name: 'Unknown', email: '' },
        project: d.projectId ? { uuid: d.projectId.uuid, name: d.projectId.name } : null,
        activeShares: sharesByDoc.get(String(d._id)) || [],
        permissionOverrides: (d.permissionOverrides || [])
          .filter((p) => p.userId)
          .map((p) => ({
            userId: p.userId._id,
            email: p.userId.email,
            name: p.userId.name,
            view: p.view,
            upload: p.upload,
            edit: p.edit,
            download: p.download,
            share: p.share,
            delete: p.delete,
          })),
        activity: statsByUuid.get(d.uuid) || { views: 0, downloads: 0, edits: 0, denied: 0 },
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// Admin sets granular permissions on any document for a specific user
router.put('/permissions/documents/:uuid', async (req, res, next) => {
  try {
    const doc = await findDocumentByUuid(req.params.uuid);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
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
    if (idx >= 0) doc.permissionOverrides[idx] = entry;
    else doc.permissionOverrides.push(entry);

    await doc.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PERMISSION_UPDATED',
      document: doc,
      targetUser,
      details: `Admin configured granular permissions for ${targetUser.email}`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({ permissions: entry });
  } catch (err) {
    return next(err);
  }
});

// Searchable & filterable Audit Logs for Admin
router.get('/audit', async (req, res, next) => {
  try {
    const userQuery = typeof req.query.user === 'string' ? req.query.user.trim() : '';
    const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate.trim() : '';
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '25'), 10) || 25));

    const filter = {};
    if (userQuery) {
      const regex = new RegExp(userQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ actorEmail: regex }, { targetEmail: regex }];
    }
    if (action && action !== 'ALL') {
      filter.action = action;
    }
    if (fromDate || toDate) {
      filter.timestamp = {};
      if (fromDate) filter.timestamp.$gte = new Date(fromDate);
      if (toDate) {
        const end = new Date(toDate);
        end.setHours(23, 59, 59, 999);
        filter.timestamp.$lte = end;
      }
    }
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { documentName: regex },
          { documentUuid: regex },
          { details: regex },
          { actorEmail: regex },
        ],
      });
    }

    const [total, logs, verification] = await Promise.all([
      AuditLog.countDocuments(filter),
      AuditLog.find(filter)
        .sort({ sequence: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      verifyAuditChain(),
    ]);

    return res.status(200).json({
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      logs,
      verification,
    });
  } catch (err) {
    return next(err);
  }
});

// Security Events monitoring & investigation
router.get('/security-events', async (req, res, next) => {
  try {
    const severity = typeof req.query.severity === 'string' ? req.query.severity.trim() : '';
    const reviewed = typeof req.query.reviewed === 'string' ? req.query.reviewed.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const filter = {};
    if (['Low', 'Medium', 'High'].includes(severity)) {
      filter.severity = severity;
    }
    if (reviewed === 'true') filter.reviewed = true;
    if (reviewed === 'false') filter.reviewed = false;
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ actorEmail: regex }, { details: regex }, { type: regex }];
    }

    const events = await SecurityEvent.find(filter).sort({ timestamp: -1 }).limit(200).lean();
    return res.status(200).json({ events });
  } catch (err) {
    return next(err);
  }
});

router.patch('/security-events/:eventId/review', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.eventId)) {
      return res.status(404).json({ error: 'Security event not found.' });
    }

    const event = await SecurityEvent.findById(req.params.eventId);
    if (!event) {
      return res.status(404).json({ error: 'Security event not found.' });
    }

    const note =
      typeof req.body?.resolutionNote === 'string'
        ? req.body.resolutionNote.trim().slice(0, 400)
        : '';

    event.reviewed = true;
    event.reviewedBy = req.user._id;
    event.reviewedByEmail = req.user.email;
    event.reviewedAt = new Date();
    event.resolutionNote = note || 'Reviewed by administrator';
    await event.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'SECURITY_EVENT_REVIEWED',
      details: `Reviewed ${event.type} (${event.severity}): ${event.resolutionNote}`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({ event });
  } catch (err) {
    return next(err);
  }
});

// Send a real-time one-time Admin Invite Code to a recipient's email (redeemable on /register)
router.get('/admin-invites', async (_req, res, next) => {
  try {
    const invites = await AdminInvite.find({})
      .sort({ createdAt: -1 })
      .limit(50)
      .select('email invitedByEmail expiresAt usedAt createdAt')
      .lean();
    return res.status(200).json({ invites });
  } catch (err) {
    return next(err);
  }
});

router.post('/admin-invites', async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'Please provide a valid corporate email address.' });
    }

    const existingUser = await User.findOne({ email }).select('_id role').lean();
    if (existingUser) {
      return res.status(409).json({
        error: `A user with email ${email} already exists (role: ${existingUser.role}). Edit their role directly in Users Management.`,
      });
    }

    // Expire any previous unused invites for the same email so only the newest code is active
    await AdminInvite.updateMany(
      { email, usedAt: null, expiresAt: { $gt: new Date() } },
      { $set: { expiresAt: new Date() } }
    );

    const part1 = crypto.randomBytes(3).toString('hex').toUpperCase();
    const part2 = crypto.randomBytes(3).toString('hex').toUpperCase();
    const inviteCode = `TV-${part1}-${part2}`;
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

    await AdminInvite.create({
      email,
      codeHash: hashInviteCode(inviteCode),
      invitedBy: req.user._id,
      invitedByEmail: req.user.email,
      expiresAt,
    });

    const registerPath = `/register?role=admin&email=${encodeURIComponent(email)}`;
    const baseUrl = getAppBaseUrl(req);
    const registerUrl = baseUrl ? `${baseUrl}${registerPath}` : registerPath;

    const emailStatus = await sendDirectEmail({
      to: email,
      subject: '[TrustVault] Your One-Time Admin Invitation Code',
      text:
        `Hello,\n\n` +
        `${req.user.name} (${req.user.email}) has invited you to register as a TrustVault Administrator.\n\n` +
        `One-Time Admin Invite Code: ${inviteCode}\n` +
        `Registration Link: ${registerUrl}\n\n` +
        `How to activate your Admin account:\n` +
        `1. Open ${registerUrl}\n` +
        `2. Select the "Admin" role card\n` +
        `3. Enter your email (${email}), this one-time code (${inviteCode}), your name, and a strong password\n\n` +
        `This code is bound to ${email}, can only be used once, and expires in 48 hours.\n\n` +
        `— TrustVault Security`,
    });

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'ADMIN_INVITE_SENT',
      details: `Sent one-time Admin invite code to ${email} (email: ${emailStatus})`,
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({
      message:
        emailStatus === 'sent'
          ? `Real-time Admin invitation code emailed to ${email}.`
          : `One-time Admin invitation code generated for ${email} (SMTP email ${emailStatus} — configure SMTP env vars to auto-send).`,
      email,
      emailStatus,
      inviteCode,
      expiresAt,
      registerPath,
      registerUrl,
    });
  } catch (err) {
    return next(err);
  }
});

// Admin approves or denies a user's project assignment request (can assign existing project or create one on the spot)
router.post('/project-requests/:requestId/decide', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.requestId)) {
      return res.status(404).json({ error: 'Project request not found.' });
    }

    const projReq = await ProjectRequest.findById(req.params.requestId);
    if (!projReq) {
      return res.status(404).json({ error: 'Project request not found.' });
    }
    if (projReq.status !== 'pending') {
      return res.status(409).json({ error: `Request was already ${projReq.status}.` });
    }

    const decision = req.body?.decision;
    if (decision !== 'approve' && decision !== 'deny') {
      return res.status(400).json({ error: "Decision must be 'approve' or 'deny'." });
    }

    const decisionNote =
      typeof req.body?.decisionNote === 'string'
        ? req.body.decisionNote.trim().slice(0, 500)
        : '';

    const requester = await User.findById(projReq.requesterId);
    if (!requester) {
      return res.status(404).json({ error: 'Requesting user account no longer exists.' });
    }

    if (decision === 'deny') {
      projReq.status = 'denied';
      projReq.decisionNote = decisionNote;
      projReq.decidedBy = req.user._id;
      projReq.decidedAt = new Date();
      await projReq.save();

      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'PROJECT_ASSIGNMENT_DECIDED',
        targetUser: requester,
        details: `Denied project request "${projReq.requestedProjectName}" for ${requester.email}${decisionNote ? `: ${decisionNote}` : ''}`,
        ipAddress: getClientIp(req),
      });

      await notifyUser({
        userId: requester._id,
        email: requester.email,
        type: 'REQUEST_DECIDED',
        title: `Project request declined: "${projReq.requestedProjectName}"`.slice(0, 140),
        message: `Administrator ${req.user.email} declined your request for "${projReq.requestedProjectName}".${
          decisionNote ? ` Note: "${decisionNote}"` : ''
        }`.slice(0, 500),
        senderId: req.user._id,
        senderEmail: req.user.email,
        senderName: req.user.name,
      });

      return res.status(200).json({ message: 'Project request denied.', status: 'denied' });
    }

    // Approve: assign to selected projectUuid OR create a new project using createProjectName / requestedProjectName
    const projectRole = ['editor', 'viewer', 'manager'].includes(req.body?.projectRole)
      ? req.body.projectRole
      : projReq.requestedRole;
    let deadline = null;
    if (req.body?.deadline) {
      const parsed = new Date(req.body.deadline);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({ error: 'Invalid deadline date.' });
      }
      deadline = parsed;
    }

    let project = null;
    const rawProjectUuid =
      typeof req.body?.projectUuid === 'string' ? req.body.projectUuid.trim() : '';
    if (rawProjectUuid && rawProjectUuid !== '__new__') {
      project = await Project.findOne({ uuid: rawProjectUuid });
      if (!project) {
        return res.status(404).json({ error: 'Selected project not found.' });
      }
    } else {
      const newName =
        typeof req.body?.createProjectName === 'string' && req.body.createProjectName.trim().length >= 2
          ? req.body.createProjectName.trim().slice(0, 120)
          : projReq.requestedProjectName;
      project = await Project.create({
        name: newName,
        description: projReq.reason || `Created for ${requester.email} project request`,
        deadline,
        createdBy: req.user._id,
        members: [],
      });
      await recordAudit({
        actorId: req.user._id,
        actorEmail: req.user.email,
        action: 'PROJECT_CREATED',
        projectUuid: project.uuid,
        details: `Created project "${project.name}" while approving ${requester.email}'s request`,
        ipAddress: getClientIp(req),
      });
    }

    const existingMember = project.members.find((m) => String(m.userId) === String(requester._id));
    if (existingMember) {
      existingMember.projectRole = projectRole;
      if (deadline) existingMember.deadline = deadline;
      if (decisionNote) existingMember.assignmentNote = decisionNote;
    } else {
      project.members.push({
        userId: requester._id,
        projectRole,
        workStatus: 'not_started',
        deadline: deadline || project.deadline || null,
        assignmentNote: decisionNote,
      });
    }
    await project.save();

    projReq.status = 'approved';
    projReq.assignedProjectUuid = project.uuid;
    projReq.assignedProjectName = project.name;
    projReq.decisionNote = decisionNote;
    projReq.decidedBy = req.user._id;
    projReq.decidedAt = new Date();
    await projReq.save();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'PROJECT_ASSIGNMENT_DECIDED',
      projectUuid: project.uuid,
      targetUser: requester,
      details: `Approved and assigned ${requester.email} to "${project.name}" as ${projectRole}`,
      ipAddress: getClientIp(req),
    });

    const effectiveDeadline =
      (existingMember ? existingMember.deadline : deadline || project.deadline) || null;
    await notifyUser({
      userId: requester._id,
      email: requester.email,
      type: 'PROJECT_ASSIGNED',
      title: `Project request approved: "${project.name}" (${projectRole})`.slice(0, 140),
      message: `Administrator ${req.user.email} approved your request and assigned you to "${project.name}" as ${projectRole}.${
        effectiveDeadline
          ? ` Deadline: ${effectiveDeadline.toISOString().slice(0, 16).replace('T', ' ')} UTC.`
          : ''
      }${decisionNote ? ` Note: "${decisionNote}"` : ''}`.slice(0, 500),
      projectUuid: project.uuid,
      senderId: req.user._id,
      senderEmail: req.user.email,
      senderName: req.user.name,
    });

    return res.status(200).json({
      message: `Approved request and assigned ${requester.email} to "${project.name}" (${projectRole}).`,
      status: 'approved',
      projectUuid: project.uuid,
      projectName: project.name,
    });
  } catch (err) {
    return next(err);
  }
});

// Admin System Settings & Governance Configuration
router.get('/settings', async (_req, res, next) => {
  try {
    const config = await getSystemConfig();
    return res.status(200).json({
      settings: {
        allowSelfRegistration: Boolean(config.allowSelfRegistration),
        requireAccessRequestReason: Boolean(config.requireAccessRequestReason),
        defaultShareExpiryHours: config.defaultShareExpiryHours ?? null,
        maxUploadSizeMb: config.maxUploadSizeMb ?? 10,
        updatedByEmail: config.updatedByEmail || null,
        updatedAt: config.updatedAt || null,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.put('/settings', async (req, res, next) => {
  try {
    const allowSelfRegistration =
      req.body?.allowSelfRegistration !== undefined
        ? Boolean(req.body.allowSelfRegistration)
        : true;
    const requireAccessRequestReason =
      req.body?.requireAccessRequestReason !== undefined
        ? Boolean(req.body.requireAccessRequestReason)
        : false;

    let defaultShareExpiryHours = null;
    if (
      req.body?.defaultShareExpiryHours !== undefined &&
      req.body?.defaultShareExpiryHours !== null &&
      req.body?.defaultShareExpiryHours !== ''
    ) {
      const hrs = Number(req.body.defaultShareExpiryHours);
      if (!Number.isFinite(hrs) || hrs < 1 || hrs > 8760) {
        return res
          .status(400)
          .json({ error: 'Default share expiry hours must be between 1 and 8760 (or blank).' });
      }
      defaultShareExpiryHours = Math.round(hrs);
    }

    let maxUploadSizeMb = 10;
    if (req.body?.maxUploadSizeMb !== undefined) {
      const mb = Number(req.body.maxUploadSizeMb);
      if (!Number.isFinite(mb) || mb < 1 || mb > 100) {
        return res.status(400).json({ error: 'Max upload size must be between 1 and 100 MB.' });
      }
      maxUploadSizeMb = Math.round(mb);
    }

    const updated = await SystemConfig.findOneAndUpdate(
      { key: 'global' },
      {
        $set: {
          allowSelfRegistration,
          requireAccessRequestReason,
          defaultShareExpiryHours,
          maxUploadSizeMb,
          updatedByEmail: req.user.email,
        },
      },
      { upsert: true, new: true }
    ).lean();

    await recordAudit({
      actorId: req.user._id,
      actorEmail: req.user.email,
      action: 'SETTINGS_UPDATED',
      details: `allowSelfRegistration=${allowSelfRegistration}, requireAccessRequestReason=${requireAccessRequestReason}, defaultShareExpiryHours=${defaultShareExpiryHours ?? 'none'}, maxUploadSizeMb=${maxUploadSizeMb}`,
      ipAddress: getClientIp(req),
    });

    return res.status(200).json({
      message: 'System settings saved.',
      settings: {
        allowSelfRegistration: Boolean(updated.allowSelfRegistration),
        requireAccessRequestReason: Boolean(updated.requireAccessRequestReason),
        defaultShareExpiryHours: updated.defaultShareExpiryHours ?? null,
        maxUploadSizeMb: updated.maxUploadSizeMb ?? 10,
        updatedByEmail: updated.updatedByEmail,
        updatedAt: updated.updatedAt,
      },
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
