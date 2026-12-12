import nodemailer from 'nodemailer';
import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';

// Map<userIdString, Set<ExpressResponse>> for real-time per-user SSE push
const sseClients = new Map();
let customTransporterForTest = null;

export function setMailTransporterForTest(transporter) {
  customTransporterForTest = transporter;
}

export function registerSseClient(userId, res) {
  const key = String(userId);
  if (!sseClients.has(key)) {
    sseClients.set(key, new Set());
  }
  sseClients.get(key).add(res);
}

export function unregisterSseClient(userId, res) {
  const key = String(userId);
  const set = sseClients.get(key);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) {
    sseClients.delete(key);
  }
}

function pushSseEvent(userId, payload) {
  const set = sseClients.get(String(userId));
  if (!set || set.size === 0) return;

  const data = `event: notification\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) {
    try {
      res.write(data);
    } catch {
      // Connection closed; cleanup happens on 'close' listener
    }
  }
}

function buildTransporter() {
  if (customTransporterForTest) {
    return customTransporterForTest;
  }

  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!host || !user || !pass || process.env.NODE_ENV === 'test') {
    return null;
  }

  const port = Number.parseInt(process.env.SMTP_PORT || '587', 10);
  const secure = process.env.SMTP_SECURE === 'true';

  return nodemailer.createTransport({
    host,
    port: Number.isNaN(port) ? 587 : port,
    secure,
    connectionTimeout: 3500,
    greetingTimeout: 3500,
    socketTimeout: 5000,
    auth: { user, pass },
  });
}

export function isMailConfigured() {
  return Boolean(buildTransporter());
}

export async function sendDirectEmail({ to, subject, text }) {
  const transporter = buildTransporter();
  if (!transporter || !to) {
    return 'skipped';
  }

  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim() || 'no-reply@trustvault.local';
  try {
    await transporter.sendMail({ from, to, subject, text });
    return 'sent';
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[TrustVault Mail] Delivery failed:', err.message);
    }
    return 'failed';
  }
}

export async function notifyUser({
  userId,
  email = null,
  type,
  title,
  message,
  documentUuid = null,
  projectUuid = null,
  senderId = null,
  senderEmail = null,
  senderName = null,
  sendEmail = true,
}) {
  const shouldWaitForMail = Boolean(customTransporterForTest) && sendEmail;
  const emailStatus = shouldWaitForMail
    ? await sendDirectEmail({
        to: email,
        subject: `[TrustVault] ${title}`,
        text: `${title}\n\n${message}\n\n— TrustVault Security`,
      })
    : 'skipped';

  const doc = await Notification.create({
    userId,
    type,
    title,
    message,
    documentUuid,
    projectUuid,
    senderId,
    senderEmail,
    senderName,
    emailStatus,
  });

  if (!shouldWaitForMail && sendEmail && email && isMailConfigured()) {
    sendDirectEmail({
      to: email,
      subject: `[TrustVault] ${title}`,
      text: `${title}\n\n${message}\n\n— TrustVault Security`,
    })
      .then((status) =>
        Notification.updateOne({ _id: doc._id }, { $set: { emailStatus: status } }).catch(() => {})
      )
      .catch(() => {});
  }

  pushSseEvent(userId, {
    id: doc._id,
    type: doc.type,
    title: doc.title,
    message: doc.message,
    documentUuid: doc.documentUuid,
    projectUuid: doc.projectUuid,
    senderEmail: doc.senderEmail,
    senderName: doc.senderName,
    read: doc.read,
    emailStatus: doc.emailStatus,
    createdAt: doc.createdAt,
  });

  return doc;
}

export async function notifyProjectStakeholders({
  actor,
  project = null,
  projectId = null,
  extraUserIds = [],
  type = 'DOCUMENT_PROGRESS',
  title,
  message,
  documentUuid = null,
}) {
  let resolvedProject = project;
  if (!resolvedProject && projectId) {
    resolvedProject = await Project.findById(projectId)
      .select('uuid name createdBy members')
      .lean();
  }

  const managerIds = (resolvedProject?.members || [])
    .filter((m) => m.projectRole === 'manager')
    .map((m) => m.userId);

  const orClauses = [{ _id: { $in: [...managerIds, ...extraUserIds].filter(Boolean) } }];
  if (resolvedProject) {
    orClauses.push({ role: 'admin' });
    if (resolvedProject.createdBy) {
      orClauses.push({ _id: resolvedProject.createdBy });
    }
  } else if (extraUserIds.length === 0) {
    return [];
  }

  const recipients = await User.find({
    status: { $nin: ['suspended', 'deactivated'] },
    $or: orClauses,
  })
    .select('_id email')
    .lean();

  const seen = new Set();
  const actorIdStr = actor?._id ? String(actor._id) : '';
  const tasks = [];

  for (const r of recipients) {
    const rid = String(r._id);
    if (seen.has(rid) || (actorIdStr && rid === actorIdStr)) continue;
    seen.add(rid);
    tasks.push(
      notifyUser({
        userId: r._id,
        email: r.email,
        type,
        title: String(title || 'Project Update').slice(0, 140),
        message: String(message || '').slice(0, 500),
        documentUuid,
        projectUuid: resolvedProject?.uuid || null,
        senderId: actor?._id || null,
        senderEmail: actor?.email || null,
        senderName: actor?.name || null,
      })
    );
  }

  return Promise.all(tasks);
}
