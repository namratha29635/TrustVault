import { SecurityEvent } from '../models/SecurityEvent.js';

export async function recordSecurityEvent({
  type,
  severity = 'Medium',
  actorId = null,
  actorEmail = null,
  documentUuid = null,
  projectUuid = null,
  ipAddress = null,
  details,
}) {
  try {
    return await SecurityEvent.create({
      type,
      severity,
      actorId,
      actorEmail,
      documentUuid,
      projectUuid,
      ipAddress,
      details: details || type,
      timestamp: new Date(),
    });
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[TrustVault SecurityEvent] Failed to persist event:', err.message);
    }
    return null;
  }
}

export async function recordFailedLoginSecurityEvent({
  actorId = null,
  actorEmail,
  ipAddress = null,
  reason = 'Invalid credentials',
}) {
  const windowStart = new Date(Date.now() - 15 * 60 * 1000);
  const recentCount = await SecurityEvent.countDocuments({
    actorEmail: actorEmail?.toLowerCase() || null,
    type: { $in: ['FAILED_LOGIN', 'MULTIPLE_FAILED_LOGINS'] },
    timestamp: { $gte: windowStart },
  });

  const isRepeated = recentCount >= 2;
  return recordSecurityEvent({
    type: isRepeated ? 'MULTIPLE_FAILED_LOGINS' : 'FAILED_LOGIN',
    severity: isRepeated ? 'High' : 'Low',
    actorId,
    actorEmail: actorEmail?.toLowerCase() || null,
    ipAddress,
    details: isRepeated
      ? `Multiple failed login attempts (${recentCount + 1} in 15 min): ${reason}`
      : `Failed login attempt: ${reason}`,
  });
}

export async function recordAccessViolationSecurityEvent({
  actorId,
  actorEmail,
  documentUuid = null,
  projectUuid = null,
  ipAddress = null,
  details,
  baseType = 'UNAUTHORIZED_DOCUMENT_ACCESS',
}) {
  const windowStart = new Date(Date.now() - 15 * 60 * 1000);
  const recentViolations = await SecurityEvent.countDocuments({
    actorId,
    type: {
      $in: ['UNAUTHORIZED_DOCUMENT_ACCESS', 'PERMISSION_VIOLATION', 'ROLE_ESCALATION_ATTEMPT'],
    },
    timestamp: { $gte: windowStart },
  });

  const severity = recentViolations >= 2 ? 'High' : 'Medium';
  return recordSecurityEvent({
    type: baseType,
    severity,
    actorId,
    actorEmail,
    documentUuid,
    projectUuid,
    ipAddress,
    details:
      recentViolations >= 2
        ? `Repeated permission violation (${recentViolations + 1} in 15 min): ${details}`
        : details,
  });
}
