# Security Summary

During the V3.2 remediation cycle, comprehensive server-side authentication, role-based access control, cloud backend parity, browser cache isolation, and HTTP hardening were implemented across both the local Express server and the Cloudflare edge worker:

- **Authenticated Workspace & Role Enforcement:** All private business APIs, customer records, quotations, agreements, worker directory records, document uploads/downloads, and backup/restore operations require verified Bearer authentication. Both local password sign-in (salted multi-round password hashing with automatic account lockout after repeated invalid attempts) and Google Workspace/Firebase sign-in (cryptographic signature, issuer, audience, and email verification checks) are enforced directly on the server. Administrators manage staff and read-only viewer accounts from Settings without trusting any client-supplied user ID or role.
- **No Hardcoded Default Credentials & Safe Initial Setup:** Fresh databases contain zero pre-seeded administrator accounts or default passwords. The initial administrator account is created once via an atomic first-run setup flow that permanently locks afterward.
- **In-Memory Tokens & Authorized Document Viewing:** Sign-in session tokens are stored strictly in memory rather than browser storage, and signing out revokes the active server session, clears temporary media links, and purges non-app runtime caches. All document thumbnails, PDF previews, and downloads fetch bytes using authorized requests rendered via temporary object URLs instead of unauthenticated direct links.
- **Verified Cloud Object Storage & Edge Parity:** The Cloudflare worker shares the same validation, business calculation, authentication, and security policies as Express, persists uploaded documents in R2 with post-upload verification and rollback cleanup on failure, detects and cleans orphaned blobs via storage reconciliation, and preserves full database and file backup/restore support.
- **Headers, CORS, Request Limits & Rate Limiting:** Server identity headers are hidden, origin policies restrict cross-site requests to approved domains, request sizes are capped separately for standard API payloads versus document uploads/restores, and request rate limits protect sign-in and write endpoints from abuse. The PWA service worker explicitly bypasses `/api/` routes so live authenticated requests are never served stale fallback pages.

---

## PoC Verification

- Ran `npm test` across all 4 test suites (`tests/v31_backend.test.ts`, `tests/v31_logic_and_v3html.test.ts`, `tests/v31_audit_parity_security_docs.test.ts`, and `tests/v32_security_parity_pwa.test.ts`): **27/27 automated tests passed across 8 suites** with zero failures.
- Verified `npm run lint` (`tsc --noEmit`) passed with zero TypeScript errors across frontend, Express backend, shared modules, Cloudflare Worker, and tests.
- Verified `npm run build` generated the production bundle, `dist/manifest.webmanifest`, and `dist/sw.js` containing explicit `/api/` navigation exclusion and network-only API rules.
- Verified live Express server responses on port `3000`: `/api/health` returned `200 {"ok":true}`, `/api/auth/status` reported `bootstrapRequired: true`, unauthenticated `/api/customers` returned `401`, and both HTML and API responses carried the configured hardening headers.
- Note: Interactive browser/Android device verification (print preview pagination, Google Sign-In popup, and mobile PWA install prompt) remains blocked in this headless environment because Chromium, Playwright, and Android SDK tools are not installed.
