# CC BMS PRO — Cloudflare Deployment Readiness Report

**Audit Date:** 2026-12-15  
**Target Platform:** Cloudflare Workers (`cloudflare/worker.ts`) + D1 (`DB`) + R2 (`DOCS_BUCKET`) + Static Assets (`ASSETS`)

---

## Engineering Code Readiness: **PASS (`cloud/code ready`)**  
## Live Cloudflare Provisioning / Deploy: **PENDING USER ENVIRONMENT CONFIGURATION**

All previously blocking software and architectural defects in the Cloudflare stack have been resolved:

| Area | Prior V3.1 Status | V3.2 Remediation Status | Evidence |
| :--- | :--- | :--- | :--- |
| Worker Authentication & RBAC | **FAIL** (open APIs) | **PASS** — Dual HS256 JWT + Firebase RS256 JWKS auth, fail-closed `503` if `AUTH_SESSION_SECRET` missing/short | `cloudflare/worker.ts`, `tests/v32_security_parity_pwa.test.ts` |
| Route Parity with Express | **FAIL** (8 major routes 404) | **PASS** — Full parity across auth, customers, projects, site visits, follow-ups, quotations, agreements, workers, settings, documents, backup/restore | `reports/API_ROUTE_PARITY.md`, `tests/v32_security_parity_pwa.test.ts` |
| Schema & Seed Parity | **FAIL** (19 cols + 14 cats missing) | **PASS** — `migrations/0004_v32_schema_auth_r2_parity.sql` aligns all tables, indexes, and 14 `worker_categories` | `reports/DATABASE_SCHEMA_PARITY.md` |
| Document Object Storage (`DOCS_BUCKET`) | **FAIL** (unimplemented) | **PASS** — R2 `put` -> `head` verification -> D1 commit + R2 rollback cleanup on failure; authorized streaming with `nosniff` & `sandbox`; `/api/documents/reconcile` | `cloudflare/worker.ts`, `tests/v32_security_parity_pwa.test.ts` |
| Distributed Rate Limiting | **FAIL** (absent) | **PASS** — D1-backed sliding window counter (`app_rate_limits`) returning `429 Retry-After` | `cloudflare/workerHelpers.ts`, `tests/v32_security_parity_pwa.test.ts` |
| Security Headers, CORS & Body Limits | **FAIL** (wildcard CORS / no limits) | **PASS** — Strict origin allowlist, CSP/HSTS/nosniff/XFO applied to both API & `ASSETS`, `2MB` default / `25MB` upload+restore limits (`413` JSON) | `cloudflare/worker.ts`, `tests/v32_security_parity_pwa.test.ts` |
| Wrangler Placeholders Preserved | Safe | `database_id = "REPLACE_WITH_YOUR_D1_DATABASE_ID"` untouched; `FIREBASE_PROJECT_ID` configured; no secrets hardcoded | `cloudflare/wrangler.toml` |

---

## Mandatory Steps Before First `wrangler deploy`

Per Phase 0 rules, no Cloudflare production resources were created or modified during this audit. Before deploying to Cloudflare:

1. **Provision D1 Database & R2 Bucket:**
   - Run `wrangler d1 create colourcat-bms-db` and replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` in `cloudflare/wrangler.toml` with your generated `database_id`.
   - Run `wrangler r2 bucket create colourcat-bms-docs` (or update `bucket_name` in `cloudflare/wrangler.toml`).
2. **Apply D1 Migrations (`0001` through `0004`):**
   - Run `wrangler d1 migrations apply colourcat-bms-db --remote`.
3. **Configure Worker Secrets:**
   - `wrangler secret put AUTH_SESSION_SECRET` (at least 32 random bytes; Worker intentionally returns `503` without it).
   - Optional: `wrangler secret put BOOTSTRAP_ADMIN_SECRET` (gates initial `/api/auth/bootstrap-admin`), plus `ALLOWED_ORIGINS` / `APP_URL` / `ADMIN_EMAILS`.
4. **Build & Deploy:**
   - Run `npm run build` and `wrangler deploy -c cloudflare/wrangler.toml`.
