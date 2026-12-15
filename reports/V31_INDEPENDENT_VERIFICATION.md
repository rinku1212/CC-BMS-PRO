# CC BMS PRO — V3.1 Independent Verification Report

**Audit Date:** 2026-12-15  
**Scope:** Independent source, schema, runtime, security, parity, and DOCX OOXML verification of `ISS-01` through `ISS-11`, Agreement Review Note UI refinement, and Phase 6 build/runtime error investigation.  
**Backup Snapshot Created Before Audit Edits:** `.backups/pre_audit_v31/workspace_snapshot.tar` (production `data/colourcat.db` left unmodified; `PRAGMA integrity_check = ok`, `PRAGMA foreign_key_check = []`).

---

## Executive Summary of Automated Execution

| Verification Run | Command | Result | Evidence |
| :--- | :--- | :--- | :--- |
| Full Test Suite (3 suites) | `npm test` (`node --test --import tsx tests/*.test.ts`) | **PASS** (18/18 tests, 0 failed) | `tests/v31_backend.test.ts` (5/5), `tests/v31_logic_and_v3html.test.ts` (6/6), `tests/v31_audit_parity_security_docs.test.ts` (7/7) |
| TypeScript Verification | `npm run lint` (`tsc --noEmit`) | **PASS** (exit 0) | 0 compiler errors across frontend, server, tests, and Worker adapter |
| Production Bundle & PWA | `npm run build` (`vite build`) | **PASS** (exit 0) | Built `dist/index.html`, `dist/manifest.webmanifest`, `dist/registerSW.js`, `dist/sw.js` (28 precache entries, 3986.99 KiB) |
| Production DB Health | Read-only SQLite check on `data/colourcat.db` | **PASS** | `integrity_check = ok`, `foreign_key_check = []`, `worker_categories = 14`, business tables clean (0 rows) |
| Browser & Android E2E | `which chromium chromium-browser google-chrome playwright` | **BLOCKED** | Headless container lacks Chromium/Playwright; live visual/print/install flows cannot execute automatically |

---

## Phase 1: Issue-by-Issue Verification (`ISS-01` – `ISS-11`)

### ISS-01: Transactional Backup & Restore (Merge + Overwrite + Rollback + Binary Uploads)
- **Status:** **PASS (with minor residual risk noted)**
- **Original Defect & Fix Verified:** Backup/restore previously risked partial commits, skipped `ref_counters` and binary files in `uploads/`, and lacked pre-commit validation. Fixed in `server/v31Helpers.ts` (`buildBackupPayload`, `validateBackupPayload`, `restoreBackupTransaction`).
- **Evidence:**
  - `tests/v31_backend.test.ts` (`ISS-01 & ISS-02`): verifies `schemaVersion: 4`, `ref_counters` persistence, `upload_files` base64 bundling, V3 standalone JSON migration (`migratedFrom: 'colourcat-quotation'`), and both `merge` and `overwrite` restore modes.
  - `tests/v31_audit_parity_security_docs.test.ts` (`Phase 1.1`): deliberately triggers a mid-transaction foreign-key failure (`quotation_versions.quotation_id` pointing to non-existent row) in **both** `merge` and `overwrite` modes. Verified `ROLLBACK` preserves pre-restore row counts, retains existing quotations, writes zero partial rows, and writes zero files from `upload_files` to `uploadsDir`.
  - Audited `POST /api/restore` in `server/apiApp.ts` (lines 2754–2783) during verification and patched a validation gap where unknown `mode` values silently fell back to `'merge'`; now returns HTTP `400`.
- **Relevant Source Files:** `server/v31Helpers.ts` (`buildBackupPayload`, `validateBackupPayload`, `restoreBackupTransaction`), `server/apiApp.ts` (`/api/backup`, `/api/restore`).
- **Reproduction Steps:** `npm test` runs both `ISS-01 & ISS-02` and `Phase 1.1`.
- **Remaining Risk:**
  1. `overwrite` mode resets SQLite tables inside transaction but does **not** unlink pre-existing unreferenced binary files already on disk in `uploadsDir`.
  2. `express.json({limit: '25mb'})` in `server/apiApp.ts` rejects JSON restores containing >~18 MB raw uploaded binaries (base64 overhead).
- **Recommended Corrective Action:** Optionally track and prune orphaned files in `uploadsDir` after `COMMIT` in `overwrite` mode, or support streamed archive backups for large binary volumes.

### ISS-02: Backup Payload Validation & Path Traversal Protection
- **Status:** **PASS (Hardened during Audit)**
- **Original Defect & Fix Verified:** Unsanitized `stored_name` could escape `UPLOADS_DIR`. Wait: during audit testing (`tests/v31_audit_parity_security_docs.test.ts` subtest 4), `resolveUploadPathSafe('..\\..\\boot.ini', tmpUploads)` on Linux returned `/tmp/.../..\\..\\boot.ini` instead of `null` because POSIX `path.basename` does not treat `\` as a separator.
- **Evidence:** Patched `resolveUploadPathSafe` in `server/v31Helpers.ts:15–29` to explicitly reject `\`, `/`, `\0`, `..`, and `%2e`. Both `../../etc/passwd`, `..\\..\\boot.ini`, `%2e%2e/secret`, and `sub/evil.png` now return `null`, and invalid restore payloads return HTTP `400`.
- **Relevant Source Files:** `server/v31Helpers.ts` (`resolveUploadPathSafe`, `validateBackupPayload`), `server/apiApp.ts`.
- **Remaining Risk:** None within local filesystem disk resolver.
- **Recommended Corrective Action:** Keep cross-platform path separator rejection intact.

### ISS-03: Quotation Calculation Engine, Modes 1/2/3, Validation & V3 HTML Parity
- **Status:** **PASS (Documented Decimal Word Behavior)**
- **Original Defect & Fix Verified:** Duplicated `calc(p)` existed in V3 HTML, while React quotation builder risked inconsistent totals/discount/VAT/tile wastage/TDS checks. Fixed in `src/lib/quotationMath.ts`, `src/components/QuotationBuilder.tsx` (lines 901–970), and single `calc(p)` in `public/assets/aistudio/colourcat_quotation_form_v3_5da47988.html`.
- **Evidence:**
  - `tests/v31_logic_and_v3html.test.ts` verifies Mode 1 (item-wise + tile wastage chargeable vs non-chargeable), Mode 2 (`perFlatRate * flatsCount`), Mode 3 (`lumpSum`), Extra vs Optional treatment totals, discount capping, taxable subtotal, VAT %, package comparisons, and `validateQuotationForIssue` (BD mobile, whole floors, WP TDS verification, discount > subtotal, VAT bounds, mandatory override reason).
  - `tests/v31_audit_parity_security_docs.test.ts` (`Phase 1.2 & 4`) executes side-by-side VM parity between V3 HTML `CCQ.calc(1..3)` and React `calculateAutoQuotation` across Modes 1/2/3, 12.5% tile wastage, Extra charges, discount, 7.5% VAT, plus integer parity across `numberToWordsEn` / `CCQ.words` and `numberToWordsBn` / `CCQ.bnW`. Verified Manual Mode preserves user-entered amounts verbatim in `buildQuotationDocument`.
  - **Observed Parity Difference:** `CCQ.words(100000.75)` in V3 HTML rounds to `'One Lakh One Taka Only'`, whereas React `numberToWordsEn(100000.75)` explicitly renders `'One Lakh Taka and Seventy Five Poisha Only'`.
- **Relevant Source Files:** `src/lib/quotationMath.ts`, `src/components/QuotationBuilder.tsx`, `src/lib/docModel.ts`, `public/assets/aistudio/colourcat_quotation_form_v3_5da47988.html`.
- **Remaining Risk:** V3 HTML `bnW` and `words` operate on rounded integer Taka while React supports Poisha decimals; minor expected divergence only on fractional BDT totals.
- **Recommended Corrective Action:** Document React Poisha precision in operator release notes (or keep parity if fractional Taka totals are disallowed).

### ISS-04: Document Versioning Immutability & Historical Settings Snapshots
- **Status:** **PASS**
- **Original Defect & Fix Verified:** Changing global `doc_settings` retroactively mutated older quotations/agreements, and `Final`/`Approved` records could revert to `Draft`. Fixed via `settings_snapshot_json` in `quotation_versions`/`agreement_versions`, `readServerDocSettingsSnapshot` in `server/v31Helpers.ts`, and `checkStatusTransitionAllowed`.
- **Evidence:** `tests/v31_backend.test.ts` (`ISS-04`) confirms changing `doc_settings` from `COLOUR CAT OLD` to `COLOUR CAT NEW` leaves historical `versions[0].settings_snapshot.companyName === 'COLOUR CAT OLD'`, and `PATCH /api/quotations/:id/status` + `PATCH /api/agreements/:id/status` reject `Final -> Draft` and `Approved -> Draft` with HTTP `409 Conflict`.
- **Relevant Source Files:** `server/apiApp.ts`, `server/v31Helpers.ts`, `src/components/SavedDocumentsView.tsx`, `src/components/QuotationBuilder.tsx`, `src/components/AgreementBuilder.tsx`.
- **Remaining Risk:** `POST /api/quotations` & `POST /api/agreements` editing a `Final` record creates a new version if updated; `status` endpoint enforces non-reversion. Also Cloudflare Worker `worker.ts` does **not** enforce either `settings_snapshot_json` or `409` status immutability (see `CLOUDFLARE_READINESS.md`).
- **Recommended Corrective Action:** Port status transition & snapshot persistence logic to `cloudflare/worker.ts`.

### ISS-05: Asia/Dhaka (`+06:00`) Date Consistency
- **Status:** **PASS**
- **Original Defect & Fix Verified:** Server/client UTC date splits caused off-by-one dates near midnight in Bangladesh. Fixed in `server/dhakaTime.ts`, `src/lib/dhakaTime.ts`, and `server/apiApp.ts`.
- **Evidence:** `tests/v31_backend.test.ts` (`ISS-05`) verifies omitted `visit_date`, `quote_date`, and `agreement_date` default to `getDhakaDateStr()` matching `Intl.DateTimeFormat(..., {timeZone: 'Asia/Dhaka'})`.
- **Relevant Source Files:** `server/dhakaTime.ts`, `src/lib/dhakaTime.ts`, `server/apiApp.ts`.
- **Remaining Risk:** `cloudflare/worker.ts` still uses `new Date().toISOString().slice(0, 10)` (UTC!) on `/api/next-ref` and quotation fallback dates.
- **Recommended Corrective Action:** Use `Asia/Dhaka` formatting inside `cloudflare/worker.ts`.

### ISS-06: Customer Matching & Non-Overwrite Integrity
- **Status:** **PASS**
- **Original Defect & Fix Verified:** Duplicate/ambiguous customer matching and accidental overwriting of existing customer fields. Fixed in `server/db.ts` (`normalizeBdMobile`, converting Bengali digits `০-৯`, `+880`/`880`/10-digit formats) and `server/v31Helpers.ts` (`matchExistingCustomerForQuotation`), using `CASE WHEN TRIM(COALESCE(...)) = ''` updates in `server/apiApp.ts`.
- **Evidence:**
  - `tests/v31_backend.test.ts` (`ISS-06`) proves `+880 ১৭৫৫-৬৬৭৭৮৮` matches `01755667788`, preserves existing non-empty `address`, fills empty `project_name`, creates separate customer for same name + different phone, and matches blank phone only with exact same name + non-empty address.
  - `tests/v31_audit_parity_security_docs.test.ts` (`Phase 1.4`) proves 10-digit `1911223344` matches `alt_phone`, same name + blank phone + non-matching address creates separate customer, and existing `name`/`phone`/`address`/`project_name` are never overwritten.
- **Relevant Source Files:** `server/db.ts`, `server/v31Helpers.ts`, `server/apiApp.ts`.
- **Remaining Risk:** `cloudflare/worker.ts` does not normalize Bengali digits or `+880` and performs `INSERT OR REPLACE INTO customers`, which can overwrite records and trigger `ON DELETE CASCADE` in D1.
- **Recommended Corrective Action:** Align `cloudflare/worker.ts` with `matchExistingCustomerForQuotation`.

### ISS-07: Transactional Reference Counter Safety & Concurrency
- **Status:** **PASS (on Express/SQLite)**
- **Original Defect & Fix Verified:** Candidate fetching burned counters and failed saves leaked gaps; concurrent saves risked duplicates. Fixed with `ref_counters` table, read-only `getNextRefCandidate`, and `BEGIN IMMEDIATE` + `commitRefCounter` inside `POST /api/quotations`, `POST /api/agreements`, and `POST /api/site-visits`.
- **Evidence:**
  - `tests/v31_backend.test.ts` (`ISS-07`) verifies repeated `GET /api/next-ref` calls and HTTP `400` failed saves never increment counters, while reuse returns `409`.
  - `tests/v31_audit_parity_security_docs.test.ts` (`Phase 1.3 & 4`) fires 5 competing `POST /api/quotations` requests with identical pre-fetched `ref_number`/`quotation_no`: **exactly 1 commits (`200`), 4 fail with `409 Conflict`**. Fires 5 concurrent `POST /api/site-visits` (omitting `ref_number`) and 5 concurrent `POST /api/agreements`: zero duplicates, zero SQLite lock errors.
- **Relevant Source Files:** `server/v31Helpers.ts`, `server/apiApp.ts`.
- **Remaining Risk:** `cloudflare/worker.ts` has no `ref_counters` table or transaction lock (race window under D1).
- **Recommended Corrective Action:** Add D1 atomic conditional insert/counter handling in `cloudflare/worker.ts`.

### ISS-08: Full `v2Checklist` Document Rendering Coverage
- **Status:** **PASS**
- **Original Defect & Fix Verified:** Newly captured `v2Checklist` sections (`extraTreatments`, ceiling paint, exterior enamels, tile delivery/clips, gypsum details, `workResponsibilities`, `packageTerms`) needed complete representation in `docModel.ts`.
- **Evidence:** `tests/v31_logic_and_v3html.test.ts` (`ISS-08`) verifies `buildQuotationDocument` outputs all `v2Checklist` sections cleanly across `kvRows` and sections without dropping painting/waterproofing/tile/gypsum fields.
- **Relevant Source Files:** `src/lib/docModel.ts`.
- **Remaining Risk:** Visual pagination fit for very long multi-package `Both`-language quotes depends on browser print rendering (see `BLOCKED` browser verification).
- **Recommended Corrective Action:** Spot-check a dense 5-work `Both`-language quotation in headless Chromium or Chrome Print Preview.

### ISS-09: Draft Validation Parity
- **Status:** **PASS**
- **Original Defect & Fix Verified:** Corrupt negative quantities, >100% VAT, invalid mobile formats, and missing override reasons could be saved in Drafts.
- **Evidence:** `src/components/QuotationBuilder.tsx` lines 958–970 explicitly run `validateQuotationForIssue` during Draft saves and block malformed phone/negative/exceeded discount/VAT/missing override reason before calling `api.saveQuotation`. Verified cleanly alongside `ISS-03`.
- **Relevant Source Files:** `src/components/QuotationBuilder.tsx`, `src/lib/quotationMath.ts`.
- **Remaining Risk:** Backend `POST /api/quotations` trusts client-computed financial fields when saving Drafts without re-running `validateQuotationForIssue` server-side.
- **Recommended Corrective Action:** Optionally mirror `validateQuotationForIssue` on `server/apiApp.ts` `POST /api/quotations` for defense-in-depth.

### ISS-10: Quick Entry Parser (`parseQuickEntryText`)
- **Status:** **PASS**
- **Original Defect & Fix Verified:** Bilingual English/Bangla quick text parsing needed accurate extraction without silently losing unrecognized lines.
- **Evidence:** `tests/v31_logic_and_v3html.test.ts` (`ISS-10`) runs `parseQuickEntryText` against both `QUICK_ENTRY_SAMPLE_EN` and `QUICK_ENTRY_SAMPLE_BN`, asserting extracted customer/phone/work/rates fields and preservation of unparsed lines inside `skipped`.
- **Relevant Source Files:** `src/lib/quickEntryParser.ts`.
- **Remaining Risk:** None noted on unit samples.
- **Recommended Corrective Action:** None.

### ISS-11: HTML Editor AST Sanitizer & Download/Upload Security
- **Status:** **PASS (Two High/Medium Defects Found & Fixed During Audit)**
- **Original Defect & Fix Verified:** `editorHtmlAst.ts` strips unsafe tags/attributes/URIs; upload/download endpoints in `server/apiApp.ts` validate file extensions/MIMEs.
- **Independent Retest Findings (See `SECURITY_RETEST.md`):**
  1. **FAIL -> FIXED:** `server/apiApp.ts` previously allowed `.svg` (`image/svg+xml`) and extensionless uploads (`!ext`), and `GET /api/documents/:id/file` served files `inline` without `Content-Security-Policy: sandbox` or `X-Content-Type-Options: nosniff` directly on the file handler. Remediated in `server/apiApp.ts:25–83` and `1060–1082`.
  2. **FAIL -> FIXED:** `parseStyleString` in `src/lib/editorHtmlAst.ts` did not decode CSS comments (`/*...*/`) or CSS hex/backslash escapes (`\75 rl(...)`), and `isSafeUrl` permitted protocol-relative `//evil.com`. Remediated in `src/lib/editorHtmlAst.ts:106–205`.
- **Evidence:** `tests/v31_audit_parity_security_docs.test.ts` (`Phase 1.5 & 4`) verifies `.svg`, MIME-spoofed `.svg`, extensionless, `.html` rejections (`400`), `nosniff` + `sandbox` CSP + `attachment` headers on download, and sanitization of SVG/script/math/template/base/object/noscript/CSS-escape/protocol-relative XSS payloads.
- **Relevant Source Files:** `server/apiApp.ts`, `src/lib/editorHtmlAst.ts`.
- **Remaining Risk:** Missing authentication/authorization on upload/download endpoints (tracked in `UNRESOLVED_ISSUES.md`).
- **Recommended Corrective Action:** Add session authentication before deploying to untrusted networks.

---

## Agreement Legal Notice UI Refinement Verification

- **Status:** **PASS**
- **Verification Evidence:**
  - `src/components/AgreementBuilder.tsx:1526–1545`: Replaced alert banner with neutral `Agreement Review Note` positioned immediately before signature/confirmation footer, using neutral borders/text (`border-[var(--cc-border)] bg-[var(--cc-surface-2)]`), concise approved wording, and displaying `Internal Status` strictly in the Builder UI.
  - `src/lib/docModel.ts:1656–1667` & `src/components/DocumentPreviewSheet.tsx:138–159` & `src/lib/docxBuilder.ts:305–333`: Discreetly renders `Agreement Review Note` before `Signatures & Witnesses` with muted slate styling (`#4A5568` / `#526071`, subtle top border, zero red `#DC2626` warning boxes).
  - `tests/v31_audit_parity_security_docs.test.ts` (`Phase 5`): Verified actual generated `.docx` contains `Agreement Review Note`, approved text, precedes `Signatures &amp; Witnesses`, and omits `Legal Review Required` and red banner fills.

---

## Phase 5: Document Output & Rendering Audit (Actual DOCX + CSS)

- **DOCX Binary Generation & OOXML Verification:** **PASS**
  - Executed `generateQuotationDocxBlob` (`English`, `Bangla` Short, `Both` Separate Parts), `generateAgreementDocxBlob` (`stamp_paper` 210×337mm + `letterhead_a4`), and `exportEditedSnapshotToDocx` (with embedded PNG data URL & Bangla/English HTML) against master `/public/templates/blank-quotation.docx`.
  - Parsed resulting ZIP archives via `JSZip`:
    - XML well-formedness verified (balanced `<w:document>`, `<w:body>`, `<w:tbl>`, `<w:tr>`, `<w:tc>`, `<w:p>`, `<w:r>`, `<w:t>`, zero unescaped `&`/`<`).
    - `word/header1.xml`: exact `Ref:` and `Date:` injection in protected letterhead mode; stripped letterhead on Stamp Paper page 1.
    - `word/footer1.xml`: switches cleanly between `Page No` and `চলমান পাতা`.
    - `word/document.xml`: `<w:pageBreakBefore/>`, `<w:tbl>`, `w:cs="Nirmala UI"`, Bengali + English runs, financial amounts, and `11906 × 19106` twips (`210×337mm`) Stamp Paper `<w:pgSz>` confirmed.
    - `word/media/`: preserves `image1.png` letterhead and packs `editor_img_10.png` cleanly in `exportEditedSnapshotToDocx` with matching `[Content_Types].xml` & `word/_rels/document.xml.rels`.
- **Live Browser PDF / Print-to-PDF Visual Inspection:** **BLOCKED**
  - `src/index.css` (`@media print` lines 188–255) and `src/components/DocumentPreviewSheet.tsx` were statically verified for `@page { size: A4 portrait; margin: 0 }`, `.a4-scale-inner { transform: none }`, and `210mm × 297mm` coordinates, but actual Chromium Print-to-PDF visual page-break inspection cannot run without Chromium.

---

## Phase 6: Investigation of `"1 error running the code"`

- **Status:** **PASS (Documented Root Causes)**
- **Investigation Results:**
  - All current test (`npm test`), typecheck (`npm run lint`), build (`npm run build`), and Express runtime health (`http://127.0.0.1:3000/api/health`) commands now exit `0`.
  - Earlier workspace error events observed during troubleshooting were caused by:
    1. Pre-fix `tsc --noEmit` & runtime test errors prior to V3.1 fixes (e.g., Bengali digit phone matching & TypeScript types — resolved before this audit).
    2. Ad-hoc `npx tsx -e 'const zip = await ...'` invocation failing with esbuild error `Top-level await is currently not supported with the "cjs" output format` (`exit 1`) because inline `-e` scripts compile as CJS.
    3. Prior agent turn runtime interruption (`"There was an unexpected error"`), unrelated to application runtime code.
    4. During this audit, initial runs of new tests detected two genuine codebase bugs (`resolveUploadPathSafe` backslash handling on Linux and `POST /api/restore` silent mode fallback), both resolved and re-verified (`18/18` pass).
- **Impact on Final App:** Zero failing runtime commands remain in Express dev server, Vite build, TypeScript check, or automated Node test suites.
