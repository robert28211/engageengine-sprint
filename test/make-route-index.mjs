// Writes docs/ROUTES.md from the live route table, so the index can never drift from the code.
//   node test/make-route-index.mjs
import { cpSync, mkdtempSync, appendFileSync, writeFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), 'sprint-index-'));
cpSync(join(root, 'src'), tmp, { recursive: true });
appendFileSync(join(tmp, 'worker.js'), '\nexport { ROUTES as __ROUTES_FOR_INDEX };\n');
const { __ROUTES_FOR_INDEX: ROUTES } = await import(join(tmp, 'worker.js'));

const home = {};      // handler function name -> file
const about = {};
for (const f of readdirSync(tmp).filter((f) => f.endsWith('.js') && f !== 'worker.js')) {
  const m = await import(join(tmp, f));
  for (const [k, v] of Object.entries(m)) if (typeof v === 'function') home[k] = f;
}
rmSync(tmp, { recursive: true, force: true });

const pretty = (re) => re.source.replace(/^\^/, '').replace(/\$$/, '').replace(/\\\//g, '/')
  .replace(/\((?:[^()\\]|\\.)*\)/g, (g) => (g.includes('0-9') ? ':number' : ':id'));
const byFile = {};
for (const r of ROUTES) {
  const text = r.handler.toString();
  const fn = r.handler.name && home[r.handler.name] ? r.handler.name : (text.match(/handle[A-Za-z]+/) || ['?'])[0];
  const file = home[fn] || '?';
  const auth = r.public ? 'checked inside the handler (public route)' : r.readKey ? 'session, or read key on GET' : 'session';
  (byFile[file] ||= []).push({ method: r.method, path: pretty(r.re), fn, auth });
}
const order = ['auth.js', 'clients.js', 'services.js', 'onboarding.js', 'routines.js', 'intake.js', 'portal.js', 'audits.js', 'activity.js', 'scoreboard.js', 'verdicts.js'];
let out = '# Route index\n\nGenerated from the route table in `src/worker.js` by `node test/make-route-index.mjs`. Do not edit by hand.\n\n'
  + `${ROUTES.length} routes. "Session" means the signed sign-in cookie. Routes marked public do their own check inside the handler: a shared secret, a portal token, or the sign-in password.\n`;
for (const f of [...order, ...Object.keys(byFile).filter((f) => !order.includes(f))]) {
  if (!byFile[f]) continue;
  out += `\n## \`src/${f}\`\n\n| Method | Path | Handler | Auth |\n|---|---|---|---|\n`;
  for (const r of byFile[f]) out += `| ${r.method} | \`${r.path}\` | \`${r.fn}\` | ${r.auth} |\n`;
}
out += '\n## Pages\n\n| Path | Served by |\n|---|---|\n| `/portal/:token` | `handlePortal` in `src/portal.js` |\n| `/audit/:id` | `handleAuditViewPage` in `src/audits.js` (session) |\n| anything else | the web app, `getHTML` in `src/page.js` |\n';
mkdirSync(join(root, 'docs'), { recursive: true });
writeFileSync(join(root, 'docs/ROUTES.md'), out);
console.log('wrote docs/ROUTES.md:', ROUTES.length, 'routes;', Object.entries(byFile).map(([f, v]) => `${f} ${v.length}`).join(', '));
