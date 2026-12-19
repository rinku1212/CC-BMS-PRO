// Runtime-agnostic business rules, BD phone normalization, Dhaka reference helpers,
// upload & path traversal guards, customer matching, and backup validation/adaptation.
// Shared identically between Node/Express and Cloudflare Worker (D1 + R2).

import {getDhakaDateStr, toRefYymmdd} from '../src/lib/dhakaTime.ts';

export {getDhakaDateStr, toRefYymmdd};

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_STANDARD_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_LARGE_BODY_BYTES = 25 * 1024 * 1024;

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

export const ALLOWED_UPLOAD_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'text/csv',
  'application/json',
]);

export const INLINE_SAFE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

export const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.csv',
  '.txt',
  '.json',
]);

export function parseJsonSafe(raw: unknown, fallback: unknown): unknown {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function makeId(prefix: string): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes, (b) => b.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 7);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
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

export function isValidPhoneValue(raw: string): boolean {
  const ascii = String(raw || '').replace(/[০-৯]/g, (ch) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(ch)),
  );
  const digits = ascii.replace(/[^\d]/g, '');
  return digits.length >= 6 && digits.length <= 20;
}

export function sanitizeFileName(raw: string): string {
  const normalized = String(raw || 'file').replace(/\\/g, '/');
  const base = normalized.split('/').pop() || 'file';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '_');
  return cleaned.slice(0, 120) || 'document';
}

export function isSafeStoredName(storedName: string): boolean {
  const raw = String(storedName || '');
  if (
    !raw ||
    raw.includes('\0') ||
    raw.includes('/') ||
    raw.includes('\\') ||
    raw.includes('..') ||
    /%2e/i.test(raw) ||
    raw === '.' ||
    raw.startsWith('.')
  ) {
    return false;
  }
  return /^[a-zA-Z0-9._-]+$/.test(raw) && raw.length <= 180;
}

export function getLowerExtension(fileName: string): string {
  const clean = sanitizeFileName(fileName);
  const idx = clean.lastIndexOf('.');
  return idx > 0 ? clean.slice(idx).toLowerCase() : '';
}

export const EXTENSION_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.json': 'application/json',
};

export function resolveUploadMimeType(fileName: string, mimeType?: string): string {
  const ext = getLowerExtension(fileName);
  const rawMime = String(mimeType || '')
    .toLowerCase()
    .split(';')[0]
    .trim();

  if (!rawMime || rawMime === 'application/octet-stream' || rawMime === 'binary/octet-stream') {
    return EXTENSION_TO_MIME[ext] || 'application/octet-stream';
  }
  if (rawMime === 'application/x-pdf' && ext === '.pdf') {
    return 'application/pdf';
  }
  if ((rawMime === 'application/csv' || rawMime === 'text/x-csv' || rawMime === 'application/vnd.ms-excel') && ext === '.csv') {
    return 'text/csv';
  }
  return rawMime;
}

export function isAllowedUpload(fileName: string, mimeType: string): boolean {
  const ext = getLowerExtension(fileName);
  const mimeLower = resolveUploadMimeType(fileName, mimeType);
  if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
    return false;
  }
  if (mimeLower === 'image/svg+xml' || ext === '.svg' || ext === '.svgz') {
    return false;
  }
  if (['.html', '.htm', '.js', '.mjs', '.cjs', '.sh', '.exe', '.bat', '.php'].includes(ext)) {
    return false;
  }
  return ALLOWED_UPLOAD_MIMES.has(mimeLower);
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafePhotoDataUrl(raw: string): boolean {
  const val = String(raw || '').trim();
  if (!val) return true;
  if (val.length > 2 * 1024 * 1024) return false;
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val);
}

export type RefKind = 'quotation' | 'agreement' | 'painter_agreement' | 'site_visit';

export function parseTrailingSerialForYymmdd(ref: string, yymmdd: string): number {
  const clean = String(ref || '').trim();
  if (!clean) return 0;
  const idx = clean.indexOf(yymmdd);
  if (idx !== -1) {
    const rest = clean.slice(idx + yymmdd.length);
    const m = /^(\d+)/.exec(rest);
    if (m) return parseInt(m[1], 10) || 0;
  }
  const tail = /(\d{3,})$/.exec(clean);
  if (tail) {
    const num = parseInt(tail[1], 10) || 0;
    if (tail[1].length <= 4) return num;
  }
  return 0;
}

export function getCounterKey(kind: RefKind, yymmdd: string): string {
  return `${kind}:${yymmdd}`;
}

export function normalizeRefKind(kindRaw?: string): RefKind {
  return kindRaw === 'site_visit' ||
    kindRaw === 'agreement' ||
    kindRaw === 'painter_agreement'
    ? kindRaw
    : 'quotation';
}

export function computeNextRefFromRows(params: {
  kind?: string;
  areaCode?: string;
  dateStr?: string;
  counterLastSerial: number;
  existingRefs: Array<{ref_number: string; quotation_no?: string}>;
}): {
  kind: RefKind;
  ref_number: string;
  quotation_no?: string;
  serial: number;
  yymmdd: string;
  counter_key: string;
} {
  const kind = normalizeRefKind(params.kind);
  const areaCodeRaw =
    String(params.areaCode || 'cc')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '') || 'cc';
  const areaCode = areaCodeRaw.slice(0, 4);
  const dateStr = String(params.dateStr || getDhakaDateStr()).trim() || getDhakaDateStr();
  const yymmdd = toRefYymmdd(dateStr);
  const counter_key = getCounterKey(kind, yymmdd);
  let maxSerial = Number(params.counterLastSerial || 0);

  if (kind === 'site_visit') {
    const used = new Set(params.existingRefs.map((r) => r.ref_number));
    for (const r of params.existingRefs) {
      if (r.ref_number.includes(yymmdd)) {
        maxSerial = Math.max(maxSerial, parseTrailingSerialForYymmdd(r.ref_number, yymmdd));
      }
    }
    let seq = maxSerial + 1;
    let ref = `SV-${yymmdd}${String(seq).padStart(3, '0')}`;
    while (used.has(ref)) {
      seq += 1;
      ref = `SV-${yymmdd}${String(seq).padStart(3, '0')}`;
    }
    return {kind, ref_number: ref, serial: seq, yymmdd, counter_key};
  }

  if (kind === 'painter_agreement') {
    const used = new Set(params.existingRefs.map((r) => r.ref_number));
    for (const r of params.existingRefs) {
      if (r.ref_number.includes('CC/PNT/') && r.ref_number.includes(yymmdd)) {
        maxSerial = Math.max(maxSerial, parseTrailingSerialForYymmdd(r.ref_number, yymmdd));
      }
    }
    let seq = maxSerial + 1;
    let ref = `CC/PNT/${yymmdd}${String(seq).padStart(3, '0')}`;
    while (used.has(ref)) {
      seq += 1;
      ref = `CC/PNT/${yymmdd}${String(seq).padStart(3, '0')}`;
    }
    return {kind, ref_number: ref, serial: seq, yymmdd, counter_key};
  }

  if (kind === 'agreement') {
    const used = new Set(params.existingRefs.map((r) => r.ref_number));
    for (const r of params.existingRefs) {
      if (!r.ref_number.includes('CC/PNT/') && r.ref_number.includes(yymmdd)) {
        maxSerial = Math.max(maxSerial, parseTrailingSerialForYymmdd(r.ref_number, yymmdd));
      }
    }
    let seq = maxSerial + 1;
    let ref = `CC/AGR/${yymmdd}${String(seq).padStart(3, '0')}`;
    while (used.has(ref)) {
      seq += 1;
      ref = `CC/AGR/${yymmdd}${String(seq).padStart(3, '0')}`;
    }
    return {kind, ref_number: ref, serial: seq, yymmdd, counter_key};
  }

  const usedRefs = new Set(params.existingRefs.map((r) => r.ref_number));
  const usedQNos = new Set(
    params.existingRefs.map((r) => r.quotation_no).filter((v): v is string => Boolean(v)),
  );
  for (const r of params.existingRefs) {
    if (r.quotation_no && r.quotation_no.includes(yymmdd)) {
      maxSerial = Math.max(maxSerial, parseTrailingSerialForYymmdd(r.quotation_no, yymmdd));
    }
    if (r.ref_number.includes(yymmdd)) {
      maxSerial = Math.max(maxSerial, parseTrailingSerialForYymmdd(r.ref_number, yymmdd));
    }
  }
  let seq = maxSerial + 1;
  let refNumber = `${areaCode}-${yymmdd}${String(seq).padStart(3, '0')}`;
  let quotationNo = `CC/QTN/${yymmdd}${String(seq).padStart(3, '0')}`;
  while (usedRefs.has(refNumber) || usedQNos.has(quotationNo)) {
    seq += 1;
    refNumber = `${areaCode}-${yymmdd}${String(seq).padStart(3, '0')}`;
    quotationNo = `CC/QTN/${yymmdd}${String(seq).padStart(3, '0')}`;
  }
  return {
    kind,
    ref_number: refNumber,
    quotation_no: quotationNo,
    serial: seq,
    yymmdd,
    counter_key,
  };
}

export function matchCustomerFromCandidates(
  candidates: Array<Record<string, unknown>>,
  params: {name: string; phone?: string; address?: string},
): Record<string, unknown> | null {
  const nameLower = String(params.name || '').trim().toLowerCase();
  const normPhone = normalizeBdMobile(params.phone || '');
  const addrLower = String(params.address || '').trim().toLowerCase();
  if (!nameLower && !normPhone) return null;

  if (normPhone) {
    for (const c of candidates) {
      const cPhone = normalizeBdMobile(String(c.phone || ''));
      const cAlt = normalizeBdMobile(String(c.alt_phone || ''));
      if (cPhone === normPhone || cAlt === normPhone) {
        return c;
      }
    }
    return null;
  }

  if (nameLower && addrLower) {
    for (const c of candidates) {
      const cName = String(c.name || '').trim().toLowerCase();
      const cAddr = String(c.address || '').trim().toLowerCase();
      if (cName === nameLower && cAddr && cAddr === addrLower) {
        return c;
      }
    }
  }
  return null;
}

export function findCustomerDuplicateMatches(
  allCustomers: Array<Record<string, unknown>>,
  params: {name?: string; phone?: string; alt_phone?: string; address?: string; excludeId?: string},
): Array<{customer: Record<string, unknown>; reason: string}> {
  const normPhone = normalizeBdMobile(params.phone || '');
  const normAlt = normalizeBdMobile(params.alt_phone || '');
  const nameLower = String(params.name || '').trim().toLowerCase();
  const addressLower = String(params.address || '').trim().toLowerCase();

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

export function checkStatusTransitionAllowed(
  currentStatus: string,
  requestedStatus: string,
): {allowed: true} | {allowed: false; statusCode: number; error: string} {
  if (!['Draft', 'Final', 'Approved', 'Rejected'].includes(requestedStatus)) {
    return {allowed: false, statusCode: 400, error: 'Invalid status.'};
  }
  const isLocked = currentStatus === 'Final' || currentStatus === 'Approved';
  if (isLocked && requestedStatus === 'Draft') {
    return {
      allowed: false,
      statusCode: 409,
      error:
        'Finalized or approved versions are immutable and cannot be reverted to Draft. Save edits as a new version instead.',
    };
  }
  return {allowed: true};
}

export function adaptV3HtmlBackupIfNeeded(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw.app !== 'colourcat-quotation') return raw;
  if (!Array.isArray(raw.customers) || !Array.isArray(raw.issued)) {
    throw new Error('Corrupted standalone V3 quotation backup.');
  }

  const now = new Date().toISOString();
  const customers = (raw.customers as Array<Record<string, unknown>>).map((c, idx) => ({
    id: String(c.id || `v3cust_${idx + 1}`),
    name: String(c.name || 'Customer'),
    designation: '',
    attention: '',
    phone: String(c.mob || ''),
    alt_phone: '',
    nid: '',
    father_name: '',
    address: String(c.adr || ''),
    area_name: '',
    project_name: '',
    area_code: 'cc',
    customer_type: 'Individual',
    status: 'Active',
    priority: 'Normal',
    notes: '',
    last_activity_at: now,
    archived: Number(Boolean(c.arch)),
    created_at: now,
    updated_at: now,
  }));

  const quotations: Array<Record<string, unknown>> = [];
  const quotation_versions: Array<Record<string, unknown>> = [];
  const followups: Array<Record<string, unknown>> = [];

  (raw.issued as Array<Record<string, unknown>>).forEach((rec, idx) => {
    const ref = String(rec.ref || `V3-QTN-${idx + 1}`);
    const qId = `v3qt_${ref.replace(/[^a-zA-Z0-9_-]+/g, '_')}`;
    const snap =
      rec.snap && typeof rec.snap === 'object' ? (rec.snap as Record<string, unknown>) : {};
    const qDate = String(rec.date || getDhakaDateStr());
    const status = rec.st ? 'Approved' : 'Final';
    const pkg = rec.pkg != null ? String(rec.pkg) : '1';
    const tot = Number(rec.tot || 0);

    quotations.push({
      id: qId,
      ref_number: ref,
      quotation_no: ref,
      customer_id: rec.cid ? String(rec.cid) : null,
      project_id: null,
      site_visit_id: null,
      client_name: String(rec.name || snap['c.name'] || ''),
      phone: String(snap['c.mob'] || ''),
      project_name: String(snap['c.bld'] || rec.loc || ''),
      quote_date: qDate,
      status,
      language: 'Both',
      length_mode: 'Full',
      format_pref: 'Both',
      followup_date: String(rec.fu || ''),
      next_action: String(rec.na || ''),
      archived: 0,
      current_version: Number(rec.rev || 1),
      created_at: now,
      updated_at: now,
    });

    quotation_versions.push({
      id: `${qId}_v${Number(rec.rev || 1)}`,
      quotation_id: qId,
      version_number: Number(rec.rev || 1),
      ref_number: ref,
      quotation_no: ref,
      quote_date: qDate,
      status,
      language: 'Both',
      length_mode: 'Full',
      format_pref: 'Both',
      answers_json: JSON.stringify({
        client: String(rec.name || snap['c.name'] || ''),
        phone: String(snap['c.mob'] || ''),
        project: String(snap['c.bld'] || rec.loc || ''),
        address: String(snap['c.adr'] || ''),
        floors: snap['c.fl'] != null ? String(snap['c.fl']) : '',
        area: snap['c.area'] != null ? String(snap['c.area']) : '',
        grand: tot > 0 ? String(tot) : '',
        qdate: qDate,
      }),
      boq_rows_json: '[]',
      extra_config_json: JSON.stringify({
        calcMode: 'auto',
        v3LegacySnapshot: snap,
        v3Package: pkg,
      }),
      settings_snapshot_json: '{}',
      version_note: 'Imported from COLOUR CAT V3 backup',
      created_at: now,
    });

    if (rec.fu) {
      followups.push({
        id: `v3fu_${qId}`,
        customer_id: rec.cid ? String(rec.cid) : null,
        project_id: null,
        site_visit_id: null,
        quotation_id: qId,
        agreement_id: null,
        title: String(rec.na || `Follow-up for ${ref}`),
        due_date: String(rec.fu),
        priority: 'Normal',
        purpose: 'Imported V3 Quotation Follow-up',
        notes: String(snap['c.fn'] || ''),
        next_action: String(rec.na || ''),
        status: rec.st ? 'Completed' : 'Pending',
        completed_at: rec.st ? now : '',
        created_at: now,
        updated_at: now,
      });
    }
  });

  return {
    schemaVersion: 4,
    migratedFromApp: 'colourcat-quotation',
    migratedFromVer: raw.ver,
    customers,
    projects: [],
    site_visits: [],
    followups,
    documents: [],
    upload_files: [],
    quotations,
    quotation_versions,
    agreements: [],
    agreement_versions: [],
    worker_categories: [],
    workers: [],
    worker_category_links: [],
    worker_skills: [],
    worker_project_assignments: [],
    worker_notes: [],
    worker_documents: [],
    app_settings: [],
    ref_counters: [],
  };
}
