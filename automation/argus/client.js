'use strict';
/**
 * Argus HTTP client: the only place that talks to argus-api.breadfast.app (D4 phase 2).
 *
 * - Auth: the personal key in the `x-api-key` header (credentials.argus). The key is never put in a URL,
 *   an error message or a log line.
 * - Reads (GET) are retried on network errors, HTTP 5xx and 429, with a growing pause: Argus returns
 *   transient 500s (seen 27 Dec 2026). 4xx answers are final and are not retried.
 * - Every failure is an ArgusError with a stable `code`:
 *     AUTH (401, or /me saying authenticated:false) · FORBIDDEN (403) · NOT_FOUND (404) · CONFLICT (409)
 *     INVALID (400/422, or a bad key before any request) · TOO_LARGE (413) · RATE_LIMITED (429)
 *     UPSTREAM (5xx, network, retries exhausted)
 * - GET /me answers 200 even for a bad key; only `authenticated: true` proves the key works.
 *
 * Writes are not part of this phase; they arrive with read-back verification in D4 phase 4.
 */

const STATUS_CODE = { 400: 'INVALID', 401: 'AUTH', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 413: 'TOO_LARGE', 422: 'INVALID', 429: 'RATE_LIMITED' };

class ArgusError extends Error {
  constructor({ code, http = null, method = 'GET', route = '', message }) {
    super(message);
    this.name = 'ArgusError';
    this.code = code;
    this.http = http;
    this.method = method;
    this.route = route;
  }
}

const query = (q) => {
  const entries = Object.entries(q || {}).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return entries.length ? '?' + new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString() : '';
};

/**
 * @param {object} [opts]
 * @param {string} [opts.apiBase]   default credentials.argus.apiBase
 * @param {string} [opts.webBase]   default credentials.argus.webBase (used to build issue URLs)
 * @param {string} [opts.apiKey]    default credentials.argus.apiKey() — read lazily, on the first request
 * @param {Function} [opts.fetch]   injectable for tests
 * @param {number} [opts.retries]   attempts per read, default 3
 * @param {number} [opts.backoffMs] pause before attempt n is n × backoffMs, default 700
 * @param {Function} [opts.sleep]   injectable for tests
 */
function createClient(opts = {}) {
  const creds = opts.credentials || (opts.apiBase && opts.apiKey ? null : require('../config/credentials.js'));
  const apiBase = String(opts.apiBase || creds.argus.apiBase).replace(/\/+$/, '');
  const webBase = String(opts.webBase || (creds ? creds.argus.webBase : 'https://argus.breadfast.app')).replace(/\/+$/, '');
  const fetchImpl = opts.fetch || globalThis.fetch;
  const retries = Math.max(1, opts.retries ?? 3);
  const backoffMs = opts.backoffMs ?? 700;
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  let headers = null;
  const auth = () => (headers ||= opts.apiKey ? { 'x-api-key': opts.apiKey } : creds.argus.headers());
  let requests = 0;

  /** GET a route (e.g. "/issues/2059"); returns the parsed JSON body. Throws ArgusError. */
  async function get(route, q) {
    const url = apiBase + route + query(q);
    let last = null;
    for (let attempt = 1; attempt <= retries; attempt++) {
      let res;
      try {
        requests++;
        res = await fetchImpl(url, { method: 'GET', headers: { ...auth(), accept: 'application/json' } });
      } catch (e) {
        last = new ArgusError({ code: 'UPSTREAM', route, message: `GET ${route}: network error (${e.message})` });
        if (attempt < retries) { await sleep(backoffMs * attempt); continue; }
        throw last;
      }
      if (res.status >= 500 || res.status === 429) {
        last = new ArgusError({ code: res.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM', http: res.status, route,
          message: `GET ${route} → ${res.status} after ${attempt} attempt(s)` });
        if (attempt < retries) { await sleep(backoffMs * attempt); continue; }
        throw last;
      }
      const text = await res.text();
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = text; }
      if (res.status < 200 || res.status >= 300) {
        const why = body && typeof body === 'object' && body.error ? `: ${String(body.error).slice(0, 200)}` : '';
        throw new ArgusError({ code: STATUS_CODE[res.status] || 'UPSTREAM', http: res.status, route, message: `GET ${route} → ${res.status}${why}` });
      }
      return body;
    }
    throw last;
  }

  /** { authenticated, userId }. Never throws for a rejected key: the caller decides. */
  async function whoami() {
    const me = await get('/me');
    return { authenticated: !!(me && me.authenticated === true), userId: (me && me.user && me.user.id) || null };
  }

  /** whoami(), but a rejected key is an AUTH error. */
  async function requireAuth() {
    const w = await whoami();
    if (!w.authenticated) {
      throw new ArgusError({ code: 'AUTH', http: 200, route: '/me',
        message: 'the Argus key was not accepted: GET /me answered authenticated:false (it answers 200 even for a bad key)' });
    }
    return w;
  }

  return { apiBase, webBase, get, whoami, requireAuth, get requests() { return requests; } };
}

module.exports = { createClient, ArgusError };
