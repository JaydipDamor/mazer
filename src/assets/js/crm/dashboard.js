/**
 * SalesPulse — dashboard page controller.
 *
 * Every number, chart, row and avatar on this page comes from the dataset
 * fetched through `api.js`. The HTML ships only empty containers plus a
 * skeleton, so nothing is duplicated between markup and data.
 */

import { getDataset, invalidate, ApiError } from './api.js';
import * as fmt from './format.js';
import {
  $, html, raw, esc, render, avatar, progressBar,
  skeletonBlock, errorState, emptyState, announce, installAvatarFallback,
} from './dom.js';
import {
  areaChart, barChart, donutChart, sparkline, radialChart,
  watchTheme, PALETTE, destroyChart,
} from './charts.js';

/* Bootstrap colour name -> hex, for chart series that must match badges. */
const STAGE_HEX = {
  secondary: PALETTE.muted,
  info: PALETTE.info,
  primary: PALETTE.primary,
  warning: PALETTE.warning,
  success: '#16a34a',
  danger: PALETTE.danger,
};

const KPI_SPARK_IDS = [];

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */

async function load({ force = false } = {}) {
  if (force) invalidate();
  showLoading();

  try {
    const data = await getDataset();
    fmt.configure(data.meta);

    renderHeader(data);
    renderKpis(data.kpis);
    renderRevenue(data.revenueTrend);
    renderRegions(data.regions);
    renderPipeline(data.pipeline);
    renderTopDeals(data.deals);
    renderReps(data.reps);
    renderQuota(data.reps);
    renderSources(data.sources, data.leads.length);
    renderActivity(data.activities);

    announce('Dashboard updated.');
  } catch (error) {
    showError(error);
  }
}

function showLoading() {
  render('#kpi-grid', Array.from({ length: 4 }, () => html`
    <div class="col-12 col-sm-6 col-xl-3">
      <div class="sp-kpi"><div class="sp-kpi-body">${raw(skeletonBlock(96))}</div></div>
    </div>`).join(''));

  ['#chart-revenue', '#chart-regions', '#chart-pipeline', '#chart-quota']
    .forEach((sel) => { destroyChart(sel); render(sel, skeletonBlock(260)); });

  ['#reps-list', '#sources-list', '#activity-feed']
    .forEach((sel) => render(sel, skeletonBlock(220)));

  render('#deals-body', Array.from({ length: 5 }, () => html`
    <tr><td colspan="5"><span class="sp-skeleton sp-skeleton-text"></span></td></tr>`).join(''));
}

function showError(error) {
  const message = error instanceof ApiError
    ? error.message
    : 'An unexpected error occurred while rendering the dashboard.';
  console.error('[SalesPulse] dashboard load failed', error);

  const markup = errorState({
    title: 'Could not load dashboard data',
    message,
    retryId: 'sp-retry',
  });

  render('#kpi-grid', html`<div class="col-12"><div class="sp-card p-3">${raw(markup)}</div></div>`);
  ['#chart-revenue', '#chart-regions', '#chart-pipeline', '#chart-quota',
    '#reps-list', '#sources-list', '#activity-feed'].forEach((sel) => render(sel, ''));
  render('#deals-body', html`<tr><td colspan="5">${raw(emptyState({
    icon: 'wifi-off', title: 'No data', message: 'Reload once the data source is reachable.',
  }))}</td></tr>`);

  $('#sp-retry')?.addEventListener('click', () => load({ force: true }));
  announce('Dashboard failed to load.');
}

/* ------------------------------------------------------------------ *
 * Sections
 * ------------------------------------------------------------------ */

function renderHeader({ meta, user }) {
  const stamp = $('#sp-updated');
  if (stamp) {
    stamp.innerHTML = html`<i class="bi bi-clock-history"></i>
      <span>Updated ${fmt.relative(meta.generatedAt)}</span>`;
  }
  const greeting = $('#sp-greeting');
  if (greeting) greeting.textContent = `Welcome back, ${user.name.split(' ')[0]}`;
}

function renderKpis(kpis) {
  KPI_SPARK_IDS.length = 0;

  const markup = kpis.map((kpi) => {
    const sparkId = `spark-${kpi.id}`;
    KPI_SPARK_IDS.push({ id: sparkId, data: kpi.sparkline, color: STAGE_HEX[kpi.color] || PALETTE.primary });

    const dir = kpi.delta > 0 ? 'is-up' : kpi.delta < 0 ? 'is-down' : 'is-flat';
    const arrow = kpi.delta > 0 ? 'arrow-up-right' : kpi.delta < 0 ? 'arrow-down-right' : 'dash';

    return html`
      <div class="col-12 col-sm-6 col-xl-3">
        <article class="sp-kpi sp-kpi-${raw(esc(kpi.color))}">
          <div class="sp-kpi-body">
            <div class="sp-kpi-head">
              <h6 class="sp-kpi-label">${kpi.label}</h6>
              <span class="sp-kpi-icon"><i class="bi bi-${raw(esc(kpi.icon))}"></i></span>
            </div>
            <p class="sp-kpi-value">${fmt.byFormat(kpi.value, kpi.format)}</p>
            <p class="sp-kpi-foot">
              <span class="sp-delta ${raw(dir)}">
                <i class="bi bi-${raw(arrow)}"></i>${fmt.delta(kpi.delta)}
              </span>
              <span>vs last month</span>
            </p>
          </div>
          <div class="sp-kpi-spark" id="${sparkId}"></div>
        </article>
      </div>`;
  }).join('');

  render('#kpi-grid', markup);
  // Charts must be created after the containers are in the DOM.
  KPI_SPARK_IDS.forEach(({ id, data, color }) => sparkline(`#${id}`, { data, color }));
}

function renderRevenue(trend) {
  areaChart('#chart-revenue', {
    categories: trend.categories,
    series: trend.series,
    height: 330,
    formatter: (v) => fmt.currencyCompact(v),
  });
}

function renderRegions(regions) {
  donutChart('#chart-regions', {
    labels: regions.map((r) => r.name),
    data: regions.map((r) => r.value),
    height: 300,
    totalLabel: 'Pipeline',
    formatter: (v) => fmt.currencyCompact(v),
  });

  render('#regions-legend', regions.map((r) => html`
    <li class="d-flex align-items-center justify-content-between py-1">
      <span class="text-muted small">${r.name}</span>
      <span class="small"><strong>${fmt.currencyCompact(r.value)}</strong>
        <span class="text-muted ms-1">${fmt.percent(r.share)}</span></span>
    </li>`).join(''));
}

function renderPipeline(pipeline) {
  barChart('#chart-pipeline', {
    categories: pipeline.map((p) => p.stage),
    data: pipeline.map((p) => p.value),
    colors: pipeline.map((p) => STAGE_HEX[p.color] || PALETTE.primary),
    height: 300,
    formatter: (v) => fmt.currencyCompact(v),
  });
}

function renderQuota(reps) {
  const totalRevenue = reps.reduce((a, r) => a + r.revenue, 0);
  const totalQuota = reps.reduce((a, r) => a + r.quota, 0);
  const attainment = totalQuota ? (totalRevenue / totalQuota) * 100 : 0;

  radialChart('#chart-quota', {
    value: Number(attainment.toFixed(1)),
    label: 'Team quota',
    height: 250,
    color: attainment >= 100 ? '#16a34a' : attainment >= 75 ? PALETTE.primary : PALETTE.warning,
  });

  render('#quota-summary', html`
    <div class="d-flex justify-content-between small">
      <span class="text-muted">Closed</span>
      <strong>${fmt.currencyCompact(totalRevenue)}</strong>
    </div>
    <div class="d-flex justify-content-between small mt-1">
      <span class="text-muted">Target</span>
      <strong>${fmt.currencyCompact(totalQuota)}</strong>
    </div>`);
}

function renderTopDeals(deals) {
  const top = [...deals]
    .filter((d) => d.stage !== 'closed-won')
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);

  if (!top.length) {
    render('#deals-body', html`<tr><td colspan="5">${raw(emptyState({
      icon: 'briefcase', title: 'No open deals', message: 'Every deal is closed — nice work.',
    }))}</td></tr>`);
    return;
  }

  render('#deals-body', top.map((deal) => {
    const days = fmt.daysUntil(deal.closeDate);
    const urgency = days < 0 ? 'text-danger' : days <= 14 ? 'text-warning' : 'text-muted';

    return html`
      <tr>
        <td>
          <div class="sp-cell-person">
            ${raw(avatar(deal.avatar, deal.contact, 'md'))}
            <div class="text-truncate">
              <p class="sp-cell-name text-truncate">${deal.company}</p>
              <p class="sp-cell-sub text-truncate">${deal.contact}</p>
            </div>
          </div>
        </td>
        <td class="d-none d-lg-table-cell">
          <span class="badge bg-light-${raw(esc(stageVariant(deal.stage)))}">${deal.stageName}</span>
        </td>
        <td class="fw-bold">${fmt.currencyFull(deal.value)}</td>
        <td class="d-none d-md-table-cell" style="min-width:110px">
          ${raw(progressBar(deal.probability, stageVariant(deal.stage), {
            label: `Probability for ${deal.company}`,
          }))}
          <span class="sp-cell-sub">${fmt.percent(deal.probability, 0)} likely</span>
        </td>
        <td class="text-end ${raw(urgency)} small text-nowrap">${fmt.dateShort(deal.closeDate)}</td>
      </tr>`;
  }).join(''));
}

function stageVariant(stageId) {
  return {
    qualification: 'secondary',
    discovery: 'info',
    proposal: 'primary',
    negotiation: 'warning',
    'closed-won': 'success',
  }[stageId] || 'secondary';
}

function renderReps(reps) {
  const top = [...reps].sort((a, b) => b.revenue - a.revenue).slice(0, 5);

  render('#reps-list', top.map((rep, i) => html`
    <div class="sp-rep">
      <span class="sp-rep-rank ${raw(i === 0 ? 'is-top' : '')}">${i + 1}</span>
      ${raw(avatar(rep.avatar, rep.name, 'md'))}
      <div class="sp-rep-body">
        <p class="sp-rep-name text-truncate">${rep.name}</p>
        <p class="sp-rep-meta">${rep.deals} deals &middot; ${rep.region}</p>
      </div>
      <div class="sp-rep-value">
        <span class="sp-rep-amount">${fmt.currencyCompact(rep.revenue)}</span>
        <span class="sp-delta ${raw(rep.attainment >= 100 ? 'is-up' : 'is-down')}"
              style="font-size:.74rem">${fmt.percent(rep.attainment, 0)} of quota</span>
      </div>
    </div>`).join(''));
}

function renderSources(sources, totalLeads) {
  const max = Math.max(...sources.map((s) => s.count), 1);

  render('#sources-list', sources.map((s) => html`
    <div class="mb-3">
      <div class="d-flex justify-content-between mb-1">
        <span class="small fw-semibold">${s.name}</span>
        <span class="small text-muted">${s.count}
          <span class="ms-1">(${fmt.percent((s.count / totalLeads) * 100, 0)})</span></span>
      </div>
      ${raw(progressBar((s.count / max) * 100, 'primary', { height: 7, label: `${s.name} leads` }))}
    </div>`).join(''));
}

function renderActivity(activities) {
  render('#activity-feed', activities.slice(0, 7).map((a) => html`
    <li class="sp-activity-item">
      <span class="sp-activity-icon bg-${raw(esc(a.color))}"><i class="bi bi-${raw(esc(a.icon))}"></i></span>
      <div class="flex-grow-1 min-w-0">
        <p class="sp-activity-text">
          <strong>${a.actor}</strong> ${a.action} <strong>${a.subject}</strong>${raw(a.suffix ? ` ${esc(a.suffix)}` : '')}
          ${raw(a.amount ? html`<span class="text-muted">&middot; ${fmt.currencyCompact(a.amount)}</span>` : '')}
        </p>
        <span class="sp-activity-time">${fmt.relative(a.at)}</span>
      </div>
    </li>`).join(''));
}

/* ------------------------------------------------------------------ *
 * Wire up
 * ------------------------------------------------------------------ */

installAvatarFallback();
watchTheme();
$('#sp-refresh')?.addEventListener('click', (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  load({ force: true }).finally(() => { btn.disabled = false; });
});

load();
