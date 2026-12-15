const DHAKA_TZ = 'Asia/Dhaka';

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: DHAKA_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: DHAKA_TZ,
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * Returns the calendar date (YYYY-MM-DD) in Asia/Dhaka (UTC+6),
 * eliminating 00:00–05:59 BST UTC off-by-one bugs.
 */
export function getDhakaDateStr(date: Date = new Date()): string {
  return dateFormatter.format(date);
}

/**
 * Returns an ISO-8601 timestamp string anchored to Asia/Dhaka (+06:00).
 */
export function getDhakaDateTimeIso(date: Date = new Date()): string {
  return `${getDhakaDateStr(date)}T${timeFormatter.format(date)}+06:00`;
}

/**
 * Formats YYYY-MM-DD into YYMMDD for COLOUR CAT reference numbers.
 */
export function toRefYymmdd(dateStr?: string): string {
  const clean = String(dateStr || '').trim() || getDhakaDateStr();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  if (m) {
    return `${m[1].slice(-2)}${m[2]}${m[3]}`;
  }
  const fallback = getDhakaDateStr();
  return fallback.replace(/-/g, '').slice(2, 8);
}
