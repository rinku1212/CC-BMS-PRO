# CC BMS PRO — Database Schema & Migration Parity Report

**Audit Date:** 2026-12-15  
**SQLite Runtime Schema:** `server/db.ts` (`initializeDatabaseSchema`)  
**Cloudflare D1 Migrations:** `migrations/0001_initial.sql` through `migrations/0004_v32_schema_auth_r2_parity.sql`

---

## Parity Verification Result: **PASS (`0` Drift Columns Across All 17 Core Tables)**

Previously, `migrations/0001..0003` were missing runtime columns (`customers.alt_phone`, `quotations.project_id`, `agreements.agreement_category`, `quotation_versions.settings_snapshot_json`, etc.) and all `14` default `worker_categories` seed rows.

`migrations/0004_v32_schema_auth_r2_parity.sql` resolves every gap and introduces V3.2 tables for authentication, distributed rate limiting, and R2 document storage integrity.

---

## Schema Comparison (`0001..0004` vs. `server/db.ts`)

| Table | Verified Parity Columns & Purpose | V3.2 Additions |
| :--- | :--- | :--- |
| `customers` | Full parity (`id`, `name`, `phone`, `alt_phone`, `email`, `address`, `area_name`, `project_name`, `client_type`, `status`, `priority`, `archived`, timestamps) | Confirmed in `0004` |
| `projects` | Full parity (`id`, `customer_id`, `name`, `address`, `area_name`, `work_types_json`, `status`, `archived`, timestamps) | Indexed |
| `site_visits` | Full parity (`id`, `ref_number`, `customer_id`, `project_id`, `worker_id`, `visit_date`, measurements/photos/checklist, `archived`) | Confirmed in `0004` |
| `follow_ups` & `followups` | Full parity on both normalized follow-up structures | Confirmed |
| `quotations` | Full parity (`project_id`, `area_code`, `quote_date`, `follow_up_date`, `next_action`, `work_summary`, `status`, `archived`, `is_protected`) | Confirmed in `0004` |
| `quotation_versions` | Full parity including `settings_snapshot_json` | Confirmed in `0004` |
| `agreements` | Full parity including `agreement_category`, `project_id`, `quotation_id`, `status`, `is_protected` | Confirmed in `0004` |
| `agreement_versions` | Full parity including `settings_snapshot_json` | Confirmed in `0004` |
| `documents` | Full parity + `storage_backend`, `r2_key`, `sha256`, `upload_status`, `is_protected` | R2 lifecycle + SHA-256 checksum |
| `worker_categories` | Full parity + **14 default categories seeded** via `INSERT OR IGNORE` | `0` vs `14` drift fixed |
| `workers`, `worker_category_links`, `worker_skills`, `worker_notes`, `worker_documents`, `worker_activity_logs` | Full parity across worker profiles, multi-category links, skills, activity timeline, and linked documents | Confirmed in `0004` |
| `settings` | Global settings key/value JSON store (`doc_settings`, `agreement_clauses`, etc.) | Write-restricted to `admin` |
| `ref_counters` | Per-prefix, per-area, per-YYMMDD atomic reference counters | Preserved across backup/restore |
| `app_users` | `id`, `email`, `display_name`, `role`, `status`, `auth_provider`, `firebase_uid`, `password_hash`, `token_version`, `failed_login_count`, `locked_until`, `last_login_at`, timestamps | Created in Express + `0004` |
| `app_rate_limits` | `bucket_key`, `window_start_ms`, `count`, `updated_at` | Distributed Worker rate limits |

---

## Upgrade & Integrity Test Evidence

- **Clean D1 Build (`0001`–`0004`) vs. Express `createIsolatedDb()`:** Verified in `tests/v31_audit_parity_security_docs.test.ts` — `0` missing columns across all 17 inspected tables; `14/14` `worker_categories` present.
- **Pre-V3.2 D1 Upgrade Simulation (`0001..0003` -> `0004`):** Verified in `tests/v32_security_parity_pwa.test.ts` — applies cleanly with `PRAGMA integrity_check === 'ok'`.
- **Express Production DB Copy Dry-Run:** Copied `data/colourcat.db` to an isolated temporary file in `os.tmpdir()` and ran `initializeDatabaseSchema`: `PRAGMA integrity_check === 'ok'`, `PRAGMA foreign_key_check` empty (`0` violations), and existing customer/quotation row counts preserved `100%`.
