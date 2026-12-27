// Shared by behavior.test.mjs and make-golden.mjs.
// Computes a fingerprint of the worker's outward behavior using only its public entry point
// (worker.fetch), so it keeps working however the source is split into files.
// Offline: the database is a stub that returns nothing, and any network call throws.
import { createHash } from 'node:crypto';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const ORIGIN = 'https://tracker.invalid';

function stubDB() {
  const stmt = () => ({
    bind() { return this; },
    async first() { return null; },
    async all() { return { results: [] }; },
    async run() { return { success: true, meta: { changes: 0, last_row_id: 0 } }; },
    async raw() { return []; },
  });
  return { prepare: stmt, async batch(list) { return list.map(() => ({ results: [], meta: { changes: 0 } })); }, async exec() { return {}; } };
}

export function makeEnv() {
  return { APP_PASSWORD: 'pw-for-tests', SSO_SIGNING_KEY: 'signing-key-for-tests', DB: stubDB() };
}

export async function fingerprint(worker, probes) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => { throw new Error(`offline test: blocked network call to ${String(u).slice(0, 60)}`); };
  const realError = console.error;
  console.error = () => {};
  try {
    const env = makeEnv();
    const call = (method, path, headers = {}) =>
      worker.fetch(new Request(ORIGIN + path, { method, headers, body: ['GET', 'HEAD'].includes(method) ? undefined : '{}' }), env);
    const login = await worker.fetch(new Request(ORIGIN + '/api/auth/login', { method: 'POST', body: JSON.stringify({ password: env.APP_PASSWORD }) }), env);
    const cookie = (login.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
    if (login.status !== 200 || !cookie.includes('session=')) throw new Error('could not log in to the worker under test');

    const page = {};
    for (const [name, headers] of [['signed_out', {}], ['signed_in', { Cookie: cookie }]]) {
      const r = await call('GET', '/', headers);
      const body = await r.text();
      page[name] = { status: r.status, type: r.headers.get('Content-Type'), length: body.length, sha256: sha(body) };
    }
    const routes = [];
    for (const { method, path } of probes) {
      const out = { method, path };
      for (const [name, headers] of [['signed_out', {}], ['signed_in', { Cookie: cookie }]]) {
        let status;
        try { status = (await call(method, path, headers)).status; } catch (e) { status = 'threw ' + e.constructor.name; }
        out[name] = status;
      }
      routes.push(out);
    }
    const other = {};
    for (const [method, path] of [['GET', '/api/no-such-route'], ['OPTIONS', '/api/clients'], ['GET', '/portal/no-such-token'], ['GET', '/audit/x'], ['GET', '/anything/else']]) {
      const r = await call(method, path);
      other[`${method} ${path}`] = r.status;
    }
    return { page, routes, other };
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
  }
}
