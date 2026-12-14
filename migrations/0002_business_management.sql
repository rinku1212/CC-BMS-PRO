-- COLOUR CAT — Complete Business Management System Upgrade
-- Additive Migration 0002 (preserves all existing records)

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  customer_id TEXT,
  name TEXT NOT NULL,
  address TEXT DEFAULT '',
  area_name TEXT DEFAULT '',
  area_code TEXT DEFAULT '',
  property_type TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Active',
  notes TEXT DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_customer ON projects(customer_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);

CREATE TABLE IF NOT EXISTS site_visits (
  id TEXT PRIMARY KEY,
  customer_id TEXT,
  project_id TEXT,
  ref_number TEXT NOT NULL UNIQUE,
  visit_date TEXT NOT NULL,
  site_address TEXT DEFAULT '',
  purpose TEXT DEFAULT '',
  inspector TEXT DEFAULT '',
  category TEXT DEFAULT '',
  observations TEXT DEFAULT '',
  measurements TEXT DEFAULT '',
  surface_conditions TEXT DEFAULT '',
  recommendations TEXT DEFAULT '',
  required_materials TEXT DEFAULT '',
  next_action TEXT DEFAULT '',
  followup_date TEXT DEFAULT '',
  summary_report TEXT DEFAULT '',
  detailed_report TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Completed',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_site_visits_customer ON site_visits(customer_id);
CREATE INDEX IF NOT EXISTS idx_site_visits_date ON site_visits(visit_date);

CREATE TABLE IF NOT EXISTS followups (
  id TEXT PRIMARY KEY,
  customer_id TEXT,
  project_id TEXT,
  site_visit_id TEXT,
  quotation_id TEXT,
  agreement_id TEXT,
  title TEXT NOT NULL,
  due_date TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'Normal',
  purpose TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  next_action TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pending',
  completed_at TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  FOREIGN KEY (site_visit_id) REFERENCES site_visits(id) ON DELETE SET NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE SET NULL,
  FOREIGN KEY (agreement_id) REFERENCES agreements(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_followups_due ON followups(due_date);
CREATE INDEX IF NOT EXISTS idx_followups_status ON followups(status);
CREATE INDEX IF NOT EXISTS idx_followups_customer ON followups(customer_id);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  customer_id TEXT,
  project_id TEXT,
  site_visit_id TEXT,
  quotation_id TEXT,
  agreement_id TEXT,
  category TEXT NOT NULL DEFAULT 'General',
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  file_size INTEGER NOT NULL DEFAULT 0,
  caption TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  is_protected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  FOREIGN KEY (site_visit_id) REFERENCES site_visits(id) ON DELETE SET NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE SET NULL,
  FOREIGN KEY (agreement_id) REFERENCES agreements(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_documents_customer ON documents(customer_id);
CREATE INDEX IF NOT EXISTS idx_documents_visit ON documents(site_visit_id);
CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category);
