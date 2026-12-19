import {normalizeBdMobileDigits} from './quotationMath';

/**
 * Validates a phone number string.
 * - Rejects non-phone text / short fragments (< 6 digits or > 15 digits).
 * - If the input clearly targets a Bangladesh mobile number (starts with `01` or `+8801`/`8801`),
 *   enforces the 11-digit `01[3-9]XXXXXXXX` structure to catch truncated or mistyped digits.
 * - Allows valid regional landlines (e.g., `031-XXXXXX`) or international numbers (6-15 digits).
 */
export function validatePhoneOptional(raw: string | null | undefined, label = 'Phone number'): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;

  const digits = trimmed.replace(/\D+/g, '');
  if (digits.length < 6 || digits.length > 15) {
    return `${label} must contain between 6 and 15 digits.`;
  }

  // Reject inputs that contain alphabetic characters or unexpected symbols
  if (/[a-zA-Z]/.test(trimmed)) {
    return `${label} cannot contain letters.`;
  }

  const bdDigits = normalizeBdMobileDigits(trimmed);
  if (bdDigits.startsWith('01') || digits.startsWith('8801')) {
    if (!/^01[3-9]\d{8}$/.test(bdDigits)) {
      return `${label} must be a valid 11-digit Bangladesh mobile number (01XXXXXXXXX).`;
    }
  }

  return null;
}

export function validatePhoneRequired(raw: string | null | undefined, label = 'Phone number'): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return `${label} is required.`;
  }
  return validatePhoneOptional(trimmed, label);
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmailOptional(raw: string | null | undefined, label = 'Email address'): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (!SIMPLE_EMAIL_RE.test(trimmed)) {
    return `${label} must be a valid email address (e.g. name@company.com).`;
  }
  return null;
}

export function sanitizeAreaCodeInput(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 6);
}

/**
 * Filters customer-linked child records (projects, site visits, quotations, agreements)
 * by the currently chosen customerId. If customerId is empty, returns all items.
 */
export function filterRecordsByCustomer<T extends {customer_id?: string | null}>(
  items: T[],
  customerId: string | null | undefined,
): T[] {
  if (!customerId) return items;
  return items.filter((item) => item.customer_id === customerId);
}

/**
 * Checks whether a currently selected child link ID still belongs to the newly selected customerId.
 * Returns null if incompatible so stale cross-customer references are cleared automatically.
 */
export function reconcileLinkedChildId<T extends {id: string; customer_id?: string | null}>(
  currentChildId: string | null | undefined,
  items: T[],
  nextCustomerId: string | null | undefined,
): string | null {
  if (!currentChildId) return null;
  if (!nextCustomerId) return currentChildId;
  const match = items.find((item) => item.id === currentChildId);
  if (!match) return null;
  return match.customer_id === nextCustomerId ? currentChildId : null;
}

/**
 * Clamps numeric string bounds cleanly while preserving safe fallback.
 */
export function clampIntRange(raw: string | number, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(String(raw || '').trim());
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * Stable shallow/JSON dirty comparison helper for entry forms.
 */
export function hasSnapshotChanged<T>(initialSnapshot: T, currentSnapshot: T): boolean {
  try {
    return JSON.stringify(initialSnapshot) !== JSON.stringify(currentSnapshot);
  } catch {
    return true;
  }
}
