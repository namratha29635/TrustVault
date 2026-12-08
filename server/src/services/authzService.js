import { Document } from '../models/Document.js';
import { DocumentShare } from '../models/DocumentShare.js';
import { Project } from '../models/Project.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export async function findDocumentByUuid(docUuid) {
  if (!isValidUuid(docUuid)) {
    return null;
  }
  return Document.findOne({ uuid: docUuid });
}

export async function findProjectByUuid(projectUuid) {
  if (!isValidUuid(projectUuid)) {
    return null;
  }
  return Project.findOne({ uuid: projectUuid });
}

export function getProjectMemberRole(project, userId) {
  if (!project || !userId) return null;
  const match = project.members?.find((m) => String(m.userId) === String(userId));
  return match?.projectRole || null;
}

export function canManageProject(user, project) {
  if (!user || !project) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'manager') return false;
  return getProjectMemberRole(project, user._id) === 'manager';
}

export function canManageDocument(user, doc, project = null) {
  if (!user || !doc) return false;
  const ownerId = doc.ownerId?._id || doc.ownerId;
  if ((ownerId && String(ownerId) === String(user._id)) || user.role === 'admin') return true;
  if (project && canManageProject(user, project)) return true;
  const override = doc.permissionOverrides?.find((p) => String(p.userId) === String(user._id));
  return Boolean(override?.share || override?.delete);
}

/**
 * Central server-side authorization decision for document access.
 * Queries live DocumentShare, Project membership, and Document permissionOverrides on every call.
 */
export async function resolveDocumentAccess(user, doc) {
  const denied = {
    isOwner: false,
    isAdmin: false,
    isProjectManager: false,
    projectRole: null,
    canView: false,
    canDownload: false,
    canEdit: false,
    canShare: false,
    canDelete: false,
    canComment: false,
    canManage: false,
    effectivePermission: 'none',
    activeShare: null,
  };

  if (!user || !doc) return denied;

  const ownerId = doc.ownerId?._id || doc.ownerId;
  const isOwner = Boolean(ownerId && user._id && String(ownerId) === String(user._id));
  const isAdmin = user.role === 'admin';

  let project = null;
  let projectRole = null;
  if (doc.projectId) {
    const projectId = doc.projectId?._id || doc.projectId;
    project = await Project.findOne({ _id: projectId, status: 'active' }).lean();
    projectRole = getProjectMemberRole(project, user._id);
  }

  const isProjectManager = user.role === 'manager' && projectRole === 'manager';
  const override =
    doc.permissionOverrides?.find((p) => String(p.userId) === String(user._id)) || null;

  if (isOwner) {
    const canEdit =
      user.role === 'editor' ||
      user.role === 'manager' ||
      user.role === 'admin' ||
      Boolean(override?.edit);
    return {
      isOwner: true,
      isAdmin,
      isProjectManager,
      projectRole,
      canView: true,
      canDownload: true,
      canEdit,
      canShare: true,
      canDelete: true,
      canComment: canEdit || user.role === 'user',
      canManage: true,
      effectivePermission: 'owner',
      activeShare: null,
    };
  }

  const now = new Date();
  const activeShare = await DocumentShare.findOne({
    documentId: doc._id,
    sharedWithUserId: user._id,
    revokedAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  });

  const canShare = isAdmin || isProjectManager || Boolean(override?.share);
  const canDelete = isAdmin || isProjectManager || Boolean(override?.delete);
  const canManage = isAdmin || isProjectManager || canShare || canDelete;

  const canView =
    Boolean(activeShare) || Boolean(override?.view) || Boolean(projectRole);

  // Viewers NEVER download unless explicit download permission is granted (G3)
  const canDownload =
    activeShare?.permission === 'download' ||
    (user.role !== 'viewer' && activeShare?.permission === 'edit') ||
    Boolean(override?.download) ||
    projectRole === 'manager' ||
    projectRole === 'editor';

  const canEdit =
    user.role !== 'viewer' &&
    (activeShare?.permission === 'edit' ||
      Boolean(override?.edit) ||
      projectRole === 'editor' ||
      projectRole === 'manager');

  const canComment =
    user.role !== 'viewer' &&
    (canEdit || (canView && (user.role === 'editor' || user.role === 'manager')));

  let effectivePermission = 'none';
  if (isProjectManager) effectivePermission = 'manager';
  else if (canEdit) effectivePermission = 'edit';
  else if (canDownload) effectivePermission = 'download';
  else if (canView) effectivePermission = 'view';

  return {
    isOwner: false,
    isAdmin,
    isProjectManager,
    projectRole,
    canView,
    canDownload,
    canEdit,
    canShare,
    canDelete,
    canComment,
    canManage,
    effectivePermission,
    activeShare,
  };
}

/**
 * Resolves a share token strictly for the currently authenticated user.
 * Refuses if token is unknown, belongs to another user, has been revoked, or expired.
 */
export async function resolveShareTokenForUser(user, shareToken) {
  if (!user || typeof shareToken !== 'string' || !/^[a-f0-9]{64}$/i.test(shareToken)) {
    return { status: 'not_found', share: null, doc: null };
  }

  const share = await DocumentShare.findOne({ shareToken });
  if (!share) {
    return { status: 'not_found', share: null, doc: null };
  }

  const doc = await Document.findById(share.documentId);
  if (!doc) {
    return { status: 'not_found', share, doc: null };
  }

  if (!share.sharedWithUserId.equals(user._id)) {
    return { status: 'forbidden_wrong_user', share, doc };
  }

  if (share.revokedAt !== null) {
    return { status: 'revoked', share, doc };
  }

  if (share.expiresAt && share.expiresAt <= new Date()) {
    return { status: 'expired', share, doc };
  }

  return { status: 'allowed', share, doc };
}
