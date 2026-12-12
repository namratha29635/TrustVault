# TrustVault — Zero-Trust Confidential Document Sharing

**Live Deployed Application:** [https://trustvault-g2xb.onrender.com](https://trustvault-g2xb.onrender.com)  
**Stack:** MongoDB + GridFS · Express · React + Vite · Node.js (`>= 20`) · Installable PWA

TrustVault is a zero-trust confidential document-sharing platform where **every authorization decision, permission boundary (`view`, `download`, `edit`), instant revocation, and audit log entry is enforced strictly on the server** against live MongoDB state—never hidden UI buttons or public file links.

---

## 1. The Problem Solved
Most file-sharing prototypes only hide download/delete buttons in the frontend while keeping files in predictable `/uploads` folders, issuing static links, or letting browser caches leak revoked files. Any user who calls the API with a guessed ID or stale URL can still reach the file.

TrustVault eliminates these flaws at the backend:
- Uploaded bytes sit exclusively inside **MongoDB GridFS** keyed by unguessable UUID v4 IDs (zero static folders or public URLs).
- Every metadata, `/view`, `/download`, version-history, and share-token request runs live server-side authorization checks.
- Revoking access terminates every path immediately and disables caching (`Cache-Control: no-store, no-cache, must-revalidate, private`).
- Every security event writes an immutable, sequentially numbered, **SHA-256 hash-chained** ledger entry.

---

## 2. Core Zero-Trust Guarantees (G1–G5)

| Guarantee | What It Enforces on the Server | Proof (`server/tests/security.test.js`) |
|---|---|---|
| **G1 — No Unauthorized Access** | Files are private by default in GridFS. Guessing UUIDs, replaying API URLs, or even using an **Admin** account cannot read unshared private file bytes (`403` + `ACCESS_DENIED`). | `G1: keeps uploaded documents private by default and blocks unauthorized users`, `supports Admin governance...` |
| **G2 — Immediate Revocation** | Revoking a share (or **Revoke All Access**) sets `revokedAt` immediately, invalidates share tokens permanently (even after re-sharing), and denies future `/view`, `/download`, or `/token` calls right away. | `G2: revokes access immediately across document ID, download link, and share token`, `enforces share expiration...` |
| **G3 — Server-Enforced Permission Levels** | `view` allows inline browser preview (`/view`) only; hitting `/download` (`Content-Disposition: attachment`) returns `403` unless `download` or ownership is granted. Project Viewers are likewise blocked from downloads unless explicitly permitted. | `G3: enforces view vs download permission levels on the server`, `enforces Project isolation...` |
| **G4 — Owner-Only Management Controls** | Sharing, listing active recipients, revoking shares, deleting documents, and reading document audit trails require ownership (or Admin / explicitly authorized Manager scope). | `G4: restricts share, revoke, delete, and audit inspection to document owner` |
| **G5 — Complete, Tamper-Evident Audit Trail** | Serialized monotonic `sequence` numbers + SHA-256 `prevHash -> entryHash` chaining across `REGISTER`, `LOGIN`, `LOGIN_FAILED`, `LOGOUT`, `UPLOAD`, `SHARE`, `REVOKE`, `VIEW`, `DOWNLOAD`, `DELETE`, `ACCESS_DENIED`, and role/project events. Zero `PUT`/`PATCH`/`DELETE` routes + Mongoose mutation hooks + `verifyAuditChain()`. | `G5: writes exact append-only, hash-chained audit logs and detects DB tampering` |

---

## 3. What Works Right Now (All 5 Roles + Security Hardening)

- **Admin (`/admin/*`):** System overview with live **Incoming Role Progress & Notifications** feed, user lifecycle management (create, invite setup links, one-time email-bound Admin invite codes, assign projects + deadlines, role changes, suspend/deactivate with live session kickout, delete), project management & assignment approvals, document/permission oversight, full audit ledger with integrity check, security event triage, and configurable upload limits.
- **Manager (`/projects`, `/requests`):** Manage assigned projects, add/remove members, assign `editor` / `viewer` roles inside assigned projects, manage project documents & permissions, approve/deny access requests, and review project-specific audit logs.
- **Editor (`/`, `/shared`, `/projects`):** Upload private or project documents, use **Edit Received Docs** (`/shared`) to edit authorized text documents inline or upload/replace versions (`v1`, `v2`, …), organize folders, leave feedback comments notifying owners/project stakeholders, update project progress (`Not Started` → `In Process` → `Submitted`), and view personal activity logs.
- **Viewer (`/shared`, `/history`, `/projects`):** Dedicated **View Documents** (`/shared`) and read-only **View Document History** (`/history`), inline preview & search, permission-gated downloads only when granted, access request workflow, and **My Activity History** (`/audit`).
- **Standard User (`/`):** Personal zero-trust vault for uploading, sharing (`view` / `download` / `edit` + optional expiry + custom notes), revoking access immediately, and inspecting per-document audit trails.
- **Real-Time Alerts & Security Hardening:**
  - Server-Sent Events (`/api/notifications/stream`) + optional SMTP email alerts (`ACCESS_REQUEST`, `PROJECT_ASSIGNED`, `PROJECT_STATUS_UPDATED`, `DOCUMENT_PROGRESS`, `DOCUMENT_COMMENT`, `PERSONAL_MESSAGE`).
  - Stored XSS protection neutralizing active `.html`/`.svg` files to `text/plain` with `Content-Security-Policy: default-src 'none'; sandbox` on `/view`.
  - Auth rate limiting, MongoDB-backed sessions (`connect-mongo`), session regeneration on login, and installable PWA (`client/public/sw.js` enforces network-only on `/api/*` so revoked files are never cached offline).

---

## 4. Evaluator Guide — Checking Admin Details & Testing Roles

### Testing on the Live Site ([https://trustvault-g2xb.onrender.com](https://trustvault-g2xb.onrender.com))
1. **Register Standard / Editor / Viewer Roles Directly:**
   - Open [https://trustvault-g2xb.onrender.com/register](https://trustvault-g2xb.onrender.com/register).
   - Pick **Private Vault User**, **Editor**, or **Viewer** and create test accounts cleanly (after signup, sign in via `/login`).
2. **Testing Admin & Manager Flows:**
   - Self-registration of **Admin** accounts is blocked unless the evaluator supplies the configured `ADMIN_SIGNUP_CODE` (server-side constant-time check via `crypto.timingSafeEqual`) or uses a one-time Admin invite code generated by an existing Admin inside **Admin → Requests / Admin Invites** (`/admin/requests`).
   - *Note for security:* Production credentials and secrets are never committed to GitHub. When evaluating your own local instance (see below), set `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD`, and `ADMIN_SIGNUP_CODE` in `.env` and run `npm run migrate` to seed your Admin account immediately, then use **Admin → Users** to create/promote Managers or generate one-time Admin invites.
   - *(On the live submission form, evaluator test access / invite code can be provided privately outside the public repo if needed.)*

### Quick Security Verification Checklist (Live or Local)
1. **G1 Test:** Upload a private file as User A → copy its `/api/documents/:uuid` URL → sign in as User B (or Admin) in an Incognito window → attempt `/view` or `/download` → verify **HTTP 403** and an `ACCESS_DENIED` entry in User A's audit log.
2. **G3 Test:** Share that file with User B as **View Only** → User B can preview `/view`, while `/download` returns **HTTP 403**.
3. **G2 Test:** Share with a tokenized link or direct access → click **Revoke** (or **Revoke All Access**) → replay the old share URL, doc URL, and `/download` URL as User B → verify **immediate HTTP 403**.
4. **G5 Test:** Open **Audit Trail** (`/audit` or `/admin/audit`) → confirm **Hash Chain Verified** badge and zero edit/delete controls.

---

## 5. How to Run Locally on Your Machine

### Prerequisites
- **Node.js `>= 20`** (tested on Node `v22.15.0`)
- A **MongoDB** database (local MongoDB or free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster)

### Setup Steps
1. **Clone & install all dependencies:**
   ```bash
   git clone https://github.com/namratha29635/TrustVault.git
   cd TrustVault
   npm run install:all
   ```
2. **Configure environment variables:**
   Copy `.env.example` to `.env` at the project root:
   ```bash
   cp .env.example .env
   ```
   Minimum variables to set in `.env`:
   - `MONGODB_URI` — MongoDB connection string
   - `SESSION_SECRET` — random string (`>= 32` characters in production)
   - `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` — seeds an Admin user when running `npm run migrate`
   - `ADMIN_SIGNUP_CODE` *(optional)* — invite secret if registering Admin via `/register`
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` *(optional)* — enables real email notifications
3. **Run database migrations (indexes + Admin seed):**
   ```bash
   npm run migrate
   ```
4. **Run the automated security test suite (`22/22` tests using `mongodb-memory-server`):**
   ```bash
   npm test
   ```
5. **Start the application:**
   - **Development mode** (two terminals):
     ```bash
     npm run dev:server
     npm run dev:client
     ```
     Open `http://localhost:5173`.
   - **Single-origin production build locally:**
     ```bash
     npm run build
     npm start
     ```
     Open `http://localhost:5000`.

---

## 6. Project Structure & Challenge Documentation

```text
trustvault/
├── client/                     # React + Vite frontend + self-hosted @fontsource typography + PWA
├── server/
│   ├── src/
│   │   ├── config/             # Environment validation + MongoDB/GridFS connection
│   │   ├── middleware/         # Session auth guard (with live suspended check) & error handler
│   │   ├── models/             # User, Document, DocumentShare, AuditLog, Project, Notification, SecurityEvent, ...
│   │   ├── routes/             # auth, documents, shares, audit, projects, requests, notifications, admin
│   │   ├── services/           # authzService, auditService, storageService, notificationService, securityEventService
│   │   └── scripts/migrate.js  # Index sync, Admin seeding & legacy status backfill
│   └── tests/security.test.js  # 22-test security, revocation, XSS, audit chain & RBAC test suite
├── render.yaml                 # Single-origin Render deployment Blueprint
├── THREATS.md                  # Threat matrix (T1–T16), proving tests & honest residual risks
└── PROMPTS.md                  # Engineering log (Entries 1–14): AI mistakes caught & fixed
```

- Read **[THREATS.md](THREATS.md)** for the complete attack surface matrix (`T1`–`T16`) and honest scope/residual risks.
- Read **[PROMPTS.md](PROMPTS.md)** for all 14 real bugs and architectural pitfalls caught during development and testing.
