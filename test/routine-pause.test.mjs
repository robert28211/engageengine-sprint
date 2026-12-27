// Offline test for the Routine generation pause (2026-12-27).
// Fake database that records every SQL statement; fake fetch that refuses all network.
// Run:  node --test test/routine-pause.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

function fakeDB() {
  const sql = [];
  const stmt = (q) => ({
    bind() { return this; },
    async first() { sql.push(q); return null; },
    async all() { sql.push(q); return { results: [] }; },
    async run() { sql.push(q); return { meta: { changes: 0 } }; },
  });
  return { sql, prepare: stmt, async batch(list) { for (const s of list) await s.run(); return []; } };
}

async function runScheduled(vars) {
  const DB = fakeDB();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => { throw new Error(`test: unexpected network call to ${u}`); };
  const pending = [];
  try {
    await worker.scheduled({}, { DB, ...vars }, { waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
  } finally { globalThis.fetch = realFetch; }
  return DB.sql;
}

const touchesTasks = (q) => /\b(INSERT INTO|DELETE FROM|UPDATE)\s+(sprint_jobs|sprint_tasks|routine_generation|client_activity)\b/i.test(q);
const readsTemplates = (q) => /FROM sprint_templates WHERE is_routine=1/.test(q);
const heartbeat = (q) => /INSERT INTO pipeline_heartbeats[\s\S]*'sprint-routine'/.test(q);
const stampsDay = (q) => /INSERT INTO routine_state/.test(q);

test('paused: no generation, no cleanup, nothing written to jobs or tasks, heartbeat still written', async () => {
  const sql = await runScheduled({ ROUTINE_GENERATION: 'paused' });
  assert.equal(sql.filter(readsTemplates).length, 0, 'generation must not run');
  assert.equal(sql.filter(touchesTasks).length, 0, 'no job/task/activity writes or deletes');
  assert.equal(sql.filter(stampsDay).length, 0, 'last_gen_date is left alone');
  assert.equal(sql.filter(heartbeat).length, 1, 'heartbeat keeps the pause from reading as a dead pipeline');
});

test('not paused: the daily run still generates, as before', async () => {
  for (const vars of [{}, { ROUTINE_GENERATION: 'on' }]) {
    const sql = await runScheduled(vars);
    assert.equal(sql.filter(readsTemplates).length, 1, 'generation runs');
    assert.equal(sql.filter(stampsDay).length, 1, 'day is stamped');
    assert.equal(sql.filter(heartbeat).length, 1);
  }
});
