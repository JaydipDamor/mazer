/**
 * SalesPulse — ApexCharts wrapper.
 *
 * Responsibilities:
 *  - one brand palette and one base config, so every chart looks like a set;
 *  - a registry of live charts, re-themed in place when the user flips
 *    Mazer's dark-mode switch (ApexCharts cannot inherit CSS variables);
 *  - defensive construction: a missing container or a missing ApexCharts
 *    global degrades to a no-op instead of throwing and killing the page.
 *
 * ApexCharts is loaded as a global <script> by the page, matching how Mazer
 * ships its vendor extensions.
 */

export const PALETTE = {
  primary: '#4a62f5',
  accent: '#17c3b2',
  warning: '#f6a609',
  danger: '#f05454',
  info: '#45aaf2',
  muted: '#9aa4b8',
};

export const SERIES_COLORS = [
  PALETTE.primary,
  PALETTE.accent,
  PALETTE.warning,
  PALETTE.danger,
  PALETTE.info,
];

/** Live charts, so they can be re-themed or destroyed. */
const registry = new Map();

const isDark = () => document.documentElement.getAttribute('data-bs-theme') === 'dark';

/** Colours that must change with the theme (Apex renders to SVG, not CSS). */
function themeTokens() {
  return isDark()
    ? { foreColor: '#a8b2c7', grid: '#2c3448', tooltip: 'dark' }
    : { foreColor: '#64748b', grid: '#eaeef5', tooltip: 'light' };
}

/** Options shared by every chart in the app. */
function baseOptions() {
  const t = themeTokens();
  return {
    chart: {
      fontFamily: 'Nunito, system-ui, sans-serif',
      foreColor: t.foreColor,
      toolbar: { show: false },
      zoom: { enabled: false },
      animations: { enabled: true, easing: 'easeinout', speed: 500 },
      parentHeightOffset: 0,
    },
    colors: SERIES_COLORS,
    grid: {
      borderColor: t.grid,
      strokeDashArray: 4,
      padding: { left: 8, right: 8, top: 0 },
    },
    tooltip: { theme: t.tooltip },
    dataLabels: { enabled: false },
    legend: {
      position: 'top',
      horizontalAlign: 'right',
      markers: { width: 10, height: 10, radius: 10 },
      fontSize: '13px',
    },
    stroke: { curve: 'smooth', width: 3 },
    noData: {
      text: 'No data available',
      style: { color: t.foreColor, fontSize: '14px' },
    },
  };
}

/** Deep-merge plain objects (arrays are replaced, not concatenated). */
function merge(target, source) {
  const out = { ...target };
  for (const [key, value] of Object.entries(source || {})) {
    const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v);
    out[key] = isPlain(value) && isPlain(out[key]) ? merge(out[key], value) : value;
  }
  return out;
}

/**
 * Create (or recreate) a chart in `selector`.
 * @param {string} selector container selector
 * @param {object} options ApexCharts options, merged over the base config
 * @returns {object|null} the ApexCharts instance, or null if it could not render
 */
export function createChart(selector, options) {
  const el = document.querySelector(selector);
  if (!el) return null;

  if (typeof window.ApexCharts === 'undefined') {
    el.innerHTML = '<p class="text-muted small mb-0 py-4 text-center">Chart library unavailable</p>';
    return null;
  }

  destroyChart(selector);
  // ApexCharts *appends* its SVG rather than replacing the container's
  // contents, so any loading skeleton still sitting there would stack on top
  // of the chart and double the container's height. Clear it first.
  el.innerHTML = '';

  try {
    const config = merge(baseOptions(), options);
    const chart = new window.ApexCharts(el, config);
    chart.render();
    registry.set(selector, { chart, options });
    return chart;
  } catch (error) {
    console.error(`[SalesPulse] chart "${selector}" failed to render`, error);
    el.innerHTML = '<p class="text-muted small mb-0 py-4 text-center">Chart could not be rendered</p>';
    return null;
  }
}

/** Tear down one chart. */
export function destroyChart(selector) {
  const entry = registry.get(selector);
  if (entry) {
    try { entry.chart.destroy(); } catch { /* already gone */ }
    registry.delete(selector);
  }
}

/** Push the current theme's colours into every live chart. */
function retheme() {
  const t = themeTokens();
  for (const { chart } of registry.values()) {
    try {
      chart.updateOptions({
        chart: { foreColor: t.foreColor },
        grid: { borderColor: t.grid },
        tooltip: { theme: t.tooltip },
      }, false, false);
    } catch { /* chart was destroyed mid-update */ }
  }
}

/**
 * Watch Mazer's dark-mode toggle. Mazer flips `data-bs-theme` on <html>;
 * observing the attribute keeps this decoupled from its toggle markup.
 * Safe to call more than once.
 */
let watching = false;
export function watchTheme() {
  if (watching) return;
  watching = true;
  new MutationObserver((records) => {
    if (records.some((r) => r.attributeName === 'data-bs-theme')) retheme();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme'] });
}

/* ------------------------------------------------------------------ *
 * Chart presets
 * ------------------------------------------------------------------ */

/** Gradient area chart — revenue over time. */
export function areaChart(selector, { categories, series, height = 320, formatter }) {
  return createChart(selector, {
    chart: { type: 'area', height },
    series,
    xaxis: {
      categories,
      axisBorder: { show: false },
      axisTicks: { show: false },
      tooltip: { enabled: false },
    },
    yaxis: { labels: { formatter } },
    fill: {
      type: 'gradient',
      gradient: { shadeIntensity: 1, opacityFrom: 0.38, opacityTo: 0.02, stops: [0, 95, 100] },
    },
    stroke: { curve: 'smooth', width: [3, 2, 2], dashArray: [0, 0, 5] },
    tooltip: { y: { formatter } },
  });
}

/** Horizontal bar — pipeline value by stage. */
export function barChart(selector, { categories, data, height = 300, formatter, colors }) {
  return createChart(selector, {
    chart: { type: 'bar', height },
    series: [{ name: 'Value', data }],
    plotOptions: {
      bar: { horizontal: true, borderRadius: 5, barHeight: '58%', distributed: true },
    },
    colors: colors || SERIES_COLORS,
    legend: { show: false },
    xaxis: { categories, labels: { formatter } },
    tooltip: { y: { formatter } },
    grid: { padding: { left: 4, right: 12 } },
  });
}

/** Donut — share of revenue by region. */
export function donutChart(selector, { labels, data, height = 290, formatter, totalLabel = 'Total' }) {
  return createChart(selector, {
    chart: { type: 'donut', height },
    series: data,
    labels,
    stroke: { width: 0 },
    legend: { position: 'bottom', horizontalAlign: 'center' },
    plotOptions: {
      pie: {
        donut: {
          size: '70%',
          labels: {
            show: true,
            value: { fontSize: '20px', fontWeight: 700, formatter },
            total: {
              show: true,
              label: totalLabel,
              fontSize: '13px',
              formatter: (w) => (formatter
                ? formatter(w.globals.seriesTotals.reduce((a, b) => a + b, 0))
                : w.globals.seriesTotals.reduce((a, b) => a + b, 0)),
            },
          },
        },
      },
    },
    tooltip: { y: { formatter } },
  });
}

/** Tiny inline sparkline for a KPI tile. */
export function sparkline(selector, { data, color = PALETTE.primary, height = 54 }) {
  return createChart(selector, {
    chart: { type: 'area', height, sparkline: { enabled: true } },
    series: [{ name: 'Trend', data }],
    colors: [color],
    stroke: { curve: 'smooth', width: 2 },
    fill: {
      type: 'gradient',
      gradient: { shadeIntensity: 1, opacityFrom: 0.35, opacityTo: 0, stops: [0, 100] },
    },
    tooltip: { enabled: false },
  });
}

/** Radial gauge — quota attainment. */
export function radialChart(selector, { value, label, height = 260, color = PALETTE.primary }) {
  return createChart(selector, {
    chart: { type: 'radialBar', height },
    series: [Math.max(0, Math.min(150, Number(value) || 0))],
    labels: [label],
    colors: [color],
    plotOptions: {
      radialBar: {
        hollow: { size: '62%' },
        track: { background: isDark() ? '#2c3448' : '#eef1f8' },
        dataLabels: {
          name: { fontSize: '13px', offsetY: 22 },
          value: { fontSize: '26px', fontWeight: 700, offsetY: -14, formatter: (v) => `${v}%` },
        },
      },
    },
  });
}
