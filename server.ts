import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {createServer as createViteServer} from 'vite';
import {
  getDb,
  makeId,
  normalizeBdMobile,
  nowIso,
  touchCustomerActivity,
  UPLOADS_DIR,
} from './server/db.ts';

const PORT = Number(process.env.PORT || 3000);

const ALLOWED_UPLOAD_MIME_PREFIXES = ['image/'];
const ALLOWED_UPLOAD_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'text/csv',
  'application/json',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.csv',
  '.txt',
  '.json',
]);

const MAX_UPLOAD_BYTES = 12 * 1024 * 1024; // 12 MB per uploaded file

function parseJsonSafe(raw: unknown, fallback: unknown): unknown {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function sanitizeFileName(raw: string): string {
  const base = path.basename(String(raw || 'file')).replace(/[^a-zA-Z0-9._-]+/g, '_');
  return base.slice(0, 120) || 'document';
}

function isAllowedUpload(fileName: string, mimeType: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  const mimeLower = String(mimeType || '').toLowerCase().split(';')[0].trim();
  const mimeOk =
    ALLOWED_UPLOAD_MIME_PREFIXES.some((p) => mimeLower.startsWith(p)) ||
    ALLOWED_UPLOAD_MIMES.has(mimeLower);
  const extOk = !ext || ALLOWED_EXTENSIONS.has(ext);
  // Disallow dangerous active/script files explicitly even if MIME spoofed
  if (['.html', '.htm', '.js', '.mjs', '.cjs', '.sh', '.exe', '.bat', '.php'].includes(ext)) {
    return false;
  }
  return mimeOk && extOk;
}

function resolveUploadPathSafe(storedName: string): string | null {
  const cleanName = path.basename(storedName);
  if (!cleanName || cleanName !== storedName) return null;
  const resolved = path.resolve(UPLOADS_DIR, cleanName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

function findCustomerDuplicates(
  db: ReturnType<typeof getDb>,
  params: {name?: string; phone?: string; alt_phone?: string; address?: string; excludeId?: string},
) {
  const normPhone = normalizeBdMobile(params.phone || '');
  const normAlt = normalizeBdMobile(params.alt_phone || '');
  const nameLower = String(params.name || '').trim().toLowerCase();
  const addressLower = String(params.address || '').trim().toLowerCase();

  const allCustomers = db
    .prepare(`SELECT * FROM customers WHERE archived = 0 ORDER BY updated_at DESC`)
    .all() as Array<Record<string, unknown>>;

  const matches: Array<{customer: Record<string, unknown>; reason: string}> = [];
  for (const c of allCustomers) {
    if (params.excludeId && String(c.id) === params.excludeId) continue;
    const cPhone = normalizeBdMobile(String(c.phone || ''));
    const cAlt = normalizeBdMobile(String(c.alt_phone || ''));
    const cName = String(c.name || '').trim().toLowerCase();
    const cAddr = String(c.address || '').trim().toLowerCase();

    if (normPhone && (normPhone === cPhone || normPhone === cAlt)) {
      matches.push({customer: c, reason: 'Matching mobile number'});
      continue;
    }
    if (normAlt && (normAlt === cPhone || normAlt === cAlt)) {
      matches.push({customer: c, reason: 'Matching alternative number'});
      continue;
    }
    if (nameLower && cName === nameLower) {
      if (addressLower && cAddr && (cAddr.includes(addressLower) || addressLower.includes(cAddr))) {
        matches.push({customer: c, reason: 'Matching name & address'});
      } else {
        matches.push({customer: c, reason: 'Matching customer name'});
      }
    }
  }
  return matches;
}

function isSafeHttpUrl(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isSafePhotoDataUrl(raw: string): boolean {
  const val = String(raw || '').trim();
  if (!val) return true;
  if (val.length > 2 * 1024 * 1024) return false;
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val);
}

function isValidPhoneValue(raw: string): boolean {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  return digits.length >= 6 && digits.length <= 20;
}

function hydrateWorkers(
  db: ReturnType<typeof getDb>,
  rows: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  if (!rows.length) return [];
  const ids = rows.map((r) => String(r.id));
  const placeholders = ids.map(() => '?').join(',');

  const catLinks = db
    .prepare(
      `SELECT l.worker_id, l.category_id, l.is_primary, wc.name as category_name
       FROM worker_category_links l
       JOIN worker_categories wc ON wc.id = l.category_id
       WHERE l.worker_id IN (${placeholders})
       ORDER BY l.is_primary DESC, wc.sort_order ASC, wc.name ASC`,
    )
    .all(...ids) as Array<{
    worker_id: string;
    category_id: string;
    is_primary: number;
    category_name: string;
  }>;

  const skillsRows = db
    .prepare(
      `SELECT worker_id, skill_name FROM worker_skills WHERE worker_id IN (${placeholders}) ORDER BY skill_name ASC`,
    )
    .all(...ids) as Array<{worker_id: string; skill_name: string}>;

  const catMap = new Map<string, {ids: string[]; names: string[]}>();
  for (const link of catLinks) {
    const entry = catMap.get(link.worker_id) || {ids: [], names: []};
    if (!entry.ids.includes(link.category_id)) {
      entry.ids.push(link.category_id);
      entry.names.push(link.category_name);
    }
    catMap.set(link.worker_id, entry);
  }

  const skillMap = new Map<string, string[]>();
  for (const sr of skillsRows) {
    const arr = skillMap.get(sr.worker_id) || [];
    arr.push(sr.skill_name);
    skillMap.set(sr.worker_id, arr);
  }

  return rows.map((r) => {
    const id = String(r.id);
    const cats = catMap.get(id);
    const fallbackId = r.primary_category_id ? [String(r.primary_category_id)] : [];
    const fallbackName = r.primary_category_name ? [String(r.primary_category_name)] : [];
    return {
      ...r,
      category_ids: cats?.ids.length ? cats.ids : fallbackId,
      category_names: cats?.names.length ? cats.names : fallbackName,
      skills: skillMap.get(id) || [],
    };
  });
}

function findWorkerDuplicateMatches(
  db: ReturnType<typeof getDb>,
  params: {primary_phone?: string; alt_phone?: string; excludeId?: string},
) {
  const normPrimary = normalizeBdMobile(params.primary_phone || '');
  const normAlt = normalizeBdMobile(params.alt_phone || '');
  if (!normPrimary && !normAlt) return [];

  const allWorkers = hydrateWorkers(
    db,
    db
      .prepare(
        `SELECT w.*, c.name as linked_customer_name
         FROM workers w
         LEFT JOIN customers c ON c.id = w.linked_customer_id
         WHERE w.archived = 0
         ORDER BY w.updated_at DESC`,
      )
      .all() as Array<Record<string, unknown>>,
  );

  const matches: Array<{
    worker: Record<string, unknown>;
    matchedField: 'primary_phone' | 'alt_phone';
    normalizedNumber: string;
    reason: string;
  }> = [];

  for (const w of allWorkers) {
    if (params.excludeId && String(w.id) === params.excludeId) continue;
    const wPrimary = normalizeBdMobile(String(w.primary_phone || ''));
    const wAlt = normalizeBdMobile(String(w.alt_phone || ''));

    if (normPrimary && (normPrimary === wPrimary || normPrimary === wAlt)) {
      matches.push({
        worker: w,
        matchedField: 'primary_phone',
        normalizedNumber: normPrimary,
        reason: 'Matching primary mobile number',
      });
      continue;
    }
    if (normAlt && (normAlt === wPrimary || normAlt === wAlt)) {
      matches.push({
        worker: w,
        matchedField: 'alt_phone',
        normalizedNumber: normAlt,
        reason: 'Matching alternative mobile number',
      });
    }
  }
  return matches;
}

function syncWorkerCategoriesAndSkills(
  db: ReturnType<typeof getDb>,
  workerId: string,
  primaryCategoryId: string | null,
  categoryIdsInput: string[],
  skillsInput: string[],
) {
  const cleanCatIds = Array.from(
    new Set([primaryCategoryId, ...categoryIdsInput].filter((v): v is string => Boolean(v && v.trim()))),
  );
  db.prepare(`DELETE FROM worker_category_links WHERE worker_id = ?`).run(workerId);
  const insertCat = db.prepare(
    `INSERT OR IGNORE INTO worker_category_links (worker_id, category_id, is_primary) VALUES (?, ?, ?)`,
  );
  for (const cid of cleanCatIds) {
    const exists = db.prepare(`SELECT id FROM worker_categories WHERE id = ?`).get(cid);
    if (exists) {
      insertCat.run(workerId, cid, cid === primaryCategoryId ? 1 : 0);
    }
  }

  const cleanSkills = Array.from(
    new Set(
      skillsInput
        .map((s) => String(s || '').trim())
        .filter((s) => s.length > 0 && s.length <= 80),
    ),
  );
  db.prepare(`DELETE FROM worker_skills WHERE worker_id = ?`).run(workerId);
  const insertSkill = db.prepare(
    `INSERT OR IGNORE INTO worker_skills (id, worker_id, skill_name) VALUES (?, ?, ?)`,
  );
  for (const sk of cleanSkills) {
    insertSkill.run(makeId('wsk'), workerId, sk);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '20mb'}));

  const db = getDb();

  // Security headers for preview/API responses
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ok: true});
  });

  // ---------------- CUSTOMERS ----------------
  app.get('/api/customers', (req, res) => {
    const q = String(req.query.q || '').trim();
    const area = String(req.query.area || '').trim();
    const status = String(req.query.status || '').trim();
    const priority = String(req.query.priority || '').trim();
    const includeArchived = String(req.query.archived || '0') === '1';

    let sql = `SELECT * FROM customers WHERE 1=1`;
    const params: Array<string | number> = [];
    if (!includeArchived) {
      sql += ` AND archived = 0`;
    }
    if (q) {
      sql += ` AND (name LIKE ? OR phone LIKE ? OR alt_phone LIKE ? OR project_name LIKE ? OR address LIKE ? OR area_name LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like);
    }
    if (area && area !== 'All') {
      sql += ` AND (lower(area_name) = lower(?) OR lower(area_code) = lower(?))`;
      params.push(area, area);
    }
    if (status && status !== 'All') {
      sql += ` AND status = ?`;
      params.push(status);
    }
    if (priority && priority !== 'All') {
      sql += ` AND priority = ?`;
      params.push(priority);
    }
    sql += ` ORDER BY COALESCE(NULLIF(last_activity_at, ''), updated_at) DESC`;

    const rows = db.prepare(sql).all(...params);
    res.json({customers: rows});
  });

  app.post('/api/customers/check-duplicate', (req, res) => {
    const body = req.body || {};
    const matches = findCustomerDuplicates(db, {
      name: String(body.name || ''),
      phone: String(body.phone || ''),
      alt_phone: String(body.alt_phone || ''),
      address: String(body.address || ''),
      excludeId: body.excludeId ? String(body.excludeId) : undefined,
    });
    res.json({matches});
  });

  app.get('/api/customers/:id/profile', (req, res) => {
    const customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(req.params.id);
    if (!customer) {
      res.status(404).json({error: 'Customer not found.'});
      return;
    }
    const projects = db
      .prepare(`SELECT * FROM projects WHERE customer_id = ? ORDER BY updated_at DESC`)
      .all(req.params.id);
    const siteVisits = db
      .prepare(`SELECT * FROM site_visits WHERE customer_id = ? ORDER BY visit_date DESC, updated_at DESC`)
      .all(req.params.id);
    const quotations = db
      .prepare(`SELECT * FROM quotations WHERE customer_id = ? ORDER BY updated_at DESC`)
      .all(req.params.id);
    const agreements = db
      .prepare(`SELECT * FROM agreements WHERE customer_id = ? ORDER BY updated_at DESC`)
      .all(req.params.id);
    const followups = db
      .prepare(`SELECT * FROM followups WHERE customer_id = ? ORDER BY due_date ASC, updated_at DESC`)
      .all(req.params.id);
    const documents = db
      .prepare(`SELECT * FROM documents WHERE customer_id = ? AND archived = 0 ORDER BY created_at DESC`)
      .all(req.params.id);

    res.json({
      customer,
      projects,
      site_visits: siteVisits,
      quotations,
      agreements,
      followups,
      documents,
    });
  });

  app.post('/api/customers', (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (!name) {
      res.status(400).json({error: 'Customer name is required.'});
      return;
    }
    const phone = String(body.phone || '').trim();
    const altPhone = String(body.alt_phone || '').trim();
    const now = nowIso();
    const forceCreate = Boolean(body.forceCreate);

    // Prevent accidental duplicates unless forceCreate is explicitly passed
    if (!body.id && !forceCreate && (phone || altPhone)) {
      const normPhone = normalizeBdMobile(phone);
      const matches = findCustomerDuplicates(db, {name, phone, alt_phone: altPhone, address: body.address});
      const exactSame = matches.find((m) => {
        const cPhone = normalizeBdMobile(String(m.customer.phone || ''));
        return (
          normPhone &&
          cPhone === normPhone &&
          String(m.customer.name || '').trim().toLowerCase() === name.toLowerCase()
        );
      });
      if (exactSame) {
        const existing = exactSame.customer;
        db.prepare(
          `UPDATE customers SET designation=?, attention=?, alt_phone=?, nid=?, father_name=?, address=?, area_name=?, project_name=?, area_code=?, customer_type=?, status=?, priority=?, notes=?, last_activity_at=?, updated_at=? WHERE id=?`,
        ).run(
          String(body.designation || existing.designation || ''),
          String(body.attention || existing.attention || ''),
          String(altPhone || existing.alt_phone || ''),
          String(body.nid || existing.nid || ''),
          String(body.father_name || existing.father_name || ''),
          String(body.address || existing.address || ''),
          String(body.area_name || existing.area_name || ''),
          String(body.project_name || existing.project_name || ''),
          String(body.area_code || existing.area_code || ''),
          String(body.customer_type || existing.customer_type || 'Individual'),
          String(body.status || existing.status || 'Active'),
          String(body.priority || existing.priority || 'Normal'),
          String(body.notes || existing.notes || ''),
          now,
          now,
          String(existing.id),
        );
        const updated = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(String(existing.id));
        res.json({customer: updated, deduplicated: true});
        return;
      }
    }

    const id = String(body.id || makeId('cust'));
    const existingById = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;

    if (existingById) {
      db.prepare(
        `UPDATE customers SET name=?, designation=?, attention=?, phone=?, alt_phone=?, nid=?, father_name=?, address=?, area_name=?, project_name=?, area_code=?, customer_type=?, status=?, priority=?, notes=?, archived=?, last_activity_at=?, updated_at=? WHERE id=?`,
      ).run(
        name,
        String(body.designation ?? existingById.designation ?? ''),
        String(body.attention ?? existingById.attention ?? ''),
        phone,
        altPhone,
        String(body.nid ?? existingById.nid ?? ''),
        String(body.father_name ?? existingById.father_name ?? ''),
        String(body.address ?? existingById.address ?? ''),
        String(body.area_name ?? existingById.area_name ?? ''),
        String(body.project_name ?? existingById.project_name ?? ''),
        String(body.area_code ?? existingById.area_code ?? ''),
        String(body.customer_type ?? existingById.customer_type ?? 'Individual'),
        String(body.status ?? existingById.status ?? 'Active'),
        String(body.priority ?? existingById.priority ?? 'Normal'),
        String(body.notes ?? existingById.notes ?? ''),
        body.archived !== undefined ? Number(Boolean(body.archived)) : Number(existingById.archived || 0),
        now,
        now,
        id,
      );
    } else {
      db.prepare(
        `INSERT INTO customers (id, name, designation, attention, phone, alt_phone, nid, father_name, address, area_name, project_name, area_code, customer_type, status, priority, notes, last_activity_at, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        name,
        String(body.designation || ''),
        String(body.attention || ''),
        phone,
        altPhone,
        String(body.nid || ''),
        String(body.father_name || ''),
        String(body.address || ''),
        String(body.area_name || ''),
        String(body.project_name || ''),
        String(body.area_code || ''),
        String(body.customer_type || 'Individual'),
        String(body.status || 'Active'),
        String(body.priority || 'Normal'),
        String(body.notes || ''),
        now,
        Number(Boolean(body.archived)),
        now,
        now,
      );
    }

    const customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id);
    res.json({customer});
  });

  app.delete('/api/customers/:id', (req, res) => {
    const linkedQt = db
      .prepare(`SELECT COUNT(*) as c FROM quotations WHERE customer_id = ?`)
      .get(req.params.id) as {c: number};
    const linkedAgr = db
      .prepare(`SELECT COUNT(*) as c FROM agreements WHERE customer_id = ?`)
      .get(req.params.id) as {c: number};
    if ((linkedQt?.c || 0) > 0 || (linkedAgr?.c || 0) > 0) {
      res.status(409).json({
        error:
          'This customer has linked quotations or agreements. Archive the customer instead of permanently deleting historical links.',
      });
      return;
    }
    db.prepare(`DELETE FROM customers WHERE id = ?`).run(req.params.id);
    res.json({ok: true});
  });

  // ---------------- PROJECTS ----------------
  app.get('/api/projects', (req, res) => {
    const customerId = String(req.query.customer_id || '').trim();
    const q = String(req.query.q || '').trim();
    let sql = `SELECT p.*, c.name as customer_name, c.phone as customer_phone FROM projects p LEFT JOIN customers c ON c.id = p.customer_id WHERE p.archived = 0`;
    const params: string[] = [];
    if (customerId) {
      sql += ` AND p.customer_id = ?`;
      params.push(customerId);
    }
    if (q) {
      sql += ` AND (p.name LIKE ? OR p.address LIKE ? OR p.area_name LIKE ? OR c.name LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    sql += ` ORDER BY p.updated_at DESC`;
    res.json({projects: db.prepare(sql).all(...params)});
  });

  app.post('/api/projects', (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (!name) {
      res.status(400).json({error: 'Project name is required.'});
      return;
    }
    const now = nowIso();
    const id = String(body.id || makeId('prj'));
    const existing = db.prepare(`SELECT id FROM projects WHERE id = ?`).get(id);
    const customerId = body.customer_id ? String(body.customer_id) : null;
    if (existing) {
      db.prepare(
        `UPDATE projects SET customer_id=?, name=?, address=?, area_name=?, area_code=?, property_type=?, status=?, notes=?, archived=?, updated_at=? WHERE id=?`,
      ).run(
        customerId,
        name,
        String(body.address || ''),
        String(body.area_name || ''),
        String(body.area_code || ''),
        String(body.property_type || ''),
        String(body.status || 'Active'),
        String(body.notes || ''),
        Number(Boolean(body.archived)),
        now,
        id,
      );
    } else {
      db.prepare(
        `INSERT INTO projects (id, customer_id, name, address, area_name, area_code, property_type, status, notes, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      ).run(
        id,
        customerId,
        name,
        String(body.address || ''),
        String(body.area_name || ''),
        String(body.area_code || ''),
        String(body.property_type || ''),
        String(body.status || 'Active'),
        String(body.notes || ''),
        now,
        now,
      );
    }
    touchCustomerActivity(customerId);
    const project = db
      .prepare(`SELECT p.*, c.name as customer_name FROM projects p LEFT JOIN customers c ON c.id = p.customer_id WHERE p.id = ?`)
      .get(id);
    res.json({project});
  });

  // ---------------- SITE VISITS ----------------
  app.get('/api/site-visits', (req, res) => {
    const q = String(req.query.q || '').trim();
    const customerId = String(req.query.customer_id || '').trim();
    const workerId = String(req.query.worker_id || '').trim();
    const status = String(req.query.status || '').trim();
    let sql = `SELECT sv.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, w.full_name as worker_name
               FROM site_visits sv
               LEFT JOIN customers c ON c.id = sv.customer_id
               LEFT JOIN projects p ON p.id = sv.project_id
               LEFT JOIN workers w ON w.id = sv.worker_id
               WHERE 1=1`;
    const params: string[] = [];
    if (customerId) {
      sql += ` AND sv.customer_id = ?`;
      params.push(customerId);
    }
    if (workerId) {
      sql += ` AND sv.worker_id = ?`;
      params.push(workerId);
    }
    if (status && status !== 'All') {
      sql += ` AND sv.status = ?`;
      params.push(status);
    }
    if (q) {
      sql += ` AND (sv.ref_number LIKE ? OR sv.site_address LIKE ? OR sv.inspector LIKE ? OR sv.category LIKE ? OR c.name LIKE ? OR p.name LIKE ? OR w.full_name LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like, like);
    }
    sql += ` ORDER BY sv.visit_date DESC, sv.updated_at DESC`;
    res.json({site_visits: db.prepare(sql).all(...params)});
  });

  app.post('/api/site-visits', (req, res) => {
    const body = req.body || {};
    const now = nowIso();
    const visitDate = String(body.visit_date || now.slice(0, 10));
    let refNumber = String(body.ref_number || '').trim();
    const id = String(body.id || '').trim();

    if (!refNumber) {
      const yymmdd = visitDate.replace(/-/g, '').slice(2, 8);
      const count = db.prepare(`SELECT COUNT(*) as c FROM site_visits`).get() as {c: number};
      refNumber = `SV-${yymmdd}${String((count?.c || 0) + 1).padStart(3, '0')}`;
    }

    const customerId = body.customer_id ? String(body.customer_id) : null;
    const projectId = body.project_id ? String(body.project_id) : null;
    const workerId = body.worker_id ? String(body.worker_id) : null;

    if (id) {
      const existing = db.prepare(`SELECT id FROM site_visits WHERE id = ?`).get(id);
      if (!existing) {
        res.status(404).json({error: 'Site visit not found.'});
        return;
      }
      db.prepare(
        `UPDATE site_visits SET customer_id=?, project_id=?, worker_id=?, ref_number=?, visit_date=?, site_address=?, purpose=?, inspector=?, category=?, observations=?, measurements=?, surface_conditions=?, recommendations=?, required_materials=?, next_action=?, followup_date=?, summary_report=?, detailed_report=?, status=?, updated_at=? WHERE id=?`,
      ).run(
        customerId,
        projectId,
        workerId,
        refNumber,
        visitDate,
        String(body.site_address || ''),
        String(body.purpose || ''),
        String(body.inspector || ''),
        String(body.category || ''),
        String(body.observations || ''),
        String(body.measurements || ''),
        String(body.surface_conditions || ''),
        String(body.recommendations || ''),
        String(body.required_materials || ''),
        String(body.next_action || ''),
        String(body.followup_date || ''),
        String(body.summary_report || ''),
        String(body.detailed_report || ''),
        String(body.status || 'Completed'),
        now,
        id,
      );
      touchCustomerActivity(customerId);
      const visit = db
        .prepare(
          `SELECT sv.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, w.full_name as worker_name FROM site_visits sv LEFT JOIN customers c ON c.id = sv.customer_id LEFT JOIN projects p ON p.id = sv.project_id LEFT JOIN workers w ON w.id = sv.worker_id WHERE sv.id = ?`,
        )
        .get(id);
      res.json({site_visit: visit});
      return;
    }

    const newId = makeId('sv');
    const dup = db.prepare(`SELECT id FROM site_visits WHERE ref_number = ?`).get(refNumber);
    if (dup) {
      refNumber = `${refNumber}_${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
    }
    db.prepare(
      `INSERT INTO site_visits (id, customer_id, project_id, worker_id, ref_number, visit_date, site_address, purpose, inspector, category, observations, measurements, surface_conditions, recommendations, required_materials, next_action, followup_date, summary_report, detailed_report, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      newId,
      customerId,
      projectId,
      workerId,
      refNumber,
      visitDate,
      String(body.site_address || ''),
      String(body.purpose || ''),
      String(body.inspector || ''),
      String(body.category || ''),
      String(body.observations || ''),
      String(body.measurements || ''),
      String(body.surface_conditions || ''),
      String(body.recommendations || ''),
      String(body.required_materials || ''),
      String(body.next_action || ''),
      String(body.followup_date || ''),
      String(body.summary_report || ''),
      String(body.detailed_report || ''),
      String(body.status || 'Completed'),
      now,
      now,
    );

    // Optional auto follow-up creation when due date provided
    const fuDate = String(body.followup_date || '').trim();
    if (fuDate && body.create_followup !== false) {
      const fuId = makeId('fu');
      db.prepare(
        `INSERT INTO followups (id, customer_id, project_id, site_visit_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'Normal', ?, ?, ?, 'Pending', '', ?, ?)`,
      ).run(
        fuId,
        customerId,
        projectId,
        newId,
        String(body.next_action || `Site visit follow-up (${refNumber})`),
        fuDate,
        String(body.purpose || 'Site inspection follow-up'),
        String(body.observations || ''),
        String(body.next_action || ''),
        now,
        now,
      );
    }

    touchCustomerActivity(customerId);
    const created = db
      .prepare(
        `SELECT sv.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, w.full_name as worker_name FROM site_visits sv LEFT JOIN customers c ON c.id = sv.customer_id LEFT JOIN projects p ON p.id = sv.project_id LEFT JOIN workers w ON w.id = sv.worker_id WHERE sv.id = ?`,
      )
      .get(newId);
    res.json({site_visit: created});
  });

  // ---------------- FOLLOW-UPS & REMINDERS ----------------
  app.get('/api/followups', (req, res) => {
    const status = String(req.query.status || '').trim();
    const customerId = String(req.query.customer_id || '').trim();
    let sql = `SELECT f.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, q.quotation_no as quotation_no
               FROM followups f
               LEFT JOIN customers c ON c.id = f.customer_id
               LEFT JOIN projects p ON p.id = f.project_id
               LEFT JOIN quotations q ON q.id = f.quotation_id
               WHERE 1=1`;
    const params: string[] = [];
    if (customerId) {
      sql += ` AND f.customer_id = ?`;
      params.push(customerId);
    }
    if (status && status !== 'All') {
      sql += ` AND f.status = ?`;
      params.push(status);
    }
    sql += ` ORDER BY CASE WHEN f.status = 'Pending' THEN 0 ELSE 1 END, f.due_date ASC, f.updated_at DESC`;
    res.json({followups: db.prepare(sql).all(...params)});
  });

  app.post('/api/followups', (req, res) => {
    const body = req.body || {};
    const title = String(body.title || body.next_action || '').trim();
    const dueDate = String(body.due_date || '').trim();
    if (!title || !dueDate) {
      res.status(400).json({error: 'Follow-up title and due date are required.'});
      return;
    }
    const now = nowIso();
    const id = String(body.id || makeId('fu'));
    const customerId = body.customer_id ? String(body.customer_id) : null;
    const projectId = body.project_id ? String(body.project_id) : null;
    const siteVisitId = body.site_visit_id ? String(body.site_visit_id) : null;
    const quotationId = body.quotation_id ? String(body.quotation_id) : null;
    const agreementId = body.agreement_id ? String(body.agreement_id) : null;
    const status = String(body.status || 'Pending');
    const completedAt = status === 'Completed' ? String(body.completed_at || now) : '';

    const existing = db.prepare(`SELECT id FROM followups WHERE id = ?`).get(id);
    if (existing) {
      db.prepare(
        `UPDATE followups SET customer_id=?, project_id=?, site_visit_id=?, quotation_id=?, agreement_id=?, title=?, due_date=?, priority=?, purpose=?, notes=?, next_action=?, status=?, completed_at=?, updated_at=? WHERE id=?`,
      ).run(
        customerId,
        projectId,
        siteVisitId,
        quotationId,
        agreementId,
        title,
        dueDate,
        String(body.priority || 'Normal'),
        String(body.purpose || ''),
        String(body.notes || ''),
        String(body.next_action || ''),
        status,
        completedAt,
        now,
        id,
      );
    } else {
      db.prepare(
        `INSERT INTO followups (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        customerId,
        projectId,
        siteVisitId,
        quotationId,
        agreementId,
        title,
        dueDate,
        String(body.priority || 'Normal'),
        String(body.purpose || ''),
        String(body.notes || ''),
        String(body.next_action || ''),
        status,
        completedAt,
        now,
        now,
      );
    }
    touchCustomerActivity(customerId);
    const followup = db
      .prepare(
        `SELECT f.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, q.quotation_no as quotation_no FROM followups f LEFT JOIN customers c ON c.id = f.customer_id LEFT JOIN projects p ON p.id = f.project_id LEFT JOIN quotations q ON q.id = f.quotation_id WHERE f.id = ?`,
      )
      .get(id);
    res.json({followup});
  });

  app.patch('/api/followups/:id/status', (req, res) => {
    const status = String(req.body?.status || '').trim();
    if (!['Pending', 'Completed', 'Cancelled'].includes(status)) {
      res.status(400).json({error: 'Invalid follow-up status.'});
      return;
    }
    const existing = db.prepare(`SELECT * FROM followups WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({error: 'Follow-up not found.'});
      return;
    }
    const now = nowIso();
    const completedAt = status === 'Completed' ? now : '';
    db.prepare(`UPDATE followups SET status=?, completed_at=?, updated_at=? WHERE id=?`).run(
      status,
      completedAt,
      now,
      req.params.id,
    );
    touchCustomerActivity(existing.customer_id as string | null);
    const updated = db
      .prepare(
        `SELECT f.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, q.quotation_no as quotation_no FROM followups f LEFT JOIN customers c ON c.id = f.customer_id LEFT JOIN projects p ON p.id = f.project_id LEFT JOIN quotations q ON q.id = f.quotation_id WHERE f.id = ?`,
      )
      .get(req.params.id);
    res.json({followup: updated});
  });

  // ---------------- CENTRAL DOCUMENTS ----------------
  app.get('/api/documents', (req, res) => {
    const q = String(req.query.q || '').trim();
    const customerId = String(req.query.customer_id || '').trim();
    const projectId = String(req.query.project_id || '').trim();
    const siteVisitId = String(req.query.site_visit_id || '').trim();
    const quotationId = String(req.query.quotation_id || '').trim();
    const agreementId = String(req.query.agreement_id || '').trim();
    const workerId = String(req.query.worker_id || '').trim();
    const category = String(req.query.category || '').trim();
    const archived = String(req.query.archived || '0') === '1';

    let sql = `SELECT DISTINCT d.*, c.name as customer_name, p.name as project_name, w.full_name as worker_name
               FROM documents d
               LEFT JOIN customers c ON c.id = d.customer_id
               LEFT JOIN projects p ON p.id = d.project_id
               LEFT JOIN workers w ON w.id = d.worker_id
               LEFT JOIN worker_documents wd ON wd.document_id = d.id
               WHERE d.archived = ?`;
    const params: Array<string | number> = [archived ? 1 : 0];
    if (customerId) {
      sql += ` AND d.customer_id = ?`;
      params.push(customerId);
    }
    if (projectId) {
      sql += ` AND d.project_id = ?`;
      params.push(projectId);
    }
    if (siteVisitId) {
      sql += ` AND d.site_visit_id = ?`;
      params.push(siteVisitId);
    }
    if (quotationId) {
      sql += ` AND d.quotation_id = ?`;
      params.push(quotationId);
    }
    if (agreementId) {
      sql += ` AND d.agreement_id = ?`;
      params.push(agreementId);
    }
    if (workerId) {
      sql += ` AND (d.worker_id = ? OR wd.worker_id = ?)`;
      params.push(workerId, workerId);
    }
    if (category && category !== 'All') {
      sql += ` AND d.category = ?`;
      params.push(category);
    }
    if (q) {
      sql += ` AND (d.title LIKE ? OR d.file_name LIKE ? OR d.caption LIKE ? OR d.notes LIKE ? OR c.name LIKE ? OR p.name LIKE ? OR w.full_name LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like, like);
    }
    sql += ` ORDER BY d.created_at DESC`;
    res.json({documents: db.prepare(sql).all(...params)});
  });

  app.post('/api/documents', (req, res) => {
    const body = req.body || {};
    const rawName = sanitizeFileName(String(body.file_name || 'document'));
    const mimeType = String(body.mime_type || 'application/octet-stream').trim();
    const base64Raw = String(body.content_base64 || '');

    if (!base64Raw) {
      res.status(400).json({error: 'File content is required.'});
      return;
    }
    if (!isAllowedUpload(rawName, mimeType)) {
      res.status(400).json({
        error: 'Unsupported or restricted file type. Allowed: Images, PDF, Word, Excel, CSV, Text, JSON.',
      });
      return;
    }

    const stripped = base64Raw.includes(',') ? base64Raw.split(',').pop() || '' : base64Raw;
    const buffer = Buffer.from(stripped, 'base64');
    if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
      res.status(400).json({
        error: `File size must be between 1 byte and ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`,
      });
      return;
    }

    const id = makeId('doc');
    const storedName = `${id}_${rawName}`;
    const targetPath = resolveUploadPathSafe(storedName);
    if (!targetPath) {
      res.status(400).json({error: 'Invalid filename.'});
      return;
    }

    fs.writeFileSync(targetPath, buffer);
    const now = nowIso();
    const customerId = body.customer_id ? String(body.customer_id) : null;
    const projectId = body.project_id ? String(body.project_id) : null;
    const siteVisitId = body.site_visit_id ? String(body.site_visit_id) : null;
    const quotationId = body.quotation_id ? String(body.quotation_id) : null;
    const agreementId = body.agreement_id ? String(body.agreement_id) : null;
    const workerId = body.worker_id ? String(body.worker_id) : null;

    db.prepare(
      `INSERT INTO documents (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, worker_id, category, title, file_name, stored_name, mime_type, file_size, caption, notes, archived, is_protected, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    ).run(
      id,
      customerId,
      projectId,
      siteVisitId,
      quotationId,
      agreementId,
      workerId,
      String(body.category || 'General'),
      String(body.title || rawName),
      rawName,
      storedName,
      mimeType,
      buffer.length,
      String(body.caption || ''),
      String(body.notes || ''),
      Number(Boolean(body.is_protected)),
      now,
      now,
    );

    if (workerId) {
      db.prepare(
        `INSERT OR IGNORE INTO worker_documents (worker_id, document_id, created_at) VALUES (?, ?, ?)`,
      ).run(workerId, id, now);
    }

    touchCustomerActivity(customerId);
    const created = db
      .prepare(
        `SELECT d.*, c.name as customer_name, p.name as project_name, w.full_name as worker_name FROM documents d LEFT JOIN customers c ON c.id = d.customer_id LEFT JOIN projects p ON p.id = d.project_id LEFT JOIN workers w ON w.id = d.worker_id WHERE d.id = ?`,
      )
      .get(id);
    res.json({document: created});
  });

  app.get('/api/documents/:id/file', (req, res) => {
    const doc = db.prepare(`SELECT * FROM documents WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!doc) {
      res.status(404).json({error: 'Document not found.'});
      return;
    }
    const targetPath = resolveUploadPathSafe(String(doc.stored_name || ''));
    if (!targetPath || !fs.existsSync(targetPath)) {
      res.status(404).json({error: 'Document file missing from storage.'});
      return;
    }
    const download = String(req.query.download || '0') === '1';
    const safeDownloadName = sanitizeFileName(String(doc.file_name || 'file'));
    res.setHeader('Content-Type', String(doc.mime_type || 'application/octet-stream'));
    res.setHeader(
      'Content-Disposition',
      `${download ? 'attachment' : 'inline'}; filename="${safeDownloadName}"`,
    );
    res.sendFile(targetPath);
  });

  app.patch('/api/documents/:id', (req, res) => {
    const existing = db.prepare(`SELECT * FROM documents WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({error: 'Document not found.'});
      return;
    }
    const body = req.body || {};
    const now = nowIso();
    const nextWorkerId =
      body.worker_id !== undefined
        ? body.worker_id
          ? String(body.worker_id)
          : null
        : (existing.worker_id as string | null);
    db.prepare(
      `UPDATE documents SET title=?, category=?, customer_id=?, project_id=?, site_visit_id=?, quotation_id=?, agreement_id=?, worker_id=?, caption=?, notes=?, archived=?, updated_at=? WHERE id=?`,
    ).run(
      String(body.title ?? existing.title ?? ''),
      String(body.category ?? existing.category ?? 'General'),
      body.customer_id !== undefined ? (body.customer_id ? String(body.customer_id) : null) : (existing.customer_id as string | null),
      body.project_id !== undefined ? (body.project_id ? String(body.project_id) : null) : (existing.project_id as string | null),
      body.site_visit_id !== undefined ? (body.site_visit_id ? String(body.site_visit_id) : null) : (existing.site_visit_id as string | null),
      body.quotation_id !== undefined ? (body.quotation_id ? String(body.quotation_id) : null) : (existing.quotation_id as string | null),
      body.agreement_id !== undefined ? (body.agreement_id ? String(body.agreement_id) : null) : (existing.agreement_id as string | null),
      nextWorkerId,
      String(body.caption ?? existing.caption ?? ''),
      String(body.notes ?? existing.notes ?? ''),
      body.archived !== undefined ? Number(Boolean(body.archived)) : Number(existing.archived || 0),
      now,
      req.params.id,
    );
    if (body.worker_id !== undefined) {
      db.prepare(`DELETE FROM worker_documents WHERE document_id = ?`).run(req.params.id);
      if (nextWorkerId) {
        db.prepare(
          `INSERT OR IGNORE INTO worker_documents (worker_id, document_id, created_at) VALUES (?, ?, ?)`,
        ).run(nextWorkerId, req.params.id, now);
      }
    }
    const updated = db
      .prepare(
        `SELECT d.*, c.name as customer_name, p.name as project_name, w.full_name as worker_name FROM documents d LEFT JOIN customers c ON c.id = d.customer_id LEFT JOIN projects p ON p.id = d.project_id LEFT JOIN workers w ON w.id = d.worker_id WHERE d.id = ?`,
      )
      .get(req.params.id);
    res.json({document: updated});
  });

  app.delete('/api/documents/:id', (req, res) => {
    const existing = db.prepare(`SELECT * FROM documents WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({error: 'Document not found.'});
      return;
    }
    if (Number(existing.is_protected) === 1) {
      res.status(403).json({
        error: 'Protected business record cannot be permanently deleted. Archive it instead.',
      });
      return;
    }
    if (existing.quotation_id) {
      const qt = db
        .prepare(`SELECT status FROM quotations WHERE id = ?`)
        .get(String(existing.quotation_id)) as {status: string} | undefined;
      if (qt && (qt.status === 'Final' || qt.status === 'Approved')) {
        res.status(403).json({
          error: 'Documents attached to Final or Approved quotations cannot be permanently deleted. Archive instead.',
        });
        return;
      }
    }
    if (existing.agreement_id) {
      const agr = db
        .prepare(`SELECT status FROM agreements WHERE id = ?`)
        .get(String(existing.agreement_id)) as {status: string} | undefined;
      if (agr && (agr.status === 'Final' || agr.status === 'Approved')) {
        res.status(403).json({
          error: 'Documents attached to Final or Approved agreements cannot be permanently deleted. Archive instead.',
        });
        return;
      }
    }

    const targetPath = resolveUploadPathSafe(String(existing.stored_name || ''));
    if (targetPath && fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    db.prepare(`DELETE FROM documents WHERE id = ?`).run(req.params.id);
    res.json({ok: true});
  });

  // ---------------- REFERENCE NUMBER GENERATOR ----------------
  app.get('/api/next-ref', (req, res) => {
    const kind = String(req.query.kind || 'quotation');
    const areaCodeRaw =
      String(req.query.areaCode || 'cc').trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'cc';
    const areaCode = areaCodeRaw.slice(0, 4);
    const dateStr = String(req.query.date || new Date().toISOString().slice(0, 10));
    const parts = dateStr.split('-');
    const yy = (parts[0] || '2026').slice(-2);
    const mm = parts[1] || '01';
    const dd = parts[2] || '01';
    const yymmdd = `${yy}${mm}${dd}`;

    if (kind === 'site_visit') {
      const existing = db.prepare(`SELECT ref_number FROM site_visits`).all() as Array<{
        ref_number: string;
      }>;
      const used = new Set(existing.map((r) => r.ref_number));
      let seq = existing.filter((r) => r.ref_number.includes(yymmdd)).length + 1;
      let ref = `SV-${yymmdd}${String(seq).padStart(3, '0')}`;
      while (used.has(ref)) {
        seq++;
        ref = `SV-${yymmdd}${String(seq).padStart(3, '0')}`;
      }
      res.json({ref_number: ref});
      return;
    }

    if (kind === 'painter_agreement') {
      const existing = db.prepare(`SELECT ref_number FROM agreements`).all() as Array<{
        ref_number: string;
      }>;
      const used = new Set(existing.map((r) => r.ref_number));
      let seq = existing.filter((r) => r.ref_number.includes('CC/PNT/')).length + 1;
      let ref = `CC/PNT/${yymmdd}${String(seq).padStart(3, '0')}`;
      while (used.has(ref)) {
        seq++;
        ref = `CC/PNT/${yymmdd}${String(seq).padStart(3, '0')}`;
      }
      res.json({ref_number: ref});
      return;
    }

    if (kind === 'agreement') {
      const existing = db.prepare(`SELECT ref_number FROM agreements`).all() as Array<{
        ref_number: string;
      }>;
      const used = new Set(existing.map((r) => r.ref_number));
      let seq = existing.filter((r) => !r.ref_number.includes('CC/PNT/')).length + 1;
      let ref = `CC/AGR/${yymmdd}${String(seq).padStart(3, '0')}`;
      while (used.has(ref)) {
        seq++;
        ref = `CC/AGR/${yymmdd}${String(seq).padStart(3, '0')}`;
      }
      res.json({ref_number: ref});
      return;
    }

    const existing = db.prepare(`SELECT ref_number, quotation_no FROM quotations`).all() as Array<{
      ref_number: string;
      quotation_no: string;
    }>;
    const usedRefs = new Set(existing.map((r) => r.ref_number));
    const usedQNos = new Set(existing.map((r) => r.quotation_no));

    const sameDayCount = existing.filter((r) => r.quotation_no.includes(yymmdd)).length;
    let seq = sameDayCount + 1;
    let refNumber = `${areaCode}-${yymmdd}${String(seq).padStart(3, '0')}`;
    let quotationNo = `CC/QTN/${yymmdd}${String(seq).padStart(3, '0')}`;
    while (usedRefs.has(refNumber) || usedQNos.has(quotationNo)) {
      seq++;
      refNumber = `${areaCode}-${yymmdd}${String(seq).padStart(3, '0')}`;
      quotationNo = `CC/QTN/${yymmdd}${String(seq).padStart(3, '0')}`;
    }

    res.json({ref_number: refNumber, quotation_no: quotationNo});
  });

  // ---------------- QUOTATIONS & VERSIONS ----------------
  app.get('/api/quotations', (req, res) => {
    const q = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();
    const customerId = String(req.query.customer_id || '').trim();

    let sql = `SELECT * FROM quotations WHERE archived = 0`;
    const params: string[] = [];

    if (customerId) {
      sql += ` AND customer_id = ?`;
      params.push(customerId);
    }
    if (q) {
      sql += ` AND (ref_number LIKE ? OR quotation_no LIKE ? OR client_name LIKE ? OR phone LIKE ? OR project_name LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }
    if (status && status !== 'All') {
      sql += ` AND status = ?`;
      params.push(status);
    }
    if (dateFrom) {
      sql += ` AND quote_date >= ?`;
      params.push(dateFrom);
    }
    if (dateTo) {
      sql += ` AND quote_date <= ?`;
      params.push(dateTo);
    }
    sql += ` ORDER BY updated_at DESC`;

    const rows = db.prepare(sql).all(...params);
    res.json({quotations: rows});
  });

  app.get('/api/quotations/:id', (req, res) => {
    const quotation = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(req.params.id);
    if (!quotation) {
      res.status(404).json({error: 'Quotation not found.'});
      return;
    }
    const versions = db
      .prepare(`SELECT * FROM quotation_versions WHERE quotation_id = ? ORDER BY version_number DESC`)
      .all(req.params.id)
      .map((v: Record<string, unknown>) => ({
        ...v,
        answers: parseJsonSafe(v.answers_json, {}),
        boq_rows: parseJsonSafe(v.boq_rows_json, []),
        extra_config: parseJsonSafe(v.extra_config_json, {}),
      }));
    res.json({quotation, versions});
  });

  app.post('/api/quotations', (req, res) => {
    const body = req.body || {};
    const refNumber = String(body.ref_number || '').trim();
    const quotationNo = String(body.quotation_no || '').trim();
    if (!refNumber || !quotationNo) {
      res.status(400).json({error: 'Reference number and Quotation No. are required.'});
      return;
    }

    const now = nowIso();
    const quotationId = String(body.id || '').trim();
    const answers = body.answers || {};
    const boqRows = Array.isArray(body.boq_rows) ? body.boq_rows : [];
    const extraConfig = body.extra_config || {};
    const clientName = String(body.client_name || answers.client || '').trim();
    const phone = String(body.phone || answers.phone || '').trim();
    const projectName = String(body.project_name || answers.project || '').trim();
    const quoteDate = String(body.quote_date || answers.qdate || now.slice(0, 10));
    const status = String(body.status || 'Draft');
    const language = String(body.language || 'English');
    const lengthMode = String(body.length_mode || 'Full');
    const formatPref = String(body.format_pref || 'Both');
    const versionNote = String(body.version_note || '').trim();
    const projectId = body.project_id ? String(body.project_id) : null;
    const siteVisitId = body.site_visit_id ? String(body.site_visit_id) : null;
    const followupDate = String(
      body.followup_date || extraConfig?.v2Checklist?.followupDate || '',
    ).trim();
    const nextAction = String(
      body.next_action || extraConfig?.v2Checklist?.nextAction || '',
    ).trim();

    // Auto-save / reuse customer record without duplicating unnecessarily
    let customerId = body.customer_id ? String(body.customer_id) : null;
    if (!customerId && clientName) {
      const matches = findCustomerDuplicates(db, {
        name: clientName,
        phone,
        address: String(answers.address || ''),
      });
      const exact = matches.find((m) => {
        const cPhone = normalizeBdMobile(String(m.customer.phone || ''));
        const pNorm = normalizeBdMobile(phone);
        return (
          (pNorm && cPhone === pNorm) ||
          String(m.customer.name || '').trim().toLowerCase() === clientName.toLowerCase()
        );
      });
      if (exact) {
        customerId = String(exact.customer.id);
        db.prepare(
          `UPDATE customers SET address = COALESCE(NULLIF(?, ''), address), project_name = COALESCE(NULLIF(?, ''), project_name), last_activity_at = ?, updated_at = ? WHERE id = ?`,
        ).run(String(answers.address || ''), projectName, now, now, customerId);
      } else {
        customerId = makeId('cust');
        db.prepare(
          `INSERT INTO customers (id, name, phone, address, area_name, project_name, area_code, status, priority, last_activity_at, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', 'Normal', ?, 0, ?, ?)`,
        ).run(
          customerId,
          clientName,
          phone,
          String(answers.address || ''),
          String(extraConfig?.v2Checklist?.locationSlug || ''),
          projectName,
          String(answers.code || ''),
          now,
          now,
          now,
        );
      }
    } else if (customerId) {
      touchCustomerActivity(customerId);
    }

    if (!quotationId) {
      const dup = db
        .prepare(`SELECT id, ref_number, quotation_no FROM quotations WHERE ref_number = ? OR quotation_no = ?`)
        .get(refNumber, quotationNo) as {id: string; ref_number: string; quotation_no: string} | undefined;
      if (dup) {
        res.status(409).json({
          error: `Duplicate reference detected (${dup.ref_number} / ${dup.quotation_no}). Please use a unique reference number.`,
        });
        return;
      }

      const newId = makeId('qt');
      const verId = makeId('qtv');
      db.prepare(
        `INSERT INTO quotations (id, ref_number, quotation_no, customer_id, project_id, site_visit_id, client_name, phone, project_name, quote_date, status, language, length_mode, format_pref, followup_date, next_action, archived, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
      ).run(
        newId,
        refNumber,
        quotationNo,
        customerId,
        projectId,
        siteVisitId,
        clientName,
        phone,
        projectName,
        quoteDate,
        status,
        language,
        lengthMode,
        formatPref,
        followupDate,
        nextAction,
        now,
        now,
      );

      db.prepare(
        `INSERT INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, version_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        verId,
        newId,
        refNumber,
        quotationNo,
        quoteDate,
        status,
        language,
        lengthMode,
        formatPref,
        JSON.stringify(answers),
        JSON.stringify(boqRows),
        JSON.stringify(extraConfig),
        versionNote || 'Initial version',
        now,
      );

      // Sync optional follow-up record if date specified
      if (followupDate) {
        const fuId = makeId('fu');
        db.prepare(
          `INSERT INTO followups (id, customer_id, project_id, site_visit_id, quotation_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'Normal', 'Quotation Follow-up', ?, ?, 'Pending', '', ?, ?)`,
        ).run(
          fuId,
          customerId,
          projectId,
          siteVisitId,
          newId,
          nextAction || `Follow up on ${quotationNo} (${clientName || 'Client'})`,
          followupDate,
          String(extraConfig?.v2Checklist?.followupNotes || ''),
          nextAction,
          now,
          now,
        );
      }

      if (siteVisitId) {
        db.prepare(`UPDATE site_visits SET status = 'Quoted', updated_at = ? WHERE id = ?`).run(
          now,
          siteVisitId,
        );
      }

      const created = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(newId);
      res.json({quotation: created, version_number: 1});
      return;
    }

    const existing = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(quotationId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({error: 'Quotation not found.'});
      return;
    }

    const dupOther = db
      .prepare(`SELECT id FROM quotations WHERE (ref_number = ? OR quotation_no = ?) AND id != ?`)
      .get(refNumber, quotationNo, quotationId);
    if (dupOther) {
      res.status(409).json({
        error: 'Another quotation already uses that reference number or quotation number.',
      });
      return;
    }

    const maxRow = db
      .prepare(`SELECT MAX(version_number) as max_v FROM quotation_versions WHERE quotation_id = ?`)
      .get(quotationId) as {max_v: number | null};
    const nextVersion = (maxRow?.max_v || 0) + 1;
    const verId = makeId('qtv');

    db.prepare(
      `INSERT INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      verId,
      quotationId,
      nextVersion,
      refNumber,
      quotationNo,
      quoteDate,
      status,
      language,
      lengthMode,
      formatPref,
      JSON.stringify(answers),
      JSON.stringify(boqRows),
      JSON.stringify(extraConfig),
      versionNote || `Edited version ${nextVersion}`,
      now,
    );

    db.prepare(
      `UPDATE quotations SET ref_number=?, quotation_no=?, customer_id=?, project_id=?, site_visit_id=?, client_name=?, phone=?, project_name=?, quote_date=?, status=?, language=?, length_mode=?, format_pref=?, followup_date=?, next_action=?, current_version=?, updated_at=? WHERE id=?`,
    ).run(
      refNumber,
      quotationNo,
      customerId,
      projectId,
      siteVisitId,
      clientName,
      phone,
      projectName,
      quoteDate,
      status,
      language,
      lengthMode,
      formatPref,
      followupDate,
      nextAction,
      nextVersion,
      now,
      quotationId,
    );

    if (followupDate) {
      const existingFu = db
        .prepare(`SELECT id FROM followups WHERE quotation_id = ? AND status = 'Pending'`)
        .get(quotationId) as {id: string} | undefined;
      if (existingFu) {
        db.prepare(
          `UPDATE followups SET due_date=?, next_action=?, notes=?, updated_at=? WHERE id=?`,
        ).run(
          followupDate,
          nextAction,
          String(extraConfig?.v2Checklist?.followupNotes || ''),
          now,
          existingFu.id,
        );
      } else {
        db.prepare(
          `INSERT INTO followups (id, customer_id, project_id, site_visit_id, quotation_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'Normal', 'Quotation Follow-up', ?, ?, 'Pending', '', ?, ?)`,
        ).run(
          makeId('fu'),
          customerId,
          projectId,
          siteVisitId,
          quotationId,
          nextAction || `Follow up on ${quotationNo} (${clientName || 'Client'})`,
          followupDate,
          String(extraConfig?.v2Checklist?.followupNotes || ''),
          nextAction,
          now,
          now,
        );
      }
    }

    const updated = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(quotationId);
    res.json({quotation: updated, version_number: nextVersion});
  });

  app.patch('/api/quotations/:id/status', (req, res) => {
    const status = String(req.body?.status || '').trim();
    if (!['Draft', 'Final', 'Approved', 'Rejected'].includes(status)) {
      res.status(400).json({error: 'Invalid status.'});
      return;
    }
    const existing = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({error: 'Quotation not found.'});
      return;
    }
    const now = nowIso();
    db.prepare(`UPDATE quotations SET status = ?, updated_at = ? WHERE id = ?`).run(
      status,
      now,
      req.params.id,
    );
    db.prepare(
      `UPDATE quotation_versions SET status = ? WHERE quotation_id = ? AND version_number = ?`,
    ).run(status, req.params.id, Number(existing.current_version));
    touchCustomerActivity(existing.customer_id as string | null);
    const updated = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(req.params.id);
    res.json({quotation: updated});
  });

  // ---------------- AGREEMENTS & VERSIONS (CUSTOMER + SEPARATE PAINTER) ----------------
  app.get('/api/agreements', (req, res) => {
    const q = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();
    const category = String(req.query.category || '').trim(); // 'customer' | 'painter' | ''
    const customerId = String(req.query.customer_id || '').trim();

    let sql = `SELECT * FROM agreements WHERE archived = 0`;
    const params: string[] = [];

    if (category && category !== 'all') {
      sql += ` AND COALESCE(agreement_category, 'customer') = ?`;
      params.push(category);
    }
    if (customerId) {
      sql += ` AND customer_id = ?`;
      params.push(customerId);
    }
    if (q) {
      sql += ` AND (ref_number LIKE ? OR quotation_ref LIKE ? OR client_name LIKE ? OR phone LIKE ? OR project_name LIKE ? OR painter_name LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like);
    }
    if (status && status !== 'All') {
      sql += ` AND status = ?`;
      params.push(status);
    }
    if (dateFrom) {
      sql += ` AND agreement_date >= ?`;
      params.push(dateFrom);
    }
    if (dateTo) {
      sql += ` AND agreement_date <= ?`;
      params.push(dateTo);
    }
    sql += ` ORDER BY updated_at DESC`;

    const rows = db.prepare(sql).all(...params);
    res.json({agreements: rows});
  });

  app.get('/api/agreements/:id', (req, res) => {
    const agreement = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(req.params.id);
    if (!agreement) {
      res.status(404).json({error: 'Agreement not found.'});
      return;
    }
    const versions = db
      .prepare(`SELECT * FROM agreement_versions WHERE agreement_id = ? ORDER BY version_number DESC`)
      .all(req.params.id)
      .map((v: Record<string, unknown>) => ({
        ...v,
        data: parseJsonSafe(v.data_json, {}),
        clauses: parseJsonSafe(v.clauses_json, []),
      }));
    res.json({agreement, versions});
  });

  app.post('/api/agreements', (req, res) => {
    const body = req.body || {};
    const refNumber = String(body.ref_number || '').trim();
    if (!refNumber) {
      res.status(400).json({error: 'Agreement reference number is required.'});
      return;
    }

    const now = nowIso();
    const agreementId = String(body.id || '').trim();
    const data = body.data || {};
    const clauses = Array.isArray(body.clauses) ? body.clauses : [];
    const agreementCategory =
      String(body.agreement_category || data.agreementCategory || 'customer') === 'painter'
        ? 'painter'
        : 'customer';
    const clientName = String(body.client_name || data.firstPartyName || '').trim();
    const phone = String(body.phone || data.firstPartyPhone || '').trim();
    const projectName = String(body.project_name || data.projectName || '').trim();
    const agreementDate = String(body.agreement_date || data.agreementDate || now.slice(0, 10));
    const status = String(body.status || 'Draft');
    const language = String(body.language || 'Bangla');
    const pageSetup = String(body.page_setup || 'stamp_paper');
    const quotationId = body.quotation_id ? String(body.quotation_id) : null;
    const quotationRef = String(body.quotation_ref || data.quotationRef || '');
    const quotationVersion = body.quotation_version ? Number(body.quotation_version) : null;
    const customerId = body.customer_id ? String(body.customer_id) : null;
    const projectId = body.project_id ? String(body.project_id) : null;
    const workerId = body.worker_id ? String(body.worker_id) : data.workerId ? String(data.workerId) : null;
    const painterName = String(body.painter_name || data.painterName || '');
    const painterPhone = String(body.painter_phone || data.painterPhone || '');
    const workType = String(body.work_type || data.painterWorkType || '');
    const versionNote = String(body.version_note || '').trim();

    if (!agreementId) {
      const dup = db
        .prepare(`SELECT id, ref_number FROM agreements WHERE ref_number = ?`)
        .get(refNumber) as {ref_number: string} | undefined;
      if (dup) {
        res.status(409).json({
          error: `Duplicate agreement reference (${dup.ref_number}). Please choose a unique reference.`,
        });
        return;
      }
      const newId = makeId('agr');
      const verId = makeId('agrv');

      db.prepare(
        `INSERT INTO agreements (id, ref_number, agreement_category, quotation_id, quotation_ref, quotation_version, customer_id, project_id, worker_id, client_name, phone, project_name, painter_name, painter_phone, work_type, agreement_date, status, language, page_setup, archived, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
      ).run(
        newId,
        refNumber,
        agreementCategory,
        quotationId,
        quotationRef,
        quotationVersion,
        customerId,
        projectId,
        workerId,
        clientName,
        phone,
        projectName,
        painterName,
        painterPhone,
        workType,
        agreementDate,
        status,
        language,
        pageSetup,
        now,
        now,
      );

      db.prepare(
        `INSERT INTO agreement_versions (id, agreement_id, version_number, ref_number, agreement_date, status, language, page_setup, data_json, clauses_json, version_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        verId,
        newId,
        refNumber,
        agreementDate,
        status,
        language,
        pageSetup,
        JSON.stringify(data),
        JSON.stringify(clauses),
        versionNote || 'Initial version',
        now,
      );

      touchCustomerActivity(customerId);
      const created = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(newId);
      res.json({agreement: created, version_number: 1});
      return;
    }

    const existing = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(agreementId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({error: 'Agreement not found.'});
      return;
    }

    const dupOther = db
      .prepare(`SELECT id FROM agreements WHERE ref_number = ? AND id != ?`)
      .get(refNumber, agreementId);
    if (dupOther) {
      res.status(409).json({error: 'Another agreement already uses that reference number.'});
      return;
    }

    const maxRow = db
      .prepare(`SELECT MAX(version_number) as max_v FROM agreement_versions WHERE agreement_id = ?`)
      .get(agreementId) as {max_v: number | null};
    const nextVersion = (maxRow?.max_v || 0) + 1;
    const verId = makeId('agrv');

    db.prepare(
      `INSERT INTO agreement_versions (id, agreement_id, version_number, ref_number, agreement_date, status, language, page_setup, data_json, clauses_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      verId,
      agreementId,
      nextVersion,
      refNumber,
      agreementDate,
      status,
      language,
      pageSetup,
      JSON.stringify(data),
      JSON.stringify(clauses),
      versionNote || `Edited version ${nextVersion}`,
      now,
    );

    db.prepare(
      `UPDATE agreements SET ref_number=?, agreement_category=?, quotation_id=?, quotation_ref=?, quotation_version=?, customer_id=?, project_id=?, worker_id=?, client_name=?, phone=?, project_name=?, painter_name=?, painter_phone=?, work_type=?, agreement_date=?, status=?, language=?, page_setup=?, current_version=?, updated_at=? WHERE id=?`,
    ).run(
      refNumber,
      agreementCategory,
      quotationId,
      quotationRef,
      quotationVersion,
      customerId,
      projectId,
      workerId,
      clientName,
      phone,
      projectName,
      painterName,
      painterPhone,
      workType,
      agreementDate,
      status,
      language,
      pageSetup,
      nextVersion,
      now,
      agreementId,
    );

    touchCustomerActivity(customerId);
    const updated = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(agreementId);
    res.json({agreement: updated, version_number: nextVersion});
  });

  app.patch('/api/agreements/:id/status', (req, res) => {
    const status = String(req.body?.status || '').trim();
    if (!['Draft', 'Final', 'Approved', 'Rejected'].includes(status)) {
      res.status(400).json({error: 'Invalid status.'});
      return;
    }
    const existing = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({error: 'Agreement not found.'});
      return;
    }
    const now = nowIso();
    db.prepare(`UPDATE agreements SET status = ?, updated_at = ? WHERE id = ?`).run(
      status,
      now,
      req.params.id,
    );
    db.prepare(
      `UPDATE agreement_versions SET status = ? WHERE agreement_id = ? AND version_number = ?`,
    ).run(status, req.params.id, Number(existing.current_version));
    touchCustomerActivity(existing.customer_id as string | null);
    const updated = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(req.params.id);
    res.json({agreement: updated});
  });

  // ---------------- WORKER CONTACT BOOK ----------------
  app.get('/api/worker-categories', (_req, res) => {
    const categories = db
      .prepare(
        `SELECT wc.*,
                (
                  SELECT COUNT(DISTINCT w.id)
                  FROM workers w
                  LEFT JOIN worker_category_links wcl ON wcl.worker_id = w.id
                  WHERE w.archived = 0 AND (w.primary_category_id = wc.id OR wcl.category_id = wc.id)
                ) as worker_count
         FROM worker_categories wc
         ORDER BY wc.sort_order ASC, wc.name ASC`,
      )
      .all();
    res.json({categories});
  });

  app.post('/api/worker-categories', (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name || name.length > 80) {
      res.status(400).json({error: 'Category name is required (max 80 characters).'});
      return;
    }
    const existing = db
      .prepare(`SELECT * FROM worker_categories WHERE lower(name) = lower(?)`)
      .get(name);
    if (existing) {
      res.status(409).json({error: `Category "${name}" already exists.`});
      return;
    }
    const maxOrder = db
      .prepare(`SELECT MAX(sort_order) as m FROM worker_categories`)
      .get() as {m: number | null};
    const now = nowIso();
    const id = makeId('wcat');
    db.prepare(
      `INSERT INTO worker_categories (id, name, sort_order, is_default, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)`,
    ).run(id, name, (maxOrder?.m || 14) + 1, now, now);
    const created = db
      .prepare(`SELECT *, 0 as worker_count FROM worker_categories WHERE id = ?`)
      .get(id);
    res.json({category: created});
  });

  app.patch('/api/worker-categories/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const name = String(req.body?.name || '').trim();
    if (!name || name.length > 80) {
      res.status(400).json({error: 'Valid category name is required.'});
      return;
    }
    const existing = db.prepare(`SELECT * FROM worker_categories WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({error: 'Category not found.'});
      return;
    }
    const dup = db
      .prepare(`SELECT id FROM worker_categories WHERE lower(name) = lower(?) AND id != ?`)
      .get(name, id);
    if (dup) {
      res.status(409).json({error: `Another category is already named "${name}".`});
      return;
    }
    const now = nowIso();
    db.prepare(`UPDATE worker_categories SET name = ?, updated_at = ? WHERE id = ?`).run(
      name,
      now,
      id,
    );
    db.prepare(`UPDATE workers SET primary_category_name = ?, updated_at = ? WHERE primary_category_id = ?`).run(
      name,
      now,
      id,
    );
    const updated = db
      .prepare(
        `SELECT wc.*,
                (
                  SELECT COUNT(DISTINCT w.id)
                  FROM workers w
                  LEFT JOIN worker_category_links wcl ON wcl.worker_id = w.id
                  WHERE w.archived = 0 AND (w.primary_category_id = wc.id OR wcl.category_id = wc.id)
                ) as worker_count
         FROM worker_categories wc WHERE wc.id = ?`,
      )
      .get(id);
    res.json({category: updated});
  });

  app.get('/api/workers', (req, res) => {
    const q = String(req.query.q || '').trim();
    const categoryId = String(req.query.category_id || '').trim();
    const availability = String(req.query.availability || '').trim();
    const area = String(req.query.area || '').trim();
    const expRange = String(req.query.experience || '').trim();
    const favoritesOnly = String(req.query.favorites || '0') === '1';
    const includeArchived = String(req.query.archived || '0') === '1';
    const sortBy = String(req.query.sort || 'recent').trim();

    let sql = `SELECT DISTINCT w.*, c.name as linked_customer_name
               FROM workers w
               LEFT JOIN customers c ON c.id = w.linked_customer_id
               LEFT JOIN worker_category_links wcl ON wcl.worker_id = w.id
               LEFT JOIN worker_categories wc ON wc.id = wcl.category_id
               LEFT JOIN worker_skills ws ON ws.worker_id = w.id
               WHERE w.archived = ?`;
    const params: Array<string | number> = [includeArchived ? 1 : 0];

    if (categoryId && categoryId !== 'All') {
      sql += ` AND (w.primary_category_id = ? OR wcl.category_id = ?)`;
      params.push(categoryId, categoryId);
    }
    if (availability && availability !== 'All') {
      sql += ` AND w.availability_status = ?`;
      params.push(availability);
    }
    if (area && area !== 'All') {
      sql += ` AND lower(w.working_area) = lower(?)`;
      params.push(area);
    }
    if (favoritesOnly) {
      sql += ` AND w.is_favorite = 1`;
    }
    if (expRange === '0-2') {
      sql += ` AND w.years_experience IS NOT NULL AND w.years_experience <= 2`;
    } else if (expRange === '3-5') {
      sql += ` AND w.years_experience IS NOT NULL AND w.years_experience > 2 AND w.years_experience <= 5`;
    } else if (expRange === '6-10') {
      sql += ` AND w.years_experience IS NOT NULL AND w.years_experience > 5 AND w.years_experience <= 10`;
    } else if (expRange === '10+') {
      sql += ` AND w.years_experience IS NOT NULL AND w.years_experience > 10`;
    }
    if (q) {
      const like = `%${q}%`;
      const normQ = normalizeBdMobile(q);
      if (normQ && normQ.length >= 4) {
        sql += ` AND (w.full_name LIKE ? OR w.primary_phone LIKE ? OR w.alt_phone LIKE ? OR w.whatsapp_number LIKE ? OR w.normalized_primary_phone LIKE ? OR w.normalized_alt_phone LIKE ? OR w.primary_category_name LIKE ? OR wc.name LIKE ? OR ws.skill_name LIKE ? OR w.working_area LIKE ? OR w.specialization LIKE ?)`;
        const normLike = `%${normQ}%`;
        params.push(like, like, like, like, normLike, normLike, like, like, like, like, like);
      } else {
        sql += ` AND (w.full_name LIKE ? OR w.primary_phone LIKE ? OR w.alt_phone LIKE ? OR w.whatsapp_number LIKE ? OR w.primary_category_name LIKE ? OR wc.name LIKE ? OR ws.skill_name LIKE ? OR w.working_area LIKE ? OR w.specialization LIKE ?)`;
        params.push(like, like, like, like, like, like, like, like, like);
      }
    }

    if (sortBy === 'name') {
      sql += ` ORDER BY w.full_name COLLATE NOCASE ASC`;
    } else if (sortBy === 'category') {
      sql += ` ORDER BY w.primary_category_name COLLATE NOCASE ASC, w.full_name COLLATE NOCASE ASC`;
    } else if (sortBy === 'contacted') {
      sql += ` ORDER BY COALESCE(NULLIF(w.last_contacted_at, ''), '') DESC, w.updated_at DESC`;
    } else if (sortBy === 'viewed') {
      sql += ` ORDER BY COALESCE(NULLIF(w.last_viewed_at, ''), '') DESC, w.updated_at DESC`;
    } else {
      sql += ` ORDER BY w.created_at DESC`;
    }

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json({workers: hydrateWorkers(db, rows)});
  });

  app.post('/api/workers/check-duplicates', (req, res) => {
    const items = Array.isArray(req.body?.items)
      ? req.body.items
      : [
          {
            tempId: 'single',
            primary_phone: String(req.body?.primary_phone || ''),
            alt_phone: String(req.body?.alt_phone || ''),
            excludeId: req.body?.excludeId ? String(req.body.excludeId) : undefined,
          },
        ];

    const results = items.map(
      (item: {
        tempId?: string;
        primary_phone?: string;
        alt_phone?: string;
        excludeId?: string;
      }) => {
        const matches = findWorkerDuplicateMatches(db, {
          primary_phone: item.primary_phone,
          alt_phone: item.alt_phone,
          excludeId: item.excludeId,
        });
        return {
          tempId: item.tempId || '',
          matches,
        };
      },
    );

    res.json({
      results,
      matches: results[0]?.matches || [],
    });
  });

  app.get('/api/workers/:id/profile', (req, res) => {
    const id = String(req.params.id || '').trim();
    const raw = db
      .prepare(
        `SELECT w.*, c.name as linked_customer_name
         FROM workers w
         LEFT JOIN customers c ON c.id = w.linked_customer_id
         WHERE w.id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!raw) {
      res.status(404).json({error: 'Worker contact not found.'});
      return;
    }

    if (String(req.query.trackView || '0') === '1') {
      const now = nowIso();
      db.prepare(`UPDATE workers SET last_viewed_at = ? WHERE id = ?`).run(now, id);
      raw.last_viewed_at = now;
    }

    const [worker] = hydrateWorkers(db, [raw]);
    const assignments = db
      .prepare(
        `SELECT a.*, p.name as project_name, sv.ref_number as site_visit_ref, ag.ref_number as agreement_ref
         FROM worker_project_assignments a
         LEFT JOIN projects p ON p.id = a.project_id
         LEFT JOIN site_visits sv ON sv.id = a.site_visit_id
         LEFT JOIN agreements ag ON ag.id = a.agreement_id
         WHERE a.worker_id = ?
         ORDER BY a.created_at DESC`,
      )
      .all(id);
    const notes = db
      .prepare(`SELECT * FROM worker_notes WHERE worker_id = ? ORDER BY created_at DESC`)
      .all(id);
    const siteVisits = db
      .prepare(
        `SELECT sv.*, c.name as customer_name, p.name as project_name
         FROM site_visits sv
         LEFT JOIN customers c ON c.id = sv.customer_id
         LEFT JOIN projects p ON p.id = sv.project_id
         WHERE sv.worker_id = ?
         ORDER BY sv.visit_date DESC, sv.updated_at DESC`,
      )
      .all(id);
    const agreements = db
      .prepare(
        `SELECT * FROM agreements WHERE worker_id = ? AND archived = 0 ORDER BY agreement_date DESC, updated_at DESC`,
      )
      .all(id);
    const documents = db
      .prepare(
        `SELECT DISTINCT d.*, c.name as customer_name, p.name as project_name
         FROM documents d
         LEFT JOIN customers c ON c.id = d.customer_id
         LEFT JOIN projects p ON p.id = d.project_id
         LEFT JOIN worker_documents wd ON wd.document_id = d.id
         WHERE d.archived = 0 AND (d.worker_id = ? OR wd.worker_id = ?)
         ORDER BY d.created_at DESC`,
      )
      .all(id, id);

    res.json({
      worker,
      assignments,
      notes,
      site_visits: siteVisits,
      agreements,
      documents,
    });
  });

  app.post('/api/workers', (req, res) => {
    const body = req.body || {};
    const fullName = String(body.full_name || '').trim();
    const primaryPhone = String(body.primary_phone || '').trim();
    const altPhone = String(body.alt_phone || '').trim();
    const whatsappNumber = String(body.whatsapp_number || '').trim();
    const photoDataUrl = String(body.photo_data_url || '').trim();

    if (!fullName || fullName.length > 120) {
      res.status(400).json({error: 'Full name is required (max 120 characters).'});
      return;
    }
    if (!primaryPhone || !isValidPhoneValue(primaryPhone)) {
      res.status(400).json({error: 'Valid primary mobile number is required.'});
      return;
    }
    if (altPhone && !isValidPhoneValue(altPhone)) {
      res.status(400).json({error: 'Alternative mobile number is invalid.'});
      return;
    }
    if (whatsappNumber && !isValidPhoneValue(whatsappNumber)) {
      res.status(400).json({error: 'WhatsApp number is invalid.'});
      return;
    }
    if (!isSafePhotoDataUrl(photoDataUrl)) {
      res.status(400).json({error: 'Profile photo must be a PNG, JPEG, WEBP, or GIF image under 2 MB.'});
      return;
    }

    const normPrimary = normalizeBdMobile(primaryPhone);
    const normAlt = normalizeBdMobile(altPhone);

    // Resolve category
    let primaryCatId = body.primary_category_id ? String(body.primary_category_id).trim() : '';
    let categoryRow = primaryCatId
      ? (db.prepare(`SELECT * FROM worker_categories WHERE id = ?`).get(primaryCatId) as
          | {id: string; name: string}
          | undefined)
      : undefined;

    if (!categoryRow && body.primary_category_name) {
      categoryRow = db
        .prepare(`SELECT * FROM worker_categories WHERE lower(name) = lower(?)`)
        .get(String(body.primary_category_name).trim()) as
        | {id: string; name: string}
        | undefined;
    }
    if (!categoryRow) {
      res.status(400).json({error: 'Worker category is required.'});
      return;
    }
    primaryCatId = categoryRow.id;

    const categoryIds = Array.isArray(body.category_ids)
      ? body.category_ids.map((x: unknown) => String(x))
      : [primaryCatId];
    const skills = Array.isArray(body.skills) ? body.skills.map((x: unknown) => String(x)) : [];

    const id = String(body.id || '').trim();
    const now = nowIso();
    const yearsExp =
      body.years_experience === '' ||
      body.years_experience === null ||
      body.years_experience === undefined
        ? null
        : Number(body.years_experience);
    const validYearsExp = yearsExp !== null && Number.isFinite(yearsExp) && yearsExp >= 0 ? yearsExp : null;
    const linkedCustomerId = body.linked_customer_id ? String(body.linked_customer_id) : null;

    if (id) {
      const existing = db.prepare(`SELECT id FROM workers WHERE id = ?`).get(id);
      if (!existing) {
        res.status(404).json({error: 'Worker contact not found.'});
        return;
      }
      if (!body.forceSave) {
        const dupes = findWorkerDuplicateMatches(db, {
          primary_phone: primaryPhone,
          alt_phone: altPhone,
          excludeId: id,
        });
        if (dupes.length > 0) {
          res.status(409).json({
            error: 'Another worker contact already uses this mobile number.',
            matches: dupes,
          });
          return;
        }
      }

      db.prepare(
        `UPDATE workers
         SET full_name=?, primary_phone=?, normalized_primary_phone=?, alt_phone=?, normalized_alt_phone=?,
             whatsapp_number=?, primary_category_id=?, primary_category_name=?, photo_data_url=?,
             address=?, working_area=?, years_experience=?, specialization=?, daily_rate=?, contract_rate=?,
             availability_status=?, personal_notes=?, emergency_contact=?, linked_customer_id=?, updated_at=?
         WHERE id=?`,
      ).run(
        fullName,
        primaryPhone,
        normPrimary,
        altPhone,
        normAlt,
        whatsappNumber,
        primaryCatId,
        categoryRow.name,
        photoDataUrl,
        String(body.address || '').trim(),
        String(body.working_area || '').trim(),
        validYearsExp,
        String(body.specialization || '').trim(),
        String(body.daily_rate || '').trim(),
        String(body.contract_rate || '').trim(),
        String(body.availability_status || 'Available'),
        String(body.personal_notes || '').trim(),
        String(body.emergency_contact || '').trim(),
        linkedCustomerId,
        now,
        id,
      );
      syncWorkerCategoriesAndSkills(db, id, primaryCatId, categoryIds, skills);
      const raw = db
        .prepare(
          `SELECT w.*, c.name as linked_customer_name FROM workers w LEFT JOIN customers c ON c.id = w.linked_customer_id WHERE w.id = ?`,
        )
        .get(id) as Record<string, unknown>;
      res.json({worker: hydrateWorkers(db, [raw])[0]});
      return;
    }

    if (!body.forceCreate) {
      const dupes = findWorkerDuplicateMatches(db, {
        primary_phone: primaryPhone,
        alt_phone: altPhone,
      });
      if (dupes.length > 0) {
        res.status(409).json({
          error: 'A worker contact with this mobile number already exists.',
          matches: dupes,
        });
        return;
      }
    }

    const newId = makeId('wrk');
    db.prepare(
      `INSERT INTO workers
       (id, full_name, primary_phone, normalized_primary_phone, alt_phone, normalized_alt_phone, whatsapp_number,
        primary_category_id, primary_category_name, photo_data_url, address, working_area, years_experience,
        specialization, daily_rate, contract_rate, availability_status, personal_notes, emergency_contact,
        linked_customer_id, is_favorite, import_source, owner_uid, last_contacted_at, last_viewed_at,
        saved_to_phone_at, archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, '', '', '', 0, ?, ?)`,
    ).run(
      newId,
      fullName,
      primaryPhone,
      normPrimary,
      altPhone,
      normAlt,
      whatsappNumber,
      primaryCatId,
      categoryRow.name,
      photoDataUrl,
      String(body.address || '').trim(),
      String(body.working_area || '').trim(),
      validYearsExp,
      String(body.specialization || '').trim(),
      String(body.daily_rate || '').trim(),
      String(body.contract_rate || '').trim(),
      String(body.availability_status || 'Available'),
      String(body.personal_notes || '').trim(),
      String(body.emergency_contact || '').trim(),
      linkedCustomerId,
      String(body.import_source || 'manual'),
      String(body.owner_uid || ''),
      now,
      now,
    );

    syncWorkerCategoriesAndSkills(db, newId, primaryCatId, categoryIds, skills);
    const raw = db
      .prepare(
        `SELECT w.*, c.name as linked_customer_name FROM workers w LEFT JOIN customers c ON c.id = w.linked_customer_id WHERE w.id = ?`,
      )
      .get(newId) as Record<string, unknown>;
    res.json({worker: hydrateWorkers(db, [raw])[0]});
  });

  app.post('/api/workers/import', (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!items.length) {
      res.status(400).json({error: 'No contacts selected for import.'});
      return;
    }

    const now = nowIso();
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const importedIds: string[] = [];

    try {
      db.exec('BEGIN IMMEDIATE;');

      for (const item of items) {
        const action = String(item.action || 'create');
        if (action === 'skip') {
          skippedCount += 1;
          continue;
        }

        const fullName = String(item.full_name || '').trim();
        const primaryPhone = String(item.primary_phone || '').trim();
        const altPhone = String(item.alt_phone || '').trim();
        if (!fullName || !primaryPhone || !isValidPhoneValue(primaryPhone)) {
          skippedCount += 1;
          continue;
        }

        const catId = String(item.primary_category_id || '').trim();
        const catRow = catId
          ? (db.prepare(`SELECT id, name FROM worker_categories WHERE id = ?`).get(catId) as
              | {id: string; name: string}
              | undefined)
          : (db
              .prepare(`SELECT id, name FROM worker_categories WHERE id = 'wcat_other'`)
              .get() as {id: string; name: string} | undefined);
        const resolvedCat = catRow || {id: 'wcat_other', name: 'Other Worker'};

        const normPrimary = normalizeBdMobile(primaryPhone);
        const normAlt = normalizeBdMobile(altPhone);
        const extraCatIds = Array.isArray(item.category_ids)
          ? item.category_ids.map((x: unknown) => String(x))
          : [resolvedCat.id];
        const skills = Array.isArray(item.skills)
          ? item.skills.map((x: unknown) => String(x))
          : [];

        if (action === 'update' && item.targetWorkerId) {
          const target = db
            .prepare(`SELECT * FROM workers WHERE id = ?`)
            .get(String(item.targetWorkerId)) as Record<string, unknown> | undefined;
          if (target) {
            db.prepare(
              `UPDATE workers
               SET full_name = ?,
                   alt_phone = COALESCE(NULLIF(alt_phone, ''), ?),
                   normalized_alt_phone = COALESCE(NULLIF(normalized_alt_phone, ''), ?),
                   address = COALESCE(NULLIF(address, ''), ?),
                   working_area = COALESCE(NULLIF(working_area, ''), ?),
                   personal_notes = CASE WHEN personal_notes = '' THEN ? ELSE personal_notes END,
                   updated_at = ?
               WHERE id = ?`,
            ).run(
              fullName || String(target.full_name),
              altPhone,
              normAlt,
              String(item.address || '').trim(),
              String(item.working_area || '').trim(),
              String(item.personal_notes || '').trim(),
              now,
              String(target.id),
            );
            updatedCount += 1;
            importedIds.push(String(target.id));
            continue;
          }
        }

        const newId = makeId('wrk');
        db.prepare(
          `INSERT INTO workers
           (id, full_name, primary_phone, normalized_primary_phone, alt_phone, normalized_alt_phone, whatsapp_number,
            primary_category_id, primary_category_name, photo_data_url, address, working_area, years_experience,
            specialization, daily_rate, contract_rate, availability_status, personal_notes, emergency_contact,
            linked_customer_id, is_favorite, import_source, owner_uid, last_contacted_at, last_viewed_at,
            saved_to_phone_at, archived, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, '', ?, ?, NULL, '', '', '', 'Available', ?, '', NULL, 0, ?, ?, '', '', '', 0, ?, ?)`,
        ).run(
          newId,
          fullName,
          primaryPhone,
          normPrimary,
          altPhone,
          normAlt,
          resolvedCat.id,
          resolvedCat.name,
          String(item.address || '').trim(),
          String(item.working_area || '').trim(),
          String(item.personal_notes || '').trim(),
          String(item.import_source || 'phone_picker'),
          String(item.owner_uid || ''),
          now,
          now,
        );
        syncWorkerCategoriesAndSkills(db, newId, resolvedCat.id, extraCatIds, skills);
        createdCount += 1;
        importedIds.push(newId);
      }

      db.exec('COMMIT;');
      res.json({
        ok: true,
        createdCount,
        updatedCount,
        skippedCount,
        importedIds,
      });
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({error: err instanceof Error ? err.message : 'Import failed.'});
    }
  });

  app.patch('/api/workers/:id/category', (req, res) => {
    const id = String(req.params.id || '').trim();
    const existing = db.prepare(`SELECT * FROM workers WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({error: 'Worker contact not found.'});
      return;
    }
    const primaryCatId = String(req.body?.primary_category_id || '').trim();
    const catRow = db
      .prepare(`SELECT id, name FROM worker_categories WHERE id = ?`)
      .get(primaryCatId) as {id: string; name: string} | undefined;
    if (!catRow) {
      res.status(400).json({error: 'Valid category is required.'});
      return;
    }
    const categoryIds = Array.isArray(req.body?.category_ids)
      ? req.body.category_ids.map((x: unknown) => String(x))
      : [catRow.id];
    const now = nowIso();
    db.prepare(
      `UPDATE workers SET primary_category_id = ?, primary_category_name = ?, updated_at = ? WHERE id = ?`,
    ).run(catRow.id, catRow.name, now, id);

    const currentSkills = (
      db.prepare(`SELECT skill_name FROM worker_skills WHERE worker_id = ?`).all(id) as Array<{
        skill_name: string;
      }>
    ).map((s) => s.skill_name);
    syncWorkerCategoriesAndSkills(db, id, catRow.id, categoryIds, currentSkills);

    const raw = db.prepare(`SELECT * FROM workers WHERE id = ?`).get(id) as Record<string, unknown>;
    res.json({worker: hydrateWorkers(db, [raw])[0]});
  });

  app.patch('/api/workers/:id/favorite', (req, res) => {
    const id = String(req.params.id || '').trim();
    const existing = db.prepare(`SELECT id FROM workers WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({error: 'Worker contact not found.'});
      return;
    }
    const isFav = Number(Boolean(req.body?.is_favorite));
    db.prepare(`UPDATE workers SET is_favorite = ? WHERE id = ?`).run(isFav, id);
    res.json({ok: true, is_favorite: isFav});
  });

  app.post('/api/workers/:id/log-call', (req, res) => {
    const id = String(req.params.id || '').trim();
    const existing = db.prepare(`SELECT id FROM workers WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({error: 'Worker contact not found.'});
      return;
    }
    const dialNumber = String(req.body?.phone || '').trim();
    const now = nowIso();
    db.prepare(`UPDATE workers SET last_contacted_at = ? WHERE id = ?`).run(now, id);
    if (dialNumber) {
      db.prepare(
        `INSERT INTO worker_notes (id, worker_id, note_text, note_type, created_at) VALUES (?, ?, ?, 'Call Log', ?)`,
      ).run(makeId('wnt'), id, `Dialed via phone dialer: ${dialNumber}`, now);
    }
    res.json({ok: true, last_contacted_at: now});
  });

  app.patch('/api/workers/:id/saved-to-phone', (req, res) => {
    const id = String(req.params.id || '').trim();
    const existing = db.prepare(`SELECT id FROM workers WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({error: 'Worker contact not found.'});
      return;
    }
    const now = nowIso();
    db.prepare(`UPDATE workers SET saved_to_phone_at = ? WHERE id = ?`).run(now, id);
    res.json({ok: true, saved_to_phone_at: now});
  });

  app.patch('/api/workers/:id/archive', (req, res) => {
    const id = String(req.params.id || '').trim();
    const existing = db.prepare(`SELECT id FROM workers WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({error: 'Worker contact not found.'});
      return;
    }
    const archived = Number(Boolean(req.body?.archived));
    db.prepare(`UPDATE workers SET archived = ?, updated_at = ? WHERE id = ?`).run(
      archived,
      nowIso(),
      id,
    );
    res.json({ok: true, archived});
  });

  app.delete('/api/workers/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const existing = db.prepare(`SELECT id FROM workers WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({error: 'Worker contact not found.'});
      return;
    }
    db.prepare(`DELETE FROM workers WHERE id = ?`).run(id);
    res.json({ok: true});
  });

  app.post('/api/workers/:id/notes', (req, res) => {
    const id = String(req.params.id || '').trim();
    const existing = db.prepare(`SELECT id FROM workers WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({error: 'Worker contact not found.'});
      return;
    }
    const noteText = String(req.body?.note_text || '').trim();
    if (!noteText) {
      res.status(400).json({error: 'Note text is required.'});
      return;
    }
    const noteType = String(req.body?.note_type || 'General').trim();
    const noteId = makeId('wnt');
    const now = nowIso();
    db.prepare(
      `INSERT INTO worker_notes (id, worker_id, note_text, note_type, created_at) VALUES (?, ?, ?, ?, ?)`,
    ).run(noteId, id, noteText, noteType, now);
    const created = db.prepare(`SELECT * FROM worker_notes WHERE id = ?`).get(noteId);
    res.json({note: created});
  });

  app.post('/api/workers/:id/assignments', (req, res) => {
    const workerId = String(req.params.id || '').trim();
    const worker = db.prepare(`SELECT id FROM workers WHERE id = ?`).get(workerId);
    if (!worker) {
      res.status(404).json({error: 'Worker contact not found.'});
      return;
    }
    const body = req.body || {};
    const now = nowIso();
    const assignId = String(body.id || '').trim();
    const projectId = body.project_id ? String(body.project_id) : null;
    const siteVisitId = body.site_visit_id ? String(body.site_visit_id) : null;
    const agreementId = body.agreement_id ? String(body.agreement_id) : null;
    const attendanceDays = Number.isFinite(Number(body.attendance_days))
      ? Number(body.attendance_days)
      : 0;

    if (assignId) {
      const existing = db
        .prepare(`SELECT id FROM worker_project_assignments WHERE id = ? AND worker_id = ?`)
        .get(assignId, workerId);
      if (!existing) {
        res.status(404).json({error: 'Assignment not found.'});
        return;
      }
      db.prepare(
        `UPDATE worker_project_assignments
         SET project_id=?, site_visit_id=?, agreement_id=?, role_title=?, work_status=?,
             start_date=?, end_date=?, daily_rate_agreed=?, attendance_days=?, total_paid=?,
             payment_status=?, notes=?, updated_at=?
         WHERE id=?`,
      ).run(
        projectId,
        siteVisitId,
        agreementId,
        String(body.role_title || '').trim(),
        String(body.work_status || 'Assigned'),
        String(body.start_date || ''),
        String(body.end_date || ''),
        String(body.daily_rate_agreed || '').trim(),
        attendanceDays,
        String(body.total_paid || '').trim(),
        String(body.payment_status || 'Pending'),
        String(body.notes || '').trim(),
        now,
        assignId,
      );
      const updated = db
        .prepare(
          `SELECT a.*, p.name as project_name, sv.ref_number as site_visit_ref, ag.ref_number as agreement_ref
           FROM worker_project_assignments a
           LEFT JOIN projects p ON p.id = a.project_id
           LEFT JOIN site_visits sv ON sv.id = a.site_visit_id
           LEFT JOIN agreements ag ON ag.id = a.agreement_id
           WHERE a.id = ?`,
        )
        .get(assignId);
      res.json({assignment: updated});
      return;
    }

    const newId = makeId('wassign');
    db.prepare(
      `INSERT INTO worker_project_assignments
       (id, worker_id, project_id, site_visit_id, agreement_id, role_title, work_status, start_date,
        end_date, daily_rate_agreed, attendance_days, total_paid, payment_status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      newId,
      workerId,
      projectId,
      siteVisitId,
      agreementId,
      String(body.role_title || '').trim(),
      String(body.work_status || 'Assigned'),
      String(body.start_date || ''),
      String(body.end_date || ''),
      String(body.daily_rate_agreed || '').trim(),
      attendanceDays,
      String(body.total_paid || '').trim(),
      String(body.payment_status || 'Pending'),
      String(body.notes || '').trim(),
      now,
      now,
    );
    const created = db
      .prepare(
        `SELECT a.*, p.name as project_name, sv.ref_number as site_visit_ref, ag.ref_number as agreement_ref
         FROM worker_project_assignments a
         LEFT JOIN projects p ON p.id = a.project_id
         LEFT JOIN site_visits sv ON sv.id = a.site_visit_id
         LEFT JOIN agreements ag ON ag.id = a.agreement_id
         WHERE a.id = ?`,
      )
      .get(newId);
    res.json({assignment: created});
  });

  app.delete('/api/workers/:id/assignments/:assignmentId', (req, res) => {
    db.prepare(`DELETE FROM worker_project_assignments WHERE id = ? AND worker_id = ?`).run(
      req.params.assignmentId,
      req.params.id,
    );
    res.json({ok: true});
  });

  // ---------------- SETTINGS ----------------
  app.get('/api/settings', (_req, res) => {
    const rows = db.prepare(`SELECT key, value_json, updated_at FROM app_settings`).all() as Array<{
      key: string;
      value_json: string;
      updated_at: string;
    }>;
    const settings: Record<string, unknown> = {};
    for (const r of rows) {
      settings[r.key] = parseJsonSafe(r.value_json, null);
    }
    res.json({settings});
  });

  app.put('/api/settings/:key', (req, res) => {
    const key = String(req.params.key || '').trim();
    if (!key) {
      res.status(400).json({error: 'Setting key is required.'});
      return;
    }
    const value = req.body?.value ?? null;
    if (key === 'doc_settings' && value && typeof value === 'object') {
      const ds = value as Record<string, unknown>;
      if (typeof ds.websiteUrl === 'string' && !isSafeHttpUrl(ds.websiteUrl)) {
        res.status(400).json({error: 'Official Website URL must start with http:// or https://.'});
        return;
      }
      if (typeof ds.facebookUrl === 'string' && !isSafeHttpUrl(ds.facebookUrl)) {
        res.status(400).json({error: 'Official Facebook URL must start with http:// or https://.'});
        return;
      }
    }
    const now = nowIso();
    const json = JSON.stringify(value);
    db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`,
    ).run(key, json, now);
    res.json({ok: true, key});
  });

  // ---------------- BACKUP & RESTORE ----------------
  app.get('/api/backup', (_req, res) => {
    const backup = {
      schemaVersion: 3,
      exportedAt: nowIso(),
      app: 'COLOUR CAT — Business Management System',
      customers: db.prepare(`SELECT * FROM customers`).all(),
      projects: db.prepare(`SELECT * FROM projects`).all(),
      site_visits: db.prepare(`SELECT * FROM site_visits`).all(),
      followups: db.prepare(`SELECT * FROM followups`).all(),
      documents: db.prepare(`SELECT * FROM documents`).all(),
      quotations: db.prepare(`SELECT * FROM quotations`).all(),
      quotation_versions: db.prepare(`SELECT * FROM quotation_versions`).all(),
      agreements: db.prepare(`SELECT * FROM agreements`).all(),
      agreement_versions: db.prepare(`SELECT * FROM agreement_versions`).all(),
      worker_categories: db.prepare(`SELECT * FROM worker_categories`).all(),
      workers: db.prepare(`SELECT * FROM workers`).all(),
      worker_category_links: db.prepare(`SELECT * FROM worker_category_links`).all(),
      worker_skills: db.prepare(`SELECT * FROM worker_skills`).all(),
      worker_project_assignments: db.prepare(`SELECT * FROM worker_project_assignments`).all(),
      worker_notes: db.prepare(`SELECT * FROM worker_notes`).all(),
      worker_documents: db.prepare(`SELECT * FROM worker_documents`).all(),
      app_settings: db.prepare(`SELECT * FROM app_settings`).all(),
      ref_counters: db.prepare(`SELECT * FROM ref_counters`).all(),
    };
    res.json(backup);
  });

  app.post('/api/restore', (req, res) => {
    const payload = req.body || {};
    const mode = String(payload.mode || 'merge'); // 'merge' or 'overwrite'
    const backup = payload.backup || {};

    if (!Array.isArray(backup.customers) || !Array.isArray(backup.quotations)) {
      res.status(400).json({error: 'Invalid backup file format.'});
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE;');
      if (mode === 'overwrite') {
        db.exec(`
          DELETE FROM worker_documents;
          DELETE FROM worker_notes;
          DELETE FROM worker_project_assignments;
          DELETE FROM worker_skills;
          DELETE FROM worker_category_links;
          DELETE FROM workers;
          DELETE FROM documents;
          DELETE FROM followups;
          DELETE FROM site_visits;
          DELETE FROM agreement_versions;
          DELETE FROM agreements;
          DELETE FROM quotation_versions;
          DELETE FROM quotations;
          DELETE FROM projects;
          DELETE FROM customers;
          DELETE FROM app_settings;
          DELETE FROM ref_counters;
        `);
      }

      const upsertCustomer = db.prepare(
        `INSERT OR REPLACE INTO customers (id, name, designation, attention, phone, alt_phone, nid, father_name, address, area_name, project_name, area_code, customer_type, status, priority, notes, last_activity_at, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const c of backup.customers || []) {
        upsertCustomer.run(
          c.id,
          c.name,
          c.designation || '',
          c.attention || '',
          c.phone || '',
          c.alt_phone || '',
          c.nid || '',
          c.father_name || '',
          c.address || '',
          c.area_name || '',
          c.project_name || '',
          c.area_code || '',
          c.customer_type || 'Individual',
          c.status || 'Active',
          c.priority || 'Normal',
          c.notes || '',
          c.last_activity_at || c.updated_at || nowIso(),
          Number(Boolean(c.archived)),
          c.created_at || nowIso(),
          c.updated_at || nowIso(),
        );
      }

      const upsertProject = db.prepare(
        `INSERT OR REPLACE INTO projects (id, customer_id, name, address, area_name, area_code, property_type, status, notes, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const p of backup.projects || []) {
        upsertProject.run(
          p.id,
          p.customer_id || null,
          p.name || 'Project',
          p.address || '',
          p.area_name || '',
          p.area_code || '',
          p.property_type || '',
          p.status || 'Active',
          p.notes || '',
          Number(Boolean(p.archived)),
          p.created_at || nowIso(),
          p.updated_at || nowIso(),
        );
      }

      const upsertQuotation = db.prepare(
        `INSERT OR REPLACE INTO quotations (id, ref_number, quotation_no, customer_id, project_id, site_visit_id, client_name, phone, project_name, quote_date, status, language, length_mode, format_pref, followup_date, next_action, archived, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const q of backup.quotations || []) {
        upsertQuotation.run(
          q.id,
          q.ref_number,
          q.quotation_no,
          q.customer_id || null,
          q.project_id || null,
          q.site_visit_id || null,
          q.client_name || '',
          q.phone || '',
          q.project_name || '',
          q.quote_date || nowIso().slice(0, 10),
          q.status || 'Draft',
          q.language || 'English',
          q.length_mode || 'Full',
          q.format_pref || 'Both',
          q.followup_date || '',
          q.next_action || '',
          Number(Boolean(q.archived)),
          q.current_version || 1,
          q.created_at || nowIso(),
          q.updated_at || nowIso(),
        );
      }

      const upsertQVer = db.prepare(
        `INSERT OR REPLACE INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const v of backup.quotation_versions || []) {
        upsertQVer.run(
          v.id,
          v.quotation_id,
          v.version_number,
          v.ref_number,
          v.quotation_no,
          v.quote_date,
          v.status || 'Draft',
          v.language || 'English',
          v.length_mode || 'Full',
          v.format_pref || 'Both',
          typeof v.answers_json === 'string' ? v.answers_json : JSON.stringify(v.answers || {}),
          typeof v.boq_rows_json === 'string' ? v.boq_rows_json : JSON.stringify(v.boq_rows || []),
          typeof v.extra_config_json === 'string'
            ? v.extra_config_json
            : JSON.stringify(v.extra_config || {}),
          v.version_note || '',
          v.created_at || nowIso(),
        );
      }

      const upsertAgreement = db.prepare(
        `INSERT OR REPLACE INTO agreements (id, ref_number, agreement_category, quotation_id, quotation_ref, quotation_version, customer_id, project_id, worker_id, client_name, phone, project_name, painter_name, painter_phone, work_type, agreement_date, status, language, page_setup, archived, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const a of backup.agreements || []) {
        upsertAgreement.run(
          a.id,
          a.ref_number,
          a.agreement_category || 'customer',
          a.quotation_id || null,
          a.quotation_ref || '',
          a.quotation_version || null,
          a.customer_id || null,
          a.project_id || null,
          a.worker_id || null,
          a.client_name || '',
          a.phone || '',
          a.project_name || '',
          a.painter_name || '',
          a.painter_phone || '',
          a.work_type || '',
          a.agreement_date || nowIso().slice(0, 10),
          a.status || 'Draft',
          a.language || 'Bangla',
          a.page_setup || 'stamp_paper',
          Number(Boolean(a.archived)),
          a.current_version || 1,
          a.created_at || nowIso(),
          a.updated_at || nowIso(),
        );
      }

      const upsertAVer = db.prepare(
        `INSERT OR REPLACE INTO agreement_versions (id, agreement_id, version_number, ref_number, agreement_date, status, language, page_setup, data_json, clauses_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const v of backup.agreement_versions || []) {
        upsertAVer.run(
          v.id,
          v.agreement_id,
          v.version_number,
          v.ref_number,
          v.agreement_date,
          v.status || 'Draft',
          v.language || 'Bangla',
          v.page_setup || 'stamp_paper',
          typeof v.data_json === 'string' ? v.data_json : JSON.stringify(v.data || {}),
          typeof v.clauses_json === 'string' ? v.clauses_json : JSON.stringify(v.clauses || []),
          v.version_note || '',
          v.created_at || nowIso(),
        );
      }

      const upsertVisit = db.prepare(
        `INSERT OR REPLACE INTO site_visits (id, customer_id, project_id, worker_id, ref_number, visit_date, site_address, purpose, inspector, category, observations, measurements, surface_conditions, recommendations, required_materials, next_action, followup_date, summary_report, detailed_report, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const sv of backup.site_visits || []) {
        upsertVisit.run(
          sv.id,
          sv.customer_id || null,
          sv.project_id || null,
          sv.worker_id || null,
          sv.ref_number,
          sv.visit_date || nowIso().slice(0, 10),
          sv.site_address || '',
          sv.purpose || '',
          sv.inspector || '',
          sv.category || '',
          sv.observations || '',
          sv.measurements || '',
          sv.surface_conditions || '',
          sv.recommendations || '',
          sv.required_materials || '',
          sv.next_action || '',
          sv.followup_date || '',
          sv.summary_report || '',
          sv.detailed_report || '',
          sv.status || 'Completed',
          sv.created_at || nowIso(),
          sv.updated_at || nowIso(),
        );
      }

      const upsertFollowup = db.prepare(
        `INSERT OR REPLACE INTO followups (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const f of backup.followups || []) {
        upsertFollowup.run(
          f.id,
          f.customer_id || null,
          f.project_id || null,
          f.site_visit_id || null,
          f.quotation_id || null,
          f.agreement_id || null,
          f.title || 'Follow-up',
          f.due_date || nowIso().slice(0, 10),
          f.priority || 'Normal',
          f.purpose || '',
          f.notes || '',
          f.next_action || '',
          f.status || 'Pending',
          f.completed_at || '',
          f.created_at || nowIso(),
          f.updated_at || nowIso(),
        );
      }

      const upsertDoc = db.prepare(
        `INSERT OR REPLACE INTO documents (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, worker_id, category, title, file_name, stored_name, mime_type, file_size, caption, notes, archived, is_protected, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const d of backup.documents || []) {
        upsertDoc.run(
          d.id,
          d.customer_id || null,
          d.project_id || null,
          d.site_visit_id || null,
          d.quotation_id || null,
          d.agreement_id || null,
          d.worker_id || null,
          d.category || 'General',
          d.title || d.file_name || 'Document',
          d.file_name || 'document',
          d.stored_name || d.id,
          d.mime_type || 'application/octet-stream',
          Number(d.file_size || 0),
          d.caption || '',
          d.notes || '',
          Number(Boolean(d.archived)),
          Number(Boolean(d.is_protected)),
          d.created_at || nowIso(),
          d.updated_at || nowIso(),
        );
      }

      const upsertSetting = db.prepare(
        `INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`,
      );
      for (const s of backup.app_settings || []) {
        upsertSetting.run(s.key, s.value_json, s.updated_at || nowIso());
      }

      const upsertWorkerCat = db.prepare(
        `INSERT OR REPLACE INTO worker_categories (id, name, sort_order, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const wc of backup.worker_categories || []) {
        upsertWorkerCat.run(
          wc.id,
          wc.name,
          Number(wc.sort_order || 100),
          Number(Boolean(wc.is_default)),
          wc.created_at || nowIso(),
          wc.updated_at || nowIso(),
        );
      }

      const upsertWorker = db.prepare(
        `INSERT OR REPLACE INTO workers
         (id, full_name, primary_phone, normalized_primary_phone, alt_phone, normalized_alt_phone, whatsapp_number,
          primary_category_id, primary_category_name, photo_data_url, address, working_area, years_experience,
          specialization, daily_rate, contract_rate, availability_status, personal_notes, emergency_contact,
          linked_customer_id, is_favorite, import_source, owner_uid, last_contacted_at, last_viewed_at,
          saved_to_phone_at, archived, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const w of backup.workers || []) {
        upsertWorker.run(
          w.id,
          w.full_name,
          w.primary_phone || '',
          w.normalized_primary_phone || normalizeBdMobile(String(w.primary_phone || '')),
          w.alt_phone || '',
          w.normalized_alt_phone || normalizeBdMobile(String(w.alt_phone || '')),
          w.whatsapp_number || '',
          w.primary_category_id || null,
          w.primary_category_name || 'Other Worker',
          w.photo_data_url || '',
          w.address || '',
          w.working_area || '',
          w.years_experience ?? null,
          w.specialization || '',
          w.daily_rate || '',
          w.contract_rate || '',
          w.availability_status || 'Available',
          w.personal_notes || '',
          w.emergency_contact || '',
          w.linked_customer_id || null,
          Number(Boolean(w.is_favorite)),
          w.import_source || 'manual',
          w.owner_uid || '',
          w.last_contacted_at || '',
          w.last_viewed_at || '',
          w.saved_to_phone_at || '',
          Number(Boolean(w.archived)),
          w.created_at || nowIso(),
          w.updated_at || nowIso(),
        );
      }

      const upsertWCatLink = db.prepare(
        `INSERT OR REPLACE INTO worker_category_links (worker_id, category_id, is_primary) VALUES (?, ?, ?)`,
      );
      for (const l of backup.worker_category_links || []) {
        upsertWCatLink.run(l.worker_id, l.category_id, Number(Boolean(l.is_primary)));
      }

      const upsertWSkill = db.prepare(
        `INSERT OR REPLACE INTO worker_skills (id, worker_id, skill_name) VALUES (?, ?, ?)`,
      );
      for (const sk of backup.worker_skills || []) {
        upsertWSkill.run(sk.id, sk.worker_id, sk.skill_name);
      }

      const upsertWAssign = db.prepare(
        `INSERT OR REPLACE INTO worker_project_assignments
         (id, worker_id, project_id, site_visit_id, agreement_id, role_title, work_status, start_date,
          end_date, daily_rate_agreed, attendance_days, total_paid, payment_status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const a of backup.worker_project_assignments || []) {
        upsertWAssign.run(
          a.id,
          a.worker_id,
          a.project_id || null,
          a.site_visit_id || null,
          a.agreement_id || null,
          a.role_title || '',
          a.work_status || 'Assigned',
          a.start_date || '',
          a.end_date || '',
          a.daily_rate_agreed || '',
          Number(a.attendance_days || 0),
          a.total_paid || '',
          a.payment_status || 'Pending',
          a.notes || '',
          a.created_at || nowIso(),
          a.updated_at || nowIso(),
        );
      }

      const upsertWNote = db.prepare(
        `INSERT OR REPLACE INTO worker_notes (id, worker_id, note_text, note_type, created_at) VALUES (?, ?, ?, ?, ?)`,
      );
      for (const n of backup.worker_notes || []) {
        upsertWNote.run(n.id, n.worker_id, n.note_text, n.note_type || 'General', n.created_at || nowIso());
      }

      const upsertWDoc = db.prepare(
        `INSERT OR REPLACE INTO worker_documents (worker_id, document_id, created_at) VALUES (?, ?, ?)`,
      );
      for (const wd of backup.worker_documents || []) {
        upsertWDoc.run(wd.worker_id, wd.document_id, wd.created_at || nowIso());
      }

      db.exec('COMMIT;');
      res.json({
        ok: true,
        counts: {
          customers: (backup.customers || []).length,
          quotations: (backup.quotations || []).length,
          agreements: (backup.agreements || []).length,
          projects: (backup.projects || []).length,
          site_visits: (backup.site_visits || []).length,
          followups: (backup.followups || []).length,
          documents: (backup.documents || []).length,
          workers: (backup.workers || []).length,
        },
      });
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({error: err instanceof Error ? err.message : 'Restore failed.'});
    }
  });

  // Frontend middleware / static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false, ws: false},
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.path === '/@vite/client' || req.path === '/bundledDevClient.mjs') {
        delete req.headers['if-none-match'];
        const chunks: Buffer[] = [];
        const origWrite = res.write.bind(res);
        const origEnd = res.end.bind(res);
        res.write = ((chunk: unknown, ...args: unknown[]) => {
          if (chunk) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          }
          const cb = args.find((a) => typeof a === 'function') as (() => void) | undefined;
          if (cb) cb();
          return true;
        }) as typeof res.write;
        res.end = ((chunk?: unknown, ...args: unknown[]) => {
          if (chunk && typeof chunk !== 'function') {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          }
          const raw = Buffer.concat(chunks).toString('utf-8');
          const patched = raw.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in preview runtime */',
          );
          res.removeHeader('Content-Length');
          res.removeHeader('ETag');
          res.setHeader('Cache-Control', 'no-store');
          res.write = origWrite;
          res.end = origEnd;
          return origEnd(patched, ...(args.filter((a) => typeof a === 'function') as [() => void]));
        }) as typeof res.end;
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`COLOUR CAT server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start COLOUR CAT server:', err);
  process.exit(1);
});
