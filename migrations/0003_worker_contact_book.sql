-- COLOUR CAT — Central Worker Contact Book & Phone Contacts Integration
-- Additive Migration 0003 (preserves all existing customer, quotation, agreement, project & document records)

CREATE TABLE IF NOT EXISTS worker_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 100,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_worker_categories_sort ON worker_categories(sort_order, name);

CREATE TABLE IF NOT EXISTS workers (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  primary_phone TEXT NOT NULL,
  normalized_primary_phone TEXT NOT NULL DEFAULT '',
  alt_phone TEXT DEFAULT '',
  normalized_alt_phone TEXT DEFAULT '',
  whatsapp_number TEXT DEFAULT '',
  primary_category_id TEXT,
  primary_category_name TEXT NOT NULL DEFAULT 'Other Worker',
  photo_data_url TEXT DEFAULT '',
  address TEXT DEFAULT '',
  working_area TEXT DEFAULT '',
  years_experience REAL,
  specialization TEXT DEFAULT '',
  daily_rate TEXT DEFAULT '',
  contract_rate TEXT DEFAULT '',
  availability_status TEXT NOT NULL DEFAULT 'Available',
  personal_notes TEXT DEFAULT '',
  emergency_contact TEXT DEFAULT '',
  linked_customer_id TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  import_source TEXT NOT NULL DEFAULT 'manual',
  owner_uid TEXT DEFAULT '',
  last_contacted_at TEXT DEFAULT '',
  last_viewed_at TEXT DEFAULT '',
  saved_to_phone_at TEXT DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (primary_category_id) REFERENCES worker_categories(id) ON DELETE SET NULL,
  FOREIGN KEY (linked_customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_workers_norm_primary ON workers(normalized_primary_phone);
CREATE INDEX IF NOT EXISTS idx_workers_norm_alt ON workers(normalized_alt_phone);
CREATE INDEX IF NOT EXISTS idx_workers_name ON workers(full_name);
CREATE INDEX IF NOT EXISTS idx_workers_category ON workers(primary_category_id);
CREATE INDEX IF NOT EXISTS idx_workers_area ON workers(working_area);
CREATE INDEX IF NOT EXISTS idx_workers_availability ON workers(availability_status);
CREATE INDEX IF NOT EXISTS idx_workers_archived ON workers(archived);

CREATE TABLE IF NOT EXISTS worker_category_links (
  worker_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (worker_id, category_id),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES worker_categories(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_worker_cat_links_cat ON worker_category_links(category_id);

CREATE TABLE IF NOT EXISTS worker_skills (
  id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  skill_name TEXT NOT NULL,
  UNIQUE(worker_id, skill_name),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_worker_skills_worker ON worker_skills(worker_id);
CREATE INDEX IF NOT EXISTS idx_worker_skills_name ON worker_skills(skill_name);

CREATE TABLE IF NOT EXISTS worker_project_assignments (
  id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  project_id TEXT,
  site_visit_id TEXT,
  agreement_id TEXT,
  role_title TEXT DEFAULT '',
  work_status TEXT NOT NULL DEFAULT 'Assigned',
  start_date TEXT DEFAULT '',
  end_date TEXT DEFAULT '',
  daily_rate_agreed TEXT DEFAULT '',
  attendance_days REAL NOT NULL DEFAULT 0,
  total_paid TEXT DEFAULT '',
  payment_status TEXT NOT NULL DEFAULT 'Pending',
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  FOREIGN KEY (site_visit_id) REFERENCES site_visits(id) ON DELETE SET NULL,
  FOREIGN KEY (agreement_id) REFERENCES agreements(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_worker_assign_worker ON worker_project_assignments(worker_id);
CREATE INDEX IF NOT EXISTS idx_worker_assign_project ON worker_project_assignments(project_id);
CREATE INDEX IF NOT EXISTS idx_worker_assign_visit ON worker_project_assignments(site_visit_id);

CREATE TABLE IF NOT EXISTS worker_notes (
  id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  note_text TEXT NOT NULL,
  note_type TEXT NOT NULL DEFAULT 'General',
  created_at TEXT NOT NULL,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_worker_notes_worker ON worker_notes(worker_id);

CREATE TABLE IF NOT EXISTS worker_documents (
  worker_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (worker_id, document_id),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_worker_docs_worker ON worker_documents(worker_id);
