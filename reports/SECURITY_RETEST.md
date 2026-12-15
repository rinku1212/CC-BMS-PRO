# CC BMS PRO — Security Independent Retest Report

**Audit Date:** 2026-12-15  
**Scope:** Independent adversarial verification of input sanitization, file upload/download handling, path traversal protections, authentication/authorization boundaries, HTTP response hardening, and dependency audit.

---

## Executive Summary

During independent retesting, **3 concrete security defects** were discovered and remediated in code (`server/apiApp.ts`, `server/v31Helpers.ts`, `src/lib/editorHtmlAst.ts`), and **`.gitignore` DB/upload exclusion** was applied. **Critical architectural gaps** (unauthenticated backend API routes, missing RBAC, missing rate limiting, and global security header gaps) remain unresolved and block public/multi-user production release.

---

## Detailed Retest Findings

| ID | Category | Initial Finding | Post-Fix Status | Evidence & Files |
| :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | Stored XSS via SVG / Extensionless Uploads & Inline Serving | `server/apiApp.ts` accepted `.svg` (`image/svg+xml`) and extensionless uploads (`!ext`) and served stored files `inline` without CSP `sandbox` | **PASS (Remediated)** | Blocked `.svg`/`.svgz`/`image/svg+xml` and extensionless uploads in `server/apiApp.ts:25–83`; enforced `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, and `Content-Disposition: attachment` for non-raster/non-PDF files (`server/apiApp.ts:1060–1082`). Verified in `tests/v31_audit_parity_security_docs.test.ts` subtest 4 (`400` on SVG/MIME-spoof/no-ext, sandbox headers on download). |
| **SEC-02** | Cross-Platform Backslash & Encoded Path Traversal | `resolveUploadPathSafe('..\\..\\boot.ini')` returned a resolved path instead of `null` on Linux POSIX `path.basename` | **PASS (Remediated)** | Updated `server/v31Helpers.ts:15–29` to explicitly reject `/`, `\`, `\0`, `..`, and `%2e`. Verified in `tests/v31_audit_parity_security_docs.test.ts` subtest 4. |
| **SEC-03** | HTML/CSS AST Sanitizer CSS Escape & Protocol-Relative Bypass | `parseStyleString` did not decode CSS comments (`/*...*/`) or hex escapes (`\75 rl(...)`), and `isSafeUrl` permitted `//evil.com` | **PASS (Remediated)** | Added `normalizeCssValueForSecurityCheck` in `src/lib/editorHtmlAst.ts:109–129` and rejected `//` in `isSafeUrl` (`src/lib/editorHtmlAst.ts:201`). Retested against `<svg>`, `<script>`, `<math>`, `<template>`, `<base>`, `<object>`, `<noscript>`, `formaction`, `srcset`, `poster`, `\x01javascript:`, `//evil.com`, CSS `\75 rl()`, `u/*x*/rl()`, `expression()`. |
| **SEC-04** | Backend Authentication & RBAC Enforcement | Zero authentication, session verification, or RBAC middleware on `/api/*` (`server/apiApp.ts`, `cloudflare/worker.ts`) | **FAIL (Critical)** | Direct unauthenticated HTTP calls to `/api/customers`, `/api/backup`, `/api/restore`, and `/api/documents/:id/file` succeed (`200`). `src/lib/googleDrive.ts` authenticates only for client-side Drive APIs. Requires server-side session/JWT + RBAC before exposure. |
| **SEC-05** | Rate Limiting & Global HTTP Security Headers | Express leaks `X-Powered-By: Express`, lacks request rate limiting, and lacks origin-wide CSP / HSTS / `X-Frame-Options` | **FAIL (High)** | Confirmed via `curl -i http://127.0.0.1:3000/api/health`. Requires `app.disable('x-powered-by')`, security headers middleware, and rate limiting. |
| **SEC-06** | Restore Mode Validation | `POST /api/restore` silently mapped invalid `mode` values to `'merge'` | **PASS (Remediated)** | `server/apiApp.ts:2754–2762` now rejects any `mode` other than `'merge'` or `'overwrite'` with `400`. |
| **SEC-07** | Repository Secret / Data Hygiene (`.gitignore`) | `.gitignore` omitted `data/`, `*.db*`, `uploads/`, `.backups/` | **PASS (Remediated)** | Updated `.gitignore:9–15`. Note workspace has no `.git` initialized yet. |
| **SEC-08** | Dependency Vulnerability Audit | `bun audit` v1.4.5 | **PASS (Low Dev Risk / Noted)** | Reported 4 moderate vulnerabilities strictly in build-time `vite-plugin-pwa > workbox-build > glob@11.1.0` and `minimatch@10.2.6, 5.1.9`; zero vulnerabilities in Express/React runtime dependencies. |

---

## Remaining Security Risks & Recommended Corrective Actions
1. **Immediate (Critical Before Multi-User/Public Hosting):** Enforce server-side authentication & RBAC on all Express and Cloudflare Worker `/api/*` routes (especially `/api/backup`, `/api/restore`, `/api/documents`, `/api/settings/:key`, and write routes).
2. **High:** Disable `X-Powered-By`, apply strict CSP/framing headers and rate limits (`express-rate-limit` / Cloudflare Rate Limiting) across API routes.
3. **Medium:** Consider server-side magic-byte inspection for uploaded raster images/PDFs in addition to MIME + extension checks.
