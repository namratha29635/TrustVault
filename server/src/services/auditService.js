import crypto from 'node:crypto';
import { AuditLog } from '../models/AuditLog.js';

// Serialize audit writes in-process so sequence numbers and prevHash pointers
// never fork under concurrent requests.
let writeQueue = Promise.resolve();

export function computeEntryHash(payload) {
  const canonical = JSON.stringify({
    sequence: payload.sequence,
    actorId: payload.actorId ? String(payload.actorId) : null,
    actorEmail: payload.actorEmail,
    action: payload.action,
    documentId: payload.documentId ? String(payload.documentId) : null,
    documentUuid: payload.documentUuid || null,
    documentName: payload.documentName || null,
    documentOwnerId: payload.documentOwnerId ? String(payload.documentOwnerId) : null,
    projectUuid: payload.projectUuid || null,
    targetUserId: payload.targetUserId ? String(payload.targetUserId) : null,
    targetEmail: payload.targetEmail || null,
    permission: payload.permission || null,
    details: payload.details || null,
    timestamp: new Date(payload.timestamp).toISOString(),
    prevHash: payload.prevHash,
  });

  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function recordAudit({
  actorId = null,
  actorEmail,
  action,
  document = null,
  documentUuid = null,
  documentName = null,
  projectUuid = null,
  targetUser = null,
  permission = null,
  details = null,
  ipAddress = null,
}) {
  const task = async () => {
    const latest = await AuditLog.findOne({})
      .sort({ sequence: -1 })
      .select({ sequence: 1, entryHash: 1 })
      .lean();

    const sequence = latest ? latest.sequence + 1 : 1;
    const prevHash = latest ? latest.entryHash : 'GENESIS';
    const timestamp = new Date();

    const docId = document?._id || null;
    const docUuid = document?.uuid || documentUuid || null;
    const docName = document?.originalName || documentName || null;
    const docOwnerId = document?.ownerId || null;
    const targetId = targetUser?._id || null;
    const targetEmail = targetUser?.email || null;

    const entryHash = computeEntryHash({
      sequence,
      actorId,
      actorEmail,
      action,
      documentId: docId,
      documentUuid: docUuid,
      documentName: docName,
      documentOwnerId: docOwnerId,
      projectUuid,
      targetUserId: targetId,
      targetEmail,
      permission,
      details,
      timestamp,
      prevHash,
    });

    const created = await AuditLog.create({
      sequence,
      actorId,
      actorEmail,
      action,
      documentId: docId,
      documentUuid: docUuid,
      documentName: docName,
      documentOwnerId: docOwnerId,
      projectUuid,
      targetUserId: targetId,
      targetEmail,
      permission,
      details,
      ipAddress,
      timestamp,
      prevHash,
      entryHash,
    });

    return created;
  };

  // Ensure queue continues even if a prior write threw an error
  const resultPromise = writeQueue.then(task, task);
  writeQueue = resultPromise.catch(() => {});
  return resultPromise;
}

export async function verifyAuditChain() {
  const entries = await AuditLog.find({}).sort({ sequence: 1 }).lean();

  let expectedPrevHash = 'GENESIS';
  let expectedSequence = 1;

  for (const entry of entries) {
    if (entry.sequence !== expectedSequence) {
      return {
        valid: false,
        totalEntries: entries.length,
        brokenAtSequence: expectedSequence,
        reason: `Sequence gap or mismatch: expected ${expectedSequence}, found ${entry.sequence}.`,
      };
    }

    if (entry.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        totalEntries: entries.length,
        brokenAtSequence: entry.sequence,
        reason: `Broken prevHash link at sequence ${entry.sequence}.`,
      };
    }

    const recomputed = computeEntryHash(entry);
    if (entry.entryHash !== recomputed) {
      return {
        valid: false,
        totalEntries: entries.length,
        brokenAtSequence: entry.sequence,
        reason: `Entry hash mismatch (tampered data) at sequence ${entry.sequence}.`,
      };
    }

    expectedPrevHash = entry.entryHash;
    expectedSequence += 1;
  }

  return {
    valid: true,
    totalEntries: entries.length,
    brokenAtSequence: null,
    reason: null,
  };
}
