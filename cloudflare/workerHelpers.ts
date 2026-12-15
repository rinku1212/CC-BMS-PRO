// D1 & R2 helper abstractions for Cloudflare Worker parity

import {
  DEFAULT_WORKER_CATEGORIES,
  getCounterKey,
  getDhakaDateStr,
  makeId,
  normalizeBdMobile,
  parseJsonSafe,
  parseTrailingSerialForYymmdd,
  toRefYymmdd,
  type RefKind,
} from '../shared/businessCore.ts';

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<{results: T[]}>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{success: boolean; meta?: {changes?: number}}>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch?<T = unknown>(statements: D1PreparedStatement[]): Promise<Array<{results?: T[]; success: boolean}>>;
}

export interface R2ObjectBody {
  arrayBuffer(): Promise<ArrayBuffer>;
  size: number;
  httpMetadata?: {contentType?: string};
  customMetadata?: Record<string, string>;
  body: ReadableStream<Uint8Array>;
}

export interface R2ObjectHead {
  key: string;
  size: number;
  etag?: string;
  httpMetadata?: {contentType?: string};
  customMetadata?: Record<string, string>;
}

export interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string | ReadableStream<Uint8Array>,
    options?: {httpMetadata?: {contentType?: string}; customMetadata?: Record<string, string>},
  ): Promise<R2ObjectHead | null>;
  get(key: string): Promise<R2ObjectBody | null>;
  head(key: string): Promise<R2ObjectHead | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: {prefix?: string; cursor?: string; limit?: number}): Promise<{
    objects: Array<{key: string; size: number}>;
    truncated: boolean;
    cursor?: string;
  }>;
}

export interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export async function touchCustomerActivityD1(
  db: D1Database,
  customerId: string | null | undefined,
): Promise<void> {
  if (!customerId) return;
  const now = nowIso();
  await db
    .prepare(`UPDATE customers SET last_activity_at = ?, updated_at = ? WHERE id = ?`)
    .bind(now, now, customerId)
    .run();
}

export async function commitRefCounterD1(
  db: D1Database,
  params: {kind: RefKind; refNumber: string; quotationNo?: string; dateStr?: string},
): Promise<void> {
  const yymmdd = toRefYymmdd(params.dateStr);
  const counterKey = getCounterKey(params.kind, yymmdd);
  const s1 = parseTrailingSerialForYymmdd(params.refNumber, yymmdd);
  const s2 = params.quotationNo ? parseTrailingSerialForYymmdd(params.quotationNo, yymmdd) : 0;
  const serial = Math.max(s1, s2);
  if (serial <= 0) return;

  await db
    .prepare(
      `INSERT INTO ref_counters (counter_key, last_serial) VALUES (?, ?)
       ON CONFLICT(counter_key) DO UPDATE SET last_serial = MAX(ref_counters.last_serial, excluded.last_serial)`,
    )
    .bind(counterKey, serial)
    .run();
}

export async function readDocSettingsSnapshotD1(
  db: D1Database,
  explicitSnapshot?: unknown,
): Promise<string> {
  if (explicitSnapshot && typeof explicitSnapshot === 'object' && !Array.isArray(explicitSnapshot)) {
    return JSON.stringify(explicitSnapshot);
  }
  const row = await db
    .prepare(`SELECT value_json FROM app_settings WHERE key = 'doc_settings'`)
    .first<{value_json: string}>();
  if (row?.value_json) {
    const parsed = parseJsonSafe(row.value_json, null);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return JSON.stringify(parsed);
    }
  }
  return '{}';
}

export async function seedDefaultWorkerCategoriesD1(
  db: D1Database,
  timestamp = nowIso(),
): Promise<void> {
  for (const [id, name, sortOrder] of DEFAULT_WORKER_CATEGORIES) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO worker_categories (id, name, sort_order, is_default, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
      )
      .bind(id, name, sortOrder, timestamp, timestamp)
      .run();
  }
}

export async function hydrateWorkersD1(
  db: D1Database,
  rows: Array<Record<string, unknown>>,
): Promise<Array<Record<string, unknown>>> {
  if (!rows.length) return [];
  const ids = rows.map((r) => String(r.id));
  const placeholders = ids.map(() => '?').join(',');

  const catLinks = await db
    .prepare(
      `SELECT l.worker_id, l.category_id, l.is_primary, wc.name as category_name
       FROM worker_category_links l
       JOIN worker_categories wc ON wc.id = l.category_id
       WHERE l.worker_id IN (${placeholders})
       ORDER BY l.is_primary DESC, wc.sort_order ASC, wc.name ASC`,
    )
    .bind(...ids)
    .all<{worker_id: string; category_id: string; is_primary: number; category_name: string}>();

  const skillRows = await db
    .prepare(
      `SELECT worker_id, skill_name FROM worker_skills WHERE worker_id IN (${placeholders}) ORDER BY skill_name ASC`,
    )
    .bind(...ids)
    .all<{worker_id: string; skill_name: string}>();

  const catMap = new Map<string, {ids: string[]; names: string[]}>();
  for (const link of catLinks.results) {
    const entry = catMap.get(link.worker_id) || {ids: [], names: []};
    if (!entry.ids.includes(link.category_id)) {
      entry.ids.push(link.category_id);
      entry.names.push(link.category_name);
    }
    catMap.set(link.worker_id, entry);
  }

  const skillMap = new Map<string, string[]>();
  for (const sr of skillRows.results) {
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

export async function findWorkerDuplicateMatchesD1(
  db: D1Database,
  params: {primary_phone?: string; alt_phone?: string; excludeId?: string},
) {
  const normPrimary = normalizeBdMobile(params.primary_phone || '');
  const normAlt = normalizeBdMobile(params.alt_phone || '');
  if (!normPrimary && !normAlt) return [];

  const rawRows = await db
    .prepare(
      `SELECT w.*, c.name as linked_customer_name
       FROM workers w
       LEFT JOIN customers c ON c.id = w.linked_customer_id
       WHERE w.archived = 0
       ORDER BY w.updated_at DESC`,
    )
    .all<Record<string, unknown>>();
  const allWorkers = await hydrateWorkersD1(db, rawRows.results);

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

export async function syncWorkerCategoriesAndSkillsD1(
  db: D1Database,
  workerId: string,
  primaryCategoryId: string | null,
  categoryIdsInput: string[],
  skillsInput: string[],
): Promise<void> {
  const cleanCatIds = Array.from(
    new Set([primaryCategoryId, ...categoryIdsInput].filter((v): v is string => Boolean(v && v.trim()))),
  );
  await db.prepare(`DELETE FROM worker_category_links WHERE worker_id = ?`).bind(workerId).run();
  for (const cid of cleanCatIds) {
    const exists = await db
      .prepare(`SELECT id FROM worker_categories WHERE id = ?`)
      .bind(cid)
      .first();
    if (exists) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO worker_category_links (worker_id, category_id, is_primary) VALUES (?, ?, ?)`,
        )
        .bind(workerId, cid, cid === primaryCategoryId ? 1 : 0)
        .run();
    }
  }

  const cleanSkills = Array.from(
    new Set(
      skillsInput
        .map((s) => String(s || '').trim())
        .filter((s) => s.length > 0 && s.length <= 80),
    ),
  );
  await db.prepare(`DELETE FROM worker_skills WHERE worker_id = ?`).bind(workerId).run();
  for (const sk of cleanSkills) {
    await db
      .prepare(`INSERT OR IGNORE INTO worker_skills (id, worker_id, skill_name) VALUES (?, ?, ?)`)
      .bind(makeId('wsk'), workerId, sk)
      .run();
  }
}

export async function checkD1RateLimit(
  db: D1Database,
  bucketKey: string,
  max: number,
  windowMs: number,
  nowMs: number = Date.now(),
): Promise<{allowed: boolean; remaining: number; retryAfterSec: number}> {
  const nowStr = new Date(nowMs).toISOString();
  await db
    .prepare(
      `INSERT INTO app_rate_limits (bucket_key, window_start, hit_count, updated_at)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET
         hit_count = CASE
           WHEN (? - app_rate_limits.window_start) >= ? THEN 1
           ELSE app_rate_limits.hit_count + 1
         END,
         window_start = CASE
           WHEN (? - app_rate_limits.window_start) >= ? THEN ?
           ELSE app_rate_limits.window_start
         END,
         updated_at = excluded.updated_at`,
    )
    .bind(bucketKey, nowMs, nowStr, nowMs, windowMs, nowMs, windowMs, nowMs)
    .run();

  const row = await db
    .prepare(`SELECT window_start, hit_count FROM app_rate_limits WHERE bucket_key = ?`)
    .bind(bucketKey)
    .first<{window_start: number; hit_count: number}>();

  const hitCount = Number(row?.hit_count || 1);
  const windowStart = Number(row?.window_start || nowMs);
  const remaining = Math.max(0, max - hitCount);
  const retryAfterSec = Math.max(1, Math.ceil((windowStart + windowMs - nowMs) / 1000));
  return {
    allowed: hitCount <= max,
    remaining,
    retryAfterSec,
  };
}

export async function getNextRefCandidateD1(
  db: D1Database,
  params: {kind?: string; areaCode?: string; dateStr?: string},
) {
  const {computeNextRefFromRows, normalizeRefKind} = await import('../shared/businessCore.ts');
  const kind = normalizeRefKind(params.kind);
  const dateStr = String(params.dateStr || getDhakaDateStr()).trim() || getDhakaDateStr();
  const yymmdd = toRefYymmdd(dateStr);
  const counterKey = getCounterKey(kind, yymmdd);

  const counterRow = await db
    .prepare(`SELECT last_serial FROM ref_counters WHERE counter_key = ?`)
    .bind(counterKey)
    .first<{last_serial: number}>();
  const counterLastSerial = Number(counterRow?.last_serial || 0);

  let existingRefs: Array<{ref_number: string; quotation_no?: string}> = [];
  if (kind === 'site_visit') {
    const res = await db.prepare(`SELECT ref_number FROM site_visits`).all<{ref_number: string}>();
    existingRefs = res.results;
  } else if (kind === 'painter_agreement' || kind === 'agreement') {
    const res = await db.prepare(`SELECT ref_number FROM agreements`).all<{ref_number: string}>();
    existingRefs = res.results;
  } else {
    const res = await db
      .prepare(`SELECT ref_number, quotation_no FROM quotations`)
      .all<{ref_number: string; quotation_no: string}>();
    existingRefs = res.results;
  }

  return computeNextRefFromRows({
    kind,
    areaCode: params.areaCode,
    dateStr,
    counterLastSerial,
    existingRefs,
  });
}

export function buildR2DocKey(docId: string, safeFileName: string, dateStr = getDhakaDateStr()): string {
  const yymmdd = toRefYymmdd(dateStr);
  return `docs/${yymmdd}/${docId}_${safeFileName}`;
}
