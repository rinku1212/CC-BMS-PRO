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

const DB_PATH = path.join(DATA_DIR, 'colourcat.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

function runSqlFile(relPath: string) {
  const fullPath = path.resolve(process.cwd(), relPath);
  if (fs.existsSync(fullPath)) {
    const sql = fs.readFileSync(fullPath, 'utf-8');
    db.exec(sql);
  }
}

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{name: string}>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

runSqlFile('migrations/0001_initial.sql');
runSqlFile('migrations/0002_business_management.sql');
runSqlFile('migrations/0003_worker_contact_book.sql');

// Safe idempotent column additions on existing tables
ensureColumn('customers', 'alt_phone', `TEXT DEFAULT ''`);
ensureColumn('customers', 'area_name', `TEXT DEFAULT ''`);
ensureColumn('customers', 'customer_type', `TEXT DEFAULT 'Individual'`);
ensureColumn('customers', 'status', `TEXT DEFAULT 'Active'`);
ensureColumn('customers', 'priority', `TEXT DEFAULT 'Normal'`);
ensureColumn('customers', 'last_activity_at', `TEXT DEFAULT ''`);
ensureColumn('customers', 'archived', `INTEGER NOT NULL DEFAULT 0`);

ensureColumn('quotations', 'project_id', `TEXT`);
ensureColumn('quotations', 'site_visit_id', `TEXT`);
ensureColumn('quotations', 'followup_date', `TEXT DEFAULT ''`);
ensureColumn('quotations', 'next_action', `TEXT DEFAULT ''`);
ensureColumn('quotations', 'archived', `INTEGER NOT NULL DEFAULT 0`);

ensureColumn('agreements', 'agreement_category', `TEXT NOT NULL DEFAULT 'customer'`);
ensureColumn('agreements', 'project_id', `TEXT`);
ensureColumn('agreements', 'painter_name', `TEXT DEFAULT ''`);
ensureColumn('agreements', 'painter_phone', `TEXT DEFAULT ''`);
ensureColumn('agreements', 'work_type', `TEXT DEFAULT ''`);
ensureColumn('agreements', 'archived', `INTEGER NOT NULL DEFAULT 0`);
ensureColumn('agreements', 'worker_id', `TEXT`);

ensureColumn('site_visits', 'worker_id', `TEXT`);
ensureColumn('documents', 'worker_id', `TEXT`);

// Ensure existing customers have last_activity_at populated
db.exec(
  `UPDATE customers SET last_activity_at = updated_at WHERE last_activity_at = '' OR last_activity_at IS NULL;`,
);

// Seed the 14 initial Worker Contact Book categories idempotently
const DEFAULT_WORKER_CATEGORIES = [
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

const seedCategoryStmt = db.prepare(
  `INSERT OR IGNORE INTO worker_categories (id, name, sort_order, is_default, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
);
const seedTs = new Date().toISOString();
for (const [id, name, sortOrder] of DEFAULT_WORKER_CATEGORIES) {
  seedCategoryStmt.run(id, name, sortOrder, seedTs, seedTs);
}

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
  const digits = String(raw || '').replace(/[^\d]/g, '');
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

export function touchCustomerActivity(customerId: string | null | undefined) {
  if (!customerId) return;
  const now = nowIso();
  db.prepare(`UPDATE customers SET last_activity_at = ?, updated_at = ? WHERE id = ?`).run(
    now,
    now,
    customerId,
  );
}
