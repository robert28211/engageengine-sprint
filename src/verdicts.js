// Verdicts and warning signs: proposals from the harnesses, approval, the scorecard, and the one alert Sprint sends.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.
import { handleActivityIngest } from "./activity.js";
import { money } from "./audits.js";
import { internalSecretOk } from "./auth.js";
import { __name, genId, json } from "./lib.js";

// ── Client Success Process: step 4 verdicts (build 3, 2026-11-13) ──────────
// Rules: vault Projects/Client Success Process.md. Tables: db/2026-11-13_success_process.sql.
// A row is never edited in place: a changed verdict supersedes the proposed row and a
// new approved row points back to it (supersedes_id).
export var VERDICT_LINE = new Set(["on_track", "behind", "reached", "not_set"]);
export var VERDICT_OTHER = new Set(["keep", "fix", "swerve", "kill", "too_early", "fix_tracking"]);
export var VERDICT_TYPES = new Set(["campaign", "service", "line"]);
export function verdictAllowed(type, v) {
  return type === "line" ? VERDICT_LINE.has(v) : VERDICT_OTHER.has(v);
}
__name(verdictAllowed, "verdictAllowed");
export var isPeriod = /* @__PURE__ */ __name((p) => /^\d{4}-\d{2}$/.test(p || ""), "isPeriod");
export var isDay = /* @__PURE__ */ __name((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || ""), "isDay");
export var asText = /* @__PURE__ */ __name((v, n = 2e3) => v == null ? null : (typeof v === "string" ? v : JSON.stringify(v)).slice(0, n), "asText");
// ── build 4 (2026-11-13): the month is owed work, and warning signs ──
// Services whose verdict the month cannot close without. Meta and the website are
// not required: the report harness does not judge them yet (see verdicts.py).
export var VERDICT_REQUIRED = { gads: { label: "Google Ads", match: (k) => k.startsWith("gads:") },
  gbp: { label: "Business Profile", match: (k) => k === "gbp" || k.startsWith("gbp:") },
  seo: { label: "SEO", match: (k) => k === "seo" } };
export var WARNING_SIGNS = {
  line_behind: "Success line behind two months running",
  count_untrusted: "Tracking cannot be trusted for a second month",
  cut_pause_cancel: "Asked to cut, pause or cancel",
  bill_or_late: "Questioned a bill or paid late",
  other_agency: "Another agency in the picture",
  silence: "No answer to the monthly question two months running",
  leads_wrong: "Says the leads are wrong or not answered on their side"
};
export function verdictCoverage(rows, activeServices) {
  const live = rows.filter((r) => r.status !== "superseded");
  const approvedKeys = live.filter((r) => r.status === "approved").map((r) => r.subject_key);
  const missing = [];
  if (!approvedKeys.includes("line")) missing.push("Success line");
  for (const s of activeServices) {
    const req = VERDICT_REQUIRED[s];
    if (req && !approvedKeys.some(req.match)) missing.push(req.label);
  }
  const proposed = live.filter((r) => r.status === "proposed").length;
  return { missing, proposed, complete: !missing.length && !proposed };
}
__name(verdictCoverage, "verdictCoverage");
export async function activeServicesFor(env, clientIds) {
  const out = {};
  if (!clientIds.length) return out;
  const ph = clientIds.map(() => "?").join(",");
  const rs = await env.DB.prepare(`SELECT client_id, service FROM client_services WHERE status = 'active' AND client_id IN (${ph})`).bind(...clientIds).all();
  for (const r of rs.results || []) (out[r.client_id] = out[r.client_id] || []).push(r.service);
  return out;
}
__name(activeServicesFor, "activeServicesFor");
// Shared alert format (ee-notify ALERTS.md): optional severity, event and run_id ride along
// with the message. The text is sent exactly as before. Missing or non-text fields are left out.
export function alertFields(meta) {
  const out = {};
  for (const k of ["severity", "event", "run_id"]) {
    const v = meta && meta[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  return out;
}
__name(alertFields, "alertFields");
export async function notifyRobbie(env, text, meta) {
  if (!env.NOTIFY_KEY) return false;
  try {
    const r = await fetch("https://ee-notify.robertlbutt.workers.dev/send", { method: "POST",
      headers: { "Content-Type": "application/json", "x-notify-key": env.NOTIFY_KEY, "User-Agent": "engageengine-sprint" },
      body: JSON.stringify({ text: String(text).slice(0, 3e3), source: "sprint-verdicts", ...alertFields(meta) }) });
    return r.ok;
  } catch { return false; }
}
__name(notifyRobbie, "notifyRobbie");
// After any approval: close the month's Routine step when the month is complete,
// record the two signs the verdicts themselves reveal, then evaluate warnings.
export async function afterVerdictApproval(env, clientId, period) {
  const out = { step_closed: 0, signs_added: [] };
  const rows = (await env.DB.prepare("SELECT subject_key, status FROM client_verdicts WHERE client_id = ? AND period = ?").bind(clientId, period).all()).results || [];
  const svc = (await activeServicesFor(env, [clientId]))[clientId] || [];
  const cov = verdictCoverage(rows, svc);
  out.coverage = cov;
  if (cov.complete && period === new Date().toISOString().slice(0, 7)) {
    const sec = env.SESSION_LOG_SECRET || env.INTERNAL_AUDIT_SECRET || env.ROSTER_READ_SECRET;
    if (sec) {
      const res = await handleActivityIngest(new Request("https://internal/api/internal/activity", { method: "POST",
        headers: { "Content-Type": "application/json", "X-Internal-Secret": sec },
        body: JSON.stringify({ tool: "verdicts", kind: "approved", client_id: clientId, summary: `Step 4 verdicts approved for ${period}` }) }), env);
      out.step_closed = (await res.json().catch(() => ({}))).auto_completed || 0;
    }
  }
  // auto signs, from the two most recent months that have approved verdicts
  const hist = (await env.DB.prepare("SELECT period, subject_type, verdict FROM client_verdicts WHERE client_id = ? AND status = 'approved' ORDER BY period DESC").bind(clientId).all()).results || [];
  const periods = [...new Set(hist.map((h) => h.period))].slice(0, 2);
  if (periods.length === 2) {
    const linePer = (p) => (hist.find((h) => h.period === p && h.subject_type === "line") || {}).verdict;
    const tracking = (p) => hist.some((h) => h.period === p && h.verdict === "fix_tracking");
    const auto = [];
    if (linePer(periods[0]) === "behind" && linePer(periods[1]) === "behind") auto.push("line_behind");
    if (tracking(periods[0]) && tracking(periods[1])) auto.push("count_untrusted");
    for (const s of auto) {
      const r = await env.DB.prepare("INSERT OR IGNORE INTO client_warning_signs (client_id, sign, period, note, source, created_by) VALUES (?, ?, ?, ?, 'auto', 'verdicts')")
        .bind(clientId, s, periods[0], `From approved verdicts, ${periods[1]} and ${periods[0]}`).run();
      if (r.meta?.changes) out.signs_added.push(s);
    }
  }
  if (out.signs_added.length) out.warnings = await evaluateWarnings(env, clientId);
  return out;
}
__name(afterVerdictApproval, "afterVerdictApproval");
// One open sign: Robbie is told (WhatsApp via ee-notify, and the Verdicts tab).
// Two within 60 days: a "call the decision-maker" job, once, until it is done.
export async function evaluateWarnings(env, clientId) {
  const client = await env.DB.prepare("SELECT id, name FROM sprint_clients WHERE id = ?").bind(clientId).first();
  if (!client) return { open: 0 };
  const open = (await env.DB.prepare("SELECT id, sign, noted_on, note, notified_at FROM client_warning_signs WHERE client_id = ? AND status = 'open' AND noted_on >= date('now', '-60 days') ORDER BY noted_on").bind(clientId).all()).results || [];
  const res = { open: open.length, job_created: null, notified: false };
  const fresh = open.filter((s) => !s.notified_at);
  if (!fresh.length) return res;
  if (open.length >= 2) {
    const existing = await env.DB.prepare("SELECT id FROM sprint_jobs WHERE client_id = ? AND type = 'warning-call' AND status != 'Complete' LIMIT 1").bind(clientId).first();
    if (!existing) {
      const jobId = genId("job");
      const due = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
      const list = open.map((s) => `${WARNING_SIGNS[s.sign] || s.sign} (${s.noted_on})`).join("; ");
      await env.DB.batch([
        env.DB.prepare("INSERT INTO sprint_jobs (id, client_id, name, type, status, notes, assigned_to, due_date, created_at, updated_at) VALUES (?, ?, ?, 'warning-call', 'Active', ?, 'Robbie', ?, date('now'), date('now'))")
          .bind(jobId, clientId, `Call the decision-maker: ${client.name}`, `Two warning signs within 60 days: ${list}`, due),
        env.DB.prepare("INSERT INTO sprint_tasks (id, job_id, client_id, task_id, notes, status, assigned_to, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'Not Started', 'Robbie', ?, date('now'), date('now'))")
          .bind(genId("task"), jobId, clientId, `warning-call-${jobId}`, `Call the person who signs and pays (not the day-to-day contact) within a week. Signs: ${list}`, due)
      ]);
      res.job_created = jobId;
    }
  }
  const lines = fresh.map((s) => `- ${WARNING_SIGNS[s.sign] || s.sign}${s.note ? ": " + s.note : ""}`).join("\n");
  const head = open.length >= 2
    ? `WARNING: ${client.name} has ${open.length} warning signs in 60 days. Call the decision-maker within a week (task added in the Tracker).`
    : `Warning sign: ${client.name}.`;
  res.notified = await notifyRobbie(env, `${head}\n${lines}\nsprint.engageengine.cc → Verdicts`,
    { severity: open.length >= 2 ? "critical" : "warning", event: "needs_decision", run_id: `sprint-warning-${clientId}-${new Date().toISOString().slice(0, 10)}` });
  if (res.notified) {
    const ph = fresh.map(() => "?").join(",");
    await env.DB.prepare(`UPDATE client_warning_signs SET notified_at = datetime('now') WHERE id IN (${ph})`).bind(...fresh.map((s) => s.id)).run();
  }
  return res;
}
__name(evaluateWarnings, "evaluateWarnings");
export async function handleWarningCreate(request, env) {
  const b = await request.json().catch(() => ({}));
  if (!b.client_id || !WARNING_SIGNS[b.sign]) return json({ error: "client_id and a known sign required", signs: Object.keys(WARNING_SIGNS) }, 400);
  if (b.sign === "line_behind" || b.sign === "count_untrusted") return json({ error: "that sign is detected from approved verdicts, not logged by hand" }, 400);
  const day = b.noted_on || new Date().toISOString().slice(0, 10);
  if (!isDay(day)) return json({ error: "noted_on must be YYYY-MM-DD" }, 400);
  const c = await env.DB.prepare("SELECT id FROM sprint_clients WHERE id = ? AND archived = 0").bind(String(b.client_id)).first();
  if (!c) return json({ error: "unknown or archived client" }, 404);
  const r = await env.DB.prepare("INSERT INTO client_warning_signs (client_id, sign, noted_on, note, source, created_by) VALUES (?, ?, ?, ?, 'manual', 'tracker')")
    .bind(c.id, b.sign, day, b.note ? String(b.note).slice(0, 500) : null).run();
  const ev = await evaluateWarnings(env, c.id);
  return json({ ok: true, id: r.meta?.last_row_id || null, ...ev });
}
__name(handleWarningCreate, "handleWarningCreate");
export async function handleWarningResolve(request, env, id) {
  const b = await request.json().catch(() => ({}));
  const r = await env.DB.prepare("UPDATE client_warning_signs SET status = 'resolved', resolved_on = date('now'), resolution = ? WHERE id = ? AND status = 'open'")
    .bind(b.resolution ? String(b.resolution).slice(0, 500) : null, id).run();
  if (!r.meta?.changes) return json({ error: "not found or already resolved" }, 404);
  return json({ ok: true });
}
__name(handleWarningResolve, "handleWarningResolve");
// Scorecard (build 6): one page across every Routine client. Every figure is one the
// monthly report pulled and Robbie approved; each row names the account, the window
// and the date the report ran. Nothing is computed here beyond counts.
export async function handleScorecard(request, env) {
  const e = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const [clients, lines, verdicts, ids] = await Promise.all([
    env.DB.prepare("SELECT id, name FROM sprint_clients WHERE archived = 0 AND stage = 'routine' ORDER BY name").all(),
    env.DB.prepare("SELECT client_id, scope, unit, per, target_value, target_date, cpl_bar, approved_at FROM client_success_line WHERE status = 'approved'").all(),
    env.DB.prepare("SELECT client_id, period, subject_type, subject_key, verdict, metrics, provenance, window_start, window_end, created_at FROM client_verdicts WHERE status = 'approved' ORDER BY period").all(),
    env.DB.prepare("SELECT client_id, gads_cid FROM client_platform_ids").all()
  ]);
  const cs = clients.results || [];
  const lineBy = {}; for (const l of lines.results || []) lineBy[l.client_id] = l;
  const cidBy = {}; for (const r of ids.results || []) cidBy[r.client_id] = r.gads_cid;
  const vBy = {}; for (const v of verdicts.results || []) (vBy[v.client_id] = vBy[v.client_id] || []).push(v);
  const svcBy = await activeServicesFor(env, cs.map((c) => c.id));
  const month = new Date().toISOString().slice(0, 7);
  const split = { keep: 0, fix: 0, swerve: 0, kill: 0, too_early: 0, fix_tracking: 0 };
  const status = { on_track: 0, behind: 0, reached: 0, not_set: 0 };
  let cycled = 0, beats = 0, withCpl = 0;
  const rows = cs.map((c) => {
    const vs = vBy[c.id] || [];
    const periods = [...new Set(vs.map((v) => v.period))];
    const complete = periods.filter((p) => verdictCoverage(vs.filter((v) => v.period === p).map((v) => ({ subject_key: v.subject_key, status: "approved" })), svcBy[c.id] || []).complete);
    if (complete.length) cycled++;
    for (const v of vs) if (v.period === month && split[v.verdict] != null) split[v.verdict]++;
    const lineRows = vs.filter((v) => v.subject_type === "line");
    const lastLine = lineRows[lineRows.length - 1];
    const line = lineBy[c.id];
    if (line && lastLine && status[lastLine.verdict] != null) status[lastLine.verdict]++;
    let cpl = null;
    for (let i = lineRows.length - 1; i >= 0 && !cpl; i--) {
      try { const m = JSON.parse(lineRows[i].metrics || "{}"); if (m.cpl && m.cpl.actual) cpl = { ...m.cpl, row: lineRows[i] }; } catch { }
    }
    if (cpl && cpl.benchmark) { withCpl++; if (cpl.actual <= cpl.benchmark) beats++; }
    let prov = {}; try { prov = JSON.parse((cpl && cpl.row.provenance) || "{}") || {}; } catch { }
    return { c, line, lastLine, complete, cpl, acct: prov.gads_customer_id || cidBy[c.id] || null, monthRows: vs.filter((v) => v.period === month) };
  });
  const goal = (l) => l ? `${l.target_value} ${e(l.unit)} a ${e(l.per)}${l.scope && l.scope !== "account" ? " from " + e(String(l.scope).replace(/\s*,\s*/, " in ")) : ""} by ${e(l.target_date)}` : "";
  const label = { on_track: "On track", behind: "Behind", reached: "Reached", not_set: "Not yet called" };
  const money = (v) => v == null ? "" : "$" + Number(v).toFixed(2);
  const mix = (rs) => { const n = {}; for (const r of rs) if (r.subject_type !== "line") n[r.verdict] = (n[r.verdict] || 0) + 1; return Object.entries(n).map(([k, v]) => `${v} ${k.replace("_", " ")}`).join(", "); };
  const withLine = rows.filter((r) => r.line).length;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Client Success Scorecard</title><style>
body{font-family:Arial,Helvetica,sans-serif;color:#1d1d1f;background:#f5f5f7;margin:0;padding:24px 16px;font-size:13px;line-height:1.45}
.wrap{max-width:1100px;margin:0 auto}h1{font-size:22px;margin:0}.sub{color:#707070;font-size:12px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:18px 0}
.tile{background:#fff;border:1px solid #d6d6d6;border-radius:8px;padding:12px}.tile b{display:block;font-size:24px}
.tile span{font-size:11px;color:#707070;text-transform:uppercase;letter-spacing:.8px}
h2{font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#707070;margin:22px 0 8px}
.tbl{overflow-x:auto;background:#fff;border:1px solid #d6d6d6;border-radius:8px}
table{border-collapse:collapse;width:100%;min-width:760px}td,th{border-bottom:1px solid #e8e8ed;padding:8px 10px;text-align:left;vertical-align:top}
th{font-size:11px;color:#707070;font-weight:600;background:#fafafa}.muted{color:#777779}.alert{color:#b64400;font-weight:700}
.note{font-size:12px;color:#707070;margin-top:14px;max-width:820px}</style></head><body><div class="wrap">
<h1>Client Success Scorecard</h1><div class="sub">Internal &middot; ${new Date().toISOString().slice(0, 10)} &middot; ${cs.length} clients on the Routine</div>
<div class="tiles">
<div class="tile"><b>${withLine}</b><span>with a success line</span></div>
<div class="tile"><b>${status.on_track + status.reached}</b><span>on track or reached</span></div>
<div class="tile"><b>${status.behind}</b><span>behind</span></div>
<div class="tile"><b>${cycled}</b><span>through a full monthly cycle</span></div>
<div class="tile"><b>${withCpl ? beats + " of " + withCpl : "0"}</b><span>beat their cost-per-lead benchmark</span></div>
</div>
<h2>This month's approved verdicts (${month})</h2>
<div>${Object.entries(split).map(([k, v]) => `${v} ${k.replace("_", " ")}`).join(" &middot; ")}</div>
<h2>Every client</h2><div class="tbl"><table><tr><th>Client</th><th>Goal</th><th>Status</th><th>Months complete</th><th>This month</th><th>Cost per call or form vs benchmark</th><th>Source</th></tr>
${rows.map((r) => `<tr><td>${e(r.c.name)}</td>
<td>${r.line ? goal(r.line) : '<span class="muted">No success line</span>'}</td>
<td>${r.line ? (r.lastLine ? (r.lastLine.verdict === "behind" ? `<span class="alert">${label.behind}</span>` : label[r.lastLine.verdict] || e(r.lastLine.verdict)) : '<span class="muted">No verdict yet</span>') : ""}</td>
<td>${r.complete.length || '<span class="muted">0</span>'}</td>
<td>${mix(r.monthRows) || '<span class="muted">none approved</span>'}</td>
<td>${r.cpl ? `${money(r.cpl.actual)} vs ${money(r.cpl.benchmark)}${r.cpl.benchmark ? (r.cpl.actual <= r.cpl.benchmark ? " &middot; beats it" : ' &middot; <span class="alert">above it</span>') : ""}` : '<span class="muted">not measured</span>'}</td>
<td class="muted">${r.cpl ? `Google Ads ${e(r.acct || "account not pinned")}, ${e(r.cpl.row.window_start || "")} to ${e(r.cpl.row.window_end || "")}, report run ${e(String(r.cpl.row.created_at || "").slice(0, 10))}` : ""}</td></tr>`).join("")}
</table></div>
<div class="note">How this is counted. Every figure comes from a monthly report run and a verdict Robbie approved; nothing on this page is pulled or computed separately. Status is the latest approved success-line verdict. A month counts as complete when the success line and every active Google Ads, Business Profile and SEO service have an approved verdict (services as they stand today). Cost per call or form counts calls and forms on all conversions, against the sourced benchmark the report used. Internal only: the client-facing version is built from this page and carries no dollar figures except a cost per lead beside a benchmark the client beats.</div>
</div></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
__name(handleScorecard, "handleScorecard");
// Quarterly conversation prep sheet (build 5): one printable page per client for
// Robbie's 20-minute call with the person who signs and pays.
export async function handleVerdictPrep(request, env, clientId) {
  const e = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const c = await env.DB.prepare("SELECT id, name FROM sprint_clients WHERE id = ?").bind(clientId).first();
  if (!c) return new Response("Client not found", { status: 404 });
  const [line, rows, signs, calls] = await Promise.all([
    env.DB.prepare("SELECT * FROM client_success_line WHERE client_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 1").bind(clientId).first(),
    env.DB.prepare("SELECT period, subject_type, subject_key, subject_name, verdict, reason, action, recheck_date FROM client_verdicts WHERE client_id = ? AND status = 'approved' AND period >= strftime('%Y-%m', 'now', '-2 months') ORDER BY period, subject_type, subject_name").bind(clientId).all(),
    env.DB.prepare("SELECT sign, noted_on, note, source FROM client_warning_signs WHERE client_id = ? AND status = 'open' ORDER BY noted_on").bind(clientId).all(),
    env.DB.prepare("SELECT name, due_date, status FROM sprint_jobs WHERE client_id = ? AND type = 'warning-call' AND status != 'Complete'").bind(clientId).all()
  ]);
  const rs = rows.results || [];
  const periods = [...new Set(rs.map((r) => r.period))].sort();
  const subjects = [];
  for (const r of rs) if (!subjects.find((s) => s.key === r.subject_key)) subjects.push({ key: r.subject_key, name: r.subject_type === "line" ? "Success line" : r.subject_name || r.subject_key });
  const cell = (k, p) => { const r = rs.find((x) => x.subject_key === k && x.period === p); return r ? e((r.verdict || "").replace("_", " ")) : "&middot;"; };
  const latest = periods[periods.length - 1];
  const now = rs.filter((r) => r.period === latest && r.subject_type !== "line");
  const ws = signs.results || [];
  const label = (d) => new Date(d + "-01T00:00:00Z").toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Prep sheet: ${e(c.name)}</title><style>
body{font-family:Arial,Helvetica,sans-serif;color:#1d1d1f;background:#fff;max-width:760px;margin:24px auto;padding:0 16px;font-size:13px;line-height:1.45}
h1{font-size:20px;margin:0}h2{font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#707070;margin:22px 0 6px;border-bottom:1px solid #d6d6d6;padding-bottom:4px}
.sub{color:#707070;font-size:12px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e3e4e5;padding:5px 6px;text-align:left;vertical-align:top}
th{font-size:11px;color:#707070;font-weight:600}.alert{color:#b64400;font-weight:700}ol{padding-left:18px}li{margin:4px 0}
@media print{body{margin:0}a{display:none}}</style></head><body>
<h1>${e(c.name)}</h1><div class="sub">Quarterly conversation prep &middot; ${new Date().toISOString().slice(0, 10)} &middot; internal, not for the client</div>
<h2>Who decides</h2><div>${line && line.decision_maker ? e(line.decision_maker) : '<span class="alert">Not recorded.</span> Find out who signs and pays; the call is with them, not the day-to-day contact.'}${line && line.day_contact ? " &middot; day-to-day: " + e(line.day_contact) : ""}</div>
<h2>The success line</h2><div>${line ? e(line.line_text) : '<span class="alert">No approved success line.</span> Write one from the answers below.'}</div>
${line && line.open_questions ? `<div class="sub">Open: ${e(line.open_questions)}</div>` : ""}
<h2>Verdicts, last three months</h2>${subjects.length ? `<table><tr><th>What</th>${periods.map((p) => `<th>${label(p)}</th>`).join("")}</tr>${subjects.map((s) => `<tr><td>${e(s.name)}</td>${periods.map((p) => `<td>${cell(s.key, p)}</td>`).join("")}</tr>`).join("")}</table>` : "<div>No approved verdicts yet.</div>"}
${now.length ? `<h2>What we're doing now (${label(latest)})</h2><table>${now.map((r) => `<tr><td>${e(r.subject_name || r.subject_key)}</td><td>${e(r.action || "")}<div class="sub">Recheck ${e(r.recheck_date)}</div></td></tr>`).join("")}</table>` : ""}
<h2>Warning signs</h2>${ws.length ? `<ul>${ws.map((w) => `<li class="${ws.length >= 2 ? "alert" : ""}">${e(WARNING_SIGNS[w.sign] || w.sign)} &middot; ${e(w.noted_on)}${w.note ? " &middot; " + e(w.note) : ""}</li>`).join("")}</ul>` : "<div>None open.</div>"}
${(calls.results || []).length ? `<div class="alert">Open: ${e(calls.results[0].name)}, due ${e(calls.results[0].due_date)}</div>` : ""}
<h2>Open moves</h2><div class="sub">Not stored in the Tracker yet. Read the client's _activity.md for moves waiting on the client, each with its owner and chase date.</div>
<h2>Ask again (step 1 questions)</h2><ol><li>How many jobs a week keeps you busy, and how many more could you take?</li><li>What is a typical job worth?</li><li>Out of ten people who call, how many become jobs?</li></ol>
<h2>To leave the call with</h2><ol><li>A yes, no or change on the success line.</li><li>Agreement on what we keep, change and stop.</li><li>The next move, if the core holds (step 5).</li></ol>
<p class="sub"><a href="#" onclick="window.print();return false">Print</a></p></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
__name(handleVerdictPrep, "handleVerdictPrep");
export async function handleVerdictBoard(request, env) {
  const url = new URL(request.url);
  const period = url.searchParams.get("period") || new Date().toISOString().slice(0, 7);
  if (!isPeriod(period)) return json({ error: "period must be YYYY-MM" }, 400);
  const [clients, lines, rows, overdue] = await Promise.all([
    env.DB.prepare("SELECT id, name FROM sprint_clients WHERE archived = 0 AND stage = 'routine' ORDER BY name").all(),
    env.DB.prepare("SELECT id, client_id, scope, line_text, target_value, target_date, cpl_bar, cpl_lead_def, cpl_actual, benchmark_value, approved_at, open_questions FROM client_success_line WHERE status = 'approved' ORDER BY id").all(),
    env.DB.prepare("SELECT id, client_id, subject_type, subject_key, subject_name, verdict, reason, action, window_start, window_end, metrics, recheck_date, status, approved_by, approved_at, note, supersedes_id, created_at, created_by FROM client_verdicts WHERE period = ? AND status != 'superseded' ORDER BY client_id, CASE subject_type WHEN 'line' THEN 0 WHEN 'campaign' THEN 1 ELSE 2 END, subject_name").bind(period).all(),
    env.DB.prepare("SELECT v.client_id, c.name AS client_name, v.subject_name, v.verdict, v.period, v.recheck_date FROM client_verdicts v JOIN sprint_clients c ON c.id = v.client_id WHERE v.status = 'approved' AND v.recheck_date < date('now') AND c.archived = 0 AND NOT EXISTS (SELECT 1 FROM client_verdicts v2 WHERE v2.client_id = v.client_id AND v2.subject_key = v.subject_key AND v2.period > v.period AND v2.status != 'superseded') ORDER BY v.recheck_date").all()
  ]);
  const lineBy = {};
  for (const l of lines.results || []) lineBy[l.client_id] = l;
  const rowsBy = {};
  for (const r of rows.results || []) {
    try { r.metrics = r.metrics ? JSON.parse(r.metrics) : null; } catch { }
    (rowsBy[r.client_id] = rowsBy[r.client_id] || []).push(r);
  }
  const known = new Set((clients.results || []).map((c) => c.id));
  const extra = Object.keys(rowsBy).filter((id) => !known.has(id));
  let all = clients.results || [];
  if (extra.length) {
    const ph = extra.map(() => "?").join(",");
    const ex = await env.DB.prepare(`SELECT id, name FROM sprint_clients WHERE id IN (${ph})`).bind(...extra).all();
    all = all.concat(ex.results || []);
  }
  const svcBy = await activeServicesFor(env, all.map((c) => c.id));
  const signs = (await env.DB.prepare("SELECT w.id, w.client_id, c.name AS client_name, w.sign, w.period, w.noted_on, w.note, w.source, w.notified_at FROM client_warning_signs w JOIN sprint_clients c ON c.id = w.client_id WHERE w.status = 'open' AND c.archived = 0 ORDER BY w.noted_on DESC").all()).results || [];
  const signsBy = {};
  for (const w of signs) { w.label = WARNING_SIGNS[w.sign] || w.sign; (signsBy[w.client_id] = signsBy[w.client_id] || []).push(w); }
  const out = all.map((c) => {
    const rs = rowsBy[c.id] || [];
    const proposed = rs.filter((r) => r.status === "proposed").length;
    const approved = rs.filter((r) => r.status === "approved").length;
    const cov = verdictCoverage(rs, svcBy[c.id] || []);
    const ws = signsBy[c.id] || [];
    const recent = ws.filter((w) => w.noted_on >= new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10)).length;
    return { id: c.id, name: c.name, line: lineBy[c.id] || null, rows: rs, proposed, approved,
      missing: cov.missing, complete: cov.complete, signs: ws, signs_recent: recent,
      state: proposed ? "waiting" : approved ? "approved" : "none" };
  });
  const rank = { waiting: 0, approved: 1, none: 2 };
  out.sort((a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name));
  const count = (s) => out.filter((c) => c.state === s).length;
  return json({ period, summary: { clients: out.length, waiting: count("waiting"), approved: count("approved"), none: count("none"),
    with_line: out.filter((c) => c.line).length, complete: out.filter((c) => c.complete).length,
    warning_clients: out.filter((c) => c.signs.length).length }, clients: out, overdue: overdue.results || [],
    signs: signs, sign_labels: WARNING_SIGNS });
}
__name(handleVerdictBoard, "handleVerdictBoard");
export async function handleVerdictApprove(request, env, id) {
  const body = await request.json().catch(() => ({}));
  const row = await env.DB.prepare("SELECT * FROM client_verdicts WHERE id = ?").bind(id).first();
  if (!row) return json({ error: "Not found" }, 404);
  if (row.status !== "proposed") return json({ error: `already ${row.status}` }, 409);
  const by = String(body.approved_by || "Robbie").slice(0, 40);
  const verdict = body.verdict || row.verdict;
  const recheck = body.recheck_date || row.recheck_date;
  const reason = body.reason != null && String(body.reason).trim() ? String(body.reason).trim() : row.reason;
  const action = body.action != null && String(body.action).trim() ? String(body.action).trim() : row.action;
  const changed = verdict !== row.verdict || recheck !== row.recheck_date || reason !== row.reason || action !== row.action;
  if (!changed) {
    const r = await env.DB.prepare("UPDATE client_verdicts SET status = 'approved', approved_by = ?, approved_at = datetime('now') WHERE id = ? AND status = 'proposed'").bind(by, id).run();
    const after2 = r.meta?.changes ? await afterVerdictApproval(env, row.client_id, row.period) : null;
    return json({ ok: true, id: Number(id), changed: false, updated: r.meta?.changes || 0, after: after2 });
  }
  if (!verdictAllowed(row.subject_type, verdict)) return json({ error: `verdict '${verdict}' not allowed for ${row.subject_type}` }, 400);
  if (!isDay(recheck)) return json({ error: "recheck_date must be YYYY-MM-DD" }, 400);
  const note = String(body.note || `Changed at approval from ${row.verdict}`).slice(0, 500);
  const res = await env.DB.batch([
    env.DB.prepare("UPDATE client_verdicts SET status = 'superseded' WHERE id = ? AND status = 'proposed'").bind(id),
    env.DB.prepare("INSERT INTO client_verdicts (client_id, period, subject_type, subject_key, subject_name, verdict, reason, action, window_start, window_end, metrics, provenance, recheck_date, status, approved_by, approved_at, note, supersedes_id, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'approved', ?, datetime('now'), ?, ?, 'tracker')").bind(row.client_id, row.period, row.subject_type, row.subject_key, row.subject_name, verdict, reason, action, row.window_start, row.window_end, row.metrics, row.provenance, recheck, by, note, row.id)
  ]);
  const after = await afterVerdictApproval(env, row.client_id, row.period);
  return json({ ok: true, id: Number(id), changed: true, new_id: res[1].meta?.last_row_id || null, after });
}
__name(handleVerdictApprove, "handleVerdictApprove");
export async function handleVerdictApproveClient(request, env) {
  const body = await request.json().catch(() => ({}));
  if (!body.client_id || !isPeriod(body.period)) return json({ error: "client_id and period (YYYY-MM) required" }, 400);
  const by = String(body.approved_by || "Robbie").slice(0, 40);
  const r = await env.DB.prepare("UPDATE client_verdicts SET status = 'approved', approved_by = ?, approved_at = datetime('now') WHERE client_id = ? AND period = ? AND status = 'proposed'").bind(by, String(body.client_id), body.period).run();
  const after = r.meta?.changes ? await afterVerdictApproval(env, String(body.client_id), body.period) : null;
  return json({ ok: true, approved: r.meta?.changes || 0, after });
}
__name(handleVerdictApproveClient, "handleVerdictApproveClient");
export async function handleVerdictPropose(request, env) {
  if (!internalSecretOk(request, env)) return json({ error: "Unauthorized" }, 401);
  const body = await request.json().catch(() => ({}));
  const cid = body.client_id && String(body.client_id);
  const period = body.period;
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (!cid || !isPeriod(period) || !rows.length) return json({ error: "client_id, period (YYYY-MM) and rows required" }, 400);
  const client = await env.DB.prepare("SELECT id FROM sprint_clients WHERE id = ? AND archived = 0").bind(cid).first();
  if (!client) return json({ error: "unknown or archived client" }, 404);
  const bad = [];
  for (const [i, r] of rows.entries()) {
    if (!VERDICT_TYPES.has(r.subject_type) || !r.subject_key || !verdictAllowed(r.subject_type, r.verdict) || !isDay(r.recheck_date))
      bad.push(i);
  }
  if (bad.length) return json({ error: "invalid rows", rows: bad }, 400);
  const live = await env.DB.prepare("SELECT id, subject_key, status FROM client_verdicts WHERE client_id = ? AND period = ? AND status != 'superseded'").bind(cid, period).all();
  const byKey = {};
  for (const l of live.results || []) byKey[l.subject_key] = l;
  const by = String(body.created_by || "full_report").slice(0, 40);
  const stmts = [];
  const kept = [];
  let replaced = 0;
  for (const r of rows) {
    const ex = byKey[r.subject_key];
    if (ex && ex.status === "approved") { kept.push(r.subject_key); continue; }
    if (ex) { stmts.push(env.DB.prepare("UPDATE client_verdicts SET status = 'superseded' WHERE id = ?").bind(ex.id)); replaced++; }
    stmts.push(env.DB.prepare("INSERT INTO client_verdicts (client_id, period, subject_type, subject_key, subject_name, verdict, reason, action, window_start, window_end, metrics, provenance, recheck_date, status, supersedes_id, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'proposed', ?, ?)").bind(
      cid, period, r.subject_type, String(r.subject_key).slice(0, 200), asText(r.subject_name, 200), r.verdict, asText(r.reason), asText(r.action), r.window_start || null, r.window_end || null, asText(r.metrics, 8e3), asText(r.provenance, 2e3), r.recheck_date, ex ? ex.id : null, by));
  }
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true, proposed: rows.length - kept.length, replaced, kept_approved: kept });
}
__name(handleVerdictPropose, "handleVerdictPropose");
export async function handleVerdictState(request, env) {
  if (!internalSecretOk(request, env)) return json({ error: "Unauthorized" }, 401);
  const cid = new URL(request.url).searchParams.get("client");
  if (!cid) return json({ error: "client required" }, 400);
  const [line, prior] = await Promise.all([
    env.DB.prepare("SELECT * FROM client_success_line WHERE client_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 1").bind(cid).first(),
    env.DB.prepare("SELECT period, subject_type, subject_key, subject_name, verdict, reason, metrics, status FROM client_verdicts WHERE client_id = ? AND status = 'approved' ORDER BY period DESC LIMIT 60").bind(cid).all()
  ]);
  return json({ line: line || null, prior: prior.results || [] });
}
__name(handleVerdictState, "handleVerdictState");
