# CC BMS PRO — PWA Installation & Service Worker Readiness Report

**Audit Date:** 2026-12-15  
**PWA Config:** `vite.config.ts` (`vite-plugin-pwa` `2.0.0` `generateSW`)  
**Generated Artifacts:** `dist/manifest.webmanifest`, `dist/sw.js`, `dist/registerSW.js`

---

## Service Worker & Build Verification (`PASS`)

| Check | Requirement | V3.2 Verification Evidence | Status |
| :--- | :--- | :--- | :--- |
| API Navigation Denylist | Prevent SPA fallback from hijacking `/api/*` browser navigations | `navigateFallback: '/index.html'` + `navigateFallbackDenylist: [/^\/api\//]` configured in `vite.config.ts` and verified in built `dist/sw.js` (`tests/v32_security_parity_pwa.test.ts`) | **PASS** |
| NetworkOnly for `/api/*` | Never cache authenticated API responses or private records in SW caches | First `runtimeCaching` entry matches `url.pathname.startsWith('/api/')` with `handler: 'NetworkOnly'` verified in `dist/sw.js` | **PASS** |
| Clean Update Lifecycle | Avoid stale SW bundles | `cleanupOutdatedCaches: true`, `clientsClaim: true`, `skipWaiting: true`, `registerType: 'autoUpdate'` | **PASS** |
| Dev Mode SW Guard | Prevent Vite dev HMR SW errors (`SendBeforeConnectError`) | `devOptions: { enabled: false }` enforced in `vite.config.ts` | **PASS** |
| Manifest & Precache | Valid standalone web manifest & asset precaching | `npm run build` emits `dist/manifest.webmanifest` (`name: "CC BMS PRO"`, `start_url: "/"`, `display: "standalone"`, `192x192`, `512x512`, `maskable`) and `22` precache entries (`4015.58 KiB`) with `0` `/api/` routes precached | **PASS** |
| Logout Cache Scrubbing | Clear runtime caches & object URLs on sign-out | `logoutSession()` in `src/lib/auth.ts` revokes all Blob URLs and deletes non-precache runtime caches | **PASS** |

---

## Live Browser & Device E2E Status (`BLOCKED` — Environment Constraint)

- **Headless Chromium / Playwright:** Not installed in this Linux container (`which chromium google-chrome playwright` returned empty).
- **Android Device / Emulator:** Not present in this container.
- **Blocked Manual Checks Requiring Real Browser / Android Device:**
  1. `beforeinstallprompt` banner trigger and Chrome Desktop / Android **Install App** flow.
  2. Live offline mode UI banner when toggling network offline in DevTools.
  3. Print-to-PDF visual pagination inspection across Quotation and Agreement layouts.
