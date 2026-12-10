/**
 * SalesPulse — DOM + rendering helpers.
 *
 * Everything that reaches `innerHTML` goes through `html` (a tagged template
 * that escapes interpolated values) or `esc`. Mock data today can become
 * user-supplied data tomorrow, so no record field is ever trusted as markup.
 */

/** Escape a value for safe interpolation into HTML text or an attribute. */
export function esc(value) {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Tagged template that escapes every interpolated value.
 *   html`<td>${record.company}</td>`
 * Arrays are joined, so `${rows.map(rowTemplate)}` works as expected.
 * Wrap a value in `raw()` to opt out when the markup is yours, not data's.
 */
export function html(strings, ...values) {
  return strings.reduce((out, str, i) => {
    if (i === 0) return str;
    const value = values[i - 1];
    let piece;
    if (value instanceof Raw) piece = value.value;
    else if (Array.isArray(value)) piece = value.map((v) => (v instanceof Raw ? v.value : esc(v))).join('');
    else piece = esc(value);
    return out + piece + str;
  }, '');
}

class Raw {
  constructor(value) { this.value = value; }
}

/** Mark trusted markup so `html` leaves it alone. */
export function raw(value) { return new Raw(value ?? ''); }

/** querySelector shorthand. */
export const $ = (selector, scope = document) => scope.querySelector(selector);
/** querySelectorAll shorthand, returned as a real array. */
export const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

/** Replace a container's contents with a markup string. */
export function render(target, markup) {
  const el = typeof target === 'string' ? $(target) : target;
  if (!el) return null;
  el.innerHTML = markup;
  return el;
}

/** Set an element's text content (never parsed as HTML). */
export function setText(target, value) {
  const el = typeof target === 'string' ? $(target) : target;
  if (el) el.textContent = value;
  return el;
}

/* ------------------------------------------------------------------ *
 * Loading / empty / error states
 * ------------------------------------------------------------------ */

/**
 * Shimmer placeholder rows, shown while a fetch is in flight so the layout
 * never jumps from empty to full.
 */
export function skeletonRows(rows = 5, cols = 4) {
  const cells = Array.from({ length: cols }, () =>
    '<td><span class="sp-skeleton sp-skeleton-text"></span></td>').join('');
  return Array.from({ length: rows }, () => `<tr class="sp-skeleton-row">${cells}</tr>`).join('');
}

/** Shimmer block, for cards and charts. */
export function skeletonBlock(height = 120) {
  return `<div class="sp-skeleton" style="height:${Number(height)}px;border-radius:.6rem"></div>`;
}

/** Friendly empty state. */
export function emptyState({ icon = 'inbox', title = 'Nothing here yet', message = '' } = {}) {
  return html`
    <div class="sp-state text-center py-5">
      <i class="bi bi-${raw(esc(icon))} sp-state-icon"></i>
      <h6 class="mt-3 mb-1 font-bold">${title}</h6>
      <p class="text-muted mb-0 small">${message}</p>
    </div>`;
}

/** Error state with an optional retry button (wire it via the returned selector). */
export function errorState({ title = 'Could not load data', message = '', retryId = '' } = {}) {
  const retry = retryId
    ? html`<button class="btn btn-sm btn-outline-primary mt-3" id="${retryId}" type="button">
             <i class="bi bi-arrow-clockwise me-1"></i>Try again
           </button>`
    : '';
  return html`
    <div class="sp-state sp-state-error text-center py-5">
      <i class="bi bi-exclamation-triangle-fill sp-state-icon text-danger"></i>
      <h6 class="mt-3 mb-1 font-bold">${title}</h6>
      <p class="text-muted mb-0 small">${message}</p>
      ${raw(retry)}
    </div>`;
}

/* ------------------------------------------------------------------ *
 * Small shared UI fragments
 * ------------------------------------------------------------------ */

/** Bootstrap badge colour for a lead/customer status. */
export const STATUS_VARIANTS = {
  New: 'secondary',
  Contacted: 'info',
  Qualified: 'primary',
  Proposal: 'warning',
  Won: 'success',
  Lost: 'danger',
  Active: 'success',
  'At Risk': 'warning',
  Churned: 'danger',
};

export function statusBadge(status) {
  const variant = STATUS_VARIANTS[status] || 'secondary';
  // White on amber fails WCAG AA (~2.2:1); amber badges get dark text instead.
  const ink = variant === 'warning' ? ' text-dark' : '';
  return html`<span class="badge bg-${raw(variant)}${raw(ink)}">${status}</span>`;
}

/**
 * Avatar image. If the file 404s it is swapped for Mazer's initials avatar by
 * the delegated handler installed in `installAvatarFallback()` — no inline
 * event handler, so the markup stays CSP-friendly.
 */
export function avatar(src, name, size = 'md') {
  return html`<div class="avatar avatar-${raw(esc(size))}">
      <img src="${src}" alt="${name}" data-avatar-fallback loading="lazy">
    </div>`;
}

/**
 * Replace any broken avatar image with an initials bubble.
 * `error` does not bubble, so the listener runs in the capture phase.
 * Idempotent — safe to call from every page module.
 */
let avatarFallbackInstalled = false;
export function installAvatarFallback() {
  if (avatarFallbackInstalled) return;
  avatarFallbackInstalled = true;

  document.addEventListener('error', (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-avatar-fallback')) return;

    const span = document.createElement('span');
    span.className = 'avatar-content bg-primary';
    span.textContent = (img.alt || '?')
      .split(/\s+/).filter(Boolean).slice(0, 2)
      .map((w) => w[0].toUpperCase()).join('') || '?';
    img.replaceWith(span);
  }, true);
}

/** Accessible progress bar. */
export function progressBar(value, variant = 'primary', { height = 6, label = '' } = {}) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return html`<div class="progress" style="height:${raw(String(Number(height)))}px"
         role="progressbar" aria-label="${label}" aria-valuenow="${pct.toFixed(0)}"
         aria-valuemin="0" aria-valuemax="100">
      <div class="progress-bar bg-${raw(variant)}" style="width:${raw(pct.toFixed(1))}%"></div>
    </div>`;
}

/** Debounce, for search inputs. */
export function debounce(fn, wait = 220) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

/** Announce async results to screen readers via a polite live region. */
export function announce(message) {
  let region = $('#sp-live-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'sp-live-region';
    region.className = 'visually-hidden';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  region.textContent = message;
}
