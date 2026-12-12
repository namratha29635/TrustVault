# AI Prompts & Engineering Log (`PROMPTS.md`)

How AI (**Antigravity**) was used to build **TrustVault**, the real security, database, and UI flaws caught in AI-generated code, and how each one was fixed and verified.

---

## 1. Split Hosting Cookie Failure in Incognito Windows
- **AI mistake:** Suggested hosting React on Vercel and Express on Render using cross-origin CORS cookies.
- **Why it broke:** Private/incognito browsers (Safari ITP, Chrome Incognito) block or partition third-party cookies, breaking server-side sessions.
- **Fix:** Served the built `client/dist` bundle from the **same Express origin** (`app.set('trust proxy', 1)`, `HttpOnly`, `SameSite=Lax`, `Secure` cookies) via `render.yaml`.

## 2. Static `./uploads` Path Risk (G1 / G2 & Ephemeral Disks)
- **AI mistake:** Standard Express file examples write files to `./uploads` and serve static paths.
- **Why it broke:** Static URLs risk bypassing live revocation checks, and free PaaS containers wipe local disks on redeploy.
- **Fix:** Stored all files inside **MongoDB GridFS** (`storageService.js`) keyed by UUID v4 IDs, streamed only after `resolveDocumentAccess()` passes, with `Cache-Control: no-store, private`.

## 3. Deprecated `multer` 1.x Dependency
- **AI mistake:** Initialized `server/package.json` with `multer@^1.4.5-lts.1`, triggering vulnerability/deprecation warnings.
- **Fix:** Upgraded to `multer@^2.0.0` (`^2.5.0`) and re-verified upload flows with `security.test.js`.

## 4. Audit Gaps on Revoked Tokens & Deleted Docs (G5)
- **AI mistake:** (a) Early `resolveShareTokenForUser()` returned `doc: null` on revoked tokens so `ACCESS_DENIED` logs lost the document name/UUID; (b) `/api/audit/my` queried live `Document` IDs so deleted docs vanished from audit trails; (c) token checks were copy-pasted across 3 routes.
- **Fix:** Resolved `doc` internally before returning `403`, stored `documentOwnerId` on `AuditLog`, extracted `resolveAndGuardShareToken` (`routes/shares.js`), and added regression test #8.

## 5. Stored XSS on Inline `.html` / `.svg` Previews
- **AI mistake:** Streamed uploaded MIME types inline on `/view`, allowing uploaded HTML/SVG `<script>` payloads to execute in the viewer's authenticated origin.
- **Fix:** Added `X-Content-Type-Options: nosniff` and forced active types (`text/html`, `image/svg+xml`, JS, XML) to `text/plain; charset=utf-8` + `Content-Security-Policy: default-src 'none'; sandbox` (test #7).

## 6. Hash-Chain Sequence Race Condition & `actorId: null` Crash (G5)
- **AI mistake:** Parallel `recordAudit()` writes reading `sequence` concurrently could collide, and `AuditLog.actorId` being `required: true` crashed when logging failed logins for unknown emails.
- **Fix:** Serialized writes through an async `writeQueue` (`auditService.js`), made `actorId` nullable (`default: null`), and normalized `computeEntryHash()`.

## 7. Signup Auto-Login & Rate-Limiter ESM Hoisting Bug
- **AI mistake:** `/register` initially created an active session immediately instead of prompting login, and `createAuthLimiter()` checked `NODE_ENV === 'test'` at module import time (before test `before()` hooks ran, breaking tests 8+ with `429`).
- **Fix:** Removed auto-session from `/register` and replaced the import-time branch with runtime `skip: () => process.env.NODE_ENV === 'test'`.

## 8. Role Expansion Without Breaking G1 / G3 / G4 (`viewer-history` Fix)
- **AI mistake:** When adding `GET /api/documents/viewer-history`, `.populate('ownerId')` turned `doc.ownerId` from an `ObjectId` into an object, causing `doc.ownerId.equals()` in `authzService.js` to throw `500 TypeError` (caught by test #22).
- **Fix:** Normalized IDs (`doc.ownerId?._id || doc.ownerId`), scoped Managers strictly to assigned projects, and kept project Viewers blocked from `/download` unless explicitly granted.

## 9. Legacy Admin Missing `status` Field Dropping Notifications
- **AI mistake:** Notification queries filtered strictly on `User.find({ status: 'active' })`. Live DB testing showed earlier seeded `admin@trustvault.local` lacked a `status` field (`undefined`), silently skipping progress alerts for Admin while notifying newer admin accounts.
- **Fix:** Updated queries (`notificationService.js`, `routes/projects.js`) to `{ status: { $nin: ['suspended', 'deactivated'] } }`, backfilled legacy users in `migrate.js`, and added a regression assertion in test #17.

## 10. Bright Mode Contrast & Chrome `datetime-local` Validation Trap
- **AI mistake:** (a) `.btn-ghost-light` kept white `#f8fafc` text against Bright Mode's light navbar; (b) `<input type="datetime-local">` triggered Chrome native *"Please enter a valid value"* blocks when only a date was picked, shifted Edit deadlines via `.toISOString().slice(0, 16)`, and double-clicking **Assign Project** created duplicate projects.
- **Fix:** Switched button contrast to CSS theme vars, built `DeadlinePicker.jsx` (`date` + `time` defaulting to `23:59`, quick presets, local timezone parsing), and added `assignSubmitting` button locking.

## 11. Render `NODE_ENV=production` Build Trap & Safe PWA Caching
- **AI mistake:** (a) Render exports `NODE_ENV=production` during builds too, causing `npm install --prefix client` to skip `vite` (`devDependencies`); (b) standard PWA service workers cache GET calls, risking offline leaks of revoked documents (**G2**).
- **Fix:** Added `--include=dev` for `client/` in root `package.json`, bundled `@fontsource` fonts locally to preserve strict `default-src 'self'` CSP, and wrote network-only `/api/*` rules in `client/public/sw.js`.
