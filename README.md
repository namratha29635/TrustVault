# TrustVault

> **Zero-trust confidential document sharing** — every access check, permission boundary (`view` / `download` / `edit`), instant revocation, and audit log entry is enforced on the server.

- **Live App:** [https://trustvault-g2xb.onrender.com](https://trustvault-g2xb.onrender.com)
- **Tech Stack:** MongoDB + GridFS · Express · React + Vite · Node.js (`>= 20`) · PWA

---

## 1. Quick Start for Evaluators

### Live Testing ([https://trustvault-g2xb.onrender.com](https://trustvault-g2xb.onrender.com))
- **User / Editor / Viewer:** Self-register directly on [/register](https://trustvault-g2xb.onrender.com/register) (choose any role card, then sign in on `/login`).
- **Admin & Manager Verification:**
  - **Admin login:** *Provided in the challenge submission form* (or seed your own locally in Step 4 below via `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env` + `npm run migrate`).
  - Once signed in as **Admin**, open **Admin → Users** to assign projects, deadlines, and roles (`Manager`, `Editor`, `Viewer`), or open **Admin → Requests** to generate a one-time **Admin Invite Code**.

### 60-Second Security Verification
1. **G1 (Private by Default):** Sign in as User A → upload a file → copy its document URL (`/api/documents/:uuid`). Sign in as User B (or Admin) in an Incognito window and hit `/view` or `/download` → blocked with **403** and logged as `ACCESS_DENIED`.
2. **G3 (View vs Download):** Share with User B as **View Only** → `/view` opens inline preview, while `/download` returns **403**.
3. **G2 (Instant Revocation):** Share a file or token link → click **Revoke** (or **Revoke All Access**) → replay the old link/ID immediately → returns **403** with `Cache-Control: no-store, private`.
4. **G5 (Tamper-Evident Audit):** Open **Audit Trail** (`/audit` or `/admin/audit`) → confirm sequential **SHA-256 hash chain verification** and no edit/delete controls.

---

## 2. Roles & Core Features

| Role | Capabilities |
|---|---|
| **Admin** | System overview & incoming role progress feed, user/project management, deadlines, one-time Admin invite codes, full audit ledger verification, security events |
| **Manager** | Manage assigned projects, add/remove members, assign `editor`/`viewer` roles inside project scope, approve access requests, project audit logs |
| **Editor** | Upload docs, **Edit Received Docs** (inline text edits + file version uploads `v1`, `v2`), organize folders, add feedback comments, update project status |
| **Viewer** | **View Documents**, read-only **View Document History**, search & inline preview, download only when permitted, request access, personal activity history |
| **User** | Private document vault, granular sharing (`view` / `download` / `edit` + expiry), instant revocation, per-document audit inspection |

---

## 3. Security Guarantees (G1–G5)

- **G1 — Zero Unauthorized Access:** Files sit in **MongoDB GridFS** under UUID v4 IDs (no public folder or static URLs); every read checks `resolveDocumentAccess()` in `server/src/services/authzService.js`.
- **G2 — Immediate Revocation:** Revoking updates `revokedAt` in MongoDB right away; revoked share tokens remain dead permanently even if re-shared.
- **G3 — Server-Enforced Permissions:** Strict separation between `/view` (`inline`) and `/download` (`attachment`), plus `.html`/`.svg` Stored XSS neutralization (`text/plain` + `default-src 'none'; sandbox`).
- **G4 — Owner-Only Management:** Share, revoke, delete, and document audit endpoints enforce ownership / Admin / authorized Manager scope on the server.
- **G5 — Tamper-Evident Audit Ledger:** Serialized sequence numbers + SHA-256 `prevHash → entryHash` chaining, Mongoose mutation-blocking pre-hooks, and live `verifyAuditChain()` integrity verification.

---

## 4. Run Locally

```bash
git clone https://github.com/namratha29635/TrustVault.git
cd TrustVault
npm run install:all
cp .env.example .env
```

Set these required values in `.env`:
- `MONGODB_URI` — MongoDB connection string
- `SESSION_SECRET` — random string (`32+` characters)
- `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` — seeds your Admin account during `npm run migrate`
- *(Optional)* `ADMIN_SIGNUP_CODE` (for `/register` Admin card) and `SMTP_*` (for email alerts)

Run migrations, security tests, and the app:
```bash
npm run migrate   # Syncs indexes & seeds initial Admin if ADMIN_* vars are set
npm test          # Runs 22 automated security & role tests (in-memory MongoDB)
npm run build     # Builds React + Vite frontend into client/dist
npm start         # Serves API + built frontend at http://localhost:5000
```

*(For dev hot-reload, run `npm run dev:server` and `npm run dev:client` and open `http://localhost:5173`.)*

---

## 5. Additional Challenge Docs

- **[THREATS.md](THREATS.md)** — Threat matrix (`T1`–`T16`), proving tests, and honest scope/residual risks
- **[PROMPTS.md](PROMPTS.md)** — Where AI output was wrong and what was fixed during engineering
