# CC BMS PRO — Technical Knowledge Document Integration Report

**Document Integrated:** `দেয়ালে অতিরিক্ত ঘষামাজা ও অতিরিক্ত মসৃণকরণজনিত সমস্যা` (*Problems Caused by Excessive Sanding and Over-Smoothing of Walls*)  
**Date:** 2026-12-16  
**Scope:** Additive integration of the supplied 24-page Bengali/English technical PDF into the Technical Knowledge Library & AI Building Doctor across Express/SQLite, Cloudflare Worker (D1/R2), and React SPA.

---

## 1. Status Classification Matrix

| Status Category | Covered Capabilities & Checks |
| :--- | :--- |
| **Implemented** | • Additive schema migration `migrations/0005_knowledge_library.sql` (`knowledge_documents`, `knowledge_pages`, `knowledge_chunks`) with foreign keys to `documents(id)` and cascade deletion.<br>• Pure-TS PDF extractor `shared/pdfExtractor.ts` supporting `FlateDecode` streams, `/Pages` tree resolution, `/ToUnicode` CMaps, and `/ActualText` Bengali conjunct decoding.<br>• Bilingual normalization, section-heading detection, chunking, ranking, sufficient-evidence thresholding, and hallucination-proof citation mapping (`shared/knowledgeCore.ts`).<br>• Express knowledge service (`server/knowledgeService.ts`), API routes (`server/apiApp.ts`), startup seeding (`server.ts`), viewer POST allowlist (`server/authService.ts`), and V3.1 backup/restore inclusion (`server/v31Helpers.ts`).<br>• Full Cloudflare Worker D1 + R2 parity (`cloudflare/worker.ts`) for all `/api/knowledge/*`, `/api/ai-doctor/ask`, backup/restore, RBAC, and 25 MB upload limits.<br>• Frontend modules: `src/components/KnowledgeLibraryView.tsx`, `src/components/AiBuildingDoctorView.tsx`, navigation/deep-linking in `src/App.tsx`, `src/components/DocumentsView.tsx`, `src/lib/api.ts`, `src/lib/moduleTheme.ts`, and `src/types.ts`. |
| **Tested and Passed** | • **Full Automated Suite (`npm test`)**: **34 / 34 tests passed across 9 suites (0 failures)**, including all 7 subtests in `tests/knowledge_doctor.test.ts` and all regression suites (`v31`, `v32`, security, schema/Worker parity, math, sanitizer, PWA).<br>• **TypeScript Type Check (`npm run lint` / `tsc --noEmit`)**: **0 errors**.<br>• **Production Bundle (`npm run build` / `vite build`)**: Built cleanly (`dist/sw.js` and `dist/manifest.webmanifest` generated).<br>• **Live Local Server & Read-Only DB Verification (`http://127.0.0.1:3000` & `data/colourcat.db`)**: `/api/health` returned `200`, `/api/auth/status` returned `200`, unauthenticated `/api/knowledge/documents` failed closed with `401`, and `data/colourcat.db` contains the built-in 24-page document (`status = 'published'`, `24` pages, `33` chunks, SHA-256 verified) with existing business data untouched. |
| **Failed** | • **None in local codebase or automated suite.** *(Note: Runtime `GEMINI_API_KEY` returned `429 Rate limit exceeded` free-tier quota during earlier live probe; handled cleanly via 8-second `Promise.race` fallback to verified deterministic grounded retrieval.)* |
| **Not Tested** | • Live automated Chromium/Playwright click-through of `KnowledgeLibraryView` and `AiBuildingDoctorView` in a browser DOM.<br>• Live authenticated `POST /api/ai-doctor/ask` against an unthrottled live Gemini API key returning `generationMode: 'gemini'`.<br>• Live Cloudflare Wrangler deployment against remote production D1/R2 bindings (excluded per non-deployment constraint). |
| **Pending Production Configuration** | • **Gemini API Key / Quota**: Set an active non-free-tier-exhausted `GEMINI_API_KEY` in production Express `.env` and Cloudflare Worker secrets (`wrangler secret put GEMINI_API_KEY`) to enable `gemini-4-hydrogen` narrative synthesis (`generationMode: 'gemini'`); when absent or rate-limited, AI Building Doctor automatically serves deterministic grounded responses (`generationMode: 'deterministic'`).<br>• **Cloudflare Production Migration & Seed**: When ready for production rollout (with explicit approval), apply `migrations/0005_knowledge_library.sql` to production D1 and invoke authenticated admin `POST /api/knowledge/seed-builtin` on the deployed Worker (or run R2 upload + seed) so the 24-page guide is populated in production D1/R2. |

---

## 2. Document Registration & Metadata

The supplied authoritative source PDF (`public/assets/aistudio/_______________________________________________________db928c99.pdf`) is registered as a protected built-in technical reference document via `ensureBuiltinKnowledgeDocuments` in `server/knowledgeService.ts` (invoked on startup in `server.ts` and on-demand via admin `POST /api/knowledge/seed-builtin`).

| Field | Verified Value (`data/colourcat.db`) |
| :--- | :--- |
| **Knowledge ID** | `kdoc_mxpvtbh3_ksh7l5` |
| **Slug** | `cc-kb-wall-over-sanding-over-smoothing` |
| **Central Document ID** | `doc_mxpvtc6p_gx71sv` (`documents` table, `is_protected = 1`) |
| **Title (Bengali)** | `দেয়ালে অতিরিক্ত ঘষামাজা ও অতিরিক্ত মসৃণকরণজনিত সমস্যা` |
| **Title (English)** | `Problems Caused by Excessive Sanding and Over-Smoothing of Walls` |
| **Category** | `Surface Preparation & Wall Finishing` |
| **Document Type** | `Technical Guide` |
| **Language** | `Bengali / English` |
| **Workflow Status** | `published` |
| **Author / Publication Date** | Not fabricated (source PDF does not assert an external author or formal publication date) |
| **Source SHA-256** | `db928c99e14c6002007b30946e8a4a5786b603bf5cb8037b461cbf5e45b2e3bb` |
| **Pages Extracted** | `24 / 24` (`failed_pages_count = 0`, `33` indexed chunks) |

---

## 3. PDF Extraction & Page Integrity Verification

Both `shared/pdfExtractor.ts` unit execution and read-only SQLite inspection of `data/colourcat.db` confirmed all 24 pages extracted with Bengali Unicode ligatures (`/ActualText` + `/ToUnicode` CMap decoding) and English technical headings intact:

- **Page 1 (`1,428` chars):** Preserves Bengali title (`দেয়ালে অতিরিক্ত ঘষামাজা ও অতিরিক্ত মসৃণকরণজনিত সমস্যা`) and English subtitle (`Over-Sanding, Over-Rubbing & Over-Polishing...`).
- **Page 13 (`1,104` chars):** Preserves Section 6 (`৬. অতিরিক্ত ঘষামাজা ও মসৃণকরণের দৃশ্যমান লক্ষণ (Inspection Indicators)`).
- **Page 18 (`553` chars):** Preserves Figure 7.6 (`চিত্র ৭.৬: ক্রস-কাট অ্যাডহেশন টেস্ট...`).
- **Page 24 (`903` chars):** Preserves Section 15 (`১৫. গুরুত্বপূর্ণ টেকনিক্যাল রেফারেন্স (Technical References)`) including ASTM reference text present in the source PDF.
- **Corrupt/Spoofed PDF Handling (Tested in `tests/knowledge_doctor.test.ts`):**
  - Disguised PNG renamed to `.pdf` rejected with `400 Bad Request` (`isValidPdfBytes`).
  - Corrupt `FlateDecode` stream logged explicitly with `failed_pages_count = 1`, `extracted_pages_count = 0`, and saved safely as `draft` (refusing to publish empty extractions).

---

## 4. Storage, Search, RBAC & Parity Architecture

### 4.1 Database Schema (`migrations/0005_knowledge_library.sql`)
- `knowledge_documents`: Document metadata, SHA-256, workflow state (`draft | indexed | published | archived`), page counts, extraction log JSON, tags JSON, `is_protected`, foreign key `document_id -> documents(id)`.
- `knowledge_pages`: Exact `page_number`, `section_heading`, `raw_text`, `normalized_text`, `keywords_text`, `char_count`, `extraction_status`, `error_message`.
- `knowledge_chunks`: Overlapping retrieval chunks (`chunk_index`, `page_number`, `section_heading`, `chunk_text`, `normalized_text`).
- Applied safely on top of `0001..0004` (`PRAGMA integrity_check` passed) and initialized idempotently in `server/db.ts`.

### 4.2 API Endpoints & RBAC Matrix (`server/apiApp.ts` & `cloudflare/worker.ts`)
| Endpoint | Unauthenticated | `viewer` | `staff` | `admin` |
| :--- | :---: | :---: | :---: | :---: |
| `GET /api/knowledge/documents` | `401` | Published only (`200`) | All (`200`) | All (`200`) |
| `GET /api/knowledge/documents/:id` | `401` | Published only (`200` / `403` on draft) | All (`200`) | All (`200`) |
| `GET /api/knowledge/search` | `401` | Published only (`200`) | Configurable (`200`) | Configurable (`200`) |
| `POST /api/ai-doctor/ask` | `401` | Published only (`200`) | Published only (`200`) | Published only (`200`) |
| `POST /api/knowledge/documents` (25 MB limit) | `401` | `403` | `200` / `400` | `200` / `400` |
| `POST /api/knowledge/documents/:id/reindex` | `401` | `403` | `200` | `200` |
| `PATCH /api/knowledge/documents/:id/status` | `401` | `403` | `200` / `400` | `200` / `400` |
| `DELETE /api/knowledge/documents/:id` | `401` | `403` | `403` | `200` (`403` if `is_protected = 1`) |
| `POST /api/knowledge/seed-builtin` | `401` | `403` | `403` | `200` |
| `GET /api/documents/:id/file` (Original PDF) | `401` | `200` (Sandboxed CSP + `nosniff`) | `200` | `200` |

### 4.3 Backup / Restore Parity
- `server/v31Helpers.ts` and `cloudflare/worker.ts` include `knowledge_documents`, `knowledge_pages`, and `knowledge_chunks` in both `GET /api/backup` and atomic `POST /api/restore` (`merge` and `overwrite`), alongside binary `documents` files / R2 blobs.

---

## 5. AI Building Doctor Grounding & Safeguards

1. **Published-Only Retrieval:** `askAiBuildingDoctor` searches strictly `status = 'published'` documents.
2. **Sufficiency Gate (`hasSufficientKnowledgeEvidence`):** Rejects off-topic or single-generic-keyword matches (verified on `"Boeing 747 jet turbine fuel nozzle torque specification"` returning `evidenceSufficient: false` and `citations: []`).
3. **Citation Verification (`verifyAndMapDoctorCitations`):** Drops any citation whose `knowledgeDocId` or `pageNumber` does not match an actual retrieved page hit, preventing fabricated page numbers or document IDs.
4. **Gemini + Deterministic Fallback:** Calls `@google/genai` (`ai.interactions.create` with `model: 'gemini-4-hydrogen'`, `store: false`, JSON schema output) behind an 8-second `Promise.race` timeout, gracefully falling back to structured bilingual retrieval (`generationMode: 'deterministic'`) whenever `GEMINI_API_KEY` is missing, rate-limited, or unavailable.

---

## 6. Executed Verification Evidence

| Check | Command / Target | Outcome | Evidence Summary |
| :--- | :--- | :--- | :--- |
| **Automated Test Suite** | `npm test` | **PASS** | `34 / 34` tests passed across `9` suites (`0` failed, `0` skipped, `~11.8s`), including all 7 integration tests in `tests/knowledge_doctor.test.ts` (Express + Worker D1/R2 parity + migration `0001..0005`). |
| **TypeScript Check** | `npm run lint` (`tsc --noEmit`) | **PASS** | `0` compiler errors across `shared/`, `server/`, `cloudflare/`, `src/`, and `tests/`. |
| **Production Build** | `npm run build` (`vite build`) | **PASS** | Built cleanly with `dist/sw.js` and `dist/manifest.webmanifest` generated. |
| **Live Local API Check** | `curl http://127.0.0.1:3000/api/*` | **PASS** | `/api/health` -> `200 {"ok":true}`, `/api/auth/status` -> `200`, `/api/knowledge/documents` (unauth) -> `401`. |
| **Production DB Seed Check (Read-Only)** | `node --input-type=module` on `data/colourcat.db` | **PASS** | Verified `knowledge_documents` (1 published protected row, 24/24 pages, SHA-256 match), `knowledge_pages` (24 rows), `knowledge_chunks` (33 rows), and sampled Bangla/English page content. |
