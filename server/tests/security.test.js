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
});
