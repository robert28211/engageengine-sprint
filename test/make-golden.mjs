// Regenerates test/golden/behavior.json from the CURRENT source.
// Run this only when behavior is meant to change, and review the diff of the golden file.
//   node test/make-golden.mjs            reuse the probe list already in the golden file
//   node test/make-golden.mjs --probes   rebuild the probe list from the route table first
import { cpSync, mkdtempSync, appendFileSync, readFileSync, writeFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fingerprint } from './fingerprint.mjs';

const root = new URL('..', import.meta.url).pathname;
const goldenPath = join(root, 'test/golden/behavior.json');
let probes;
if (process.argv.includes('--probes') || !existsSync(goldenPath)) {
  // The route table is not exported, so read it from a throwaway copy with an export appended.
  const tmp = mkdtempSync(join(tmpdir(), 'sprint-routes-'));
  cpSync(join(root, 'src'), join(tmp, 'src'), { recursive: true });
  const file = existsSync(join(tmp, 'src/routes.js')) ? 'src/routes.js' : 'src/worker.js';
  appendFileSync(join(tmp, file), '\nexport { ROUTES as __ROUTES_FOR_TEST };\n');
  const { __ROUTES_FOR_TEST: ROUTES } = await import(join(tmp, file));
  probes = ROUTES.map((r) => {
    const path = r.re.source.replace(/^\^/, '').replace(/\$$/, '').replace(/\\\//g, '/')
      .replace(/\((?:[^()\\]|\\.)*\)/g, (g) => (g.includes('0-9') ? '7' : 'x1'));
    if (!r.re.test(path)) throw new Error(`could not build a sample path for ${r.re}`);
    return { method: r.method, path };
  });
  rmSync(tmp, { recursive: true, force: true });
} else {
  probes = JSON.parse(readFileSync(goldenPath, 'utf8')).routes.map(({ method, path }) => ({ method, path }));
}
const worker = (await import(join(root, 'src/worker.js'))).default;
const fp = await fingerprint(worker, probes);
mkdirSync(join(root, 'test/golden'), { recursive: true });
writeFileSync(goldenPath, JSON.stringify(fp, null, 1) + '\n');
console.log(`wrote golden: ${fp.routes.length} routes, page ${fp.page.signed_in.length} / ${fp.page.signed_out.length} chars`);
