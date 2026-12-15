-- COLOUR CAT BMS PRO — V3.2 Schema Parity, Auth, Rate Limiting & R2 Document Lifecycle
-- Additive Migration 0004 (strictly idempotent for fresh D1/SQLite chains 0001 -> 0004)

-- 1. Customers CRM columns parity with Express runtime
ALTER TABLE customers ADD COLUMN alt_phone TEXT DEFAULT '';
ALTER TABLE customers ADD COLUMN area_name TEXT DEFAULT '';
ALTER TABLE customers ADD COLUMN customer_type TEXT DEFAULT 'Individual';
ALTER TABLE customers ADD COLUMN status TEXT DEFAULT 'Active';
ALTER TABLE customers ADD COLUMN priority TEXT DEFAULT 'Normal';
ALTER TABLE customers ADD COLUMN last_activity_at TEXT DEFAULT '';
ALTER TABLE customers ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;

UPDATE customers
SET last_activity_at = updated_at
WHERE last_activity_at = '' OR last_activity_at IS NULL;

-- 2. Quotations & Version Snapshot columns parity
ALTER TABLE quotations ADD COLUMN project_id TEXT;
ALTER TABLE quotations ADD COLUMN site_visit_id TEXT;
ALTER TABLE quotations ADD COLUMN followup_date TEXT DEFAULT '';
ALTER TABLE quotations ADD COLUMN next_action TEXT DEFAULT '';
ALTER TABLE quotations ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;

ALTER TABLE quotation_versions ADD COLUMN settings_snapshot_json TEXT NOT NULL DEFAULT '{}';

-- 3. Agreements & Painter Agreement columns parity
ALTER TABLE agreements ADD COLUMN agreement_category TEXT NOT NULL DEFAULT 'customer';
ALTER TABLE agreements ADD COLUMN project_id TEXT;
ALTER TABLE agreements ADD COLUMN painter_name TEXT DEFAULT '';
ALTER TABLE agreements ADD COLUMN painter_phone TEXT DEFAULT '';
ALTER TABLE agreements ADD COLUMN work_type TEXT DEFAULT '';
ALTER TABLE agreements ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agreements ADD COLUMN worker_id TEXT;

ALTER TABLE agreement_versions ADD COLUMN settings_snapshot_json TEXT NOT NULL DEFAULT '{}';

-- 4. Site Visits & Documents worker + R2 integrity columns
ALTER TABLE site_visits ADD COLUMN worker_id TEXT;
ALTER TABLE documents ADD COLUMN worker_id TEXT;
ALTER TABLE documents ADD COLUMN storage_backend TEXT NOT NULL DEFAULT 'local';
ALTER TABLE documents ADD COLUMN r2_key TEXT DEFAULT '';
ALTER TABLE documents ADD COLUMN sha256 TEXT DEFAULT '';
ALTER TABLE documents ADD COLUMN upload_status TEXT NOT NULL DEFAULT 'committed';

-- 5. Indexes for upgraded columns
CREATE INDEX IF NOT EXISTS idx_customers_archived ON customers(archived);
CREATE INDEX IF NOT EXISTS idx_quotations_archived ON quotations(archived);
CREATE INDEX IF NOT EXISTS idx_quotations_customer ON quotations(customer_id);
CREATE INDEX IF NOT EXISTS idx_agreements_archived ON agreements(archived);
CREATE INDEX IF NOT EXISTS idx_agreements_worker ON agreements(worker_id);
CREATE INDEX IF NOT EXISTS idx_site_visits_worker ON site_visits(worker_id);
CREATE INDEX IF NOT EXISTS idx_documents_worker ON documents(worker_id);
CREATE INDEX IF NOT EXISTS idx_documents_stored_name ON documents(stored_name);

-- 6. Default Worker Categories seed parity (matches DEFAULT_WORKER_CATEGORIES)
INSERT OR IGNORE INTO worker_categories (id, name, sort_order, is_default, created_at, updated_at) VALUES
  ('wcat_painter', 'Painter', 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_engineer', 'Engineer', 2, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_gypsum', 'Gypsum Worker', 3, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_waterproofing', 'Waterproofing Mistry', 4, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_epoxy_pu', 'Epoxy & PU Technician', 5, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_electrician', 'Electrician', 6, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_plumber', 'Plumber', 7, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_tiles', 'Tiles Worker', 8, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_pvc_wpc', 'PVC/WPC Worker', 9, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_mason', 'Mason', 10, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_carpenter', 'Carpenter', 11, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_aluminium_glass', 'Aluminium & Glass Worker', 12, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_general_labour', 'General Labour', 13, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('wcat_other', 'Other Worker', 14, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');

-- 7. Server-side Authentication & RBAC Users (zero hardcoded default passwords)
CREATE TABLE IF NOT EXISTS app_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff', 'viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  auth_provider TEXT NOT NULL DEFAULT 'password',
  firebase_uid TEXT DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  token_version INTEGER NOT NULL DEFAULT 1,
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT DEFAULT '',
  last_login_at TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_app_users_email ON app_users(lower(email));
CREATE INDEX IF NOT EXISTS idx_app_users_firebase_uid ON app_users(firebase_uid);

-- 8. Distributed Rate Limiting Buckets (used across Cloudflare Worker isolates & SQLite)
CREATE TABLE IF NOT EXISTS app_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON app_rate_limits(window_start);
