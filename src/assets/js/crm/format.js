/**
 * SalesPulse — formatting helpers.
 *
 * Pure functions, no DOM. Locale/currency come from the dataset's `meta`
 * block so the whole UI re-localises by editing data, not code.
 */

let locale = 'en-US';
let currency = 'USD';

/**
 * Apply the dataset's locale/currency to every formatter below.
 * @param {{locale?: string, currency?: string}} meta
 */
export function configure(meta = {}) {
  if (meta.locale) locale = meta.locale;
  if (meta.currency) currency = meta.currency;
}

/** Full currency, e.g. $413,000 */
export function currencyFull(value) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

/** Compact currency for tight spaces, e.g. $4.37M */
export function currencyCompact(value) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

/** Thousands-separated integer, e.g. 1,284 */
export function number(value) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(locale).format(value);
}

/** Compact number, e.g. 1.3K */
export function numberCompact(value) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

/** Percentage with one decimal, e.g. 17.2% */
export function percent(value, digits = 1) {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

/** Signed percentage for deltas, e.g. +8.4% / −3.2% */
export function delta(value, digits = 1) {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toFixed(digits)}%`;
}

/**
 * Format a KPI value according to its declared `format` in the dataset.
 * @param {number} value
 * @param {'currency'|'currencyCompact'|'number'|'percent'} fmt
 */
export function byFormat(value, fmt) {
  switch (fmt) {
    case 'currency': return currencyCompact(value);
    case 'currencyFull': return currencyFull(value);
    case 'percent': return percent(value);
    case 'number':
    default: return number(value);
  }
}

/** Medium date, e.g. 11 Dec 2026 */
export function date(value) {
  const d = toDate(value);
  if (!d) return '—';
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit', month: 'short', year: 'numeric',
  }).format(d);
}

/** Short date without year, e.g. 11 Dec */
export function dateShort(value) {
  const d = toDate(value);
  if (!d) return '—';
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short' }).format(d);
}

/** "3 hours ago" / "in 12 days", relative to `now`. */
export function relative(value, now = Date.now()) {
  const d = toDate(value);
  if (!d) return '—';
  const diffSeconds = Math.round((d.getTime() - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const units = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];
  for (const [unit, seconds] of units) {
    if (Math.abs(diffSeconds) >= seconds) {
      return rtf.format(Math.round(diffSeconds / seconds), unit);
    }
  }
  return rtf.format(diffSeconds, 'second');
}

/** Whole days until `value`; negative when already past. */
export function daysUntil(value, now = Date.now()) {
  const d = toDate(value);
  if (!d) return NaN;
  return Math.round((d.getTime() - now) / 86400000);
}

/** Initials for an avatar fallback, e.g. "Priya Nair" -> "PN" */
export function initials(name = '') {
  return String(name)
    .split(/[\s&]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

function toDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (value == null || value === '') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
