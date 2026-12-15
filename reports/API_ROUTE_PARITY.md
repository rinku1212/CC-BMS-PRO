# CC BMS PRO — Express vs. Cloudflare Worker API Route Parity Matrix

**Audit Date:** 2026-12-15  
**Express Backend:** `server/apiApp.ts` + `server/authService.ts`  
**Cloudflare Worker:** `cloudflare/worker.ts` + `cloudflare/workerHelpers.ts`

Every `/api/*` endpoint implemented in Express is now implemented identically in the Cloudflare Worker with shared request validation, error codes, RBAC roles, Dhaka timezone defaults, customer matching, ref counter atomicity, settings snapshots, and security headers.

| Method & Route | Auth / Min Role | Express (`server/`) | Cloudflare Worker (`cloudflare/`) | Automated Test Coverage |
| :--- | :--- | :--- | :--- | :--- |
| `GET /api/health` | Public (`{ok:true}` only) | Implemented | Implemented | `v31_audit`, `v32` |
| `GET /api/auth/status` | Public (no secrets exposed) | Implemented | Implemented | `v32` |
| `POST /api/auth/bootstrap-admin` | Public while `0` admins exist (`409` after) | Implemented (`BEGIN IMMEDIATE`) | Implemented (`UNIQUE` + admin count guard) | `v31`, `v32` |
| `POST /api/auth/login` | Public (5-fail lockout -> `429`) | Implemented | Implemented (D1 persistent lockout) | `v32` |
| `POST /api/auth/firebase` | Public (RS256 JWKS + user/allowlist check) | Implemented | Implemented | `v32` |
| `POST /api/auth/logout` | Optional Bearer (bumps `token_version`) | Implemented | Implemented | `v32` |
| `GET /api/auth/me` | Authenticated (`admin\|staff\|viewer`) | Implemented | Implemented | `v32` |
| `GET / POST / PATCH /api/auth/users*` | `admin` (`403` otherwise) | Implemented | Implemented | `v32` |
| `GET /api/customers` | Authenticated | Implemented | Implemented | `v31`, `v32` |
| `POST /api/customers/check-duplicate` | Authenticated | Implemented | Implemented | `v31`, `v32` |
| `GET /api/customers/:id/profile` | Authenticated | Implemented | Implemented | `v31`, `v32` |
| `POST / PATCH /api/customers*` | `admin \| staff` | Implemented | Implemented | `v31`, `v32` |
| `DELETE /api/customers/:id` | `admin` | Implemented (`403` on protected links) | Implemented (`403` on protected links) | `v32` |
| `GET / POST / PATCH /api/projects*` | Read: Auth; Write: `admin \| staff` | Implemented | Implemented | `v32` |
| `GET / POST / PATCH /api/site-visits*` | Read: Auth; Write: `admin \| staff` | Implemented | Implemented | `v31`, `v32` |
| `GET / POST / PATCH /api/followups*` | Read: Auth; Write: `admin \| staff` | Implemented | Implemented | `v32` |
| `GET /api/documents` | Authenticated | Implemented | Implemented | `v31`, `v32` |
| `POST /api/documents` | `admin \| staff` (25MB body, 10MB raw file) | Local FS + SHA-256 | R2 `put` -> `head` verify -> D1 + rollback | `v31`, `v32` |
| `GET /api/documents/:id/file` | Authenticated (`Authorization: Bearer`) | Streams local file (`nosniff` + `sandbox`) | Streams R2 object (`nosniff` + `sandbox`) | `v31`, `v32` |
| `PATCH /api/documents/:id` | `admin \| staff` | Implemented | Implemented | `v32` |
| `DELETE /api/documents/:id` | `admin` (`403` if Final/Approved/protected) | Implemented | Implemented (deletes D1 + R2 key) | `v32` |
| `POST /api/documents/reconcile` | `admin` | Implemented (local `uploads/`) | Implemented (D1 vs R2 `DOCS_BUCKET.list`) | `v32` |
| `GET /api/next-ref` | Authenticated (read-only preview) | Implemented | Implemented | `v31`, `v32` |
| `GET / POST / DELETE /api/quotations*` | Read: Auth; Write: `staff`; Delete: `admin` | Implemented + `settings_snapshot_json` | Implemented + `settings_snapshot_json` | `v31`, `v32` |
| `PATCH /api/quotations/:id/status` | `admin \| staff` (`409` Final/Approved revert) | Implemented | Implemented | `v31`, `v32` |
| `GET / POST / DELETE /api/agreements*` | Read: Auth; Write: `staff`; Delete: `admin` | Implemented + `settings_snapshot_json` | Implemented + `settings_snapshot_json` | `v31`, `v32` |
| `PATCH /api/agreements/:id/status` | `admin \| staff` (`409` Final/Approved revert) | Implemented | Implemented | `v31`, `v32` |
| `GET /api/worker-categories` | Authenticated | Implemented (14 seeded categories) | Implemented (14 seeded + D1 auto-seed) | `v31`, `v32` |
| `GET / POST / PATCH / DELETE /api/workers*` | Read: Auth; Write: `staff`; Delete: `admin` | Implemented + skills/dupe/import/logs/docs | Implemented + skills/dupe/import/logs/docs | `v32` |
| `GET /api/settings/:key` | Authenticated | Implemented | Implemented | `v32` |
| `PUT /api/settings/:key` | `admin` (`403` otherwise) | Implemented | Implemented | `v31`, `v32` |
| `GET /api/backup` | `admin` (`403` otherwise) | JSON + local `uploads/` base64 | D1 JSON + R2 `DOCS_BUCKET` base64 | `v31`, `v32` |
| `POST /api/restore` | `admin` (25MB body limit) | Atomic SQLite TX + binary rollback | D1 batched writes + R2 upload & failure cleanup | `v31`, `v32` |
