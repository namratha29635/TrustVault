# TrustVault

A zero-trust confidential document-sharing application built with the **MERN** stack (MongoDB + GridFS, Express, React, Node.js). Every authorization check, permission boundary (`view` vs `download`), immediate revocation, and append-only audit entry is enforced server-side.

---

## Core Guarantees Implemented

- **G1 — Private by Default & Zero Unauthorized Access:** Uploaded files are stored in MongoDB GridFS (no local static folder, no public bucket URLs). Every metadata, preview, and download request passes through `resolveDocumentAccess` (`server/src/services/authzService.js`).
- **G2 — Immediate Revocation:** Revoking a share updates `revokedAt` in MongoDB immediately. All paths (`/api/documents/:uuid`, `/view`, `/download`, and `/api/shares/token/:token*`) query live DB state and return `Cache-Control: no-store, private`. Previously issued share tokens stay dead permanently even if access is later re-granted.
- **G3 — Server-Enforced Permission Levels:** `view` allows inline streaming (`/view`), while `/download` (`Content-Disposition: attachment`) strictly requires `permission === 'download'` or ownership.
- **G4 — Owner-Only Controls:** Sharing, listing shares, revoking, deleting, and reading a document's audit trail require ownership (`doc.ownerId === req.user._id`) or `admin` role.
- **G5 — Tamper-Evident Append-Only Audit Trail:** Every `REGISTER`, `LOGIN`, `LOGOUT`, `UPLOAD`, `SHARE`, `REVOKE`, `VIEW`, `DOWNLOAD`, `DELETE`, and `ACCESS_DENIED` event writes an immutable, sequentially numbered, SHA-256 hash-chained `AuditLog` entry (`prevHash` -> `entryHash`).

---

## Project Structure

```text
trustvault/
├── client/                 # React + Vite frontend
├── server/                 # Express API, GridFS streaming, authz, audit chain
│   ├── src/
│   │   ├── config/         # Env validation + MongoDB/GridFS connection
│   │   ├── models/         # User, Document, DocumentShare, AuditLog
│   │   ├── middleware/     # Session auth guard & centralized error handler
│   │   ├── services/       # authzService, auditService, storageService
│   │   ├── routes/         # auth, documents, shares, audit
│   │   └── scripts/        # migrate.js (indexes + optional admin seed)
│   └── tests/              # Automated security test suite (node --test)
├── THREATS.md              # Threat model + proving tests
└── PROMPTS.md              # AI usage & error-correction log
```

---

## Running Locally

### Prerequisites
- Node.js `>= 20` (tested on Node `v22.15.0`)
- A MongoDB database (e.g., free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster)

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Configure Environment
Copy `.env.example` to `.env` at the project root and set your values:
```bash
cp .env.example .env
```
Required variables:
- `MONGODB_URI` — MongoDB connection string
- `SESSION_SECRET` — random string (at least 32 characters in production)
- `PORT` — defaults to `5000`
- `MAX_FILE_SIZE_MB` — defaults to `10`

Optional variables:
- `ADMIN_SIGNUP_CODE` — secret invite code required when selecting the **Admin** role card on `/register`
- `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` — seeds an initial Admin account during `npm run migrate`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — enables real email notifications alongside live in-app SSE notifications

### 3. Run Database Migrations (Indexes + Optional Admin Seed)
```bash
npm run migrate
```

### 4. Run Automated Security Tests
Tests use `mongodb-memory-server` so they run cleanly without touching your production database:
```bash
npm test
```

### 5. Run in Development
Start the backend and frontend dev servers in two terminals:
```bash
npm run dev:server
npm run dev:client
```
Open `http://localhost:5173`. Vite proxies `/api/*` to `http://localhost:5000`.

### 6. Build & Run Production Mode Locally
```bash
npm run build
NODE_ENV=production npm start
```
Express serves both `/api/*` and the compiled React bundle from `client/dist` on a single origin (`http://localhost:5000`).

---

## Deploying to Production (e.g., Render / Railway)

Deploy as a single full-stack Node web service (recommended so session cookies remain strictly same-origin across private/incognito browsers):
- **Build Command:** `npm run install:all && npm run build && npm run migrate` (or run `npm run migrate` once via shell / build step if `MONGODB_URI` is present at build time, or `npm run install:all && npm run build` and `npm run migrate && npm start` as start command)
- **Start Command:** `npm run migrate && npm start`
- **Environment Variables:** `NODE_ENV=production`, `MONGODB_URI`, `SESSION_SECRET`, `MAX_FILE_SIZE_MB=10`
