var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/worker.js
import { getHTML } from "./page.js";
async function makeToken(secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("ee-sprint-session"));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}
__name(makeToken, "makeToken");
async function isValidToken(secret, token) {
  try {
    const expected = await makeToken(secret);
    return token === expected;
  } catch {
    return false;
  }
}
__name(isValidToken, "isValidToken");
function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  const match = header.split(";").map((s) => s.trim()).find((s) => s.startsWith(name + "="));
  return match ? match.slice(name.length + 1) : null;
}
__name(getCookie, "getCookie");
// 2026-11-10 one front door: expiring signed sessions + the shared ee_sso cookie
// (hub, Sprint Tracker, Command Center on .engageengine.ai). Replaces the old static
// "session" token, which never expired and had no Secure flag.
async function ssoSign(env, msg) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SSO_SIGNING_KEY || ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(ssoSign, "ssoSign");
async function ssoIssue(env) {
  const exp = Date.now() + 30 * 864e5;
  return exp + "." + await ssoSign(env, "ee-sso:" + exp);
}
__name(ssoIssue, "ssoIssue");
async function ssoValid(env, tok) {
  if (!env.SSO_SIGNING_KEY || !tok) return false;
  const i = tok.lastIndexOf(".");
  if (i < 1) return false;
  const exp = tok.slice(0, i), sig = tok.slice(i + 1);
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  return sig === await ssoSign(env, "ee-sso:" + exp);
}
__name(ssoValid, "ssoValid");
async function authMiddleware(request, env) {
  try {
    if (await ssoValid(env, getCookie(request, "ee_sso"))) return true;
    if (await ssoValid(env, getCookie(request, "session"))) return true;
  } catch {
  }
  return false;
}
__name(authMiddleware, "authMiddleware");
function genId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}
__name(genId, "genId");
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...extra }
  });
}
__name(json, "json");
function redirect(location) {
  return new Response(null, { status: 302, headers: { Location: location } });
}
__name(redirect, "redirect");
var ROUTES = [
  { method: "POST", re: /^\/api\/auth\/login$/, handler: handleLogin, public: true },
  { method: "GET", re: /^\/api\/dashboard$/, handler: handleDashboard },
  { method: "GET", re: /^\/api\/clients$/, handler: handleClientsList },
  { method: "POST", re: /^\/api\/clients$/, handler: handleClientCreate },
  { method: "GET", re: /^\/api\/clients\/([^/]+)$/, handler: (r, e, m) => handleClientGet(r, e, m[1]) },
  { method: "PUT", re: /^\/api\/clients\/([^/]+)$/, handler: (r, e, m) => handleClientUpdate(r, e, m[1]) },
  { method: "POST", re: /^\/api\/clients\/([^/]+)\/archive$/, handler: (r, e, m) => handleClientArchive(r, e, m[1]) },
  { method: "PUT", re: /^\/api\/clients\/([^/]+)\/notes$/, handler: (r, e, m) => handleClientNotes(r, e, m[1]) },
  { method: "GET", re: /^\/api\/team$/, handler: handleTeamList },
  { method: "POST", re: /^\/api\/team$/, handler: handleTeamCreate },
  { method: "DELETE", re: /^\/api\/team\/([^/]+)$/, handler: (r, e, m) => handleTeamDelete(r, e, m[1]) },
  { method: "GET", re: /^\/api\/team\/([^/]+)$/, handler: (r, e, m) => handleTeamMember(r, e, m[1]) },
  { method: "POST", re: /^\/api\/logs$/, handler: handleLogCreate },
  { method: "DELETE", re: /^\/api\/logs\/([^/]+)$/, handler: (r, e, m) => handleLogDelete(r, e, m[1]) },
  { method: "GET", re: /^\/api\/templates$/, handler: handleTemplatesList },
  { method: "POST", re: /^\/api\/jobs$/, handler: handleJobCreate },
  { method: "POST", re: /^\/api\/jobs\/([^/]+)\/complete$/, handler: (r, e, m) => handleJobStatus(r, e, m[1], "Complete") },
  { method: "POST", re: /^\/api\/jobs\/([^/]+)\/reopen$/, handler: (r, e, m) => handleJobStatus(r, e, m[1], "Active") },
  { method: "POST", re: /^\/api\/jobs\/([^/]+)\/assign$/, handler: (r, e, m) => handleJobAssign(r, e, m[1]) },
  { method: "PUT", re: /^\/api\/jobs\/([^/]+)$/, handler: (r, e, m) => handleJobUpdate(r, e, m[1]) },
  { method: "POST", re: /^\/api\/tasks$/, handler: handleTaskCreate },
  { method: "PUT", re: /^\/api\/tasks\/([^/]+)$/, handler: (r, e, m) => handleTaskUpdate(r, e, m[1]) },
  { method: "DELETE", re: /^\/api\/tasks\/([^/]+)$/, handler: (r, e, m) => handleTaskDelete(r, e, m[1]) },
  { method: "POST", re: /^\/api\/tasks\/([^/]+)\/complete$/, handler: (r, e, m) => handleTaskStatus(r, e, m[1], "Complete") },
  { method: "POST", re: /^\/api\/tasks\/([^/]+)\/reopen$/, handler: (r, e, m) => handleTaskStatus(r, e, m[1], "Not Started") },
  { method: "POST", re: /^\/api\/tasks\/([^/]+)\/block$/, handler: (r, e, m) => handleTaskBlock(r, e, m[1]) },
  { method: "POST", re: /^\/api\/tasks\/([^/]+)\/unblock$/, handler: (r, e, m) => handleTaskUnblock(r, e, m[1]) },
  { method: "GET", re: /^\/api\/sprint\/([^/]+)$/, handler: (r, e, m) => handleSprintGet(r, e, m[1]) },
  { method: "POST", re: /^\/api\/sprint\/toggle$/, handler: handleSprintToggle },
  { method: "POST", re: /^\/api\/sprint\/activate$/, handler: handleSprintActivate },
  { method: "POST", re: /^\/api\/sprint\/deactivate$/, handler: handleSprintDeactivate },
  // Routine engine — recurring per-client operating loop (cadence-driven)
  { method: "POST", re: /^\/api\/routine\/generate$/, handler: handleRoutineGenerate },
  { method: "GET", re: /^\/api\/routine\/status$/, handler: handleRoutineStatus },
  { method: "GET", re: /^\/api\/routine\/board$/, handler: handleRoutineBoard },
  { method: "GET", re: /^\/api\/routine\/job\/([^/]+)\/tasks$/, handler: (r, e, m) => handleRoutineJobTasks(r, e, m[1]) },
  { method: "POST", re: /^\/api\/routine\/client\/([^/]+)\/toggle$/, handler: (r, e, m) => handleRoutineClientToggle(r, e, m[1]) },
  // Gmail OAuth
  { method: "GET", re: /^\/api\/gmail\/auth$/, handler: handleGmailAuth },
  { method: "GET", re: /^\/api\/gmail\/callback$/, handler: handleGmailCallback, public: true },
  { method: "GET", re: /^\/api\/gmail\/status$/, handler: handleGmailStatus },
  { method: "POST", re: /^\/api\/gmail\/poll$/, handler: handleGmailPollNow },
  // AI Intake
  { method: "GET", re: /^\/api\/intake$/, handler: handleIntakeList },
  { method: "POST", re: /^\/api\/intake\/upload$/, handler: handleIntakeUpload },
  { method: "POST", re: /^\/api\/intake\/chat$/, handler: handleIntakeChat },
  { method: "POST", re: /^\/api\/intake\/([^/]+)\/confirm$/, handler: (r, e, m) => handleIntakeConfirm(r, e, m[1]) },
  { method: "POST", re: /^\/api\/intake\/([^/]+)\/dismiss$/, handler: (r, e, m) => handleIntakeDismiss(r, e, m[1]) },
  { method: "POST", re: /^\/api\/intake\/([^/]+)\/save-as-note$/, handler: (r, e, m) => handleIntakeSaveAsNote(r, e, m[1]) },
  { method: "POST", re: /^\/api\/intake\/bulk-dismiss$/, handler: handleIntakeBulkDismiss },
  { method: "POST", re: /^\/api\/assistant$/, handler: handleAssistant },
  // All Work
  { method: "GET", re: /^\/api\/allwork$/, handler: handleAllWork },
  // Client Ad Portal — public (token-authenticated)
  { method: "GET", re: /^\/api\/portal\/([a-zA-Z0-9-]+)\/data$/, handler: (r, e, m) => handlePortalData(r, e, m[1]), public: true },
  { method: "GET", re: /^\/api\/clients\/([^/]+)\/portal-token$/, handler: (r, e, m) => handlePortalTokenGet(r, e, m[1]) },
  { method: "POST", re: /^\/api\/clients\/([^/]+)\/portal-token$/, handler: (r, e, m) => handlePortalTokenCreate(r, e, m[1]) },
  { method: "DELETE", re: /^\/api\/clients\/([^/]+)\/portal-token$/, handler: (r, e, m) => handlePortalTokenRevoke(r, e, m[1]) },
  { method: "POST", re: /^\/api\/internal\/push-ad-data$/, handler: handlePushAdData, public: true },
  // Ads Audit engine (called by app-engageengine hub with X-Internal-Secret)
  { method: "GET", re: /^\/api\/internal\/audit\/clients$/, handler: handleAuditClients, public: true },
  { method: "GET", re: /^\/api\/internal\/audit\/([^/]+)\/latest$/, handler: (r, e, m) => handleAuditLatest(r, e, m[1]), public: true },
  { method: "POST", re: /^\/api\/internal\/audit\/([^/]+)$/, handler: (r, e, m) => handleAuditRun(r, e, m[1]), public: true },
  // Client roster (shared source for suppression + client pickers across the tool suite; X-Internal-Secret gated)
  { method: "GET", re: /^\/api\/internal\/roster$/, handler: handleRoster, public: true },
  // Client activity spine — ingest (X-Internal-Secret gated) + per-client timeline (session gated)
  { method: "POST", re: /^\/api\/internal\/activity$/, handler: handleActivityIngest, public: true },
  { method: "GET", re: /^\/api\/clients\/([^/]+)\/activity$/, handler: (r, e, m) => handleClientActivity(r, e, m[1]) },
  // Manual changelog entry ("on Nov 5 we changed the headline") — session gated
  { method: "POST", re: /^\/api\/clients\/([^/]+)\/change$/, handler: (r, e, m) => handleClientChange(r, e, m[1]) },
  // Firm-wide cross-client activity feed (session gated)
  { method: "GET", re: /^\/api\/activity$/, handler: handleActivityFeed },
  // Cloud-agent status feed — reads agent_launches (shared command-center D1, written by engageengine-agents worker)
  { method: "GET", re: /^\/api\/agents$/, handler: handleAgentsFeed },
  // Marketing Performance's own acquisition scoreboard (2026-11-24). GET also opens with
  // x-read-key so Claude can read it; POST (manual weekly entry) is session gated.
  { method: "GET", re: /^\/api\/mp-scoreboard$/, handler: handleMpScoreboard, readKey: true },
  { method: "POST", re: /^\/api\/mp-scoreboard$/, handler: handleMpScoreboardSave },
  // Outcome loop — activities due for review + record what actually happened (session gated)
  { method: "GET", re: /^\/api\/activity\/due$/, handler: handleActivityDue },
  { method: "POST", re: /^\/api\/activity\/([0-9]+)\/outcome$/, handler: (r, e, m) => handleActivityOutcome(r, e, m[1]) },
  // Services & Maintenance
  { method: "GET", re: /^\/api\/services$/, handler: handleServicesList, readKey: true },
  { method: "GET", re: /^\/api\/roster$/, handler: handleHarnessRoster, readKey: true },
  // Client Access Board — services wanted vs platform ids pinned (session gated)
  { method: "GET", re: /^\/api\/access$/, handler: handleAccessBoard, readKey: true },
  { method: "PATCH", re: /^\/api\/services\/([^/]+)\/([^/]+)$/, handler: (r, e, m) => handleServiceUpdate(r, e, m[1], m[2]) },
  { method: "GET", re: /^\/api\/maintenance$/, handler: handleMaintenanceList },
  { method: "GET", re: /^\/api\/maintenance\/wp\/([^/]+)$/, handler: (r, e, m) => handleMaintenanceWp(r, e, m[1]) },
  { method: "GET", re: /^\/api\/maintenance\/seo\/([^/]+)$/, handler: (r, e, m) => handleMaintenanceSeo(r, e, m[1]) },
  { method: "PATCH", re: /^\/api\/clients\/([^/]+)\/maintenance$/, handler: (r, e, m) => handleClientMaintenance(r, e, m[1]) },
  { method: "PATCH", re: /^\/api\/clients\/([^/]+)\/domain$/, handler: (r, e, m) => handleClientDomain(r, e, m[1]) },
  // Client Health
  { method: "GET", re: /^\/api\/client-health$/, handler: handleClientHealth },
  // Client Success Process, step 4 verdicts (2026-11-13). Board + approvals are
  // session gated; the report harness proposes and reads state with X-Internal-Secret.
  { method: "GET", re: /^\/api\/verdicts$/, handler: handleVerdictBoard },
  { method: "POST", re: /^\/api\/verdicts\/approve-client$/, handler: handleVerdictApproveClient },
  { method: "POST", re: /^\/api\/verdicts\/([0-9]+)\/approve$/, handler: (r, e, m) => handleVerdictApprove(r, e, m[1]) },
  { method: "POST", re: /^\/api\/internal\/verdicts\/propose$/, handler: handleVerdictPropose, public: true },
  { method: "GET", re: /^\/api\/internal\/verdicts\/state$/, handler: handleVerdictState, public: true },
  { method: "POST", re: /^\/api\/warning-signs$/, handler: handleWarningCreate },
  { method: "GET", re: /^\/api\/scorecard$/, handler: handleScorecard },
  { method: "GET", re: /^\/api\/verdicts\/prep\/([^/]+)$/, handler: (r, e, m) => handleVerdictPrep(r, e, decodeURIComponent(m[1])) },
  { method: "POST", re: /^\/api\/warning-signs\/([0-9]+)\/resolve$/, handler: (r, e, m) => handleWarningResolve(r, e, m[1]) }
];
async function handleLogin(request, env) {
  const body = await request.json().catch(() => ({}));
  if (!env.APP_PASSWORD || body.password !== env.APP_PASSWORD) {
    return json({ error: "Incorrect password" }, 401);
  }
  const token = await ssoIssue(env);
  const host = new URL(request.url).hostname;
  const dom = host.endsWith("engageengine.ai") ? "; Domain=.engageengine.ai" : "";
  const h = new Headers({ "Content-Type": "application/json" });
  h.append("Set-Cookie", `session=${token}; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000; Path=/`);
  h.append("Set-Cookie", `ee_sso=${token}; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000; Path=/${dom}`);
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: h });
}
__name(handleLogin, "handleLogin");
// Decide-or-kill: an open task nobody has touched in 14+ days and that isn't
// scheduled for later is stuck. It gets a forced choice (do today / shrink /
// kill) instead of rotting quietly. Any edit resets updated_at, so re-dating
// or rewording counts as a decision. Routine cadence tasks are excluded: the
// reaper owns those. Blocked tasks are excluded: they are waiting on someone
// named, not rotting. Expects sprint_tasks aliased as t.
const STALE_TASK_SQL = `t.status='Not Started'
  AND COALESCE(t.blocked_by,'') = ''
  AND date(t.updated_at) <= date('now','-14 days')
  AND (t.due_date IS NULL OR t.due_date = '' OR t.due_date <= date('now'))
  AND NOT EXISTS (SELECT 1 FROM routine_generation rg WHERE rg.job_id = t.job_id)`;
async function handleDashboard(request, env) {
  const clients = await env.DB.prepare(`
    SELECT c.id, c.name, c.status, c.has_sprint, c.archived,
      COUNT(DISTINCT j.id) as active_jobs,
      COUNT(DISTINCT CASE WHEN t.status = 'Not Started' THEN t.id END) as open_tasks,
      COUNT(DISTINCT CASE WHEN t.status = 'Complete' THEN t.id END) as done_tasks,
      COUNT(DISTINCT CASE WHEN t.status='Not Started' AND t.due_date < date('now') THEN t.id END) +
        COUNT(DISTINCT CASE WHEN j.status='Active' AND j.due_date != '' AND j.due_date < date('now') THEN j.id END) as overdue_tasks,
      COUNT(DISTINCT CASE WHEN t.status='Not Started' AND t.due_date BETWEEN date('now') AND date('now','+3 days') THEN t.id END) +
        COUNT(DISTINCT CASE WHEN j.status='Active' AND j.due_date != '' AND j.due_date BETWEEN date('now') AND date('now','+3 days') THEN j.id END) as soon_tasks
    FROM sprint_clients c
    LEFT JOIN sprint_jobs j ON j.client_id = c.id AND j.status = 'Active'
    LEFT JOIN sprint_tasks t ON t.client_id = c.id
    WHERE c.archived = 0
    GROUP BY c.id
    ORDER BY active_jobs DESC, c.name
  `).all();
  const stats = await env.DB.prepare(`
    SELECT
      (SELECT COUNT(*) FROM sprint_clients WHERE status='Active' AND archived=0) as active_clients,
      (SELECT COUNT(*) FROM sprint_jobs WHERE status='Active') as active_jobs,
      (SELECT COUNT(*) FROM sprint_tasks WHERE status='Not Started') as open_tasks,
      (SELECT COUNT(*) FROM sprint_tasks WHERE status='Complete') as done_tasks
  `).first();
  const team = await env.DB.prepare(`
    SELECT tm.id, tm.name, tm.role,
      COUNT(DISTINCT t.id) as assigned_tasks
    FROM sprint_team tm
    LEFT JOIN sprint_tasks t ON LOWER(t.assigned_to) = LOWER(tm.name) AND t.status = 'Not Started'
    GROUP BY tm.id
    ORDER BY tm.name
  `).all();
  const briefing = await env.DB.prepare(`
    SELECT
      COUNT(DISTINCT CASE WHEN t.status='Not Started' AND t.due_date < date('now') THEN t.id END) +
        COUNT(DISTINCT CASE WHEN j.status='Active' AND j.due_date != '' AND j.due_date < date('now') THEN j.id END) as overdue,
      COUNT(DISTINCT CASE WHEN t.status='Not Started' AND t.due_date = date('now') THEN t.id END) +
        COUNT(DISTINCT CASE WHEN j.status='Active' AND j.due_date != '' AND j.due_date = date('now') THEN j.id END) as due_today
    FROM sprint_tasks t
    JOIN sprint_clients c ON c.id = t.client_id
    LEFT JOIN sprint_jobs j ON j.client_id = c.id
    WHERE c.archived = 0
  `).first();
  if (briefing) {
    const st = await env.DB.prepare(
      `SELECT COUNT(*) as n FROM sprint_tasks t JOIN sprint_clients c ON c.id = t.client_id WHERE c.archived = 0 AND ${STALE_TASK_SQL}`
    ).first();
    briefing.stale = st?.n || 0;
    const bl = await env.DB.prepare(
      `SELECT COUNT(*) as n FROM sprint_tasks t JOIN sprint_clients c ON c.id = t.client_id WHERE c.archived = 0 AND t.status='Not Started' AND COALESCE(t.blocked_by,'') != ''`
    ).first();
    briefing.blocked = bl?.n || 0;
  }
  let intake_pending = 0;
  try {
    const ip = await env.DB.prepare(
      `SELECT COUNT(*) as cnt FROM sprint_intake WHERE status='pending'`
    ).first();
    intake_pending = ip?.cnt || 0;
  } catch {
  }
  return json({ clients: clients.results, stats, team: team.results, briefing, intake_pending });
}
__name(handleDashboard, "handleDashboard");
async function handleAllWork(request, env) {
  const jobs = await env.DB.prepare(`
    SELECT j.id, j.name, j.status, j.created_at, j.assigned_to, j.due_date,
      c.id as client_id, c.name as client_name,
      COUNT(DISTINCT CASE WHEN t.status = 'Not Started' THEN t.id END) as open_tasks,
      COUNT(DISTINCT CASE WHEN t.status = 'Complete' THEN t.id END) as done_tasks,
      COUNT(DISTINCT t.id) as total_tasks
    FROM sprint_jobs j
    JOIN sprint_clients c ON c.id = j.client_id
    LEFT JOIN sprint_tasks t ON t.job_id = j.id
    WHERE c.archived = 0 AND j.status = 'Active'
    GROUP BY j.id
    ORDER BY c.name, j.name
  `).all();
  const tasks = await env.DB.prepare(`
    SELECT t.id, t.notes as name, t.status, t.due_date, t.assigned_to,
      CASE WHEN ${STALE_TASK_SQL}
        THEN CAST(julianday(date('now')) - julianday(date(t.updated_at)) AS INTEGER) ELSE 0 END as stale_days,
      COALESCE(t.blocked_by,'') as blocked_by, COALESCE(t.blocked_reason,'') as blocked_reason, COALESCE(t.blocked_at,'') as blocked_at,
      j.id as job_id, j.name as job_name,
      c.id as client_id, c.name as client_name
    FROM sprint_tasks t
    JOIN sprint_jobs j ON j.id = t.job_id
    JOIN sprint_clients c ON c.id = t.client_id
    WHERE t.status = 'Not Started' AND c.archived = 0
    ORDER BY t.due_date ASC, c.name, j.name, t.notes
  `).all();
  return json({ jobs: jobs.results, tasks: tasks.results });
}
__name(handleAllWork, "handleAllWork");
async function handleClientsList(request, env) {
  const clients = await env.DB.prepare(
    `SELECT * FROM sprint_clients WHERE archived=0 ORDER BY name`
  ).all();
  return json(clients.results);
}
__name(handleClientsList, "handleClientsList");
async function handleClientGet(request, env, clientId) {
  const client = await env.DB.prepare("SELECT * FROM sprint_clients WHERE id=?").bind(clientId).first();
  if (!client)
    return json({ error: "Not found" }, 404);
  const jobs = await env.DB.prepare(`
    SELECT j.*,
      COUNT(DISTINCT CASE WHEN t.status='Not Started' THEN t.id END) as open_tasks,
      COUNT(DISTINCT CASE WHEN t.status='Complete' THEN t.id END) as done_tasks,
      COUNT(DISTINCT t.id) as total_tasks
    FROM sprint_jobs j
    LEFT JOIN sprint_tasks t ON t.job_id = j.id
    WHERE j.client_id=?
    GROUP BY j.id
    ORDER BY CASE j.status WHEN 'Active' THEN 0 ELSE 1 END, j.name
  `).bind(clientId).all();
  const tasks = await env.DB.prepare(`
    SELECT t.*, j.name as job_name, COALESCE(tt.tool_key,'') AS tool_key
    FROM sprint_tasks t
    LEFT JOIN sprint_jobs j ON j.id = t.job_id
    LEFT JOIN sprint_template_tasks tt ON tt.id = REPLACE(t.task_id,'tmpl-','')
    WHERE t.client_id=?
    ORDER BY CASE t.status WHEN 'Not Started' THEN 0 WHEN 'In Progress' THEN 1 ELSE 2 END, t.due_date
  `).bind(clientId).all();
  return json({ client, jobs: jobs.results, tasks: tasks.results });
}
__name(handleClientGet, "handleClientGet");
async function handleClientCreate(request, env) {
  const body = await request.json().catch(() => ({}));
  const name = (body.name || "").trim();
  if (!name)
    return json({ error: "Name required" }, 400);
  const exists = await env.DB.prepare(
    `SELECT 1 FROM sprint_clients WHERE name=? AND archived=0`
  ).bind(name).first();
  if (exists)
    return json({ error: "Name already exists" }, 409);
  const id = genId("client");
  await env.DB.prepare(
    `INSERT INTO sprint_clients (id, name, status, has_sprint, archived, notes, stage, created_at, updated_at)
     VALUES (?, ?, 'Active', 0, 0, '', 'onboarding', date('now'), date('now'))`
  ).bind(id, name).run();
  return json({ success: true, id });
}
__name(handleClientCreate, "handleClientCreate");
async function handleClientUpdate(request, env, clientId) {
  const body = await request.json().catch(() => ({}));
  const name = (body.name || "").trim();
  if (!name)
    return json({ error: "Name required" }, 400);
  const exists = await env.DB.prepare(
    `SELECT 1 FROM sprint_clients WHERE name=? AND archived=0 AND id!=?`
  ).bind(name, clientId).first();
  if (exists)
    return json({ error: "Name already exists" }, 409);
  await env.DB.prepare(
    `UPDATE sprint_clients SET name=?, updated_at=date('now') WHERE id=?`
  ).bind(name, clientId).run();
  return json({ success: true });
}
__name(handleClientUpdate, "handleClientUpdate");
async function handleClientArchive(request, env, clientId) {
  // 2026-11-12: archiving IS offboarding. It used to set archived=1 and nothing else,
  // leaving services on, the client on the Routine and open tasks behind. Now, in one
  // batch: services off (cancelled; website keeps its host code), off the Routine and
  // the Sprint, stage 'former', open routine steps cleared, the P4 Offboarding job
  // created (its steps cover ad spend, scheduled tasks, our loops, hand-back), and one
  // client_activity row so the timeline shows when it happened.
  const c = await env.DB.prepare("SELECT id, name, archived FROM sprint_clients WHERE id=?").bind(clientId).first();
  if (!c) return json({ error: "Unknown client" }, 404);
  if (c.archived) return json({ success: true, already: true });
  const stmts = [
    env.DB.prepare("UPDATE sprint_clients SET archived=1, on_routine=0, has_sprint=0, stage='former', updated_at=date('now') WHERE id=?").bind(clientId),
    env.DB.prepare("UPDATE client_services SET status='cancelled' WHERE client_id=? AND service!='website' AND status IN ('active','pending','paused')").bind(clientId),
    env.DB.prepare("DELETE FROM sprint_tasks WHERE client_id=? AND status='Not Started' AND COALESCE(blocked_by,'')='' AND job_id IN (SELECT job_id FROM routine_generation WHERE client_id=?)").bind(clientId, clientId)
  ];
  const p4 = (await env.DB.prepare("SELECT id, notes, assigned_to_role FROM sprint_template_tasks WHERE template_id='rt-p4-offboard' ORDER BY sort_order").all()).results || [];
  // Every board hides an archived client's jobs, so the P4 job lives on the agency's
  // own record, named for the departing client, where it stays visible until done.
  const owner = (await routineFirmClientId(env)) || clientId;
  let offboardJob = null;
  if (p4.length) {
    offboardJob = genId("job");
    stmts.push(env.DB.prepare("INSERT INTO sprint_jobs (id, client_id, name, status, assigned_to, due_date, created_at, updated_at) VALUES (?, ?, ?, 'Active', '', date('now','+7 days'), date('now'), date('now'))").bind(offboardJob, owner, "P4 · Offboarding — " + c.name));
    for (const t of p4) stmts.push(env.DB.prepare("INSERT INTO sprint_tasks (id, job_id, client_id, task_id, notes, status, assigned_to, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'Not Started', ?, date('now','+7 days'), date('now'), date('now'))").bind(genId("task"), offboardJob, owner, `tmpl-${t.id}`, c.name + ": " + t.notes, t.assigned_to_role || ""));
  }
  stmts.push(env.DB.prepare("INSERT INTO client_activity (client_id, client_name, tool, kind, summary, created_at) VALUES (?, ?, 'lifecycle', 'offboarded', ?, CURRENT_TIMESTAMP)").bind(clientId, c.name, "Archived in the Sprint Tracker: services cancelled, off the Routine, P4 Offboarding job opened"));
  await env.DB.batch(stmts);
  return json({ success: true, offboard_job_id: offboardJob });
}
__name(handleClientArchive, "handleClientArchive");
async function handleClientNotes(request, env, clientId) {
  const body = await request.json().catch(() => ({}));
  const notes = body.notes || "";
  await env.DB.prepare(
    `UPDATE sprint_clients SET notes=?, updated_at=date('now') WHERE id=?`
  ).bind(notes, clientId).run();
  return json({ success: true });
}
__name(handleClientNotes, "handleClientNotes");
async function handleTeamList(request, env) {
  const team = await env.DB.prepare(`SELECT * FROM sprint_team ORDER BY name`).all();
  return json(team.results);
}
__name(handleTeamList, "handleTeamList");
async function handleTeamCreate(request, env) {
  const body = await request.json().catch(() => ({}));
  const name = (body.name || "").trim();
  if (!name)
    return json({ error: "Name required" }, 400);
  const exists = await env.DB.prepare(`SELECT 1 FROM sprint_team WHERE name=?`).bind(name).first();
  if (exists)
    return json({ error: "Name already exists" }, 409);
  const id = genId("tm");
  await env.DB.prepare(
    `INSERT INTO sprint_team (id, name, role, created_at) VALUES (?, ?, ?, date('now'))`
  ).bind(id, name, body.role || "").run();
  return json({ success: true, id });
}
__name(handleTeamCreate, "handleTeamCreate");
async function handleTeamDelete(request, env, id) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE sprint_tasks SET assigned_to=NULL WHERE assigned_to=(SELECT name FROM sprint_team WHERE id=?)`).bind(id),
    env.DB.prepare(`DELETE FROM sprint_team WHERE id=?`).bind(id)
  ]);
  return json({ success: true });
}
__name(handleTeamDelete, "handleTeamDelete");
async function handleTeamMember(request, env, encodedName) {
  const name = decodeURIComponent(encodedName);
  const tasks = await env.DB.prepare(`
    SELECT t.*, c.name as client_name, j.name as job_name
    FROM sprint_tasks t
    LEFT JOIN sprint_clients c ON c.id = t.client_id
    LEFT JOIN sprint_jobs j ON j.id = t.job_id
    WHERE LOWER(t.assigned_to) = LOWER(?) AND t.status = 'Not Started'
    ORDER BY t.due_date, c.name
  `).bind(name).all();
  const logs = await env.DB.prepare(
    `SELECT * FROM sprint_logs WHERE LOWER(team_member_name) = LOWER(?) ORDER BY log_date DESC`
  ).bind(name).all();
  return json({ name, tasks: tasks.results, logs: logs.results });
}
__name(handleTeamMember, "handleTeamMember");
async function handleLogCreate(request, env) {
  const body = await request.json().catch(() => ({}));
  const { team_member_name, log_date, notes } = body;
  if (!team_member_name || !log_date) return json({ error: "Missing fields" }, { status: 400 });
  const id = genId("log");
  await env.DB.prepare(`
    INSERT INTO sprint_logs (id, team_member_name, log_date, notes)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(team_member_name, log_date) DO UPDATE SET notes = excluded.notes
  `).bind(id, team_member_name, log_date, notes || "").run();
  return json({ ok: true });
}
__name(handleLogCreate, "handleLogCreate");
async function handleLogDelete(request, env, logId) {
  await env.DB.prepare(`DELETE FROM sprint_logs WHERE id = ?`).bind(logId).run();
  return json({ ok: true });
}
__name(handleLogDelete, "handleLogDelete");
// 2026-10-19 kill-switch: every shared key may have an _AARON twin. Robbie's key and
// Aaron's key are both valid; deleting the _AARON secret revokes Aaron alone.
function keyOk(given, primary, ...twins) {
  return !!given && ((!!primary && given === primary) || twins.some((t) => !!t && given === t));
}
async function handleTemplatesList(request, env) {
  const templates = await env.DB.prepare(`SELECT * FROM sprint_templates ORDER BY sort_order, name`).all();
  const taskRows = await env.DB.prepare(`SELECT * FROM sprint_template_tasks ORDER BY sort_order`).all();
  const byTemplate = {};
  for (const t of taskRows.results) {
    if (!byTemplate[t.template_id])
      byTemplate[t.template_id] = [];
    byTemplate[t.template_id].push(t);
  }
  return json(templates.results.map((t) => ({ ...t, tasks: byTemplate[t.id] || [] })));
}
__name(handleTemplatesList, "handleTemplatesList");
async function handleJobCreate(request, env) {
  const body = await request.json().catch(() => ({}));
  const jobId = genId("job");
  const stmts = [
    env.DB.prepare(`INSERT INTO sprint_jobs (id, client_id, name, status, assigned_to, due_date, created_at, updated_at) VALUES (?, ?, ?, 'Active', ?, ?, date('now'), date('now'))`).bind(jobId, body.client_id, body.name, body.assigned_to || "", body.due_date || "")
  ];
  if (body.template_id) {
    const tmpl = await env.DB.prepare(`SELECT * FROM sprint_templates WHERE id=?`).bind(body.template_id).first();
    if (tmpl) {
      const tasks = await env.DB.prepare(`SELECT * FROM sprint_template_tasks WHERE template_id=? ORDER BY sort_order`).bind(body.template_id).all();
      for (const t of tasks.results) {
        const taskId = genId("task");
        stmts.push(
          env.DB.prepare(`INSERT INTO sprint_tasks (id, job_id, client_id, task_id, notes, status, assigned_to, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'Not Started', ?, '', date('now'), date('now'))`).bind(taskId, jobId, body.client_id, `tmpl-${t.id}`, t.notes, t.assigned_to_role || "")
        );
      }
    }
  }
  await env.DB.batch(stmts);
  return json({ success: true, id: jobId });
}
__name(handleJobCreate, "handleJobCreate");
async function handleJobStatus(request, env, jobId, status) {
  await env.DB.prepare(`UPDATE sprint_jobs SET status=?, updated_at=date('now') WHERE id=?`).bind(status, jobId).run();
  return json({ success: true });
}
__name(handleJobStatus, "handleJobStatus");
async function handleJobAssign(request, env, jobId) {
  const body = await request.json().catch(() => ({}));
  await env.DB.prepare(`UPDATE sprint_jobs SET assigned_to=?, updated_at=date('now') WHERE id=?`).bind(body.assigned_to || "", jobId).run();
  return json({ success: true });
}
__name(handleJobAssign, "handleJobAssign");
async function handleJobUpdate(request, env, jobId) {
  const body = await request.json().catch(() => ({}));
  const fields = [];
  const vals = [];
  const name = (body.name || "").trim();
  if (name) { fields.push("name=?"); vals.push(name); }
  if (body.assigned_to !== void 0) { fields.push("assigned_to=?"); vals.push(body.assigned_to || ""); }
  if (body.due_date !== void 0) { fields.push("due_date=?"); vals.push(body.due_date || ""); }
  if (body.notes !== void 0) { fields.push("notes=?"); vals.push(body.notes || ""); }
  if (!fields.length) return json({ success: true });
  fields.push("updated_at=date('now')");
  vals.push(jobId);
  await env.DB.prepare(
    `UPDATE sprint_jobs SET ${fields.join(", ")} WHERE id=?`
  ).bind(...vals).run();
  return json({ success: true });
}
__name(handleJobUpdate, "handleJobUpdate");
async function handleTaskCreate(request, env) {
  const body = await request.json().catch(() => ({}));
  const id = genId("task");
  const taskId = `manual-${body.job_id}-${Date.now()}`;
  await env.DB.prepare(
    `INSERT INTO sprint_tasks (id, job_id, client_id, task_id, notes, status, assigned_to, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'Not Started', ?, ?, date('now'), date('now'))`
  ).bind(id, body.job_id, body.client_id, taskId, body.notes, body.assigned_to || "", body.due_date || "").run();
  return json({ success: true, id });
}
__name(handleTaskCreate, "handleTaskCreate");
async function handleTaskUpdate(request, env, taskId) {
  const body = await request.json().catch(() => ({}));
  await env.DB.prepare(
    `UPDATE sprint_tasks SET notes=?, assigned_to=?, due_date=?, updated_at=date('now') WHERE id=?`
  ).bind(body.notes || "", body.assigned_to || "", body.due_date || "", taskId).run();
  return json({ success: true });
}
__name(handleTaskUpdate, "handleTaskUpdate");
async function handleTaskDelete(request, env, taskId) {
  await env.DB.prepare(`DELETE FROM sprint_tasks WHERE id=?`).bind(taskId).run();
  return json({ success: true });
}
__name(handleTaskDelete, "handleTaskDelete");
async function handleTaskStatus(request, env, taskId, status) {
  const now = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  if (status === "Complete") {
    await env.DB.prepare(
      `UPDATE sprint_tasks SET status='Complete', completed_date=?, blocked_by='', blocked_reason='', blocked_at='', updated_at=date('now') WHERE id=?`
    ).bind(now, taskId).run();
  } else {
    await env.DB.prepare(
      `UPDATE sprint_tasks SET status='Not Started', completed_date=NULL, updated_at=date('now') WHERE id=?`
    ).bind(taskId).run();
  }
  return json({ success: true });
}
__name(handleTaskStatus, "handleTaskStatus");
async function handleTaskBlock(request, env, taskId) {
  const body = await request.json().catch(() => ({}));
  const by = String(body.blocked_by || "").trim().slice(0, 80);
  const reason = String(body.reason || "").trim().slice(0, 300);
  if (!by)
    return json({ error: "blocked_by required (who or what it waits on)" }, 400);
  const r = await env.DB.prepare(
    `UPDATE sprint_tasks SET blocked_by=?, blocked_reason=?, blocked_at=CASE WHEN COALESCE(blocked_at,'')='' THEN date('now') ELSE blocked_at END, updated_at=date('now') WHERE id=? AND status!='Complete'`
  ).bind(by, reason, taskId).run();
  if (!r.meta?.changes)
    return json({ error: "Task not found or already complete" }, 404);
  return json({ success: true });
}
__name(handleTaskBlock, "handleTaskBlock");
async function handleTaskUnblock(request, env, taskId) {
  await env.DB.prepare(
    `UPDATE sprint_tasks SET blocked_by='', blocked_reason='', blocked_at='', updated_at=date('now') WHERE id=?`
  ).bind(taskId).run();
  return json({ success: true });
}
__name(handleTaskUnblock, "handleTaskUnblock");
async function handleSprintGet(request, env, clientId) {
  const items = await env.DB.prepare(
    `SELECT * FROM sprint_checklist WHERE client_id=?`
  ).bind(clientId).all();
  return json({ items: items.results });
}
__name(handleSprintGet, "handleSprintGet");
async function handleSprintToggle(request, env) {
  const body = await request.json().catch(() => ({}));
  const { client_id, task_id, completed_by } = body;
  const existing = await env.DB.prepare(
    `SELECT * FROM sprint_checklist WHERE client_id=? AND task_id=?`
  ).bind(client_id, task_id).first();
  const now = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  if (existing) {
    const newVal = existing.completed ? 0 : 1;
    await env.DB.prepare(
      `UPDATE sprint_checklist SET completed=?, completed_by=?, completed_date=? WHERE client_id=? AND task_id=?`
    ).bind(newVal, newVal ? completed_by || "" : "", newVal ? now : "", client_id, task_id).run();
  } else {
    const id = genId("sc");
    await env.DB.prepare(
      `INSERT INTO sprint_checklist (id, client_id, task_id, completed, completed_by, completed_date) VALUES (?, ?, ?, 1, ?, ?)`
    ).bind(id, client_id, task_id, completed_by || "", now).run();
  }
  return json({ success: true });
}
__name(handleSprintToggle, "handleSprintToggle");
// ── Client Access Board ──────────────────────────────────────────────────────
// A service flipped on in client_services says we WANT the platform. A row in
// client_platform_ids says we can actually QUERY it. The gap between the two is
// exactly the hole Charlotte Dumpster Rentals sat in for 30 days (GA4-only
// footprint, "no Google Ads customer id", "not in the GBP roster"). This board
// shows the gap per client, and the sprint-start gate refuses while it is open.
const ACCESS_PINS = [
  { service: "gads",        col: "gads_cid",      label: "Google Ads",     how: "/client-connect (MCC inventory) or paste the 10-digit customer id" },
  { service: "ga4",         col: "ga4_pid",       label: "GA4",            how: "/client-connect (GA4 property list) — access must be granted to marketingperformancemcc@gmail.com first" },
  { service: "gbp",         col: "gbp_locations", label: "GBP",            how: "/client-connect (gbp-intelligence sync) — client must add the agency as a Manager first" },
  { service: "meta",        col: "meta_aid",      label: "Meta",           how: "/client-connect (ad account list) — client must grant partner access in Business Manager first" },
  { service: "clarity",     col: "clarity_pid",   label: "Clarity",        how: "hand-entered: project id from the Clarity dashboard + per-client token via clarity_token.py" },
  { service: "audiencelab", col: "al_id",         label: "Intent data",    how: "/client-connect (audience list) — audience must exist in AudienceLab first" },
  { service: "pixel",       col: "pixel_file_id", label: "Pixel",          how: "/client-connect (shared pixel-sheets folder) — pixel sheet must exist first" }
];
const WANTED_STATUSES = /* @__PURE__ */ new Set(["active", "pending", "paused"]);
async function accessRows(env, onlyClientId) {
  const where = onlyClientId ? "WHERE c.archived=0 AND c.id=?" : "WHERE c.archived=0";
  const q = env.DB.prepare(`SELECT c.id, c.name, c.has_sprint, c.on_routine, c.vendasta_account_id, c.domain,
      p.gads_cid, p.ga4_pid, p.gbp_locations, p.meta_aid, p.clarity_pid, p.al_id, p.pixel_file_id, p.contact_email, p.updated_at AS pins_updated
     FROM sprint_clients c LEFT JOIN client_platform_ids p ON p.client_id=c.id ${where} ORDER BY c.name`);
  const clients = (await (onlyClientId ? q.bind(onlyClientId) : q).all()).results;
  const svcQ = env.DB.prepare(onlyClientId ? "SELECT client_id, service, status FROM client_services WHERE client_id=?" : "SELECT client_id, service, status FROM client_services");
  const svcs = (await (onlyClientId ? svcQ.bind(onlyClientId) : svcQ).all()).results;
  const svcMap = {};
  for (const s of svcs) (svcMap[s.client_id] = svcMap[s.client_id] || {})[s.service] = s.status;
  return clients.map((c) => {
    const sv = svcMap[c.id] || {};
    const platforms = {};
    const missing = [];
    for (const pin of ACCESS_PINS) {
      const status = sv[pin.service] || "none";
      const wanted = WANTED_STATUSES.has(status);
      let raw = c[pin.col];
      if (pin.col === "gbp_locations") { try { const arr = JSON.parse(raw || "[]"); raw = Array.isArray(arr) && arr.length ? arr.join(", ") : ""; } catch (e) { raw = raw || ""; } }
      const pinned = !!(raw && String(raw).trim());
      platforms[pin.service] = { label: pin.label, status, wanted, pinned, id: pinned ? String(raw) : "", how: pin.how };
      if (wanted && !pinned) missing.push(pin.label);
    }
    const crmStatus = sv.crm || "none";
    const crmWanted = WANTED_STATUSES.has(crmStatus);
    const crmPinned = !!(c.vendasta_account_id && String(c.vendasta_account_id).trim());
    platforms.crm = { label: "Vendasta", status: crmStatus, wanted: crmWanted, pinned: crmPinned, id: crmPinned ? c.vendasta_account_id : "", how: "paste the Vendasta account id (AG-…) into the client's Vendasta field" };
    if (crmWanted && !crmPinned) missing.push("Vendasta");
    const emailWanted = WANTED_STATUSES.has(sv.weekly_email || "none");
    const emailPinned = !!(c.contact_email && String(c.contact_email).trim());
    platforms.weekly_email = { label: "Recap email", status: sv.weekly_email || "none", wanted: emailWanted, pinned: emailPinned, id: emailPinned ? c.contact_email : "", how: "contact_email in client_platform_ids + send:true in weekly-emails/clients.json" };
    if (emailWanted && !emailPinned) missing.push("Recap email");
    const wantedCount = Object.values(platforms).filter((p) => p.wanted).length;
    return { id: c.id, name: c.name, domain: c.domain || "", has_sprint: c.has_sprint, on_routine: c.on_routine, pins_updated: c.pins_updated || null, platforms, missing, wanted_count: wantedCount, ready: wantedCount > 0 && missing.length === 0 };
  });
}
__name(accessRows, "accessRows");
async function handleAccessBoard(request, env) {
  const rows = await accessRows(env, null);
  return json({ generated_at: (/* @__PURE__ */ new Date()).toISOString(), clients: rows });
}
__name(handleAccessBoard, "handleAccessBoard");
async function handleSprintActivate(request, env) {
  const body = await request.json().catch(() => ({}));
  const { client_id, start_date } = body;
  const exists = await env.DB.prepare(
    `SELECT 1 FROM sprint_clients WHERE id=? AND has_sprint=1`
  ).bind(client_id).first();
  if (exists)
    return json({ error: "Already enrolled" }, 409);
  // GATE: every wanted platform must be pinned before the sprint starts.
  // Robbie can override from the API with {"override_by":"Robbie"}; the UI never sends it.
  const access = (await accessRows(env, client_id))[0];
  if (!access) return json({ error: "Unknown client" }, 404);
  if (access.wanted_count === 0 && body.override_by !== "Robbie")
    return json({ error: "No services are turned on for this client yet. Set the service flags on the Services tab first.", missing: [], gate: "no_services" }, 409);
  if (access.missing.length && body.override_by !== "Robbie")
    return json({ error: "Access not confirmed: " + access.missing.join(", ") + ". Fix these on the Access tab, then start the sprint.", missing: access.missing, gate: "access" }, 409);
  await env.DB.prepare(
    `UPDATE sprint_clients SET has_sprint=1, start_date=?, stage='sprint', updated_at=date('now') WHERE id=?`
  ).bind(start_date || (/* @__PURE__ */ new Date()).toISOString().split("T")[0], client_id).run();
  return json({ success: true });
}
__name(handleSprintActivate, "handleSprintActivate");
async function handleSprintDeactivate(request, env) {
  const body = await request.json().catch(() => ({}));
  const clientId = body.client_id;
  if (!clientId) return json({ error: "client_id required" }, 400);
  // Graduate: leave the 30-Day Sprint, keep the checklist history, and move straight
  // onto the Routine in the same step (2026-11-12) — a graduating client used to drop
  // out of both, because joining the Routine was a separate manual toggle.
  await env.DB.prepare("UPDATE sprint_clients SET has_sprint=0, stage='routine', on_routine=1, updated_at=date('now') WHERE id=?").bind(clientId).run();
  const gen = await generateRoutineJobs(env, { client_id: clientId });
  return json({ ok: true, stage: "routine", routine_cycles_created: gen.filter((r) => r.action === "created").length });
}
__name(handleSprintDeactivate, "handleSprintDeactivate");
// ── Routine engine ────────────────────────────────────────────────────────────
// Recurring per-client operating loop. Routine templates (is_routine=1) with a
// cadence auto-generate a Job + Tasks per eligible client, once per cadence period.
// Eligibility: the client is on_routine=1 and not archived. applies_when empty = every
// routine client that has at least one service ON; otherwise the client must have one
// of the listed services ON. applies_when 'firm' = a firm-wide chore: ONE job per
// period on the agency's own record (Marketing Performance), never copied per client.
// A service is ON when its status is 'active' (2026-11-12: one rule everywhere;
// paused / pending / cancelled are off). Website holds the host code (B/M/O), so any
// host code counts as on for website — but hosting alone never makes a client a
// Routine client: membership and the all-client tracks need a paid service 'active'.
const SVC_ON_SQL = "(status='active' OR (service='website' AND status IN ('B','M','O')))";
const FIRM_CLIENT_NAME = "Marketing Performance";
async function routineFirmClientId(env) {
  const r = await env.DB.prepare("SELECT id FROM sprint_clients WHERE name=? AND archived=0 LIMIT 1").bind(FIRM_CLIENT_NAME).first().catch(() => null);
  return r ? r.id : null;
}
__name(routineFirmClientId, "routineFirmClientId");
function routineAddDays(today, n) {
  const d = new Date(today + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().split("T")[0];
}
__name(routineAddDays, "routineAddDays");
function routineIsoWeek(today) {
  const d = new Date(today + "T00:00:00Z");
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThu.getTime()) / 864e5 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return d.getUTCFullYear() + "-W" + String(week).padStart(2, "0");
}
__name(routineIsoWeek, "routineIsoWeek");
function routinePeriodKey(cadence, today) {
  if (cadence === "weekly") return routineIsoWeek(today);
  if (cadence === "monthly") return today.slice(0, 7);
  if (cadence === "45day") return "45-" + Math.floor(new Date(today + "T00:00:00Z").getTime() / 864e5 / 45);
  return today;
}
__name(routinePeriodKey, "routinePeriodKey");
async function generateRoutineJobs(env, opts = {}) {
  const dryRun = !!opts.dry_run;
  const onlyClient = opts.client_id || null;
  const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  const dueDays = { daily: 1, weekly: 7, monthly: 30, "45day": 45 };
  const tmpls = (await env.DB.prepare(
    "SELECT * FROM sprint_templates WHERE is_routine=1 AND cadence IN ('daily','weekly','monthly','45day') ORDER BY sort_order"
  ).all()).results;
  let clientSql = "SELECT id, name FROM sprint_clients WHERE on_routine=1 AND archived=0";
  const cb = [];
  if (onlyClient) { clientSql += " AND id=?"; cb.push(onlyClient); }
  const clients = (await env.DB.prepare(clientSql).bind(...cb).all()).results;
  const firmId = await routineFirmClientId(env);
  const firmRows = firmId && (!onlyClient || onlyClient === firmId)
    ? (await env.DB.prepare("SELECT id, name FROM sprint_clients WHERE id=?").bind(firmId).all()).results : [];
  const svcRows = (await env.DB.prepare(`SELECT client_id, service FROM client_services WHERE ${SVC_ON_SQL}`).all()).results;
  const svcByClient = {};
  for (const s of svcRows) { (svcByClient[s.client_id] = svcByClient[s.client_id] || /* @__PURE__ */ new Set()).add(s.service); }
  // One read of this run's periods instead of one SELECT per (template x client).
  const periods = [...new Set(tmpls.map((t) => routinePeriodKey(t.cadence, today)))];
  const genDone = /* @__PURE__ */ new Set();
  if (periods.length) {
    const gr = (await env.DB.prepare(`SELECT template_id, client_id, period_key FROM routine_generation WHERE period_key IN (${periods.map(() => "?").join(",")})`).bind(...periods).all()).results;
    for (const g of gr) genDone.add(g.template_id + "|" + g.client_id + "|" + g.period_key);
  }
  const report = [];
  for (const t of tmpls) {
    const period = routinePeriodKey(t.cadence, today);
    const dueDate = routineAddDays(today, dueDays[t.cadence] || 7);
    const applies = (t.applies_when || "").split(",").map((s) => s.trim()).filter(Boolean);
    const isFirm = applies.includes("firm");
    const tasks = (await env.DB.prepare("SELECT * FROM sprint_template_tasks WHERE template_id=? ORDER BY sort_order").bind(t.id).all()).results;
    for (const c of (isFirm ? firmRows : clients)) {
      if (!isFirm) {
        const svc = svcByClient[c.id] || /* @__PURE__ */ new Set();
        // Empty applies_when needs a PAID service on; website hosting alone doesn't count.
        if (applies.length ? !applies.some((a) => svc.has(a)) : ![...svc].some((x) => x !== "website")) continue;
      }
      if (genDone.has(t.id + "|" + c.id + "|" + period)) { report.push({ template: t.name, client: c.name, period, action: "exists" }); continue; }
      if (dryRun) { report.push({ template: t.name, client: c.name, period, action: "would_create" }); continue; }
      const jobId = genId("job");
      const stmts = [
        env.DB.prepare("INSERT INTO sprint_jobs (id, client_id, name, status, assigned_to, due_date, created_at, updated_at) VALUES (?, ?, ?, 'Active', ?, ?, date('now'), date('now'))").bind(jobId, c.id, `${t.name} — ${period}`, "", dueDate)
      ];
      for (const tt of tasks) {
        stmts.push(
          env.DB.prepare("INSERT INTO sprint_tasks (id, job_id, client_id, task_id, notes, status, assigned_to, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'Not Started', ?, ?, date('now'), date('now'))").bind(genId("task"), jobId, c.id, tt.id, tt.notes, tt.assigned_to_role || "", dueDate)
        );
      }
      stmts.push(
        env.DB.prepare("INSERT OR IGNORE INTO routine_generation (template_id, client_id, period_key, job_id) VALUES (?, ?, ?, ?)").bind(t.id, c.id, period, jobId)
      );
      await env.DB.batch(stmts);
      report.push({ template: t.name, client: c.name, period, action: "created", job_id: jobId });
    }
  }
  return report;
}
__name(generateRoutineJobs, "generateRoutineJobs");
async function reapSupersededRoutineTasks(env) {
  // A routine job is SUPERSEDED once a later generation exists for the same
  // (template, client) — the cadence rolled to a new period (daily every day,
  // weekly/monthly/45day each period). Its still-open tasks are moot: "run X
  // today" from yesterday, last month's audit, etc. Delete the Not-Started ones
  // and any job left empty; Completed tasks are kept as history. Uses rowid
  // ordering (insertion = generation order) so it's period-format agnostic —
  // string-comparing period_key would misorder the numeric 45day keys.
  const stale = (await env.DB.prepare(
    `SELECT DISTINCT rg.job_id FROM routine_generation rg
     WHERE EXISTS (
       SELECT 1 FROM routine_generation r2
       WHERE r2.template_id=rg.template_id AND r2.client_id=rg.client_id AND r2.rowid > rg.rowid
     )
     AND EXISTS (SELECT 1 FROM sprint_tasks st WHERE st.job_id=rg.job_id AND st.status='Not Started' AND COALESCE(st.blocked_by,'')='')`
  ).all()).results || [];
  if (!stale.length) return { removed: 0, missed: 0 };
  const ids = stale.map((r) => r.job_id);
  let removed = 0, missed = 0;
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    const ph = chunk.map(() => "?").join(",");
    // 2026-11-12: never erase undelivered work without a trace. Before deleting a
    // superseded job's open steps, write ONE client_activity row per job saying the
    // cycle was missed (tool 'routine:<template>', kind 'missed'). Firm-wide chores
    // are not client work, so they are cleared without a row. Blocked steps
    // (waiting on someone) are kept, not deleted.
    const open = (await env.DB.prepare(
      `SELECT j.id job_id, j.client_id, j.name job_name, c.name client_name, rg.template_id,
              SUM(CASE WHEN t.status='Not Started' AND COALESCE(t.blocked_by,'')='' THEN 1 ELSE 0 END) open_n,
              COUNT(t.id) total_n
         FROM sprint_jobs j JOIN routine_generation rg ON rg.job_id=j.id
         LEFT JOIN sprint_templates tm ON tm.id=rg.template_id
         LEFT JOIN sprint_clients c ON c.id=j.client_id
         LEFT JOIN sprint_tasks t ON t.job_id=j.id
        WHERE j.id IN (${ph}) AND COALESCE(tm.applies_when,'') != 'firm'
        GROUP BY j.id`
    ).bind(...chunk).all()).results || [];
    const rows = open.filter((o) => o.open_n > 0).map((o) => env.DB.prepare(
      "INSERT INTO client_activity (client_id, client_name, tool, kind, summary, created_at) VALUES (?, ?, ?, 'missed', ?, CURRENT_TIMESTAMP)"
    ).bind(o.client_id, o.client_name, "routine:" + o.template_id, `${o.job_name}: ${o.open_n} of ${o.total_n} steps not done when the cycle closed`));
    if (rows.length) { await env.DB.batch(rows); missed += rows.length; }
    const r = await env.DB.prepare(`DELETE FROM sprint_tasks WHERE status='Not Started' AND COALESCE(blocked_by,'')='' AND job_id IN (${ph})`).bind(...chunk).run();
    removed += r.meta?.changes || 0;
    await env.DB.prepare(`DELETE FROM sprint_jobs WHERE id IN (${ph}) AND NOT EXISTS (SELECT 1 FROM sprint_tasks st WHERE st.job_id=sprint_jobs.id)`).bind(...chunk).run();
  }
  return { removed, missed };
}
__name(reapSupersededRoutineTasks, "reapSupersededRoutineTasks");
async function handleRoutineGenerate(request, env) {
  const body = await request.json().catch(() => ({}));
  const report = await generateRoutineJobs(env, { client_id: body.client_id || null, dry_run: !!body.dry_run });
  return json({ ok: true, created: report.filter((r) => r.action === "created").length, count: report.length, report });
}
__name(handleRoutineGenerate, "handleRoutineGenerate");
async function handleRoutineStatus(request, env) {
  const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  const tmpls = (await env.DB.prepare("SELECT id, name, cadence, applies_when, sort_order FROM sprint_templates WHERE is_routine=1 ORDER BY sort_order").all()).results;
  const gen = (await env.DB.prepare("SELECT template_id, COUNT(*) n, MAX(period_key) last_period, MAX(created_at) last_at FROM routine_generation GROUP BY template_id").all()).results;
  const byT = {};
  for (const g of gen) byT[g.template_id] = g;
  const out = tmpls.map((t) => ({ ...t, generated_total: byT[t.id]?.n || 0, last_period: byT[t.id]?.last_period || null, last_at: byT[t.id]?.last_at || null }));
  return json({ today, templates: out });
}
__name(handleRoutineStatus, "handleRoutineStatus");
async function handleRoutineBoard(request, env) {
  const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  const tmpls = (await env.DB.prepare("SELECT id, name, cadence, applies_when, sort_order FROM sprint_templates WHERE is_routine=1 AND cadence IN ('daily','weekly','monthly','45day') ORDER BY sort_order").all()).results;
  const firmId = await routineFirmClientId(env);
  const clients = (await env.DB.prepare("SELECT id, name, COALESCE(stage,'') stage FROM sprint_clients WHERE (on_routine=1 OR id=?) AND archived=0 ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END, name").bind(firmId || "", firmId || "").all()).results;
  for (const c of clients) c.firm = c.id === firmId;
  const svcRows = (await env.DB.prepare(`SELECT client_id, service FROM client_services WHERE ${SVC_ON_SQL}`).all()).results;
  const svcByClient = {};
  for (const s of svcRows) { (svcByClient[s.client_id] = svcByClient[s.client_id] || {})[s.service] = 1; }
  // Missed cycles in the last 90 days, per (client, template) — written by the reaper.
  const missedRows = (await env.DB.prepare(
    "SELECT client_id, SUBSTR(tool, 9) template_id, COUNT(*) n, MAX(created_at) last_at FROM client_activity WHERE kind='missed' AND tool LIKE 'routine:%' AND created_at >= datetime('now','-90 days') GROUP BY client_id, tool"
  ).all()).results || [];
  const missedMap = {};
  for (const m of missedRows) missedMap[m.client_id + "|" + m.template_id] = { n: m.n, last_at: m.last_at };
  // Paying clients the Routine is NOT covering: unarchived, at least one service ON,
  // on_routine=0. These get no recurring work until someone adds them, so say so.
  const uncovered = (await env.DB.prepare(
    `SELECT c.id, c.name, COALESCE(c.stage,'') stage, GROUP_CONCAT(s.service, ', ') services
       FROM sprint_clients c JOIN client_services s ON s.client_id=c.id AND s.status='active'
      WHERE c.archived=0 AND COALESCE(c.on_routine,0)=0 AND c.id != ?
      GROUP BY c.id ORDER BY c.name`
  ).bind(firmId || "").all()).results || [];
  const periodByCadence = {
    daily: routinePeriodKey("daily", today),
    weekly: routinePeriodKey("weekly", today),
    monthly: routinePeriodKey("monthly", today),
    "45day": routinePeriodKey("45day", today)
  };
  const periods = [...new Set(Object.values(periodByCadence))];
  const genRows = periods.length ? (await env.DB.prepare(
    `SELECT template_id, client_id, period_key, job_id FROM routine_generation WHERE period_key IN (${periods.map(() => "?").join(",")})`
  ).bind(...periods).all()).results : [];
  const genMap = {};
  const jobIds = [];
  for (const g of genRows) { genMap[g.template_id + "|" + g.client_id + "|" + g.period_key] = g.job_id; if (g.job_id) jobIds.push(g.job_id); }
  const taskByJob = {};
  // Chunked: D1 allows at most 100 bound variables per statement, and with every
  // paying client on the Routine there are far more jobs than that per period.
  for (let i = 0; i < jobIds.length; i += 90) {
    const chunk = jobIds.slice(i, i + 90);
    const trows = (await env.DB.prepare(
      `SELECT job_id, COUNT(*) total, SUM(CASE WHEN status='Complete' THEN 1 ELSE 0 END) done, MIN(due_date) due FROM sprint_tasks WHERE job_id IN (${chunk.map(() => "?").join(",")}) GROUP BY job_id`
    ).bind(...chunk).all()).results;
    for (const t of trows) taskByJob[t.job_id] = t;
  }
  const lastRows = (await env.DB.prepare("SELECT client_id, MAX(created_at) last_at FROM routine_generation GROUP BY client_id").all()).results;
  const lastByClient = {};
  for (const r of lastRows) lastByClient[r.client_id] = r.last_at;
  const availableClients = (await env.DB.prepare(
    "SELECT id, name FROM sprint_clients WHERE archived=0 AND status='Active' AND COALESCE(on_routine,0)=0 ORDER BY name"
  ).all()).results;
  const cells = {};
  const pulse = {};
  for (const cad of ["daily", "weekly", "monthly", "45day"]) pulse[cad] = { total: 0, done: 0, partial: 0, pending: 0, overdue: 0, none: 0 };
  for (const c of clients) {
    cells[c.id] = {};
    for (const t of tmpls) {
      const applies = (t.applies_when || "").split(",").map((s) => s.trim()).filter(Boolean);
      const sv = svcByClient[c.id] || {};
      const applicable = applies.includes("firm") ? c.firm
        : (c.firm && !Object.keys(sv).filter((x) => x !== "website").length) ? false
        : applies.length ? applies.some((a) => sv[a]) : Object.keys(sv).filter((x) => x !== "website").length > 0;
      const period = periodByCadence[t.cadence];
      const jobId = genMap[t.id + "|" + c.id + "|" + period] || null;
      let status = "na", total = 0, done = 0, due = null;
      if (applicable) {
        if (!jobId) status = "none";
        else {
          const tk = taskByJob[jobId] || { total: 0, done: 0, due: null };
          total = tk.total || 0; done = tk.done || 0; due = tk.due || null;
          if (total > 0 && done >= total) status = "done";
          else if (due && due < today) status = "overdue";
          else if (done > 0) status = "partial";
          else status = "pending";
        }
        pulse[t.cadence].total++;
        pulse[t.cadence][status] = (pulse[t.cadence][status] || 0) + 1;
      }
      const ms = missedMap[c.id + "|" + t.id];
      cells[c.id][t.id] = { applicable, status, total, done, due, job_id: jobId, missed: ms ? ms.n : 0, missed_last: ms ? ms.last_at : null };
    }
  }
  const missedTotal = missedRows.reduce((a, m) => a + m.n, 0);
  return json({ today, templates: tmpls, clients, cells, lastGenerated: lastByClient, pulse, availableClients, uncovered, missedTotal });
}
__name(handleRoutineBoard, "handleRoutineBoard");
async function handleRoutineClientToggle(request, env, clientId) {
  const body = await request.json().catch(() => ({}));
  const on = body.on_routine ? 1 : 0;
  // Adding a client to the Routine moves an onboarding client to the routine stage.
  // Removing is an opt-out: the stage stays, only recurring generation stops.
  await env.DB.prepare(
    "UPDATE sprint_clients SET on_routine=?, stage=CASE WHEN ?=1 AND COALESCE(stage,'') IN ('','onboarding') THEN 'routine' ELSE stage END, updated_at=date('now') WHERE id=?"
  ).bind(on, on, clientId).run();
  return json({ ok: true, on_routine: on });
}
__name(handleRoutineClientToggle, "handleRoutineClientToggle");
async function handleRoutineJobTasks(request, env, jobId) {
  const job = await env.DB.prepare(
    "SELECT j.id, j.name, j.client_id, j.due_date, (SELECT name FROM sprint_clients WHERE id=j.client_id) client_name FROM sprint_jobs j WHERE j.id=?"
  ).bind(jobId).first();
  if (!job) return json({ error: "not found" }, 404);
  const tasks = (await env.DB.prepare(
    "SELECT t.id, t.notes, t.status, t.assigned_to, t.due_date, COALESCE(tt.tool_key,'') AS tool_key FROM sprint_tasks t LEFT JOIN sprint_template_tasks tt ON tt.id = REPLACE(t.task_id,'tmpl-','') WHERE t.job_id=? ORDER BY t.created_at"
  ).bind(jobId).all()).results;
  return json({ job, tasks });
}
__name(handleRoutineJobTasks, "handleRoutineJobTasks");
async function callClaude(env, messages, model = "claude-sonnet-5", system = null) {
  if (!env.ANTHROPIC_API_KEY)
    throw new Error("ANTHROPIC_API_KEY not set");
  const body = { model, max_tokens: 2048, messages, thinking: { type: "disabled" } };
  if (system)
    body.system = system;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Claude API error ${res.status}: ${err.slice(0, 200)}`);
  }
  const data = await res.json();
  const textBlock = (data.content || []).find((b) => b.type === "text");
  return textBlock?.text || "";
}
__name(callClaude, "callClaude");
function validateExtraction(parsed) {
  if (!parsed || !Array.isArray(parsed.jobs))
    return false;
  return parsed.jobs.every((j) => typeof j.name === "string" && Array.isArray(j.tasks));
}
__name(validateExtraction, "validateExtraction");
function matchClient(extractedName, clients) {
  const normalize = /* @__PURE__ */ __name((s) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\b(llc|inc|co|corp|ltd|group|solutions|services)\b/g, "").trim(), "normalize");
  const t = normalize(extractedName || "");
  if (!t)
    return null;
  return clients.find((c) => {
    const cn = normalize(c.name);
    return cn.includes(t) || t.includes(cn);
  }) || null;
}
__name(matchClient, "matchClient");
async function getValidGmailToken(env) {
  const row = await env.DB.prepare(
    "SELECT * FROM sprint_gmail_tokens WHERE id=?"
  ).bind("main").first();
  if (!row)
    return null;
  const expiry = new Date(row.token_expiry);
  const fiveMinFromNow = new Date(Date.now() + 5 * 60 * 1e3);
  if (expiry <= fiveMinFromNow) {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        refresh_token: row.refresh_token,
        grant_type: "refresh_token"
      })
    });
    if (!res.ok)
      return null;
    const data = await res.json();
    const newExpiry = new Date(Date.now() + data.expires_in * 1e3).toISOString();
    await env.DB.prepare(
      "UPDATE sprint_gmail_tokens SET access_token=?, token_expiry=? WHERE id=?"
    ).bind(data.access_token, newExpiry, "main").run();
    return data.access_token;
  }
  return row.access_token;
}
__name(getValidGmailToken, "getValidGmailToken");
async function handleGmailAuth(request, env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_REDIRECT_URI) {
    return json({ error: "GOOGLE_CLIENT_ID or GOOGLE_REDIRECT_URI not configured" }, 500);
  }
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/gmail.readonly",
    access_type: "offline",
    // select_account forces Google's account chooser (otherwise it silently
    // reuses whichever account is active — kept landing on robertlbutt@);
    // login_hint pre-selects the right one.
    prompt: "select_account consent",
    login_hint: "robertlbutt3@gmail.com"
  });
  return redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}
__name(handleGmailAuth, "handleGmailAuth");
async function handleGmailCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  if (error || !code)
    return redirect("/?gmail_error=access_denied");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: env.GOOGLE_REDIRECT_URI,
      grant_type: "authorization_code"
    })
  });
  if (!res.ok)
    return redirect("/?gmail_error=token_exchange_failed");
  const data = await res.json();
  const expiry = new Date(Date.now() + data.expires_in * 1e3).toISOString();
  await env.DB.prepare(`
    INSERT INTO sprint_gmail_tokens (id, access_token, refresh_token, token_expiry, last_checked)
    VALUES ('main', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      access_token=excluded.access_token,
      refresh_token=excluded.refresh_token,
      token_expiry=excluded.token_expiry
  `).bind(data.access_token, data.refresh_token, expiry).run();
  return redirect("/?gmail_connected=1");
}
__name(handleGmailCallback, "handleGmailCallback");
async function handleGmailStatus(request, env) {
  try {
    const row = await env.DB.prepare(
      "SELECT last_checked, cron_last_run, cron_last_error FROM sprint_gmail_tokens WHERE id=?"
    ).bind("main").first();
    return json({
      connected: !!row,
      last_checked: row?.last_checked || null,
      cron_last_run: row?.cron_last_run || null,
      cron_last_error: row?.cron_last_error || null
    });
  } catch {
    return json({ connected: false, last_checked: null, cron_last_run: null, cron_last_error: null });
  }
}
__name(handleGmailStatus, "handleGmailStatus");
async function handleGmailPollNow(request, env) {
  try {
    const result = await runGmailPoll(env, true);
    if (result.error)
      return json({ ok: false, error: result.error, debug: result.debug });
    return json({ ok: true, processed: result.processed || 0, debug: result.debug });
  } catch (err) {
    return json({ ok: false, error: err.message }, 500);
  }
}
__name(handleGmailPollNow, "handleGmailPollNow");
var GMAIL_BATCH_LIMIT = 20;
async function runGmailPoll(env, debug = false) {
  const dbg = [];
  const token = await getValidGmailToken(env);
  if (!token)
    return { processed: 0, error: "Gmail not connected or token refresh failed" };
  const row = await env.DB.prepare(
    "SELECT last_checked FROM sprint_gmail_tokens WHERE id=?"
  ).bind("main").first();
  const since = row?.last_checked;
  dbg.push(`last_checked: ${since || "none"}`);
  let q = "-in:spam -in:trash -in:drafts";
  if (since) {
    q += ` after:${Math.floor(new Date(since).getTime() / 1e3)}`;
  } else {
    q += ` after:${Math.floor((Date.now() - 864e5) / 1e3)}`;
  }
  dbg.push(`query: ${q}`);
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${GMAIL_BATCH_LIMIT}&q=${encodeURIComponent(q)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!listRes.ok) {
    const errBody = await listRes.text();
    return { processed: 0, error: `Gmail list error: ${listRes.status}`, debug: dbg.concat([`list response: ${errBody.slice(0, 200)}`]) };
  }
  const listData = await listRes.json();
  const messages = listData.messages || [];
  dbg.push(`messages found: ${messages.length}`);
  const clientsRes = await env.DB.prepare(
    "SELECT id, name FROM sprint_clients WHERE archived=0"
  ).all();
  const clients = clientsRes.results;
  let processed = 0;
  for (const msg of messages) {
    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=full`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!msgRes.ok) {
      dbg.push(`msg fetch failed: ${msgRes.status}`);
      continue;
    }
    const msgData = await msgRes.json();
    const headers = msgData.payload?.headers || [];
    const subject = headers.find((h) => h.name === "Subject")?.value || "(no subject)";
    const fromHeader = headers.find((h) => h.name === "From")?.value || "";
    dbg.push(`msg: "${subject}" from: ${fromHeader.slice(0, 40)}`);
    let body = "";
    const extractBody = /* @__PURE__ */ __name((part) => {
      if (part.mimeType === "text/plain" && part.body?.data) {
        try {
          body += atob(part.body.data.replace(/-/g, "+").replace(/_/g, "/"));
        } catch {
        }
      }
      if (part.parts)
        part.parts.forEach(extractBody);
    }, "extractBody");
    extractBody(msgData.payload || {});
    if (!body.trim()) {
      dbg.push(`  \u2192 skipped: no text body`);
      continue;
    }
    const rawText = `Subject: ${subject}
From: ${fromHeader}

${body.slice(0, 3e3)}`;
    let isWorkRequest = false;
    try {
      const classText = await callClaude(env, [{
        role: "user",
        content: `Is this email a client work request, project inquiry, or action item that needs project tracking? Reply with only "yes" or "no".

${rawText}`
      }], "claude-haiku-4-5-20251001");
      isWorkRequest = classText.trim().toLowerCase().startsWith("yes");
      dbg.push(`  \u2192 classified: ${isWorkRequest ? "YES" : "no"}`);
    } catch (e) {
      dbg.push(`  \u2192 classify error: ${e.message}`);
      continue;
    }
    if (!isWorkRequest)
      continue;
    let extracted = null;
    try {
      const extractText = await callClaude(env, [{
        role: "user",
        content: `Extract the client work request from this email. Return ONLY valid JSON: {"client_name": "string", "jobs": [{"name": "string", "tasks": [{"name": "string"}]}]}. If you cannot extract structured data, return {"client_name": "", "jobs": []}.

${rawText}`
      }], "claude-sonnet-5");
      const jsonMatch = extractText.match(/\{[\s\S]*\}/);
      if (jsonMatch)
        extracted = JSON.parse(jsonMatch[0]);
    } catch {
      extracted = null;
    }
    if (!extracted || !validateExtraction(extracted)) {
      extracted = { client_name: "", jobs: [] };
    }
    const matched = matchClient(extracted.client_name || "", clients);
    const id = genId("intake");
    await env.DB.prepare(`
      INSERT INTO sprint_intake (id, source, subject, raw_text, extracted_json, suggested_client_id, suggested_client_name, status)
      VALUES (?, 'email', ?, ?, ?, ?, ?, 'pending')
    `).bind(
      id,
      subject,
      rawText,
      JSON.stringify(extracted),
      matched?.id || null,
      extracted.client_name || fromHeader
    ).run();
    processed++;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await env.DB.prepare(
    "UPDATE sprint_gmail_tokens SET last_checked=?, cron_last_run=?, cron_last_error=NULL WHERE id=?"
  ).bind(now, now, "main").run();
  return { processed, debug: dbg };
}
__name(runGmailPoll, "runGmailPoll");
async function handleIntakeList(request, env) {
  try {
    const items = await env.DB.prepare(
      `SELECT * FROM sprint_intake WHERE status='pending' ORDER BY created_at DESC`
    ).all();
    return json(items.results);
  } catch {
    return json([]);
  }
}
__name(handleIntakeList, "handleIntakeList");
async function extractDocxText(bytes) {
  const view = new DataView(bytes);
  let offset = 0;
  while (offset < bytes.byteLength - 30) {
    if (view.getUint32(offset, true) !== 67324752)
      break;
    const compression = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const filenameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const filename = new TextDecoder().decode(new Uint8Array(bytes, offset + 30, filenameLen));
    const dataOffset = offset + 30 + filenameLen + extraLen;
    if (filename === "word/document.xml") {
      let data = new Uint8Array(bytes, dataOffset, compressedSize);
      if (compression === 8) {
        const ds = new DecompressionStream("deflate-raw");
        const writer = ds.writable.getWriter();
        const reader = ds.readable.getReader();
        writer.write(data);
        writer.close();
        const chunks = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done)
            break;
          chunks.push(value);
        }
        const out = new Uint8Array(chunks.reduce((a, b) => a + b.length, 0));
        let pos = 0;
        for (const chunk of chunks) {
          out.set(chunk, pos);
          pos += chunk.length;
        }
        data = out;
      }
      const xml = new TextDecoder().decode(data);
      return xml.replace(/<w:t[^>]*>/g, "").replace(/<\/w:t>/g, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 1e4);
    }
    offset = dataOffset + compressedSize;
  }
  return "";
}
__name(extractDocxText, "extractDocxText");
async function handleIntakeUpload(request, env) {
  let fileBytes, filename, mimeType;
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!file)
      return json({ error: "No file provided" }, 400);
    filename = file.name || "document";
    mimeType = file.type || "application/octet-stream";
    fileBytes = await file.arrayBuffer();
  } catch {
    return json({ error: "Invalid file upload" }, 400);
  }
  if (fileBytes.byteLength > 10 * 1024 * 1024) {
    return json({ error: "File too large (max 10MB)" }, 413);
  }
  const ext = filename.toLowerCase().split(".").pop();
  const supported = ["pdf", "txt", "doc", "docx"];
  if (!supported.includes(ext)) {
    return json({ error: "Unsupported file type. Please upload a PDF, DOCX, DOC, or TXT file." }, 400);
  }
  let extractText;
  const isPdf = ext === "pdf" || mimeType === "application/pdf";
  const isDocx = ext === "docx" || ext === "doc";
  if (isPdf) {
    const b64 = btoa(String.fromCharCode(...new Uint8Array(fileBytes)));
    try {
      extractText = await callClaude(env, [{
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } },
          { type: "text", text: 'Extract all jobs, phases, milestones, and tasks from this proposal or document. Return ONLY valid JSON: {"client_name": "string", "jobs": [{"name": "string", "tasks": [{"name": "string", "notes": "string"}]}]}. Be thorough \u2014 capture every deliverable, phase, and task mentioned.' }
        ]
      }], "claude-sonnet-5");
    } catch (err) {
      return json({ error: `Extraction failed: ${err.message}` }, 500);
    }
  } else if (isDocx) {
    let rawText = "";
    try {
      rawText = await extractDocxText(fileBytes);
    } catch {
    }
    if (!rawText)
      return json({ error: "Could not read DOCX file. Try saving as PDF or TXT." }, 422);
    try {
      extractText = await callClaude(env, [{
        role: "user",
        content: `Extract all jobs, phases, milestones, and tasks from this proposal or document. Return ONLY valid JSON: {"client_name": "string", "jobs": [{"name": "string", "tasks": [{"name": "string", "notes": "string"}]}]}.

${rawText}`
      }], "claude-sonnet-5");
    } catch (err) {
      return json({ error: `Extraction failed: ${err.message}` }, 500);
    }
  } else {
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const rawText = decoder.decode(fileBytes).slice(0, 1e4);
    try {
      extractText = await callClaude(env, [{
        role: "user",
        content: `Extract all jobs, phases, milestones, and tasks from this proposal or document. Return ONLY valid JSON: {"client_name": "string", "jobs": [{"name": "string", "tasks": [{"name": "string", "notes": "string"}]}]}.

${rawText}`
      }], "claude-sonnet-5");
    } catch (err) {
      return json({ error: `Extraction failed: ${err.message}` }, 500);
    }
  }
  let extracted = null;
  try {
    const jsonMatch = extractText.match(/\{[\s\S]*\}/);
    if (jsonMatch)
      extracted = JSON.parse(jsonMatch[0]);
  } catch {
    extracted = null;
  }
  if (!extracted || !validateExtraction(extracted)) {
    extracted = { client_name: "", jobs: [] };
  }
  const clientsRes = await env.DB.prepare(
    "SELECT id, name FROM sprint_clients WHERE archived=0"
  ).all();
  const matched = matchClient(extracted.client_name || "", clientsRes.results);
  const id = genId("intake");
  const rawTextForDb = isPdf ? `[PDF: ${filename}]` : new TextDecoder("utf-8", { fatal: false }).decode(fileBytes).slice(0, 5e3);
  await env.DB.prepare(`
    INSERT INTO sprint_intake (id, source, subject, raw_text, extracted_json, suggested_client_id, suggested_client_name, status)
    VALUES (?, 'proposal', ?, ?, ?, ?, ?, 'pending')
  `).bind(
    id,
    filename,
    rawTextForDb,
    JSON.stringify(extracted),
    matched?.id || null,
    extracted.client_name || filename
  ).run();
  const openingMsg = `I've analyzed **${filename}** and extracted the following structure:

${(extracted.jobs || []).map(
    (j) => `**${j.name}**
${(j.tasks || []).map((t) => `  - ${t.name}`).join("\n")}`
  ).join("\n\n") || "_(No structured content found \u2014 try uploading a cleaner version)_"}

You can ask me to add, remove, rename, or split any jobs or tasks. When you're happy with the structure, click **Add to Client**.`;
  const chatId = genId("chat");
  await env.DB.prepare(
    "INSERT INTO sprint_intake_chat (id, intake_id, role, content) VALUES (?, ?, ?, ?)"
  ).bind(chatId, id, "assistant", openingMsg).run();
  return json({ intake_id: id, extracted, suggested_client: matched, opening_message: openingMsg });
}
__name(handleIntakeUpload, "handleIntakeUpload");
async function handleIntakeChat(request, env) {
  const body = await request.json().catch(() => ({}));
  const { intake_id, message } = body;
  if (!intake_id || !message)
    return json({ error: "intake_id and message required" }, 400);
  const intake = await env.DB.prepare(
    "SELECT * FROM sprint_intake WHERE id=?"
  ).bind(intake_id).first();
  if (!intake)
    return json({ error: "Intake item not found" }, 404);
  const historyRes = await env.DB.prepare(
    "SELECT role, content FROM sprint_intake_chat WHERE intake_id=? ORDER BY created_at DESC LIMIT 20"
  ).bind(intake_id).all();
  const history = historyRes.results.reverse();
  await env.DB.prepare(
    "INSERT INTO sprint_intake_chat (id, intake_id, role, content) VALUES (?, ?, ?, ?)"
  ).bind(genId("chat"), intake_id, "user", message).run();
  const systemContext = `You are helping refine a project structure extracted from a proposal. Current extraction:
${intake.extracted_json}

When you modify the structure, include the full updated JSON in a markdown code block:
\`\`\`json
{"client_name": "...", "jobs": [...]}
\`\`\`

Be concise and helpful.`;
  const messages = [
    { role: "user", content: systemContext },
    { role: "assistant", content: "Understood. I'll help refine the extraction." },
    ...history.map((h) => ({ role: h.role, content: h.content })),
    { role: "user", content: message }
  ];
  let reply;
  try {
    reply = await callClaude(env, messages, "claude-sonnet-5");
  } catch (err) {
    return json({ error: `Claude error: ${err.message}` }, 500);
  }
  await env.DB.prepare(
    "INSERT INTO sprint_intake_chat (id, intake_id, role, content) VALUES (?, ?, ?, ?)"
  ).bind(genId("chat"), intake_id, "assistant", reply).run();
  let updatedExtracted = null;
  const jsonBlock = reply.match(/```json\s*([\s\S]*?)```/);
  if (jsonBlock) {
    try {
      const parsed = JSON.parse(jsonBlock[1]);
      if (validateExtraction(parsed)) {
        updatedExtracted = parsed;
        await env.DB.prepare(
          "UPDATE sprint_intake SET extracted_json=? WHERE id=?"
        ).bind(JSON.stringify(parsed), intake_id).run();
      }
    } catch {
    }
  }
  return json({ reply, updated_extraction: updatedExtracted });
}
__name(handleIntakeChat, "handleIntakeChat");
async function handleIntakeConfirm(request, env, intakeId) {
  const body = await request.json().catch(() => ({}));
  const { client_id, create_client_name } = body;
  const intake = await env.DB.prepare(
    "SELECT * FROM sprint_intake WHERE id=?"
  ).bind(intakeId).first();
  if (!intake)
    return json({ error: "Not found" }, 404);
  let targetClientId = client_id;
  if (!targetClientId && create_client_name) {
    const cname = create_client_name.trim();
    const exists = await env.DB.prepare(
      "SELECT id FROM sprint_clients WHERE name=? AND archived=0"
    ).bind(cname).first();
    if (exists) {
      targetClientId = exists.id;
    } else {
      targetClientId = genId("client");
      await env.DB.prepare(
        `INSERT INTO sprint_clients (id, name, status, archived) VALUES (?, ?, 'Active', 0)`
      ).bind(targetClientId, cname).run();
    }
  }
  if (!targetClientId)
    return json({ error: "client_id or create_client_name required" }, 400);
  let extracted;
  try {
    extracted = JSON.parse(intake.extracted_json);
  } catch {
    extracted = { jobs: [] };
  }
  if (!validateExtraction(extracted))
    return json({ error: "Invalid extraction \u2014 refine before confirming" }, 400);
  const ops = [];
  for (const job of extracted.jobs) {
    const jobId = genId("job");
    ops.push(env.DB.prepare(
      `INSERT INTO sprint_jobs (id, client_id, name, status) VALUES (?, ?, ?, 'Active')`
    ).bind(jobId, targetClientId, job.name));
    for (const task of job.tasks || []) {
      ops.push(env.DB.prepare(
        `INSERT INTO sprint_tasks (id, job_id, client_id, notes, status) VALUES (?, ?, ?, ?, 'Not Started')`
      ).bind(genId("task"), jobId, targetClientId, task.name || task.notes || ""));
    }
  }
  ops.push(env.DB.prepare(
    `UPDATE sprint_intake SET status='confirmed' WHERE id=?`
  ).bind(intakeId));
  await env.DB.batch(ops);
  return json({ success: true, client_id: targetClientId, jobs_created: extracted.jobs.length });
}
__name(handleIntakeConfirm, "handleIntakeConfirm");
async function handleIntakeDismiss(request, env, intakeId) {
  await env.DB.prepare(
    `UPDATE sprint_intake SET status='dismissed' WHERE id=?`
  ).bind(intakeId).run();
  return json({ success: true });
}
__name(handleIntakeDismiss, "handleIntakeDismiss");
async function handleIntakeBulkDismiss(request, env) {
  const { ids } = await request.json().catch(() => ({}));
  if (!Array.isArray(ids) || !ids.length)
    return json({ error: "ids required" }, 400);
  const stmts = ids.map(
    (id) => env.DB.prepare(`UPDATE sprint_intake SET status='dismissed' WHERE id=?`).bind(id)
  );
  await env.DB.batch(stmts);
  return json({ success: true, dismissed: ids.length });
}
__name(handleIntakeBulkDismiss, "handleIntakeBulkDismiss");
async function handleAssistant(request, env) {
  const { message } = await request.json().catch(() => ({}));
  if (!message || !message.trim())
    return json({ error: "No message" }, 400);
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const clients = await env.DB.prepare(
    `SELECT id, name FROM sprint_clients WHERE archived=0 ORDER BY name`
  ).all().then((r) => r.results || []);
  const allJobs = await env.DB.prepare(
    `SELECT id, client_id, name, status FROM sprint_jobs ORDER BY status='Active' DESC, name`
  ).all().then((r) => r.results || []);
  const clientList = clients.map((c) => {
    const cjobs = allJobs.filter((j) => j.client_id === c.id).map((j) => `    - "${j.name}" (id:${j.id}, status:${j.status})`).join("\n");
    return `- "${c.name}" (id:${c.id})${cjobs ? "\n  Jobs:\n" + cjobs : " [no jobs]"}`;
  }).join("\n");
  const systemPrompt = `You are a project tracker assistant. Today is ${today}.

Clients and their jobs:
${clientList}

Respond with JSON only (no markdown):
{
  "action": "create_job" | "create_task" | "none",
  "client_id": "<matched client id or null>",
  "job_id": "<matched job id or null \u2014 for create_task, prefer Active jobs>",
  "job_name": "<for create_job: the job name. For create_task with no matching job: a short new job name to create first>",
  "task_text": "<full task description for create_task>",
  "due_date": "<YYYY-MM-DD or null \u2014 compute from relative terms like 'tomorrow' using today=${today}>",
  "auto_create_job": <true if create_task needs a new job first, false otherwise>,
  "response": "<concise confirmation under 10 words>"
}

Rules:
- Fuzzy match client names ("Sheppard's" = "Sheppards Glass", "Robbie" or "Robbie To-Do" = "Robbie To-Do")
- For create_task: find the best matching job. If client has no matching job, set auto_create_job=true and provide job_name
- If client has no active jobs and no clear job is specified, set job_name to something sensible (e.g. "Tasks" or infer from the task)
- Parse due dates: "tomorrow"=${tomorrow}, "next week"=add 7 days, etc.
- Keep response short and confident`;
  const aiText = await callClaude(env, [{ role: "user", content: message }], "claude-haiku-4-5-20251001", systemPrompt);
  let parsed;
  try {
    const jsonMatch = aiText.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[0] : aiText);
  } catch {
    return json({ response: aiText.slice(0, 200), action: "none" });
  }
  const { action, client_id, job_name, task_text, due_date, auto_create_job, response: aiResponse } = parsed;
  let { job_id } = parsed;
  if (action === "create_job" && client_id && job_name) {
    const jid = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO sprint_jobs (id, client_id, name, status, created_at, updated_at) VALUES (?, ?, ?, 'Active', datetime('now'), datetime('now'))`
    ).bind(jid, client_id, job_name).run();
    return json({ response: aiResponse || `Created job "${job_name}"`, action: "job_created", refresh: true });
  }
  if (action === "create_task" && client_id && task_text) {
    if (auto_create_job && job_name) {
      const jid = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO sprint_jobs (id, client_id, name, status, created_at, updated_at) VALUES (?, ?, ?, 'Active', datetime('now'), datetime('now'))`
      ).bind(jid, client_id, job_name).run();
      job_id = jid;
    }
    if (!job_id)
      return json({ response: "Which job should I add that to?", action: "none" });
    const targetJob = allJobs.find((j) => j.id === job_id);
    const tid = crypto.randomUUID();
    const dueBind = due_date || null;
    await env.DB.prepare(
      `INSERT INTO sprint_tasks (id, job_id, client_id, notes, status, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, 'Open', ?, datetime('now'), datetime('now'))`
    ).bind(tid, job_id, client_id, task_text, dueBind).run();
    const dueStr = due_date ? ` (due ${due_date})` : "";
    return json({ response: aiResponse || `Added task to ${targetJob ? targetJob.name : "job"}${dueStr}`, action: "task_created", refresh: true });
  }
  return json({ response: aiResponse || "Done.", action: "none" });
}
__name(handleAssistant, "handleAssistant");
async function handleIntakeSaveAsNote(request, env, intakeId) {
  const body = await request.json().catch(() => ({}));
  const { job_id } = body;
  if (!job_id)
    return json({ error: "job_id required" }, 400);
  const item = await env.DB.prepare("SELECT * FROM sprint_intake WHERE id=?").bind(intakeId).first();
  if (!item)
    return json({ error: "Not found" }, 404);
  const job = await env.DB.prepare("SELECT notes FROM sprint_jobs WHERE id=?").bind(job_id).first();
  if (!job)
    return json({ error: "Job not found" }, 404);
  const timestamp = (/* @__PURE__ */ new Date()).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const noteText = `[${timestamp}] ${item.subject || "Email note"}
${(item.raw_text || "").slice(0, 2e3)}`.trim();
  const existing = job.notes || "";
  const newNotes = existing ? existing + "\n\n---\n\n" + noteText : noteText;
  await env.DB.batch([
    env.DB.prepare('UPDATE sprint_jobs SET notes=?, updated_at=datetime("now") WHERE id=?').bind(newNotes, job_id),
    env.DB.prepare('UPDATE sprint_intake SET status="dismissed" WHERE id=?').bind(intakeId)
  ]);
  return json({ success: true });
}
__name(handleIntakeSaveAsNote, "handleIntakeSaveAsNote");
async function handlePushAdData(request, env) {
  const secret = request.headers.get("X-Internal-Secret");
  if (!secret || secret !== env.INTERNAL_PUSH_SECRET) {
    return json({ error: "Forbidden" }, 403);
  }
  const body = await request.json().catch(() => null);
  if (!body || !body.client_id || !body.data_type || !Array.isArray(body.payload)) {
    return json({ error: "Missing fields: client_id, data_type, payload required" }, 400);
  }
  const client = await env.DB.prepare("SELECT id FROM sprint_clients WHERE id=?").bind(body.client_id).first();
  if (!client)
    return json({ error: "Client not found" }, 404);
  const id = genId("cac");
  await env.DB.prepare(`
    INSERT INTO client_ad_cache (id, client_id, data_type, payload_json, date_range, fetched_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(client_id, data_type) DO UPDATE SET
      id=excluded.id,
      payload_json=excluded.payload_json,
      date_range=excluded.date_range,
      fetched_at=excluded.fetched_at
  `).bind(id, body.client_id, body.data_type, JSON.stringify(body.payload), body.date_range || "").run();
  return json({ success: true, rows: body.payload.length });
}
__name(handlePushAdData, "handlePushAdData");
async function handlePortal(request, env, token) {
  if (!token || token.length < 8) {
    return new Response(getPortalNotFoundHTML(), { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  const row = await env.DB.prepare(
    `SELECT cpt.token, sc.name as client_name
     FROM client_portal_tokens cpt
     JOIN sprint_clients sc ON sc.id = cpt.client_id
     WHERE cpt.token=? AND cpt.revoked=0`
  ).bind(token).first();
  if (!row) {
    return new Response(getPortalNotFoundHTML(), { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  return new Response(getPortalHTML(token, row.client_name), {
    headers: { "Content-Type": "text/html; charset=utf-8" }
  });
}
__name(handlePortal, "handlePortal");
async function handlePortalData(request, env, token) {
  const row = await env.DB.prepare(
    "SELECT client_id FROM client_portal_tokens WHERE token=? AND revoked=0"
  ).bind(token).first();
  if (!row)
    return json({ error: "Invalid token" }, 403);
  const cache = await env.DB.prepare(
    "SELECT data_type, payload_json, date_range, fetched_at FROM client_ad_cache WHERE client_id=?"
  ).bind(row.client_id).all();
  const data = {};
  for (const r of cache.results) {
    data[r.data_type] = {
      payload: JSON.parse(r.payload_json),
      date_range: r.date_range,
      fetched_at: r.fetched_at
    };
  }
  return json({ ok: true, data });
}
__name(handlePortalData, "handlePortalData");
async function handlePortalTokenGet(request, env, clientId) {
  const token = await env.DB.prepare(
    "SELECT * FROM client_portal_tokens WHERE client_id=? AND revoked=0 ORDER BY created_at DESC LIMIT 1"
  ).bind(clientId).first();
  return json({ token: token || null });
}
__name(handlePortalTokenGet, "handlePortalTokenGet");
async function handlePortalTokenCreate(request, env, clientId) {
  const client = await env.DB.prepare("SELECT * FROM sprint_clients WHERE id=?").bind(clientId).first();
  if (!client)
    return json({ error: "Client not found" }, 404);
  await env.DB.prepare(
    "UPDATE client_portal_tokens SET revoked=1 WHERE client_id=? AND revoked=0"
  ).bind(clientId).run();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const token = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const id = genId("cpt");
  await env.DB.prepare(
    `INSERT INTO client_portal_tokens (id, client_id, token, label, created_at) VALUES (?, ?, ?, ?, datetime('now'))`
  ).bind(id, clientId, token, client.name).run();
  return json({ success: true, token, url: `/portal/${token}` });
}
__name(handlePortalTokenCreate, "handlePortalTokenCreate");
async function handlePortalTokenRevoke(request, env, clientId) {
  await env.DB.prepare(
    "UPDATE client_portal_tokens SET revoked=1 WHERE client_id=? AND revoked=0"
  ).bind(clientId).run();
  return json({ success: true });
}
__name(handlePortalTokenRevoke, "handlePortalTokenRevoke");
async function writeSprintGmailHeartbeat(env, errorMessage) {
  try {
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    if (errorMessage) {
      await env.DB.prepare(`
        INSERT INTO pipeline_heartbeats (pipeline, last_run, last_ok, last_error, expected_hours, meta)
        VALUES (?, ?, NULL, ?, ?, NULL)
        ON CONFLICT(pipeline) DO UPDATE SET
          last_run=excluded.last_run,
          last_error=excluded.last_error,
          expected_hours=excluded.expected_hours
      `).bind("sprint-gmail-poll", nowIso, errorMessage, 26).run();
    } else {
      await env.DB.prepare(`
        INSERT INTO pipeline_heartbeats (pipeline, last_run, last_ok, last_error, expected_hours, meta)
        VALUES (?, ?, ?, NULL, ?, NULL)
        ON CONFLICT(pipeline) DO UPDATE SET
          last_run=excluded.last_run,
          last_ok=excluded.last_ok,
          last_error=NULL,
          expected_hours=excluded.expected_hours
      `).bind("sprint-gmail-poll", nowIso, nowIso, 26).run();
    }
  } catch (hbErr) {
    console.error("Failed to write sprint-gmail-poll heartbeat:", hbErr);
  }
}
__name(writeSprintGmailHeartbeat, "writeSprintGmailHeartbeat");
// Same table the Gmail poll reports to, so the existing heartbeat watch sees the
// Routine engine too: last_ok goes stale after 26h if the daily run stops or fails.
async function writeRoutineHeartbeat(env, errorMessage, meta) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  try {
    if (errorMessage) {
      await env.DB.prepare(`INSERT INTO pipeline_heartbeats (pipeline, last_run, last_ok, last_error, expected_hours, meta)
        VALUES ('sprint-routine', ?, NULL, ?, 26, NULL)
        ON CONFLICT(pipeline) DO UPDATE SET last_run=excluded.last_run, last_error=excluded.last_error, expected_hours=excluded.expected_hours`).bind(nowIso, errorMessage).run();
    } else {
      await env.DB.prepare(`INSERT INTO pipeline_heartbeats (pipeline, last_run, last_ok, last_error, expected_hours, meta)
        VALUES ('sprint-routine', ?, ?, NULL, 26, ?)
        ON CONFLICT(pipeline) DO UPDATE SET last_run=excluded.last_run, last_ok=excluded.last_ok, last_error=NULL, expected_hours=excluded.expected_hours, meta=excluded.meta`).bind(nowIso, nowIso, meta).run();
    }
  } catch (hbErr) {
    console.error("Failed to write sprint-routine heartbeat:", hbErr);
  }
}
__name(writeRoutineHeartbeat, "writeRoutineHeartbeat");
var worker_default = {
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        const result = await runGmailPoll(env);
        if (result.error) {
          await env.DB.prepare(
            "UPDATE sprint_gmail_tokens SET cron_last_error=? WHERE id=?"
          ).bind(result.error, "main").run().catch(() => {
          });
          await writeSprintGmailHeartbeat(env, result.error);
        } else {
          await writeSprintGmailHeartbeat(env, null);
        }
      } catch (err) {
        await env.DB.prepare(
          "UPDATE sprint_gmail_tokens SET cron_last_error=? WHERE id=?"
        ).bind(err.message, "main").run().catch(() => {
        });
        await writeSprintGmailHeartbeat(env, err.message);
      }
      // Routine engine: generate recurring per-client jobs once per day.
      try {
        const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
        const st = await env.DB.prepare("SELECT v FROM routine_state WHERE k='last_gen_date'").first().catch(() => null);
        if (env.ROUTINE_GENERATION === "paused") {
          // 2026-12-27 (Robbie): automatic generation is paused until Routine's scope and volume are
          // redesigned. The reaper is skipped too, because it deletes unfinished tasks and nothing may
          // be deleted while paused. The heartbeat is still written so the pause does not read as a
          // dead pipeline. Manual Generate and Graduate are unaffected. Resume: set
          // ROUTINE_GENERATION to "on" in wrangler.toml and deploy.
          await writeRoutineHeartbeat(env, null, JSON.stringify({ paused: true }));
        } else if (!st || st.v !== today) {
          const reaped = await reapSupersededRoutineTasks(env);
          const gen = await generateRoutineJobs(env, {});
          await env.DB.prepare("INSERT INTO routine_state (k, v) VALUES ('last_gen_date', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(today).run();
          const meta = JSON.stringify({ created: gen.filter((r) => r.action === "created").length, exists: gen.filter((r) => r.action === "exists").length, reaped: reaped.removed, missed: reaped.missed });
          await writeRoutineHeartbeat(env, null, meta);
        }
      } catch (e) {
        // 2026-11-12: this catch used to be empty, so a failed day left no trace.
        console.error("Routine engine failed:", e);
        await writeRoutineHeartbeat(env, String(e && e.message || e), null);
      }
    })());
  },
  async fetch(request, env) {
    if (!env.APP_PASSWORD) {
      return new Response("APP_PASSWORD not configured. Run: wrangler secret put APP_PASSWORD", {
        status: 500,
        headers: { "Content-Type": "text/plain" }
      });
    }
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204 });
    }
    try {
      if (path.startsWith("/api/")) {
        for (const route of ROUTES) {
          if (route.method !== request.method)
            continue;
          const m = path.match(route.re);
          if (!m)
            continue;
          if (!route.public) {
            const authed2 = await authMiddleware(request, env);
            const readOk = route.readKey && request.method === "GET" && keyOk(request.headers.get("x-read-key"), env.SERVICES_READ_KEY, env.SERVICES_READ_KEY_AARON, env.SERVICES_READ_KEY_GEORGE);
            if (!authed2 && !readOk)
              return json({ error: "Unauthorized" }, 401);
          }
          return await route.handler(request, env, m);
        }
        return json({ error: "Not found" }, 404);
      }
      if (path.startsWith("/portal/")) {
        const token = path.slice("/portal/".length).replace(/\/$/, "");
        return handlePortal(request, env, token);
      }
      const auditViewMatch = path.match(/^\/audit\/([^/]+)$/);
      if (auditViewMatch) {
        const viewerAuthed = await authMiddleware(request, env);
        if (!viewerAuthed) return redirect("/");
        return await handleAuditViewPage(request, env, auditViewMatch[1]);
      }
      const authed = await authMiddleware(request, env);
      return new Response(getHTML(authed), {
        headers: { "Content-Type": "text/html; charset=utf-8" }
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: 500,
        headers: { "Content-Type": "application/json" }
      });
    }
  }
};
function getPortalNotFoundHTML() {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dashboard Not Found</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#F8F7F4;display:flex;align-items:center;justify-content:center;min-height:100vh}.card{background:#fff;border:1px solid #E5E2DB;border-radius:12px;padding:40px;text-align:center;max-width:380px}h2{font-size:18px;margin-bottom:8px}p{color:#6B6963;font-size:14px;line-height:1.5}</style>
</head><body><div class="card"><h2>Dashboard Link Not Found</h2><p>This link is invalid or has been revoked. Please contact your account manager for an updated link.</p></div></body></html>`;
}
__name(getPortalNotFoundHTML, "getPortalNotFoundHTML");
function getPortalHTML(token, clientName) {
  const esc = /* @__PURE__ */ __name((s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"), "esc");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(clientName)} \u2014 Ads Dashboard</title>
<style>
:root{--bg:#F8F7F4;--surface:#FFFFFF;--border:#E5E2DB;--text:#1A1A18;--text-dim:#6B6963;--accent:#2563EB;--green:#16A34A;--amber:#D97706}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:var(--bg);color:var(--text);min-height:100vh;-webkit-font-smoothing:antialiased}
.header{background:var(--surface);border-bottom:1px solid var(--border);padding:16px 24px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
.header-left h1{font-size:16px;font-weight:600}.header-left .sub{font-size:12px;color:var(--text-dim);margin-top:2px}
.freshness{font-size:11px;color:var(--text-dim)}
.container{max-width:1100px;margin:0 auto;padding:24px 20px}
.section-label{font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:var(--text-dim);margin-bottom:12px}
.summary-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:28px}
.metric{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:16px}
.metric .label{font-size:11px;color:var(--text-dim);text-transform:uppercase;letter-spacing:.8px}
.metric .value{font-size:24px;font-weight:700;margin-top:4px;font-variant-numeric:tabular-nums}
.metric .value.green{color:var(--green)}.metric .value.amber{color:var(--amber)}
.bar-wrap{height:5px;background:#E5E7EB;border-radius:3px;margin-top:6px}
.bar-fill{height:100%;border-radius:3px;background:var(--accent)}
.tabs{display:flex;gap:3px;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:3px;width:fit-content;margin-bottom:16px}
.tab{padding:6px 14px;border-radius:5px;font-size:12px;font-weight:600;cursor:pointer;border:none;background:none;color:var(--text-dim);font-family:inherit}
.tab.active{background:var(--accent);color:#fff}
table{width:100%;border-collapse:collapse;background:var(--surface);border:1px solid var(--border);border-radius:10px;overflow:hidden;font-size:13px}
thead th{background:#F3F2EF;text-align:left;padding:10px 14px;font-size:11px;text-transform:uppercase;letter-spacing:.8px;color:var(--text-dim);font-weight:600;white-space:nowrap}
tbody td{padding:10px 14px;border-top:1px solid var(--border);vertical-align:middle}
tbody tr:hover{background:#FAFAF8}
.badge{display:inline-block;padding:2px 7px;border-radius:4px;font-size:11px;font-weight:600}
.badge.enabled,.badge.active{background:#DCFCE7;color:#15803D}
.badge.paused{background:#FEF9C3;color:#A16207}
.badge.removed{background:#FEE2E2;color:#B91C1C}
.badge.broad{background:#EFF6FF;color:#1D4ED8}
.badge.phrase{background:#F5F3FF;color:#6D28D9}
.badge.exact{background:#F0FDF4;color:#166534}
.loading,.empty{text-align:center;padding:60px;color:var(--text-dim);font-size:14px}
</style>
</head>
<body>
<div class="header">
  <div class="header-left">
    <h1>${esc(clientName)} \u2014 Google Ads Dashboard</h1>
    <div class="sub">Performance overview &middot; Read-only</div>
  </div>
  <div class="freshness" id="freshness">Loading&hellip;</div>
</div>
<div class="container" id="app"><div class="loading">Loading your data&hellip;</div></div>
<script>
var TOKEN='${esc(token)}';
var API='/api/portal/'+TOKEN+'/data';
var portalData=null;
var activeTab='campaigns';

function escHtml(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function fmt(n){if(n==null||n==='')return'\u2014';n=parseFloat(n);return isNaN(n)?'\u2014':n.toLocaleString();}
function pct(n){if(n==null||n==='')return'\u2014';var v=parseFloat(n);return isNaN(v)?'\u2014':(v*100).toFixed(1)+'%';}
function statusBadge(s){var cls=(s||'').toLowerCase();return '<span class="badge '+cls+'">'+escHtml(s)+'</span>';}
function matchBadge(t){var cls=(t||'').toLowerCase().replace(/_type$/,'');var labels={broad:'BROAD',phrase:'PHRASE',exact:'EXACT'};return '<span class="badge '+cls+'">'+(labels[cls]||escHtml(t))+'</span>';}

function renderSummary(){
  if(!portalData||!portalData.summary)return'';
  var rows=portalData.summary.payload||[];
  var r=rows[0]||{};
  var impr=parseInt(r['metrics.impressions']||0)||0;
  var clicks=parseInt(r['metrics.clicks']||0)||0;
  var ctr=parseFloat(r['metrics.ctr']||0)||0;
  var is=parseFloat(r['metrics.search_impression_share']||0)||0;
  var convs=parseFloat(r['metrics.conversions']||0)||0;
  var d=portalData.summary;
  return '<div class="section-label">Last 7 Days &middot; as of '+escHtml(d.date_range)+'</div>'+
    '<div class="summary-grid">'+
    '<div class="metric"><div class="label">Impressions</div><div class="value">'+fmt(impr)+'</div></div>'+
    '<div class="metric"><div class="label">Clicks</div><div class="value">'+fmt(clicks)+'</div></div>'+
    '<div class="metric"><div class="label">Click-Through Rate</div><div class="value'+(ctr>0.05?' green':'')+'">'+pct(ctr)+'</div></div>'+
    '<div class="metric"><div class="label">Search Impr. Share</div><div class="value">'+pct(is)+'<div class="bar-wrap"><div class="bar-fill" style="width:'+Math.min(is*100,100)+'%"></div></div></div></div>'+
    '<div class="metric"><div class="label">Conversions</div><div class="value green">'+fmt(convs)+'</div></div>'+
    '</div>';
}

function renderCampaigns(){
  var d=portalData&&portalData.campaigns;
  if(!d||!d.payload.length)return'<div class="empty">No campaign data yet.</div>';
  var h='<table><thead><tr><th>Campaign</th><th>Status</th><th>Impressions</th><th>Clicks</th><th>CTR</th><th>Impr. Share</th><th>Conversions</th></tr></thead><tbody>';
  for(var i=0;i<d.payload.length;i++){var r=d.payload[i];
    h+='<tr><td>'+escHtml(r['campaign.name'])+'</td><td>'+statusBadge(r['campaign.status'])+'</td><td>'+fmt(r['metrics.impressions'])+'</td><td>'+fmt(r['metrics.clicks'])+'</td><td>'+pct(r['metrics.ctr'])+'</td><td>'+pct(r['metrics.search_impression_share'])+'</td><td>'+fmt(r['metrics.conversions'])+'</td></tr>';
  }
  return h+'</tbody></table>';
}

function renderAdGroups(){
  var d=portalData&&portalData.ad_groups;
  if(!d||!d.payload.length)return'<div class="empty">No ad group data yet.</div>';
  var h='<table><thead><tr><th>Campaign</th><th>Ad Group</th><th>Status</th><th>Impressions</th><th>Clicks</th><th>CTR</th></tr></thead><tbody>';
  for(var i=0;i<d.payload.length;i++){var r=d.payload[i];
    h+='<tr><td>'+escHtml(r['campaign.name'])+'</td><td>'+escHtml(r['ad_group.name'])+'</td><td>'+statusBadge(r['ad_group.status'])+'</td><td>'+fmt(r['metrics.impressions'])+'</td><td>'+fmt(r['metrics.clicks'])+'</td><td>'+pct(r['metrics.ctr'])+'</td></tr>';
  }
  return h+'</tbody></table>';
}

function renderKeywords(){
  var d=portalData&&portalData.keywords;
  if(!d||!d.payload.length)return'<div class="empty">No keyword data yet.</div>';
  var h='<table><thead><tr><th>Keyword</th><th>Match</th><th>Ad Group</th><th>Status</th><th>Impressions</th><th>Clicks</th><th>CTR</th></tr></thead><tbody>';
  for(var i=0;i<d.payload.length;i++){var r=d.payload[i];
    h+='<tr><td><strong>'+escHtml(r['ad_group_criterion.keyword.text'])+'</strong></td><td>'+matchBadge(r['ad_group_criterion.keyword.match_type'])+'</td><td>'+escHtml(r['ad_group.name'])+'</td><td>'+statusBadge(r['ad_group_criterion.status'])+'</td><td>'+fmt(r['metrics.impressions'])+'</td><td>'+fmt(r['metrics.clicks'])+'</td><td>'+pct(r['metrics.ctr'])+'</td></tr>';
  }
  return h+'</tbody></table>';
}

function renderNegatives(){
  var d=portalData&&portalData.negatives;
  if(!d||!d.payload.length)return'<div class="empty">No negative keywords yet.</div>';
  var h='<table><thead><tr><th>Negative Keyword</th><th>Match</th><th>Campaign</th><th>Ad Group</th></tr></thead><tbody>';
  for(var i=0;i<d.payload.length;i++){var r=d.payload[i];
    h+='<tr><td>'+escHtml(r['ad_group_criterion.keyword.text'])+'</td><td>'+matchBadge(r['ad_group_criterion.keyword.match_type'])+'</td><td>'+escHtml(r['campaign.name'])+'</td><td>'+escHtml(r['ad_group.name']||'Account-level')+'</td></tr>';
  }
  return h+'</tbody></table>';
}

function renderTabs(){
  var defs=[{id:'campaigns',label:'Campaigns'},{id:'ad_groups',label:'Ad Groups'},{id:'keywords',label:'Keywords'},{id:'negatives',label:'Negatives'}];
  var h='<div class="tabs">';
  for(var i=0;i<defs.length;i++){var t=defs[i];h+='<button class="tab'+(activeTab===t.id?' active':'')+'" onclick="switchTab(\\''+t.id+'\\')">'+t.label+'</button>';}
  return h+'</div>';
}

function render(){
  if(!portalData)return;
  var content='';
  if(activeTab==='campaigns')content=renderCampaigns();
  else if(activeTab==='ad_groups')content=renderAdGroups();
  else if(activeTab==='keywords')content=renderKeywords();
  else if(activeTab==='negatives')content=renderNegatives();
  document.getElementById('app').innerHTML=renderSummary()+renderTabs()+content;
}

function switchTab(tab){activeTab=tab;render();}

async function load(){
  try{
    var res=await fetch(API);
    if(!res.ok)throw new Error('fetch failed');
    var json=await res.json();
    portalData=json.data||{};
    var dates=Object.values(portalData).map(function(d){return d&&d.fetched_at;}).filter(Boolean).sort();
    var latest=dates[dates.length-1];
    document.getElementById('freshness').textContent=latest?'Updated '+new Date(latest+' UTC').toLocaleString():'No data yet';
    render();
  }catch(e){
    document.getElementById('app').innerHTML='<div class="empty">Error loading data. Please try again.</div>';
  }
}

load();
<\/script>
</body>
</html>`;
}
__name(getPortalHTML, "getPortalHTML");
async function handleClientHealth(request, env) {
  const latest = await env.DB.prepare(
    `SELECT MAX(score_date) AS d FROM client_health_scores`
  ).first().catch(() => null);
  if (!latest || !latest.d) return json({ score_date: null, clients: [] });
  const rows = await env.DB.prepare(
    `SELECT client_id, client_name, composite_score, trend, signals_json, flags_json
     FROM client_health_scores WHERE score_date=? ORDER BY composite_score ASC`
  ).bind(latest.d).all();
  // 2026-11-10: the list comes from the roster (same clients as the Services page),
  // not from whoever the scoring job happened to score. The scorer still scores
  // former clients (Guttermen, Brabham, Icehouse...) and skips some current ones.
  // Scores are matched by the client's legacy key or a normalized name.
  const roster = (await env.DB.prepare(
    `SELECT c.id, c.name, p.legacy_key FROM sprint_clients c
     LEFT JOIN client_platform_ids p ON p.client_id = c.id
     WHERE c.archived = 0 ORDER BY c.name`
  ).all()).results || [];
  const norm = (x) => String(x || "").toLowerCase().replace(/\bmt\b\.?/g, "mount").replace(/^the /, "").replace(/[^a-z0-9]/g, "");
  const scored = rows.results.map((r) => ({ r, k: norm(r.client_id), n: norm(r.client_name) }));
  const used = new Set();
  const clients = roster.map((c) => {
    const keys = [norm(c.legacy_key), norm(c.name)].filter(Boolean);
    let hit = scored.find((x) => !used.has(x) && keys.some((k) => k === x.k || k === x.n));
    if (!hit) hit = scored.find((x) => !used.has(x) && keys.some((k) => k.length > 5 && x.n.length > 5 && (k.startsWith(x.n) || x.n.startsWith(k))));
    if (!hit) return { client_id: c.id, client_name: c.name, composite_score: null, trend: null, signals: {}, flags: ["not scored by the health pipeline"], not_scored: true };
    used.add(hit);
    const r = hit.r;
    let signals = {}, flags = [];
    try { signals = JSON.parse(r.signals_json || "{}"); } catch (e) {}
    try { flags = JSON.parse(r.flags_json || "[]"); } catch (e) {}
    return {
      client_id: c.id,
      client_name: c.name,
      composite_score: r.composite_score,
      trend: r.trend,
      signals,
      flags
    };
  });
  clients.sort((x, y) => (x.composite_score == null || x.composite_score < 0 ? 999 : x.composite_score) - (y.composite_score == null || y.composite_score < 0 ? 999 : y.composite_score));
  return json({ score_date: latest.d, clients, dropped: scored.filter((x) => !used.has(x)).map((x) => x.r.client_name) });
}
__name(handleClientHealth, "handleClientHealth");
async function handleServicesList(request, env) {
  const clients = await env.DB.prepare(
    `SELECT id, name, domain FROM sprint_clients WHERE archived=0 ORDER BY name`
  ).all();
  const services = await env.DB.prepare(
    `SELECT client_id, service, status, notes, social_scheduled_through FROM client_services`
  ).all();
  const svcMap = {};
  for (const s of services.results) {
    if (!svcMap[s.client_id])
      svcMap[s.client_id] = {};
    svcMap[s.client_id][s.service] = {
      status: s.status,
      notes: s.notes,
      social_scheduled_through: s.social_scheduled_through
    };
  }
  const result = clients.results.map((c) => ({
    id: c.id,
    name: c.name,
    domain: c.domain || "",
    services: svcMap[c.id] || {}
  }));
  return json(result);
}
__name(handleServicesList, "handleServicesList");
// Read-key roster for the Python harnesses (_lib/ee_roster.py). Same two
// queries ee_roster.fetch() ran through `wrangler d1 execute`, so the harnesses
// no longer depend on a wrangler login that expires.
async function handleHarnessRoster(request, env) {
  const rows = await env.DB.prepare(
    `SELECT s.id, s.name, s.status, s.archived, s.domain,
            p.gads_cid, p.gads_direct, p.meta_aid, p.ga4_pid, p.clarity_pid,
            p.gbp_locations, p.lsa_accounts, p.al_id, p.pixel_file_id,
            p.pixel_type, p.vertical, p.contact_email, p.greeting, p.weekly_email,
            p.legacy_key, p.data_keys
     FROM sprint_clients s
     LEFT JOIN client_platform_ids p ON p.client_id = s.id
     WHERE s.archived = 0 AND s.status = 'Active'
     ORDER BY s.name`
  ).all();
  const svc = await env.DB.prepare(
    `SELECT client_id, service, status FROM client_services`
  ).all();
  return json({ rows: rows.results, services: svc.results });
}
__name(handleHarnessRoster, "handleHarnessRoster");
async function handleServiceUpdate(request, env, clientId, service) {
  const body = await request.json().catch(() => ({}));
  const status = body.status || "none";
  const notes = body.notes || null;
  const social_scheduled_through = body.social_scheduled_through || null;
  const id = `svc-${clientId}-${service}`;
  await env.DB.prepare(
    `INSERT INTO client_services (id, client_id, service, status, notes, social_scheduled_through, updated_at)
     VALUES (?,?,?,?,?,?,datetime('now'))
     ON CONFLICT(client_id, service) DO UPDATE SET
       status=excluded.status, notes=excluded.notes,
       social_scheduled_through=excluded.social_scheduled_through,
       updated_at=excluded.updated_at`
  ).bind(id, clientId, service, status, notes, social_scheduled_through).run();
  return json({ success: true });
}
__name(handleServiceUpdate, "handleServiceUpdate");
async function handleMaintenanceList(request, env) {
  const clients = await env.DB.prepare(
    `SELECT c.id, c.name, c.domain, c.last_report_date, c.last_audit_date, c.maint_notes,
       cs_social.status as social_status,
       cs_social.social_scheduled_through as social_through,
       cs_web.status as website_status
     FROM sprint_clients c
     LEFT JOIN client_services cs_social ON cs_social.client_id=c.id AND cs_social.service='social'
     LEFT JOIN client_services cs_web    ON cs_web.client_id=c.id    AND cs_web.service='website'
     WHERE c.archived=0
     ORDER BY c.name`
  ).all();
  return json(clients.results);
}
__name(handleMaintenanceList, "handleMaintenanceList");
async function handleMaintenanceWp(request, env, clientId) {
  const client = await env.DB.prepare(
    `SELECT domain FROM sprint_clients WHERE id=?`
  ).bind(clientId).first();
  if (!client || !client.domain)
    return json({ error: "No domain" }, 404);
  const domain = client.domain.replace(/^https?:\/\//, "").replace(/\/$/, "");
  try {
    const res = await fetch(`https://${domain}/wp-json/wp/v2/posts?per_page=1&_fields=modified`, {
      headers: { "User-Agent": "EngageEngine-Maintenance/1.0" },
      signal: AbortSignal.timeout(8e3)
    });
    if (!res.ok)
      return json({ error: "WP API error", status: res.status });
    const posts = await res.json();
    const modified = posts?.[0]?.modified || null;
    return json({ modified });
  } catch (e) {
    return json({ error: String(e) });
  }
}
__name(handleMaintenanceWp, "handleMaintenanceWp");
async function handleMaintenanceSeo(request, env, clientId) {
  const client = await env.DB.prepare(
    `SELECT domain FROM sprint_clients WHERE id=?`
  ).bind(clientId).first();
  if (!client || !client.domain)
    return json({ error: "No domain" }, 404);
  const domain = client.domain.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const url = `https://${domain}`;
  let score = null, hasMeta = null, noindex = false;
  try {
    const psiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=mobile&category=performance`;
    const psiRes = await fetch(psiUrl, { signal: AbortSignal.timeout(15e3) });
    if (psiRes.ok) {
      const psiData = await psiRes.json();
      const cat = psiData?.lighthouseResult?.categories?.performance;
      if (cat && typeof cat.score === "number")
        score = Math.round(cat.score * 100);
    }
  } catch {
  }
  try {
    const pageRes = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; EngageEngine/1.0)" },
      signal: AbortSignal.timeout(8e3)
    });
    if (pageRes.ok) {
      const html = await pageRes.text();
      hasMeta = /<meta\s[^>]*name=["']description["'][^>]*content=["'][^"']{10,}/i.test(html);
      noindex = /<meta\s[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html);
    }
  } catch {
  }
  return json({ score, hasMeta, noindex });
}
__name(handleMaintenanceSeo, "handleMaintenanceSeo");
async function handleClientMaintenance(request, env, clientId) {
  const body = await request.json().catch(() => ({}));
  const fields = [];
  const vals = [];
  if (body.last_report_date !== void 0) {
    fields.push("last_report_date=?");
    vals.push(body.last_report_date);
  }
  if (body.last_audit_date !== void 0) {
    fields.push("last_audit_date=?");
    vals.push(body.last_audit_date);
  }
  if (body.maint_notes !== void 0) {
    fields.push("maint_notes=?");
    vals.push(body.maint_notes);
  }
  if (fields.length === 0)
    return json({ error: "Nothing to update" }, 400);
  fields.push(`updated_at=datetime('now')`);
  vals.push(clientId);
  await env.DB.prepare(
    `UPDATE sprint_clients SET ${fields.join(",")} WHERE id=?`
  ).bind(...vals).run();
  return json({ success: true });
}
__name(handleClientMaintenance, "handleClientMaintenance");
async function handleClientDomain(request, env, clientId) {
  const body = await request.json().catch(() => ({}));
  const domain = (body.domain || "").trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  await env.DB.prepare(
    `UPDATE sprint_clients SET domain=?, updated_at=datetime('now') WHERE id=?`
  ).bind(domain || null, clientId).run();
  return json({ success: true, domain });
}
__name(handleClientDomain, "handleClientDomain");
// ==================== ADS AUDIT ENGINE ====================
function auditAuthorized(request, env) {
  const secret = request.headers.get("X-Internal-Secret");
  return !!secret && !!env.INTERNAL_AUDIT_SECRET && secret === env.INTERNAL_AUDIT_SECRET;
}
__name(auditAuthorized, "auditAuthorized");
async function auditGadsToken(env) {
  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GADS_CLIENT_ID,
      client_secret: env.GADS_CLIENT_SECRET,
      refresh_token: env.GADS_REFRESH_TOKEN,
      grant_type: "refresh_token"
    })
  });
  const d = await resp.json();
  if (!d.access_token) throw new Error(`Google token exchange failed: ${d.error_description || d.error}`);
  return d.access_token;
}
__name(auditGadsToken, "auditGadsToken");
// Direct-billed accounts (client pays Google direct; NOT under our MCC 7536541386).
// Do NOT send login-customer-id=MCC for these — it fails. See Credentials Index.
var AUDIT_DIRECT_ACCOUNTS = /* @__PURE__ */ new Set(["6952791370", "1134268807"]);
async function auditGAQL(token, env, custId, query) {
  const headers = {
    "Authorization": `Bearer ${token}`,
    "developer-token": env.GADS_DEVELOPER_TOKEN,
    "Content-Type": "application/json"
  };
  if (!AUDIT_DIRECT_ACCOUNTS.has(String(custId))) headers["login-customer-id"] = "7536541386";
  const resp = await fetch(`https://googleads.googleapis.com/v21/customers/${custId}/googleAds:search`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query })
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`GAQL failed (${resp.status}) on [${query.trim().slice(0, 80)}]: ${err.replace(/\s+/g, " ").slice(0, 800)}`);
  }
  const data = await resp.json();
  return data.results || [];
}
__name(auditGAQL, "auditGAQL");
async function ensureAuditTable(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS ads_audit_runs (
    id TEXT PRIMARY KEY, client_id TEXT NOT NULL, run_at TEXT DEFAULT (datetime('now')),
    overall_score INTEGER, sections_json TEXT, findings_json TEXT
  )`).run();
}
__name(ensureAuditTable, "ensureAuditTable");
async function handleAuditClients(request, env) {
  if (!auditAuthorized(request, env)) return json({ error: "Forbidden" }, 403);
  const rows = await env.DB.prepare(`
    SELECT c.id, c.name FROM sprint_clients c
    JOIN client_services s ON s.client_id = c.id AND s.service = 'gads' AND s.status = 'active'
    LEFT JOIN client_platform_ids p ON p.client_id = c.id
    WHERE c.archived = 0 AND COALESCE(NULLIF(p.gads_cid,''), NULLIF(c.google_ads_customer_id,'')) IS NOT NULL
    ORDER BY c.name
  `).all();
  return json(rows.results || []);
}
__name(handleAuditClients, "handleAuditClients");
async function handleAuditLatest(request, env, clientId) {
  if (!auditAuthorized(request, env)) return json({ error: "Forbidden" }, 403);
  await ensureAuditTable(env);
  const row = await env.DB.prepare(
    "SELECT * FROM ads_audit_runs WHERE client_id=? ORDER BY run_at DESC LIMIT 1"
  ).bind(clientId).first();
  if (!row) return json({ error: "No audit runs for this client" }, 404);
  return json({
    run_id: row.id, run_at: row.run_at, overall_score: row.overall_score,
    section_scores: JSON.parse(row.sections_json || "{}"),
    findings: JSON.parse(row.findings_json || "[]"),
    pdf_available: false
  });
}
__name(handleAuditLatest, "handleAuditLatest");
function micros(v) { return Number(v || 0) / 1e6; }
__name(micros, "micros");
function money(v) { return "$" + v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
__name(money, "money");
async function handleAuditRun(request, env, clientId) {
  if (!auditAuthorized(request, env)) return json({ error: "Forbidden" }, 403);
  const client = await env.DB.prepare(
    "SELECT id, name, google_ads_customer_id FROM sprint_clients WHERE id=? AND archived=0"
  ).bind(clientId).first();
  if (!client) return json({ error: "Client not found" }, 404);
  if (!client.google_ads_customer_id) return json({ error: "No Google Ads customer ID on file for this client" }, 400);
  const cid = client.google_ads_customer_id;
  try {
    const token = await auditGadsToken(env);
    const [campaigns, terms, keywords, negatives, convActions] = await Promise.all([
      auditGAQL(token, env, cid, `
        SELECT campaign.id, campaign.name, campaign.status, campaign_budget.amount_micros,
               metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions,
               metrics.search_impression_share, metrics.search_budget_lost_impression_share
        FROM campaign WHERE campaign.status = 'ENABLED' AND segments.date DURING LAST_30_DAYS`),
      auditGAQL(token, env, cid, `
        SELECT search_term_view.search_term, campaign.name,
               metrics.cost_micros, metrics.clicks, metrics.conversions
        FROM search_term_view
        WHERE segments.date DURING LAST_30_DAYS AND metrics.clicks > 0
        ORDER BY metrics.cost_micros DESC LIMIT 500`),
      auditGAQL(token, env, cid, `
        SELECT ad_group_criterion.keyword.text, ad_group_criterion.quality_info.quality_score,
               campaign.name, metrics.impressions, metrics.cost_micros, metrics.conversions
        FROM keyword_view
        WHERE ad_group_criterion.status = 'ENABLED' AND campaign.status = 'ENABLED'
          AND segments.date DURING LAST_30_DAYS LIMIT 1000`),
      auditGAQL(token, env, cid, `
        SELECT campaign.id, campaign.name, campaign_criterion.keyword.text
        FROM campaign_criterion
        WHERE campaign_criterion.negative = TRUE AND campaign_criterion.type = 'KEYWORD'
          AND campaign.status = 'ENABLED' LIMIT 2000`),
      auditGAQL(token, env, cid, `
        SELECT conversion_action.name, conversion_action.status, conversion_action.primary_for_goal
        FROM conversion_action WHERE conversion_action.status = 'ENABLED'`)
    ]);
    const findings = [];
    const totalSpend = campaigns.reduce((a, r) => a + micros(r.metrics?.costMicros), 0);
    const totalConv = campaigns.reduce((a, r) => a + Number(r.metrics?.conversions || 0), 0);
    if (!campaigns.length) {
      findings.push({ severity: "critical", title: "No enabled campaigns", evidence: "Zero campaigns with status ENABLED had activity in the last 30 days.", action: "Confirm the account should be running; enable or rebuild campaigns." });
    }
    // --- Spend efficiency (waste) ---
    const wasted = terms.filter((r) => Number(r.metrics?.conversions || 0) === 0 && micros(r.metrics?.costMicros) > 0);
    const wastedSpend = wasted.reduce((a, r) => a + micros(r.metrics?.costMicros), 0);
    const wastePct = totalSpend > 0 ? wastedSpend / totalSpend * 100 : 0;
    let wasteScore = campaigns.length ? Math.max(0, Math.round(100 - wastePct * 1.8)) : 0;
    const topWaste = wasted.slice(0, 5).map((r) => `"${r.searchTermView?.searchTerm}" (${money(micros(r.metrics?.costMicros))})`).join(", ");
    if (wastePct >= 40) {
      findings.push({ severity: "critical", title: `${Math.round(wastePct)}% of spend went to search terms with zero conversions`, evidence: `${money(wastedSpend)} of ${money(totalSpend)} (30 days) on non-converting terms. Top: ${topWaste}`, action: "Add the top wasted terms as negatives and tighten match types." });
    } else if (wastePct >= 20) {
      findings.push({ severity: "warning", title: `${Math.round(wastePct)}% of spend on non-converting search terms`, evidence: `${money(wastedSpend)} of ${money(totalSpend)} over 30 days. Top: ${topWaste}`, action: "Review the search-terms report and add negatives weekly." });
    } else if (campaigns.length) {
      findings.push({ severity: "ok", title: "Spend efficiency is healthy", evidence: `Only ${Math.round(wastePct)}% of 30-day spend (${money(wastedSpend)}) went to zero-conversion search terms.`, action: "Keep the weekly negative-mining cadence." });
    }
    // --- Keyword quality ---
    const qsRows = keywords.filter((r) => r.adGroupCriterion?.qualityInfo?.qualityScore);
    let qualityScore = 50;
    if (qsRows.length) {
      let imp = 0, qsImp = 0, lowQs = 0;
      for (const r of qsRows) {
        const w = Number(r.metrics?.impressions || 0) + 1;
        const qs = Number(r.adGroupCriterion.qualityInfo.qualityScore);
        imp += w; qsImp += qs * w;
        if (qs <= 4) lowQs++;
      }
      const avgQs = qsImp / imp;
      qualityScore = Math.round(avgQs / 10 * 100);
      if (avgQs < 5) {
        findings.push({ severity: "critical", title: `Average Quality Score is ${avgQs.toFixed(1)}/10`, evidence: `${lowQs} of ${qsRows.length} scored keywords are QS 4 or below (impression-weighted average ${avgQs.toFixed(1)}).`, action: "Rework ad relevance and landing pages for the low-QS ad groups; pause chronic QS 1-3 keywords." });
      } else if (avgQs < 7) {
        findings.push({ severity: "warning", title: `Average Quality Score is ${avgQs.toFixed(1)}/10`, evidence: `${lowQs} keywords at QS ≤ 4 out of ${qsRows.length} scored.`, action: "Tighten ad-group themes and align RSA headlines to keyword intent." });
      } else {
        findings.push({ severity: "ok", title: `Quality Score healthy (avg ${avgQs.toFixed(1)}/10)`, evidence: `${qsRows.length} scored keywords, ${lowQs} at QS ≤ 4.`, action: "No action needed." });
      }
    } else if (campaigns.length) {
      findings.push({ severity: "warning", title: "No Quality Score data available", evidence: "No enabled keywords returned a Quality Score (low volume or non-search campaigns).", action: "If this account is search-driven, check keyword volume; QS needs sufficient impressions." });
    }
    // --- Negatives ---
    const negByCampaign = {};
    for (const r of negatives) negByCampaign[r.campaign?.name || "?"] = (negByCampaign[r.campaign?.name || "?"] || 0) + 1;
    const searchCampaigns = campaigns.filter((r) => Number(r.metrics?.impressions || 0) > 0);
    const bare = searchCampaigns.filter((r) => !negByCampaign[r.campaign?.name]);
    let negScore = searchCampaigns.length ? Math.round(100 * (1 - bare.length / searchCampaigns.length)) : 0;
    if (negatives.length === 0 && searchCampaigns.length) {
      negScore = 0;
      findings.push({ severity: "critical", title: "No negative keywords in any active campaign", evidence: `0 campaign-level negatives across ${searchCampaigns.length} active campaigns.`, action: "Mine the 30-day search-terms report and build a negative list immediately." });
    } else if (bare.length) {
      findings.push({ severity: "warning", title: `${bare.length} active campaign(s) have zero negatives`, evidence: bare.map((r) => r.campaign?.name).slice(0, 5).join(", "), action: "Add campaign-level negatives or attach a shared negative list." });
    } else if (searchCampaigns.length) {
      findings.push({ severity: "ok", title: "Negative coverage in place", evidence: `${negatives.length} campaign-level negatives across ${searchCampaigns.length} campaigns.`, action: "Keep mining search terms weekly." });
    }
    // --- Conversion tracking ---
    let convScore = 0;
    if (convActions.length === 0) {
      findings.push({ severity: "critical", title: "No enabled conversion actions", evidence: "conversion_action query returned zero enabled actions.", action: "Set up conversion tracking before optimizing anything else." });
    } else if (totalConv === 0 && totalSpend > 0) {
      convScore = 40;
      findings.push({ severity: "critical", title: "Conversion actions exist but recorded ZERO conversions in 30 days", evidence: `${convActions.length} enabled action(s), ${money(totalSpend)} spend, 0 conversions — tracking may be broken (green-but-zero).`, action: "Fire a test conversion and verify the tag/GA4 import is still recording." });
    } else {
      convScore = 100;
      findings.push({ severity: "ok", title: "Conversion tracking recording", evidence: `${convActions.length} enabled action(s); ${totalConv.toFixed(1)} conversions in the last 30 days.`, action: "No action needed." });
    }
    // --- Budget pacing ---
    let paceScore = 100;
    const limited = campaigns.filter((r) => Number(r.metrics?.searchBudgetLostImpressionShare || 0) > 0.1);
    if (campaigns.length) {
      const avgLost = campaigns.reduce((a, r) => a + Number(r.metrics?.searchBudgetLostImpressionShare || 0), 0) / campaigns.length;
      paceScore = Math.max(0, Math.round(100 - avgLost * 200));
      if (limited.length) {
        findings.push({ severity: "warning", title: `${limited.length} campaign(s) losing impression share to budget`, evidence: limited.map((r) => `${r.campaign?.name} (${Math.round(Number(r.metrics.searchBudgetLostImpressionShare) * 100)}% lost)`).slice(0, 5).join(", "), action: "Raise budget on winners or rebalance from underperformers." });
      } else {
        findings.push({ severity: "ok", title: "No campaigns budget-limited", evidence: "Search budget lost impression share ≤ 10% on all active campaigns.", action: "No action needed." });
      }
    } else { paceScore = 0; }
    const section_scores = {
      waste: wasteScore, quality: qualityScore, negatives: negScore,
      conversions: convScore, pacing: paceScore
    };
    const overall = Math.round(
      wasteScore * 0.3 + qualityScore * 0.25 + negScore * 0.2 + convScore * 0.15 + paceScore * 0.1
    );
    await ensureAuditTable(env);
    const runId = genId("audit");
    await env.DB.prepare(
      "INSERT INTO ads_audit_runs (id, client_id, overall_score, sections_json, findings_json) VALUES (?,?,?,?,?)"
    ).bind(runId, clientId, overall, JSON.stringify(section_scores), JSON.stringify(findings)).run();
    try {
      const artifactUrl = `https://sprint.engageengine.cc/audit/${runId}`;
      // Outcome loop: the audit's top issue becomes a scored prediction, due for review in 30 days.
      const topIssue = findings.find((f) => f.severity === "critical") || findings.find((f) => f.severity === "warning") || null;
      const expected = topIssue ? `If "${topIssue.action}" is done, expect score above ${overall} and "${topIssue.title}" resolved on the next audit.` : null;
      await env.DB.prepare(
        "INSERT INTO client_activity (client_id, client_name, tool, kind, score, summary, artifact_url, expected_outcome, review_at) VALUES (?,?,?,?,?,?,?,?, CASE WHEN ?8 IS NULL THEN NULL ELSE date('now','+30 days') END)"
      ).bind(clientId, client.name || null, "ads-audit", "audit", overall, `Ads audit — score ${overall}/100`, artifactUrl, expected).run();
    } catch (e) {}
    await env.DB.prepare("UPDATE sprint_clients SET last_audit_date=date('now') WHERE id=?").bind(clientId).run();
    return json({ run_id: runId, overall_score: overall, section_scores, findings, pdf_available: false });
  } catch (err) {
    return json({ error: `Audit failed: ${err.message}` }, 502);
  }
}
__name(handleAuditRun, "handleAuditRun");
function auditSeverityColor(sev) {
  if (sev === "critical") return "#DC2626";
  if (sev === "warning") return "#D97706";
  return "#16A34A";
}
__name(auditSeverityColor, "auditSeverityColor");
function escAudit(s) {
  if (s === null || s === undefined) return "";
  return String(s).split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;").split('"').join("&quot;");
}
__name(escAudit, "escAudit");
async function handleAuditViewPage(request, env, runId) {
  await ensureAuditTable(env);
  const row = await env.DB.prepare(
    "SELECT r.*, c.name AS client_name FROM ads_audit_runs r LEFT JOIN sprint_clients c ON c.id = r.client_id WHERE r.id=?"
  ).bind(runId).first();
  if (!row) {
    return new Response("<!DOCTYPE html><html><body style=\"font-family:sans-serif;padding:40px;color:#1C1917\"><h2>Audit not found</h2><p>No ads-audit run matches this id.</p></body></html>", {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8" }
    });
  }
  let sections = {};
  let findings = [];
  try { sections = JSON.parse(row.sections_json || "{}"); } catch {}
  try { findings = JSON.parse(row.findings_json || "[]"); } catch {}
  const sectionRows = Object.entries(sections).map(([k, v]) => `
    <div class="a-metric">
      <div class="a-metric-label">${escAudit(k)}</div>
      <div class="a-metric-score">${escAudit(v)}<span>/100</span></div>
    </div>`).join("");
  const findingRows = findings.map((f) => `
    <div class="a-finding" style="border-left-color:${auditSeverityColor(f.severity)}">
      <div class="a-finding-title">${escAudit(f.title)}</div>
      <div class="a-finding-sev" style="color:${auditSeverityColor(f.severity)}">${escAudit((f.severity || "").toUpperCase())}</div>
      <div class="a-finding-evidence">${escAudit(f.evidence)}</div>
      <div class="a-finding-action"><strong>Action:</strong> ${escAudit(f.action)}</div>
    </div>`).join("");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Ads Audit — ${escAudit(row.client_name || row.client_id)}</title>
<style>
:root{--bg:#F5F3EE;--surface:#FFFFFF;--border:#E2DED5;--text:#1C1917;--text-dim:#78716C;--accent:#CF6344}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,"DM Sans",sans-serif;background:var(--bg);color:var(--text);padding:32px}
.wrap{max-width:900px;margin:0 auto}
h1{font-size:22px;margin-bottom:4px}
.sub{color:var(--text-dim);font-size:13px;margin-bottom:24px}
.overall{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:24px;margin-bottom:24px;display:flex;align-items:center;gap:20px}
.overall .score{font-size:48px;font-weight:700;color:var(--accent)}
.overall .score span{font-size:20px;color:var(--text-dim);font-weight:500}
.a-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:28px}
.a-metric{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:14px}
.a-metric-label{font-size:11px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-dim);margin-bottom:6px}
.a-metric-score{font-size:22px;font-weight:700}
.a-metric-score span{font-size:12px;color:var(--text-dim);font-weight:500}
.a-finding{background:var(--surface);border:1px solid var(--border);border-left:4px solid;border-radius:10px;padding:14px 16px;margin-bottom:12px}
.a-finding-title{font-weight:700;font-size:14px;margin-bottom:2px}
.a-finding-sev{font-size:11px;font-weight:700;letter-spacing:0.5px;margin-bottom:8px}
.a-finding-evidence{font-size:13px;color:var(--text-dim);margin-bottom:6px;line-height:1.5}
.a-finding-action{font-size:13px;line-height:1.5}
.back{display:inline-block;margin-bottom:16px;color:var(--accent);text-decoration:none;font-size:13px;font-weight:600}
</style>
</head>
<body>
<div class="wrap">
<a class="back" href="/">&larr; Back to Sprint Tracker</a>
<h1>Ads Audit — ${escAudit(row.client_name || row.client_id)}</h1>
<div class="sub">Run ${escAudit(row.id)} &middot; ${escAudit(row.run_at)}</div>
<div class="overall"><div class="score">${escAudit(row.overall_score)}<span>/100 overall</span></div></div>
<div class="a-metrics">${sectionRows}</div>
<div>${findingRows || '<p style="color:var(--text-dim)">No findings recorded.</p>'}</div>
</div>
</body>
</html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
__name(handleAuditViewPage, "handleAuditViewPage");
async function handleRoster(request, env) {
  const sec = request.headers.get("X-Internal-Secret");
  const ok = !!sec && ((env.ROSTER_READ_SECRET && sec === env.ROSTER_READ_SECRET) || (env.INTERNAL_AUDIT_SECRET && sec === env.INTERNAL_AUDIT_SECRET));
  if (!ok) return json({ error: "Forbidden" }, 403);
  const clients = await env.DB.prepare(
    // Google Ads id: client_platform_ids (written by /client-connect) wins over the
    // older sprint_clients column, which nothing writes any more.
    "SELECT c.id, c.name, c.domain, COALESCE(NULLIF(p.gads_cid,''), NULLIF(c.google_ads_customer_id,'')) AS google_ads_customer_id FROM sprint_clients c LEFT JOIN client_platform_ids p ON p.client_id=c.id WHERE c.archived = 0 ORDER BY c.name"
  ).all();
  const svc = await env.DB.prepare(
    "SELECT client_id, service, status FROM client_services WHERE status = 'active'"
  ).all();
  const svcByClient = {};
  for (const s of svc.results || []) (svcByClient[s.client_id] ||= []).push(s.service);
  function normDomain(d) {
    if (!d) return null;
    return String(d).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim() || null;
  }
  const roster = (clients.results || []).map((c) => ({
    id: c.id,
    name: c.name,
    domain: normDomain(c.domain),
    google_ads_customer_id: c.google_ads_customer_id || null,
    services: svcByClient[c.id] || []
  }));
  return json({ count: roster.length, clients: roster }, 200, {
    "Cache-Control": "public, max-age=300"
  });
}
__name(handleRoster, "handleRoster");
function normActivityDomain(d) {
  if (!d) return null;
  return String(d).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim() || null;
}
__name(normActivityDomain, "normActivityDomain");
async function handleActivityIngest(request, env) {
  const sec = request.headers.get("X-Internal-Secret");
  const ok = !!sec && ((env.INTERNAL_AUDIT_SECRET && sec === env.INTERNAL_AUDIT_SECRET) || (env.ROSTER_READ_SECRET && sec === env.ROSTER_READ_SECRET) || (env.SESSION_LOG_SECRET && sec === env.SESSION_LOG_SECRET));
  if (!ok) return json({ error: "Unauthorized" }, 401);
  const body = await request.json().catch(() => ({}));
  const tool = body.tool && String(body.tool).trim();
  const kind = body.kind && String(body.kind).trim();
  if (!tool || !kind) return json({ error: "tool and kind are required" }, 400);
  let clientId = body.client_id != null ? String(body.client_id) : null;
  let clientName = body.client_name != null ? String(body.client_name) : null;
  let resolved = false;
  if (clientId) {
    const row = await env.DB.prepare("SELECT id, name FROM sprint_clients WHERE id = ?1 LIMIT 1").bind(clientId).first().catch(() => null);
    if (row) { clientName = row.name; resolved = true; }
  } else {
    const nd = normActivityDomain(body.domain);
    const candidates = [nd, body.domain, body.client_name].filter((v) => v != null && String(v).length > 0);
    for (const cand of candidates) {
      const row = await env.DB.prepare("SELECT id, name FROM sprint_clients WHERE domain = ?1 OR name = ?1 LIMIT 1").bind(String(cand)).first().catch(() => null);
      if (row) { clientId = String(row.id); clientName = row.name; resolved = true; break; }
    }
    // 2026-11-10: fall back to the identities table (domains, emails, name variants such
    // as "Mt. Horeb" or "Sheppard's Glass Shop") so variant spellings attach to the
    // client instead of landing with no client. client_name keeps what the caller sent,
    // because the client-facing ledger groups by it.
    if (!resolved) {
      for (const cand of candidates) {
        const row = await env.DB.prepare(
          "SELECT c.id FROM identities i JOIN sprint_clients c ON c.id = i.client_id WHERE i.value = LOWER(TRIM(?1)) LIMIT 1"
        ).bind(String(cand)).first().catch(() => null);
        if (row) { clientId = String(row.id); resolved = true; break; }
      }
      if (resolved && !clientName) clientName = nd || null;
    }
    if (!resolved && !clientName) clientName = nd || (body.domain ? String(body.domain) : null);
  }
  const score = body.score != null && body.score !== "" ? Number(body.score) : null;
  const summary = body.summary != null ? String(body.summary) : null;
  const artifactUrl = body.artifact_url != null ? String(body.artifact_url) : null;
  // Outcome loop: an activity may carry a prediction (expected_outcome) and a review date.
  // review_days defaults to 30 whenever a prediction is supplied.
  const expectedOutcome = body.expected_outcome != null && String(body.expected_outcome).trim() !== "" ? String(body.expected_outcome).trim() : null;
  let reviewDays = body.review_days != null && body.review_days !== "" ? Math.max(1, Math.round(Number(body.review_days))) : null;
  if (!reviewDays && expectedOutcome) reviewDays = 30;
  // Optional historical stamp. Backfilling a record of past work must date each row
  // WHEN THE WORK HAPPENED, not when it was ingested — otherwise a backfill claims
  // months of work all landed today. Strict format, never trusted blindly, and it
  // cannot be in the future. Omit it and the column default (now) applies as before.
  let occurredAt = null;
  if (body.occurred_at != null && String(body.occurred_at).trim() !== "") {
    const raw = String(body.occurred_at).trim();
    const m = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?))?$/);
    if (!m) return json({ error: "occurred_at must be YYYY-MM-DD or YYYY-MM-DD HH:MM[:SS]" }, 400);
    const stamp = m[2] ? `${m[1]} ${m[2].length === 5 ? m[2] + ":00" : m[2]}` : `${m[1]} 12:00:00`;
    if (Number.isNaN(Date.parse(stamp.replace(" ", "T") + "Z"))) return json({ error: "occurred_at is not a real date" }, 400);
    if (Date.parse(stamp.replace(" ", "T") + "Z") > Date.now() + 86400000) return json({ error: "occurred_at cannot be in the future" }, 400);
    occurredAt = stamp;
  }
  const ins = await env.DB.prepare(
    `INSERT INTO client_activity (client_id, client_name, tool, kind, score, summary, artifact_url, expected_outcome, review_at, created_at)
     VALUES (?,?,?,?,?,?,?,?, CASE WHEN ?9 IS NULL THEN NULL ELSE date('now', '+' || ?9 || ' days') END, COALESCE(?10, CURRENT_TIMESTAMP))`
  ).bind(clientId, clientName, tool, kind, score, summary, artifactUrl, expectedOutcome, reviewDays, occurredAt).run();
  // Routine auto-completion: if a routine step is tagged with this tool, mark the
  // client's open instances of that step Complete (best-effort; exact tool match).
  // 2026-11-12: scoped. A row closes a routine step only when it is real, current
  // evidence: (1) the kind is not a failure/miss, (2) the work happened in the last 2
  // days (a backfill of September must not close November's step), and (3) the step
  // belongs to the CURRENT period's job for its template — never an older cycle.
  // Closing a step also clears any "blocked" flag, as a manual tick does.
  let autoCompleted = 0, autoSkipped = null;
  const badKind = /error|fail|unknown|missed|skip|offboard/i.test(kind);
  const stale = occurredAt && Date.parse(occurredAt.replace(" ", "T") + "Z") < Date.now() - 2 * 86400000;
  if (clientId && tool && (badKind || stale)) autoSkipped = badKind ? "kind" : "occurred_at";
  else if (clientId && tool) {
    try {
      const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
      const cand = (await env.DB.prepare(
        `SELECT st.id, rg.period_key, tm.cadence FROM sprint_tasks st
           JOIN sprint_template_tasks tt ON tt.id=st.task_id AND tt.tool_key!='' AND LOWER(tt.tool_key)=LOWER(?)
           JOIN routine_generation rg ON rg.job_id=st.job_id
           JOIN sprint_templates tm ON tm.id=rg.template_id
          WHERE st.status!='Complete' AND (st.client_id=? OR (st.client_id=? AND tm.applies_when='firm'))`
      ).bind(tool, clientId, (await routineFirmClientId(env)) || "").all()).results || [];
      const ids = cand.filter((r) => r.period_key === routinePeriodKey(r.cadence, today)).map((r) => r.id);
      if (ids.length) {
        const ph = ids.map(() => "?").join(",");
        const upd = await env.DB.prepare(
          `UPDATE sprint_tasks SET status='Complete', completed_date=date('now'), updated_at=date('now'), blocked_by=NULL, blocked_reason=NULL, blocked_at=NULL WHERE id IN (${ph})`
        ).bind(...ids).run();
        autoCompleted = upd.meta?.changes || 0;
      }
    } catch (e) {
      console.error("Activity auto-complete failed:", e);
      autoSkipped = "error: " + String(e && e.message || e);
    }
  }
  return json({ ok: true, id: ins.meta?.last_row_id ?? null, resolved, auto_completed: autoCompleted, auto_skipped: autoSkipped });
}
__name(handleActivityIngest, "handleActivityIngest");
// Manual changelog entry: a dated change that never came up in a meeting or email.
// tool "manual" / kind "change" — internal only (ledger.WORK_TOOLS never reads it).
async function handleClientChange(request, env, clientId) {
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: "invalid JSON" }, 400); }
  const text = String(body.text || "").trim();
  const date = String(body.date || "").trim();
  if (!text) return json({ error: "text is required" }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + "T12:00:00Z"))) return json({ error: "date must be YYYY-MM-DD" }, 400);
  if (Date.parse(date + "T12:00:00Z") > Date.now() + 86400000) return json({ error: "date cannot be in the future" }, 400);
  const client = await env.DB.prepare("SELECT id, name FROM sprint_clients WHERE id = ?1").bind(String(clientId)).first();
  if (!client) return json({ error: "client not found" }, 404);
  const ins = await env.DB.prepare(
    "INSERT INTO client_activity (client_id, client_name, tool, kind, summary, created_at) VALUES (?1, ?2, 'manual', 'change', ?3, ?4)"
  ).bind(String(client.id), client.name, text.slice(0, 1000), date + " 12:00:00").run();
  return json({ ok: true, id: ins.meta?.last_row_id ?? null });
}
__name(handleClientChange, "handleClientChange");
async function handleClientActivity(request, env, clientId) {
  const rows = await env.DB.prepare(
    "SELECT id, client_id, client_name, tool, kind, score, summary, artifact_url, created_at, expected_outcome, review_at, outcome_status, outcome_note FROM client_activity WHERE client_id = ?1 ORDER BY created_at DESC LIMIT 100"
  ).bind(String(clientId)).all();
  return json({ activity: rows.results || [] });
}
__name(handleClientActivity, "handleClientActivity");
async function handleActivityFeed(request, env) {
  const url = new URL(request.url);
  const tool = url.searchParams.get("tool");
  const clientId = url.searchParams.get("client_id");
  const conditions = [];
  const binds = [];
  if (tool) { conditions.push("a.tool = ?"); binds.push(tool); }
  if (clientId) { conditions.push("a.client_id = ?"); binds.push(clientId); }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const stmt = `
    SELECT a.id, a.client_id, a.client_name, a.tool, a.kind, a.score, a.summary, a.artifact_url, a.created_at,
      a.expected_outcome, a.review_at, a.outcome_status, a.outcome_note,
      COALESCE(a.client_name, c.name) as display_name
    FROM client_activity a
    LEFT JOIN sprint_clients c ON c.id = a.client_id
    ${where}
    ORDER BY a.created_at DESC
    LIMIT 200
  `;
  const rows = await env.DB.prepare(stmt).bind(...binds).all();
  const activity = (rows.results || []).map((r) => ({ ...r, client_name: r.display_name || r.client_name || null }));
  return json({ activity });
}
__name(handleActivityFeed, "handleActivityFeed");
async function handleAgentsFeed(request, env) {
  const res = await env.DB.prepare(
    "SELECT run_id, title, repos, state, detail, session_url, pr_urls, created_at, last_event_at FROM agent_launches ORDER BY COALESCE(last_event_at, created_at) DESC LIMIT 100"
  ).all().catch(() => ({ results: [] }));
  const now = Date.now();
  const QUIET_MS = 12 * 60 * 1000;
  const agents = (res.results || []).map((r) => {
    let view = r.state;
    if (r.state === "active" && r.last_event_at && now - r.last_event_at > QUIET_MS) view = "quiet";
    return Object.assign({}, r, { view_state: view });
  });
  return json({ agents, now });
}
__name(handleAgentsFeed, "handleAgentsFeed");
// ── MP Scoreboard: Marketing Performance's OWN client acquisition (2026-11-24) ──
// Weekly counts per channel, entered by hand. Every number is events that happened in
// that week (Mon-Sun). Booked = a call on the calendar, never a bare form submission.
const MP_CHANNELS = ["Email", "Newsletter", "LinkedIn", "Facebook/Instagram ad", "YouTube", "Google search", "Referral", "Other", "Unknown"];
const MP_METRICS = ["booked", "held", "proposal_sent", "signed"];
const MP_PLAN = {
  start_week: "2026-11-23",
  checkpoint: { date: "2026-12-24", label: "Day-30 checkpoint" },
  milestone: { metric: "held", target: 6, by: "2027-01-25", label: "6 held calls" },
  target: { metric: "signed", target: 3, by: "2027-02-22", label: "3 signed" }
};
function mpIsMonday(d) {
  if (!isDay(d)) return false;
  const t = new Date(d + "T00:00:00Z");
  return !isNaN(t) && t.getUTCDay() === 1 && t.toISOString().slice(0, 10) === d;
}
function mpMondayOf(d) {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}
function mpAddDays(d, n) {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
async function handleMpScoreboard(request, env) {
  const rows = (await env.DB.prepare(
    "SELECT week_start, channel, booked, held, proposal_sent, signed, updated_at FROM mp_scoreboard ORDER BY week_start"
  ).all()).results || [];
  const today = new Date().toISOString().slice(0, 10);
  const thisWeek = mpMondayOf(today);
  let first = MP_PLAN.start_week;
  if (rows.length && rows[0].week_start < first) first = rows[0].week_start;
  let last = thisWeek;
  if (rows.length && rows[rows.length - 1].week_start > last) last = rows[rows.length - 1].week_start;
  const zero = () => ({ booked: 0, held: 0, proposal_sent: 0, signed: 0 });
  const byWeek = {};
  for (let w = first; w <= last; w = mpAddDays(w, 7)) {
    const ch = {};
    for (const c of MP_CHANNELS) ch[c] = zero();
    byWeek[w] = { week_start: w, week_end: mpAddDays(w, 6), channels: ch, totals: zero(), entered: false, updated_at: null };
  }
  for (const r of rows) {
    const wk = byWeek[r.week_start];
    if (!wk || !wk.channels[r.channel]) continue;
    for (const m of MP_METRICS) {
      wk.channels[r.channel][m] = r[m] || 0;
      wk.totals[m] += r[m] || 0;
    }
    wk.entered = true;
    if (!wk.updated_at || r.updated_at > wk.updated_at) wk.updated_at = r.updated_at;
  }
  const weeks = Object.values(byWeek).sort((a, b) => (a.week_start < b.week_start ? 1 : -1));
  // Plan-to-date: every week from the plan start onward (this week included).
  const planTotals = zero();
  const planByChannel = {};
  for (const c of MP_CHANNELS) planByChannel[c] = zero();
  const sumThrough = (metric, by) => weeks.filter((w) => w.week_start >= MP_PLAN.start_week && w.week_start <= by).reduce((s, w) => s + w.totals[metric], 0);
  for (const w of weeks) {
    if (w.week_start < MP_PLAN.start_week) continue;
    for (const m of MP_METRICS) planTotals[m] += w.totals[m];
    for (const c of MP_CHANNELS) for (const m of MP_METRICS) planByChannel[c][m] += w.channels[c][m];
  }
  const daysTo = (d) => Math.round((Date.parse(d + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 864e5);
  const progress = {
    target: { ...MP_PLAN.target, actual: sumThrough(MP_PLAN.target.metric, MP_PLAN.target.by), days_left: daysTo(MP_PLAN.target.by) },
    milestone: { ...MP_PLAN.milestone, actual: sumThrough(MP_PLAN.milestone.metric, MP_PLAN.milestone.by), days_left: daysTo(MP_PLAN.milestone.by) },
    checkpoint: { ...MP_PLAN.checkpoint, days_left: daysTo(MP_PLAN.checkpoint.date), to_date: { ...planTotals } }
  };
  return json({
    as_of: today,
    this_week: thisWeek,
    definitions: {
      week: "Monday to Sunday; week_start is the Monday",
      booked: "a call scheduled on the calendar (a form submission alone is not a booking)",
      held: "a scheduled call that actually happened",
      proposal_sent: "a proposal sent to the prospect",
      signed: "a signed agreement",
      counting: "each number counts events that happened in that week; missing rows are 0"
    },
    plan: MP_PLAN,
    channels: MP_CHANNELS,
    progress,
    plan_totals: planTotals,
    plan_by_channel: planByChannel,
    weeks
  });
}
__name(handleMpScoreboard, "handleMpScoreboard");
async function handleMpScoreboardSave(request, env) {
  const b = await request.json().catch(() => ({}));
  const week = String(b.week_start || "");
  if (!mpIsMonday(week)) return json({ error: "week_start must be a Monday, YYYY-MM-DD" }, 400);
  if (!MP_CHANNELS.includes(b.channel)) return json({ error: "unknown channel", channels: MP_CHANNELS }, 400);
  const vals = [];
  for (const m of MP_METRICS) {
    const v = b[m] === "" || b[m] == null ? 0 : Number(b[m]);
    if (!Number.isInteger(v) || v < 0 || v > 999) return json({ error: m + " must be a whole number 0-999" }, 400);
    vals.push(v);
  }
  await env.DB.prepare(
    `INSERT INTO mp_scoreboard (week_start, channel, booked, held, proposal_sent, signed, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(week_start, channel) DO UPDATE SET booked=excluded.booked, held=excluded.held,
       proposal_sent=excluded.proposal_sent, signed=excluded.signed, updated_at=excluded.updated_at`
  ).bind(week, b.channel, ...vals).run();
  return json({ ok: true, week_start: week, channel: b.channel, booked: vals[0], held: vals[1], proposal_sent: vals[2], signed: vals[3] });
}
__name(handleMpScoreboardSave, "handleMpScoreboardSave");
async function handleActivityDue(request, env) {
  // The review queue: activities whose review date has arrived and that have no recorded outcome yet.
  const rows = await env.DB.prepare(`
    SELECT a.id, a.client_id, a.client_name, a.tool, a.kind, a.score, a.summary, a.artifact_url, a.created_at,
      a.expected_outcome, a.review_at,
      COALESCE(a.client_name, c.name) as display_name
    FROM client_activity a
    LEFT JOIN sprint_clients c ON c.id = a.client_id
    WHERE a.review_at IS NOT NULL AND a.review_at <= date('now') AND a.outcome_status IS NULL
    ORDER BY a.review_at ASC
    LIMIT 100
  `).all();
  const due = (rows.results || []).map((r) => ({ ...r, client_name: r.display_name || r.client_name || null }));
  // Scoreboard: lifetime hit rate of everything already reviewed.
  const tally = await env.DB.prepare(
    "SELECT outcome_status, COUNT(*) as n FROM client_activity WHERE outcome_status IS NOT NULL GROUP BY outcome_status"
  ).all();
  const scoreboard = {};
  for (const t of tally.results || []) scoreboard[t.outcome_status] = t.n;
  return json({ due, scoreboard });
}
__name(handleActivityDue, "handleActivityDue");
async function handleActivityOutcome(request, env, activityId) {
  const body = await request.json().catch(() => ({}));
  const status = body.status && String(body.status).trim();
  const allowed = ["confirmed", "missed", "partial", "na"];
  if (!status || !allowed.includes(status)) return json({ error: "status must be one of: " + allowed.join(", ") }, 400);
  const note = body.note != null && String(body.note).trim() !== "" ? String(body.note).trim() : null;
  const res = await env.DB.prepare(
    "UPDATE client_activity SET outcome_status = ?1, outcome_note = ?2, outcome_recorded_at = datetime('now') WHERE id = ?3"
  ).bind(status, note, Number(activityId)).run();
  if (!res.meta || res.meta.changes === 0) return json({ error: "Activity not found" }, 404);
  return json({ ok: true });
}
__name(handleActivityOutcome, "handleActivityOutcome");
// ── Client Success Process: step 4 verdicts (build 3, 2026-11-13) ──────────
// Rules: vault Projects/Client Success Process.md. Tables: db/2026-11-13_success_process.sql.
// A row is never edited in place: a changed verdict supersedes the proposed row and a
// new approved row points back to it (supersedes_id).
var VERDICT_LINE = new Set(["on_track", "behind", "reached", "not_set"]);
var VERDICT_OTHER = new Set(["keep", "fix", "swerve", "kill", "too_early", "fix_tracking"]);
var VERDICT_TYPES = new Set(["campaign", "service", "line"]);
function internalSecretOk(request, env) {
  const sec = request.headers.get("X-Internal-Secret");
  return !!sec && [env.INTERNAL_AUDIT_SECRET, env.ROSTER_READ_SECRET, env.SESSION_LOG_SECRET].some((s) => s && sec === s);
}
__name(internalSecretOk, "internalSecretOk");
function verdictAllowed(type, v) {
  return type === "line" ? VERDICT_LINE.has(v) : VERDICT_OTHER.has(v);
}
__name(verdictAllowed, "verdictAllowed");
var isPeriod = /* @__PURE__ */ __name((p) => /^\d{4}-\d{2}$/.test(p || ""), "isPeriod");
var isDay = /* @__PURE__ */ __name((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || ""), "isDay");
var asText = /* @__PURE__ */ __name((v, n = 2e3) => v == null ? null : (typeof v === "string" ? v : JSON.stringify(v)).slice(0, n), "asText");
// ── build 4 (2026-11-13): the month is owed work, and warning signs ──
// Services whose verdict the month cannot close without. Meta and the website are
// not required: the report harness does not judge them yet (see verdicts.py).
var VERDICT_REQUIRED = { gads: { label: "Google Ads", match: (k) => k.startsWith("gads:") },
  gbp: { label: "Business Profile", match: (k) => k === "gbp" || k.startsWith("gbp:") },
  seo: { label: "SEO", match: (k) => k === "seo" } };
var WARNING_SIGNS = {
  line_behind: "Success line behind two months running",
  count_untrusted: "Tracking cannot be trusted for a second month",
  cut_pause_cancel: "Asked to cut, pause or cancel",
  bill_or_late: "Questioned a bill or paid late",
  other_agency: "Another agency in the picture",
  silence: "No answer to the monthly question two months running",
  leads_wrong: "Says the leads are wrong or not answered on their side"
};
function verdictCoverage(rows, activeServices) {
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
async function activeServicesFor(env, clientIds) {
  const out = {};
  if (!clientIds.length) return out;
  const ph = clientIds.map(() => "?").join(",");
  const rs = await env.DB.prepare(`SELECT client_id, service FROM client_services WHERE status = 'active' AND client_id IN (${ph})`).bind(...clientIds).all();
  for (const r of rs.results || []) (out[r.client_id] = out[r.client_id] || []).push(r.service);
  return out;
}
__name(activeServicesFor, "activeServicesFor");
async function notifyRobbie(env, text) {
  if (!env.NOTIFY_KEY) return false;
  try {
    const r = await fetch("https://ee-notify.robertlbutt.workers.dev/send", { method: "POST",
      headers: { "Content-Type": "application/json", "x-notify-key": env.NOTIFY_KEY, "User-Agent": "engageengine-sprint" },
      body: JSON.stringify({ text: String(text).slice(0, 3e3), source: "sprint-verdicts" }) });
    return r.ok;
  } catch { return false; }
}
__name(notifyRobbie, "notifyRobbie");
// After any approval: close the month's Routine step when the month is complete,
// record the two signs the verdicts themselves reveal, then evaluate warnings.
async function afterVerdictApproval(env, clientId, period) {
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
async function evaluateWarnings(env, clientId) {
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
  res.notified = await notifyRobbie(env, `${head}\n${lines}\nsprint.engageengine.cc → Verdicts`);
  if (res.notified) {
    const ph = fresh.map(() => "?").join(",");
    await env.DB.prepare(`UPDATE client_warning_signs SET notified_at = datetime('now') WHERE id IN (${ph})`).bind(...fresh.map((s) => s.id)).run();
  }
  return res;
}
__name(evaluateWarnings, "evaluateWarnings");
async function handleWarningCreate(request, env) {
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
async function handleWarningResolve(request, env, id) {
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
async function handleScorecard(request, env) {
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
async function handleVerdictPrep(request, env, clientId) {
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
async function handleVerdictBoard(request, env) {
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
async function handleVerdictApprove(request, env, id) {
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
async function handleVerdictApproveClient(request, env) {
  const body = await request.json().catch(() => ({}));
  if (!body.client_id || !isPeriod(body.period)) return json({ error: "client_id and period (YYYY-MM) required" }, 400);
  const by = String(body.approved_by || "Robbie").slice(0, 40);
  const r = await env.DB.prepare("UPDATE client_verdicts SET status = 'approved', approved_by = ?, approved_at = datetime('now') WHERE client_id = ? AND period = ? AND status = 'proposed'").bind(by, String(body.client_id), body.period).run();
  const after = r.meta?.changes ? await afterVerdictApproval(env, String(body.client_id), body.period) : null;
  return json({ ok: true, approved: r.meta?.changes || 0, after });
}
__name(handleVerdictApproveClient, "handleVerdictApproveClient");
async function handleVerdictPropose(request, env) {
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
async function handleVerdictState(request, env) {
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
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map

