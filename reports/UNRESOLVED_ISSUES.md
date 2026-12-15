# CC BMS PRO — Unresolved Audit Findings (`A–I`)

**Audit Date:** 2026-12-15  
**Scope:** Independent audit of unresolved engineering risks `A` through `I` from the prior pre-implementation engineering report.

---

## Summary Register

| Item | Area | Status | Severity | Summary |
| :--- | :--- | :--- | :--- | :--- |
| **A** | Cloudflare Worker vs Express API Parity | **FAIL** | **Critical** | `cloudflare/worker.ts` implements ~6 routes vs ~30+ in `server/apiApp.ts` |
| **B** | SQLite Runtime Schema vs D1 Migrations | **FAIL** | **High** | `server/db.ts` `ALTER TABLE` columns missing from `migrations/0001..0003.sql` |
| **C** | Server-Side Authentication & RBAC | **FAIL** | **Critical** | Zero auth/session/RBAC middleware on Express & Worker `/api/*` endpoints |
| **D** | D1 Configuration & Migration Readiness | **FAIL** | **High** | `cloudflare/wrangler.toml` contains placeholder `database_id` |
| **E** | Cloudflare R2 Bucket (`DOCS_BUCKET`) Lifecycle | **FAIL** | **High** | Bound in `wrangler.toml`, completely unused in `cloudflare/worker.ts` |
| **F** | Worker Categories Seed Parity | **FAIL** | **Medium** | Express seeds 14 `worker_categories`; `migrations/` seeds `0` rows |
| **G** | Backup/Restore Binary Cleanup & R2 Parity | **FAIL** | **Medium** | `overwrite` mode leaves orphan files on disk; Worker lacks backup/restore |
| **H** | `.gitignore` Protection for DB/Uploads/Backups | **PASS (Fixed)** | **Resolved** | Added `data/`, `*.db*`, `uploads/`, `.backups/` to `.gitignore` during audit |
| **I** | API Validation, Rate Limiting & Security Headers | **FAIL** | **High** | No rate limiting, `X-Powered-By` exposed, missing CSP/HSTS on app origin |

---

## Detailed Findings

### Finding A — Cloudflare Worker API Parity
- **Status:** **FAIL**
- **Severity:** **Critical**
- **Evidence:** `cloudflare/worker.ts` only handles `/api/health`, `/api/customers` (`GET`/`POST`/`DELETE`), `/api/next-ref`, `/api/quotations` (`GET`/`GET :id`/`POST`), `/api/agreements` (`GET`), and `/api/settings/:key`. Missing endpoints return `404` (verified in `tests/v31_audit_parity_security_docs.test.ts` subtest 6): `POST /api/agreements`, `GET /api/agreements/:id`, `PATCH /api/agreements/:id/status`, `/api/projects`, `/api/site-visits`, `/api/followups`, `/api/documents`, `/api/workers*`, `/api/worker-categories*`, `/api/backup`, `/api/restore`, and customer duplicate checks/profiles.
- **Relevant Source Files:** `cloudflare/worker.ts`, `server/apiApp.ts`.
- **Reproduction Steps:** Run `npm test`; subtest 6 calls `worker.fetch` against 8 missing endpoints and asserts `404`.
- **Remaining Risk:** Deploying `worker.ts` breaks most business workflows in production.
- **Recommended Corrective Action:** Port complete Express route handlers, `v31Helpers.ts` validation/matching, and R2 document storage to Worker modules (see `CLOUDFLARE_READINESS.md`).

### Finding B — SQLite Runtime Schema vs D1 Migration Parity
- **Status:** **FAIL**
- **Severity:** **High**
- **Evidence:** Verified via live comparison of an in-memory DB built strictly from `migrations/0001_initial.sql`, `0002_business_management.sql`, `0003_worker_contact_book.sql` against `createIsolatedDb()` (`tests/v31_audit_parity_security_docs.test.ts` subtest 6). Runtime `ALTER TABLE` statements in `server/db.ts` add `customers.alt_phone` / `area_name` / `customer_type` / `status` / `priority` / `last_activity_at` / `archived`, `quotations.project_id` / `site_visit_id` / `followup_date` / `next_action` / `archived`, `agreements.agreement_category` / `project_id` / `painter_name` / `painter_phone` / `work_type` / `archived` / `worker_id`, `quotation_versions.settings_snapshot_json`, `agreement_versions.settings_snapshot_json`, `site_visits.worker_id`, and `documents.worker_id` — none present in `migrations/`. Also `cloudflare/worker.ts` uses `INSERT OR REPLACE` which triggers `ON DELETE CASCADE` on `quotation_versions` in D1.
- **Relevant Source Files:** `server/db.ts`, `migrations/*.sql`, `cloudflare/worker.ts`.
- **Reproduction Steps:** Execute `npm test` (subtest 6 checks `PRAGMA table_info(...)` drift).
- **Remaining Risk:** Applying current `migrations/` to D1 results in runtime SQLite column-not-found errors.
- **Recommended Corrective Action:** Create `migrations/0004_v31_parity_and_seeds.sql` matching `server/db.ts` columns and indexes, and replace `INSERT OR REPLACE` in `worker.ts` with `ON CONFLICT DO UPDATE`.

### Finding C — Server-Side Authentication & RBAC Enforcement
- **Status:** **FAIL**
- **Severity:** **Critical**
- **Evidence:** Inspected `server.ts`, `server/apiApp.ts`, and `cloudflare/worker.ts`. Zero authentication, session cookie/JWT verification, or role-based access control middleware protects any `/api/*` route. `src/lib/googleDrive.ts` uses Firebase Auth strictly client-side for Google Drive OAuth tokens; the app backend never verifies any user token or role.
- **Relevant Source Files:** `server.ts`, `server/apiApp.ts`, `cloudflare/worker.ts`, `src/lib/googleDrive.ts`.
- **Reproduction Steps:** `curl -s http://127.0.0.1:3000/api/backup` and `POST /api/restore` succeed unauthenticated without headers or cookies.
- **Remaining Risk:** Any network-reachable user can read all customer PII, download private documents, overwrite the entire SQLite database via `/api/restore`, or finalize/alter quotations.
- **Recommended Corrective Action:** Implement mandatory server-side authentication (e.g., Cloudflare Access / Firebase ID Token verification in Express & Worker middleware) and enforce RBAC (`Admin` vs `Staff`) before any network-exposed deployment.

### Finding D — D1 Configuration & Migration Readiness
- **Status:** **FAIL**
- **Severity:** **High**
- **Evidence:** `cloudflare/wrangler.toml:12` still contains `database_id = "REPLACE_WITH_YOUR_D1_DATABASE_ID"`. Note also there is no `.github/workflows` or active wrangler D1 execution in this sandbox.
- **Relevant Source Files:** `cloudflare/wrangler.toml`.
- **Reproduction Steps:** Inspect `cloudflare/wrangler.toml`.
- **Remaining Risk:** `wrangler deploy` / `wrangler d1 migrations apply` fails immediately until provisioned and configured.
- **Recommended Corrective Action:** Provision real Cloudflare D1 database, populate `database_id`, and run migrations (`0001`–`0004`) against staging first.

### Finding E — Cloudflare R2 Bucket (`DOCS_BUCKET`) Lifecycle
- **Status:** **FAIL**
- **Severity:** **High**
- **Evidence:** `cloudflare/wrangler.toml:15–17` declares `[[r2_buckets]] binding = "DOCS_BUCKET" bucket_name = "colourcat-docs"`, but `cloudflare/worker.ts` `Env` interface and fetch handler never reference `DOCS_BUCKET` (`grep -n DOCS_BUCKET cloudflare/worker.ts` yields zero matches).
- **Relevant Source Files:** `cloudflare/wrangler.toml`, `cloudflare/worker.ts`.
- **Reproduction Steps:** Inspect `cloudflare/worker.ts:18–21`.
- **Remaining Risk:** Document uploads, downloads, backup binary bundling, and deletions do not function on Cloudflare Workers.
- **Recommended Corrective Action:** Implement R2 `put`/`get`/`delete` in Worker `/api/documents` and `/api/backup`/`/api/restore` with MIME/extension allowlists and `Content-Security-Policy: sandbox`.

### Finding F — Worker Categories Seed Parity
- **Status:** **FAIL**
- **Severity:** **Medium**
- **Evidence:** `server/db.ts` seeds 14 default `worker_categories` (`Interior Painter`, `Waterproofing Technician`, etc.), verified in both `data/colourcat.db` and `createIsolatedDb()` (`COUNT(*) = 14`). `migrations/0003_worker_contact_book.sql` defines the table but inserts `0` rows (`migCats = 0`, verified in `tests/v31_audit_parity_security_docs.test.ts` subtest 6).
- **Relevant Source Files:** `server/db.ts`, `migrations/0003_worker_contact_book.sql`.
- **Reproduction Steps:** Run `npm test` (subtest 6 asserts `migCats === 0` vs `runtimeCats === 14`).
- **Remaining Risk:** Fresh Cloudflare D1 deployments start with an empty worker category dropdown.
- **Recommended Corrective Action:** Add `INSERT OR IGNORE INTO worker_categories ...` seed statements into a new migration file.

### Finding G — Backup/Restore Completeness & Orphan Cleanup
- **Status:** **FAIL**
- **Severity:** **Medium**
- **Evidence:** While SQLite tables + `ref_counters` + `upload_files` restore atomically in Express (`server/v31Helpers.ts`), two gaps remain: (1) `mode === 'overwrite'` does not prune pre-existing unreferenced binary files in `data/uploads/`, leaving orphan disk artifacts; (2) `cloudflare/worker.ts` has no `/api/backup` or `/api/restore`; (3) JSON body parser cap (`25mb` in `server/apiApp.ts`) limits total backup binary restore size (~18 MB raw).
- **Relevant Source Files:** `server/v31Helpers.ts`, `server/apiApp.ts`, `cloudflare/worker.ts`.
- **Reproduction Steps:** Restore a snapshot without a previously uploaded file in `overwrite` mode; inspect `data/uploads/`.
- **Remaining Risk:** Orphaned storage growth over time in Express and complete lack of backup/restore on Cloudflare Worker.
- **Recommended Corrective Action:** Prune unreferenced files post-COMMIT on `overwrite` restore and implement D1/R2 backup parity.

### Finding H — `.gitignore` Protection
- **Status:** **PASS (Remediated During Audit)**
- **Severity:** Resolved (was Medium/High)
- **Evidence:** Prior `/.gitignore` excluded only `node_modules/`, `build/`, `dist/`, `coverage/`, `.DS_Store`, `*.log`, `.env*`. Updated `/.gitignore` during this audit to ignore `data/`, `*.db`, `*.db-wal`, `*.db-shm`, `*.sqlite*`, `uploads/`, and `.backups/`. Note `git status` shows the workspace itself has no `.git` repository initialized (`fatal: not a git repository`).
- **Relevant Source Files:** `.gitignore`.
- **Remaining Risk:** None once initialized in Git.
- **Recommended Corrective Action:** Initialize Git carefully after verifying ignored paths via `git check-ignore data/colourcat.db .backups/`.

### Finding I — API Validation, Rate Limiting & Security Headers
- **Status:** **FAIL**
- **Severity:** **High**
- **Evidence:**
  - `server/apiApp.ts` exposes `X-Powered-By: Express` (`curl -sS -i http://127.0.0.1:3000/api/health` confirmed header).
  - No rate limiting middleware on Express or Worker (`/api/documents`, `/api/restore`, mutations).
  - App-level responses omit `Strict-Transport-Security`, `X-Frame-Options` / `frame-ancestors`, and general CSP headers (file download endpoint `/api/documents/:id/file` now enforces `nosniff` + `Content-Security-Policy: sandbox; default-src 'none'`).
  - Backup size & field-level schema validation varies across older endpoints (`/api/customers`, `/api/projects`, `/api/workers`).
- **Relevant Source Files:** `server/apiApp.ts`, `server.ts`, `cloudflare/worker.ts`.
- **Reproduction Steps:** `curl -i http://127.0.0.1:3000/api/health` shows `X-Powered-By: Express` and absence of rate-limit or CSP/HSTS headers.
- **Remaining Risk:** Susceptible to brute-force/flood requests, information fingerprinting, and missing clickjacking/framing protections on public origins.
- **Recommended Corrective Action:** Disable `x-powered-by`, add `helmet`/security header middleware + rate limiting, and enforce auth middleware.
