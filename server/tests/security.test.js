import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { Document } from '../src/models/Document.js';
import { DocumentShare } from '../src/models/DocumentShare.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { AccessRequest } from '../src/models/AccessRequest.js';
import { Notification } from '../src/models/Notification.js';
import { Project } from '../src/models/Project.js';
import { SecurityEvent } from '../src/models/SecurityEvent.js';
import { AdminInvite } from '../src/models/AdminInvite.js';
import { ProjectRequest } from '../src/models/ProjectRequest.js';
import { SystemConfig } from '../src/models/SystemConfig.js';
import { verifyAuditChain } from '../src/services/auditService.js';
import { setMailTransporterForTest } from '../src/services/notificationService.js';

let mongod;
let app;

async function registerAndAgent({ name, email, password = 'Password123!' }) {
  const agent = request.agent(app);
  const reg = await agent.post('/api/auth/register').send({ name, email, password });
  assert.equal(reg.status, 201);
  const login = await agent.post('/api/auth/login').send({ email, password });
  assert.equal(login.status, 200);
  return { agent, user: login.body.user };
}

describe('TrustVault Security & Guarantee Suite (G1-G5)', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    await Promise.all([
      User.syncIndexes(),
      Document.syncIndexes(),
      DocumentShare.syncIndexes(),
      AuditLog.syncIndexes(),
      AccessRequest.syncIndexes(),
      Notification.syncIndexes(),
      Project.syncIndexes(),
      SecurityEvent.syncIndexes(),
      AdminInvite.syncIndexes(),
      ProjectRequest.syncIndexes(),
      SystemConfig.syncIndexes(),
    ]);
    app = createApp();
  });

  after(async () => {
    await disconnectDatabase();
    if (mongod) {
      await mongod.stop();
    }
  });

  beforeEach(async () => {
    setMailTransporterForTest(null);
    await Promise.all([
      User.deleteMany({}),
      Document.deleteMany({}),
      DocumentShare.deleteMany({}),
      AuditLog.collection.deleteMany({}),
      AccessRequest.deleteMany({}),
      Notification.deleteMany({}),
      Project.deleteMany({}),
      SecurityEvent.deleteMany({}),
      AdminInvite.deleteMany({}),
      ProjectRequest.deleteMany({}),
      SystemConfig.deleteMany({}),
    ]);
  });

  it('blocks uninvited admin signup, supports explicit role signup & login check, and enforces session auth', async () => {
    const agent = request.agent(app);

    // Passing role: 'admin' without server-side ADMIN_SIGNUP_CODE must be refused
    const adminAttempt = await agent.post('/api/auth/register').send({
      name: 'Mallory',
      email: 'mallory@example.com',
      password: 'Password123!',
      role: 'admin',
    });
    assert.equal(adminAttempt.status, 403);

    // Normal user signup succeeds with role 'user' and does NOT auto-create a session
    const reg = await agent.post('/api/auth/register').send({
      name: 'Mallory',
      email: 'mallory@example.com',
      password: 'Password123!',
      role: 'user',
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.user.role, 'user');

    const beforeLogin = await agent.get('/api/auth/me');
    assert.equal(beforeLogin.status, 401);

    // Login with mismatched expectedRole is refused
    const wrongRoleLogin = await agent.post('/api/auth/login').send({
      email: 'mallory@example.com',
      password: 'Password123!',
      expectedRole: 'admin',
    });
    assert.equal(wrongRoleLogin.status, 403);

    // Explicit sign-in with matching role creates session
    const login = await agent.post('/api/auth/login').send({
      email: 'mallory@example.com',
      password: 'Password123!',
      expectedRole: 'user',
    });
    assert.equal(login.status, 200);

    const adminAuditRes = await agent.get('/api/audit/all');
    assert.equal(adminAuditRes.status, 403);

    const adminOverviewRes = await agent.get('/api/admin/overview');
    assert.equal(adminOverviewRes.status, 403);

    const logoutRes = await agent.post('/api/auth/logout');
    assert.equal(logoutRes.status, 200);

    const afterLogout = await agent.get('/api/auth/me');
    assert.equal(afterLogout.status, 401);
  });

  it('G1: keeps uploaded documents private by default and blocks unauthorized users', async () => {
    const { agent: alice } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });
    const { agent: bob } = await registerAndAgent({
      name: 'Bob',
      email: 'bob@example.com',
    });

    const uploadRes = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('Top secret quarterly numbers'), 'q4-secret.txt');
    assert.equal(uploadRes.status, 201);
    const docUuid = uploadRes.body.document.uuid;

    // Unauthenticated user cannot reach document
    const unauthView = await request(app).get(`/api/documents/${docUuid}/view`);
    assert.equal(unauthView.status, 401);

    // Authenticated Bob cannot reach Alice's unshared document via any endpoint
    const metaRes = await bob.get(`/api/documents/${docUuid}`);
    assert.equal(metaRes.status, 403);

    const viewRes = await bob.get(`/api/documents/${docUuid}/view`);
    assert.equal(viewRes.status, 403);

    const downloadRes = await bob.get(`/api/documents/${docUuid}/download`);
    assert.equal(downloadRes.status, 403);

    // Guessed random UUID returns 404
    const guessRes = await bob.get('/api/documents/00000000-0000-4000-8000-000000000000/view');
    assert.equal(guessRes.status, 404);
  });

  it('G3: enforces view vs download permission levels on the server', async () => {
    const { agent: alice } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });
    const { agent: bob } = await registerAndAgent({
      name: 'Bob',
      email: 'bob@example.com',
    });

    const uploadRes = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('Confidential roadmap'), 'roadmap.txt');
    const docUuid = uploadRes.body.document.uuid;

    const shareRes = await alice.post(`/api/shares/documents/${docUuid}`).send({
      email: 'bob@example.com',
      permission: 'view',
    });
    assert.equal(shareRes.status, 201);
    const shareToken = shareRes.body.share.shareToken;

    // View succeeds with inline disposition and no-store cache headers
    const bobView = await bob.get(`/api/documents/${docUuid}/view`);
    assert.equal(bobView.status, 200);
    assert.match(bobView.headers['content-disposition'], /^inline;/);
    assert.match(bobView.headers['cache-control'], /no-store/);
    assert.equal(bobView.text, 'Confidential roadmap');

    // View via share token also succeeds
    const tokenView = await bob.get(`/api/shares/token/${shareToken}/view`);
    assert.equal(tokenView.status, 200);

    // Download is strictly refused on both doc route and share-token route
    const bobDownload = await bob.get(`/api/documents/${docUuid}/download`);
    assert.equal(bobDownload.status, 403);

    const tokenDownload = await bob.get(`/api/shares/token/${shareToken}/download`);
    assert.equal(tokenDownload.status, 403);

    // Upgrade to download -> now both download endpoints succeed
    const upgradeRes = await alice.post(`/api/shares/documents/${docUuid}`).send({
      email: 'bob@example.com',
      permission: 'download',
    });
    assert.equal(upgradeRes.status, 201);

    const bobDownloadAllowed = await bob.get(`/api/documents/${docUuid}/download`);
    assert.equal(bobDownloadAllowed.status, 200);
    assert.match(bobDownloadAllowed.headers['content-disposition'], /^attachment;/);
  });

  it('G4: restricts share, revoke, delete, and audit inspection to document owner', async () => {
    const { agent: alice } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });
    const { agent: bob } = await registerAndAgent({
      name: 'Bob',
      email: 'bob@example.com',
    });
    await registerAndAgent({
      name: 'Charlie',
      email: 'charlie@example.com',
    });

    const uploadRes = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('Owner controlled'), 'contract.txt');
    const docUuid = uploadRes.body.document.uuid;

    const shareRes = await alice.post(`/api/shares/documents/${docUuid}`).send({
      email: 'bob@example.com',
      permission: 'download',
    });
    const shareId = shareRes.body.share.id;

    // Bob (even with download access) cannot re-share, list shares, revoke, delete, or read audit log
    const reshare = await bob.post(`/api/shares/documents/${docUuid}`).send({
      email: 'charlie@example.com',
      permission: 'view',
    });
    assert.equal(reshare.status, 403);

    const listShares = await bob.get(`/api/shares/documents/${docUuid}`);
    assert.equal(listShares.status, 403);

    const revokeAttempt = await bob.delete(`/api/shares/documents/${docUuid}/${shareId}`);
    assert.equal(revokeAttempt.status, 403);

    const deleteAttempt = await bob.delete(`/api/documents/${docUuid}`);
    assert.equal(deleteAttempt.status, 403);

    const auditAttempt = await bob.get(`/api/audit/documents/${docUuid}`);
    assert.equal(auditAttempt.status, 403);
  });

  it('G2: revokes access immediately across document ID, download link, and share token', async () => {
    const { agent: alice } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });
    const { agent: bob } = await registerAndAgent({
      name: 'Bob',
      email: 'bob@example.com',
    });
    const { agent: charlie } = await registerAndAgent({
      name: 'Charlie',
      email: 'charlie@example.com',
    });

    const uploadRes = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('Revocable payload'), 'secret.pdf');
    const docUuid = uploadRes.body.document.uuid;

    const shareRes = await alice.post(`/api/shares/documents/${docUuid}`).send({
      email: 'bob@example.com',
      permission: 'download',
    });
    const { id: shareId, shareToken: oldToken } = shareRes.body.share;

    // Charlie cannot use Bob's share token even before revocation
    const charlieTokenTry = await charlie.get(`/api/shares/token/${oldToken}/view`);
    assert.equal(charlieTokenTry.status, 403);

    // Bob can access before revocation
    assert.equal((await bob.get(`/api/shares/token/${oldToken}/download`)).status, 200);

    // Alice revokes Bob's share
    const revokeRes = await alice.delete(`/api/shares/documents/${docUuid}/${shareId}`);
    assert.equal(revokeRes.status, 200);

    // Every path fails immediately for Bob
    assert.equal((await bob.get(`/api/documents/${docUuid}`)).status, 403);
    assert.equal((await bob.get(`/api/documents/${docUuid}/view`)).status, 403);
    assert.equal((await bob.get(`/api/documents/${docUuid}/download`)).status, 403);
    assert.equal((await bob.get(`/api/shares/token/${oldToken}`)).status, 403);
    assert.equal((await bob.get(`/api/shares/token/${oldToken}/view`)).status, 403);
    assert.equal((await bob.get(`/api/shares/token/${oldToken}/download`)).status, 403);

    // Even if Alice re-shares later, the old revoked shareToken stays permanently dead
    const reshareRes = await alice.post(`/api/shares/documents/${docUuid}`).send({
      email: 'bob@example.com',
      permission: 'view',
    });
    assert.equal(reshareRes.status, 201);
    assert.notEqual(reshareRes.body.share.shareToken, oldToken);
    assert.equal((await bob.get(`/api/shares/token/${oldToken}/view`)).status, 403);
    assert.equal(
      (await bob.get(`/api/shares/token/${reshareRes.body.share.shareToken}/view`)).status,
      200
    );
  });

  it('G5: writes exact append-only, hash-chained audit logs and detects DB tampering', async () => {
    const { agent: alice } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });
    const { agent: bob } = await registerAndAgent({
      name: 'Bob',
      email: 'bob@example.com',
    });

    // Logout and login Alice to generate LOGIN audit event
    await alice.post('/api/auth/logout');
    await alice.post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'Password123!',
    });

    const uploadRes = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('Audit check'), 'audit.txt');
    const docUuid = uploadRes.body.document.uuid;

    const shareRes = await alice.post(`/api/shares/documents/${docUuid}`).send({
      email: 'bob@example.com',
      permission: 'download',
    });
    const shareId = shareRes.body.share.id;

    await bob.get(`/api/documents/${docUuid}/view`);
    await bob.get(`/api/documents/${docUuid}/download`);
    await alice.delete(`/api/shares/documents/${docUuid}/${shareId}`);

    const docAuditRes = await alice.get(`/api/audit/documents/${docUuid}`);
    assert.equal(docAuditRes.status, 200);
    assert.equal(docAuditRes.body.verification.valid, true);

    const actions = docAuditRes.body.logs.map((l) => l.action);
    assert.deepEqual(actions, ['REVOKE', 'DOWNLOAD', 'VIEW', 'SHARE', 'UPLOAD']);

    // Mongoose layer refuses updates and deletes on AuditLog
    await assert.rejects(
      () => AuditLog.updateOne({ sequence: 1 }, { $set: { action: 'VIEW' } }),
      /append-only/
    );
    await assert.rejects(() => AuditLog.deleteOne({ sequence: 1 }), /append-only/);

    // Even direct MongoDB driver tampering breaks the hash chain and is detected
    await AuditLog.collection.updateOne(
      { sequence: 3 },
      { $set: { actorEmail: 'spoofed@example.com' } }
    );

    const verification = await verifyAuditChain();
    assert.equal(verification.valid, false);
    assert.equal(verification.brokenAtSequence, 3);
  });

  it('neutralizes active HTML/SVG uploads on /view to prevent Stored XSS', async () => {
    const { agent: alice } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });

    const uploadRes = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('<script>alert("xss")</script>'), {
        filename: 'payload.html',
        contentType: 'text/html',
      });
    assert.equal(uploadRes.status, 201);

    const viewRes = await alice.get(`/api/documents/${uploadRes.body.document.uuid}/view`);
    assert.equal(viewRes.status, 200);
    assert.match(viewRes.headers['content-type'], /^text\/plain/);
    assert.equal(viewRes.headers['x-content-type-options'], 'nosniff');
    assert.match(viewRes.headers['content-security-policy'], /sandbox/);
  });

  it('retains owner audit history after document deletion and logs revoked token replays', async () => {
    const { agent: alice } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });
    const { agent: bob } = await registerAndAgent({
      name: 'Bob',
      email: 'bob@example.com',
    });

    const uploadRes = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('Short-lived doc'), 'ephemeral.txt');
    const docUuid = uploadRes.body.document.uuid;

    const shareRes = await alice.post(`/api/shares/documents/${docUuid}`).send({
      email: 'bob@example.com',
      permission: 'view',
    });
    const { id: shareId, shareToken } = shareRes.body.share;

    await bob.get(`/api/shares/token/${shareToken}/view`);
    await alice.delete(`/api/shares/documents/${docUuid}/${shareId}`);
    await bob.get(`/api/shares/token/${shareToken}/view`);
    await alice.delete(`/api/documents/${docUuid}`);

    const myAudit = await alice.get('/api/audit/my');
    assert.equal(myAudit.status, 200);
    assert.equal(myAudit.body.verification.valid, true);

    const docEvents = myAudit.body.logs
      .filter((l) => l.documentUuid === docUuid)
      .map((l) => l.action);
    assert.deepEqual(docEvents, ['DELETE', 'ACCESS_DENIED', 'REVOKE', 'VIEW', 'SHARE', 'UPLOAD']);
  });

  it('enforces share expiration and Revoke All Access immediately', async () => {
    const { agent: alice } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });
    const { agent: bob } = await registerAndAgent({
      name: 'Bob',
      email: 'bob@example.com',
    });
    const { agent: charlie } = await registerAndAgent({
      name: 'Charlie',
      email: 'charlie@example.com',
    });

    const uploadRes = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('Time-limited doc'), 'timed.txt');
    const docUuid = uploadRes.body.document.uuid;

    const bobShare = await alice.post(`/api/shares/documents/${docUuid}`).send({
      email: 'bob@example.com',
      permission: 'download',
      expiresInHours: 1,
    });
    assert.equal(bobShare.status, 201);
    assert.ok(bobShare.body.share.expiresAt);

    const charlieShare = await alice.post(`/api/shares/documents/${docUuid}`).send({
      email: 'charlie@example.com',
      permission: 'view',
    });
    assert.equal(charlieShare.status, 201);

    // Expire Bob's share in DB -> immediately blocked across doc and token routes
    await DocumentShare.updateOne(
      { _id: bobShare.body.share.id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    assert.equal((await bob.get(`/api/documents/${docUuid}/view`)).status, 403);
    assert.equal(
      (await bob.get(`/api/shares/token/${bobShare.body.share.shareToken}/download`)).status,
      403
    );

    // Non-owner cannot trigger Revoke All
    assert.equal((await charlie.delete(`/api/shares/documents/${docUuid}`)).status, 403);

    // Owner triggers Revoke All -> Charlie loses access immediately
    const revokeAll = await alice.delete(`/api/shares/documents/${docUuid}`);
    assert.equal(revokeAll.status, 200);
    assert.equal((await charlie.get(`/api/documents/${docUuid}/view`)).status, 403);
  });

  it('supports Admin governance & audit oversight while protecting private document bytes', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    const passwordHash = await bcrypt.hash('AdminPass123!', 10);
    await User.create({
      name: 'Security Admin',
      email: 'admin@example.com',
      passwordHash,
      role: 'admin',
    });

    const { agent: alice } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });

    const uploadRes = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('Private confidential bytes'), 'private.txt');
    const docUuid = uploadRes.body.document.uuid;

    const adminAgent = request.agent(app);
    const loginRes = await adminAgent.post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPass123!',
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.user.role, 'admin');

    const overview = await adminAgent.get('/api/admin/overview');
    assert.equal(overview.status, 200);
    assert.equal(overview.body.stats.totalDocuments, 1);
    assert.equal(overview.body.verification.valid, true);
    assert.equal(overview.body.users[0].passwordHash, undefined);

    // Admin can inspect document audit trail (G4 / audit visibility)
    const auditRes = await adminAgent.get(`/api/audit/documents/${docUuid}`);
    assert.equal(auditRes.status, 200);

    // Admin still cannot read private document bytes unless explicitly shared (G1)
    const viewRes = await adminAgent.get(`/api/documents/${docUuid}/view`);
    assert.equal(viewRes.status, 403);
  });

  it('enforces admin, editor, viewer, and user role boundaries server-side', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    const passwordHash = await bcrypt.hash('AdminPass123!', 10);
    await User.create({
      name: 'Admin',
      email: 'admin@example.com',
      passwordHash,
      role: 'admin',
    });

    const { agent: alice, user: aliceUser } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });
    const { agent: bob, user: bobUser } = await registerAndAgent({
      name: 'Bob',
      email: 'bob@example.com',
    });
    const { agent: charlie, user: charlieUser } = await registerAndAgent({
      name: 'Charlie',
      email: 'charlie@example.com',
    });

    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPass123!',
    });

    // Ordinary user cannot assign roles
    const nonAdminRoleTry = await alice
      .patch(`/api/admin/users/${bobUser.id}/role`)
      .send({ role: 'admin' });
    assert.equal(nonAdminRoleTry.status, 403);

    // Admin sets Bob -> viewer, Charlie -> editor
    assert.equal(
      (await adminAgent.patch(`/api/admin/users/${bobUser.id}/role`).send({ role: 'viewer' }))
        .status,
      200
    );
    assert.equal(
      (await adminAgent.patch(`/api/admin/users/${charlieUser.id}/role`).send({ role: 'editor' }))
        .status,
      200
    );

    // Viewer (Bob) is blocked from uploading documents
    const viewerUpload = await bob
      .post('/api/documents')
      .attach('file', Buffer.from('Blocked'), 'blocked.txt');
    assert.equal(viewerUpload.status, 403);

    // User (Alice) can upload, but cannot rename without editor/admin role
    const aliceUpload = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('Alice doc'), 'alice.txt');
    assert.equal(aliceUpload.status, 201);
    const aliceRename = await alice
      .patch(`/api/documents/${aliceUpload.body.document.uuid}`)
      .send({ originalName: 'renamed.txt' });
    assert.equal(aliceRename.status, 403);

    // Editor (Charlie) can upload & rename his own doc, but CANNOT rename Alice's doc (G4)
    const charlieUpload = await charlie
      .post('/api/documents')
      .attach('file', Buffer.from('Charlie doc'), 'draft.txt');
    assert.equal(charlieUpload.status, 201);
    const charlieRenameOwn = await charlie
      .patch(`/api/documents/${charlieUpload.body.document.uuid}`)
      .send({ originalName: 'final.txt' });
    assert.equal(charlieRenameOwn.status, 200);
    assert.equal(charlieRenameOwn.body.document.originalName, 'final.txt');

    const charlieRenameAlice = await charlie
      .patch(`/api/documents/${aliceUpload.body.document.uuid}`)
      .send({ originalName: 'hijacked.txt' });
    assert.equal(charlieRenameAlice.status, 403);

    // Viewer (Bob) CAN still view documents explicitly shared with him
    await alice.post(`/api/shares/documents/${aliceUpload.body.document.uuid}`).send({
      email: 'bob@example.com',
      permission: 'view',
    });
    assert.equal(
      (await bob.get(`/api/documents/${aliceUpload.body.document.uuid}/view`)).status,
      200
    );
    assert.equal(aliceUser.role, 'user');
  });

  it('supports zero-leak access requests and owner-only approval/denial', async () => {
    const { agent: alice } = await registerAndAgent({
      name: 'Alice',
      email: 'alice@example.com',
    });
    const { agent: bob } = await registerAndAgent({
      name: 'Bob',
      email: 'bob@example.com',
    });
    const { agent: charlie } = await registerAndAgent({
      name: 'Charlie',
      email: 'charlie@example.com',
    });

    const uploadRes = await alice
      .post('/api/documents')
      .attach('file', Buffer.from('Requested payload'), 'proposal.txt');
    const docUuid = uploadRes.body.document.uuid;

    // Submitting for real vs nonexistent UUID returns identical 202 (no UUID enumeration)
    const realReq = await bob.post('/api/requests').send({
      documentUuid: docUuid,
      requestedPermission: 'download',
      reason: 'Need for audit review',
    });
    const fakeReq = await bob.post('/api/requests').send({
      documentUuid: '00000000-0000-4000-8000-000000000000',
      requestedPermission: 'view',
    });
    assert.equal(realReq.status, 202);
    assert.equal(fakeReq.status, 202);
    assert.equal(realReq.body.message, fakeReq.body.message);

    // Outgoing request does not leak documentName
    const bobReqs = await bob.get('/api/requests');
    assert.equal(bobReqs.body.outgoing.length, 1);
    assert.equal(bobReqs.body.outgoing[0].documentName, undefined);

    // Alice sees incoming request; non-owner Charlie cannot decide it (G4)
    const aliceReqs = await alice.get('/api/requests');
    assert.equal(aliceReqs.body.incoming.length, 1);
    const requestId = aliceReqs.body.incoming[0].id;

    const charlieDecide = await charlie
      .post(`/api/requests/${requestId}/decide`)
      .send({ decision: 'approve' });
    assert.equal(charlieDecide.status, 403);

    // Alice approves with downgraded 'view' permission -> Bob can view, cannot download (G3)
    const aliceApprove = await alice
      .post(`/api/requests/${requestId}/decide`)
      .send({ decision: 'approve', permission: 'view' });
    assert.equal(aliceApprove.status, 200);

    assert.equal((await bob.get(`/api/documents/${docUuid}/view`)).status, 200);
    assert.equal((await bob.get(`/api/documents/${docUuid}/download`)).status, 403);
  });

  it('dispatches role-specific welcome email & in-app notifications without leaking across users', async () => {
    const sentEmails = [];
    setMailTransporterForTest({
      async sendMail(mail) {
        sentEmails.push(mail);
        return { messageId: 'mock-id' };
      },
    });

    const alice = request.agent(app);
    await alice.post('/api/auth/register').send({
      name: 'Alice Editor',
      email: 'alice.editor@example.com',
      password: 'Password123!',
      role: 'editor',
    });
    await alice.post('/api/auth/login').send({
      email: 'alice.editor@example.com',
      password: 'Password123!',
    });

    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, 'alice.editor@example.com');
    assert.match(sentEmails[0].subject, /EDITOR/);
    assert.match(sentEmails[0].text, /"editor" role/);

    const aliceNotifs = await alice.get('/api/notifications');
    assert.equal(aliceNotifs.status, 200);
    assert.equal(aliceNotifs.body.unreadCount, 1);
    assert.equal(aliceNotifs.body.notifications[0].emailStatus, 'sent');

    // Bob cannot read or mark Alice's notification as read (IDOR protection)
    const { agent: bob } = await registerAndAgent({
      name: 'Bob',
      email: 'bob@example.com',
    });
    const bobIdorAttempt = await bob.patch(
      `/api/notifications/${aliceNotifs.body.notifications[0].id}/read`
    );
    assert.equal(bobIdorAttempt.status, 404);
  });

  it('Admin User Management: invite setup, duplicate prevention, suspend/deactivate blocks, and security events', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    const passwordHash = await bcrypt.hash('AdminPass123!', 10);
    await User.create({
      name: 'Root Admin',
      email: 'admin@example.com',
      passwordHash,
      role: 'admin',
      status: 'active',
    });

    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPass123!',
    });

    // Admin creates a Manager via secure invitation link
    const createRes = await adminAgent.post('/api/admin/users').send({
      name: 'Maya Manager',
      email: 'maya.manager@example.com',
      role: 'manager',
      sendInvite: true,
    });
    assert.equal(createRes.status, 201);
    assert.ok(createRes.body.invitePath);

    // Duplicate email rejected
    const dupRes = await adminAgent.post('/api/admin/users').send({
      name: 'Dup',
      email: 'maya.manager@example.com',
      role: 'viewer',
      sendInvite: true,
    });
    assert.equal(dupRes.status, 409);

    // Invited user sets password via invitation token and signs in
    const inviteToken = createRes.body.invitePath.split('token=')[1];
    const setupRes = await request(app).post('/api/auth/setup-password').send({
      token: inviteToken,
      password: 'MayaSecret123!',
    });
    assert.equal(setupRes.status, 200);

    const mayaAgent = request.agent(app);
    const mayaLogin = await mayaAgent.post('/api/auth/login').send({
      email: 'maya.manager@example.com',
      password: 'MayaSecret123!',
      expectedRole: 'manager',
    });
    assert.equal(mayaLogin.status, 200);

    // Admin suspends Maya -> Maya's active session is immediately refused (403)
    const suspendRes = await adminAgent
      .patch(`/api/admin/users/${createRes.body.user.id}/status`)
      .send({ status: 'suspended' });
    assert.equal(suspendRes.status, 200);
    assert.equal((await mayaAgent.get('/api/auth/me')).status, 403);

    // Admin deactivates Maya -> login returns exact deactivation message
    await adminAgent
      .patch(`/api/admin/users/${createRes.body.user.id}/status`)
      .send({ status: 'deactivated' });
    const deactivatedLogin = await request(app).post('/api/auth/login').send({
      email: 'maya.manager@example.com',
      password: 'MayaSecret123!',
    });
    assert.equal(deactivatedLogin.status, 403);
    assert.equal(
      deactivatedLogin.body.error,
      'Your account has been deactivated. Please contact your administrator.'
    );

    // Multiple failed logins trigger High severity security event and can be reviewed
    for (let i = 0; i < 3; i += 1) {
      const bad = await request(app).post('/api/auth/login').send({
        email: 'admin@example.com',
        password: 'WrongPassword!',
      });
      assert.equal(bad.status, 401);
    }

    const secEvents = await adminAgent.get('/api/admin/security-events?severity=High');
    assert.equal(secEvents.status, 200);
    assert.ok(secEvents.body.events.some((e) => e.type === 'MULTIPLE_FAILED_LOGINS'));
    assert.ok(secEvents.body.events.some((e) => e.type === 'SUSPENDED_ACCOUNT_ACCESS'));

    const targetEvent = secEvents.body.events[0];
    const reviewRes = await adminAgent
      .patch(`/api/admin/security-events/${targetEvent._id}/review`)
      .send({ resolutionNote: 'Verified brute force test' });
    assert.equal(reviewRes.status, 200);
    assert.equal(reviewRes.body.event.reviewed, true);
  });

  it('enforces Project isolation and Manager / Editor / Viewer permissions across projects', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    const passwordHash = await bcrypt.hash('AdminPass123!', 10);
    await User.create({
      name: 'Root Admin',
      email: 'admin@example.com',
      passwordHash,
      role: 'admin',
      status: 'active',
    });

    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPass123!',
    });

    // Create Manager, Editor, Viewer, and Outsider accounts
    const createAccount = async (name, email, role) => {
      const r = await adminAgent.post('/api/admin/users').send({
        name,
        email,
        role,
        password: 'Password123!',
        sendInvite: false,
      });
      assert.equal(r.status, 201);
      const agent = request.agent(app);
      const login = await agent.post('/api/auth/login').send({ email, password: 'Password123!' });
      assert.equal(login.status, 200);
      return { agent, user: r.body.user };
    };

    const { agent: manager, user: managerUser } = await createAccount(
      'Mona Manager',
      'mona@example.com',
      'manager'
    );
    const { agent: editor, user: editorUser } = await createAccount(
      'Evan Editor',
      'evan@example.com',
      'editor'
    );
    const { agent: viewer, user: viewerUser } = await createAccount(
      'Vera Viewer',
      'vera@example.com',
      'viewer'
    );
    const { agent: outsider } = await createAccount(
      'Oscar Outsider',
      'oscar@example.com',
      'editor'
    );

    // Admin creates Project Alpha and Project Beta
    const projA = await adminAgent.post('/api/projects').send({
      name: 'Project Alpha',
      description: 'Confidential Alpha',
      members: [{ userId: managerUser.id, projectRole: 'manager' }],
    });
    assert.equal(projA.status, 201);
    const alphaUuid = projA.body.project.uuid;

    const projB = await adminAgent.post('/api/projects').send({
      name: 'Project Beta',
      description: 'Isolated Beta',
    });
    assert.equal(projB.status, 201);
    const betaUuid = projB.body.project.uuid;

    // Manager CANNOT access Admin endpoints or unassigned Project Beta
    assert.equal((await manager.get('/api/admin/users')).status, 403);
    assert.equal((await manager.get(`/api/projects/${betaUuid}`)).status, 403);

    // Manager assigns Evan as editor and Vera as viewer in Project Alpha, but CANNOT assign manager
    assert.equal(
      (
        await manager.post(`/api/projects/${alphaUuid}/members`).send({
          email: 'oscar@example.com',
          projectRole: 'manager',
        })
      ).status,
      403
    );
    assert.equal(
      (
        await manager.post(`/api/projects/${alphaUuid}/members`).send({
          email: 'evan@example.com',
          projectRole: 'editor',
        })
      ).status,
      200
    );
    assert.equal(
      (
        await manager.post(`/api/projects/${alphaUuid}/members`).send({
          email: 'vera@example.com',
          projectRole: 'viewer',
        })
      ).status,
      200
    );

    // Editor uploads document into Project Alpha (/contracts folder)
    const upRes = await editor
      .post('/api/documents')
      .field('projectUuid', alphaUuid)
      .field('folder', '/contracts')
      .attach('file', Buffer.from('Alpha v1'), 'alpha.txt');
    assert.equal(upRes.status, 201);
    const docUuid = upRes.body.document.uuid;

    // Editor uploads v2 and adds comment; Outsider is strictly blocked (403)
    const v2Res = await editor
      .post(`/api/documents/${docUuid}/versions`)
      .field('note', 'Updated terms')
      .attach('file', Buffer.from('Alpha v2'), 'alpha-v2.txt');
    assert.equal(v2Res.status, 201);
    assert.equal(v2Res.body.currentVersion, 2);

    assert.equal(
      (await editor.post(`/api/documents/${docUuid}/comments`).send({ text: 'Reviewed v2' }))
        .status,
      201
    );
    assert.equal((await outsider.get(`/api/documents/${docUuid}/view`)).status, 403);

    // Viewer can preview v1 & v2, CANNOT upload, edit, version, comment, or download by default
    assert.equal((await viewer.get(`/api/documents/${docUuid}/view`)).text, 'Alpha v2');
    assert.equal((await viewer.get(`/api/documents/${docUuid}/view?version=1`)).text, 'Alpha v1');
    assert.equal((await viewer.get(`/api/documents/${docUuid}/download`)).status, 403);
    assert.equal(
      (await viewer.patch(`/api/documents/${docUuid}`).send({ originalName: 'hack.txt' })).status,
      403
    );
    assert.equal(
      (await viewer.post(`/api/documents/${docUuid}/comments`).send({ text: 'nope' })).status,
      403
    );

    // Admin grants Viewer explicit download permission -> now download succeeds (200)
    const permRes = await adminAgent
      .put(`/api/admin/permissions/documents/${docUuid}`)
      .send({
        userId: viewerUser.id,
        view: true,
        download: true,
        edit: false,
        upload: false,
        share: false,
        delete: false,
      });
    assert.equal(permRes.status, 200);
    assert.equal((await viewer.get(`/api/documents/${docUuid}/download`)).status, 200);

    // Manager can view Project Alpha audit log and Admin audit filters work
    const projAudit = await manager.get(`/api/audit/projects/${alphaUuid}`);
    assert.equal(projAudit.status, 200);
    assert.ok(projAudit.body.logs.length > 0);

    const adminAudit = await adminAgent.get('/api/admin/audit?action=DOCUMENT_VERSION_UPLOAD');
    assert.equal(adminAudit.status, 200);
    assert.equal(adminAudit.body.logs.length, 1);
    assert.equal(adminAudit.body.verification.valid, true);
  });

  it('sends thank-you signup emails and one-time email-bound Admin invite codes', async () => {
    const sentEmails = [];
    setMailTransporterForTest({
      async sendMail(mail) {
        sentEmails.push(mail);
      },
    });

    // Normal signup triggers welcome/thank-you email
    const regUser = await request(app).post('/api/auth/register').send({
      name: 'Grace Hopper',
      email: 'grace@example.com',
      password: 'Password123!',
      role: 'viewer',
    });
    assert.equal(regUser.status, 201);
    assert.equal(regUser.body.emailStatus, 'sent');
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, 'grace@example.com');
    assert.match(sentEmails[0].subject, /Thank You for Creating Your TrustVault Account/);

    // Existing admin sends a one-time Admin Invite Code to newadmin@example.com
    const bcrypt = (await import('bcryptjs')).default;
    await User.create({
      name: 'Root Admin',
      email: 'root-admin@example.com',
      passwordHash: await bcrypt.hash('Password123!', 10),
      role: 'admin',
    });
    const adminAgent = request.agent(app);
    assert.equal(
      (
        await adminAgent.post('/api/auth/login').send({
          email: 'root-admin@example.com',
          password: 'Password123!',
          expectedRole: 'admin',
        })
      ).status,
      200
    );

    const inviteRes = await adminAgent.post('/api/admin/admin-invites').send({
      email: 'newadmin@example.com',
    });
    assert.equal(inviteRes.status, 201);
    assert.equal(inviteRes.body.emailStatus, 'sent');
    assert.ok(inviteRes.body.inviteCode.startsWith('TV-'));
    assert.equal(sentEmails.length, 2);
    assert.equal(sentEmails[1].to, 'newadmin@example.com');
    assert.ok(sentEmails[1].text.includes(inviteRes.body.inviteCode));

    // Wrong email cannot use newadmin's one-time invite code
    const wrongEmailAttempt = await request(app).post('/api/auth/register').send({
      name: 'Impostor',
      email: 'impostor@example.com',
      password: 'Password123!',
      role: 'admin',
      adminInviteCode: inviteRes.body.inviteCode,
    });
    assert.equal(wrongEmailAttempt.status, 403);

    // Intended recipient registers as Admin with the one-time code and gets thank-you email
    const newAdminReg = await request(app).post('/api/auth/register').send({
      name: 'New Admin',
      email: 'newadmin@example.com',
      password: 'Password123!',
      role: 'admin',
      adminInviteCode: inviteRes.body.inviteCode,
    });
    assert.equal(newAdminReg.status, 201);
    assert.equal(newAdminReg.body.user.role, 'admin');
    assert.equal(newAdminReg.body.emailStatus, 'sent');
    assert.equal(sentEmails.length, 3);
    assert.equal(sentEmails[2].to, 'newadmin@example.com');
    assert.match(sentEmails[2].subject, /Thank You for Creating Your TrustVault Account/);

    // Reusing the same single-use code for another email fails
    const replayAttempt = await request(app).post('/api/auth/register').send({
      name: 'Replay',
      email: 'replay@example.com',
      password: 'Password123!',
      role: 'admin',
      adminInviteCode: inviteRes.body.inviteCode,
    });
    assert.equal(replayAttempt.status, 403);
  });

  it('supports Admin-to-User project deadlines, status updates to Admin notifications, share notes, and universal personal messages', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    const adminUser = await User.create({
      name: 'Admin Lead',
      email: 'admin.lead@example.com',
      passwordHash: await bcrypt.hash('Password123!', 10),
      role: 'admin',
    });
    const adminAgent = request.agent(app);
    assert.equal(
      (
        await adminAgent.post('/api/auth/login').send({
          email: adminUser.email,
          password: 'Password123!',
          expectedRole: 'admin',
        })
      ).status,
      200
    );

    const stdAgent = request.agent(app);
    assert.equal(
      (
        await stdAgent.post('/api/auth/register').send({
          name: 'Uma User',
          email: 'uma@example.com',
          password: 'Password123!',
          role: 'user',
        })
      ).status,
      201
    );
    const umaLogin = await stdAgent.post('/api/auth/login').send({
      email: 'uma@example.com',
      password: 'Password123!',
    });
    const umaId = umaLogin.body.user.id;

    const viewerAgent = request.agent(app);
    assert.equal(
      (
        await viewerAgent.post('/api/auth/register').send({
          name: 'Vic Viewer',
          email: 'vic@example.com',
          password: 'Password123!',
          role: 'viewer',
        })
      ).status,
      201
    );
    await viewerAgent.post('/api/auth/login').send({
      email: 'vic@example.com',
      password: 'Password123!',
    });

    const outsiderAgent = request.agent(app);
    assert.equal(
      (
        await outsiderAgent.post('/api/auth/register').send({
          name: 'Out Sider',
          email: 'outsider.proj@example.com',
          password: 'Password123!',
          role: 'user',
        })
      ).status,
      201
    );
    await outsiderAgent.post('/api/auth/login').send({
      email: 'outsider.proj@example.com',
      password: 'Password123!',
    });

    // Admin creates a project with deadline and assigns Uma directly from Admin Users endpoint
    const deadlineIso = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
    const projRes = await adminAgent.post('/api/projects').send({
      name: 'Compliance Delivery',
      description: 'Submit final compliance bundle',
      deadline: deadlineIso,
    });
    assert.equal(projRes.status, 201);
    const projectUuid = projRes.body.project.uuid;

    const assignRes = await adminAgent.post(`/api/admin/users/${umaId}/assign-project`).send({
      projectUuid,
      projectRole: 'editor',
      deadline: deadlineIso,
      assignmentNote: 'Complete review by deadline',
    });
    assert.equal(assignRes.status, 200);

    // Uma sees assignment, deadline, instructions, and PROJECT_ASSIGNED notification
    const umaProjects = await stdAgent.get('/api/projects');
    assert.equal(umaProjects.status, 200);
    assert.equal(umaProjects.body.projects.length, 1);
    assert.equal(umaProjects.body.projects[0].myProjectRole, 'editor');
    assert.equal(umaProjects.body.projects[0].myWorkStatus, 'not_started');
    assert.equal(umaProjects.body.projects[0].myAssignmentNote, 'Complete review by deadline');
    assert.ok(umaProjects.body.projects[0].myDeadline);

    // Outsider cannot update Uma's project status (403)
    const outsiderStatusAttempt = await outsiderAgent
      .patch(`/api/projects/${projectUuid}/my-status`)
      .send({ workStatus: 'submitted', statusNote: 'Fake' });
    assert.equal(outsiderStatusAttempt.status, 403);

    // Uma updates status to In Process, then Submitted -> notifies Admin notification history
    const inProcRes = await stdAgent.patch(`/api/projects/${projectUuid}/my-status`).send({
      workStatus: 'in_progress',
      statusNote: 'Drafting section 2',
    });
    assert.equal(inProcRes.status, 200);
    assert.equal(inProcRes.body.label, 'In Process');

    const submitRes = await stdAgent.patch(`/api/projects/${projectUuid}/my-status`).send({
      workStatus: 'submitted',
      statusNote: 'Final bundle uploaded',
    });
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.body.label, 'Submitted');

    const adminNotifs = await adminAgent.get('/api/notifications');
    assert.equal(adminNotifs.status, 200);
    const statusNotifs = adminNotifs.body.notifications.filter(
      (n) => n.type === 'PROJECT_STATUS_UPDATED'
    );
    assert.equal(statusNotifs.length, 2);
    assert.match(statusNotifs[0].title, /Submitted/);
    assert.match(statusNotifs[0].message, /role: editor/i);

    // Project document upload by Editor also sends DOCUMENT_PROGRESS notification to Admin
    // (including Admins whose legacy DB document lacks an explicit status field)
    await User.updateOne({ _id: adminUser._id }, { $unset: { status: 1 } });
    const projDocRes = await stdAgent
      .post('/api/documents')
      .field('projectUuid', projectUuid)
      .attach('file', Buffer.from('Project deliverable draft'), 'deliverable.txt');
    assert.equal(projDocRes.status, 201);
    const adminNotifsAfterUpload = await adminAgent.get('/api/notifications');
    assert.ok(
      adminNotifsAfterUpload.body.notifications.some(
        (n) => n.type === 'DOCUMENT_PROGRESS' && n.projectUuid === projectUuid
      )
    );
    await User.updateOne({ _id: adminUser._id }, { $set: { status: 'active' } });

    // Any owner/admin can share a doc with a personal message, and Viewer receives personal message
    const docUp = await stdAgent
      .post('/api/documents')
      .attach('file', Buffer.from('Secret report'), 'report.txt');
    assert.equal(docUp.status, 201);
    const docUuid = docUp.body.document.uuid;

    const shareRes = await stdAgent.post(`/api/shares/documents/${docUuid}`).send({
      email: 'vic@example.com',
      permission: 'view',
      message: 'Please verify section 1 carefully',
    });
    assert.equal(shareRes.status, 201);
    assert.equal(shareRes.body.share.message, 'Please verify section 1 carefully');

    const vicShared = await viewerAgent.get('/api/documents/shared-with-me');
    assert.equal(vicShared.status, 200);
    assert.equal(vicShared.body.documents[0].personalMessage, 'Please verify section 1 carefully');

    // Viewer can also send a personal message to Admin (eligible for everyone),
    // while Viewer still CANNOT attach/grant shares on unauthorized docs (G1/G4 preserved)
    const msgRes = await viewerAgent.post('/api/notifications/message').send({
      recipientEmail: adminUser.email,
      subject: 'Review update',
      message: 'Section 1 verified on report.txt',
      documentUuid: docUuid,
    });
    assert.equal(msgRes.status, 201);

    const viewerGrantAttempt = await viewerAgent.post('/api/notifications/message').send({
      recipientEmail: 'outsider.proj@example.com',
      message: 'Trying to share without permission',
      documentUuid: docUuid,
      grantPermission: 'download',
    });
    assert.equal(viewerGrantAttempt.status, 403);
  });

  it('allows non-admin roles to request project assignment and lets Admin approve/assign safely', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    await User.create({
      name: 'Admin Approver',
      email: 'admin.approver@example.com',
      passwordHash: await bcrypt.hash('Password123!', 10),
      role: 'admin',
    });

    const adminAgent = request.agent(app);
    assert.equal(
      (
        await adminAgent.post('/api/auth/login').send({
          email: 'admin.approver@example.com',
          password: 'Password123!',
          expectedRole: 'admin',
        })
      ).status,
      200
    );

    const editorAgent = request.agent(app);
    assert.equal(
      (
        await editorAgent.post('/api/auth/register').send({
          name: 'Eli Editor',
          email: 'eli@example.com',
          password: 'Password123!',
          role: 'editor',
        })
      ).status,
      201
    );
    await editorAgent.post('/api/auth/login').send({
      email: 'eli@example.com',
      password: 'Password123!',
    });

    // Editor asks Admin for a project assignment
    const reqRes = await editorAgent.post('/api/projects/request-assignment').send({
      projectName: 'Cloud Migration Vault',
      requestedRole: 'editor',
      reason: 'Need workspace to upload migration docs',
    });
    assert.equal(reqRes.status, 201);
    const requestId = reqRes.body.request.id;

    // Non-admin cannot decide project assignment requests (403)
    const selfApprove = await editorAgent
      .post(`/api/admin/project-requests/${requestId}/decide`)
      .send({ decision: 'approve' });
    assert.equal(selfApprove.status, 403);

    // Admin sees the request and approves by creating & assigning the project
    const listRes = await adminAgent.get('/api/projects/assignment-requests');
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.requests.length, 1);

    const approveRes = await adminAgent
      .post(`/api/admin/project-requests/${requestId}/decide`)
      .send({
        decision: 'approve',
        projectUuid: '__new__',
        projectRole: 'editor',
        decisionNote: 'Welcome aboard',
      });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.status, 'approved');

    // Eli now sees the assigned project in /api/projects and receives PROJECT_ASSIGNED notification
    const eliProjects = await editorAgent.get('/api/projects');
    assert.equal(eliProjects.status, 200);
    assert.equal(eliProjects.body.projects.length, 1);
    assert.equal(eliProjects.body.projects[0].name, 'Cloud Migration Vault');
    assert.equal(eliProjects.body.projects[0].myProjectRole, 'editor');
  });

  it('supports Admin user deletion (preserving audit chain) and System Settings enforcement', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    const adm = await User.create({
      name: 'Sys Admin',
      email: 'sysadmin@example.com',
      passwordHash: await bcrypt.hash('Password123!', 10),
      role: 'admin',
    });

    const adminAgent = request.agent(app);
    assert.equal(
      (
        await adminAgent.post('/api/auth/login').send({
          email: 'sysadmin@example.com',
          password: 'Password123!',
          expectedRole: 'admin',
        })
      ).status,
      200
    );

    const { agent: tempAgent, user: tempUser } = await registerAndAgent({
      name: 'Temp Member',
      email: 'temp@example.com',
    });
    const up = await tempAgent
      .post('/api/documents')
      .attach('file', Buffer.from('Temp file'), 'temp.txt');
    assert.equal(up.status, 201);

    // Admin cannot delete own account (400)
    assert.equal((await adminAgent.delete(`/api/admin/users/${adm._id}`)).status, 400);

    // Admin deletes temp user -> user & GridFS file removed while audit chain stays valid
    const delRes = await adminAgent.delete(`/api/admin/users/${tempUser.id}`);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.deleted, true);
    assert.equal((await tempAgent.get('/api/auth/me')).status, 401);

    const verification = await verifyAuditChain();
    assert.equal(verification.valid, true);

    // Admin disables public self-registration and enforces access request reason
    const cfgRes = await adminAgent.put('/api/admin/settings').send({
      allowSelfRegistration: false,
      requireAccessRequestReason: true,
      defaultShareExpiryHours: 24,
      maxUploadSizeMb: 15,
    });
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.body.settings.allowSelfRegistration, false);

    const blockedReg = await request(app).post('/api/auth/register').send({
      name: 'Blocked Signup',
      email: 'blocked@example.com',
      password: 'Password123!',
      role: 'user',
    });
    assert.equal(blockedReg.status, 403);
  });

  it('allows Editors and users to update personal profile and change password without role escalation', async () => {
    const editorAgent = request.agent(app);
    assert.equal(
      (
        await editorAgent.post('/api/auth/register').send({
          name: 'Ed Editor',
          email: 'ed.prof@example.com',
          password: 'Password123!',
          role: 'editor',
        })
      ).status,
      201
    );
    await editorAgent.post('/api/auth/login').send({
      email: 'ed.prof@example.com',
      password: 'Password123!',
    });

    // Updating profile name works and strictly ignores attempted role/status escalation
    const profRes = await editorAgent.patch('/api/auth/profile').send({
      name: 'Edward Editor Updated',
      role: 'admin',
      status: 'suspended',
    });
    assert.equal(profRes.status, 200);
    assert.equal(profRes.body.user.name, 'Edward Editor Updated');
    assert.equal(profRes.body.user.role, 'editor');
    assert.equal(profRes.body.user.status, 'active');

    // Wrong currentPassword rejected (401)
    const badPwd = await editorAgent.post('/api/auth/change-password').send({
      currentPassword: 'WrongPassword!',
      newPassword: 'NewStrongPassword!99',
    });
    assert.equal(badPwd.status, 401);

    // Valid password change succeeds and authenticates with new password
    const okPwd = await editorAgent.post('/api/auth/change-password').send({
      currentPassword: 'Password123!',
      newPassword: 'NewStrongPassword!99',
    });
    assert.equal(okPwd.status, 200);

    await editorAgent.post('/api/auth/logout');
    const relogin = await editorAgent.post('/api/auth/login').send({
      email: 'ed.prof@example.com',
      password: 'NewStrongPassword!99',
      expectedRole: 'editor',
    });
    assert.equal(relogin.status, 200);
  });

  it('allows direct edit shares for Editors while keeping G1 privacy and G4 owner-only delete/share', async () => {
    const { agent: owner } = await registerAndAgent({
      name: 'Owner',
      email: 'owner.shareedit@example.com',
    });

    const editor = request.agent(app);
    await editor.post('/api/auth/register').send({
      name: 'Eddie',
      email: 'eddie.edit@example.com',
      password: 'Password123!',
      role: 'editor',
    });
    await editor.post('/api/auth/login').send({
      email: 'eddie.edit@example.com',
      password: 'Password123!',
    });

    const viewer = request.agent(app);
    await viewer.post('/api/auth/register').send({
      name: 'Vicky',
      email: 'vicky.view@example.com',
      password: 'Password123!',
      role: 'viewer',
    });
    await viewer.post('/api/auth/login').send({
      email: 'vicky.view@example.com',
      password: 'Password123!',
    });

    const up = await owner
      .post('/api/documents')
      .attach('file', Buffer.from('Draft v1'), 'draft.txt');
    assert.equal(up.status, 201);
    const docUuid = up.body.document.uuid;

    // Cannot grant edit share to read-only Viewer (400)
    const badViewerShare = await owner.post(`/api/shares/documents/${docUuid}`).send({
      email: 'vicky.view@example.com',
      permission: 'edit',
    });
    assert.equal(badViewerShare.status, 400);

    // Share with Editor using edit permission -> Editor can rename, version, comment, NOT delete
    const goodEditorShare = await owner.post(`/api/shares/documents/${docUuid}`).send({
      email: 'eddie.edit@example.com',
      permission: 'edit',
      message: 'Please edit section 2',
    });
    assert.equal(goodEditorShare.status, 201);

    const sharedList = await editor.get('/api/documents/shared-with-me');
    assert.equal(sharedList.status, 200);
    assert.equal(sharedList.body.documents[0].canEdit, true);

    const renameRes = await editor
      .patch(`/api/documents/${docUuid}`)
      .send({ originalName: 'draft-edited.txt', folder: '/edited' });
    assert.equal(renameRes.status, 200);

    const v2Res = await editor
      .post(`/api/documents/${docUuid}/versions`)
      .attach('file', Buffer.from('Draft v2'), 'draft-v2.txt');
    assert.equal(v2Res.status, 201);

    assert.equal((await editor.delete(`/api/documents/${docUuid}`)).status, 403);

    // Viewer still cannot view unshared private doc between Owner & Editor (G1)
    assert.equal((await viewer.get(`/api/documents/${docUuid}`)).status, 403);
    assert.equal((await viewer.get(`/api/documents/${docUuid}/view`)).status, 403);
  });

  it('supports Editor inline content editing + feedback notifications and Viewer version history + gated downloads + personal activity log', async () => {
    const { agent: owner } = await registerAndAgent({
      name: 'Doc Owner',
      email: 'docowner.v2@example.com',
    });

    const editor = request.agent(app);
    await editor.post('/api/auth/register').send({
      name: 'Ada Editor',
      email: 'ada.editor@example.com',
      password: 'Password123!',
      role: 'editor',
    });
    await editor.post('/api/auth/login').send({
      email: 'ada.editor@example.com',
      password: 'Password123!',
    });

    const viewer = request.agent(app);
    await viewer.post('/api/auth/register').send({
      name: 'Vikram Viewer',
      email: 'vikram.viewer@example.com',
      password: 'Password123!',
      role: 'viewer',
    });
    await viewer.post('/api/auth/login').send({
      email: 'vikram.viewer@example.com',
      password: 'Password123!',
    });

    const up = await owner
      .post('/api/documents')
      .attach('file', Buffer.from('Original draft v1'), 'policy.txt');
    assert.equal(up.status, 201);
    const docUuid = up.body.document.uuid;

    // Share edit to Editor and view-only to Viewer
    assert.equal(
      (
        await owner.post(`/api/shares/documents/${docUuid}`).send({
          email: 'ada.editor@example.com',
          permission: 'edit',
        })
      ).status,
      201
    );
    assert.equal(
      (
        await owner.post(`/api/shares/documents/${docUuid}`).send({
          email: 'vikram.viewer@example.com',
          permission: 'view',
        })
      ).status,
      201
    );

    // Editor edits content inline -> creates v2, then leaves feedback notifying Owner
    const editContentRes = await editor
      .put(`/api/documents/${docUuid}/content`)
      .send({ content: 'Updated policy text v2', note: 'Clarified clause 2' });
    assert.equal(editContentRes.status, 200);
    assert.equal(editContentRes.body.currentVersion, 2);

    const fbRes = await editor
      .post(`/api/documents/${docUuid}/comments`)
      .send({ text: 'Ready for review' });
    assert.equal(fbRes.status, 201);

    const ownerNotifs = await owner.get('/api/notifications');
    assert.ok(ownerNotifs.body.notifications.some((n) => n.type === 'DOCUMENT_COMMENT'));
    assert.ok(ownerNotifs.body.notifications.some((n) => n.type === 'DOCUMENT_PROGRESS'));

    // Viewer views document + version history (v1 & v2), blocked from inline edit & download (403)
    const viewerMeta = await viewer.get(`/api/documents/${docUuid}`);
    assert.equal(viewerMeta.status, 200);
    assert.equal(viewerMeta.body.document.versions.length, 2);
    assert.equal((await viewer.get(`/api/documents/${docUuid}/view`)).text, 'Updated policy text v2');
    assert.equal((await viewer.get(`/api/documents/${docUuid}/view?version=1`)).text, 'Original draft v1');
    assert.equal(
      (await viewer.put(`/api/documents/${docUuid}/content`).send({ content: 'Hack' })).status,
      403
    );
    assert.equal((await viewer.get(`/api/documents/${docUuid}/download`)).status, 403);

    // Owner upgrades Viewer share to download -> Viewer downloads v2 (200) and checks personal activity log
    await owner.post(`/api/shares/documents/${docUuid}`).send({
      email: 'vikram.viewer@example.com',
      permission: 'download',
    });
    assert.equal((await viewer.get(`/api/documents/${docUuid}/download`)).status, 200);

    const viewerActivity = await viewer.get('/api/audit/my');
    assert.equal(viewerActivity.status, 200);
    const actions = viewerActivity.body.logs.map((l) => l.action);
    assert.ok(actions.includes('VIEW'));
    assert.ok(actions.includes('DOWNLOAD'));
    assert.ok(actions.includes('ACCESS_DENIED'));

    // Dedicated Viewer History lists authorized revisions only (never leaks unrelated private files)
    await owner.post('/api/documents').attach('file', Buffer.from('Secret unshared'), 'unshared.txt');
    const histRes = await viewer.get('/api/documents/viewer-history');
    assert.equal(histRes.status, 200);
    assert.equal(histRes.body.history.length, 2);
    assert.ok(histRes.body.history.every((h) => h.documentUuid === docUuid && h.canDownload === true));
  });
});
