-- COLOUR CAT — Quotation & Agreement Management
-- Cloudflare D1 & SQLite Initial Migration (0001_initial)

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  designation TEXT DEFAULT '',
  attention TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  nid TEXT DEFAULT '',
  father_name TEXT DEFAULT '',
  address TEXT DEFAULT '',
  project_name TEXT DEFAULT '',
  area_code TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);

CREATE TABLE IF NOT EXISTS quotations (
  id TEXT PRIMARY KEY,
  ref_number TEXT NOT NULL UNIQUE,
  quotation_no TEXT NOT NULL UNIQUE,
  customer_id TEXT,
  client_name TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  project_name TEXT DEFAULT '',
  quote_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Draft',
  language TEXT NOT NULL DEFAULT 'English',
  length_mode TEXT NOT NULL DEFAULT 'Full',
  format_pref TEXT NOT NULL DEFAULT 'Both',
  current_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_quotations_ref ON quotations(ref_number);
CREATE INDEX IF NOT EXISTS idx_quotations_client ON quotations(client_name);
CREATE INDEX IF NOT EXISTS idx_quotations_date ON quotations(quote_date);

CREATE TABLE IF NOT EXISTS quotation_versions (
  id TEXT PRIMARY KEY,
  quotation_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  ref_number TEXT NOT NULL,
  quotation_no TEXT NOT NULL,
  quote_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Draft',
  language TEXT NOT NULL DEFAULT 'English',
  length_mode TEXT NOT NULL DEFAULT 'Full',
  format_pref TEXT NOT NULL DEFAULT 'Both',
  answers_json TEXT NOT NULL,
  boq_rows_json TEXT NOT NULL,
  extra_config_json TEXT NOT NULL DEFAULT '{}',
  version_note TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
  UNIQUE(quotation_id, version_number)
);

CREATE TABLE IF NOT EXISTS agreements (
  id TEXT PRIMARY KEY,
  ref_number TEXT NOT NULL UNIQUE,
  quotation_id TEXT,
  quotation_ref TEXT DEFAULT '',
  quotation_version INTEGER,
  customer_id TEXT,
  client_name TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  project_name TEXT DEFAULT '',
  agreement_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Draft',
  language TEXT NOT NULL DEFAULT 'Bangla',
  page_setup TEXT NOT NULL DEFAULT 'stamp_paper',
  current_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE SET NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_agreements_ref ON agreements(ref_number);
CREATE INDEX IF NOT EXISTS idx_agreements_date ON agreements(agreement_date);

CREATE TABLE IF NOT EXISTS agreement_versions (
  id TEXT PRIMARY KEY,
  agreement_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  ref_number TEXT NOT NULL,
  agreement_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Draft',
  language TEXT NOT NULL DEFAULT 'Bangla',
  page_setup TEXT NOT NULL DEFAULT 'stamp_paper',
  data_json TEXT NOT NULL,
  clauses_json TEXT NOT NULL,
  version_note TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (agreement_id) REFERENCES agreements(id) ON DELETE CASCADE,
  UNIQUE(agreement_id, version_number)
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ref_counters (
  counter_key TEXT PRIMARY KEY,
  last_serial INTEGER NOT NULL DEFAULT 0
);
