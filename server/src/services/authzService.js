import { Document } from '../models/Document.js';
import { DocumentShare } from '../models/DocumentShare.js';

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

export function canManageDocument(user, doc) {
  if (!user || !doc) return false;
  return doc.ownerId.equals(user._id) || user.role === 'admin';
}

/**
 * Central server-side authorization decision for document access.
 * Queries live DocumentShare state on every call so revocation is immediate.
 */
export async function resolveDocumentAccess(user, doc) {
  if (!user || !doc) {
    return {
      isOwner: false,
      isAdmin: false,
      canView: false,
      canDownload: false,
      canManage: false,
      effectivePermission: 'none',
      activeShare: null,
    };
  }

  const isOwner = doc.ownerId.equals(user._id);
  const isAdmin = user.role === 'admin';
  const canManage = isOwner || isAdmin;

  if (isOwner) {
    return {
      isOwner: true,
      isAdmin,
      canView: true,
      canDownload: true,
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

  if (!activeShare) {
    return {
      isOwner: false,
      isAdmin,
      canView: false,
      canDownload: false,
      canManage,
      effectivePermission: 'none',
      activeShare: null,
    };
  }

  return {
    isOwner: false,
    isAdmin,
    canView: true,
    canDownload: activeShare.permission === 'download',
    canManage,
    effectivePermission: activeShare.permission,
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
