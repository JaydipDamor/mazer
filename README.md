# SalesPulse CRM — a data-driven customisation of Mazer

A front-end skill assessment: take [Mazer](https://github.com/zuramai/mazer) — a free,
open-source Bootstrap 5 admin template — and adapt it into a working **Sales / CRM
dashboard** whose components are bound to external data rather than hard-coded markup.

> **Live demo:** _(set after the first deploy — see [Deployment](#deployment))_
> `https://<your-username>.github.io/mazer/`

Upstream Mazer is MIT licensed and remains credited in `LICENSE` and the page footer.

---

## Table of contents

- [What was built](#what-was-built)
- [Running it locally](#running-it-locally)
- [How the data binding works](#how-the-data-binding-works)
- [Pointing it at a real API](#pointing-it-at-a-real-api)
- [The data file](#the-data-file)
- [Theming](#theming)
- [What changed, file by file](#what-changed-file-by-file)
- [Design and engineering decisions](#design-and-engineering-decisions)
- [Accessibility](#accessibility)
- [Deployment](#deployment)
- [Known limitations](#known-limitations)

---

## What was built

Four pages, all rendered from a single JSON feed. Not one figure, row, chart or
avatar on these pages is written into the HTML.

| Page | File | What it demonstrates |
|---|---|---|
| **Sales Overview** | `src/index.html` | 4 KPI tiles with sparklines, a 3-series revenue area chart, a regional donut, a value-by-stage bar chart, a quota radial gauge, a top-deals table, a leaderboard, a lead-source breakdown and a time-ordered activity feed |
| **Leads** | `src/crm-leads.html` | A hand-built data table: debounced multi-field search, two data-derived filters, click-to-sort columns, pagination, CSV export, and filter state mirrored into the URL |
| **Pipeline** | `src/crm-deals.html` | A kanban board with native drag-and-drop **and** keyboard moves; column counts, column totals and the weighted forecast all recompute on every move |
| **Customers** | `src/crm-customers.html` | A responsive card grid with search, two filters and a sort control, plus a Bootstrap modal populated on demand from the selected record |

Every one of Mazer's original demo pages still works — nothing upstream was deleted.
They are grouped under a **"Mazer Reference"** heading in the sidebar.

Also included throughout: loading skeletons, empty states, error states with a working
retry, a dark mode that re-themes the charts live, and layouts that hold from 390 px to
1920 px.

---

## Running it locally

**Requirements:** Node 18+ (built and tested on Node 22).

```bash
git clone https://github.com/<your-username>/mazer.git
cd mazer

# See the note below — a plain `npm install` fails on this project.
npm install --legacy-peer-deps --ignore-scripts
npm rebuild esbuild

npm run dev       # dev server with HMR  -> http://localhost:5173
npm run build     # production build     -> ./dist
npm run preview   # serve ./dist         -> http://localhost:4173
```

### Why the install flags are needed

Two upstream problems bite on a clean `npm install`. Both are worked around rather than
papered over, and the same two steps are in the CI workflow:

1. **`--legacy-peer-deps`** — `package.json` pins `vite@5.0.2`, but
   `vite-plugin-static-copy@0.13.1` still declares a peer range of `vite ^3 || ^4`.
   npm's strict peer resolution refuses to install. (Mazer ships a `yarn.lock`; yarn is
   laxer here, which is why upstream does not hit this.)
2. **`--ignore-scripts`** — `summernote@0.8.20` has `"prepare": "husky install"`, and
   husky is not in the dependency tree, so the install aborts partway through.

`--ignore-scripts` is a blunt instrument: it also skips **esbuild's** postinstall, which
is what puts esbuild's platform binary in place. Without it Vite cannot start. Hence the
explicit `npm rebuild esbuild` afterwards, which runs that one package's scripts.

> `npm run build` also runs `prettier --write "dist/*.html"`. The upstream script used
> single quotes, which Windows does not strip, so the glob never matched and the build
> exited non-zero. Changed to double quotes — it now works on Windows, macOS and Linux.

> **Heads-up:** npm rewrites `yarn.lock` whenever it finds one, so `git status` will
> show it modified after an install. That churn is unrelated to this work — discard it
> with `git checkout -- yarn.lock` before committing. The lockfile is kept exactly as
> upstream ships it so the dependency diff against Mazer stays empty.

---

## How the data binding works

```
src/assets/static/data/crm.json      the data (copied verbatim into dist/)
            |
src/assets/js/crm/api.js             fetch + cache + timeout + retry + validation
            |
src/assets/js/crm/format.js          Intl-based currency / number / date / relative time
src/assets/js/crm/dom.js             escaping, templating, skeleton + empty + error states
src/assets/js/crm/charts.js          ApexCharts presets, one palette, live dark-mode retheme
            |
src/assets/js/crm/{dashboard,leads,deals,customers}.js    one controller per page
```

Each page ships **empty containers**, and its controller fills them:

```html
<!-- src/index.html -->
<section class="row g-3 mb-1" id="kpi-grid" aria-label="Key performance indicators"></section>
```

```js
// src/assets/js/crm/dashboard.js
const data = await getDataset();
fmt.configure(data.meta);          // locale + currency come from the data
renderKpis(data.kpis);             // tiles, deltas and sparklines, all derived
```

The rendering flow is deliberately uniform across all four pages:

1. **Skeleton** — shimmer placeholders go in first, so the layout never jumps from empty
   to full.
2. **Fetch** — through `api.js`, which memoises the in-flight promise, so the three
   `select()` calls on the Leads page cause exactly one network request.
3. **Render** — plain template literals; the browser's own parser is the "template
   engine", with no runtime framework.
4. **Failure** — any error produces a readable message plus a working **Try again**
   button, rather than a blank page and a console trace.

### Escaping

Everything interpolated into markup goes through the `html` tagged template in `dom.js`,
which escapes each value:

```js
import { html, raw } from './dom.js';
html`<p class="sp-cell-name">${lead.name}</p>`     // lead.name is escaped
html`<span class="badge bg-${raw(variant)}">...`   // raw() opts out for our own markup
```

The mock data is harmless today, but a real CRM renders names and notes typed by users.
The escaping is the default and `raw()` is the deliberate exception, so a field added
later is safe unless someone explicitly marks it otherwise.

### Derived values, not stored ones

Totals are computed from the records rather than read from a summary field, so they stay
correct when the data is filtered or a deal is dragged to a new stage:

```js
// src/assets/js/crm/deals.js
const weighted = open.reduce((a, d) => a + (d.value * d.probability) / 100, 0);
```

---

## Pointing it at a real API

`api.js` is the only module that calls `fetch`, and the switch is two constants:

```js
// Currently — a static fixture
const DATA_PATH = 'assets/static/data/';
export const ENDPOINTS = { dataset: 'crm.json' };

// A live REST API — replace the base and list the resources
const DATA_PATH = 'https://api.example.com/v1/';
export const ENDPOINTS = { dataset: 'dashboard', leads: 'leads', deals: 'deals' };
```

`select(name)` then changes from slicing one payload to `request(ENDPOINTS[name])`; no
page controller changes, because none of them know where the data came from.

You can also try a mock server **without rebuilding**, using the `?api=` override:

```bash
npx json-server --watch src/assets/static/data/crm.json --port 3000
```

then open `http://localhost:4173/crm-leads.html?api=http://localhost:3000/`.

`API_BASE` resolves against `document.baseURI` rather than a hardcoded path or
`import.meta.url`. Vite serves these modules from source in dev but bundles them into
`assets/compiled/js/` for production, so a module-relative path would differ between the
two — and resolving against the document also keeps it correct under a GitHub Pages
subpath like `/mazer/`.

---

## The data file

`src/assets/static/data/crm.json` (~77 KB) is a single object:

| Key | Shape | Used by |
|---|---|---|
| `meta` | locale, currency, `generatedAt` | every page (drives all formatting) |
| `user` | the signed-in rep | dashboard greeting |
| `kpis[]` | `{ label, value, format, delta, icon, color, sparkline[] }` | dashboard tiles |
| `revenueTrend` | `{ categories[], series[] }` | revenue area chart |
| `pipeline[]` / `stages[]` | stage totals, stage definitions | bar chart, kanban columns |
| `regions[]`, `sources[]` | aggregates | donut, lead-source bars |
| `reps[]` | 6 reps with quota and attainment | leaderboard, quota gauge |
| `deals[]` | 34 deals | top-deals table, kanban cards |
| `leads[]` | 64 leads | leads table |
| `customers[]` | 18 accounts | customer grid and modal |
| `activities[]` | 10 events, newest first | activity feed |

Each KPI carries its own `format` (`currency`, `percent`, `number`), so adding a tile is
a data change, not a code change. Activity entries store `action` / `subject` / `suffix`
as **plain text** rather than pre-built HTML, which is what lets the renderer escape them.

---

## Theming

Mazer declares every SCSS variable with `!default`, so the brand layer never edits
Mazer's files — it is simply imported first and wins:

```scss
// src/assets/scss/app.scss
@import "./brand";       // SalesPulse overrides  <- added
@import "./variables";   // Mazer's defaults
...
@import "./mazer";
@import "./salespulse";  // new components        <- added
```

- **`_brand.scss`** — palette (indigo `#4a62f5` + teal `#17c3b2`), surfaces, radii, sidebar
  and auth-page colours. Variables only; emits no CSS. Imported into the dark stylesheet too.
- **`_salespulse.scss`** — the new components, every class namespaced `sp-`.

Dark mode is handled with **CSS custom properties** (`--sp-surface`, `--sp-border`, …)
redefined under `html[data-bs-theme="dark"]`, so a single import covers both themes
instead of duplicating rules into Mazer's separate dark build.

ApexCharts renders to SVG and cannot inherit CSS variables, so `charts.js` keeps a
registry of live charts and a `MutationObserver` on `data-bs-theme` re-themes them in
place when the toggle flips — no reload, no redraw.

Because nothing upstream was edited, `git diff` against Mazer stays readable and pulling
a future Mazer release is a clean merge.

---

## What changed, file by file

### Added

```
src/crm-leads.html                     Leads page
src/crm-deals.html                     Pipeline (kanban) page
src/crm-customers.html                 Customers page
src/assets/static/data/crm.json        the dataset
src/assets/js/crm/api.js               data access layer
src/assets/js/crm/format.js            Intl formatters
src/assets/js/crm/dom.js               escaping, templating, UI states
src/assets/js/crm/charts.js            ApexCharts presets + theming
src/assets/js/crm/dashboard.js         page controllers
src/assets/js/crm/leads.js
src/assets/js/crm/deals.js
src/assets/js/crm/customers.js
src/assets/scss/_brand.scss            brand variable overrides
src/assets/scss/_salespulse.scss       new components
.github/workflows/deploy-pages.yml     CI build + Pages deploy
```

### Modified

| File | Change |
|---|---|
| `src/index.html` | Rewritten from a static "Profile Statistics" demo into the data-driven sales dashboard |
| `src/sidebar-items.json` | CRM section added at the top; Mazer's demo pages moved under "Mazer Reference" |
| `src/horizontal-menu-items.json` | Same CRM links, so the horizontal layout stays consistent |
| `src/layouts/sidebar.html` | Logo replaced with the SalesPulse brand lockup |
| `src/layouts/master.html` | Untouched — the new pages use its existing `content` / `js` blocks |
| `src/partials/footer.html` | Rebranded, keeping Mazer and author attribution |
| `src/assets/scss/app.scss` | Imports `_brand` (first) and `_salespulse` (last) |
| `src/assets/scss/themes/dark/app-dark.scss` | Imports `_brand` before Mazer's variables |
| `vite.config.js` | `web_title` → "SalesPulse CRM" |
| `package.json` | `prettify` glob quoted for Windows |

### Removed

| File | Why |
|---|---|
| `.github/workflows/demo.yml` | Upstream's deploy to a `docs` branch; conflicts with the Pages workflow |
| `.github/workflows/stale.yml` | A daily cron that comments on issues — noise on a fork |

`release.yml` was left alone (manual dispatch only).

---

## Design and engineering decisions

**No framework, no new runtime dependencies.** The brief is about adapting an existing
Bootstrap 5 codebase; adding React or Alpine would replace the thing being assessed. The
only new file type is ES modules, which Vite already bundles.

**The data table is hand-built.** Mazer ships both DataTables and simple-datatables, and
either would have been fewer lines — but both want to own the `<table>` markup and inject
their own wrappers, filter UI and pagination, which would have replaced Mazer's Bootstrap
styling with their own. Writing the filter/sort/paginate logic directly keeps the markup
Bootstrap-native and makes the data binding the visible part.

**Page scripts live in `src/assets/js/`, not `src/assets/static/js/`.** Mazer copies
`static/` verbatim and bundles `assets/js/`. Putting the CRM modules in `static/` meant
Vite both copied *and* bundled them — two copies of every file in `dist/`. Moving them
means one bundled, minified, code-split copy. The dataset stays in `static/` precisely
because it *should* be copied verbatim.

**Drag-and-drop is native, not dragula.** Mazer bundles dragula, but the HTML5 drag
events cover this cleanly, add nothing to the payload, and let the same `moveDeal()` path
be driven from the keyboard.

**Kanban moves are in-memory and reversible.** `moveDeal()` is written as the success
branch of an optimistic update, with the `PATCH` call commented at the point it would go.
A **Reset board** button restores the shipped data, and an "Unsaved changes" chip makes
the non-persistence honest rather than hidden.

### Two upstream bugs found and fixed

- **Charts rendered at roughly double height.** ApexCharts *appends* its SVG to the
  container instead of replacing the contents, so each loading skeleton stayed behind it.
  A 330 px chart occupied 590 px, and the dashboard was ~690 px taller than it should
  have been. `createChart()` now clears the container first.
- **`npm run build` failed on Windows** — see the `prettify` note above.

---

## Accessibility

- Sortable headers are focusable, driven by <kbd>Enter</kbd>/<kbd>Space</kbd>, and expose
  `aria-sort`.
- Kanban cards are focusable and move between stages with <kbd>←</kbd>/<kbd>→</kbd>, so
  the board is not mouse-only.
- Async results are announced through a polite live region (`announce()` in `dom.js`).
- Progress bars carry `role="progressbar"` with `aria-valuenow` and a descriptive label.
- Amber status badges use dark text — white on `#f6a609` is about 2.2:1 and fails WCAG AA.
- Avatar images fall back to initials via one delegated `error` listener, so no inline
  event handlers are emitted.
- `prefers-reduced-motion` disables the skeleton shimmer and card transitions.

---

## Deployment

Pushing to `main` builds the site and publishes `dist/` to GitHub Pages via
`.github/workflows/deploy-pages.yml`.

**One-time setup in the fork:** _Settings → Pages → Build and deployment → Source:_
**GitHub Actions**.

There is no `gh-pages` branch and no committed `dist/` — `dist/` stays in `.gitignore`
and CI builds from source on every push. The Vite config uses `base: './'`, and the data
path resolves against `document.baseURI`, so the site works both at a domain root and
under the `/mazer/` project subpath Pages serves (verified against both).

---

## Known limitations

Worth stating plainly, since this is an assessment:

- **Writes are not persisted.** Dragging a deal updates the in-memory model and every
  derived total, then stops; a reload restores the file. The API call that would persist
  it is marked in `deals.js`.
- **The dataset is a fixture.** It is generated once from a seeded PRNG, so the figures
  are self-consistent but static — `meta.generatedAt` is fixed, which is why the
  dashboard reads "Updated 2 hours ago" rather than tracking real time.
- **No automated test suite.** Verification was done by driving the built site in
  headless Chrome: rendering, search, sorting, pagination, URL state, kanban moves, the
  modal, and the error path, at desktop and mobile widths, in both themes and under a
  subpath. That is a check, not a regression suite — a real project would want Vitest
  plus Playwright.
- **Search is a plain substring match** over selected fields: no fuzzy matching, ranking
  or highlighting.
- **The whole dataset loads at once.** Fine at 64 leads; at 64,000 this needs server-side
  paging, which is the main reason `api.js` is shaped around per-resource endpoints.

---

## Credits

Built on [Mazer](https://github.com/zuramai/mazer) by [Saugi](https://saugi.me), MIT
licensed. Mazer's own README is preserved verbatim as
[`README_MAZER.md`](README_MAZER.md) (and `README_INDONESIAN.md` upstream).

All company names, people, figures and logos in the dataset are fictional.
