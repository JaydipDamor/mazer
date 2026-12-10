/**
 * SalesPulse — data access layer.
 *
 * Every page in the CRM reads through this module; no page touches `fetch`
 * directly. That means switching from the bundled JSON fixture to a live REST
 * API is a change to `API_BASE` + `ENDPOINTS` here, and nothing else.
 *
 * Static fixture (default)
 *   API_BASE  -> <site>/assets/static/data/
 *   ENDPOINTS -> { dataset: 'crm.json' }
 *
 * Live API
 *   API_BASE  -> 'https://api.example.com/v1/'
 *   ENDPOINTS -> { dataset: 'dashboard', leads: 'leads', deals: 'deals', ... }
 *   and `select()` below stops slicing one payload and starts calling
 *   `request(ENDPOINTS[name])` per resource.
 *
 * `API_BASE` is resolved against `document.baseURI` rather than hardcoded or
 * taken from `import.meta.url`. Vite bundles these modules to
 * `assets/compiled/js/` for production but serves them from source in dev, so
 * a module-relative path would differ between the two. Every HTML page sits at
 * the site root in both modes, so resolving against the document is stable —
 * and it keeps working under a GitHub Pages subpath such as `/mazer/`.
 *
 * A `?api=<url>` query parameter overrides it for quick demos against a mock
 * server without rebuilding.
 */

const DATA_PATH = 'assets/static/data/';

function defaultBase() {
  return new URL(DATA_PATH, document.baseURI).href;
}

/** Allow `?api=http://localhost:3000/` to point the UI at a mock REST server. */
function resolveBase() {
  try {
    const override = new URLSearchParams(window.location.search).get('api');
    if (override) return new URL(override, window.location.href).href;
  } catch {
    /* malformed override -> fall through to the bundled fixture */
  }
  return defaultBase();
}

export const API_BASE = resolveBase();

export const ENDPOINTS = {
  dataset: 'crm.json',
};

const REQUEST_TIMEOUT_MS = 10000;

/** In-flight/!resolved promise cache, keyed by endpoint path. */
const cache = new Map();

/** Thrown for any failure reaching or parsing an endpoint. */
export class ApiError extends Error {
  constructor(message, { status = 0, url = '', cause = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.url = url;
    this.cause = cause;
  }
}

/**
 * GET a JSON resource, with timeout and a single retry on transient failure.
 * @param {string} path endpoint path, relative to API_BASE
 * @returns {Promise<any>}
 */
async function request(path, { retries = 1 } = {}) {
  const url = new URL(path, API_BASE).href;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      throw new ApiError(`Request failed with status ${response.status}`, {
        status: response.status,
        url,
      });
    }
    return await response.json();
  } catch (error) {
    if (retries > 0 && !(error instanceof ApiError)) {
      // Network blip or timeout — one more go before surfacing it.
      return request(path, { retries: retries - 1 });
    }
    if (error instanceof ApiError) throw error;
    const reason = error?.name === 'AbortError'
      ? `Request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`
      : 'Could not reach the data source';
    throw new ApiError(reason, { url, cause: error });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch (and memoise) the full CRM dataset.
 * Concurrent callers share one in-flight request.
 * @returns {Promise<object>}
 */
export function getDataset() {
  const key = ENDPOINTS.dataset;
  if (!cache.has(key)) {
    const promise = request(key).then(validate).catch((error) => {
      cache.delete(key); // don't cache failures — let a retry re-fetch
      throw error;
    });
    cache.set(key, promise);
  }
  return cache.get(key);
}

/**
 * Fetch one collection from the dataset.
 * With a live API this becomes `request(ENDPOINTS[name])`.
 * @param {string} name e.g. 'leads', 'deals', 'customers'
 * @returns {Promise<any>}
 */
export async function select(name) {
  const dataset = await getDataset();
  if (!(name in dataset)) {
    throw new ApiError(`Dataset has no collection "${name}"`, { url: API_BASE });
  }
  return dataset[name];
}

/** Drop the cache so the next read re-fetches (used by the Refresh buttons). */
export function invalidate() {
  cache.clear();
}

/** Minimal shape check — a truncated or wrong file should fail loudly, early. */
function validate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError('Dataset is not a JSON object');
  }
  for (const key of ['meta', 'kpis', 'deals', 'leads']) {
    if (!(key in data)) {
      throw new ApiError(`Dataset is missing the "${key}" block`);
    }
  }
  return data;
}
