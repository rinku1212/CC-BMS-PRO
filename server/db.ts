import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, {recursive: true});
}

export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, {recursive: true});
}

export const DEFAULT_WORKER_CATEGORIES = [
  ['wcat_painter', 'Painter', 1],
  ['wcat_engineer', 'Engineer', 2],
  ['wcat_gypsum', 'Gypsum Worker', 3],
  ['wcat_waterproofing', 'Waterproofing Mistry', 4],
  ['wcat_epoxy_pu', 'Epoxy & PU Technician', 5],
  ['wcat_electrician', 'Electrician', 6],
  ['wcat_plumber', 'Plumber', 7],
  ['wcat_tiles', 'Tiles Worker', 8],
  ['wcat_pvc_wpc', 'PVC/WPC Worker', 9],
  ['wcat_mason', 'Mason', 10],
  ['wcat_carpenter', 'Carpenter', 11],
  ['wcat_aluminium_glass', 'Aluminium & Glass Worker', 12],
  ['wcat_general_labour', 'General Labour', 13],
  ['wcat_other', 'Other Worker', 14],
] as const;

function runSqlFile(targetDb: DatabaseSync, relPath: string) {
  const fullPath = path.resolve(process.cwd(), relPath);
  if (fs.existsSync(fullPath)) {
    const sql = fs.readFileSync(fullPath, 'utf-8');
    targetDb.exec(sql);
  }
}

function ensureColumn(
  targetDb: DatabaseSync,
  table: string,
  column: string,
  definition: string,
) {
  const cols = targetDb
    .prepare(`PRAGMA table_info(${table})`)
    .all() as Array<{name: string}>;
  if (!cols.some((c) => c.name === column)) {
    targetDb.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function seedDefaultWorkerCategories(targetDb: DatabaseSync, timestamp?: string) {
  const seedCategoryStmt = targetDb.prepare(
    `INSERT OR IGNORE INTO worker_categories (id, name, sort_order, is_default, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
  );
  const ts = timestamp || new Date().toISOString();
  for (const [id, name, sortOrder] of DEFAULT_WORKER_CATEGORIES) {
    seedCategoryStmt.run(id, name, sortOrder, ts, ts);
  }
}

export function initializeDatabaseSchema(
  targetDb: DatabaseSync,
  options?: {walMode?: boolean},
): DatabaseSync {
  targetDb.exec('PRAGMA foreign_keys = ON;');
  if (options?.walMode !== false) {
    try {
      targetDb.exec('PRAGMA journal_mode = WAL;');
    } catch {
      // :memory: DBs do not use WAL
    }
  }

  runSqlFile(targetDb, 'migrations/0001_initial.sql');
  runSqlFile(targetDb, 'migrations/0002_business_management.sql');
  runSqlFile(targetDb, 'migrations/0003_worker_contact_book.sql');
  runSqlFile(targetDb, 'migrations/0005_knowledge_library.sql');

  // Safe idempotent column additions on existing tables
  ensureColumn(targetDb, 'customers', 'alt_phone', `TEXT DEFAULT ''`);
  ensureColumn(targetDb, 'customers', 'area_name', `TEXT DEFAULT ''`);
  ensureColumn(targetDb, 'customers', 'customer_type', `TEXT DEFAULT 'Individual'`);
  ensureColumn(targetDb, 'customers', 'status', `TEXT DEFAULT 'Active'`);
  ensureColumn(targetDb, 'customers', 'priority', `TEXT DEFAULT 'Normal'`);
  ensureColumn(targetDb, 'customers', 'last_activity_at', `TEXT DEFAULT ''`);
  ensureColumn(targetDb, 'customers', 'archived', `INTEGER NOT NULL DEFAULT 0`);

  ensureColumn(targetDb, 'quotations', 'project_id', `TEXT`);
  ensureColumn(targetDb, 'quotations', 'site_visit_id', `TEXT`);
  ensureColumn(targetDb, 'quotations', 'followup_date', `TEXT DEFAULT ''`);
  ensureColumn(targetDb, 'quotations', 'next_action', `TEXT DEFAULT ''`);
  ensureColumn(targetDb, 'quotations', 'archived', `INTEGER NOT NULL DEFAULT 0`);

  ensureColumn(targetDb, 'agreements', 'agreement_category', `TEXT NOT NULL DEFAULT 'customer'`);
  ensureColumn(targetDb, 'agreements', 'project_id', `TEXT`);
  ensureColumn(targetDb, 'agreements', 'painter_name', `TEXT DEFAULT ''`);
  ensureColumn(targetDb, 'agreements', 'painter_phone', `TEXT DEFAULT ''`);
  ensureColumn(targetDb, 'agreements', 'work_type', `TEXT DEFAULT ''`);
  ensureColumn(targetDb, 'agreements', 'archived', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn(targetDb, 'agreements', 'worker_id', `TEXT`);

  ensureColumn(targetDb, 'site_visits', 'worker_id', `TEXT`);
  ensureColumn(targetDb, 'documents', 'worker_id', `TEXT`);
  ensureColumn(targetDb, 'documents', 'storage_backend', `TEXT NOT NULL DEFAULT 'local'`);
  ensureColumn(targetDb, 'documents', 'r2_key', `TEXT DEFAULT ''`);
  ensureColumn(targetDb, 'documents', 'sha256', `TEXT DEFAULT ''`);
  ensureColumn(targetDb, 'documents', 'upload_status', `TEXT NOT NULL DEFAULT 'committed'`);

  // V3.1 Reliability upgrade: freeze settings snapshot per immutable document version
  ensureColumn(
    targetDb,
    'quotation_versions',
    'settings_snapshot_json',
    `TEXT NOT NULL DEFAULT '{}'`,
  );
  ensureColumn(
    targetDb,
    'agreement_versions',
    'settings_snapshot_json',
    `TEXT NOT NULL DEFAULT '{}'`,
  );

  targetDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_customers_archived ON customers(archived);
    CREATE INDEX IF NOT EXISTS idx_quotations_archived ON quotations(archived);
    CREATE INDEX IF NOT EXISTS idx_quotations_customer ON quotations(customer_id);
    CREATE INDEX IF NOT EXISTS idx_agreements_archived ON agreements(archived);
    CREATE INDEX IF NOT EXISTS idx_agreements_worker ON agreements(worker_id);
    CREATE INDEX IF NOT EXISTS idx_site_visits_worker ON site_visits(worker_id);
    CREATE INDEX IF NOT EXISTS idx_documents_worker ON documents(worker_id);
    CREATE INDEX IF NOT EXISTS idx_documents_stored_name ON documents(stored_name);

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

    CREATE TABLE IF NOT EXISTS app_rate_limits (
      bucket_key TEXT PRIMARY KEY,
      window_start INTEGER NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON app_rate_limits(window_start);
  `);

  targetDb.exec(
    `UPDATE customers SET last_activity_at = updated_at WHERE last_activity_at = '' OR last_activity_at IS NULL;`,
  );

  seedDefaultWorkerCategories(targetDb);
  return targetDb;
}

export function createIsolatedDb(dbPath = ':memory:'): DatabaseSync {
  const isolated = new DatabaseSync(dbPath);
  return initializeDatabaseSchema(isolated, {walMode: dbPath !== ':memory:'});
}

const DB_PATH = path.join(DATA_DIR, 'colourcat.db');
const db = initializeDatabaseSchema(new DatabaseSync(DB_PATH), {walMode: true});

export function getDb(): DatabaseSync {
  return db;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeBdMobile(raw: string): string {
  const ascii = String(raw || '').replace(/[০-৯]/g, (ch) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(ch)),
  );
  const digits = ascii.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('8801') && digits.length >= 13) {
    return digits.slice(2, 13);
  }
  if (digits.startsWith('880') && digits.length >= 12) {
    return `0${digits.slice(3)}`;
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return `0${digits}`;
  }
  return digits;
}

export function touchCustomerActivity(
  customerId: string | null | undefined,
  targetDb: DatabaseSync = db,
) {
  if (!customerId) return;
  const now = nowIso();
  targetDb
    .prepare(`UPDATE customers SET last_activity_at = ?, updated_at = ? WHERE id = ?`)
    .run(now, now, customerId);
}
