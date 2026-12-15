# CC BMS PRO — V3.2 Remediation Report

**Audit & Remediation Date:** 2026-12-15  
**Scope:** Phases 0–9 (Authentication, RBAC, Schema Parity, Cloudflare Worker + R2 Parity, Security Headers, CORS, Rate Limiting, PWA Service Worker Hardening, Frontend Auth Integration, Automated Verification)  
**Baseline Release Decision Before V3.2:** `NOT READY — CRITICAL/HIGH ISSUES`

---

## Executive Summary

All engineering code blockers identified across the prior V3.1 independent verification reports have been remediated in Express (`server/`), shared security/business cores (`shared/`), SQLite/D1 migrations (`migrations/0004_v32_schema_auth_r2_parity.sql`), Cloudflare Worker (`cloudflare/worker.ts` + `cloudflare/workerHelpers.ts`), Workbox PWA configuration (`vite.config.ts`), and the React frontend (`src/`):

1. **Server-Side Authentication & RBAC (CRITICAL — FIXED):**
   - Implemented dual verification in `shared/securityCore.ts`, `server/authService.ts`, and `cloudflare/worker.ts`:
     - **Session JWTs (HS256 WebCrypto)** signed with `AUTH_SESSION_SECRET` and verified with `iss`, `aud`, `exp`, `iat`, and server-side `token_version` revocation.
     - **Firebase Google ID Tokens (RS256 JWKS)** verified cryptographically against Google's JWKS keys (`securetoken.googleapis.com/<projectId>`), checking `iss`, `aud`, `exp`, `iat`, `sub`, `email`, and `email_verified`.
   - Eliminated hardcoded default admin credentials completely (`app_users` initializes empty). Added atomic first-run `POST /api/auth/bootstrap-admin` (permanently locked `409 Conflict` once an admin exists, optionally gated by `BOOTSTRAP_ADMIN_SECRET`).
   - Added password brute-force lockout (5 consecutive invalid passwords lock the account for 15 minutes returning `429 Retry-After`) using `PBKDF2-HMAC-SHA256` (`100,000` iterations, 16-byte random salt, constant-time comparison).
   - Enforced server-side RBAC (`admin`, `staff`, `viewer`): `viewer` is strictly read-only on mutations (`403`); `staff` is blocked from administrative routes (`/api/auth/users*`, permanent `DELETE`, `PUT /api/settings/*`, `GET /api/backup`, `POST /api/restore`, `POST /api/documents/reconcile` -> `403`).
2. **Database Schema & Migration Parity (HIGH — FIXED):**
   - Created `migrations/0004_v32_schema_auth_r2_parity.sql` adding all missing runtime columns, indexes, all 14 default `worker_categories`, `app_users`, `app_rate_limits`, and R2/checksum metadata columns (`storage_backend`, `r2_key`, `sha256`, `upload_status`).
3. **Cloudflare Worker Full Parity & R2 Document Lifecycle (CRITICAL/HIGH — FIXED):**
   - Rebuilt `cloudflare/worker.ts` and `cloudflare/workerHelpers.ts` to share `shared/securityCore.ts` and `shared/businessCore.ts` with Express.
   - Implemented 100% route parity for Customers, Projects, Site Visits, Follow-ups, Quotations (atomic `ref_counters`, `settings_snapshot_json`, `409` Final/Approved revert guard), Agreements (Customer/Contractor categories, `409` guard), Workers & Worker Categories/Skills, Settings, Backup/Restore (with V3 standalone HTML migration & rollback cleanup), R2 (`DOCS_BUCKET`) verified uploads/downloads/delete-guards, and `POST /api/documents/reconcile`.
   - Worker fails closed (`503`) if `AUTH_SESSION_SECRET` is absent or shorter than 16 characters.
4. **HTTP Hardening, CORS & Split Body Limits (HIGH — FIXED):**
   - Disabled `X-Powered-By`, enforced `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY` (API), `Strict-Transport-Security` (HTTPS), strict production CSP without inline script allowances (`default-src 'none'` on API, `object-src 'none'` on HTML).
   - Replaced wildcard CORS with strict allowlist matching (`ALLOWED_ORIGINS`, `APP_URL`, same-origin host, `.pages.dev`/`.workers.dev`/localhost), returning `403` on disallowed `OPTIONS` preflight.
   - Split JSON payload limits cleanly: `2 MB` default (`413` JSON) and `25 MB` exclusively on `POST /api/documents` and `POST /api/restore`.
   - Implemented sliding-window in-memory rate limiting on Express and distributed D1 `app_rate_limits` enforcement on Cloudflare Worker (`429 Retry-After`).
5. **PWA Service Worker & Client Session Hygiene (HIGH — FIXED):**
   - Updated `vite.config.ts` Workbox settings: `navigateFallbackDenylist: [/^\/api\//]`, first `runtimeCaching` rule `{ urlPattern: ({url}) => url.pathname.startsWith('/api/'), handler: 'NetworkOnly' }`, `cleanupOutdatedCaches: true`, `clientsClaim: true`, `skipWaiting: true`, and `devOptions.enabled: false`.
   - Kept session JWT strictly in memory (`src/lib/auth.ts`), never storing tokens in `localStorage` or `sessionStorage`. Replaced direct `<img src="/api/...">`, `<iframe src="/api/...">`, and `<a href="/api/...">` tags across UI modules with authorized Blob-backed components (`src/components/AuthDocumentMedia.tsx`) revoked on unmount and sign-out.

---

## Backup & Data Preservation Check

- **Pre-V3.2 Backup Snapshot:** Created `.backups/pre_v32_20261215_163601/workspace_snapshot.tar` and `.backups/pre_v32_20261215_163601/colourcat.db.bak`.
- **Production Database Safety:** All tests ran against `:memory:` and temporary OS directories. Baseline `data/colourcat.db` data rows (`0` customers/quotations/agreements/workers/documents, `14` default `worker_categories`) remain untouched; startup of the updated local server cleanly added only empty schema tables/indexes (`app_users`, `app_rate_limits`, R2 columns) without modifying business data.

---

## Verification Summary (Automated & Runtime)

| Check | Command / Target | Status | Result |
| :--- | :--- | :--- | :--- |
| Full Automated Test Suite | `npm test` (`tests/*.test.ts`) | **PASS** | `27/27` tests passing across `8` suites (`0` failed) |
| TypeScript Static Check | `npm run lint` (`tsc --noEmit`) | **PASS** | `0` errors across frontend, Express, shared, Cloudflare, and tests |
| Production Build + PWA SW | `npm run build` (`vite build`) | **PASS** | Built in `1.16s`; `dist/sw.js` (`22` precache entries) + `dist/manifest.webmanifest` |
| Live Local Server Checks | `curl` on `http://127.0.0.1:3000` | **PASS** | `/api/health` -> `200 {ok:true}`; `/api/customers` (no auth) -> `401`; security headers active |
| Browser & Android E2E | Chromium / Playwright / Android APK | **BLOCKED** | No headless Chromium, Playwright, or Android SDK installed in container |
| Cloud Production Deploy | Live Cloudflare D1 / R2 / Worker | **PENDING** | Intentionally withheld per Phase 0 rule; awaiting real D1 `database_id` and Wrangler secrets |
