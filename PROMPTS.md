# AI Prompts & Engineering Review Log (`PROMPTS.md`)

This log tracks how AI assistance was used to build **TrustVault**, where initial AI suggestions had security, architectural, or edge-case flaws, and what was changed to fix and verify them.

---

## Entry 1 — Stack & Deployment Cookie Strategy (Private-Window Compatibility)
- **Context:** Choosing how to deploy a MERN app (React + Express + MongoDB) so that server-side `HttpOnly` session cookies work reliably when evaluators test the live URL in a private/incognito window on another device.
- **What the AI initially suggested / defaulted to:** Splitting React onto a static host (e.g., Vercel) and Express onto a separate API domain (e.g., Render), using CORS with `credentials: true`.
- **What was wrong:** Modern browsers (Safari ITP, Chrome Incognito, Firefox ETP) aggressively block or partition third-party cookies across different domains (`*.vercel.app` vs `*.onrender.com`), which can silently break login in private windows.
- **What we did:** Configured Express (`server/src/app.js`) to serve the compiled `client/dist` bundle from the **same origin** in production (with `app.set('trust proxy', 1)` and `SameSite=Lax`, `HttpOnly`, `Secure` cookies), while keeping Vite's `/api` proxy for local dev. Added `render.yaml` for single-service deployment.

## Entry 2 — File Storage Architecture (No Static Paths, Survives Redeploys)
- **Context:** Designing document upload and retrieval in Express.
- **What the AI initially risked:** Typical MERN file-upload patterns use `multer.diskStorage({ destination: './uploads' })` and serve files via `express.static` or predictable file paths.
- **What was wrong:** (1) Free PaaS containers use ephemeral disks, so uploaded files vanish after a redeploy/sleep; (2) any static folder or predictable path risks bypassing server-side authorization and revocation checks (violating **G1** and **G2**).
- **What we did:** Stored file payloads inside **MongoDB GridFS** (`server/src/services/storageService.js`) keyed by unguessable UUIDs, with zero static routes or public URLs. Every `/view` and `/download` streams directly from GridFS only after `resolveDocumentAccess()` passes, and sets `Cache-Control: no-store, no-cache, must-revalidate, private` so revoked documents cannot be served from browser cache.

## Entry 3 — Dependency Security Catch (`multer` 1.x Deprecation)
- **Context:** Installing backend dependencies in `server/package.json`.
- **What was wrong:** The generated `server/package.json` pinned `multer@^1.4.5-lts.1`, which produced an npm deprecation warning during installation (`Multer 1.x is impacted by a number of vulnerabilities, which have been patched in 2.x`).
- **What we did:** Upgraded `multer` to `^2.0.0` (`npm install multer@^2.0.0 --prefix server`) and re-ran the full test suite to verify file uploads still pass without warnings.

## Entry 4 — Audit Trail Gaps on Revoked Share Tokens & Deleted Documents
- **Context:** Reviewing `server/src/services/authzService.js`, `server/src/routes/shares.js`, and `server/src/routes/audit.js` against **G5** ("every security-relevant action... no gaps") and owner audit visibility.
- **What was wrong:**
  1. In the first draft of `resolveShareTokenForUser`, when a share token was `revoked` or belonged to another user, the function returned `doc: null` immediately before looking up the `Document`. As a result, `ACCESS_DENIED` entries for revoked share-link replays had no `documentUuid`/`documentName`, so the document owner couldn't see failed replay attempts on their document's audit trail.
  2. In `/api/audit/my`, logs were matched by querying active `Document` UUIDs owned by the user. Once an owner deleted a document, prior `SHARE` / `VIEW` / `DOWNLOAD` / `REVOKE` events on that document disappeared from `/api/audit/my`.
  3. Share-token validation/refusal logic was copy-pasted across three routes in `shares.js` (and one edit missed updating two of the copies).
- **What we did:**
  1. Updated `resolveShareTokenForUser` to resolve `doc` internally for audit attribution while still refusing `403` to the caller.
  2. Added `documentOwnerId` to `AuditLog` (`server/src/models/AuditLog.js` & `auditService.js`) so owners retain complete audit visibility even after deleting a document.
  3. Extracted a single `resolveAndGuardShareToken` helper in `server/src/routes/shares.js` and added an automated regression test (`retains owner audit history after document deletion and logs revoked token replays`) in `server/tests/security.test.js`.

## Entry 5 — Stored XSS via Inline Viewing of HTML/SVG Uploads
- **Context:** Implementing `/api/documents/:uuid/view` with `Content-Disposition: inline` so users with `view` permission can preview files in the browser.
- **What was wrong:** Allowing arbitrary MIME types to be served inline with `Content-Type: text/html` or `image/svg+xml` on the same origin enables Stored XSS (an attacker uploads a malicious `.html` or `.svg` containing `<script>` and shares it with a colleague to run JS in their authenticated session).
- **What we did:** In `streamGridFsToResponse()` (`server/src/services/storageService.js`), added `X-Content-Type-Options: nosniff` on all responses and explicitly downgraded active MIME types (`text/html`, `image/svg+xml`, `application/xhtml+xml`, `text/xml`, JS) to `Content-Type: text/plain; charset=utf-8` with `Content-Security-Policy: default-src 'none'; sandbox` during inline `/view`. Verified with an automated test in `server/tests/security.test.js`.

## Entry 6 — Audit Chain Race Condition Under Concurrent Requests
- **Context:** Designing a tamper-evident hash chain (`prevHash` -> `entryHash`) in MongoDB.
- **What was wrong:** A naive implementation that reads `AuditLog.findOne().sort({ sequence: -1 })` and inserts in parallel async handlers would fork `prevHash` and collide on unique `sequence` under concurrent requests.
- **What we did:** Serialized all `recordAudit()` writes through an in-process promise queue (`writeQueue` in `server/src/services/auditService.js`) with error-resilient continuation and implemented `verifyAuditChain()` to detect any sequence gaps or out-of-band DB edits.

## Entry 7 — Auto-Login After Signup UX/Security Mismatch
- **Context:** Testing the account registration flow in the browser.
- **What was wrong:** `POST /api/auth/register` initially created an active session immediately and redirected straight to the dashboard without prompting the user to sign in or showing confirmation notifications.
- **What we did:** Removed session creation from `/register` (`server/src/routes/auth.js`), updated `RegisterPage.jsx` to redirect to `/login` with an `"Account created successfully! Please sign in to continue."` notification, and added explicit sign-in/sign-out notifications via `AuthContext.jsx`. Updated `security.test.js` to assert `401` on `/api/auth/me` immediately after registration until explicit login.

## Entry 8 — ES Module Import-Order Bug in Rate Limiter Test Bypass
- **Context:** Adding new security tests (`security.test.js`) after requiring explicit login per user.
- **What was wrong:** `createAuthLimiter()` in `server/src/routes/auth.js` checked `process.env.NODE_ENV === 'test'` once at module import time. Because ESM `import` statements hoist before `before()` hooks run, `NODE_ENV` was not yet `'test'` when `auth.js` loaded — causing tests 8–10 to hit HTTP `429 Too Many Requests` once requests crossed 30.
- **What we did:** Replaced the import-time conditional with `express-rate-limit`'s dynamic `skip: () => process.env.NODE_ENV === 'test'` option so test mode bypasses rate limiting reliably at request time while keeping production/dev rate limiting active.

## Entry 9 — Preserving G1/G3/G4 While Adding Project & Manager RBAC
- **Context:** Extending TrustVault with Projects, Managers, Editors, Viewers, and granular permissions.
- **What we had to guard against:** Naively giving `manager` or `editor` system-wide permissions—or letting project `viewer` members download project files by default—would violate **G1** (no unauthorized cross-resource access), **G3** (view-only users cannot download), and **G4** (owner-only/authorized management).
- **What we did:** Scoped `canManageProject()` strictly to projects where the user holds `projectRole === 'manager'` (blocking `admin` routes and unassigned projects with `403`), blocked Managers from assigning the `manager` role, and updated `resolveDocumentAccess()` so project `viewer` members still have `canDownload: false` unless granted explicit `download` permission via share or `permissionOverrides`.

## Entry 10 — Auditing Unknown-Email Failed Logins Without Breaking Hash Chain
- **Context:** Logging `LOGIN_FAILED` events for both invalid passwords and unknown emails into `AuditLog`.
- **What was wrong:** `AuditLog.actorId` was marked `required: true` and `computeEntryHash()` called `String(payload.actorId)`, which would fail schema validation when someone attempted to log in with a non-existent email (`actorId: null`).
- **What we did:** Made `AuditLog.actorId` optional (`default: null`) and normalized `actorId: payload.actorId ? String(payload.actorId) : null` inside `computeEntryHash()`, allowing failed logins for unknown emails to be recorded into the same SHA-256 hash chain and escalated in `SecurityEvent`.


