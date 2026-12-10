/**
 * SalesPulse — Customers page controller.
 *
 * A responsive card grid over the same JSON feed, with search, two filters and
 * a sort control. Selecting a card opens a Bootstrap modal populated from the
 * record — the modal markup exists once and is filled on demand rather than
 * being emitted per customer.
 */

import { getDataset, invalidate, ApiError } from './api.js';
import * as fmt from './format.js';
import {
  $, html, raw, render, setText, avatar, statusBadge, progressBar,
  skeletonBlock, emptyState, errorState, debounce, announce, installAvatarFallback,
} from './dom.js';

const SORTS = {
  arr:    { label: 'ARR (high to low)',    compare: (a, b) => b.arr - a.arr },
  health: { label: 'Health (low to high)', compare: (a, b) => a.health - b.health },
  renewal:{ label: 'Renewal (soonest)',    compare: (a, b) => new Date(a.renewalDate) - new Date(b.renewalDate) },
  name:   { label: 'Company (A to Z)',     compare: (a, b) => a.company.localeCompare(b.company) },
};

const state = {
  all: [],
  search: '',
  plan: '',
  status: '',
  sort: 'arr',
};

/* ------------------------------------------------------------------ *
 * Load
 * ------------------------------------------------------------------ */

async function load({ force = false } = {}) {
  if (force) invalidate();
  render('#customer-grid', Array.from({ length: 6 }, () =>
    `<div class="col-12 col-md-6 col-xl-4">${skeletonBlock(210)}</div>`).join(''));

  try {
    const data = await getDataset();
    fmt.configure(data.meta);

    state.all = data.customers;
    buildFilters(data.customers);
    apply();
  } catch (error) {
    showError(error);
  }
}

function showError(error) {
  const message = error instanceof ApiError ? error.message : 'Unexpected error while loading customers.';
  console.error('[SalesPulse] customers load failed', error);

  render('#customer-grid', html`<div class="col-12"><div class="sp-card p-3">${raw(errorState({
    title: 'Could not load customers',
    message,
    retryId: 'sp-retry',
  }))}</div></div>`);
  render('#customer-summary', '');
  setText('#result-count', '');
  $('#sp-retry')?.addEventListener('click', () => load({ force: true }));
  announce('Customers failed to load.');
}

function buildFilters(customers) {
  const fill = (selector, values, label) => {
    const el = $(selector);
    if (!el) return;
    el.innerHTML = html`<option value="">${label}</option>`
      + values.map((v) => html`<option value="${v}">${v}</option>`).join('');
  };
  fill('#filter-plan', [...new Set(customers.map((c) => c.plan))].sort(), 'All plans');
  fill('#filter-status', [...new Set(customers.map((c) => c.status))].sort(), 'All statuses');

  const sortEl = $('#sort-by');
  if (sortEl) {
    sortEl.innerHTML = Object.entries(SORTS)
      .map(([key, { label }]) => html`<option value="${key}">${label}</option>`).join('');
    sortEl.value = state.sort;
  }
}

/* ------------------------------------------------------------------ *
 * Render
 * ------------------------------------------------------------------ */

function apply() {
  const needle = state.search.trim().toLowerCase();

  const rows = state.all.filter((c) => {
    if (state.plan && c.plan !== state.plan) return false;
    if (state.status && c.status !== state.status) return false;
    if (!needle) return true;
    return [c.company, c.contact, c.industry, c.owner, c.city, c.country]
      .some((v) => String(v ?? '').toLowerCase().includes(needle));
  }).sort(SORTS[state.sort].compare);

  renderSummary(rows);
  renderGrid(rows);
  setText('#result-count', `${rows.length} of ${state.all.length} customers`);
}

function renderSummary(rows) {
  const arr = rows.reduce((a, c) => a + c.arr, 0);
  const seats = rows.reduce((a, c) => a + c.seats, 0);
  const avgHealth = rows.length ? rows.reduce((a, c) => a + c.health, 0) / rows.length : 0;
  const atRisk = rows.filter((c) => c.status === 'At Risk' || c.health < 50).length;

  const tile = (label, value, icon, variant) => html`
    <div class="col-6 col-xl-3">
      <article class="sp-kpi sp-kpi-${raw(variant)}">
        <div class="sp-kpi-body pb-3">
          <div class="sp-kpi-head">
            <h6 class="sp-kpi-label">${label}</h6>
            <span class="sp-kpi-icon"><i class="bi bi-${raw(icon)}"></i></span>
          </div>
          <p class="sp-kpi-value mb-0">${value}</p>
        </div>
      </article>
    </div>`;

  render('#customer-summary', [
    tile('Total ARR', fmt.currencyCompact(arr), 'cash-coin', 'primary'),
    tile('Seats', fmt.number(seats), 'people-fill', 'info'),
    tile('Avg health', fmt.percent(avgHealth, 0), 'heart-pulse-fill', 'success'),
    tile('Needs attention', fmt.number(atRisk), 'exclamation-triangle-fill', 'warning'),
  ].join(''));
}

function renderGrid(rows) {
  if (!rows.length) {
    render('#customer-grid', html`<div class="col-12">${raw(emptyState({
      icon: 'building',
      title: 'No customers match these filters',
      message: 'Clear the filters or try a different search term.',
    }))}</div>`);
    return;
  }

  render('#customer-grid', rows.map((c) => html`
    <div class="col-12 col-md-6 col-xl-4">
      <article class="sp-customer-card" tabindex="0" role="button"
               data-id="${c.id}" aria-label="View details for ${c.company}">
        <div class="sp-customer-card-head">
          <span class="sp-customer-card-logo" aria-hidden="true">${c.logoInitials}</span>
          <div class="min-w-0 flex-grow-1">
            <h6 class="sp-customer-card-name text-truncate">${c.company}</h6>
            <p class="sp-customer-card-industry text-truncate">${c.industry} &middot; ${c.city}</p>
          </div>
          ${raw(statusBadge(c.status))}
        </div>
        <div class="sp-customer-card-body">
          <dl class="sp-customer-card-stats">
            <div class="sp-customer-card-stat">
              <dt>ARR</dt><dd>${fmt.currencyCompact(c.arr)}</dd>
            </div>
            <div class="sp-customer-card-stat">
              <dt>Seats</dt><dd>${fmt.number(c.seats)}</dd>
            </div>
          </dl>

          <div class="sp-meter-label">
            <span>Health</span><span>${c.health}/100</span>
          </div>
          ${raw(progressBar(c.health, healthVariant(c.health), {
            height: 6, label: `Health score for ${c.company}`,
          }))}

          <div class="d-flex align-items-center justify-content-between mt-3">
            <span class="badge bg-light-primary">${c.plan}</span>
            <span class="sp-cell-sub">Renews ${fmt.dateShort(c.renewalDate)}</span>
          </div>
        </div>
      </article>
    </div>`).join(''));
}

function healthVariant(health) {
  if (health >= 70) return 'success';
  if (health >= 45) return 'warning';
  return 'danger';
}

/* ------------------------------------------------------------------ *
 * Detail modal
 * ------------------------------------------------------------------ */

function openDetail(id) {
  const c = state.all.find((x) => x.id === id);
  const modalEl = $('#customer-modal');
  if (!c || !modalEl) return;

  setText('#customer-modal-title', c.company);

  const field = (label, value) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const days = fmt.daysUntil(c.renewalDate);

  render('#customer-modal-body', html`
    <div class="d-flex align-items-center gap-3 mb-4">
      <span class="sp-customer-card-logo" aria-hidden="true">${c.logoInitials}</span>
      <div class="min-w-0">
        <h5 class="mb-1 text-truncate">${c.company}</h5>
        <p class="text-muted mb-0 small">${c.industry} &middot; ${c.city}, ${c.country}</p>
      </div>
      <span class="ms-auto">${raw(statusBadge(c.status))}</span>
    </div>

    <div class="sp-meter-label"><span>Health score</span><span>${c.health}/100</span></div>
    ${raw(progressBar(c.health, healthVariant(c.health), { height: 8, label: 'Health score' }))}

    <dl class="sp-detail-grid mt-4">
      ${raw(field('Plan', c.plan))}
      ${raw(field('Seats', fmt.number(c.seats)))}
      ${raw(field('MRR', fmt.currencyFull(c.mrr)))}
      ${raw(field('ARR', fmt.currencyFull(c.arr)))}
      ${raw(field('NPS', String(c.nps)))}
      ${raw(field('Customer since', fmt.date(c.since)))}
      ${raw(field('Renewal', `${fmt.date(c.renewalDate)} (${days >= 0 ? `in ${days} days` : `${Math.abs(days)} days overdue`})`))}
      ${raw(field('Account owner', c.owner))}
      ${raw(field('Region', c.region))}
    </dl>

    <hr class="my-4">

    <h6 class="font-bold mb-3">Primary contact</h6>
    <div class="d-flex align-items-center gap-3">
      ${raw(avatar(c.avatar, c.contact, 'lg'))}
      <div class="min-w-0">
        <p class="sp-cell-name mb-1">${c.contact}</p>
        <p class="sp-cell-sub mb-0">
          <a href="mailto:${c.email}" class="text-decoration-none">${c.email}</a>
          &middot; ${c.phone}
        </p>
      </div>
    </div>`);

  // Resolved at click time: Mazer's bundle sets window.bootstrap when app.js runs.
  const Modal = window.bootstrap?.Modal;
  if (!Modal) {
    console.warn('[SalesPulse] Bootstrap JS not available; cannot open the modal.');
    return;
  }
  Modal.getOrCreateInstance(modalEl).show();
}

/* ------------------------------------------------------------------ *
 * Events
 * ------------------------------------------------------------------ */

function bind() {
  $('#search-customers')?.addEventListener('input', debounce((e) => {
    state.search = e.target.value;
    apply();
  }, 220));

  $('#filter-plan')?.addEventListener('change', (e) => { state.plan = e.target.value; apply(); });
  $('#filter-status')?.addEventListener('change', (e) => { state.status = e.target.value; apply(); });
  $('#sort-by')?.addEventListener('change', (e) => { state.sort = e.target.value; apply(); });

  $('#clear-filters')?.addEventListener('click', () => {
    Object.assign(state, { search: '', plan: '', status: '' });
    ['#search-customers', '#filter-plan', '#filter-status'].forEach((sel) => {
      const el = $(sel);
      if (el) el.value = '';
    });
    apply();
    announce('Filters cleared.');
  });

  // Delegated: the grid is replaced on every filter change.
  const grid = $('#customer-grid');
  grid?.addEventListener('click', (e) => {
    const card = e.target.closest('.sp-customer-card');
    if (card) openDetail(card.dataset.id);
  });
  grid?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('.sp-customer-card');
    if (!card) return;
    e.preventDefault();
    openDetail(card.dataset.id);
  });
}

installAvatarFallback();
bind();
load();
