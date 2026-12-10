/**
 * SalesPulse — Leads page controller.
 *
 * A dependency-free data table over the JSON feed: debounced search across
 * several fields, two dropdown filters, click-to-sort columns, pagination and
 * CSV export. Mazer ships DataTables and simple-datatables, but both want to
 * own the markup; doing it by hand keeps the Bootstrap structure intact and
 * shows the data binding explicitly.
 *
 * Filter state is mirrored into the query string, so a filtered view can be
 * bookmarked, shared or reloaded without losing context.
 */

import { select, invalidate, ApiError } from './api.js';
import * as fmt from './format.js';
import {
  $, $$, html, raw, esc, render, setText, avatar, statusBadge, progressBar,
  skeletonRows, emptyState, errorState, debounce, announce, installAvatarFallback,
} from './dom.js';

const PAGE_SIZE = 10;
const COLUMNS = 7;

/** Fields scanned by the search box. */
const SEARCH_FIELDS = ['name', 'company', 'email', 'owner', 'title', 'industry', 'city'];

const state = {
  all: [],
  filtered: [],
  search: '',
  status: '',
  source: '',
  sortKey: 'score',
  sortDir: 'desc',
  page: 1,
};

/* ------------------------------------------------------------------ *
 * Load
 * ------------------------------------------------------------------ */

async function load({ force = false } = {}) {
  if (force) invalidate();
  render('#leads-body', skeletonRows(PAGE_SIZE, COLUMNS));

  try {
    const [leads, meta] = await Promise.all([select('leads'), select('meta')]);
    fmt.configure(meta);

    state.all = leads;
    buildFilterOptions(leads);
    readUrl();
    syncControls();
    apply();
  } catch (error) {
    showError(error);
  }
}

function showError(error) {
  const message = error instanceof ApiError ? error.message : 'Unexpected error while loading leads.';
  console.error('[SalesPulse] leads load failed', error);

  render('#leads-body', html`<tr><td colspan="${COLUMNS}">${raw(errorState({
    title: 'Could not load leads',
    message,
    retryId: 'sp-retry',
  }))}</td></tr>`);
  render('#leads-pagination', '');
  setText('#result-count', '');
  $('#sp-retry')?.addEventListener('click', () => load({ force: true }));
  announce('Leads failed to load.');
}

/** Populate the Status/Source selects from the data, not from hardcoded HTML. */
function buildFilterOptions(leads) {
  const fill = (selector, values, label) => {
    const el = $(selector);
    if (!el) return;
    el.innerHTML = html`<option value="">${label}</option>`
      + values.map((v) => html`<option value="${v}">${v}</option>`).join('');
  };
  const uniq = (key) => [...new Set(leads.map((l) => l[key]))].sort();
  fill('#filter-status', uniq('status'), 'All statuses');
  fill('#filter-source', uniq('source'), 'All sources');
}

/* ------------------------------------------------------------------ *
 * Filter / sort / paginate
 * ------------------------------------------------------------------ */

function apply() {
  const needle = state.search.trim().toLowerCase();

  state.filtered = state.all.filter((lead) => {
    if (state.status && lead.status !== state.status) return false;
    if (state.source && lead.source !== state.source) return false;
    if (!needle) return true;
    return SEARCH_FIELDS.some((f) => String(lead[f] ?? '').toLowerCase().includes(needle));
  });

  sortRows(state.filtered);

  const pageCount = Math.max(1, Math.ceil(state.filtered.length / PAGE_SIZE));
  state.page = Math.min(Math.max(1, state.page), pageCount);

  renderRows();
  renderPagination(pageCount);
  renderCount();
  writeUrl();
}

function sortRows(rows) {
  const { sortKey, sortDir } = state;
  const dir = sortDir === 'asc' ? 1 : -1;

  rows.sort((a, b) => {
    const x = a[sortKey];
    const y = b[sortKey];
    if (x == null && y == null) return 0;
    if (x == null) return 1;      // nulls always last
    if (y == null) return -1;
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
    return String(x).localeCompare(String(y), undefined, { sensitivity: 'base' }) * dir;
  });
}

function renderRows() {
  const start = (state.page - 1) * PAGE_SIZE;
  const rows = state.filtered.slice(start, start + PAGE_SIZE);

  if (!rows.length) {
    render('#leads-body', html`<tr><td colspan="${COLUMNS}">${raw(emptyState({
      icon: 'search',
      title: 'No leads match these filters',
      message: 'Try a different search term, or clear the filters to start again.',
    }))}</td></tr>`);
    return;
  }

  render('#leads-body', rows.map((lead) => html`
    <tr>
      <td>
        <div class="sp-cell-person">
          ${raw(avatar(lead.avatar, lead.name, 'md'))}
          <div class="min-w-0">
            <p class="sp-cell-name text-truncate">${lead.name}</p>
            <p class="sp-cell-sub text-truncate">${lead.title}</p>
          </div>
        </div>
      </td>
      <td>
        <p class="sp-cell-name mb-0 text-truncate">${lead.company}</p>
        <p class="sp-cell-sub text-truncate">${lead.industry}</p>
      </td>
      <td class="d-none d-xl-table-cell">
        <a href="mailto:${lead.email}" class="text-decoration-none small">${lead.email}</a>
        <p class="sp-cell-sub mb-0">${lead.city}, ${lead.country}</p>
      </td>
      <td class="d-none d-lg-table-cell"><span class="badge bg-light-secondary">${lead.source}</span></td>
      <td>${raw(statusBadge(lead.status))}</td>
      <td>
        <div class="sp-score">
          <span class="sp-score-value">${lead.score}</span>
          ${raw(progressBar(lead.score, scoreVariant(lead.score), {
            height: 5, label: `Lead score for ${lead.name}`,
          }))}
        </div>
      </td>
      <td class="text-end text-nowrap">
        <span class="fw-bold">${fmt.currencyCompact(lead.value)}</span>
        <p class="sp-cell-sub mb-0">${fmt.relative(lead.lastContact)}</p>
      </td>
    </tr>`).join(''));
}

function scoreVariant(score) {
  if (score >= 75) return 'success';
  if (score >= 45) return 'warning';
  return 'danger';
}

function renderCount() {
  const total = state.all.length;
  const shown = state.filtered.length;
  const start = shown ? (state.page - 1) * PAGE_SIZE + 1 : 0;
  const end = Math.min(state.page * PAGE_SIZE, shown);

  setText('#result-count', shown === total
    ? `Showing ${start}–${end} of ${total} leads`
    : `Showing ${start}–${end} of ${shown} matching leads (${total} total)`);
}

function renderPagination(pageCount) {
  if (pageCount <= 1) {
    render('#leads-pagination', '');
    return;
  }

  // Compact window of pages around the current one.
  const pages = [];
  const window_ = 1;
  for (let i = 1; i <= pageCount; i++) {
    if (i === 1 || i === pageCount || Math.abs(i - state.page) <= window_) pages.push(i);
    else if (pages[pages.length - 1] !== '…') pages.push('…');
  }

  const item = (label, page, { disabled = false, active = false, aria = '' } = {}) => html`
    <li class="page-item ${raw(disabled ? 'disabled' : '')} ${raw(active ? 'active' : '')}">
      <button class="page-link" type="button" ${raw(disabled ? 'disabled' : '')}
              ${raw(aria ? `aria-label="${esc(aria)}"` : '')}
              ${raw(active ? 'aria-current="page"' : '')}
              data-page="${page}">${label}</button>
    </li>`;

  render('#leads-pagination', html`
    <nav aria-label="Leads pagination">
      <ul class="pagination pagination-sm mb-0">
        ${raw(item('‹', state.page - 1, { disabled: state.page === 1, aria: 'Previous page' }))}
        ${raw(pages.map((p) => (p === '…'
          ? '<li class="page-item disabled"><span class="page-link">…</span></li>'
          : item(String(p), p, { active: p === state.page }))).join(''))}
        ${raw(item('›', state.page + 1, { disabled: state.page === pageCount, aria: 'Next page' }))}
      </ul>
    </nav>`);
}

/* ------------------------------------------------------------------ *
 * URL state
 * ------------------------------------------------------------------ */

function readUrl() {
  const p = new URLSearchParams(window.location.search);
  state.search = p.get('q') || '';
  state.status = p.get('status') || '';
  state.source = p.get('source') || '';
  state.sortKey = p.get('sort') || state.sortKey;
  state.sortDir = p.get('dir') === 'asc' ? 'asc' : 'desc';
  state.page = Math.max(1, Number(p.get('page')) || 1);
}

function writeUrl() {
  const p = new URLSearchParams(window.location.search);
  const set = (key, value, fallback = '') => {
    if (value && value !== fallback) p.set(key, value);
    else p.delete(key);
  };
  set('q', state.search);
  set('status', state.status);
  set('source', state.source);
  set('sort', state.sortKey, 'score');
  set('dir', state.sortDir, 'desc');
  set('page', state.page > 1 ? String(state.page) : '');

  const query = p.toString();
  history.replaceState(null, '', query ? `?${query}` : window.location.pathname);
}

function syncControls() {
  const search = $('#search-leads');
  if (search) search.value = state.search;
  const status = $('#filter-status');
  if (status) status.value = state.status;
  const source = $('#filter-source');
  if (source) source.value = state.source;
  markSortedHeader();
}

function markSortedHeader() {
  $$('.sp-sortable').forEach((th) => {
    const isActive = th.dataset.sort === state.sortKey;
    th.setAttribute('aria-sort', isActive
      ? (state.sortDir === 'asc' ? 'ascending' : 'descending')
      : 'none');
  });
}

/* ------------------------------------------------------------------ *
 * CSV export (of the current filtered view, not the whole dataset)
 * ------------------------------------------------------------------ */

function exportCsv() {
  const headers = ['ID', 'Name', 'Title', 'Company', 'Industry', 'Email', 'Phone',
    'Source', 'Status', 'Score', 'Value', 'Owner', 'City', 'Country', 'Created', 'Last contact'];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  const body = state.filtered.map((l) => [
    l.id, l.name, l.title, l.company, l.industry, l.email, l.phone,
    l.source, l.status, l.score, l.value, l.owner, l.city, l.country, l.createdAt, l.lastContact,
  ].map(cell).join(','));

  // BOM so Excel reads UTF-8 correctly.
  const blob = new Blob(['﻿' + [headers.map(cell).join(','), ...body].join('\r\n')],
    { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = Object.assign(document.createElement('a'), {
    href: url,
    download: `salespulse-leads-${new Date().toISOString().slice(0, 10)}.csv`,
  });
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  announce(`Exported ${state.filtered.length} leads to CSV.`);
}

/* ------------------------------------------------------------------ *
 * Events
 * ------------------------------------------------------------------ */

function bind() {
  $('#search-leads')?.addEventListener('input', debounce((e) => {
    state.search = e.target.value;
    state.page = 1;
    apply();
  }, 220));

  $('#filter-status')?.addEventListener('change', (e) => {
    state.status = e.target.value;
    state.page = 1;
    apply();
  });

  $('#filter-source')?.addEventListener('change', (e) => {
    state.source = e.target.value;
    state.page = 1;
    apply();
  });

  $('#clear-filters')?.addEventListener('click', () => {
    Object.assign(state, { search: '', status: '', source: '', page: 1 });
    syncControls();
    apply();
    announce('Filters cleared.');
  });

  $('#export-csv')?.addEventListener('click', exportCsv);

  // Sorting — delegated so it survives re-renders.
  $('#leads-head')?.addEventListener('click', (e) => {
    const th = e.target.closest('.sp-sortable');
    if (!th) return;
    toggleSort(th.dataset.sort);
  });

  // Keyboard support for the sortable headers.
  $('#leads-head')?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const th = e.target.closest('.sp-sortable');
    if (!th) return;
    e.preventDefault();
    toggleSort(th.dataset.sort);
  });

  // Pagination — delegated onto the container, which is replaced each render.
  $('#leads-pagination')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-page]');
    if (!btn || btn.disabled) return;
    state.page = Number(btn.dataset.page);
    apply();
    $('#leads-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function toggleSort(key) {
  if (!key) return;
  if (state.sortKey === key) {
    state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    state.sortKey = key;
    // Text sorts read better A->Z; numbers read better high-first.
    state.sortDir = ['score', 'value'].includes(key) ? 'desc' : 'asc';
  }
  state.page = 1;
  markSortedHeader();
  apply();
  announce(`Sorted by ${key}, ${state.sortDir === 'asc' ? 'ascending' : 'descending'}.`);
}

/* ------------------------------------------------------------------ *
 * Wire up
 * ------------------------------------------------------------------ */

installAvatarFallback();
bind();
load();
