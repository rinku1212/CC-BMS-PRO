import fs from 'node:fs';
import path from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import {
  makeId,
  normalizeBdMobile,
  nowIso,
  seedDefaultWorkerCategories,
  UPLOADS_DIR,
} from './db.ts';
import {getDhakaDateStr, toRefYymmdd} from './dhakaTime.ts';

import {
  adaptV3HtmlBackupIfNeeded,
  checkStatusTransitionAllowed,
  computeNextRefFromRows,
  getCounterKey,
  MAX_UPLOAD_BYTES,
  matchCustomerFromCandidates,
  parseTrailingSerialForYymmdd,
  type RefKind,
} from '../shared/businessCore.ts';
export {
  adaptV3HtmlBackupIfNeeded,
  checkStatusTransitionAllowed,
  getCounterKey,
  MAX_UPLOAD_BYTES,
  type RefKind,
};

export function resolveUploadPathSafe(
  storedName: string,
  uploadsDir: string = UPLOADS_DIR,
): string | null {
  const raw = String(storedName || '');
  if (!raw || raw.includes('\0') || raw.includes('/') || raw.includes('\\') || raw.includes('..') || /%2e/i.test(raw)) {
    return null;
  }
  const cleanName = path.basename(raw);
  if (!cleanName || cleanName !== raw) return null;
  const baseResolved = path.resolve(uploadsDir);
  const resolved = path.resolve(baseResolved, cleanName);
  if (!resolved.startsWith(baseResolved + path.sep)) return null;
  return resolved;
}

export function getNextRefCandidate(
  db: DatabaseSync,
  params: {kind?: string; areaCode?: string; dateStr?: string},
): {ref_number: string; quotation_no?: string; serial: number; yymmdd: string; counter_key: string} {
  const kindRaw = String(params.kind || 'quotation');
  const kind: RefKind =
    kindRaw === 'site_visit' ||
    kindRaw === 'agreement' ||
    kindRaw === 'painter_agreement'
      ? kindRaw
      : 'quotation';

  const dateStr = String(params.dateStr || getDhakaDateStr()).trim() || getDhakaDateStr();
  const yymmdd = toRefYymmdd(dateStr);
  const counterKey = getCounterKey(kind, yymmdd);

  const counterRow = db
    .prepare(`SELECT last_serial FROM ref_counters WHERE counter_key = ?`)
    .get(counterKey) as {last_serial: number} | undefined;
  const counterLastSerial = Number(counterRow?.last_serial || 0);

  let existingRefs: Array<{ref_number: string; quotation_no?: string}> = [];
  if (kind === 'site_visit') {
    existingRefs = db.prepare(`SELECT ref_number FROM site_visits`).all() as Array<{
      ref_number: string;
    }>;
  } else if (kind === 'painter_agreement' || kind === 'agreement') {
    existingRefs = db.prepare(`SELECT ref_number FROM agreements`).all() as Array<{
      ref_number: string;
    }>;
  } else {
    existingRefs = db.prepare(`SELECT ref_number, quotation_no FROM quotations`).all() as Array<{
      ref_number: string;
      quotation_no: string;
    }>;
  }

  return computeNextRefFromRows({
    kind,
    areaCode: params.areaCode,
    dateStr,
    counterLastSerial,
    existingRefs,
  });
}

export function commitRefCounter(
  db: DatabaseSync,
  params: {kind: RefKind; refNumber: string; quotationNo?: string; dateStr?: string},
): void {
  const yymmdd = toRefYymmdd(params.dateStr);
  const counterKey = getCounterKey(params.kind, yymmdd);
  const s1 = parseTrailingSerialForYymmdd(params.refNumber, yymmdd);
  const s2 = params.quotationNo ? parseTrailingSerialForYymmdd(params.quotationNo, yymmdd) : 0;
  const serial = Math.max(s1, s2);
  if (serial <= 0) return;

  db.prepare(
    `INSERT INTO ref_counters (counter_key, last_serial) VALUES (?, ?)
     ON CONFLICT(counter_key) DO UPDATE SET last_serial = MAX(ref_counters.last_serial, excluded.last_serial)`,
  ).run(counterKey, serial);
}

/**
 * Safe customer matching for quotation auto-link:
 * - Matches only when normalized mobile phone matches (primary or alt), OR
 * - When phone is blank, requires BOTH exact normalized name AND exact non-empty normalized address.
 * Never merges distinct people who share the same name with different phones or missing addresses.
 */
export function matchExistingCustomerForQuotation(
  db: DatabaseSync,
  params: {name: string; phone?: string; address?: string},
): Record<string, unknown> | null {
  const candidates = db
    .prepare(`SELECT * FROM customers WHERE archived = 0 ORDER BY updated_at DESC`)
    .all() as Array<Record<string, unknown>>;
  return matchCustomerFromCandidates(candidates, params);
}

export function readServerDocSettingsSnapshot(
  db: DatabaseSync,
  explicitSnapshot?: unknown,
): string {
  if (explicitSnapshot && typeof explicitSnapshot === 'object' && !Array.isArray(explicitSnapshot)) {
    return JSON.stringify(explicitSnapshot);
  }
  const row = db
    .prepare(`SELECT value_json FROM app_settings WHERE key = 'doc_settings'`)
    .get() as {value_json: string} | undefined;
  if (row?.value_json) {
    try {
      const parsed = JSON.parse(row.value_json);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return JSON.stringify(parsed);
      }
    } catch {
      // Fallback below
    }
  }
  return '{}';
}

export interface BackupUploadFileEntry {
  stored_name: string;
  mime_type: string;
  content_base64: string;
}

export function buildBackupPayload(
  db: DatabaseSync,
  uploadsDir: string = UPLOADS_DIR,
): Record<string, unknown> {
  const docs = db.prepare(`SELECT * FROM documents`).all() as Array<Record<string, unknown>>;
  const uploadFiles: BackupUploadFileEntry[] = [];
  for (const d of docs) {
    const storedName = String(d.stored_name || '');
    const safePath = resolveUploadPathSafe(storedName, uploadsDir);
    if (safePath && fs.existsSync(safePath)) {
      try {
        const buf = fs.readFileSync(safePath);
        if (buf.length > 0 && buf.length <= MAX_UPLOAD_BYTES) {
          uploadFiles.push({
            stored_name: storedName,
            mime_type: String(d.mime_type || 'application/octet-stream'),
            content_base64: buf.toString('base64'),
          });
        }
      } catch {
        // Skip unreadable individual file without failing backup
      }
    }
  }

  return {
    schemaVersion: 4,
    exportedAt: nowIso(),
    exportedDateDhaka: getDhakaDateStr(),
    app: 'COLOUR CAT — Business Management System',
    customers: db.prepare(`SELECT * FROM customers`).all(),
    projects: db.prepare(`SELECT * FROM projects`).all(),
    site_visits: db.prepare(`SELECT * FROM site_visits`).all(),
    followups: db.prepare(`SELECT * FROM followups`).all(),
    documents: docs,
    upload_files: uploadFiles,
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
    knowledge_documents: db.prepare(`SELECT * FROM knowledge_documents`).all(),
    knowledge_pages: db.prepare(`SELECT * FROM knowledge_pages`).all(),
    knowledge_chunks: db.prepare(`SELECT * FROM knowledge_chunks`).all(),
  };
}

// adaptV3HtmlBackupIfNeeded is re-exported from ../shared/businessCore.ts

export function validateBackupPayload(
  rawBackup: unknown,
  uploadsDir: string = UPLOADS_DIR,
): {ok: true; normalized: Record<string, unknown>} | {ok: false; error: string} {
  if (!rawBackup || typeof rawBackup !== 'object' || Array.isArray(rawBackup)) {
    return {ok: false, error: 'Invalid backup file format.'};
  }
  let backup: Record<string, unknown>;
  try {
    backup = adaptV3HtmlBackupIfNeeded(rawBackup as Record<string, unknown>);
  } catch (e) {
    return {ok: false, error: e instanceof Error ? e.message : 'Invalid V3 backup file.'};
  }

  if (!Array.isArray(backup.customers) || !Array.isArray(backup.quotations)) {
    return {ok: false, error: 'Invalid backup file format: missing customers or quotations.'};
  }

  for (const c of backup.customers as Array<Record<string, unknown>>) {
    if (!c || typeof c !== 'object' || !String(c.id || '').trim() || !String(c.name || '').trim()) {
      return {ok: false, error: 'Backup contains invalid customer records (missing id or name).'};
    }
  }
  for (const q of backup.quotations as Array<Record<string, unknown>>) {
    if (
      !q ||
      typeof q !== 'object' ||
      !String(q.id || '').trim() ||
      !String(q.ref_number || '').trim() ||
      !String(q.quotation_no || '').trim()
    ) {
      return {
        ok: false,
        error: 'Backup contains invalid quotation records (missing id, ref_number, or quotation_no).',
      };
    }
  }

  const optionalArrays = [
    'projects',
    'site_visits',
    'followups',
    'documents',
    'upload_files',
    'quotation_versions',
    'agreements',
    'agreement_versions',
    'worker_categories',
    'workers',
    'worker_category_links',
    'worker_skills',
    'worker_project_assignments',
    'worker_notes',
    'worker_documents',
    'app_settings',
    'ref_counters',
    'knowledge_documents',
    'knowledge_pages',
    'knowledge_chunks',
  ];
  for (const key of optionalArrays) {
    if (backup[key] !== undefined && !Array.isArray(backup[key])) {
      return {ok: false, error: `Invalid backup section "${key}": expected an array.`};
    }
  }

  if (Array.isArray(backup.upload_files)) {
    for (const f of backup.upload_files as Array<Record<string, unknown>>) {
      if (!f || typeof f !== 'object') {
        return {ok: false, error: 'Invalid entry in upload_files.'};
      }
      const safePath = resolveUploadPathSafe(String(f.stored_name || ''), uploadsDir);
      if (!safePath) {
        return {ok: false, error: `Unsafe upload filename in backup: ${String(f.stored_name || '')}`};
      }
      const rawB64 = String(f.content_base64 || '');
      if (rawB64) {
        const buf = Buffer.from(rawB64, 'base64');
        if (buf.length > MAX_UPLOAD_BYTES) {
          return {ok: false, error: `Upload file exceeds size limit: ${String(f.stored_name)}`};
        }
      }
    }
  }

  return {ok: true, normalized: backup};
}

export function restoreBackupTransaction(
  db: DatabaseSync,
  rawBackup: unknown,
  mode: 'merge' | 'overwrite',
  uploadsDir: string = UPLOADS_DIR,
): {
  counts: {
    customers: number;
    quotations: number;
    agreements: number;
    projects: number;
    site_visits: number;
    followups: number;
    documents: number;
    workers: number;
    ref_counters: number;
    upload_files: number;
    knowledge_documents?: number;
  };
  migratedFrom?: string;
} {
  const checked = validateBackupPayload(rawBackup, uploadsDir);
  if (checked.ok === false) {
    throw new Error(checked.error);
  }
  const backup = checked.normalized;
  const now = nowIso();
  const dhakaToday = getDhakaDateStr();

  const customers = (backup.customers || []) as Array<Record<string, unknown>>;
  const projects = (backup.projects || []) as Array<Record<string, unknown>>;
  const quotations = (backup.quotations || []) as Array<Record<string, unknown>>;
  const quotationVersions = (backup.quotation_versions || []) as Array<Record<string, unknown>>;
  const agreements = (backup.agreements || []) as Array<Record<string, unknown>>;
  const agreementVersions = (backup.agreement_versions || []) as Array<Record<string, unknown>>;
  const siteVisits = (backup.site_visits || []) as Array<Record<string, unknown>>;
  const followups = (backup.followups || []) as Array<Record<string, unknown>>;
  const documents = (backup.documents || []) as Array<Record<string, unknown>>;
  const uploadFiles = (backup.upload_files || []) as Array<Record<string, unknown>>;
  const appSettings = (backup.app_settings || []) as Array<Record<string, unknown>>;
  const workerCategories = (backup.worker_categories || []) as Array<Record<string, unknown>>;
  const workers = (backup.workers || []) as Array<Record<string, unknown>>;
  const workerCatLinks = (backup.worker_category_links || []) as Array<Record<string, unknown>>;
  const workerSkills = (backup.worker_skills || []) as Array<Record<string, unknown>>;
  const workerAssignments = (backup.worker_project_assignments || []) as Array<
    Record<string, unknown>
  >;
  const workerNotes = (backup.worker_notes || []) as Array<Record<string, unknown>>;
  const workerDocuments = (backup.worker_documents || []) as Array<Record<string, unknown>>;
  const refCounters = (backup.ref_counters || []) as Array<Record<string, unknown>>;
  const knowledgeDocs = (backup.knowledge_documents || []) as Array<Record<string, unknown>>;
  const knowledgePages = (backup.knowledge_pages || []) as Array<Record<string, unknown>>;
  const knowledgeChunks = (backup.knowledge_chunks || []) as Array<Record<string, unknown>>;

  // Stage binary files first only after DB commit; validate & decode buffers ahead of TX
  const decodedUploads: Array<{targetPath: string; buffer: Buffer}> = [];
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, {recursive: true});
  }
  for (const uf of uploadFiles) {
    const safePath = resolveUploadPathSafe(String(uf.stored_name || ''), uploadsDir);
    const b64 = String(uf.content_base64 || '');
    if (safePath && b64) {
      const buf = Buffer.from(b64, 'base64');
      if (buf.length > 0 && buf.length <= MAX_UPLOAD_BYTES) {
        decodedUploads.push({targetPath: safePath, buffer: buf});
      }
    }
  }

  db.exec('BEGIN IMMEDIATE;');
  try {
    if (mode === 'overwrite') {
      db.exec(`
        DELETE FROM worker_documents;
        DELETE FROM worker_notes;
        DELETE FROM worker_project_assignments;
        DELETE FROM worker_skills;
        DELETE FROM worker_category_links;
        DELETE FROM workers;
        DELETE FROM worker_categories;
        DELETE FROM knowledge_chunks;
        DELETE FROM knowledge_pages;
        DELETE FROM knowledge_documents;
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
      // Always guarantee the 14 default worker categories exist even if restoring an older pre-worker backup
      seedDefaultWorkerCategories(db, now);
    }

    const upsertCustomer = db.prepare(
      `INSERT INTO customers (id, name, designation, attention, phone, alt_phone, nid, father_name, address, area_name, project_name, area_code, customer_type, status, priority, notes, last_activity_at, archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name, designation=excluded.designation, attention=excluded.attention,
         phone=excluded.phone, alt_phone=excluded.alt_phone, nid=excluded.nid,
         father_name=excluded.father_name, address=excluded.address, area_name=excluded.area_name,
         project_name=excluded.project_name, area_code=excluded.area_code,
         customer_type=excluded.customer_type, status=excluded.status, priority=excluded.priority,
         notes=excluded.notes, last_activity_at=excluded.last_activity_at,
         archived=excluded.archived, updated_at=excluded.updated_at`,
    );
    for (const c of customers) {
      upsertCustomer.run(
        c.id as string,
        c.name as string,
        String(c.designation || ''),
        String(c.attention || ''),
        String(c.phone || ''),
        String(c.alt_phone || ''),
        String(c.nid || ''),
        String(c.father_name || ''),
        String(c.address || ''),
        String(c.area_name || ''),
        String(c.project_name || ''),
        String(c.area_code || ''),
        String(c.customer_type || 'Individual'),
        String(c.status || 'Active'),
        String(c.priority || 'Normal'),
        String(c.notes || ''),
        String(c.last_activity_at || c.updated_at || now),
        Number(Boolean(c.archived)),
        String(c.created_at || now),
        String(c.updated_at || now),
      );
    }

    const upsertProject = db.prepare(
      `INSERT INTO projects (id, customer_id, name, address, area_name, area_code, property_type, status, notes, archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         customer_id=excluded.customer_id, name=excluded.name, address=excluded.address,
         area_name=excluded.area_name, area_code=excluded.area_code,
         property_type=excluded.property_type, status=excluded.status, notes=excluded.notes,
         archived=excluded.archived, updated_at=excluded.updated_at`,
    );
    for (const p of projects) {
      upsertProject.run(
        p.id as string,
        p.customer_id ? String(p.customer_id) : null,
        String(p.name || 'Project'),
        String(p.address || ''),
        String(p.area_name || ''),
        String(p.area_code || ''),
        String(p.property_type || ''),
        String(p.status || 'Active'),
        String(p.notes || ''),
        Number(Boolean(p.archived)),
        String(p.created_at || now),
        String(p.updated_at || now),
      );
    }

    // Restore worker categories BEFORE workers & assignments/links so FKs are satisfied
    const upsertWorkerCat = db.prepare(
      `INSERT INTO worker_categories (id, name, sort_order, is_default, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name, sort_order=excluded.sort_order,
         is_default=excluded.is_default, updated_at=excluded.updated_at`,
    );
    for (const wc of workerCategories) {
      const catId = String(wc.id || '');
      const catName = String(wc.name || '').trim();
      if (!catId || !catName) continue;
      const conflictByName = db
        .prepare(`SELECT id FROM worker_categories WHERE lower(name) = lower(?) AND id != ?`)
        .get(catName, catId) as {id: string} | undefined;
      if (conflictByName) {
        db.prepare(`UPDATE worker_categories SET sort_order = ?, updated_at = ? WHERE id = ?`).run(
          Number(wc.sort_order || 100),
          String(wc.updated_at || now),
          conflictByName.id,
        );
        continue;
      }
      upsertWorkerCat.run(
        catId,
        catName,
        Number(wc.sort_order || 100),
        Number(Boolean(wc.is_default)),
        String(wc.created_at || now),
        String(wc.updated_at || now),
      );
    }

    const upsertWorker = db.prepare(
      `INSERT INTO workers
       (id, full_name, primary_phone, normalized_primary_phone, alt_phone, normalized_alt_phone, whatsapp_number,
        primary_category_id, primary_category_name, photo_data_url, address, working_area, years_experience,
        specialization, daily_rate, contract_rate, availability_status, personal_notes, emergency_contact,
        linked_customer_id, is_favorite, import_source, owner_uid, last_contacted_at, last_viewed_at,
        saved_to_phone_at, archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         full_name=excluded.full_name, primary_phone=excluded.primary_phone,
         normalized_primary_phone=excluded.normalized_primary_phone, alt_phone=excluded.alt_phone,
         normalized_alt_phone=excluded.normalized_alt_phone, whatsapp_number=excluded.whatsapp_number,
         primary_category_id=excluded.primary_category_id, primary_category_name=excluded.primary_category_name,
         photo_data_url=excluded.photo_data_url, address=excluded.address, working_area=excluded.working_area,
         years_experience=excluded.years_experience, specialization=excluded.specialization,
         daily_rate=excluded.daily_rate, contract_rate=excluded.contract_rate,
         availability_status=excluded.availability_status, personal_notes=excluded.personal_notes,
         emergency_contact=excluded.emergency_contact, linked_customer_id=excluded.linked_customer_id,
         is_favorite=excluded.is_favorite, import_source=excluded.import_source,
         owner_uid=excluded.owner_uid, last_contacted_at=excluded.last_contacted_at,
         last_viewed_at=excluded.last_viewed_at, saved_to_phone_at=excluded.saved_to_phone_at,
         archived=excluded.archived, updated_at=excluded.updated_at`,
    );
    for (const w of workers) {
      upsertWorker.run(
        String(w.id),
        String(w.full_name || 'Worker'),
        String(w.primary_phone || ''),
        String(w.normalized_primary_phone || normalizeBdMobile(String(w.primary_phone || ''))),
        String(w.alt_phone || ''),
        String(w.normalized_alt_phone || normalizeBdMobile(String(w.alt_phone || ''))),
        String(w.whatsapp_number || ''),
        w.primary_category_id ? String(w.primary_category_id) : null,
        String(w.primary_category_name || 'Other Worker'),
        String(w.photo_data_url || ''),
        String(w.address || ''),
        String(w.working_area || ''),
        w.years_experience != null ? Number(w.years_experience) : null,
        String(w.specialization || ''),
        String(w.daily_rate || ''),
        String(w.contract_rate || ''),
        String(w.availability_status || 'Available'),
        String(w.personal_notes || ''),
        String(w.emergency_contact || ''),
        w.linked_customer_id ? String(w.linked_customer_id) : null,
        Number(Boolean(w.is_favorite)),
        String(w.import_source || 'manual'),
        String(w.owner_uid || ''),
        String(w.last_contacted_at || ''),
        String(w.last_viewed_at || ''),
        String(w.saved_to_phone_at || ''),
        Number(Boolean(w.archived)),
        String(w.created_at || now),
        String(w.updated_at || now),
      );
    }

    const upsertVisit = db.prepare(
      `INSERT INTO site_visits (id, customer_id, project_id, worker_id, ref_number, visit_date, site_address, purpose, inspector, category, observations, measurements, surface_conditions, recommendations, required_materials, next_action, followup_date, summary_report, detailed_report, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         customer_id=excluded.customer_id, project_id=excluded.project_id, worker_id=excluded.worker_id,
         ref_number=excluded.ref_number, visit_date=excluded.visit_date, site_address=excluded.site_address,
         purpose=excluded.purpose, inspector=excluded.inspector, category=excluded.category,
         observations=excluded.observations, measurements=excluded.measurements,
         surface_conditions=excluded.surface_conditions, recommendations=excluded.recommendations,
         required_materials=excluded.required_materials, next_action=excluded.next_action,
         followup_date=excluded.followup_date, summary_report=excluded.summary_report,
         detailed_report=excluded.detailed_report, status=excluded.status, updated_at=excluded.updated_at`,
    );
    for (const sv of siteVisits) {
      upsertVisit.run(
        String(sv.id),
        sv.customer_id ? String(sv.customer_id) : null,
        sv.project_id ? String(sv.project_id) : null,
        sv.worker_id ? String(sv.worker_id) : null,
        String(sv.ref_number),
        String(sv.visit_date || dhakaToday),
        String(sv.site_address || ''),
        String(sv.purpose || ''),
        String(sv.inspector || ''),
        String(sv.category || ''),
        String(sv.observations || ''),
        String(sv.measurements || ''),
        String(sv.surface_conditions || ''),
        String(sv.recommendations || ''),
        String(sv.required_materials || ''),
        String(sv.next_action || ''),
        String(sv.followup_date || ''),
        String(sv.summary_report || ''),
        String(sv.detailed_report || ''),
        String(sv.status || 'Completed'),
        String(sv.created_at || now),
        String(sv.updated_at || now),
      );
    }

    const upsertQuotation = db.prepare(
      `INSERT INTO quotations (id, ref_number, quotation_no, customer_id, project_id, site_visit_id, client_name, phone, project_name, quote_date, status, language, length_mode, format_pref, followup_date, next_action, archived, current_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         ref_number=excluded.ref_number, quotation_no=excluded.quotation_no,
         customer_id=excluded.customer_id, project_id=excluded.project_id,
         site_visit_id=excluded.site_visit_id, client_name=excluded.client_name,
         phone=excluded.phone, project_name=excluded.project_name, quote_date=excluded.quote_date,
         status=excluded.status, language=excluded.language, length_mode=excluded.length_mode,
         format_pref=excluded.format_pref, followup_date=excluded.followup_date,
         next_action=excluded.next_action, archived=excluded.archived,
         current_version=excluded.current_version, updated_at=excluded.updated_at`,
    );
    for (const q of quotations) {
      upsertQuotation.run(
        String(q.id),
        String(q.ref_number),
        String(q.quotation_no),
        q.customer_id ? String(q.customer_id) : null,
        q.project_id ? String(q.project_id) : null,
        q.site_visit_id ? String(q.site_visit_id) : null,
        String(q.client_name || ''),
        String(q.phone || ''),
        String(q.project_name || ''),
        String(q.quote_date || dhakaToday),
        String(q.status || 'Draft'),
        String(q.language || 'English'),
        String(q.length_mode || 'Full'),
        String(q.format_pref || 'Both'),
        String(q.followup_date || ''),
        String(q.next_action || ''),
        Number(Boolean(q.archived)),
        Number(q.current_version || 1),
        String(q.created_at || now),
        String(q.updated_at || now),
      );
    }

    const upsertQVer = db.prepare(
      `INSERT INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, settings_snapshot_json, version_note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         quotation_id=excluded.quotation_id, version_number=excluded.version_number,
         ref_number=excluded.ref_number, quotation_no=excluded.quotation_no,
         quote_date=excluded.quote_date, status=excluded.status, language=excluded.language,
         length_mode=excluded.length_mode, format_pref=excluded.format_pref,
         answers_json=excluded.answers_json, boq_rows_json=excluded.boq_rows_json,
         extra_config_json=excluded.extra_config_json,
         settings_snapshot_json=excluded.settings_snapshot_json,
         version_note=excluded.version_note`,
    );
    for (const v of quotationVersions) {
      upsertQVer.run(
        String(v.id),
        String(v.quotation_id),
        Number(v.version_number),
        String(v.ref_number),
        String(v.quotation_no),
        String(v.quote_date || dhakaToday),
        String(v.status || 'Draft'),
        String(v.language || 'English'),
        String(v.length_mode || 'Full'),
        String(v.format_pref || 'Both'),
        typeof v.answers_json === 'string' ? v.answers_json : JSON.stringify(v.answers || {}),
        typeof v.boq_rows_json === 'string' ? v.boq_rows_json : JSON.stringify(v.boq_rows || []),
        typeof v.extra_config_json === 'string'
          ? v.extra_config_json
          : JSON.stringify(v.extra_config || {}),
        typeof v.settings_snapshot_json === 'string'
          ? v.settings_snapshot_json
          : JSON.stringify(v.settings_snapshot || {}),
        String(v.version_note || ''),
        String(v.created_at || now),
      );
    }

    const upsertAgreement = db.prepare(
      `INSERT INTO agreements (id, ref_number, agreement_category, quotation_id, quotation_ref, quotation_version, customer_id, project_id, worker_id, client_name, phone, project_name, painter_name, painter_phone, work_type, agreement_date, status, language, page_setup, archived, current_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         ref_number=excluded.ref_number, agreement_category=excluded.agreement_category,
         quotation_id=excluded.quotation_id, quotation_ref=excluded.quotation_ref,
         quotation_version=excluded.quotation_version, customer_id=excluded.customer_id,
         project_id=excluded.project_id, worker_id=excluded.worker_id,
         client_name=excluded.client_name, phone=excluded.phone, project_name=excluded.project_name,
         painter_name=excluded.painter_name, painter_phone=excluded.painter_phone,
         work_type=excluded.work_type, agreement_date=excluded.agreement_date,
         status=excluded.status, language=excluded.language, page_setup=excluded.page_setup,
         archived=excluded.archived, current_version=excluded.current_version,
         updated_at=excluded.updated_at`,
    );
    for (const a of agreements) {
      upsertAgreement.run(
        String(a.id),
        String(a.ref_number),
        String(a.agreement_category || 'customer'),
        a.quotation_id ? String(a.quotation_id) : null,
        String(a.quotation_ref || ''),
        a.quotation_version != null ? Number(a.quotation_version) : null,
        a.customer_id ? String(a.customer_id) : null,
        a.project_id ? String(a.project_id) : null,
        a.worker_id ? String(a.worker_id) : null,
        String(a.client_name || ''),
        String(a.phone || ''),
        String(a.project_name || ''),
        String(a.painter_name || ''),
        String(a.painter_phone || ''),
        String(a.work_type || ''),
        String(a.agreement_date || dhakaToday),
        String(a.status || 'Draft'),
        String(a.language || 'Bangla'),
        String(a.page_setup || 'stamp_paper'),
        Number(Boolean(a.archived)),
        Number(a.current_version || 1),
        String(a.created_at || now),
        String(a.updated_at || now),
      );
    }

    const upsertAVer = db.prepare(
      `INSERT INTO agreement_versions (id, agreement_id, version_number, ref_number, agreement_date, status, language, page_setup, data_json, clauses_json, settings_snapshot_json, version_note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         agreement_id=excluded.agreement_id, version_number=excluded.version_number,
         ref_number=excluded.ref_number, agreement_date=excluded.agreement_date,
         status=excluded.status, language=excluded.language, page_setup=excluded.page_setup,
         data_json=excluded.data_json, clauses_json=excluded.clauses_json,
         settings_snapshot_json=excluded.settings_snapshot_json,
         version_note=excluded.version_note`,
    );
    for (const v of agreementVersions) {
      upsertAVer.run(
        String(v.id),
        String(v.agreement_id),
        Number(v.version_number),
        String(v.ref_number),
        String(v.agreement_date || dhakaToday),
        String(v.status || 'Draft'),
        String(v.language || 'Bangla'),
        String(v.page_setup || 'stamp_paper'),
        typeof v.data_json === 'string' ? v.data_json : JSON.stringify(v.data || {}),
        typeof v.clauses_json === 'string' ? v.clauses_json : JSON.stringify(v.clauses || []),
        typeof v.settings_snapshot_json === 'string'
          ? v.settings_snapshot_json
          : JSON.stringify(v.settings_snapshot || {}),
        String(v.version_note || ''),
        String(v.created_at || now),
      );
    }

    const upsertFollowup = db.prepare(
      `INSERT INTO followups (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         customer_id=excluded.customer_id, project_id=excluded.project_id,
         site_visit_id=excluded.site_visit_id, quotation_id=excluded.quotation_id,
         agreement_id=excluded.agreement_id, title=excluded.title, due_date=excluded.due_date,
         priority=excluded.priority, purpose=excluded.purpose, notes=excluded.notes,
         next_action=excluded.next_action, status=excluded.status,
         completed_at=excluded.completed_at, updated_at=excluded.updated_at`,
    );
    for (const f of followups) {
      upsertFollowup.run(
        String(f.id),
        f.customer_id ? String(f.customer_id) : null,
        f.project_id ? String(f.project_id) : null,
        f.site_visit_id ? String(f.site_visit_id) : null,
        f.quotation_id ? String(f.quotation_id) : null,
        f.agreement_id ? String(f.agreement_id) : null,
        String(f.title || 'Follow-up'),
        String(f.due_date || dhakaToday),
        String(f.priority || 'Normal'),
        String(f.purpose || ''),
        String(f.notes || ''),
        String(f.next_action || ''),
        String(f.status || 'Pending'),
        String(f.completed_at || ''),
        String(f.created_at || now),
        String(f.updated_at || now),
      );
    }

    const upsertDoc = db.prepare(
      `INSERT INTO documents (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, worker_id, category, title, file_name, stored_name, mime_type, file_size, caption, notes, archived, is_protected, storage_backend, r2_key, sha256, upload_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         customer_id=excluded.customer_id, project_id=excluded.project_id,
         site_visit_id=excluded.site_visit_id, quotation_id=excluded.quotation_id,
         agreement_id=excluded.agreement_id, worker_id=excluded.worker_id,
         category=excluded.category, title=excluded.title, file_name=excluded.file_name,
         stored_name=excluded.stored_name, mime_type=excluded.mime_type,
         file_size=excluded.file_size, caption=excluded.caption, notes=excluded.notes,
         archived=excluded.archived, is_protected=excluded.is_protected,
         storage_backend=excluded.storage_backend, r2_key=excluded.r2_key,
         sha256=excluded.sha256, upload_status=excluded.upload_status,
         updated_at=excluded.updated_at`,
    );
    for (const d of documents) {
      upsertDoc.run(
        String(d.id),
        d.customer_id ? String(d.customer_id) : null,
        d.project_id ? String(d.project_id) : null,
        d.site_visit_id ? String(d.site_visit_id) : null,
        d.quotation_id ? String(d.quotation_id) : null,
        d.agreement_id ? String(d.agreement_id) : null,
        d.worker_id ? String(d.worker_id) : null,
        String(d.category || 'General'),
        String(d.title || d.file_name || 'Document'),
        String(d.file_name || 'document'),
        String(d.stored_name || d.id),
        String(d.mime_type || 'application/octet-stream'),
        Number(d.file_size || 0),
        String(d.caption || ''),
        String(d.notes || ''),
        Number(Boolean(d.archived)),
        Number(Boolean(d.is_protected)),
        'local',
        String(d.r2_key || ''),
        String(d.sha256 || ''),
        String(d.upload_status || 'committed'),
        String(d.created_at || now),
        String(d.updated_at || now),
      );
    }

    const upsertSetting = db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`,
    );
    for (const s of appSettings) {
      upsertSetting.run(String(s.key), String(s.value_json), String(s.updated_at || now));
    }

    const upsertWCatLink = db.prepare(
      `INSERT INTO worker_category_links (worker_id, category_id, is_primary)
       VALUES (?, ?, ?)
       ON CONFLICT(worker_id, category_id) DO UPDATE SET is_primary=excluded.is_primary`,
    );
    for (const l of workerCatLinks) {
      upsertWCatLink.run(String(l.worker_id), String(l.category_id), Number(Boolean(l.is_primary)));
    }

    const upsertWSkill = db.prepare(
      `INSERT INTO worker_skills (id, worker_id, skill_name)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET worker_id=excluded.worker_id, skill_name=excluded.skill_name`,
    );
    for (const sk of workerSkills) {
      upsertWSkill.run(String(sk.id || makeId('wsk')), String(sk.worker_id), String(sk.skill_name));
    }

    const upsertWAssign = db.prepare(
      `INSERT INTO worker_project_assignments
       (id, worker_id, project_id, site_visit_id, agreement_id, role_title, work_status, start_date,
        end_date, daily_rate_agreed, attendance_days, total_paid, payment_status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         worker_id=excluded.worker_id, project_id=excluded.project_id,
         site_visit_id=excluded.site_visit_id, agreement_id=excluded.agreement_id,
         role_title=excluded.role_title, work_status=excluded.work_status,
         start_date=excluded.start_date, end_date=excluded.end_date,
         daily_rate_agreed=excluded.daily_rate_agreed, attendance_days=excluded.attendance_days,
         total_paid=excluded.total_paid, payment_status=excluded.payment_status,
         notes=excluded.notes, updated_at=excluded.updated_at`,
    );
    for (const a of workerAssignments) {
      upsertWAssign.run(
        String(a.id),
        String(a.worker_id),
        a.project_id ? String(a.project_id) : null,
        a.site_visit_id ? String(a.site_visit_id) : null,
        a.agreement_id ? String(a.agreement_id) : null,
        String(a.role_title || ''),
        String(a.work_status || 'Assigned'),
        String(a.start_date || ''),
        String(a.end_date || ''),
        String(a.daily_rate_agreed || ''),
        Number(a.attendance_days || 0),
        String(a.total_paid || ''),
        String(a.payment_status || 'Pending'),
        String(a.notes || ''),
        String(a.created_at || now),
        String(a.updated_at || now),
      );
    }

    const upsertWNote = db.prepare(
      `INSERT INTO worker_notes (id, worker_id, note_text, note_type, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET worker_id=excluded.worker_id, note_text=excluded.note_text, note_type=excluded.note_type`,
    );
    for (const n of workerNotes) {
      upsertWNote.run(
        String(n.id),
        String(n.worker_id),
        String(n.note_text || ''),
        String(n.note_type || 'General'),
        String(n.created_at || now),
      );
    }

    const upsertWDoc = db.prepare(
      `INSERT INTO worker_documents (worker_id, document_id, created_at)
       VALUES (?, ?, ?)
       ON CONFLICT(worker_id, document_id) DO UPDATE SET created_at=excluded.created_at`,
    );
    for (const wd of workerDocuments) {
      upsertWDoc.run(String(wd.worker_id), String(wd.document_id), String(wd.created_at || now));
    }

    const upsertCounter = db.prepare(
      `INSERT INTO ref_counters (counter_key, last_serial)
       VALUES (?, ?)
       ON CONFLICT(counter_key) DO UPDATE SET last_serial = MAX(ref_counters.last_serial, excluded.last_serial)`,
    );
    for (const rc of refCounters) {
      const ck = String(rc.counter_key || '').trim();
      const ls = Number(rc.last_serial || 0);
      if (ck && Number.isFinite(ls)) {
        upsertCounter.run(ck, ls);
      }
    }

    const upsertKDoc = db.prepare(
      `INSERT INTO knowledge_documents
       (id, slug, document_id, title_bn, title_en, category, document_type, language, status,
        source_file_name, source_sha256, page_count, extracted_pages_count, failed_pages_count,
        extraction_log_json, tags_json, is_protected, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         slug=excluded.slug, document_id=excluded.document_id, title_bn=excluded.title_bn,
         title_en=excluded.title_en, category=excluded.category, document_type=excluded.document_type,
         language=excluded.language, status=excluded.status, source_file_name=excluded.source_file_name,
         source_sha256=excluded.source_sha256, page_count=excluded.page_count,
         extracted_pages_count=excluded.extracted_pages_count, failed_pages_count=excluded.failed_pages_count,
         extraction_log_json=excluded.extraction_log_json, tags_json=excluded.tags_json,
         is_protected=excluded.is_protected, created_by=excluded.created_by, updated_at=excluded.updated_at`,
    );
    for (const kd of knowledgeDocs) {
      upsertKDoc.run(
        String(kd.id),
        String(kd.slug),
        kd.document_id ? String(kd.document_id) : null,
        String(kd.title_bn || ''),
        String(kd.title_en || ''),
        String(kd.category || 'Surface Preparation & Wall Finishing'),
        String(kd.document_type || 'Technical Guide'),
        String(kd.language || 'Bengali / English'),
        String(kd.status || 'draft'),
        String(kd.source_file_name || ''),
        String(kd.source_sha256 || ''),
        Number(kd.page_count || 0),
        Number(kd.extracted_pages_count || 0),
        Number(kd.failed_pages_count || 0),
        typeof kd.extraction_log_json === 'string' ? kd.extraction_log_json : JSON.stringify(kd.extraction_log_json || []),
        typeof kd.tags_json === 'string' ? kd.tags_json : JSON.stringify(kd.tags_json || []),
        Number(Boolean(kd.is_protected)),
        String(kd.created_by || ''),
        String(kd.created_at || now),
        String(kd.updated_at || now),
      );
    }

    const upsertKPage = db.prepare(
      `INSERT INTO knowledge_pages
       (id, knowledge_doc_id, page_number, section_heading, raw_text, normalized_text, keywords_text,
        char_count, extraction_status, error_message, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         knowledge_doc_id=excluded.knowledge_doc_id, page_number=excluded.page_number,
         section_heading=excluded.section_heading, raw_text=excluded.raw_text,
         normalized_text=excluded.normalized_text, keywords_text=excluded.keywords_text,
         char_count=excluded.char_count, extraction_status=excluded.extraction_status,
         error_message=excluded.error_message, updated_at=excluded.updated_at`,
    );
    for (const kp of knowledgePages) {
      upsertKPage.run(
        String(kp.id),
        String(kp.knowledge_doc_id),
        Number(kp.page_number || 1),
        String(kp.section_heading || ''),
        String(kp.raw_text || ''),
        String(kp.normalized_text || ''),
        String(kp.keywords_text || ''),
        Number(kp.char_count || 0),
        String(kp.extraction_status || 'extracted'),
        String(kp.error_message || ''),
        String(kp.created_at || now),
        String(kp.updated_at || now),
      );
    }

    const upsertKChunk = db.prepare(
      `INSERT INTO knowledge_chunks
       (id, knowledge_doc_id, page_number, chunk_index, section_heading, chunk_text, normalized_text, char_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         knowledge_doc_id=excluded.knowledge_doc_id, page_number=excluded.page_number,
         chunk_index=excluded.chunk_index, section_heading=excluded.section_heading,
         chunk_text=excluded.chunk_text, normalized_text=excluded.normalized_text,
         char_count=excluded.char_count`,
    );
    for (const kc of knowledgeChunks) {
      upsertKChunk.run(
        String(kc.id),
        String(kc.knowledge_doc_id),
        Number(kc.page_number || 1),
        Number(kc.chunk_index || 0),
        String(kc.section_heading || ''),
        String(kc.chunk_text || ''),
        String(kc.normalized_text || ''),
        Number(kc.char_count || 0),
        String(kc.created_at || now),
      );
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  for (const uf of decodedUploads) {
    fs.writeFileSync(uf.targetPath, uf.buffer);
  }

  if (mode === 'overwrite' && fs.existsSync(uploadsDir)) {
    const keepNames = new Set(documents.map((d) => String(d.stored_name || '')));
    for (const entry of fs.readdirSync(uploadsDir)) {
      if (!keepNames.has(entry)) {
        const orphanPath = resolveUploadPathSafe(entry, uploadsDir);
        if (orphanPath && fs.existsSync(orphanPath)) {
          try {
            fs.unlinkSync(orphanPath);
          } catch {
            // Non-fatal post-commit cleanup
          }
        }
      }
    }
  }

  return {
    counts: {
      customers: customers.length,
      quotations: quotations.length,
      agreements: agreements.length,
      projects: projects.length,
      site_visits: siteVisits.length,
      followups: followups.length,
      documents: documents.length,
      workers: workers.length,
      ref_counters: refCounters.length,
      upload_files: decodedUploads.length,
      knowledge_documents: knowledgeDocs.length,
    },
    migratedFrom:
      typeof backup.migratedFromApp === 'string' ? backup.migratedFromApp : undefined,
  };
}
