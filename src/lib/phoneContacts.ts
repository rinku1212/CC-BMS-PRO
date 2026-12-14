import type {WorkerRecord} from '../types';

export interface ParsedPhoneContact {
  id: string;
  fullName: string;
  primaryPhone: string;
  altPhone: string;
  allPhones: string[];
  address: string;
  notes: string;
  source: 'phone_picker' | 'vcf';
}

/**
 * Normalizes Bangladesh mobile numbers into `01XXXXXXXXX` form for duplicate detection,
 * while preserving the user's display string separately.
 */
export function normalizeBdMobile(raw: string): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('8801') && digits.length === 13) return `0${digits.slice(3)}`;
  if (digits.startsWith('880') && digits.length >= 12) return `0${digits.slice(3)}`;
  if (digits.startsWith('1') && digits.length === 10) return `0${digits}`;
  return digits;
}

export function isValidPhoneInput(raw: string): boolean {
  const digits = String(raw || '').replace(/\D+/g, '');
  return digits.length >= 6 && digits.length <= 15;
}

/**
 * Sanitizes a phone number into a safe `tel:` URI (`tel:+8801...` or `tel:01...`).
 * Returns empty string if invalid so no unsafe URI schemes can ever be rendered.
 */
export function formatTelHref(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D+/g, '');
  if (digits.length < 5) return '';
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

export function formatWhatsAppHref(raw: string): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (digits.length < 6) return '';
  const waDigits =
    digits.startsWith('01') && digits.length === 11
      ? `88${digits}`
      : digits.startsWith('880')
        ? digits
        : digits;
  return `https://wa.me/${waDigits}`;
}

export function isContactPickerSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    contacts?: {
      select?: (
        properties: string[],
        options?: {multiple?: boolean},
      ) => Promise<Array<{name?: string[]; tel?: string[]}>>;
    };
  };
  return Boolean(nav.contacts && typeof nav.contacts.select === 'function');
}

export async function pickPhoneContactsFromDevice(): Promise<ParsedPhoneContact[]> {
  if (!isContactPickerSupported()) {
    throw new Error(
      'Direct phone contact picker is not supported in this browser. Use the .vcf vCard file import option instead.',
    );
  }
  const nav = navigator as Navigator & {
    contacts: {
      select: (
        properties: string[],
        options?: {multiple?: boolean},
      ) => Promise<Array<{name?: string[]; tel?: string[]}>>;
    };
  };
  const selected = await nav.contacts.select(['name', 'tel'], {multiple: true});
  const results: ParsedPhoneContact[] = [];
  for (let i = 0; i < (selected || []).length; i++) {
    const item = selected[i];
    const name = (item.name || []).map((n) => String(n || '').trim()).find(Boolean) || '';
    const uniquePhones: string[] = [];
    const seenNorm = new Set<string>();
    for (const rawTel of item.tel || []) {
      const cleaned = String(rawTel || '').trim();
      if (!cleaned) continue;
      const norm = normalizeBdMobile(cleaned) || cleaned;
      if (seenNorm.has(norm)) continue;
      seenNorm.add(norm);
      uniquePhones.push(cleaned);
    }
    if (!name && uniquePhones.length === 0) continue;
    results.push({
      id: `pick_${Date.now()}_${i}`,
      fullName: name || uniquePhones[0] || 'Unnamed Contact',
      primaryPhone: uniquePhones[0] || '',
      altPhone: uniquePhones[1] || '',
      allPhones: uniquePhones,
      address: '',
      notes: '',
      source: 'phone_picker',
    });
  }
  return results;
}

function decodeQuotedPrintableUtf8(input: string): string {
  const normalized = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === '=' && i + 2 < normalized.length && /^[0-9A-Fa-f]{2}$/.test(normalized.slice(i + 1, i + 3))) {
      bytes.push(parseInt(normalized.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(normalized.charCodeAt(i) & 0xff);
    }
  }
  try {
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
  } catch {
    return normalized;
  }
}

function unescapeVCardValue(val: string): string {
  return val
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

/**
 * Parses standard vCard 2.1, 3.0, and 4.0 `.vcf` text into contact previews.
 * Handles line unfolding, Quoted-Printable UTF-8 decoding (for Bangla/Unicode names),
 * multiple TEL numbers, ADR, and NOTE fields.
 */
export function parseVCardFileContent(vcfText: string): ParsedPhoneContact[] {
  const raw = String(vcfText || '');
  if (!raw.trim()) return [];

  // Handle Quoted-Printable soft line breaks first, then standard RFC 6350/2426 line unfolding
  const qpJoined = raw.replace(/=\r?\n/g, '=');
  const unfolded = qpJoined.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const parsed: ParsedPhoneContact[] = [];
  let inCard = false;
  let fullName = '';
  let structuredName = '';
  let phones: string[] = [];
  let address = '';
  let notes = '';

  const flushCard = () => {
    const name = fullName || structuredName;
    const dedupPhones: string[] = [];
    const seen = new Set<string>();
    for (const p of phones) {
      const cleaned = p.trim();
      if (!cleaned) continue;
      const norm = normalizeBdMobile(cleaned) || cleaned;
      if (seen.has(norm)) continue;
      seen.add(norm);
      dedupPhones.push(cleaned);
    }
    if (name || dedupPhones.length > 0) {
      parsed.push({
        id: `vcf_${Date.now()}_${parsed.length}`,
        fullName: name || dedupPhones[0] || 'Unnamed Contact',
        primaryPhone: dedupPhones[0] || '',
        altPhone: dedupPhones[1] || '',
        allPhones: dedupPhones,
        address,
        notes,
        source: 'vcf',
      });
    }
    fullName = '';
    structuredName = '';
    phones = [];
    address = '';
    notes = '';
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const upper = trimmed.toUpperCase();
    if (upper === 'BEGIN:VCARD') {
      inCard = true;
      fullName = '';
      structuredName = '';
      phones = [];
      address = '';
      notes = '';
      continue;
    }
    if (upper === 'END:VCARD') {
      if (inCard) flushCard();
      inCard = false;
      continue;
    }
    if (!inCard) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const propSection = line.slice(0, colonIdx);
    let valueSection = line.slice(colonIdx + 1);
    const propParts = propSection.split(';');
    const propName = (propParts[0] || '').split('.').pop()?.toUpperCase() || '';
    const isQp = propParts.some((p) => /ENCODING=QUOTED-PRINTABLE/i.test(p));

    if (isQp) {
      valueSection = decodeQuotedPrintableUtf8(valueSection);
    }

    if (propName === 'FN') {
      fullName = unescapeVCardValue(valueSection);
    } else if (propName === 'N' && !structuredName) {
      const nParts = valueSection
        .split(';')
        .map((s) => unescapeVCardValue(s))
        .filter(Boolean);
      if (nParts.length >= 2) {
        // N is Family;Given;Middle;Prefix;Suffix
        const reordered = [nParts[1], nParts[2], nParts[0]].filter(Boolean).join(' ').trim();
        structuredName = reordered || nParts.join(' ');
      } else if (nParts.length === 1) {
        structuredName = nParts[0];
      }
    } else if (propName === 'TEL') {
      const tel = unescapeVCardValue(valueSection).replace(/^tel:/i, '').trim();
      if (tel) phones.push(tel);
    } else if (propName === 'ADR' && !address) {
      const adrText = valueSection
        .split(';')
        .map((s) => unescapeVCardValue(s))
        .filter(Boolean)
        .join(', ');
      if (adrText) address = adrText;
    } else if (propName === 'NOTE' && !notes) {
      notes = unescapeVCardValue(valueSection);
    }
  }

  return parsed;
}

function escapeVCardText(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .trim();
}

export function generateWorkerVCard(worker: WorkerRecord): string {
  const name = escapeVCardText(worker.full_name);
  const categories =
    worker.category_names && worker.category_names.length > 0
      ? worker.category_names.join(', ')
      : worker.primary_category_name || 'Worker';
  const noteParts = [
    `COLOUR CAT Category: ${categories}`,
    worker.working_area ? `Area: ${worker.working_area}` : '',
    worker.specialization ? `Specialization: ${worker.specialization}` : '',
    worker.skills && worker.skills.length > 0 ? `Skills: ${worker.skills.join(', ')}` : '',
    worker.personal_notes ? `Notes: ${worker.personal_notes}` : '',
  ].filter(Boolean);

  const lines: string[] = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN;CHARSET=UTF-8:${name}`,
    `N;CHARSET=UTF-8:;${name};;;`,
    'ORG;CHARSET=UTF-8:COLOUR CAT',
    `TITLE;CHARSET=UTF-8:${escapeVCardText(categories)}`,
  ];

  if (worker.primary_phone) {
    lines.push(`TEL;TYPE=CELL,VOICE:${worker.primary_phone.trim()}`);
  }
  if (worker.alt_phone) {
    lines.push(`TEL;TYPE=HOME,VOICE:${worker.alt_phone.trim()}`);
  }
  if (
    worker.whatsapp_number &&
    normalizeBdMobile(worker.whatsapp_number) !== normalizeBdMobile(worker.primary_phone)
  ) {
    lines.push(`TEL;TYPE=CELL:${worker.whatsapp_number.trim()}`);
  }
  if (worker.address) {
    lines.push(`ADR;TYPE=WORK;CHARSET=UTF-8:;;${escapeVCardText(worker.address)};;;;`);
  }
  if (noteParts.length > 0) {
    lines.push(`NOTE;CHARSET=UTF-8:${escapeVCardText(noteParts.join(' | '))}`);
  }
  lines.push('END:VCARD');
  return lines.join('\r\n') + '\r\n';
}

export async function triggerSaveWorkerToPhone(
  worker: WorkerRecord,
): Promise<{method: 'share' | 'download'; fileName: string}> {
  const vcfContent = generateWorkerVCard(worker);
  const safeSlug =
    worker.full_name
      .toLowerCase()
      .replace(/[^a-z0-9\u0980-\u09ff]+/gi, '_')
      .replace(/^_+|_+$/g, '') || 'worker_contact';
  const fileName = `${safeSlug}.vcf`;
  const blob = new Blob([vcfContent], {type: 'text/vcard;charset=utf-8'});

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
    try {
      const file = new File([blob], fileName, {type: 'text/vcard'});
      const navShare = navigator as Navigator & {canShare?: (data: ShareData) => boolean};
      if (!navShare.canShare || navShare.canShare({files: [file]})) {
        await navigator.share({
          files: [file],
          title: `${worker.full_name} — COLOUR CAT Contact`,
        });
        return {method: 'share', fileName};
      }
    } catch (err) {
      // If user explicitly cancelled share sheet, rethrow AbortError; otherwise fall through to download
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
  return {method: 'download', fileName};
}
