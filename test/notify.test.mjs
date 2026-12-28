// Offline test of the one phone alert Client Operations sends (a client warning sign).
// Fake database, fake fetch that records the request. Nothing leaves this machine.
// Run:  node --test test/notify.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notifyRobbie, alertFields, evaluateWarnings } from '../src/verdicts.js';

async function withFetch(fn, { fail = false, status = 200 } = {}) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (fail) throw new Error('relay down');
    calls.push({ url: String(url), headers: init.headers, raw: init.body, body: JSON.parse(init.body) });
    return new Response('{}', { status });
  };
  try { return { result: await fn(), calls }; } finally { globalThis.fetch = real; }
}

function fakeDB(signs) {
  const writes = [];
  const stmt = (q) => ({
    bind() { return this; },
    async first() { return /FROM sprint_clients/.test(q) ? { id: 'c1', name: 'Test Client' } : null; },
    async all() { return { results: /FROM client_warning_signs/.test(q) ? signs : [] }; },
    async run() { writes.push(q); return { meta: { changes: 1 } }; },
  });
  return { writes, prepare: stmt, async batch(list) { for (const s of list) await s.run(); return []; } };
}
const sign = (id, name, notified = null) => ({ id, sign: name, noted_on: '2026-12-20', note: 'a note', notified_at: notified });

test('with no extra fields the request is exactly the original one', async () => {
  const { result, calls } = await withFetch(() => notifyRobbie({ NOTIFY_KEY: 'k' }, 'hello\nworld'));
  assert.equal(result, true);
  assert.equal(calls[0].raw, JSON.stringify({ text: 'hello\nworld', source: 'sprint-verdicts' }));
  assert.equal(calls[0].url, 'https://ee-notify.robertlbutt.workers.dev/send');
  assert.equal(calls[0].headers['x-notify-key'], 'k');
});

test('extra fields ride along; they can never replace the text or the sender name', async () => {
  const { calls } = await withFetch(() => notifyRobbie({ NOTIFY_KEY: 'k' }, 'real', { severity: 'warning', event: 'needs_decision', run_id: 'r1', text: 'x', source: 'y' }));
  assert.deepEqual(calls[0].body, { text: 'real', source: 'sprint-verdicts', severity: 'warning', event: 'needs_decision', run_id: 'r1' });
});

test('missing, empty and non-text fields are left out', () => {
  assert.deepEqual(alertFields(undefined), {});
  assert.deepEqual(alertFields({ severity: '', event: ' ', run_id: 5 }), {});
  assert.deepEqual(alertFields({ severity: ' critical ' }), { severity: 'critical' });
});

test('no key means no send; a relay failure is false, never thrown; text still cut at 3000', async () => {
  assert.equal((await withFetch(() => notifyRobbie({}, 'x', { severity: 'info' }))).calls.length, 0);
  assert.equal((await withFetch(() => notifyRobbie({ NOTIFY_KEY: 'k' }, 'x'), { fail: true })).result, false);
  assert.equal((await withFetch(() => notifyRobbie({ NOTIFY_KEY: 'k' }, 'x'), { status: 502 })).result, false);
  const { calls } = await withFetch(() => notifyRobbie({ NOTIFY_KEY: 'k' }, 'a'.repeat(4000), { severity: 'info' }));
  assert.equal(calls[0].body.text.length, 3000);
});

test('one warning sign: same text as before, marked warning / needs_decision', async () => {
  const DB = fakeDB([sign(1, 'line_behind')]);
  const { result, calls } = await withFetch(() => evaluateWarnings({ DB, NOTIFY_KEY: 'k' }, 'c1'));
  assert.equal(calls.length, 1);
  const b = calls[0].body;
  assert.ok(b.text.startsWith('Warning sign: Test Client.\n- '));
  assert.ok(b.text.endsWith(': a note\nsprint.engageengine.cc → Verdicts'));
  assert.equal(b.source, 'sprint-verdicts');
  assert.equal(b.severity, 'warning');
  assert.equal(b.event, 'needs_decision');
  assert.match(b.run_id, /^sprint-warning-c1-\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(Object.keys(b), ['text', 'source', 'severity', 'event', 'run_id']);
  assert.equal(result.notified, true);
  assert.equal(result.job_created, null);
  assert.equal(DB.writes.filter((q) => /UPDATE client_warning_signs SET notified_at/.test(q)).length, 1);
});

test('two warning signs in 60 days: marked critical, call task still created', async () => {
  const DB = fakeDB([sign(1, 'line_behind', '2026-12-21 10:00:00'), sign(2, 'count_untrusted')]);
  const { result, calls } = await withFetch(() => evaluateWarnings({ DB, NOTIFY_KEY: 'k' }, 'c1'));
  const b = calls[0].body;
  assert.ok(b.text.startsWith('WARNING: Test Client has 2 warning signs in 60 days. Call the decision-maker within a week'));
  assert.equal(b.severity, 'critical');
  assert.equal(b.event, 'needs_decision');
  assert.ok(result.job_created);
  assert.equal(DB.writes.filter((q) => /INSERT INTO sprint_jobs/.test(q)).length, 1);
});

test('nothing new to tell: no send', async () => {
  const DB = fakeDB([sign(1, 'line_behind', '2026-12-21 10:00:00')]);
  const { calls } = await withFetch(() => evaluateWarnings({ DB, NOTIFY_KEY: 'k' }, 'c1'));
  assert.equal(calls.length, 0);
});
