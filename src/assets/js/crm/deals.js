/**
 * SalesPulse — Pipeline (kanban) page controller.
 *
 * Columns come from `data.stages`, cards from `data.deals`. Moving a card
 * between columns mutates the in-memory deal and recomputes every total, which
 * is the same code path a real `PATCH /deals/:id` response would take — the
 * write is simply not persisted here (see `moveDeal`).
 *
 * Drag-and-drop uses the native HTML5 API rather than Mazer's bundled dragula,
 * so the board adds no runtime dependency, and the same move is reachable from
 * the keyboard for anyone not using a mouse.
 */

import { getDataset, invalidate, ApiError } from './api.js';
import * as fmt from './format.js';
import {
  $, $$, html, raw, render, avatar,
  skeletonBlock, errorState, debounce, announce, installAvatarFallback,
} from './dom.js';

const STAGE_HEX = {
  secondary: '#9aa4b8',
  info: '#45aaf2',
  primary: '#4a62f5',
  warning: '#f6a609',
  success: '#16a34a',
  danger: '#f05454',
};

const state = {
  stages: [],
  deals: [],
  original: [],   // pristine copy, for Reset
  search: '',
  owner: '',
  dragId: null,
};

/* ------------------------------------------------------------------ *
 * Load
 * ------------------------------------------------------------------ */

async function load({ force = false } = {}) {
  if (force) invalidate();
  render('#kanban', skeletonBlock(360));

  try {
    const data = await getDataset();
    fmt.configure(data.meta);

    state.stages = data.stages;
    state.deals = data.deals.map((d) => ({ ...d }));
    state.original = data.deals.map((d) => ({ ...d }));

    buildOwnerFilter(data.deals);
    draw();
  } catch (error) {
    showError(error);
  }
}

function showError(error) {
  const message = error instanceof ApiError ? error.message : 'Unexpected error while loading the pipeline.';
  console.error('[SalesPulse] pipeline load failed', error);

  render('#kanban', html`<div class="sp-card p-3">${raw(errorState({
    title: 'Could not load the pipeline',
    message,
    retryId: 'sp-retry',
  }))}</div>`);
  render('#pipeline-summary', '');
  $('#sp-retry')?.addEventListener('click', () => load({ force: true }));
  announce('Pipeline failed to load.');
}

function buildOwnerFilter(deals) {
  const el = $('#filter-owner');
  if (!el) return;
  const owners = [...new Set(deals.map((d) => d.owner))].sort();
  el.innerHTML = html`<option value="">All owners</option>`
    + owners.map((o) => html`<option value="${o}">${o}</option>`).join('');
}

/* ------------------------------------------------------------------ *
 * Render
 * ------------------------------------------------------------------ */

function visibleDeals() {
  const needle = state.search.trim().toLowerCase();
  return state.deals.filter((d) => {
    if (state.owner && d.owner !== state.owner) return false;
    if (!needle) return true;
    return [d.company, d.name, d.contact, d.owner, d.city]
      .some((v) => String(v ?? '').toLowerCase().includes(needle));
  });
}

function draw() {
  const deals = visibleDeals();

  render('#kanban', state.stages.map((stage) => {
    const cards = deals.filter((d) => d.stage === stage.id);
    const total = cards.reduce((a, d) => a + d.value, 0);
    const accent = STAGE_HEX[stage.color] || STAGE_HEX.primary;

    return html`
      <section class="sp-kanban-col" data-stage="${stage.id}"
               style="--sp-col-accent:${raw(accent)}" aria-label="${stage.name}">
        <header class="sp-kanban-col-head">
          <h6 class="sp-kanban-col-title">
            <span class="sp-kanban-col-dot"></span>${stage.name}
          </h6>
          <span class="badge bg-light-secondary" data-count>${cards.length}</span>
        </header>
        <p class="sp-kanban-col-total mb-0" data-total>${fmt.currencyCompact(total)}</p>
        <div class="sp-kanban-col-body" data-dropzone>
          ${raw(cards.length
            ? cards.map(cardTemplate).join('')
            : '<p class="text-muted small text-center my-3 mb-0">Drop a deal here</p>')}
        </div>
      </section>`;
  }).join(''));

  renderSummary(deals);
  bindBoard();
}

function cardTemplate(deal) {
  const days = fmt.daysUntil(deal.closeDate);
  const urgency = days < 0 ? 'text-danger' : days <= 14 ? 'text-warning' : '';
  // Deal names are "<Company> — <Type>"; the company is already the heading,
  // so show only the part after the dash to save a line in a narrow column.
  const dealType = deal.name.includes('\u2014')
    ? deal.name.split('\u2014').pop().trim()
    : deal.name;

  return html`
    <article class="sp-kanban-card" draggable="true" tabindex="0"
             data-id="${deal.id}" role="listitem"
             aria-label="${deal.company}, ${fmt.currencyFull(deal.value)}. Use left and right arrow keys to change stage.">
      <h6 class="sp-kanban-card-title text-truncate">${deal.company}</h6>
      <p class="sp-kanban-card-company text-truncate">${dealType}</p>
      <div class="d-flex align-items-center gap-2">
        ${raw(avatar(deal.avatar, deal.contact, 'sm'))}
        <span class="sp-cell-sub text-truncate">${deal.contact}</span>
      </div>
      <div class="sp-kanban-card-meta">
        <span class="sp-kanban-card-value">${fmt.currencyCompact(deal.value)}</span>
        <span class="${raw(urgency)}">
          <i class="bi bi-calendar3 me-1"></i>${fmt.dateShort(deal.closeDate)}
        </span>
      </div>
    </article>`;
}

function renderSummary(deals) {
  const open = deals.filter((d) => d.stage !== 'closed-won');
  const totalValue = open.reduce((a, d) => a + d.value, 0);
  // Weighted forecast: each deal counted at its own probability.
  const weighted = open.reduce((a, d) => a + (d.value * d.probability) / 100, 0);
  const won = deals.filter((d) => d.stage === 'closed-won').reduce((a, d) => a + d.value, 0);
  const avg = open.length ? totalValue / open.length : 0;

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

  render('#pipeline-summary', [
    tile('Open pipeline', fmt.currencyCompact(totalValue), 'funnel-fill', 'primary'),
    tile('Weighted forecast', fmt.currencyCompact(weighted), 'graph-up-arrow', 'info'),
    tile('Closed won', fmt.currencyCompact(won), 'trophy-fill', 'success'),
    tile('Average deal', fmt.currencyCompact(avg), 'cash-stack', 'warning'),
  ].join(''));
}

/** Update just the counters on one column, so a move does not redraw the board. */
function refreshColumn(stageId) {
  const col = $(`.sp-kanban-col[data-stage="${CSS.escape(stageId)}"]`);
  if (!col) return;
  const ids = $$('.sp-kanban-card', col).map((c) => c.dataset.id);
  const total = ids.reduce((a, id) => a + (state.deals.find((d) => d.id === id)?.value || 0), 0);

  const count = $('[data-count]', col);
  if (count) count.textContent = String(ids.length);
  const totalEl = $('[data-total]', col);
  if (totalEl) totalEl.textContent = fmt.currencyCompact(total);

  // Restore the placeholder when a column empties out.
  const body = $('[data-dropzone]', col);
  if (body && !ids.length) {
    body.innerHTML = '<p class="text-muted small text-center my-3 mb-0">Drop a deal here</p>';
  }
}

/* ------------------------------------------------------------------ *
 * Moving a deal
 * ------------------------------------------------------------------ */

/**
 * Move a deal to a new stage.
 *
 * With a live API this is where the optimistic update would be confirmed:
 *   await api.patch(`deals/${id}`, { stage: toStage })
 * and rolled back if the request failed. Against the static fixture the change
 * lives in memory only — Reset restores the shipped data.
 */
function moveDeal(dealId, toStage) {
  const deal = state.deals.find((d) => d.id === dealId);
  if (!deal || deal.stage === toStage) return false;

  const stage = state.stages.find((s) => s.id === toStage);
  if (!stage) return false;

  const from = deal.stage;
  deal.stage = stage.id;
  deal.stageName = stage.name;

  refreshColumn(from);
  refreshColumn(toStage);
  renderSummary(visibleDeals());
  markDirty();

  announce(`${deal.company} moved to ${stage.name}.`);
  return true;
}

function markDirty() {
  const reset = $('#reset-board');
  if (reset) reset.disabled = false;
  const note = $('#board-dirty');
  if (note) note.classList.remove('d-none');
}

function resetBoard() {
  state.deals = state.original.map((d) => ({ ...d }));
  draw();
  const reset = $('#reset-board');
  if (reset) reset.disabled = true;
  $('#board-dirty')?.classList.add('d-none');
  announce('Board reset to the original data.');
}

/* ------------------------------------------------------------------ *
 * Drag and drop + keyboard
 * ------------------------------------------------------------------ */

function bindBoard() {
  $$('.sp-kanban-card').forEach((card) => {
    card.addEventListener('dragstart', (e) => {
      state.dragId = card.dataset.id;
      card.classList.add('is-dragging');
      e.dataTransfer.effectAllowed = 'move';
      // Required by Firefox for a drag to start at all.
      e.dataTransfer.setData('text/plain', card.dataset.id);
    });

    card.addEventListener('dragend', () => {
      card.classList.remove('is-dragging');
      state.dragId = null;
      $$('.sp-kanban-col').forEach((c) => c.classList.remove('is-dropzone'));
    });

    card.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const deal = state.deals.find((d) => d.id === card.dataset.id);
      if (!deal) return;

      const i = state.stages.findIndex((s) => s.id === deal.stage);
      const next = state.stages[i + (e.key === 'ArrowRight' ? 1 : -1)];
      if (!next) return;

      const id = deal.id;
      if (moveDeal(id, next.id)) {
        // The card must physically move between columns, then regain focus.
        const target = $(`.sp-kanban-col[data-stage="${CSS.escape(next.id)}"] [data-dropzone]`);
        if (target) {
          const placeholder = $('p', target);
          if (placeholder) placeholder.remove();
          target.appendChild(card);
          card.focus();
        }
      }
    });
  });

  $$('.sp-kanban-col').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      if (!state.dragId) return;
      e.preventDefault();                       // required to allow a drop
      e.dataTransfer.dropEffect = 'move';
      col.classList.add('is-dropzone');
    });

    col.addEventListener('dragleave', (e) => {
      // Ignore moves between the column's own children.
      if (col.contains(e.relatedTarget)) return;
      col.classList.remove('is-dropzone');
    });

    col.addEventListener('drop', (e) => {
      e.preventDefault();
      col.classList.remove('is-dropzone');

      const id = state.dragId || e.dataTransfer.getData('text/plain');
      if (!id) return;

      const card = $(`.sp-kanban-card[data-id="${CSS.escape(id)}"]`);
      const body = $('[data-dropzone]', col);
      if (!card || !body) return;

      const toStage = col.dataset.stage;
      const fromStage = state.deals.find((d) => d.id === id)?.stage;
      if (fromStage === toStage) return;

      const placeholder = $('p', body);
      if (placeholder) placeholder.remove();
      body.appendChild(card);
      moveDeal(id, toStage);
    });
  });
}

/* ------------------------------------------------------------------ *
 * Page controls
 * ------------------------------------------------------------------ */

function bind() {
  $('#search-deals')?.addEventListener('input', debounce((e) => {
    state.search = e.target.value;
    draw();
  }, 220));

  $('#filter-owner')?.addEventListener('change', (e) => {
    state.owner = e.target.value;
    draw();
  });

  $('#reset-board')?.addEventListener('click', resetBoard);
}

installAvatarFallback();
bind();
load();
