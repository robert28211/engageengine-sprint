// Behavior fingerprint: the web page (signed in and signed out) must be byte-for-byte what it was,
// and every route must still exist and answer with the same status, signed out and signed in.
// This is the safety net for splitting src/worker.js into files: a pure move changes nothing here.
// Offline. Run:  node --test test/behavior.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { fingerprint } from './fingerprint.mjs';

const golden = JSON.parse(readFileSync(new URL('./golden/behavior.json', import.meta.url), 'utf8'));
const now = await fingerprint(worker, golden.routes.map(({ method, path }) => ({ method, path })));
const key = (r) => `${r.method} ${r.path}`;

test('the web page is byte-for-byte unchanged, signed out and signed in', () => {
  assert.deepEqual(now.page, golden.page);
});

test('every route still exists and answers the same way', () => {
  const was = Object.fromEntries(golden.routes.map((r) => [key(r), [r.signed_out, r.signed_in]]));
  const is = Object.fromEntries(now.routes.map((r) => [key(r), [r.signed_out, r.signed_in]]));
  assert.deepEqual(is, was);
});

test('the set of routes reachable without signing in has not grown', () => {
  const open = (fp) => fp.routes.filter((r) => r.signed_out !== 401).map(key);
  assert.deepEqual(open(now), open(golden));
});

test('unknown paths, portal and audit pages answer as before', () => {
  assert.deepEqual(now.other, golden.other);
});
