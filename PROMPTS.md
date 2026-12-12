# AI Prompts & Engineering Review Log (`PROMPTS.md`)

This log documents how AI tools (**Antigravity**) were used while building **TrustVault**, **where AI-generated defaults were wrong, incomplete, or insecure**, and **what I changed, fixed, and verified** across architecture, server-side security guarantees (**G1–G5**), database behavior, UI/UX, and deployment.

---

## Quick Evaluator Summary (Where AI Got It Wrong & What I Fixed)

| # | Area | Flaw / Gap in Initial AI Output | Fix & Verification |
|---|---|---|---|
| **1** | Session Cookies & Hosting | Suggested splitting React (Vercel) + Express (Render), breaking cookies in incognito/private browsers | Served `client/dist` from the **same Express origin** (`trust proxy`, `SameSite=Lax`, `HttpOnly`, `Secure`) via `render.yaml` |
| **2** | File Storage (G1/G2) | Risked local `./uploads` static path (loses files on PaaS redeploy, bypasses live auth checks) | Stored files inside **MongoDB GridFS** with unguessable UUIDs + `Cache-Control: no-store, private` |
| **3** | Dependencies | Pinned deprecated `multer@^1.4.5-lts.1` with known advisories | Upgraded to `multer@^2.0.0` (`^2.5.0` currently) and re-verified uploads in `security.test.js` |
| **4** | Audit Completeness (G5) | Revoked token replays lost `documentUuid`; deleting a doc hid prior owner audit logs; duplicated guard logic | Resolved `doc` before denying `403`, stored `documentOwnerId` on `AuditLog`, extracted `resolveAndGuardShareToken` |
| **5** | Stored XSS on `/view` | Streamed `.html` / `.svg` inline with executable MIME types on the app origin | Forced `X-Content-Type-Options: nosniff`, downgraded active MIME types to `text/plain` + `CSP: default-src 'none'; sandbox` |
| **6** | Hash-Chain Concurrency | Parallel `recordAudit()` writes reading `sequence` simultaneously could collide or fork `prevHash` | Serialized all `AuditLog` writes through an async `writeQueue` + verified with `verifyAuditChain()` |
| **7** | Signup Auth UX | `/register` initially auto-logged in without notifying the user or requiring explicit sign-in | Removed auto-session from `/register`, redirected to `/login` with flash alert + welcome notification |
| **8** | Rate Limiter ESM Bug | Evaluated `NODE_ENV === 'test'` at import time before test hooks ran, causing tests 8+ to fail `429` | Switched to dynamic `skip: () => process.env.NODE_ENV === 'test'` in `routes/auth.js` |
| **9** | Project & Role RBAC (G1/G3) | Risked giving Managers global scope or letting Project Viewers download files | Scoped `canManageProject()` to assigned projects only; blocked `download` for Viewers unless explicitly granted |
| **10** | Unknown-Email `LOGIN_FAILED` | `AuditLog.actorId` was `required: true`, crashing audit inserts when logging unknown-email brute-force tries | Allowed `actorId: null` on `AuditLog`, normalized inside `computeEntryHash()`, and logged `SecurityEvent` |
| **11** | Populated ID `TypeError` | `doc.ownerId.equals()` threw `500 TypeError` when `GET /api/documents/viewer-history` populated `ownerId` | Normalized `ownerId?._id \|\| ownerId` & `projectId?._id \|\| projectId` in `authzService.js` + test #22 |
| **12** | Silent Missed Admin Alerts | Querying `status: 'active'` skipped legacy seeded `admin@trustvault.local` (`status` field missing) | Changed filter to `status: { $nin: ['suspended', 'deactivated'] }`, backfilled DB, added regression test |
| **13** | Bright Mode & `datetime-local` | White text made `Log in` invisible in Bright Mode; `<input type="datetime-local">` blocked forms in Chrome & shifted UTC | Fixed CSS theme vars; built `DeadlinePicker` (`date` + `time`, presets, local TZ helper) + double-submit lock |
| **14** | Render Build & PWA Security | `NODE_ENV=production` skips `vite` in `devDependencies`; naive PWA service workers cache `/api/` docs offline | Added `--include=dev` for `client/` in `install:all`; wrote network-only `/api/*` rule in `client/public/sw.js` |

---

## Detailed Engineering Log

### Entry 1 — Stack & Deployment Cookie Strategy (Private-Window Compatibility)
- **Context:** Choosing how to deploy a MERN app (React + Express + MongoDB) so that server-side `HttpOnly` session cookies work reliably when evaluators test the live URL in a private/incognito window on another device.
- **What the AI initially suggested:** Splitting React onto a static host (e.g., Vercel) and Express onto a separate API domain (e.g., Render), using CORS with `credentials: true`.
- **What was wrong:** Modern browsers (Safari ITP, Chrome Incognito, Firefox ETP) block or partition third-party cookies across different domains, which silently breaks login in private windows.
- **What I did:** Configured Express (`server/src/app.js`) to serve the compiled `client/dist` bundle from the **same origin** in production (with `app.set('trust proxy', 1)` and `SameSite=Lax`, `HttpOnly`, `Secure` cookies), while keeping Vite's `/api` proxy for local dev. Added `render.yaml` for single-service deployment.

### Entry 2 — File Storage Architecture (No Static Paths, Survives Redeploys)
- **Context:** Designing document upload and retrieval in Express.
- **What the AI initially risked:** Saving files via `multer.diskStorage({ destination: './uploads' })` or static URLs.
- **What was wrong:** (1) Free cloud containers use ephemeral filesystems, so uploaded files vanish after a redeploy/restart; (2) any static folder or predictable path risks bypassing server-side authorization and revocation checks (violating **G1** and **G2**).
- **What I did:** Stored file payloads inside **MongoDB GridFS** (`server/src/services/storageService.js`) keyed by unguessable UUID v4 IDs, with zero static routes or public URLs. Every `/view` and `/download` streams directly from GridFS only after `resolveDocumentAccess()` passes, and sets `Cache-Control: no-store, no-cache, must-revalidate, private` so revoked documents cannot be served from browser cache.

### Entry 3 — Dependency Security Catch (`multer` 1.x Deprecation)
- **Context:** Installing backend dependencies in `server/package.json`.
- **What was wrong:** The generated `server/package.json` pinned `multer@^1.4.5-lts.1`, triggering an npm deprecation/vulnerability warning during installation.
- **What I did:** Upgraded `multer` to `2.x` and re-ran the full test suite to verify file uploads still pass without warnings.

### Entry 4 — Audit Trail Gaps on Revoked Share Tokens & Deleted Documents
- **Context:** Auditing `server/src/services/authzService.js`, `server/src/routes/shares.js`, and `server/src/routes/audit.js` against **G5** ("no gaps") and owner visibility.
- **What was wrong:**
  1. In the first draft of `resolveShareTokenForUser`, replaying a revoked or wrong-user token returned `doc: null` immediately before resolving the `Document`, leaving `ACCESS_DENIED` entries without `documentUuid`/`documentName`.
  2. `/api/audit/my` queried active `Document` UUIDs owned by the user—so deleting a document erased prior `SHARE`/`VIEW`/`DOWNLOAD`/`REVOKE` logs from the owner's view.
  3. Share-token validation logic was duplicated across three endpoints in `shares.js`.
- **What I did:**
  1. Updated `resolveShareTokenForUser` to resolve `doc` internally for audit attribution while still returning `403`.
  2. Added `documentOwnerId` to `AuditLog` (`server/src/models/AuditLog.js` & `auditService.js`) so owners retain complete history even after deleting a document.
  3. Extracted a shared `resolveAndGuardShareToken` helper in `server/src/routes/shares.js` and added an automated regression test in `server/tests/security.test.js`.

### Entry 5 — Stored XSS via Inline Viewing of HTML/SVG Uploads
- **Context:** Implementing `/api/documents/:uuid/view` with `Content-Disposition: inline` so users with `view` permission can preview files in the browser.
- **What was wrong:** Serving uploaded `text/html` or `image/svg+xml` files inline on the app origin enables Stored XSS inside an authenticated colleague's session.
- **What I did:** In `streamGridFsToResponse()` (`server/src/services/storageService.js`), added `X-Content-Type-Options: nosniff` on all responses and downgraded active MIME types (`text/html`, `image/svg+xml`, `application/xhtml+xml`, `text/xml`, JS) to `Content-Type: text/plain; charset=utf-8` with `Content-Security-Policy: default-src 'none'; sandbox`. Proved with test #7 in `server/tests/security.test.js`.

### Entry 6 — Audit Chain Race Condition Under Concurrent Requests
- **Context:** Designing a tamper-evident hash chain (`prevHash` → `entryHash`) in MongoDB.
- **What was wrong:** Parallel async handlers calling `AuditLog.findOne().sort({ sequence: -1 })` concurrently could read the same `sequence` and collide or fork `prevHash`.
- **What I did:** Serialized all `recordAudit()` writes through an in-process promise queue (`writeQueue` in `server/src/services/auditService.js`) with error-resilient continuation and added `verifyAuditChain()` to detect any sequence gaps or out-of-band DB tampering.

### Entry 7 — Auto-Login After Signup UX/Security Mismatch
- **Context:** Testing the account registration flow in the browser.
- **What was wrong:** `POST /api/auth/register` initially created an active session immediately and skipped the login prompt.
- **What I did:** Removed session creation from `/register` (`server/src/routes/auth.js`), redirected `RegisterPage.jsx` to `/login` with `"Account created successfully! Please sign in to continue."`, and verified in `security.test.js` that `/api/auth/me` returns `401` after registration until explicit login.

### Entry 8 — ES Module Import-Order Bug in Rate Limiter Test Bypass
- **Context:** Expanding `security.test.js` above 30 auth requests across test cases.
- **What was wrong:** `createAuthLimiter()` evaluated `process.env.NODE_ENV === 'test'` once at module load time, before test `before()` hooks set `NODE_ENV`, triggering HTTP `429 Too Many Requests` on later tests.
- **What I did:** Replaced the load-time branch with `express-rate-limit`'s runtime `skip: () => process.env.NODE_ENV === 'test'` option so test runs stay reliable without weakening production brute-force throttling.

### Entry 9 — Preserving G1/G3/G4 While Adding Project & Role RBAC
- **Context:** Extending TrustVault with Admin, Manager, Editor, and Viewer project workflows.
- **What had to be prevented:** Giving `manager` or `editor` global document permissions—or letting project `viewer` members download files—would violate **G1**, **G3**, and **G4**.
- **What I did:** Scoped `canManageProject()` strictly to projects where the user holds `projectRole === 'manager'` (blocking unassigned projects with `403`), blocked Managers from assigning `manager`, and enforced `canDownload: false` for project Viewers unless explicit `download` permission is granted (`security.test.js` test #15).

### Entry 10 — Auditing Unknown-Email Failed Logins Without Breaking Hash Chain
- **Context:** Recording `LOGIN_FAILED` events for both invalid passwords and unknown emails.
- **What was wrong:** `AuditLog.actorId` was `required: true`, causing unknown-email login attempts (`actorId: null`) to fail schema validation instead of entering the audit chain and triggering `SecurityEvent` brute-force detection.
- **What I did:** Made `AuditLog.actorId` nullable (`default: null`) and normalized `actorId` inside `computeEntryHash()`.

### Entry 11 — Populated Object `TypeError` in `authzService.js` (`viewer-history`)
- **Context:** Adding `GET /api/documents/viewer-history` (`server/src/routes/documents.js`) for Viewers to review authorized revision history without leaking private files.
- **What was wrong:** The route used `.populate('ownerId', 'name email')` and `.populate('projectId', 'uuid name')` before passing documents to `resolveDocumentAccess()` and `canManageDocument()`, causing `.equals()` on populated `ObjectId` objects to throw `500 TypeError` when running test #22.
- **What I did:** Normalized both IDs cleanly (`doc.ownerId?._id || doc.ownerId` and `doc.projectId?._id || doc.projectId`) in `server/src/services/authzService.js`, placed `/viewer-history` before `/:uuid`, and verified `22/22` tests passing.

### Entry 12 — Legacy Admin Account Missing `status` Field Missed Progress Notifications
- **Context:** Testing Editor/Viewer project status updates (`Not Started` → `In Process` → `Submitted`) and verifying notifications arrived for `admin@trustvault.local`.
- **What was wrong:** Querying MongoDB directly revealed that `admin@trustvault.local` (seeded before account `status` management was added) had `status: undefined`. Meanwhile, `notificationService.js` and `routes/projects.js` queried strictly for `User.find({ status: 'active' })`, causing newer admin accounts to receive progress alerts while `admin@trustvault.local` silently missed them.
- **What I did:** Changed recipient queries to `{ status: { $nin: ['suspended', 'deactivated'] } }`, updated `server/src/scripts/migrate.js` to set `status: 'active'` and backfill any legacy user records missing `status`, ran the backfill, and added an automated regression assertion in `security.test.js` (`test #17`) simulating an Admin lacking `status`.

### Entry 13 — Bright Mode Contrast Bug, Chrome `datetime-local` Trap & Double-Assign
- **Context:** End-to-end manual UI testing across Bright/Dark modes and Admin project assignment.
- **What was wrong:**
  1. `.btn-ghost-light` kept fixed `#f8fafc` white text over the light navbar in Bright Mode, making **Log in** unreadable.
  2. `<input type="datetime-local">` triggered Chrome's native *"Please enter a valid value"* validation block whenever an Admin picked a date without manually completing time/AM-PM segments, and Edit modals converted stored deadlines via `.toISOString().slice(0, 16)` (shifting local IST times by 5.5 hours).
  3. Clicking **Assign Project** rapidly twice submitted duplicate `POST /api/projects` calls (`assignSubmitting` lock was missing).
- **What I did:** Switched `.public-stage-3d .btn-ghost-light` to theme variables (`client/src/index.css`), created a shared `DeadlinePicker` (`client/src/components/DeadlinePicker.jsx`) with separate `date` + `time` inputs (auto-defaulting time to `23:59`), 1-click presets, and local timezone conversion (`isoToLocalDeadline`), and added `assignSubmitting` button locking plus an explicit green `Updated ✓` feedback state on project status updates (`ProjectsWorkspacePage.jsx`).

### Entry 14 — Render `NODE_ENV=production` Build Trap & Security-Safe PWA Caching
- **Context:** Preparing single-origin Render deployment (`render.yaml`) and mobile PWA support (`client/public/sw.js`).
- **What was wrong:**
  1. Render sets `NODE_ENV=production` globally during builds too; running plain `npm install --prefix client` skips `devDependencies` (`vite` and `@vitejs/plugin-react`), breaking `npm run build`.
  2. Standard service worker recipes cache GET responses automatically, which would dangerously serve cached `/api/` document metadata or file bytes after an owner revokes access (**G2** violation).
  3. External Google Fonts links would violate strict `Helmet` CSP (`defaultSrc: ["'self'"]`).
- **What I did:** Updated root `package.json` `install:all` to `npm install --prefix server && npm install --include=dev --prefix client`, bundled `@fontsource/space-grotesk`, `@fontsource/plus-jakarta-sans`, and `@fontsource/jetbrains-mono` locally with Vite, and wrote `client/public/sw.js` to bypass cache completely for all `/api/*` and navigation routes so revoked access always fails live against the server.
