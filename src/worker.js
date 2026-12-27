var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/worker.js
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
function getHTML(authed) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>EngageEngine Sprint Tracker</title>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&family=Saira:wght@300;400;500;600&display=swap" rel="stylesheet">
<style>
:root{--bg:#05090d;--surface:#0a141b;--surface2:#0e1c25;--border:rgba(77,216,255,.30);--text:#d9e8f0;--text-dim:#8aa2b0;--text-muted:#8aa2b0;--accent:#4dd8ff;--accent-glow:rgba(77,216,255,.09);--green:#58e0a0;--green-bg:rgba(88,224,160,.10);--amber:#ffb020;--amber-bg:rgba(255,176,32,.10);--red:#ff6b5e;--red-bg:rgba(255,107,94,.10);--snackbar-bg:#0a141b}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:"Saira",sans-serif;background:var(--bg);color:var(--text);min-height:100vh;-webkit-font-smoothing:antialiased}
/* \u2500\u2500 Login \u2500\u2500 */
.login-bg{min-height:100vh;display:flex;align-items:center;justify-content:center;background:var(--bg)}
.login-card{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:40px 36px;width:360px;max-width:90vw;box-shadow:0 4px 24px rgba(28,25,23,0.10)}
.login-card h1{font-size:22px;font-weight:700;margin-bottom:6px}.login-card h1 span{color:var(--accent)}
.login-card .sub{font-size:13px;color:var(--text-dim);margin-bottom:28px}
.login-field{margin-bottom:16px}
.login-field label{display:block;font-size:12px;text-transform:uppercase;letter-spacing:1px;color:var(--text-dim);margin-bottom:6px}
.login-field input{width:100%;background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:10px 14px;border-radius:8px;font-family:"DM Sans",sans-serif;font-size:14px;outline:none}
.login-field input:focus{border-color:var(--accent)}
.login-btn{width:100%;background:var(--accent);color:#fff;border:none;padding:11px;border-radius:8px;font-family:"DM Sans",sans-serif;font-weight:700;font-size:14px;cursor:pointer;margin-top:4px}
.login-btn:hover{opacity:0.9}
.login-error{color:var(--red);font-size:13px;margin-top:10px;min-height:18px}
/* \u2500\u2500 App layout \u2500\u2500 */
.header{padding:16px 24px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;background:rgba(245,243,238,0.92);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);z-index:100}
.header-left{display:flex;align-items:center;gap:16px}
.header h1{font-size:17px;font-weight:700;letter-spacing:-0.5px}.header h1 span{color:var(--accent)}
.mode-tabs{display:flex;gap:4px;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:3px}
.mode-tab{padding:5px 14px;border-radius:5px;font-size:12px;font-weight:600;cursor:pointer;border:none;background:none;color:var(--text-dim);transition:all 0.15s}
.mode-link{text-decoration:none;display:inline-block;line-height:1.4}.mode-link:hover{color:var(--text)}
.mode-tab.active{background:var(--accent);color:#fff}
.header-right{display:flex;align-items:center;gap:16px}
.header-stats{display:flex;gap:16px;font-size:13px;color:var(--text-dim);font-family:"JetBrains Mono",monospace}
.header-stats .sv{color:var(--text);font-weight:500}
.nav-back{display:none;align-items:center;gap:8px;color:var(--accent);cursor:pointer;font-size:13px;font-weight:500;padding:6px 0}
.nav-back:hover{text-decoration:underline}
.container{max-width:1200px;margin:0 auto;padding:24px}
/* \u2500\u2500 Briefing banner \u2500\u2500 */
.briefing-banner{border-left:3px solid var(--amber);background:var(--amber-bg);padding:12px 16px;border-radius:0 8px 8px 0;margin-bottom:20px;display:flex;align-items:center;justify-content:space-between;font-size:14px}
.briefing-clear{border-left:3px solid var(--green);background:var(--green-bg);padding:12px 16px;border-radius:0 8px 8px 0;margin-bottom:20px;display:flex;align-items:center;justify-content:space-between;font-size:14px;color:var(--green)}
.briefing-dismiss{background:none;border:none;color:var(--text-dim);cursor:pointer;font-size:18px;line-height:1;padding:0 4px}
.briefing-dismiss:hover{color:var(--text)}
/* \u2500\u2500 Stats \u2500\u2500 */
.stats-row{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:28px}
.stat-card{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:16px 18px;box-shadow:0 1px 3px rgba(28,25,23,0.06)}
.stat-card .label{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:var(--text-dim);margin-bottom:6px}
.stat-card .value{font-size:28px;font-weight:700;font-family:"JetBrains Mono",monospace}
.stat-card .value.green{color:var(--green)}.stat-card .value.amber{color:var(--amber)}.stat-card .value.accent{color:var(--accent)}
.section-title{font-size:13px;text-transform:uppercase;letter-spacing:1.5px;color:var(--text-dim);margin-bottom:12px;padding-left:2px}
/* \u2500\u2500 Team \u2500\u2500 */
.team-section-header{display:flex;align-items:center;gap:8px;margin-bottom:12px}
.team-section-header .section-title{margin-bottom:0}
.gear-btn{background:none;border:none;cursor:pointer;color:var(--text-dim);font-size:16px;padding:2px 6px;border-radius:4px;transition:all 0.15s}
.gear-btn:hover{color:var(--accent);background:var(--accent-glow)}
.team-row{display:flex;gap:10px;margin-bottom:12px;flex-wrap:wrap}
.team-card{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:14px 20px;cursor:pointer;transition:all 0.15s;display:flex;align-items:center;gap:12px;box-shadow:0 1px 3px rgba(28,25,23,0.06)}
.team-card:hover{border-color:var(--accent);background:var(--accent-glow)}
.team-avatar{width:36px;height:36px;border-radius:50%;background:var(--accent-glow);border:2px solid var(--accent);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;color:var(--accent)}
.team-name{font-weight:600;font-size:14px}.team-tasks{font-size:12px;color:var(--text-dim);font-family:"JetBrains Mono",monospace}
.gear-panel{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:16px;margin-bottom:20px;display:none}
.gear-panel.show{display:block}
.gear-panel-title{font-size:12px;text-transform:uppercase;letter-spacing:1px;color:var(--text-dim);margin-bottom:12px}
.gear-member-row{display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border)}
.gear-member-row:last-child{border-bottom:none}
.gear-member-name{font-size:14px;font-weight:500}
.remove-btn{background:none;border:1px solid var(--border);color:var(--text-dim);padding:3px 10px;border-radius:4px;cursor:pointer;font-size:12px;transition:all 0.15s}
.remove-btn:hover{border-color:var(--red);color:var(--red)}
.gear-add-form{display:flex;gap:8px;margin-top:12px}
.gear-add-form input{flex:1;background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:8px 12px;border-radius:6px;font-family:"DM Sans",sans-serif;font-size:13px;outline:none}
.gear-add-form input:focus{border-color:var(--accent)}
.gear-add-form button{background:var(--accent);color:#fff;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;font-weight:600;font-size:13px;font-family:"DM Sans",sans-serif}
/* \u2500\u2500 Client grid \u2500\u2500 */
.clients-section-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
.add-client-btn{background:none;border:1px solid var(--border);color:var(--text-dim);padding:5px 14px;border-radius:6px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;transition:all 0.15s}
.add-client-btn:hover{border-color:var(--accent);color:var(--accent)}
.add-client-form{background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:14px 16px;margin-bottom:16px;display:none}
.add-client-form.show{display:flex;gap:8px;align-items:center}
.add-client-form input{flex:1;background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:8px 12px;border-radius:6px;font-family:"DM Sans",sans-serif;font-size:14px;outline:none}
.add-client-form input:focus{border-color:var(--accent)}
.add-client-form button{background:var(--accent);color:#fff;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;font-weight:600;font-size:13px;font-family:"DM Sans",sans-serif}
.add-client-form .cancel-btn{background:none;border:1px solid var(--border);color:var(--text-dim)}
.add-client-error{color:var(--red);font-size:12px;margin-top:6px}
.client-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:10px;margin-bottom:32px}
.client-card{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:16px 18px;cursor:pointer;transition:all 0.15s;display:flex;align-items:center;justify-content:space-between;box-shadow:0 1px 3px rgba(28,25,23,0.06)}
.client-card:hover{border-color:var(--accent);background:var(--accent-glow)}
.client-card.health-red{border-left:3px solid var(--red)}
.client-card.health-amber{border-left:3px solid var(--amber)}
.client-card.health-green{border-left:3px solid var(--green)}
.client-name{font-weight:600;font-size:15px}
.client-meta{display:flex;gap:14px;font-size:12px;font-family:"JetBrains Mono",monospace;color:var(--text-dim)}
.client-meta .jobs{color:var(--accent)}.client-meta .open{color:var(--amber)}.client-meta .done{color:var(--green)}
/* \u2500\u2500 Client detail \u2500\u2500 */
.detail-header{margin-bottom:20px;display:flex;align-items:flex-start;justify-content:space-between}
.detail-header h2{font-size:22px;font-weight:700;margin-bottom:4px}
.detail-header .sub{color:var(--text-dim);font-size:14px}
.detail-header-actions{display:flex;gap:8px;align-items:center;flex-shrink:0;margin-left:16px}
.edit-btn,.archive-btn{background:none;border:1px solid var(--border);color:var(--text-dim);padding:5px 12px;border-radius:6px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;transition:all 0.15s}
.edit-btn:hover{border-color:var(--accent);color:var(--accent)}
.archive-btn:hover{border-color:var(--red);color:var(--red)}
/* \u2500\u2500 Client notes \u2500\u2500 */
.client-notes-wrap{margin-bottom:20px}
.client-notes{min-height:40px;padding:10px 14px;border-radius:8px;font-family:"DM Sans",sans-serif;font-size:14px;color:var(--text-dim);line-height:1.6;outline:none;border:1px solid transparent;transition:all 0.2s;cursor:text;white-space:pre-wrap}
.client-notes:hover{border-color:var(--border)}
.client-notes:focus{border-color:var(--accent);color:var(--text);background:var(--surface2)}
.notes-saved{font-size:11px;color:var(--green);margin-top:4px;opacity:0;transition:opacity 0.3s}
.notes-saved.show{opacity:1}
.notes-error{font-size:11px;color:var(--red);margin-top:4px;opacity:0;transition:opacity 0.3s}
.notes-error.show{opacity:1}
/* \u2500\u2500 Jobs \u2500\u2500 */
.job-section{margin-bottom:24px}
.job-header{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:var(--surface);border:1px solid var(--border);border-radius:8px 8px 0 0}
.job-header.collapsed{border-radius:8px}
.job-title{font-weight:600;font-size:14px;cursor:pointer;flex:1}
.job-badge{font-size:11px;padding:2px 8px;border-radius:4px;font-family:"JetBrains Mono",monospace}
.job-badge.active{background:var(--green-bg);color:var(--green)}.job-badge.complete{background:var(--surface2);color:var(--text-dim)}
.job-actions{display:flex;gap:6px;align-items:center;margin-left:8px}
.job-complete-btn{font-size:11px;padding:3px 10px;border-radius:4px;border:1px solid var(--border);background:none;color:var(--text-dim);cursor:pointer;font-family:"JetBrains Mono",monospace;transition:all 0.15s}
.job-complete-btn:hover{border-color:var(--green);color:var(--green);background:var(--green-bg)}
.job-complete-btn.reopen:hover{border-color:var(--amber);color:var(--amber);background:var(--amber-bg)}
.job-assign-select{background:var(--surface2);border:1px solid var(--border);color:var(--text-dim);padding:3px 8px;border-radius:4px;font-family:"JetBrains Mono",monospace;font-size:11px;cursor:pointer;outline:none;transition:border-color 0.15s}
.job-assign-select:hover,.job-assign-select:focus{border-color:var(--accent)}
.job-assign-select.has-assignee{color:var(--accent);border-color:var(--accent)}
.job-notes-btn{font-size:11px;padding:3px 10px;border-radius:4px;border:1px solid var(--border);background:none;color:var(--text-dim);cursor:pointer;font-family:"JetBrains Mono",monospace;transition:all 0.15s}
.job-notes-btn:hover{border-color:var(--accent);color:var(--accent)}
.job-notes-btn.has-notes{color:var(--accent);border-color:var(--accent);background:var(--surface2)}
.job-notes-panel{background:var(--surface);border:1px solid var(--border);border-top:none;padding:12px 16px}
.job-notes-panel.hidden{display:none}
.job-notes-input{width:100%;min-height:70px;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:6px;padding:10px 12px;color:var(--text);font-family:"DM Sans",sans-serif;font-size:13px;line-height:1.6;resize:vertical;outline:none;transition:border-color 0.15s}
.job-notes-input:focus{border-color:var(--accent)}
.job-notes-actions{display:flex;align-items:center;gap:8px;margin-top:8px}
.job-notes-save{font-size:11px;padding:4px 14px;border-radius:4px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-family:"JetBrains Mono",monospace}
.job-notes-cancel{font-size:11px;padding:4px 12px;border-radius:4px;border:1px solid var(--border);background:none;color:var(--text-dim);cursor:pointer;font-family:"JetBrains Mono",monospace}
.job-notes-cancel:hover{border-color:var(--text-dim);color:var(--text)}
.job-notes-saved{font-size:11px;color:var(--green);opacity:0;transition:opacity 0.3s}
.job-notes-saved.show{opacity:1}
/* \u2500\u2500 Tasks \u2500\u2500 */
.task-list{border:1px solid var(--border);border-top:none;border-radius:0 0 8px 8px;overflow:hidden}
.task-item{display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid var(--border);font-size:14px;transition:background 0.1s;position:relative}
.task-item:last-child{border-bottom:none}.task-item:hover{background:var(--surface2)}
.task-check{width:20px;height:20px;border-radius:50%;border:2px solid var(--border);cursor:pointer;flex-shrink:0;display:flex;align-items:center;justify-content:center;transition:all 0.15s;role:checkbox;tabindex:0}
.task-check:hover{border-color:var(--green);background:var(--green-bg)}
.task-check.done{border-color:var(--green);background:var(--green)}
.task-check.done::after{content:"\u2713";color:var(--bg);font-size:11px;font-weight:700}
.task-notes{flex:1;cursor:pointer}.task-notes.completed{text-decoration:line-through;color:var(--text-dim)}
.task-assignee{font-size:11px;padding:2px 8px;background:var(--surface2);border-radius:4px;color:var(--text-dim);font-family:"JetBrains Mono",monospace}
.task-due{font-size:11px;font-family:"JetBrains Mono",monospace;color:var(--text-dim)}
.task-due.overdue{color:var(--red)}.task-due.soon{color:var(--amber)}
.task-edit-btn{opacity:0;background:none;border:none;cursor:pointer;color:var(--text-dim);font-size:14px;padding:2px 6px;transition:all 0.15s;flex-shrink:0}
.task-item:hover .task-edit-btn{opacity:1}
.task-edit-btn:hover{color:var(--accent)}
.task-delete-btn{opacity:0;background:none;border:none;cursor:pointer;color:var(--text-dim);font-size:14px;padding:2px 6px;transition:all 0.15s;flex-shrink:0}
.task-item:hover .task-delete-btn{opacity:1}
.task-delete-btn:hover{color:var(--red)}
/* \u2500\u2500 Task edit row \u2500\u2500 */
.task-edit-row{display:flex;flex-wrap:wrap;gap:8px;padding:10px 16px;background:var(--surface2);border-bottom:1px solid var(--border);align-items:center}
.task-edit-row input,.task-edit-row select{background:var(--surface);border:1px solid var(--border);color:var(--text);padding:6px 10px;border-radius:6px;font-family:"DM Sans",sans-serif;font-size:13px;outline:none}
.task-edit-row input:focus,.task-edit-row select:focus{border-color:var(--accent)}
.task-edit-notes{flex:1;min-width:180px}
.task-edit-row .save-btn,.block-edit-row .save-btn{background:var(--accent);color:#fff;border:none;padding:6px 14px;border-radius:6px;cursor:pointer;font-family:"DM Sans",sans-serif;font-weight:600;font-size:13px}
.task-edit-row .cancel-edit-btn,.block-edit-row .cancel-edit-btn{background:none;border:1px solid var(--border);color:var(--text-dim);padding:6px 14px;border-radius:6px;cursor:pointer;font-size:13px}
/* \u2500\u2500 Add forms \u2500\u2500 */
.add-btn{background:none;border:1px dashed var(--border);color:var(--text-dim);padding:8px 16px;border-radius:8px;cursor:pointer;font-size:13px;font-family:"DM Sans",sans-serif;transition:all 0.15s;margin-top:8px}
.add-btn:hover{border-color:var(--accent);color:var(--accent)}
.inline-form{display:none;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap}
.inline-form.show{display:flex}
.inline-form input,.inline-form select{background:var(--surface);border:1px solid var(--border);color:var(--text);padding:8px 12px;border-radius:6px;font-family:"DM Sans",sans-serif;font-size:13px;outline:none}
.inline-form input:focus,.inline-form select:focus{border-color:var(--accent)}
.inline-form input{flex:1}
.inline-form button{background:var(--accent);color:#fff;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;font-family:"DM Sans",sans-serif;font-weight:600;font-size:13px}
/* \u2500\u2500 Template pills \u2500\u2500 */
.template-pills{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.template-pill{background:none;border:1px solid var(--border);color:var(--text-dim);padding:4px 12px;border-radius:20px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;transition:all 0.15s}
.template-pill:hover,.template-pill.selected{border-color:var(--accent);color:var(--accent);background:var(--accent-glow)}
.template-hint{font-size:12px;color:var(--text-dim);margin-bottom:6px}
/* \u2500\u2500 Assistant bar \u2500\u2500 */
.assistant-bar{position:fixed;bottom:0;left:0;right:0;z-index:150;padding:10px 24px 14px;background:rgba(245,243,238,0.95);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border-top:1px solid var(--border)}
.assistant-input-row{display:flex;align-items:center;gap:10px;max-width:860px;margin:0 auto}
.assistant-icon{font-size:16px;color:var(--accent);flex-shrink:0;line-height:1;padding-bottom:1px}
.assistant-input{flex:1;background:var(--surface);border:1px solid var(--border);color:var(--text);padding:10px 14px;border-radius:10px;font-family:"DM Sans",sans-serif;font-size:14px;outline:none;transition:border-color 0.15s;box-shadow:0 1px 4px rgba(28,25,23,0.07)}
.assistant-input:focus{border-color:var(--accent)}
.assistant-input::placeholder{color:var(--text-muted)}
.assistant-send{background:var(--accent);color:#fff;border:none;width:36px;height:36px;border-radius:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:opacity 0.15s}
.assistant-send:hover{opacity:0.85}
.assistant-send:disabled{opacity:0.4;cursor:default}
.assistant-response{max-width:860px;margin:0 auto 8px;font-size:13px;color:var(--text-dim);min-height:0;transition:all 0.2s;overflow:hidden}
.assistant-response:empty{display:none}
.assistant-response.thinking{color:var(--text-muted);font-style:italic}
.assistant-response.success{color:var(--green);font-weight:500}
.assistant-response.error{color:var(--red)}
/* push page content above assistant bar */
body{padding-bottom:80px}
/* \u2500\u2500 Snackbar \u2500\u2500 */
.snackbar{position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:var(--snackbar-bg);border:1px solid var(--border);border-radius:10px;padding:12px 20px;display:flex;align-items:center;gap:14px;z-index:200;font-size:14px;opacity:0;transition:opacity 0.25s;pointer-events:none;width:280px}
.snackbar.show{opacity:1;pointer-events:auto}
.snackbar-undo{background:none;border:none;color:var(--accent);cursor:pointer;font-size:13px;font-weight:600;padding:0;flex-shrink:0}
/* \u2500\u2500 Sprint \u2500\u2500 */
.sprint-client-bar{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:24px;align-items:center}
.sprint-client-btn{background:var(--surface);border:1px solid var(--border);color:var(--text-dim);padding:6px 16px;border-radius:20px;cursor:pointer;font-size:13px;font-family:"DM Sans",sans-serif;transition:all 0.15s}
.sprint-client-btn:hover{border-color:var(--accent);color:var(--accent)}
.sprint-client-btn.active{background:var(--accent);border-color:var(--accent);color:#fff}
.sprint-activate-btn{background:none;border:1px dashed var(--border);color:var(--text-dim);padding:6px 14px;border-radius:20px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;transition:all 0.15s}
.sprint-activate-btn:hover{border-color:var(--accent);color:var(--accent)}
.sprint-progress-wrap{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:16px 20px;margin-bottom:20px}
.sprint-progress-header{display:flex;align-items:baseline;gap:12px;margin-bottom:10px}
.sprint-progress-header .pct{font-size:32px;font-weight:700;font-family:"JetBrains Mono",monospace;color:var(--accent)}
.sprint-progress-header .counts{font-size:13px;color:var(--text-dim)}
.sprint-progress-bar{height:6px;background:var(--border);border-radius:3px;overflow:hidden}
.sprint-progress-fill{height:100%;background:var(--accent);border-radius:3px;transition:width 0.4s ease}
.phase-nav{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:20px}
.phase-btn{background:var(--surface);border:1px solid var(--border);color:var(--text-dim);padding:10px 16px;border-radius:10px;cursor:pointer;font-family:"DM Sans",sans-serif;text-align:left;transition:all 0.15s;min-width:130px}
.phase-btn:hover{border-color:var(--accent)}
.phase-btn.active{border-color:var(--accent);background:var(--accent-glow)}
.phase-name{display:block;font-size:13px;font-weight:600;color:var(--text);margin-bottom:2px}
.phase-sub{display:block;font-size:11px;color:var(--text-dim);margin-bottom:4px}
.phase-pct{display:block;font-size:11px;font-family:"JetBrains Mono",monospace;color:var(--accent)}
.sprint-section{margin-bottom:16px;background:var(--surface);border:1px solid var(--border);border-radius:10px;overflow:hidden}
.sprint-section-header{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;cursor:pointer;font-weight:600;font-size:14px;user-select:none}
.sprint-section-header:hover{background:var(--surface2)}
.sprint-section-count{font-size:12px;font-family:"JetBrains Mono",monospace;color:var(--text-dim)}
.sprint-section-count .done-count{color:var(--green);font-weight:600}
.sprint-section-items{border-top:1px solid var(--border)}
.checklist-item{display:flex;align-items:center;gap:12px;padding:10px 16px;border-bottom:1px solid var(--border);cursor:pointer;transition:background 0.1s}
.checklist-item:last-child{border-bottom:none}.checklist-item:hover{background:var(--surface2)}
.checklist-circle{width:18px;height:18px;border-radius:50%;border:2px solid var(--border);flex-shrink:0;display:flex;align-items:center;justify-content:center;transition:all 0.15s}
.checklist-circle.done{border-color:var(--green);background:var(--green)}
.checklist-circle.done::after{content:"\u2713";color:var(--bg);font-size:10px;font-weight:700}
.checklist-label{flex:1;font-size:14px}.checklist-label.done{text-decoration:line-through;color:var(--text-dim)}
.checklist-badge{font-size:10px;padding:1px 6px;border-radius:3px}
.checklist-badge.critical{background:var(--red-bg);color:var(--red)}
.checklist-by{font-size:11px;color:var(--text-dim);font-family:"JetBrains Mono",monospace}
/* \u2500\u2500 Sprint Activate Modal \u2500\u2500 */
.activate-modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:300;display:flex;align-items:center;justify-content:center}
.activate-modal{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:28px 32px;width:340px;max-width:90vw}
.activate-modal h3{font-size:18px;font-weight:700;margin-bottom:20px}
.activate-modal label{display:block;font-size:12px;text-transform:uppercase;letter-spacing:1px;color:var(--text-dim);margin-bottom:6px;margin-top:14px}
.activate-modal select,.activate-modal input{width:100%;background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:9px 12px;border-radius:7px;font-family:"DM Sans",sans-serif;font-size:14px;outline:none}
.activate-modal select:focus,.activate-modal input:focus{border-color:var(--accent)}
.activate-modal-actions{display:flex;gap:10px;margin-top:24px}
.activate-modal-actions .cancel-btn{flex:1;background:none;border:1px solid var(--border);color:var(--text-dim);padding:9px;border-radius:7px;cursor:pointer;font-family:"DM Sans",sans-serif}
.activate-modal-actions .confirm-btn{flex:1;background:var(--accent);color:#fff;border:none;padding:9px;border-radius:7px;cursor:pointer;font-family:"DM Sans",sans-serif;font-weight:600}
/* \u2500\u2500 Loading / misc \u2500\u2500 */
.loading{text-align:center;padding:60px;color:var(--text-dim);font-size:14px}
.hidden{display:none!important}
@media(max-width:768px){
  .stats-row{grid-template-columns:repeat(2,1fr)}
  .client-grid{grid-template-columns:1fr}
  .header-stats{display:none}
  .container{padding:16px}
  .team-row{flex-direction:column}
  .phase-nav{flex-direction:column}
  .snackbar{width:90vw}
  .task-edit-row{flex-direction:column}
  .task-edit-notes{width:100%}
}
/* \u2500\u2500 Intake section \u2500\u2500 */
.intake-section{margin-bottom:28px}
.intake-section-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
.intake-badge{background:var(--amber-bg);color:var(--amber);font-size:11px;padding:2px 8px;border-radius:10px;font-family:"JetBrains Mono",monospace;margin-left:8px;font-weight:700}
.intake-list{display:flex;flex-direction:column;gap:8px;margin-bottom:12px}
.intake-item{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:12px 14px;display:flex;align-items:center;gap:12px;transition:border-color 0.15s;box-shadow:0 1px 3px rgba(28,25,23,0.06)}
.intake-item:hover{border-color:var(--accent)}
.intake-item-icon{font-size:18px;flex-shrink:0;width:28px;text-align:center}
.intake-item-body{flex:1;min-width:0}
.intake-item-subject{font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.intake-item-meta{font-size:12px;color:var(--text-dim);margin-top:2px;display:flex;gap:12px;font-family:"JetBrains Mono",monospace}
.intake-item-client{color:var(--accent)}
.intake-item-actions{display:flex;gap:6px;flex-shrink:0}
.intake-confirm-btn{background:var(--green-bg);color:var(--green);border:1px solid var(--green);padding:5px 10px;border-radius:6px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;font-weight:600;transition:all 0.15s}
.intake-confirm-btn:hover{background:var(--green);color:var(--bg)}
.intake-review-btn{background:var(--accent-glow);color:var(--accent);border:1px solid var(--accent);padding:5px 10px;border-radius:6px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;font-weight:600;transition:all 0.15s}
.intake-review-btn:hover{background:var(--accent);color:#fff}
.intake-dismiss-btn{background:none;border:1px solid var(--border);color:var(--text-dim);padding:5px 10px;border-radius:6px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;transition:all 0.15s}
.intake-dismiss-btn:hover{border-color:var(--red);color:var(--red)}
.intake-note-btn{background:none;border:1px solid var(--border);color:var(--text-dim);padding:5px 10px;border-radius:6px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;font-weight:600;transition:all 0.15s}
.intake-note-btn:hover{border-color:var(--accent);color:var(--accent);background:var(--accent-glow)}
.intake-item-check{width:16px;height:16px;accent-color:var(--accent);cursor:pointer;flex-shrink:0}
.intake-bulk-bar{display:none;align-items:center;gap:10px;margin-bottom:10px;padding:8px 12px;background:var(--amber-bg);border:1px solid var(--amber);border-radius:8px}
.intake-bulk-bar.show{display:flex}
.intake-bulk-count{font-size:13px;font-weight:600;color:var(--amber);flex:1}
.intake-bulk-delete-btn{background:var(--red);color:#fff;border:none;padding:5px 12px;border-radius:6px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;font-weight:600;transition:opacity 0.15s}
.intake-bulk-delete-btn:hover{opacity:0.85}
.intake-select-all-wrap{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text-dim);cursor:pointer;user-select:none}
/* \u2500\u2500 Note modal \u2500\u2500 */
.note-modal-overlay{position:fixed;inset:0;background:rgba(28,25,23,0.5);z-index:200;display:flex;align-items:center;justify-content:center}
.note-modal{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:26px 28px;width:480px;max-width:92vw;box-shadow:0 8px 32px rgba(28,25,23,0.12)}
.note-modal h3{font-size:16px;font-weight:700;margin-bottom:4px;color:var(--text)}
.note-modal .sub{font-size:13px;color:var(--text-dim);margin-bottom:18px}
.note-modal label{display:block;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;color:var(--text-muted);margin-bottom:5px;margin-top:12px}
.note-modal select{width:100%;background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:9px 12px;border-radius:8px;font-family:"DM Sans",sans-serif;font-size:13px;outline:none;margin-bottom:4px}
.note-modal select:focus{border-color:var(--accent)}
.note-preview{background:var(--surface2);border-radius:8px;padding:10px 14px;font-size:12px;color:var(--text-dim);max-height:80px;overflow:hidden;line-height:1.5;margin-top:4px;white-space:pre-wrap;border:1px solid var(--border)}
.note-modal-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:18px}
.note-modal-actions button{padding:8px 18px;border-radius:8px;cursor:pointer;font-family:"DM Sans",sans-serif;font-weight:600;font-size:13px;transition:all 0.15s}
.note-modal-actions .save-btn{background:var(--accent);color:#fff;border:none}
.note-modal-actions .save-btn:hover{opacity:0.88}
.note-modal-actions .cancel-btn{background:none;border:1px solid var(--border);color:var(--text-dim)}
.note-modal-actions .cancel-btn:hover{border-color:var(--text-dim);color:var(--text)}
.intake-upload-row{display:flex;align-items:center;gap:10px;margin-top:6px}
.intake-upload-btn{background:none;border:1px dashed var(--border);color:var(--text-dim);padding:8px 16px;border-radius:8px;cursor:pointer;font-size:13px;font-family:"DM Sans",sans-serif;transition:all 0.15s}
.intake-upload-btn:hover{border-color:var(--accent);color:var(--accent)}
/* \u2500\u2500 Intake confirm modal \u2500\u2500 */
.intake-modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,0.65);z-index:200;display:flex;align-items:center;justify-content:center}
.intake-modal{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:26px 28px;width:460px;max-width:92vw;box-shadow:0 8px 32px rgba(28,25,23,0.12)}
.intake-modal h3{font-size:17px;font-weight:700;margin-bottom:6px}
.intake-modal .sub{font-size:13px;color:var(--text-dim);margin-bottom:16px}
.intake-job-preview{background:var(--surface2);border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:13px;max-height:150px;overflow-y:auto;line-height:1.5}
.intake-job-preview .ijob{font-weight:600;color:var(--accent);margin-top:6px}
.intake-job-preview .ijob:first-child{margin-top:0}
.intake-job-preview .itask{padding-left:14px;color:var(--text-dim)}
.intake-modal select,.intake-modal input{width:100%;background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:9px 12px;border-radius:8px;font-family:"DM Sans",sans-serif;font-size:13px;outline:none;margin-bottom:8px}
.intake-modal select:focus,.intake-modal input:focus{border-color:var(--accent)}
.intake-modal-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:8px}
.intake-modal-actions button{padding:8px 18px;border-radius:8px;cursor:pointer;font-family:"DM Sans",sans-serif;font-weight:600;font-size:13px}
.intake-modal-actions .confirm-btn{background:var(--accent);color:#fff;border:none}
.intake-modal-actions .confirm-btn:hover{opacity:0.9}
.intake-modal-actions .cancel-btn{background:none;border:1px solid var(--border);color:var(--text-dim)}
/* \u2500\u2500 Gmail settings \u2500\u2500 */
.gmail-settings{background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:14px 16px;margin-top:8px}
.gmail-settings-title{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:var(--text-muted);margin-bottom:10px;font-weight:600}
.gmail-status-row{display:flex;align-items:center;gap:10px}
.gmail-dot{width:8px;height:8px;border-radius:50%;background:var(--red);flex-shrink:0;transition:background 0.2s}
.gmail-dot.connected{background:var(--green)}
.gmail-status-text{font-size:13px;flex:1}
.gmail-connect-btn{background:none;border:1px solid var(--accent);color:var(--accent);padding:4px 12px;border-radius:6px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;transition:all 0.15s;flex-shrink:0}
.gmail-connect-btn:hover{background:var(--accent);color:#fff}
.gmail-checknow-btn{background:none;border:1px solid var(--border);color:var(--text-muted);padding:4px 12px;border-radius:6px;cursor:pointer;font-size:12px;font-family:"DM Sans",sans-serif;transition:all 0.15s;flex-shrink:0}
.gmail-checknow-btn:hover{background:var(--surface2);color:var(--text)}
.gmail-checknow-btn:disabled{opacity:0.5;cursor:default}
.gmail-last-checked{font-size:11px;color:var(--text-dim);font-family:"JetBrains Mono",monospace;margin-top:6px}
.gmail-error-msg{font-size:11px;color:var(--red);margin-top:4px}
/* \u2500\u2500 Intake proposal split-panel page \u2500\u2500 */
.intake-split{display:grid;grid-template-columns:1fr 360px;height:calc(100vh - 90px);overflow:hidden;margin:-24px;border-top:1px solid var(--border)}
.intake-preview-panel{padding:24px;overflow-y:auto;border-right:1px solid var(--border)}
.intake-preview-panel h2{font-size:18px;font-weight:700;margin-bottom:4px}
.intake-preview-panel .intake-file-meta{font-size:13px;color:var(--text-dim);margin-bottom:20px}
.intake-client-row{display:flex;gap:8px;align-items:center;margin-bottom:16px;flex-wrap:wrap}
.intake-client-row select,.intake-client-row input{background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:7px 10px;border-radius:6px;font-family:"DM Sans",sans-serif;font-size:13px;outline:none;flex:1;min-width:120px}
.intake-client-row select:focus,.intake-client-row input:focus{border-color:var(--accent)}
.add-to-client-btn{background:var(--green);color:var(--bg);border:none;padding:8px 16px;border-radius:8px;cursor:pointer;font-family:"DM Sans",sans-serif;font-weight:700;font-size:13px;white-space:nowrap;transition:opacity 0.15s}
.add-to-client-btn:hover{opacity:0.85}
.intake-jobs-list{display:flex;flex-direction:column;gap:10px}
.intake-job-card{background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:12px 14px}
.intake-job-card .ijob-name{font-weight:600;font-size:14px;color:var(--accent);margin-bottom:6px}
.intake-job-card .itask-sm{font-size:13px;color:var(--text-dim);padding:3px 0;border-bottom:1px solid var(--border);line-height:1.4}
.intake-job-card .itask-sm:last-child{border-bottom:none}
.intake-chat-panel{display:flex;flex-direction:column;background:var(--surface2)}
.intake-chat-messages{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px}
.chat-msg{max-width:88%;padding:9px 13px;border-radius:10px;font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word}
.chat-msg.user{align-self:flex-end;background:var(--accent);color:#fff;border-radius:10px 10px 2px 10px}
.chat-msg.assistant{align-self:flex-start;background:var(--surface);border:1px solid var(--border);color:var(--text);border-radius:10px 10px 10px 2px}
.intake-chat-form{padding:12px 14px;border-top:1px solid var(--border);display:flex;gap:8px;align-items:flex-end}
.intake-chat-form textarea{flex:1;background:var(--surface);border:1px solid var(--border);color:var(--text);padding:8px 12px;border-radius:8px;font-family:"DM Sans",sans-serif;font-size:13px;outline:none;resize:none;min-height:38px;max-height:100px;line-height:1.4}
.intake-chat-form textarea:focus{border-color:var(--accent)}
.intake-chat-send{background:var(--accent);color:#fff;border:none;padding:8px 14px;border-radius:8px;cursor:pointer;font-size:16px;font-weight:700;transition:opacity 0.15s;flex-shrink:0}
.intake-chat-send:hover{opacity:0.85}
.intake-chat-send:disabled{opacity:0.4;cursor:default}
.intake-empty{color:var(--text-dim);font-size:13px;padding:8px 0}
@media(max-width:768px){
  .intake-split{grid-template-columns:1fr;height:auto;margin:-16px}
  .intake-preview-panel{border-right:none;border-bottom:1px solid var(--border)}
  .intake-chat-panel{height:50vh}
  .intake-item-actions{flex-direction:column}
}
/* \u2500\u2500 All Work view \u2500\u2500 */
.allwork-subtabs{display:flex;gap:4px;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:3px;margin-bottom:20px;width:fit-content}
.allwork-subtab{padding:5px 18px;border-radius:5px;font-size:13px;font-weight:600;cursor:pointer;border:none;background:none;color:var(--text-dim);transition:all 0.15s}
.allwork-subtab.active{background:var(--surface2);color:var(--text);border:1px solid var(--border)}
.allwork-table{width:100%;border-collapse:collapse;font-size:13px}
.allwork-table th{text-align:left;padding:8px 12px;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;color:var(--text-dim);border-bottom:1px solid var(--border);font-weight:600;white-space:nowrap}
.allwork-table td{padding:10px 12px;border-bottom:1px solid var(--border);vertical-align:middle}
.allwork-table tr:last-child td{border-bottom:none}
.allwork-table tr:hover td{background:var(--surface)}
.allwork-client-link{color:var(--accent);cursor:pointer;font-weight:600;text-decoration:none}
.allwork-client-link:hover{text-decoration:underline}
.allwork-progress{display:flex;align-items:center;gap:8px;white-space:nowrap}
.allwork-bar{height:4px;border-radius:2px;background:var(--surface2);flex:1;min-width:40px;overflow:hidden}
.allwork-bar-fill{height:100%;border-radius:2px;background:var(--green);transition:width 0.3s}
.allwork-progress-text{font-family:"JetBrains Mono",monospace;font-size:11px;color:var(--text-dim)}
.allwork-due{font-family:"JetBrains Mono",monospace;font-size:12px}
.allwork-due.overdue{color:var(--red)}
.allwork-due.soon{color:var(--amber)}
.allwork-due.ok{color:var(--text-dim)}
.allwork-stale{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:10px;font-size:11px;font-weight:600;font-family:"JetBrains Mono",monospace;background:var(--amber-bg);color:var(--amber);cursor:pointer;white-space:nowrap}
.allwork-stale-note{font-size:13px;color:var(--text-dim);margin-bottom:12px}
.decide-btn{font-size:11px;padding:3px 8px;border:1px solid var(--border);border-radius:5px;background:var(--surface);color:var(--text);cursor:pointer}
.decide-btn:hover{border-color:var(--accent);color:var(--accent)}
.decide-btn.kill:hover{border-color:var(--red);color:var(--red);background:var(--red-bg)}
.task-blocked{display:inline-block;font-size:11px;padding:2px 8px;border-radius:4px;background:var(--red-bg);color:var(--red);font-weight:600;white-space:nowrap;max-width:320px;overflow:hidden;text-overflow:ellipsis;vertical-align:middle}
.task-blocked .unblock-x{margin-left:6px;cursor:pointer;opacity:.7}
.task-blocked .unblock-x:hover{opacity:1}
.block-edit-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 16px;background:var(--surface2)}
.block-edit-row input{font-size:13px;padding:5px 8px;border:1px solid var(--border);border-radius:5px;background:var(--surface);color:var(--text)}
.briefing-blocked{margin-left:8px;font-weight:600;color:var(--red);cursor:pointer;text-decoration:underline}
.briefing-stale{margin-left:8px;font-weight:600;color:var(--amber);cursor:pointer;text-decoration:underline}
.allwork-assignee{font-size:12px;color:var(--text-dim)}
.allwork-editable-cell{cursor:pointer}
.allwork-editable-cell:hover{background:var(--surface2)!important}
.allwork-badge{display:inline-block;padding:2px 7px;border-radius:10px;font-size:11px;font-weight:600}
.allwork-badge.active{background:var(--green-bg);color:var(--green)}
.allwork-count-bar{display:flex;align-items:center;padding:16px 0 20px;gap:20px;border-bottom:1px solid var(--border);margin-bottom:20px}
.allwork-count{font-size:28px;font-weight:700;font-family:"JetBrains Mono",monospace;color:var(--accent)}
.allwork-count-label{font-size:12px;color:var(--text-dim);margin-top:2px}
.allwork-count-item{text-align:center}
.allwork-empty{color:var(--text-dim);padding:40px 0;text-align:center;font-size:14px}
.aw-check{width:15px;height:15px;cursor:pointer;accent-color:var(--accent)}
.aw-bulk-bar{display:flex;align-items:center;gap:10px;padding:8px 12px;margin-bottom:12px;background:var(--surface);border:1px solid var(--border);border-radius:8px;position:sticky;top:0;z-index:5}
.aw-bulk-bar.hidden{display:none}
.aw-bulk-count{font-size:13px;font-weight:600;margin-right:auto}
@media(max-width:768px){
  .allwork-table th:nth-child(n+5),.allwork-table td:nth-child(n+5){display:none}
}
/* ── Services table ── */
.services-wrap{overflow:hidden}
.services-legend{display:flex;gap:16px;align-items:center;margin-bottom:14px;font-size:12px;color:var(--text-dim);flex-wrap:wrap}
.services-table-wrap{overflow:auto;max-height:calc(100vh - 220px);border:1px solid var(--border);border-radius:10px}
.services-table{width:100%;border-collapse:collapse;font-size:12px;background:var(--surface)}
.services-table thead tr{position:sticky;top:0;z-index:4}
.services-table th{background:var(--surface);padding:8px 10px;text-align:center;font-size:11px;font-weight:600;color:var(--text-dim);border-bottom:1px solid var(--border);white-space:nowrap;position:sticky;top:0;z-index:4}
.services-table th.svc-client-col,.services-table th.svc-domain-col{text-align:left}
.services-table td{padding:6px 10px;border-bottom:1px solid var(--border);text-align:center;vertical-align:middle}
.services-table tbody tr:last-child td{border-bottom:none}
.svc-client-name{font-weight:600;font-size:13px;white-space:nowrap;text-align:left!important;position:sticky;left:0;background:var(--surface);z-index:2;border-right:1px solid var(--border)}
.services-table tbody tr:nth-child(even) .svc-client-name{background:rgba(0,0,0,0.015)}
.svc-domain-cell{text-align:left!important}
.svc-domain-input{width:100%;background:transparent;border:none;border-bottom:1px solid transparent;color:var(--text-dim);font-size:11px;font-family:inherit;padding:2px 4px;outline:none;min-width:120px}
.svc-domain-input:hover{border-bottom-color:var(--border)}
.svc-domain-input:focus{border-bottom-color:var(--accent)}
.svc-cell{cursor:pointer;min-width:52px}
.svc-cell:hover{background:var(--accent-glow)}
.svc-badge{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;font-size:11px;font-weight:700}
.svc-active{background:var(--green-bg);color:var(--green)}
.svc-paused{background:var(--amber-bg);color:var(--amber)}
.svc-cancelled{background:var(--red-bg);color:var(--red)}
.svc-pending{background:var(--accent-glow);color:var(--accent);border:1px dashed var(--accent)}
.svc-website{background:var(--accent-glow);color:var(--accent)}
.svc-none{color:var(--text-muted);font-size:16px;line-height:1}
.svc-thru{display:block;font-size:9px;color:var(--text-muted);font-family:"JetBrains Mono",monospace;margin-top:1px;white-space:nowrap}
/* ── Access board ── */
.acc-ok{background:var(--green-bg);color:var(--green)}
.acc-missing{background:var(--red-bg);color:var(--red);border:1px solid var(--red)}
.acc-id{display:block;font-size:9px;color:var(--text-muted);font-family:"JetBrains Mono",monospace;margin-top:1px;white-space:nowrap;max-width:120px;overflow:hidden;text-overflow:ellipsis}
.acc-ready{font-size:11px;font-weight:700;padding:3px 10px;border-radius:20px;white-space:nowrap}
.acc-ready.yes{background:var(--green-bg);color:var(--green)}.acc-ready.no{background:var(--red-bg);color:var(--red)}.acc-ready.na{background:var(--surface2);color:var(--text-muted)}
.acc-how{font-size:11px;color:var(--text-dim);margin:14px 0 0;line-height:1.6}
.task-tool{display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:700;font-family:"JetBrains Mono",monospace;color:var(--accent);background:var(--accent-glow);padding:2px 7px;border-radius:6px;text-decoration:none;white-space:nowrap;margin-left:6px}
.task-tool:hover{filter:brightness(1.1)}
/* ── Maintenance table ── */
.maint-table-wrap{overflow:auto;max-height:calc(100vh - 220px);border:1px solid var(--border);border-radius:10px}
.maint-table{width:100%;border-collapse:collapse;font-size:12px;background:var(--surface)}
.maint-table thead tr{position:sticky;top:0;z-index:4}
.maint-table th{background:var(--surface);padding:8px 10px;text-align:left;font-size:11px;font-weight:600;color:var(--text-dim);border-bottom:1px solid var(--border);white-space:nowrap;position:sticky;top:0;z-index:4}
.maint-table td{padding:7px 10px;border-bottom:1px solid var(--border);vertical-align:middle}
.maint-table tbody tr:last-child td{border-bottom:none}
.maint-client{font-weight:600;font-size:13px;white-space:nowrap;position:sticky;left:0;background:var(--surface);z-index:2;border-right:1px solid var(--border)}
.maint-flag-red{color:var(--red);font-size:12px;white-space:nowrap}
.maint-flag-warn{color:var(--amber);font-size:12px;white-space:nowrap}
.maint-flag-ok{color:var(--green);font-size:12px;white-space:nowrap}
.maint-dim{color:var(--text-muted);font-size:12px}
.maint-loading{color:var(--text-dim);font-size:11px;font-style:italic}
.maint-date-btn{background:var(--surface2);border:1px solid var(--border);border-radius:4px;font-size:11px;padding:2px 7px;cursor:pointer;color:var(--text-dim);font-family:inherit;transition:background .15s}
.maint-date-btn:hover{background:var(--accent-glow);color:var(--accent);border-color:var(--accent)}
.maint-notes-input{background:transparent;border:none;border-bottom:1px solid transparent;color:var(--text);font-size:12px;font-family:inherit;padding:2px 4px;outline:none;width:140px}
.maint-notes-input:hover{border-bottom-color:var(--border)}
.maint-notes-input:focus{border-bottom-color:var(--accent)}
.seo-check-btn{background:var(--surface2);border:1px solid var(--border);border-radius:4px;font-size:11px;padding:2px 8px;cursor:pointer;color:var(--text-dim);font-family:inherit;transition:background .15s}
.seo-check-btn:hover{background:var(--accent-glow);color:var(--accent);border-color:var(--accent)}
.seo-score-g{color:var(--green);font-weight:700;font-size:12px}
.seo-score-y{color:var(--amber);font-weight:700;font-size:12px}
.seo-score-r{color:var(--red);font-weight:700;font-size:12px}
/* Routine board */
.rt-pulse{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px}
.rt-pulse-card{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:14px 16px}
.rt-pulse-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}
.rt-pulse-label{font-size:12px;font-weight:700;letter-spacing:.3px;text-transform:uppercase;color:var(--text-dim)}
.rt-pulse-ok{font-size:11px;font-weight:600;color:var(--green);background:var(--green-bg);padding:2px 8px;border-radius:20px}
.rt-pulse-behind{font-size:11px;font-weight:700;color:var(--red);background:var(--red-bg);padding:2px 8px;border-radius:20px}
.rt-pulse-count{font-size:24px;font-weight:800;letter-spacing:-.5px}
.rt-pulse-count span{font-size:13px;font-weight:600;color:var(--text-muted)}
.rt-pulse-bar{height:5px;background:var(--surface2);border-radius:3px;margin-top:8px;overflow:hidden}
.rt-pulse-fill{height:100%;background:var(--accent);border-radius:3px;transition:width .3s}
.rt-toolbar{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;flex-wrap:wrap;gap:10px}
.rt-title{font-size:16px;font-weight:700}
.rt-title .rt-sub{font-size:12px;font-weight:500;color:var(--text-muted);margin-left:8px}
.rt-gen-all{background:var(--accent);color:#fff;border:none;padding:8px 14px;border-radius:8px;font-family:inherit;font-weight:700;font-size:13px;cursor:pointer}
.rt-gen-all:hover{filter:brightness(1.05)}
.rt-toolbar-actions{display:flex;align-items:center;gap:8px}
.rt-add-select{font-family:inherit;font-size:13px;padding:8px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);cursor:pointer;max-width:220px}
.rt-add-select:focus{outline:none;border-color:var(--accent)}
.rt-remove{background:var(--surface2);border:1px solid var(--border);color:var(--text-muted);width:22px;height:22px;border-radius:6px;cursor:pointer;font-size:15px;line-height:1;padding:0}
.rt-remove:hover{color:var(--red);border-color:var(--red)}
.sprint-graduate-btn{margin-left:auto;background:var(--surface);border:1px solid var(--border);color:var(--text-dim);padding:7px 14px;border-radius:8px;font-family:inherit;font-weight:700;font-size:13px;cursor:pointer}
.sprint-graduate-btn:hover{color:var(--accent);border-color:var(--accent)}
.rt-board-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:12px;background:var(--surface)}
.rt-board{width:100%;border-collapse:separate;border-spacing:0;font-size:13px}
.rt-board thead th{background:var(--surface2);padding:8px 6px;text-align:center;border-bottom:1px solid var(--border);position:sticky;top:0;z-index:2}
.rt-colname{font-weight:700;font-size:12px}
.rt-colcad{font-size:10px;color:var(--text-muted);font-weight:600;text-transform:uppercase;letter-spacing:.3px}
.rt-csticky{position:sticky;left:0;z-index:3;background:var(--surface);text-align:left!important;padding:10px 14px;min-width:170px;border-right:1px solid var(--border)}
.rt-board thead th.rt-csticky{z-index:4;background:var(--surface2)}
.rt-cname{font-weight:700;font-size:13px}
.rt-cmeta{display:flex;align-items:center;gap:6px;margin-top:3px}
.rt-gen{background:var(--surface2);border:1px solid var(--border);color:var(--text-dim);width:22px;height:22px;border-radius:6px;cursor:pointer;font-size:13px;line-height:1;padding:0}
.rt-gen:hover{color:var(--accent);border-color:var(--accent)}
.rt-last{font-size:11px;color:var(--text-muted)}
.rt-cell{text-align:center;border-top:1px solid var(--border);padding:7px 6px}
.rt-pill{display:inline-block;min-width:42px;padding:4px 8px;border-radius:20px;font-size:12px;font-weight:700;cursor:default}
.rt-pill.done{background:var(--green-bg);color:var(--green);cursor:pointer}
.rt-pill.partial{background:var(--amber-bg);color:var(--amber);cursor:pointer}
.rt-pill.pending{background:var(--surface2);color:var(--text-dim);cursor:pointer}
.rt-pill.overdue{background:var(--red-bg);color:var(--red);cursor:pointer}
.rt-pill.none{background:transparent;color:var(--text-muted);border:1px dashed var(--border);min-width:auto;padding:4px 10px}
.rt-pill.na{background:transparent;color:var(--text-muted);min-width:auto}
.rt-pill.done:hover,.rt-pill.partial:hover,.rt-pill.pending:hover,.rt-pill.overdue:hover{filter:brightness(.96);outline:2px solid var(--accent-glow)}
.rt-legend{display:flex;gap:16px;flex-wrap:wrap;margin-top:12px;font-size:12px;color:var(--text-dim)}
.rt-gap{border:1px solid var(--red);background:var(--red-bg);border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px}
.rt-gap b{color:var(--red)}
.rt-gap span{color:var(--text-dim)}
.rt-gap-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.rt-gap-item{border:1px solid var(--red);background:transparent;color:var(--red);border-radius:20px;padding:3px 10px;font-size:12px;cursor:pointer}
.rt-gap-item:hover{background:var(--red);color:#fff}
.rt-missed{display:inline-block;margin-left:4px;min-width:16px;padding:0 4px;border-radius:8px;background:var(--red);color:#fff;font-size:10px;font-weight:700;line-height:16px;text-align:center;vertical-align:middle}
.rt-firm-tag{font-size:10px;font-weight:600;color:var(--text-dim);text-transform:uppercase;letter-spacing:.06em;margin-left:4px}
.rt-legend span{display:flex;align-items:center;gap:5px}
.rt-dot{width:10px;height:10px;border-radius:50%;display:inline-block}
.rt-dot.done{background:var(--green)}.rt-dot.partial{background:var(--amber)}.rt-dot.pending{background:var(--text-muted)}.rt-dot.overdue{background:var(--red)}.rt-dot.none{background:transparent;border:1px dashed var(--text-muted)}.rt-dot.na{background:var(--surface2);border:1px solid var(--border)}
.rt-spin{animation:rtspin .7s linear infinite}@keyframes rtspin{to{transform:rotate(360deg)}}
.rt-drawer{position:fixed;top:0;right:0;bottom:0;width:420px;max-width:92vw;background:var(--surface);border-left:1px solid var(--border);box-shadow:-8px 0 32px rgba(28,25,23,.14);z-index:500;overflow-y:auto}
.rt-drawer-head{display:flex;align-items:flex-start;justify-content:space-between;padding:18px 20px;border-bottom:1px solid var(--border);position:sticky;top:0;background:var(--surface)}
.rt-drawer-title{font-size:15px;font-weight:700}
.rt-drawer-sub{font-size:12px;color:var(--text-muted);margin-top:2px}
.rt-drawer-close{background:none;border:none;font-size:24px;color:var(--text-dim);cursor:pointer;line-height:1}
.rt-tasklist{padding:10px 12px}
.rt-task{display:flex;align-items:flex-start;gap:10px;padding:10px 8px;border-radius:8px;cursor:pointer}
.rt-task:hover{background:var(--surface2)}
.rt-task input{margin-top:2px;width:16px;height:16px;accent-color:var(--accent);cursor:pointer;flex-shrink:0}
.rt-task-notes{font-size:13px;line-height:1.4;flex:1}
.rt-task.done .rt-task-notes{color:var(--text-muted);text-decoration:line-through}
.rt-task-who{font-size:11px;font-weight:700;color:var(--accent);background:var(--accent-glow);padding:2px 7px;border-radius:20px;flex-shrink:0}
.vd-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:6px}
.vd-month{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600}
.vd-sub{font-size:13px;color:var(--text-dim);margin-bottom:14px}
.vd-sum{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}
.vd-stat{background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:8px 12px;font-size:12px;color:var(--text-dim)}
.vd-stat b{display:block;font-size:18px;color:var(--text)}
.vd-card{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:14px 16px;margin-bottom:12px}
.vd-card.vd-none{opacity:.7}
.vd-card-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.vd-name{font-weight:700;font-size:15px;flex:1;min-width:160px}
.vd-state{font-size:12px;color:var(--text-dim)}
.vd-line{font-size:13px;margin:8px 0 2px;color:var(--text)}
.vd-cpl{font-size:12px;color:var(--text-dim);margin-bottom:6px}
.vd-row{border-top:1px solid var(--border);padding:10px 0;display:grid;grid-template-columns:minmax(140px,220px) 1fr auto;gap:6px 14px;align-items:start}
.vd-subj{font-size:13px;font-weight:600}
.vd-body{font-size:13px;line-height:1.45}
.vd-do{color:var(--text-dim);margin-top:2px}
.vd-meta{font-size:11px;color:var(--text-dim);margin-top:4px}
.vd-acts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.vd-badge{display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:4px;background:var(--surface2);color:var(--text);text-transform:uppercase;letter-spacing:.5px}
.vd-badge.vd-v-keep,.vd-badge.vd-v-on_track,.vd-badge.vd-v-reached{background:var(--text);color:var(--surface)}
.vd-badge.vd-v-kill,.vd-badge.vd-v-behind{background:#b64400;color:#fff}
.vd-btn{font:inherit;font-size:12px;font-weight:600;padding:5px 10px;border-radius:6px;border:1px solid var(--border);background:var(--surface);cursor:pointer;color:var(--text)}
.vd-btn.vd-primary{background:var(--text);color:var(--surface);border-color:var(--text)}
.vd-btn:disabled{opacity:.5;cursor:default}
.vd-edit{grid-column:1/-1;display:flex;gap:6px;flex-wrap:wrap;align-items:center;background:var(--surface2);padding:8px;border-radius:6px}
.vd-edit select,.vd-edit input{font:inherit;font-size:12px;padding:4px 6px;border:1px solid var(--border);border-radius:5px;background:var(--surface);color:var(--text)}
.vd-edit input.vd-note{flex:1;min-width:180px}
.vd-overdue{background:var(--surface);border:1px solid #b64400;border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:13px}
.vd-overdue div{margin-top:3px;color:var(--text-dim)}
@media (max-width:640px){.vd-row{grid-template-columns:1fr}.vd-acts{justify-content:flex-start}}
.vd-done{font-size:12px;font-weight:700;letter-spacing:.4px;text-transform:uppercase}
.vd-missing{font-size:12px;color:#b64400;margin-top:4px}
.vd-signs{background:var(--surface);border:1px solid var(--text);border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:13px}
.vd-sign{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px}
.vd-sign .vd-meta{margin:0}
.vd-warn{border-left:3px solid #b64400}
.vd-log{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px;padding-top:8px;border-top:1px dashed var(--border)}
.vd-log select,.vd-log input{font:inherit;font-size:12px;padding:4px 6px;border:1px solid var(--border);border-radius:5px;background:var(--surface);color:var(--text)}
.vd-log input{flex:1;min-width:160px}
</style>
<style>
/* HUD skin overrides */
:root{color-scheme:dark;--panel:rgba(10,20,27,.88);--line:rgba(77,216,255,.30);--line-faint:rgba(77,216,255,.14);--on-accent:#04121a;--mono:"JetBrains Mono",monospace;--clip:polygon(0 0,calc(100% - 12px) 0,100% 12px,100% 100%,0 100%)}
body{background:linear-gradient(rgba(77,216,255,.07) 1px,transparent 1px) 0 0/100% 48px,linear-gradient(90deg,rgba(77,216,255,.07) 1px,transparent 1px) 0 0/48px 100%,radial-gradient(ellipse at 50% 30%,#0b2230 0,#05090d 62%);background-color:#05090d;background-attachment:fixed;color:var(--text)}
*{border-radius:0!important;box-shadow:none!important;scrollbar-color:rgba(77,216,255,.30) transparent}
.team-avatar,.task-check,.checklist-circle,.gmail-dot,.rt-dot,.svc-badge{border-radius:50%!important}
:focus-visible{outline:1px solid var(--accent);outline-offset:2px}
::selection{background:rgba(77,216,255,.30);color:#fff}
input::placeholder,textarea::placeholder,.assistant-input::placeholder{color:#8aa2b0;opacity:1}
select option{background:#0a141b;color:#d9e8f0}
input[type=checkbox],input[type=radio]{accent-color:var(--accent)}
:where(button){background:transparent;border:1px solid var(--border);color:var(--text);cursor:pointer}
/* fonts */
input,select,textarea,.client-notes{font-family:"Saira",sans-serif!important}
button,.vd-btn,.mode-tab{font-family:var(--mono)!important;text-transform:uppercase;letter-spacing:.12em}
button.phase-btn{font-family:"Saira",sans-serif!important;text-transform:none;letter-spacing:0}
select.job-assign-select{font-family:var(--mono)!important}
.phase-name{font-family:var(--mono);text-transform:uppercase;letter-spacing:.12em;font-size:12px}
.add-client-btn,.edit-btn,.archive-btn,.job-complete-btn,.job-notes-btn,.job-notes-save,.job-notes-cancel,.remove-btn,.add-btn,.intake-confirm-btn,.intake-review-btn,.intake-dismiss-btn,.intake-note-btn,.intake-upload-btn,.intake-bulk-delete-btn,.decide-btn,.sprint-activate-btn,.sprint-graduate-btn,.rt-gen-all,.gmail-connect-btn,.gmail-checknow-btn,.maint-date-btn,.seo-check-btn,.vd-btn,.login-btn,.save-btn,.cancel-btn,.cancel-edit-btn,.confirm-btn,.inline-form button,.gear-add-form button,.add-client-form button,.snackbar-undo,.add-to-client-btn{font-size:12px;line-height:1.5;font-weight:600}
.stat-card .label,.section-title,.login-field label,.gear-panel-title,.activate-modal label,.note-modal label,.gmail-settings-title,.allwork-table th,.services-table th,.maint-table th,.rt-board thead th,.rt-pulse-label,.rt-colcad,.allwork-count-label,.rt-firm-tag,.vd-done{font-family:var(--mono);text-transform:uppercase;letter-spacing:.14em;font-size:11px;font-weight:500;color:var(--text-dim)}
.job-badge,.checklist-badge,.intake-badge,.allwork-stale,.allwork-badge,.acc-ready,.task-assignee,.task-tool,.rt-task-who,.vd-badge,.rt-pill,.rt-pulse-ok,.rt-pulse-behind,.template-pill,.sprint-client-btn{font-family:var(--mono);text-transform:uppercase;letter-spacing:.12em;font-size:11px}
.task-blocked,.header-stats,.nav-back{font-family:var(--mono)}
.nav-back{text-transform:uppercase;letter-spacing:.12em;font-size:12px}
.stat-card .value,.allwork-count,.sprint-progress-header .pct,.rt-pulse-count{font-family:var(--mono);font-weight:600}
.stat-card .value,.rt-pulse-count{color:#fff}
/* header + tabs */
.header{background:rgba(5,9,13,.82);border-bottom:1px solid var(--line);flex-wrap:wrap;gap:10px}
.header-left{flex-wrap:wrap}
.header h1,.login-card h1{font-family:var(--mono);font-weight:700;letter-spacing:.3em;text-transform:uppercase;color:#fff;font-size:15px}
.login-card h1{font-size:17px}
.header h1 span,.login-card h1 span{color:inherit}
.header-stats .sv{color:#fff}
.mode-tabs,.allwork-subtabs{background:transparent;border:none;border-bottom:1px solid var(--line-faint);padding:0;gap:2px;flex-wrap:wrap}
.mode-tab,.allwork-subtab{padding:8px 12px;font-size:11px;line-height:1.5;font-weight:500;letter-spacing:.14em;color:var(--text-dim);background:transparent;border:none;border-bottom:2px solid transparent}
.mode-tab:hover,.mode-link:hover,.allwork-subtab:hover{color:var(--text);background:rgba(77,216,255,.05)}
.mode-tab.active,.allwork-subtab.active{background:var(--accent-glow);color:var(--accent);border:none;border-bottom:2px solid var(--accent)}
/* panels */
.login-bg{background:transparent}
.login-card,.stat-card,.team-card,.gear-panel,.add-client-form,.client-card,.job-header,.job-notes-panel,.sprint-progress-wrap,.sprint-section,.intake-item,.gmail-settings,.intake-job-card,.rt-pulse-card,.rt-board-wrap,.vd-stat,.vd-card,.vd-overdue,.vd-signs,.phase-btn,.sprint-client-btn,.task-list{background:var(--panel)}
.login-card,.stat-card,.team-card,.gear-panel,.client-card,.job-header,.sprint-progress-wrap,.sprint-section,.activate-modal,.intake-item,.note-modal,.intake-modal,.intake-job-card,.rt-pulse-card,.rt-board-wrap,.services-table-wrap,.maint-table-wrap,.vd-card,.activity-item{clip-path:var(--clip)}
.activate-modal,.note-modal,.intake-modal,.rt-drawer,.aw-bulk-bar{background:#0a141b;border-color:var(--line)}
.team-card:hover,.client-card:hover,.phase-btn.active,.phase-btn:hover{background:var(--accent-glow)}
.note-modal-overlay{background:rgba(0,0,0,.65)}
/* row separators, tables */
.task-item,.checklist-item,.gear-member-row,.allwork-table td,.services-table td,.maint-table td,.intake-job-card .itask-sm{border-bottom-color:var(--line-faint)}
.rt-cell,.vd-row{border-top-color:var(--line-faint)}
.allwork-table th,.services-table th,.maint-table th,.rt-board thead th{border-bottom:1px solid var(--line)}
.task-item:hover,.checklist-item:hover,.sprint-section-header:hover,.rt-task:hover{background:rgba(77,216,255,.06)}
.allwork-table tr:hover td{background:rgba(77,216,255,.06)}
.services-table tbody tr:hover td,.maint-table tbody tr:hover td{background-color:rgba(77,216,255,.05)}
.services-table tbody tr:nth-child(even) .svc-client-name{background:#0b161e}
.services-table tbody tr:hover .svc-client-name,.maint-table tbody tr:hover .maint-client,.rt-board tbody tr:hover .rt-csticky{background:#0d1e27}
/* progress tracks */
.sprint-progress-bar,.allwork-bar,.rt-pulse-bar{background:rgba(77,216,255,.14)}
/* checks */
.task-check,.checklist-circle{border-color:rgba(77,216,255,.45)}
.task-check:hover{border-color:var(--accent);background:var(--accent-glow)}
.task-check.done,.checklist-circle.done{border-color:var(--accent);background:var(--accent)}
/* solid cyan buttons take dark text */
.login-btn,.gear-add-form button,.add-client-form button:not(.cancel-btn),.job-notes-save,.task-edit-row .save-btn,.block-edit-row .save-btn,.inline-form button,.assistant-send,.sprint-client-btn.active,.activate-modal-actions .confirm-btn,.note-modal-actions .save-btn,.intake-modal-actions .confirm-btn,.intake-chat-send,.rt-gen-all,.chat-msg.user,.gmail-connect-btn:hover,.intake-review-btn:hover,.rt-gap-item:hover,.rt-missed{color:var(--on-accent)}
.login-btn,.job-notes-save,.rt-gen-all,.activate-modal-actions .confirm-btn,.note-modal-actions .save-btn,.intake-modal-actions .confirm-btn{font-weight:700}
[style*="background:var(--accent);color:#fff"]{color:#04121a!important}
.vd-btn.vd-primary{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}
/* status chips: tint + colored hairline */
.job-badge.active,.allwork-badge.active,.rt-pill.done,.rt-pulse-ok,.acc-ok,.acc-ready.yes,.svc-active{border:1px solid rgba(88,224,160,.45)}
.intake-badge,.allwork-stale,.rt-pill.partial,.svc-paused{border:1px solid rgba(255,176,32,.45)}
.checklist-badge.critical,.task-blocked,.rt-pill.overdue,.rt-pulse-behind,.acc-ready.no,.svc-cancelled{border:1px solid rgba(255,107,94,.45)}
.job-badge.complete,.rt-pill.pending,.acc-ready.na,.task-assignee{border:1px solid var(--line-faint)}
.vd-badge.vd-v-keep,.vd-badge.vd-v-on_track,.vd-badge.vd-v-reached{background:var(--green-bg);color:var(--green);border:1px solid rgba(88,224,160,.45)}
.vd-badge.vd-v-kill,.vd-badge.vd-v-behind{background:var(--red-bg);color:var(--red);border:1px solid rgba(255,107,94,.45)}
.vd-overdue{border-color:rgba(255,107,94,.55)}
.vd-warn{border-left-color:var(--red)}
.vd-missing{color:var(--red)}
.vd-signs{border-color:var(--line)}
.intake-bulk-delete-btn{background:transparent;color:var(--red);border:1px solid var(--red)}
.intake-bulk-delete-btn:hover{background:var(--red);color:var(--on-accent);opacity:1}
/* fixed bars */
.assistant-bar{background:rgba(5,9,13,.9);border-top:1px solid var(--line)}
.assistant-input{background:rgba(10,20,27,.9)}
.snackbar{border-color:var(--line);color:var(--text)}
/* client health (CH_CSS, injected into #healthContent) */
#healthContent .ch-stat,#healthContent .ch-row{background:var(--panel);clip-path:var(--clip)}
#healthContent .ch-lbl{font-family:var(--mono);letter-spacing:.14em;font-size:11px;font-weight:500}
#healthContent .ch-num{font-family:var(--mono);font-weight:600}
#healthContent .ch-pill{font-family:var(--mono)}
#healthContent .ch-s-red,#healthContent .ch-s-amber,#healthContent .ch-s-green{border:1px solid currentColor}
#healthContent .ch-flag{border:1px solid rgba(255,107,94,.45);font-family:var(--mono);text-transform:uppercase;letter-spacing:.1em}
#healthContent .ch-trend{color:var(--on-accent);font-family:var(--mono);letter-spacing:.14em}
#healthContent .ch-t-flat{background:transparent;color:var(--text-dim);border:1px solid var(--line)}
#healthContent .ch-t-critical{outline:1px solid var(--red);outline-offset:2px}
#healthContent .ch-chip{font-family:var(--mono);font-size:11px}
/* inline status colors from JS (agents feed, loop outcomes) */
[style*="color:#b64400"],[style*="color:#DC2626"]{color:var(--red)!important}
[style*="color:#D97706"],[style*="color:#ed6300"]{color:var(--amber)!important}
[style*="color:#16A34A"]{color:var(--green)!important}
[style*="color:#78716C"]{color:var(--text-dim)!important}
[style*="color:#0071e3"]{color:var(--accent)!important}
button[data-action="loop-outcome"]{background:transparent!important;border:1px solid var(--line)!important;color:var(--text-dim)!important}
button[data-action="loop-outcome"][data-val="confirmed"]{color:var(--green)!important;border-color:var(--green)!important}
button[data-action="loop-outcome"][data-val="partial"]{color:var(--amber)!important;border-color:var(--amber)!important}
button[data-action="loop-outcome"][data-val="missed"]{color:var(--red)!important;border-color:var(--red)!important}
</style>
</head>
<body>

<!-- \u2500\u2500 Login screen (shown when not authed) \u2500\u2500 -->
<div id="loginScreen" class="${authed ? "hidden" : ""}">
<div class="login-bg">
<div class="login-card">
  <h1>Engage<span>Engine</span> Sprint</h1>
  <div class="sub">Agency ops command center</div>
  <div class="login-field">
    <label for="pwInput">Password</label>
    <input type="password" id="pwInput" autocomplete="current-password" placeholder="Enter password..." onkeydown="if(event.key==='Enter')doLogin()">
  </div>
  <button class="login-btn" onclick="doLogin()">Enter &rarr;</button>
  <div class="login-error" id="loginError"></div>
</div>
</div>
</div>

<!-- \u2500\u2500 App (shown when authed) \u2500\u2500 -->
<div id="appShell" class="${authed ? "" : "hidden"}">

<div class="header">
  <div class="header-left">
    <div class="nav-back" id="navBack" data-action="nav-back">&#8592; Back</div>
    <h1>Engage<span>Engine</span> Sprint</h1>
    <div class="mode-tabs">
      <button class="mode-tab active" id="modeJobBtn" data-action="mode-jobs">Jobs</button>
      <button class="mode-tab" id="modeSprintBtn" data-action="mode-sprint">30-Day Sprint</button>
      <button class="mode-tab" id="modeRoutineBtn" data-action="mode-routine">Routine</button>
      <button class="mode-tab" id="modeAllWorkBtn" data-action="mode-allwork">All Work</button>
      <button class="mode-tab" id="modeServicesBtn" data-action="mode-services">Services</button>
      <button class="mode-tab" id="modeAccessBtn" data-action="mode-access">Access</button>
      <button class="mode-tab" id="modeMaintenanceBtn" data-action="mode-maintenance">Maintenance</button>
      <button class="mode-tab" id="modeHealthBtn" data-action="mode-health">Health</button>
      <button class="mode-tab" id="modeActivityBtn" data-action="mode-activity">Activity</button>
      <button class="mode-tab" id="modeAgentsBtn" data-action="mode-agents">Agents</button>
      <button class="mode-tab" id="modeVerdictsBtn" data-action="mode-verdicts">Verdicts</button>
      <button class="mode-tab" id="modeScoreboardBtn" data-action="mode-scoreboard" title="Marketing Performance's own pipeline, read every Monday">Scoreboard</button>
      <a class="mode-tab mode-link" href="https://command-center.robertlbutt.workers.dev/attention" target="_blank" rel="noopener" title="Who is owed a reply / no personal touch — Operations Hub">Attention ↗</a>
    </div>
  </div>
  <div class="header-right">
    <div class="header-stats" id="headerStats"></div>
  </div>
</div>

<div class="container">

<!-- Jobs mode -->
<div id="jobsMode">
  <div id="briefingBanner"></div>
  <div id="dashboard">
    <div class="stats-row" id="statsRow"></div>
    <div id="intakeSection" class="intake-section hidden"></div>
    <div class="team-section-header">
      <div class="section-title" style="margin-bottom:0">Team</div>
      <button class="gear-btn" id="gearBtn" onclick="toggleGearPanel()" title="Manage team">&#9881;</button>
    </div>
    <div class="team-row" id="teamRow"></div>
    <div class="gear-panel" id="gearPanel">
      <div class="gear-panel-title">Manage Team</div>
      <div id="gearMemberList"></div>
      <div class="gear-add-form">
        <input type="text" id="newMemberName" placeholder="Member name..." onkeydown="if(event.key==='Enter')addTeamMember()">
        <button onclick="addTeamMember()">Add</button>
      </div>
    </div>
    <div class="clients-section-header">
      <div class="section-title" style="margin-bottom:0">Clients</div>
      <button class="add-client-btn" onclick="toggleAddClientForm()">+ Add Client</button>
    </div>
    <div class="add-client-form" id="addClientForm">
      <input type="text" id="newClientName" placeholder="Client name..." onkeydown="if(event.key==='Enter')addClient()">
      <button onclick="addClient()">Add</button>
      <button class="cancel-btn" onclick="toggleAddClientForm()">Cancel</button>
    </div>
    <div class="add-client-error hidden" id="addClientError"></div>
    <div class="client-grid" id="clientGrid"></div>
  </div>
  <div id="detail" class="hidden"></div>
  <div id="teamDetail" class="hidden"></div>
  <div id="intakeDetail" class="hidden"></div>
</div>

<!-- Sprint mode -->
<div id="sprintMode" class="hidden">
  <div class="sprint-client-bar" id="sprintClientBar"></div>
  <div id="sprintContent"><div class="loading">Select a client to view their sprint checklist.</div></div>
</div>

<!-- Routine mode -->
<div id="routineMode" class="hidden">
  <div id="routineContent"><div class="loading">Loading routine board...</div></div>
</div>
<div id="routineDrawer" class="rt-drawer hidden"><div class="rt-drawer-inner" id="routineDrawerInner"></div></div>

<!-- All Work mode -->
<div id="allWorkMode" class="hidden">
  <div id="allworkContent"><div class="loading">Loading...</div></div>
</div>

<!-- Services mode -->
<div id="servicesMode" class="hidden">
  <div id="servicesContent"><div class="loading">Loading...</div></div>
</div>

<!-- Access mode -->
<div id="accessMode" class="hidden">
  <div id="accessContent"><div class="loading">Loading...</div></div>
</div>

<!-- Maintenance mode -->
<div id="maintenanceMode" class="hidden">
  <div id="maintenanceContent"><div class="loading">Loading...</div></div>
</div>

<!-- Health mode -->
<div id="healthMode" class="hidden">
  <div id="healthContent"><div class="loading">Loading...</div></div>
</div>

<!-- Activity mode -->
<div id="activityMode" class="hidden">
  <div id="activityContent"><div class="loading">Loading...</div></div>
</div>

<!-- Agents mode -->
<div id="agentsMode" class="hidden">
  <div id="agentsContent"><div class="loading">Loading...</div></div>
</div>

<!-- Verdicts mode (Client Success Process, step 4) -->
<div id="verdictsMode" class="hidden">
  <div id="verdictsContent"><div class="loading">Loading...</div></div>
</div>

<!-- Scoreboard mode (Marketing Performance's own acquisition, 2026-11-24) -->
<div id="scoreboardMode" class="hidden">
  <div id="scoreboardContent"><div class="loading">Loading...</div></div>
</div>

</div><!-- /container -->
</div><!-- /appShell -->

<!-- Hidden file input for proposal upload -->
<input type="file" id="proposalFileInput" accept=".pdf,.txt,.doc,.docx" style="display:none" onchange="handleProposalFile(this.files[0])">

<!-- Assistant bar -->
<div class="assistant-bar" id="assistantBar">
  <div class="assistant-response" id="assistantResponse"></div>
  <div class="assistant-input-row">
    <div class="assistant-icon">\u2726</div>
    <input type="text" id="assistantInput" class="assistant-input" placeholder="Create a job, add a task, ask anything\u2026" autocomplete="off">
    <button class="assistant-send" id="assistantSend" data-action="assistant-send">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 8L14 8M14 8L9 3M14 8L9 13" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
  </div>
</div>

<!-- Snackbar -->
<div class="snackbar" id="snackbar" role="status" aria-live="polite">
  <span id="snackbarMsg">Task deleted</span>
  <button class="snackbar-undo" onclick="undoDelete()">Undo</button>
</div>

<script>
var API = '';
var dashboardData = null;
var currentClientId = null;
var currentTeamName = null;
var currentMode = 'jobs';
var teamMembers = [];

// Snackbar / optimistic delete state
var deleteTimer = null;
var deletePendingId = null;
var deletePendingEl = null;
var deletePendingJobId = null;

// Sprint state
var sprintClientId = null;
var sprintItems = {};
var sprintPhase = 'preSprint';

// Intake state
var currentIntakeId = null;
var intakeConfirmData = null;

// Activity feed state
var activityFeedData = null;
var activityToolFilter = '';
var activityDueData = null;
var activityScoreboard = null;

// \u2500\u2500 Utilities \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

function esc(s){if(!s)return'';return String(s).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;').split('"').join('&quot;')}
function formatDate(d){if(!d)return'';var p=d.split('-');return p[1]+'/'+p[2]}
function daysDiff(a,b){return Math.ceil((new Date(b)-new Date(a))/86400000)}

// \u2500\u2500 Login \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

async function doLogin() {
  var pw = document.getElementById('pwInput').value;
  var err = document.getElementById('loginError');
  err.textContent = '';
  var res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: pw })
  });
  if (res.ok) {
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    loadDashboard();
  } else {
    err.textContent = 'Incorrect password';
  }
}

// \u2500\u2500 Event delegation \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

document.addEventListener('click', function(e) {
  var el = e.target.closest('[data-action]');
  if (!el) return;
  var act = el.getAttribute('data-action');
  var id = el.getAttribute('data-id') || '';
  var val = el.getAttribute('data-val') || '';
  if (act === 'mode-jobs') { switchMode('jobs'); }
  else if (act === 'mode-sprint') { switchMode('sprint'); }
  else if (act === 'mode-routine') { switchMode('routine'); }
  else if (act === 'mode-allwork') { switchMode('allwork'); }
  else if (act === 'mode-services') { switchMode('services'); }
  else if (act === 'mode-access') { switchMode('access'); }
  else if (act === 'mode-maintenance') { switchMode('maintenance'); }
  else if (act === 'mode-health') { switchMode('health'); }
  else if (act === 'mode-activity') { switchMode('activity'); }
  else if (act === 'mode-agents') { switchMode('agents'); }
  else if (act === 'mode-verdicts') { switchMode('verdicts'); }
  else if (act === 'mode-scoreboard') { switchMode('scoreboard'); }
  else if (act === 'sb-save') { el.disabled = true; sbSave(el); }
  else if (act === 'sb-pick') { sbPick(id, val); }
  else if (act === 'vd-month') { vdShift(parseInt(val, 10) || 0); }
  else if (act === 'vd-approve') { el.disabled = true; vdApprove(id); }
  else if (act === 'vd-approve-client') { el.disabled = true; vdApproveClient(id); }
  else if (act === 'vd-change') { var vdp = document.getElementById('vdEdit' + id); if (vdp) vdp.classList.toggle('hidden'); }
  else if (act === 'vd-approve-changed') { el.disabled = true; vdApproveChanged(id); }
  else if (act === 'vd-sign-log') { vdSignLog(id); }
  else if (act === 'vd-sign-resolve') { vdSignResolve(id); }
  else if (act === 'allwork-tab') { switchAllWorkTab(val); }
  else if (act === 'allwork-goto-client') { switchMode('jobs'); loadClient(id); }
  else if (act === 'allwork-job-complete') { completeAllWorkJob(id); }
  else if (act === 'aw-sel') { awToggleOne(el); }
  else if (act === 'aw-sel-all') { awToggleAll(el); }
  else if (act === 'aw-bulk-complete') { awBulkComplete(val, el); }
  else if (act === 'aw-bulk-clear') { awSelected = {}; renderAllWork(); }
  else if (act === 'stale-today') { staleDoToday(id); }
  else if (act === 'stale-shrink') { staleShrink(id); }
  else if (act === 'stale-kill') { staleKill(id); }
  else if (act === 'goto-stale') { allWorkTab = 'stale'; switchMode('allwork'); }
  else if (act === 'goto-blocked') { allWorkTab = 'blocked'; switchMode('allwork'); }
  else if (act === 'task-block') { openBlockEdit(id, val); }
  else if (act === 'task-block-save') { saveBlock(id); }
  else if (act === 'task-block-cancel') { var be = document.getElementById('block-edit-' + id); if (be) be.remove(); }
  else if (act === 'task-unblock') { unblockTask(id); }
  else if (act === 'allwork-job-edit') { openAllWorkJobEdit(el); }
  else if (act === 'allwork-job-save') { saveAllWorkJobEdit(id); }
  else if (act === 'allwork-job-cancel') { renderAllWork(); }
  else if (act === 'nav-back') { showDashboard(); }
  else if (act === 'load-client') { loadClient(id); }
  else if (act === 'load-team') { loadTeam(val); }
  else if (act === 'toggle-tasks') { el.classList.toggle('collapsed'); var tl = el.nextElementSibling; if (tl) tl.classList.toggle('hidden'); }
  else if (act === 'task-toggle') { toggleTask(id, val === '1', currentClientId, currentTeamName); }
  else if (act === 'task-edit') { openTaskEdit(id); }
  else if (act === 'task-save') { saveTaskEdit(id, val); }
  else if (act === 'task-cancel-edit') { cancelTaskEdit(id); }
  else if (act === 'task-delete') { deleteTask(id, val); }
  else if (act === 'job-complete') { completeJob(id, currentClientId); }
  else if (act === 'job-reopen') { reopenJob(id, currentClientId); }
  else if (act === 'job-edit') { openJobEdit(id); }
  else if (act === 'job-save') { saveJobEdit(id); }
  else if (act === 'job-cancel-edit') { cancelJobEdit(id); }
  else if (act === 'job-notes') { toggleJobNotes(id); }
  else if (act === 'job-notes-save') { saveJobNotes(id); }
  else if (act === 'job-notes-cancel') { cancelJobNotes(id); }
  else if (act === 'toggle-add-job') { toggleAddJob(id); }
  else if (act === 'create-job') { createJob(id); }
  else if (act === 'toggle-add-task') { toggleAddTask(id); }
  else if (act === 'create-task') { createTask(id, val); }
  else if (act === 'log-save-today') { saveLogToday(val); }
  else if (act === 'log-delete') { deleteLog(id, val); }
  else if (act === 'client-rename') { renameClient(id); }
  else if (act === 'client-archive') { archiveClient(id, val); }
  else if (act === 'team-remove') { removeTeamMember(id); }
  else if (act === 'sprint-select-client') { loadSprintClient(id); }
  else if (act === 'sprint-phase') { sprintPhase = id; renderSprintChecklist(); }
  else if (act === 'sprint-toggle-item') { toggleSprintItem(id); }
  else if (act === 'sprint-toggle-section') { var items = el.parentElement.querySelector('.sprint-section-items'); if (items) items.classList.toggle('hidden'); }
  else if (act === 'sprint-activate') { showActivateModal(); }
  else if (act === 'sprint-activate-confirm') { activateSprintClient(); }
  else if (act === 'sprint-activate-cancel') { closeActivateModal(); }
  else if (act === 'dismiss-briefing') { document.getElementById('briefingBanner').innerHTML = ''; }
  else if (act === 'select-template') { selectTemplate(id, val, el.getAttribute('data-name') || '', parseInt(el.getAttribute('data-count') || '0')); }
  else if (act === 'intake-confirm') { showIntakeConfirmModal(id); }
  else if (act === 'intake-save-note') { showIntakeNoteModal(id); }
  else if (act === 'assistant-send') { sendAssistantMessage(); }
  else if (act === 'note-modal-cancel') { closeNoteModal(); }
  else if (act === 'note-modal-save') { saveIntakeNote(id); }
  else if (act === 'intake-dismiss') { dismissIntakeItem(id); }
  else if (act === 'intake-review') { loadIntakeDetail(id); }
  else if (act === 'intake-modal-cancel') { closeIntakeModal(); }
  else if (act === 'intake-modal-confirm') { confirmIntakeFromModal(); }
  else if (act === 'gmail-connect') { window.location.href = '/api/gmail/auth'; }
  else if (act === 'intake-chat-send') { sendIntakeChat(); }
  else if (act === 'intake-add-to-client') { confirmIntakeProposal(id); }
  else if (act === 'upload-proposal') { document.getElementById('proposalFileInput').click(); }
  else if (act === 'portal-create') { portalCreate(id); }
  else if (act === 'portal-revoke') { portalRevoke(id); }
  else if (act === 'portal-copy') { navigator.clipboard.writeText(val).then(function(){ showSnackbar('Link copied!'); }); }
  else if (act === 'loop-outcome') { recordLoopOutcome(id, val); }
});

document.addEventListener('change', function(e) {
  var el = e.target.closest('[data-action]');
  if (!el) return;
  var act = el.getAttribute('data-action');
  if (act === 'note-client-change') { loadNoteJobSelect(el.value); }
  else if (act === 'activity-filter-tool') { activityToolFilter = el.value; loadActivityFeed(); }
  else if (act === 'sb-form-change') { sbFillForm(); }
});

// \u2500\u2500 Mode switching \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

function switchMode(mode) {
  currentMode = mode;
  document.getElementById('modeJobBtn').classList.toggle('active', mode === 'jobs');
  document.getElementById('modeSprintBtn').classList.toggle('active', mode === 'sprint');
  document.getElementById('modeRoutineBtn').classList.toggle('active', mode === 'routine');
  document.getElementById('modeAllWorkBtn').classList.toggle('active', mode === 'allwork');
  document.getElementById('modeServicesBtn').classList.toggle('active', mode === 'services');
  document.getElementById('modeAccessBtn').classList.toggle('active', mode === 'access');
  document.getElementById('modeMaintenanceBtn').classList.toggle('active', mode === 'maintenance');
  document.getElementById('modeHealthBtn').classList.toggle('active', mode === 'health');
  document.getElementById('modeActivityBtn').classList.toggle('active', mode === 'activity');
  document.getElementById('modeAgentsBtn').classList.toggle('active', mode === 'agents');
  document.getElementById('modeVerdictsBtn').classList.toggle('active', mode === 'verdicts');
  document.getElementById('modeScoreboardBtn').classList.toggle('active', mode === 'scoreboard');
  document.getElementById('jobsMode').classList.toggle('hidden', mode !== 'jobs');
  document.getElementById('sprintMode').classList.toggle('hidden', mode !== 'sprint');
  document.getElementById('routineMode').classList.toggle('hidden', mode !== 'routine');
  document.getElementById('allWorkMode').classList.toggle('hidden', mode !== 'allwork');
  document.getElementById('servicesMode').classList.toggle('hidden', mode !== 'services');
  document.getElementById('accessMode').classList.toggle('hidden', mode !== 'access');
  document.getElementById('maintenanceMode').classList.toggle('hidden', mode !== 'maintenance');
  document.getElementById('healthMode').classList.toggle('hidden', mode !== 'health');
  document.getElementById('activityMode').classList.toggle('hidden', mode !== 'activity');
  document.getElementById('agentsMode').classList.toggle('hidden', mode !== 'agents');
  document.getElementById('verdictsMode').classList.toggle('hidden', mode !== 'verdicts');
  document.getElementById('scoreboardMode').classList.toggle('hidden', mode !== 'scoreboard');
  document.getElementById('navBack').style.display = 'none';
  if (mode === 'jobs') {
    document.getElementById('headerStats').style.display = '';
    if (dashboardData) renderDashboard(); else loadDashboard();
  } else if (mode === 'sprint') {
    document.getElementById('headerStats').style.display = 'none';
    renderSprintClientBar();
  } else if (mode === 'routine') {
    document.getElementById('headerStats').style.display = 'none';
    loadRoutine();
  } else if (mode === 'allwork') {
    document.getElementById('headerStats').style.display = 'none';
    loadAllWork();
  } else if (mode === 'services') {
    document.getElementById('headerStats').style.display = 'none';
    loadServices();
  } else if (mode === 'access') {
    document.getElementById('headerStats').style.display = 'none';
    loadAccessBoard();
  } else if (mode === 'maintenance') {
    document.getElementById('headerStats').style.display = 'none';
    loadMaintenance();
  } else if (mode === 'health') {
    document.getElementById('headerStats').style.display = 'none';
    loadClientHealth();
  } else if (mode === 'activity') {
    document.getElementById('headerStats').style.display = 'none';
    loadActivityFeed();
  } else if (mode === 'agents') {
    document.getElementById('headerStats').style.display = 'none';
    loadAgentsFeed();
  } else if (mode === 'verdicts') {
    document.getElementById('headerStats').style.display = 'none';
    loadVerdicts();
  } else if (mode === 'scoreboard') {
    document.getElementById('headerStats').style.display = 'none';
    loadScoreboard();
  }
}

// \u2500\u2500 All Work \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

// ── Routine board ──────────────────────────────────────────────────────────
var routineData = null;
var ROUTINE_SHORT = {'rt-seo':'SEO','rt-social':'Social','rt-cro':'CRO','rt-ads':'Ads','rt-daily':'Daily','rt-weekly':'Weekly','rt-weeklyemail':'W-Email','rt-monthly-report':'Report','rt-rediagnose':'Re-Dx'};

async function loadRoutine() {
  document.getElementById('routineContent').innerHTML = '<div class="loading">Loading routine board...</div>';
  var res = await fetch(API + '/api/routine/board');
  if (res.status === 401) { showLoginScreen(); return; }
  routineData = await res.json();
  renderRoutine();
}

function rtRelative(iso) {
  if (!iso) return 'never';
  var d = new Date(iso.replace(' ', 'T') + 'Z');
  var days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return days + 'd ago';
}

function renderRoutine() {
  var d = routineData;
  if (!d || !d.templates) { document.getElementById('routineContent').innerHTML = '<div class="loading">No data.</div>'; return; }
  var cadLabel = {daily:'Daily', weekly:'Weekly', monthly:'Monthly', '45day':'45-Day'};
  // Pulse strip
  var pulse = '<div class="rt-pulse">';
  var order = ['daily','weekly','monthly','45day'];
  for (var pi=0; pi<order.length; pi++) {
    var cad = order[pi]; var p = d.pulse[cad] || {total:0,done:0,overdue:0};
    var pct = p.total ? Math.round(p.done / p.total * 100) : 0;
    var behind = (p.overdue||0);
    pulse += '<div class="rt-pulse-card">'
      + '<div class="rt-pulse-top"><span class="rt-pulse-label">' + cadLabel[cad] + '</span>'
      + (behind ? '<span class="rt-pulse-behind">' + behind + ' overdue</span>' : '<span class="rt-pulse-ok">on track</span>') + '</div>'
      + '<div class="rt-pulse-count">' + p.done + '<span>/' + p.total + ' done</span></div>'
      + '<div class="rt-pulse-bar"><div class="rt-pulse-fill" style="width:' + pct + '%"></div></div>'
      + '</div>';
  }
  pulse += '</div>';
  // Toolbar
  var avail = d.availableClients || [];
  var addCtl = '';
  if (avail.length) {
    addCtl = '<select id="rtAddSelect" class="rt-add-select" onchange="addClientToRoutine(this.value)"><option value="">+ Add client to routine\\u2026</option>';
    for (var ai=0; ai<avail.length; ai++) addCtl += '<option value="' + avail[ai].id + '">' + esc(avail[ai].name) + '</option>';
    addCtl += '</select>';
  }
  var bar = '<div class="rt-toolbar">'
    + '<div class="rt-title">Client Operating Routine <span class="rt-sub">' + d.clients.length + ' on routine &middot; ' + d.templates.length + ' tracks &middot; ' + d.today + '</span></div>'
    + '<div class="rt-toolbar-actions">' + addCtl
    + '<button class="rt-gen-all" onclick="generateRoutine(null,this)">&#8635; Generate all due</button>'
    + '</div></div>';
  // Coverage gaps: paying clients the Routine is not covering, and missed cycles.
  var unc = d.uncovered || [];
  if (unc.length) {
    bar += '<div class="rt-gap"><div class="rt-gap-head"><b>' + unc.length + ' client' + (unc.length===1?'':'s') + ' with a service on but not on the Routine</b>'
      + '<span> &middot; they get no recurring report, audit or check tasks until added</span></div><div class="rt-gap-list">';
    for (var ui=0; ui<unc.length; ui++) {
      bar += '<button class="rt-gap-item" title="' + esc(unc[ui].services || '') + '" onclick="addClientToRoutine(\\'' + unc[ui].id + '\\')">+ ' + esc(unc[ui].name) + '</button>';
    }
    bar += '</div></div>';
  }
  if (d.missedTotal) {
    bar += '<div class="rt-gap rt-gap-missed"><b>' + d.missedTotal + ' missed cycle' + (d.missedTotal===1?'':'s') + ' in the last 90 days</b>'
      + '<span> &middot; red numbers in the grid show which client and track. A cycle is missed when it closes with steps not done.</span></div>';
  }
  // Matrix
  var t = '<div class="rt-board-wrap"><table class="rt-board"><thead><tr><th class="rt-csticky">Client</th>';
  for (var ti=0; ti<d.templates.length; ti++) {
    var tm = d.templates[ti];
    t += '<th title="' + esc(tm.name) + '"><div class="rt-colname">' + (ROUTINE_SHORT[tm.id] || esc(tm.name)) + '</div><div class="rt-colcad">' + (cadLabel[tm.cadence]||tm.cadence) + '</div></th>';
  }
  t += '</tr></thead><tbody>';
  for (var ci=0; ci<d.clients.length; ci++) {
    var c = d.clients[ci];
    t += '<tr' + (c.firm ? ' class="rt-firm"' : '') + '><td class="rt-csticky"><div class="rt-cname">' + esc(c.name) + (c.firm ? ' <span class="rt-firm-tag">firm-wide chores</span>' : '') + '</div>'
      + '<div class="rt-cmeta"><button class="rt-gen" title="Generate this client\\'s cycle" onclick="generateRoutine(\\'' + c.id + '\\',this)">&#8635;</button>'
      + '<button class="rt-remove" title="Remove from routine" onclick="removeClientFromRoutine(\\'' + c.id + '\\',\\'' + esc(c.name).split("\\'").join("") + '\\')">&times;</button>'
      + '<span class="rt-last">gen ' + rtRelative(d.lastGenerated[c.id]) + '</span></div></td>';
    for (var ki=0; ki<d.templates.length; ki++) {
      var tmid = d.templates[ki].id;
      var cell = (d.cells[c.id] && d.cells[c.id][tmid]) || {status:'na'};
      t += renderRoutineCell(c.id, tmid, cell);
    }
    t += '</tr>';
  }
  t += '</tbody></table></div>';
  var legend = '<div class="rt-legend">'
    + '<span><i class="rt-dot done"></i>Done</span>'
    + '<span><i class="rt-dot partial"></i>In progress</span>'
    + '<span><i class="rt-dot pending"></i>Not started</span>'
    + '<span><i class="rt-dot overdue"></i>Overdue</span>'
    + '<span><i class="rt-dot none"></i>Not generated</span>'
    + '<span><i class="rt-dot na"></i>N/A (no service)</span>'
    + '</div>';
  document.getElementById('routineContent').innerHTML = pulse + bar + t + legend;
}

function renderRoutineCell(clientId, tmid, cell) {
  var miss = cell.missed ? '<span class="rt-missed" title="' + cell.missed + ' missed cycle' + (cell.missed===1?'':'s') + ' in 90 days, last ' + esc(String(cell.missed_last || '').slice(0,10)) + '">' + cell.missed + '</span>' : '';
  if (!cell.applicable) return '<td class="rt-cell"><span class="rt-pill na">&mdash;</span>' + miss + '</td>';
  if (cell.status === 'none') return '<td class="rt-cell"><span class="rt-pill none" title="Not generated this cycle">&middot;</span>' + miss + '</td>';
  var label = (cell.status === 'done') ? '&#10003; ' + cell.done + '/' + cell.total : cell.done + '/' + cell.total;
  var click = cell.job_id ? ' onclick="openRoutineDrawer(\\'' + cell.job_id + '\\')"' : '';
  return '<td class="rt-cell"><span class="rt-pill ' + cell.status + '"' + click + '>' + label + '</span>' + miss + '</td>';
}

async function generateRoutine(clientId, btn) {
  if (btn) { btn.disabled = true; btn.classList.add('rt-spin'); }
  var body = clientId ? JSON.stringify({client_id: clientId}) : '{}';
  var res = await fetch(API + '/api/routine/generate', {method:'POST', headers:{'Content-Type':'application/json'}, body: body});
  var j = await res.json().catch(function(){ return {}; });
  showSnackbar(j.created != null ? (j.created + ' cycle' + (j.created===1?'':'s') + ' generated') : 'Generated');
  await loadRoutine();
}

async function addClientToRoutine(clientId) {
  if (!clientId) return;
  await fetch(API + '/api/routine/client/' + clientId + '/toggle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on_routine: 1 }) });
  showSnackbar('Added to routine');
  await loadRoutine();
}

async function removeClientFromRoutine(clientId, name) {
  if (!clientId) return;
  if (!confirm('Remove ' + (name || 'this client') + ' from the operating routine?\\n\\nThey stop getting new routine cycles. Existing jobs stay. Reversible.')) return;
  await fetch(API + '/api/routine/client/' + clientId + '/toggle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on_routine: 0 }) });
  showSnackbar('Removed from routine');
  await loadRoutine();
}

async function openRoutineDrawer(jobId) {
  var drawer = document.getElementById('routineDrawer');
  var inner = document.getElementById('routineDrawerInner');
  inner.innerHTML = '<div class="loading">Loading...</div>';
  drawer.classList.remove('hidden');
  var res = await fetch(API + '/api/routine/job/' + jobId + '/tasks');
  var j = await res.json();
  var job = j.job || {}; var tasks = j.tasks || [];
  var doneN = tasks.filter(function(x){ return x.status === 'Complete'; }).length;
  var h = '<div class="rt-drawer-head"><div><div class="rt-drawer-title">' + esc(job.name || 'Routine') + '</div>'
    + '<div class="rt-drawer-sub">' + esc(job.client_name || '') + ' &middot; ' + doneN + '/' + tasks.length + ' done</div></div>'
    + '<button class="rt-drawer-close" onclick="closeRoutineDrawer()">&times;</button></div><div class="rt-tasklist">';
  for (var i=0; i<tasks.length; i++) {
    var tk = tasks[i]; var done = tk.status === 'Complete';
    h += '<label class="rt-task' + (done?' done':'') + '"><input type="checkbox" ' + (done?'checked':'') + ' onchange="toggleRoutineTask(\\'' + tk.id + '\\', this.checked)">'
      + '<span class="rt-task-notes">' + esc(tk.notes) + toolChip(tk.tool_key) + '</span>'
      + (tk.assigned_to ? '<span class="rt-task-who">' + esc(tk.assigned_to) + '</span>' : '') + '</label>';
  }
  h += '</div>';
  inner.innerHTML = h;
}

function closeRoutineDrawer() {
  document.getElementById('routineDrawer').classList.add('hidden');
  loadRoutine();
}

async function toggleRoutineTask(taskId, checked) {
  var ep = checked ? '/api/tasks/' + taskId + '/complete' : '/api/tasks/' + taskId + '/reopen';
  await fetch(API + ep, {method:'POST'});
}

var allWorkData = null;
var allWorkTab = 'jobs';
var awSelected = {};

async function loadAllWork() {
  document.getElementById('allworkContent').innerHTML = '<div class="loading">Loading...</div>';
  var res = await fetch(API + '/api/allwork');
  if (res.status === 401) { showLoginScreen(); return; }
  allWorkData = await res.json();
  if (!teamMembers.length) {
    var tr = await fetch(API + '/api/team');
    if (tr.ok) teamMembers = await tr.json();
  }
  renderAllWork();
}

function switchAllWorkTab(tab) {
  allWorkTab = tab;
  awSelected = {};
  renderAllWork();
}

function renderAllWork() {
  var d = allWorkData;
  if (!d) return;
  var today = new Date(); today.setHours(0,0,0,0);
  var soon = new Date(today); soon.setDate(today.getDate() + 3);

  var openTasks = d.tasks.length;
  var totalJobs = d.jobs.length;

  var html = '<div class="allwork-count-bar">';
  html += '<div class="allwork-count-item"><div class="allwork-count">' + totalJobs + '</div><div class="allwork-count-label">Active Jobs</div></div>';
  html += '<div class="allwork-count-item"><div class="allwork-count">' + openTasks + '</div><div class="allwork-count-label">Open Tasks</div></div>';
  html += '</div>';

  html += '<div class="allwork-subtabs">';
  html += '<button class="allwork-subtab' + (allWorkTab === 'jobs' ? ' active' : '') + '" data-action="allwork-tab" data-val="jobs">Jobs (' + totalJobs + ')</button>';
  html += '<button class="allwork-subtab' + (allWorkTab === 'tasks' ? ' active' : '') + '" data-action="allwork-tab" data-val="tasks">Open Tasks (' + openTasks + ')</button>';
  var staleTasks = d.tasks.filter(function(t) { return t.stale_days > 0; });
  if (staleTasks.length || allWorkTab === 'stale') {
    html += '<button class="allwork-subtab' + (allWorkTab === 'stale' ? ' active' : '') + '" data-action="allwork-tab" data-val="stale">Decide (' + staleTasks.length + ')</button>';
  }
  var blockedTasks = d.tasks.filter(function(t) { return !!t.blocked_by; });
  if (blockedTasks.length || allWorkTab === 'blocked') {
    html += '<button class="allwork-subtab' + (allWorkTab === 'blocked' ? ' active' : '') + '" data-action="allwork-tab" data-val="blocked">Blocked (' + blockedTasks.length + ')</button>';
  }
  html += '</div>';

  if (allWorkTab === 'jobs') {
    if (!d.jobs.length) {
      html += '<div class="allwork-empty">No active jobs across any client.</div>';
    } else {
      html += awBulkBar('job');
      html += '<table class="allwork-table"><thead><tr>';
      html += '<th style="width:28px"><input type="checkbox" class="aw-check" data-action="aw-sel-all" data-val="job" title="Select all"></th>';
      html += '<th>Client</th><th>Job</th><th>Open/Total</th><th>Assigned</th><th>Due</th><th></th>';
      html += '</tr></thead><tbody>';
      for (var i = 0; i < d.jobs.length; i++) {
        var j = d.jobs[i];
        var jDueClass = 'ok', jDueLabel = j.due_date ? formatDate(j.due_date) : '\u2014';
        if (j.due_date) {
          var jDue = new Date(j.due_date + 'T00:00:00');
          if (jDue < today) { jDueClass = 'overdue'; jDueLabel = '\u26A0 ' + formatDate(j.due_date); }
          else if (jDue <= soon) { jDueClass = 'soon'; }
        }
        html += '<tr id="allwork-job-row-' + j.id + '">';
        html += '<td><input type="checkbox" class="aw-check" data-action="aw-sel" data-val="job" data-id="' + j.id + '"' + (awSelected['job:' + j.id] ? ' checked' : '') + '></td>';
        html += '<td><a class="allwork-client-link" data-action="allwork-goto-client" data-id="' + esc(j.client_id) + '">' + esc(j.client_name) + '</a></td>';
        html += '<td>' + esc(j.name) + '</td>';
        html += '<td><span class="allwork-progress-text">' + j.open_tasks + ' / ' + j.total_tasks + '</span></td>';
        html += '<td id="allwork-job-assign-' + j.id + '" class="allwork-editable-cell" data-action="allwork-job-edit" data-id="' + j.id + '" title="Click to edit"><span class="allwork-assignee">' + esc(j.assigned_to || '\u2014') + '</span></td>';
        html += '<td id="allwork-job-due-' + j.id + '" class="allwork-editable-cell" data-action="allwork-job-edit" data-id="' + j.id + '" title="Click to edit"><span class="allwork-due ' + jDueClass + '">' + esc(jDueLabel) + '</span></td>';
        html += '<td id="allwork-job-btns-' + j.id + '" style="white-space:nowrap">';
        html += '<button class="job-complete-btn" data-action="allwork-job-complete" data-id="' + j.id + '" style="font-size:11px;padding:3px 8px">Complete</button>';
        html += '</td>';
        html += '</tr>';
      }
      html += '</tbody></table>';
    }
  } else if (allWorkTab === 'stale') {
    if (!staleTasks.length) {
      html += '<div class="allwork-empty">Nothing stuck. Every open task has moved in the last 14 days.</div>';
    } else {
      staleTasks = staleTasks.slice().sort(function(a, b) { return b.stale_days - a.stale_days; });
      html += '<div class="allwork-stale-note">Open 14+ days with no movement. Do it today, cut it smaller, or kill it.</div>';
      html += '<table class="allwork-table"><thead><tr>';
      html += '<th>Client</th><th>Task</th><th>Decide</th><th>Job</th>';
      html += '</tr></thead><tbody>';
      for (var s = 0; s < staleTasks.length; s++) {
        var st = staleTasks[s];
        html += '<tr id="allwork-stale-row-' + st.id + '">';
        html += '<td><a class="allwork-client-link" data-action="allwork-goto-client" data-id="' + esc(st.client_id) + '">' + esc(st.client_name) + '</a></td>';
        html += '<td>' + esc(st.name) + ' <span class="allwork-stale">' + st.stale_days + 'd</span></td>';
        html += '<td style="white-space:nowrap">';
        html += '<button class="decide-btn" data-action="stale-today" data-id="' + st.id + '">Do today</button> ';
        html += '<button class="decide-btn" data-action="stale-shrink" data-id="' + st.id + '">Shrink</button> ';
        html += '<button class="decide-btn kill" data-action="stale-kill" data-id="' + st.id + '">Kill</button>';
        html += '</td>';
        html += '<td>' + esc(st.job_name) + '</td>';
        html += '</tr>';
      }
      html += '</tbody></table>';
    }
  } else if (allWorkTab === 'blocked') {
    if (!blockedTasks.length) {
      html += '<div class="allwork-empty">Nothing blocked. No open task is waiting on anyone.</div>';
    } else {
      blockedTasks = blockedTasks.slice().sort(function(a, b) { return blockedDays(b) - blockedDays(a); });
      html += '<div class="allwork-stale-note">Open tasks waiting on someone. Chase the oldest first, or unblock once it lands.</div>';
      html += '<table class="allwork-table"><thead><tr>';
      html += '<th>Client</th><th>Task</th><th>Waiting on</th><th>Days</th><th>Assigned</th><th></th>';
      html += '</tr></thead><tbody>';
      for (var b = 0; b < blockedTasks.length; b++) {
        var bt = blockedTasks[b];
        html += '<tr>';
        html += '<td><a class="allwork-client-link" data-action="allwork-goto-client" data-id="' + esc(bt.client_id) + '">' + esc(bt.client_name) + '</a></td>';
        html += '<td>' + esc(bt.name) + '</td>';
        html += '<td><strong>' + esc(bt.blocked_by) + '</strong>' + (bt.blocked_reason ? ' · ' + esc(bt.blocked_reason) : '') + '</td>';
        html += '<td><span class="allwork-stale">' + blockedDays(bt) + 'd</span></td>';
        html += '<td><span class="allwork-assignee">' + esc(bt.assigned_to || '—') + '</span></td>';
        html += '<td><button class="decide-btn" data-action="task-unblock" data-id="' + bt.id + '">Unblock</button></td>';
        html += '</tr>';
      }
      html += '</tbody></table>';
    }
  } else {
    if (!d.tasks.length) {
      html += '<div class="allwork-empty">No open tasks \u2014 all caught up!</div>';
    } else {
      html += awBulkBar('task');
      html += '<table class="allwork-table"><thead><tr>';
      html += '<th style="width:28px"><input type="checkbox" class="aw-check" data-action="aw-sel-all" data-val="task" title="Select all"></th>';
      html += '<th>Client</th><th>Job</th><th>Task</th><th>Assignee</th><th>Due</th>';
      html += '</tr></thead><tbody>';
      for (var k = 0; k < d.tasks.length; k++) {
        var t = d.tasks[k];
        var dueClass = 'ok', dueLabel = t.due_date ? formatDate(t.due_date) : '\u2014';
        if (t.due_date) {
          var due = new Date(t.due_date + 'T00:00:00');
          if (due < today) { dueClass = 'overdue'; dueLabel = '\u26A0 ' + formatDate(t.due_date); }
          else if (due <= soon) { dueClass = 'soon'; }
        }
        html += '<tr id="allwork-task-row-' + t.id + '">';
        html += '<td><input type="checkbox" class="aw-check" data-action="aw-sel" data-val="task" data-id="' + t.id + '"' + (awSelected['task:' + t.id] ? ' checked' : '') + '></td>';
        html += '<td><a class="allwork-client-link" data-action="allwork-goto-client" data-id="' + esc(t.client_id) + '">' + esc(t.client_name) + '</a></td>';
        html += '<td>' + esc(t.job_name) + '</td>';
        html += '<td>' + esc(t.name) + (t.stale_days > 0 ? ' <span class="allwork-stale" data-action="allwork-tab" data-val="stale" title="Untouched ' + t.stale_days + ' days. Decide or kill.">' + t.stale_days + 'd</span>' : '') + ' ' + blockedChip(t) + blockBtn(t, 'allwork-task-row-' + t.id) + '</td>';
        html += '<td><span class="allwork-assignee">' + esc(t.assigned_to || '\u2014') + '</span></td>';
        html += '<td><span class="allwork-due ' + dueClass + '">' + esc(dueLabel) + '</span></td>';
        html += '</tr>';
      }
      html += '</tbody></table>';
    }
  }

  document.getElementById('allworkContent').innerHTML = html;
}

function openAllWorkJobEdit(el) {
  var jobId = el.getAttribute('data-id');
  var assignCell = document.getElementById('allwork-job-assign-' + jobId);
  if (!assignCell) return;
  // Already in edit mode \u2014 don't re-open
  if (assignCell.querySelector('select')) return;
  var jobData = allWorkData ? (allWorkData.jobs || []).find(function(j) { return j.id === jobId; }) : null;
  var currentAssign = jobData ? (jobData.assigned_to || '') : '';
  var currentDue = jobData ? (jobData.due_date || '') : '';
  var dueCell = document.getElementById('allwork-job-due-' + jobId);
  var btnsCell = document.getElementById('allwork-job-btns-' + jobId);
  var inputStyle = 'font-size:12px;padding:3px 6px;background:var(--surface2);border:1px solid var(--border);color:var(--text);border-radius:4px';
  assignCell.innerHTML = '<select id="awJobAssign-' + jobId + '" style="' + inputStyle + '"><option value="">Unassigned</option>' + teamOptionsSelected(currentAssign) + '</select>';
  dueCell.innerHTML = '<input type="date" id="awJobDue-' + jobId + '" value="' + currentDue + '" style="' + inputStyle + '">';
  btnsCell.innerHTML = '<button class="save-btn" data-action="allwork-job-save" data-id="' + jobId + '" style="font-size:11px;padding:3px 8px">Save</button> <button class="cancel-edit-btn" data-action="allwork-job-cancel" style="font-size:11px;padding:3px 8px">Cancel</button>';
}

async function saveAllWorkJobEdit(jobId) {
  var assign = document.getElementById('awJobAssign-' + jobId);
  var due = document.getElementById('awJobDue-' + jobId);
  var jobData = allWorkData ? (allWorkData.jobs || []).find(function(j) { return j.id === jobId; }) : null;
  var name = jobData ? (jobData.name || '') : '';
  var res = await fetch(API + '/api/jobs/' + jobId, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name, assigned_to: assign ? assign.value : '', due_date: due ? due.value : '' })
  });
  if (!res.ok) { alert('Save failed \u2014 please try again'); return; }
  await loadAllWork();
}

function staleTaskById(taskId) {
  return allWorkData ? (allWorkData.tasks || []).find(function(t) { return t.id === taskId; }) : null;
}

function localToday() {
  var n = new Date();
  return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
}

async function putStaleTask(t, notes, dueDate) {
  var res = await fetch(API + '/api/tasks/' + t.id, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes: notes, assigned_to: t.assigned_to || '', due_date: dueDate })
  });
  if (!res.ok) { alert('Save failed — please try again'); return; }
  await loadAllWork();
}

async function staleDoToday(taskId) {
  var t = staleTaskById(taskId);
  if (!t) return;
  await putStaleTask(t, t.name || '', localToday());
}

async function staleShrink(taskId) {
  var t = staleTaskById(taskId);
  if (!t) return;
  var smaller = prompt('Cut it to a first step you can start today:', t.name || '');
  if (smaller === null) return;
  smaller = smaller.trim();
  if (!smaller) return;
  await putStaleTask(t, smaller, t.due_date || '');
}

async function staleKill(taskId) {
  var t = staleTaskById(taskId);
  if (!t) return;
  if (!confirm('Kill this task? It is deleted, not completed.\\n\\n' + (t.client_name || '') + ': ' + (t.name || ''))) return;
  var res = await fetch(API + '/api/tasks/' + taskId, { method: 'DELETE' });
  if (!res.ok) { alert('Delete failed — please try again'); return; }
  await loadAllWork();
}

function awSelectedIds(kind) {
  var out = [];
  for (var key in awSelected) {
    if (awSelected[key] && key.indexOf(kind + ':') === 0) out.push(key.slice(kind.length + 1));
  }
  return out;
}

function awBulkBar(kind) {
  var n = awSelectedIds(kind).length;
  var label = kind === 'job' ? 'job' : 'task';
  return '<div class="aw-bulk-bar' + (n ? '' : ' hidden') + '" id="awBulkBar">' +
    '<span class="aw-bulk-count" id="awBulkCount">' + n + ' ' + label + (n === 1 ? '' : 's') + ' selected</span>' +
    '<button class="job-complete-btn" data-action="aw-bulk-complete" data-val="' + kind + '">Mark complete</button>' +
    '<button class="cancel-edit-btn" data-action="aw-bulk-clear">Clear</button>' +
    '</div>';
}

function awRefreshBulkBar(kind) {
  var bar = document.getElementById('awBulkBar');
  if (!bar) return;
  var n = awSelectedIds(kind).length;
  bar.classList.toggle('hidden', n === 0);
  document.getElementById('awBulkCount').textContent = n + ' ' + kind + (n === 1 ? '' : 's') + ' selected';
  var boxes = document.querySelectorAll('.aw-check[data-action="aw-sel"][data-val="' + kind + '"]');
  var all = document.querySelector('.aw-check[data-action="aw-sel-all"][data-val="' + kind + '"]');
  if (all) {
    all.checked = boxes.length > 0 && n === boxes.length;
    all.indeterminate = n > 0 && n < boxes.length;
  }
}

function awToggleOne(el) {
  var kind = el.getAttribute('data-val');
  awSelected[kind + ':' + el.getAttribute('data-id')] = el.checked;
  awRefreshBulkBar(kind);
}

function awToggleAll(el) {
  var kind = el.getAttribute('data-val');
  var boxes = document.querySelectorAll('.aw-check[data-action="aw-sel"][data-val="' + kind + '"]');
  for (var i = 0; i < boxes.length; i++) {
    boxes[i].checked = el.checked;
    awSelected[kind + ':' + boxes[i].getAttribute('data-id')] = el.checked;
  }
  awRefreshBulkBar(kind);
}

async function awBulkComplete(kind, btn) {
  var ids = awSelectedIds(kind);
  if (!ids.length) return;
  if (!confirm('Mark ' + ids.length + ' ' + kind + (ids.length === 1 ? '' : 's') + ' complete?')) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Completing...'; }
  var base = kind === 'job' ? '/api/jobs/' : '/api/tasks/';
  var failed = 0;
  for (var i = 0; i < ids.length; i += 5) {
    var chunk = ids.slice(i, i + 5);
    var results = await Promise.all(chunk.map(function(id) {
      return fetch(API + base + id + '/complete', { method: 'POST' })
        .then(function(r) { return r.ok; })
        .catch(function() { return false; });
    }));
    for (var r = 0; r < results.length; r++) { if (!results[r]) failed++; }
  }
  awSelected = {};
  if (failed) alert(failed + ' of ' + ids.length + ' did not save. They are still open, try those again.');
  await loadAllWork();
}

async function completeAllWorkJob(jobId) {
  await fetch(API + '/api/jobs/' + jobId + '/complete', { method: 'POST' });
  loadAllWork();
}

// \u2500\u2500 Dashboard \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

async function loadDashboard() {
  document.getElementById('clientGrid').innerHTML = '<div class="loading">Loading...</div>';
  var res = await fetch(API + '/api/dashboard');
  if (res.status === 401) { showLoginScreen(); return; }
  dashboardData = await res.json();
  // Load team members for dropdowns
  var tr = await fetch(API + '/api/team');
  if (tr.ok) teamMembers = await tr.json();
  renderDashboard();
  loadIntakeSection();
  // Handle Gmail OAuth return params
  var searchParams = new URLSearchParams(window.location.search);
  if (searchParams.get('gmail_connected')) {
    history.replaceState(null, '', '/');
    setTimeout(loadIntakeSection, 500);
  } else if (searchParams.get('gmail_error')) {
    history.replaceState(null, '', '/');
    alert('Gmail connection failed: ' + searchParams.get('gmail_error'));
  }
}

function renderDashboard() {
  var d = dashboardData;
  var clients = d.clients, stats = d.stats, team = d.team, briefing = d.briefing;
  // Briefing banner
  var bb = document.getElementById('briefingBanner');
  if (briefing && (briefing.overdue > 0 || briefing.due_today > 0 || briefing.stale > 0 || briefing.blocked > 0)) {
    var parts = [];
    if (briefing.overdue > 0) parts.push('<strong>' + briefing.overdue + ' overdue</strong>');
    if (briefing.due_today > 0) parts.push('<strong>' + briefing.due_today + ' due today</strong>');
    var staleLink = briefing.stale > 0 ? ' <a class="briefing-stale" data-action="goto-stale">' + briefing.stale + ' stuck 14+ days \u2014 decide or kill</a>' : '';
    var blockedLink = briefing.blocked > 0 ? ' <a class="briefing-blocked" data-action="goto-blocked">' + briefing.blocked + ' blocked \u2014 waiting on someone</a>' : '';
    bb.innerHTML = '<div class="briefing-banner"><span>&#9888; ' + (parts.length ? parts.join(', ') + ' \u2014 check client cards below' : '') + staleLink + blockedLink + '</span><button class="briefing-dismiss" data-action="dismiss-briefing" title="Dismiss">&times;</button></div>';
  } else if (briefing) {
    bb.innerHTML = '<div class="briefing-clear"><span>&#10003; All clear \u2014 no overdue or due-today tasks</span><button class="briefing-dismiss" data-action="dismiss-briefing" title="Dismiss">&times;</button></div>';
  }
  // Header stats
  document.getElementById('headerStats').innerHTML = '<div><span class="sv">' + stats.active_clients + '</span> clients</div><div><span class="sv">' + stats.active_jobs + '</span> jobs</div><div><span class="sv">' + stats.open_tasks + '</span> open</div>';
  // Stats row
  document.getElementById('statsRow').innerHTML =
    statCard('Active Clients', stats.active_clients, 'accent') +
    statCard('Active Jobs', stats.active_jobs, '') +
    statCard('Open Tasks', stats.open_tasks, 'amber') +
    statCard('Completed', stats.done_tasks, 'green');
  // Team row
  var teamHtml = '';
  for (var i = 0; i < team.length; i++) {
    var t = team[i];
    teamHtml += '<div class="team-card" data-action="load-team" data-val="' + encodeURIComponent(t.name) + '"><div class="team-avatar">' + t.name.charAt(0).toUpperCase() + '</div><div><div class="team-name">' + esc(t.name) + '</div><div class="team-tasks">' + t.assigned_tasks + ' tasks</div></div></div>';
  }
  document.getElementById('teamRow').innerHTML = teamHtml;
  // Gear panel member list
  var gml = document.getElementById('gearMemberList');
  if (gml) {
    var gmHtml = '';
    for (var i = 0; i < teamMembers.length; i++) {
      var m = teamMembers[i];
      gmHtml += '<div class="gear-member-row"><span class="gear-member-name">' + esc(m.name) + '</span><button class="remove-btn" data-action="team-remove" data-id="' + m.id + '">Remove</button></div>';
    }
    if (!teamMembers.length) gmHtml = '<div style="font-size:13px;color:var(--text-dim);padding:8px 0">No team members yet \u2014 add one below</div>';
    gml.innerHTML = gmHtml;
  }
  // Client grid with health scoring
  var active = clients.filter(function(c) { return c.active_jobs > 0 || c.open_tasks > 0 });
  var inactive = clients.filter(function(c) { return c.active_jobs === 0 && c.open_tasks === 0 });
  var grid = '';
  for (var i = 0; i < active.length; i++) grid += clientCard(active[i]);
  if (inactive.length) grid += '<div style="grid-column:1/-1;margin-top:24px;padding-top:20px;border-top:1px solid var(--border);display:flex;align-items:center;gap:10px"><span style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:1px;color:var(--text-muted)">No Active Work</span><span style="flex:1;height:1px;background:var(--border)"></span></div>';
  for (var i = 0; i < inactive.length; i++) grid += clientCard(inactive[i], true);
  document.getElementById('clientGrid').innerHTML = grid;
  // Show dashboard, hide detail
  document.getElementById('dashboard').classList.remove('hidden');
  document.getElementById('detail').classList.add('hidden');
  document.getElementById('teamDetail').classList.add('hidden');
  document.getElementById('navBack').style.display = 'none';
  currentClientId = null;
  currentTeamName = null;
}

function statCard(label, value, color) {
  return '<div class="stat-card"><div class="label">' + label + '</div><div class="value ' + color + '">' + value + '</div></div>';
}

function clientCard(c, inactive) {
  var health = '';
  if (c.overdue_tasks > 0) health = ' health-red';
  else if (c.soon_tasks > 0) health = ' health-amber';
  else if (c.active_jobs > 0) health = ' health-green';
  var inactiveStyle = inactive ? ' style="background:var(--surface2);box-shadow:none;opacity:0.75"' : '';
  return '<div class="client-card' + health + '"' + inactiveStyle + ' data-action="load-client" data-id="' + c.id + '"><div class="client-name">' + esc(c.name) + '</div><div class="client-meta"><span class="jobs">' + c.active_jobs + ' jobs</span><span class="open">' + c.open_tasks + ' open</span><span class="done">' + c.done_tasks + ' done</span></div></div>';
}

// \u2500\u2500 Client detail \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

async function loadClient(id) {
  currentClientId = id;
  currentTeamName = null;
  document.getElementById('detail').innerHTML = '<div class="loading">Loading...</div>';
  document.getElementById('detail').classList.remove('hidden');
  document.getElementById('dashboard').classList.add('hidden');
  document.getElementById('navBack').style.display = 'flex';
  var res = await fetch(API + '/api/clients/' + id);
  if (res.status === 401) { showLoginScreen(); return; }
  var data = await res.json();
  renderClientDetail(data);
}

function renderClientDetail(data) {
  var client = data.client, jobs = data.jobs, tasks = data.tasks;
  var today = new Date().toISOString().split('T')[0];
  var openCount = tasks.filter(function(t) { return t.status !== 'Complete' }).length;
  var html = '<div class="detail-header">';
  html += '<div><h2 id="clientNameDisplay">' + esc(client.name) + '</h2><div class="sub">' + jobs.length + ' jobs &middot; ' + openCount + ' open tasks</div></div>';
  html += '<div class="detail-header-actions">';
  html += '<button class="edit-btn" data-action="client-rename" data-id="' + client.id + '">&#9998; Rename</button>';
  html += '<button class="archive-btn" data-action="client-archive" data-id="' + client.id + '" data-val="' + client.active_jobs + '">Archive</button>';
  html += '</div></div>';
  // Client notes
  html += '<div class="client-notes-wrap">';
  html += '<div class="client-notes" id="clientNotes" contenteditable="true" aria-label="Client notes" data-client-id="' + client.id + '" data-placeholder="Add client context...">' + esc(client.notes || '') + '</div>';
  html += '<div class="notes-saved" id="notesSaved">Saved</div>';
  html += '<div class="notes-error" id="notesError">Save failed</div>';
  html += '</div>';
  // Google Ads Portal
  html += '<div id="portalSection" style="margin:16px 0 8px"></div>';
  // Active jobs
  var activeJobs = jobs.filter(function(j) { return j.status === 'Active'; });
  var completeJobs = jobs.filter(function(j) { return j.status === 'Complete'; });
  for (var i = 0; i < activeJobs.length; i++) {
    html += renderJobSection(activeJobs[i], tasks.filter(function(t) { return t.job_id === activeJobs[i].id; }), client.id, today, false);
  }
  // Add job with template pills
  html += renderAddJobForm(client.id);
  if (completeJobs.length) {
    html += '<div class="section-title" style="margin-top:24px">Completed Jobs</div>';
    for (var i = 0; i < completeJobs.length; i++) {
      html += renderJobSection(completeJobs[i], tasks.filter(function(t) { return t.job_id === completeJobs[i].id; }), client.id, today, true);
    }
  }
  html += '<div id="clientActivity" style="margin-top:8px"></div>';
  document.getElementById('detail').innerHTML = html;
  // Wire up notes save on blur
  var notesEl = document.getElementById('clientNotes');
  if (notesEl) {
    // Show placeholder behavior
    if (!notesEl.textContent.trim()) notesEl.style.color = 'var(--text-dim)';
    notesEl.addEventListener('focus', function() { this.style.color = ''; });
    notesEl.addEventListener('blur', function() {
      saveClientNotes(client.id, this.textContent);
      if (!this.textContent.trim()) this.style.color = 'var(--text-dim)';
    });
    notesEl.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.blur(); }
    });
  }
  // Load templates for add job form
  loadTemplatesForForm(client.id);
  // Load portal section
  loadPortalSection(client.id);
  // Load activity spine timeline
  loadClientActivity(client.id);
}

function renderJobSection(job, tasks, clientId, today, collapsed) {
  var isActive = job.status === 'Active';
  var dueClass = '';
  if (isActive && job.due_date) { dueClass = job.due_date < today ? 'overdue' : (daysDiff(today, job.due_date) <= 3 ? 'soon' : ''); }
  var btnHtml = isActive
    ? '<button class="job-complete-btn" data-action="job-complete" data-id="' + job.id + '">Complete</button>'
    : '<button class="job-complete-btn reopen" data-action="job-reopen" data-id="' + job.id + '">Reopen</button>';
  var html = '<div class="job-section" id="job-row-' + job.id + '"><div class="job-header' + (collapsed ? ' collapsed' : '') + '">';
  html += '<div class="job-title" data-action="toggle-tasks">' + esc(job.name) + ' <span style="color:var(--text-dim);font-weight:400;font-size:12px">' + job.open_tasks + '/' + job.total_tasks + '</span></div>';
  html += '<div class="job-actions">';
  var jaClass = 'job-assign-select' + (job.assigned_to ? ' has-assignee' : '');
  html += '<select class="' + jaClass + '" onchange="quickAssignJob(this, \\'' + job.id + '\\')">';
  html += '<option value="">Assign...</option>' + teamOptionsSelected(job.assigned_to || '');
  html += '</select>';
  if (job.due_date) html += '<span class="task-due ' + dueClass + '">' + formatDate(job.due_date) + '</span>';
  var hasNotes = job.notes && String(job.notes).trim();
  html += '<button class="job-notes-btn' + (hasNotes ? ' has-notes' : '') + '" data-action="job-notes" data-id="' + job.id + '" title="' + (hasNotes ? 'View / edit notes' : 'Add notes') + '">&#128221; Notes</button>';
  if (isActive) html += '<button class="task-edit-btn" data-action="job-edit" data-id="' + job.id + '" title="Edit job">&#9998;</button>';
  html += btnHtml + '<span class="job-badge ' + (isActive ? 'active' : 'complete') + '">' + job.status + '</span>';
  html += '</div></div>';
  html += '<div class="job-notes-panel hidden" id="jobNotes-' + job.id + '">';
  html += '<textarea class="job-notes-input" id="jobNotesInput-' + job.id + '" placeholder="What is this job? Scope, context, key details...">' + esc(job.notes || '') + '</textarea>';
  html += '<div class="job-notes-actions">';
  html += '<button class="job-notes-save" data-action="job-notes-save" data-id="' + job.id + '">Save</button>';
  html += '<button class="job-notes-cancel" data-action="job-notes-cancel" data-id="' + job.id + '">Cancel</button>';
  html += '<span class="job-notes-saved" id="jobNotesSaved-' + job.id + '">Saved</span>';
  html += '</div></div>';
  html += '<div class="task-list' + (collapsed ? ' hidden' : '') + '">';
  for (var i = 0; i < tasks.length; i++) {
    html += renderTaskItem(tasks[i], today);
  }
  html += '<div class="task-item" style="padding:6px 16px"><button class="add-btn" style="margin:0;padding:4px 12px;font-size:12px" data-action="toggle-add-task" data-id="' + job.id + '">+ task</button></div>';
  html += '<div id="addTaskForm-' + job.id + '" class="inline-form" style="padding:8px 16px">';
  html += '<input type="text" id="newTaskNotes-' + job.id + '" placeholder="Task description...">';
  html += '<select id="newTaskAssign-' + job.id + '"><option value="">Assign</option>' + teamOptionsSelected(job.assigned_to || '') + '</select>';
  html += '<input type="date" id="newTaskDue-' + job.id + '" style="width:140px">';
  html += '<button data-action="create-task" data-id="' + job.id + '" data-val="' + clientId + '">Add</button></div>';
  html += '</div></div>';
  return html;
}

function renderTaskItem(t, today) {
  var isDone = t.status === 'Complete';
  var dueClass = '';
  if (!isDone && t.due_date) { dueClass = t.due_date < today ? 'overdue' : (daysDiff(today, t.due_date) <= 3 ? 'soon' : ''); }
  var html = '<div class="task-item" id="task-row-' + t.id + '">';
  html += '<div class="task-check' + (isDone ? ' done' : '') + '" role="checkbox" aria-checked="' + (isDone ? 'true' : 'false') + '" tabindex="0" data-action="task-toggle" data-id="' + t.id + '" data-val="' + (isDone ? '0' : '1') + '"></div>';
  html += '<div class="task-notes' + (isDone ? ' completed' : '') + '">' + esc(t.notes || 'Untitled task') + toolChip(t.tool_key) + '</div>';
  if (t.assigned_to) html += '<span class="task-assignee">' + esc(t.assigned_to) + '</span>';
  if (t.due_date) html += '<span class="task-due ' + dueClass + '">' + formatDate(t.due_date) + '</span>';
  if (!isDone) html += blockedChip(t) + blockBtn(t, 'task-row-' + t.id);
  if (!isDone) {
    html += '<button class="task-edit-btn" data-action="task-edit" data-id="' + t.id + '" title="Edit">&#9998;</button>';
    html += '<button class="task-delete-btn" data-action="task-delete" data-id="' + t.id + '" data-val="' + (t.job_id || '') + '" title="Delete">&times;</button>';
  }
  html += '</div>';
  return html;
}

function renderAddJobForm(clientId) {
  var html = '<button class="add-btn" data-action="toggle-add-job" data-id="' + clientId + '">+ Add Job</button>';
  html += '<div id="addJobForm-' + clientId + '" class="inline-form" style="flex-direction:column;align-items:stretch">';
  html += '<div id="templatePills-' + clientId + '" class="template-pills" style="display:none"></div>';
  html += '<div id="templateHint-' + clientId + '" class="template-hint" style="display:none"></div>';
  html += '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">';
  html += '<input type="text" id="newJobName-' + clientId + '" placeholder="Job name..." style="flex:1;min-width:160px">';
  html += '<input type="hidden" id="newJobTemplate-' + clientId + '" value="">';
  html += '<select id="newJobAssign-' + clientId + '"><option value="">Assign...</option>' + teamOptions() + '</select>';
  html += '<input type="date" id="newJobDue-' + clientId + '" style="width:140px">';
  html += '<button data-action="create-job" data-id="' + clientId + '">Add</button></div>';
  html += '</div>';
  return html;
}

var _templates = [];

async function loadTemplatesForForm(clientId) {
  if (!_templates.length) {
    var res = await fetch(API + '/api/templates');
    if (res.ok) _templates = await res.json();
  }
  if (!_templates.length) return;
  var pillsEl = document.getElementById('templatePills-' + clientId);
  if (!pillsEl) return;
  var html = '';
  for (var i = 0; i < _templates.length; i++) {
    var t = _templates[i];
    html += '<button class="template-pill" data-action="select-template" data-id="' + clientId + '" data-val="' + t.id + '" data-name="' + esc(t.name) + '" data-count="' + t.tasks.length + '">' + esc(t.name) + '</button>';
  }
  pillsEl.innerHTML = html;
  pillsEl.style.display = 'flex';
}

function selectTemplate(clientId, templateId, templateName, taskCount) {
  document.getElementById('newJobTemplate-' + clientId).value = templateId;
  document.getElementById('newJobName-' + clientId).value = templateName;
  // Update pill selection
  var pills = document.querySelectorAll('#templatePills-' + clientId + ' .template-pill');
  for (var i = 0; i < pills.length; i++) {
    pills[i].classList.toggle('selected', pills[i].getAttribute('data-template-id') === templateId);
  }
  var hint = document.getElementById('templateHint-' + clientId);
  if (hint) { hint.textContent = taskCount + ' tasks will be added'; hint.style.display = 'block'; }
}

async function saveClientNotes(clientId, text) {
  var saved = document.getElementById('notesSaved');
  var errEl = document.getElementById('notesError');
  try {
    var res = await fetch(API + '/api/clients/' + clientId + '/notes', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: text })
    });
    if (res.ok) {
      if (saved) { saved.classList.add('show'); setTimeout(function() { saved.classList.remove('show'); }, 2000); }
    } else { throw new Error('save failed'); }
  } catch (e) {
    if (errEl) { errEl.classList.add('show'); setTimeout(function() { errEl.classList.remove('show'); }, 3000); }
  }
}

// \u2500\u2500 Task inline edit \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

function openTaskEdit(taskId) {
  var row = document.getElementById('task-row-' + taskId);
  if (!row) return;
  // Extract current values from DOM
  var notesEl = row.querySelector('.task-notes');
  var assignEl = row.querySelector('.task-assignee');
  var dueEl = row.querySelector('.task-due');
  var currentNotes = notesEl ? notesEl.textContent : '';
  var currentAssign = assignEl ? assignEl.textContent : '';
  var currentDue = '';
  if (dueEl) {
    // Reconstruct YYYY-MM-DD from MM/DD display
    var parts = dueEl.textContent.split('/');
    if (parts.length === 2) {
      var today = new Date();
      currentDue = today.getFullYear() + '-' + parts[0].padStart(2,'0') + '-' + parts[1].padStart(2,'0');
    }
  }
  var editHtml = '<div class="task-edit-row" id="task-edit-' + taskId + '">';
  editHtml += '<input class="task-edit-notes" type="text" id="editNotes-' + taskId + '" value="' + esc(currentNotes) + '" placeholder="Task description...">';
  editHtml += '<select id="editAssign-' + taskId + '"><option value="">Unassigned</option>' + teamOptionsSelected(currentAssign) + '</select>';
  editHtml += '<input type="date" id="editDue-' + taskId + '" value="' + currentDue + '">';
  editHtml += '<button class="save-btn" data-action="task-save" data-id="' + taskId + '">Save</button>';
  editHtml += '<button class="cancel-edit-btn" data-action="task-cancel-edit" data-id="' + taskId + '">Cancel</button>';
  editHtml += '</div>';
  row.insertAdjacentHTML('afterend', editHtml);
  row.classList.add('hidden');
  var inp = document.getElementById('editNotes-' + taskId);
  if (inp) { inp.focus(); inp.select(); }
  // Enter to save
  if (inp) inp.addEventListener('keydown', function(e) {
    if (e.key === 'Enter') { e.preventDefault(); saveTaskEdit(taskId); }
    if (e.key === 'Escape') { cancelTaskEdit(taskId); }
  });
}

async function saveTaskEdit(taskId) {
  var notes = document.getElementById('editNotes-' + taskId);
  var assign = document.getElementById('editAssign-' + taskId);
  var due = document.getElementById('editDue-' + taskId);
  if (!notes || !notes.value.trim()) return;
  await fetch(API + '/api/tasks/' + taskId, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes: notes.value.trim(), assigned_to: assign ? assign.value : '', due_date: due ? due.value : '' })
  });
  if (currentClientId) loadClient(currentClientId);
}

// ── Blocked by: who/what a task is waiting on ──
function blockedChip(t) {
  if (!t.blocked_by) return '';
  var tip = 'Waiting on ' + t.blocked_by + (t.blocked_reason ? ': ' + t.blocked_reason : '') + (t.blocked_at ? ' (since ' + formatDate(t.blocked_at) + ')' : '');
  return '<span class="task-blocked" title="' + esc(tip) + '">&#9208; ' + esc(t.blocked_by) + (t.blocked_reason ? ' · ' + esc(t.blocked_reason) : '') +
    '<span class="unblock-x" data-action="task-unblock" data-id="' + t.id + '" title="Unblock">&times;</span></span>';
}

function blockBtn(t, rowId) {
  if (t.blocked_by) return '';
  return '<button class="task-edit-btn" data-action="task-block" data-id="' + t.id + '" data-val="' + rowId + '" title="Mark blocked (waiting on someone)">&#9208;</button>';
}

function blockedDays(t) {
  if (!t.blocked_at) return 0;
  var today = new Date(); today.setHours(0,0,0,0);
  return Math.max(0, Math.round((today - new Date(t.blocked_at + 'T00:00:00')) / 86400000));
}

function openBlockEdit(taskId, rowId) {
  if (document.getElementById('block-edit-' + taskId)) return;
  var row = document.getElementById(rowId);
  if (!row) return;
  var opts = '<option>Client</option>';
  for (var i = 0; i < teamMembers.length; i++) opts += '<option>' + esc(teamMembers[i].name) + '</option>';
  var inner = '<input id="blockWho-' + taskId + '" list="blockWhoList-' + taskId + '" placeholder="Waiting on who? (Client, Aaron...)" style="width:210px">' +
    '<datalist id="blockWhoList-' + taskId + '">' + opts + '</datalist>' +
    '<input id="blockWhy-' + taskId + '" placeholder="On what? (e.g. GA4 access, photos)" style="flex:1;min-width:180px">' +
    '<button class="save-btn" data-action="task-block-save" data-id="' + taskId + '">Block</button>' +
    '<button class="cancel-edit-btn" data-action="task-block-cancel" data-id="' + taskId + '">Cancel</button>';
  var html = row.tagName === 'TR'
    ? '<tr id="block-edit-' + taskId + '"><td colspan="' + row.children.length + '" style="padding:0"><div class="block-edit-row">' + inner + '</div></td></tr>'
    : '<div class="block-edit-row" id="block-edit-' + taskId + '">' + inner + '</div>';
  row.insertAdjacentHTML('afterend', html);
  var who = document.getElementById('blockWho-' + taskId);
  var why = document.getElementById('blockWhy-' + taskId);
  if (who) who.focus();
  [who, why].forEach(function(inp) {
    if (inp) inp.addEventListener('keydown', function(e) {
      if (e.key === 'Enter') { e.preventDefault(); saveBlock(taskId); }
      if (e.key === 'Escape') { var be = document.getElementById('block-edit-' + taskId); if (be) be.remove(); }
    });
  });
}

async function saveBlock(taskId) {
  var who = document.getElementById('blockWho-' + taskId);
  var why = document.getElementById('blockWhy-' + taskId);
  if (!who || !who.value.trim()) { if (who) who.focus(); return; }
  var res = await fetch(API + '/api/tasks/' + taskId + '/block', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blocked_by: who.value.trim(), reason: why ? why.value.trim() : '' })
  });
  if (!res.ok) { alert('Block failed — please try again'); return; }
  await refreshAfterBlock();
}

async function unblockTask(taskId) {
  var res = await fetch(API + '/api/tasks/' + taskId + '/unblock', { method: 'POST' });
  if (!res.ok) { alert('Unblock failed — please try again'); return; }
  await refreshAfterBlock();
}

async function refreshAfterBlock() {
  if (currentMode === 'allwork') await loadAllWork();
  else if (currentClientId) await loadClient(currentClientId);
  else if (currentTeamName) await loadTeam(encodeURIComponent(currentTeamName));
}

function cancelTaskEdit(taskId) {
  var editRow = document.getElementById('task-edit-' + taskId);
  var taskRow = document.getElementById('task-row-' + taskId);
  if (editRow) editRow.remove();
  if (taskRow) taskRow.classList.remove('hidden');
}

// \u2500\u2500 Job inline edit \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

function openJobEdit(jobId) {
  var row = document.getElementById('job-row-' + jobId);
  if (!row) return;
  var header = row.querySelector('.job-header');
  if (!header) return;
  var titleEl = row.querySelector('.job-title');
  var assignEl = row.querySelector('.task-assignee');
  var dueEl = row.querySelector('.task-due');
  // Get job name (first text node of title, strip the task count span)
  var currentName = titleEl ? (titleEl.firstChild ? titleEl.firstChild.textContent.trim() : '') : '';
  var currentAssign = assignEl ? assignEl.textContent : '';
  var currentDue = '';
  if (dueEl) {
    var parts = dueEl.textContent.split('/');
    if (parts.length === 2) {
      var yr = new Date().getFullYear();
      currentDue = yr + '-' + parts[0].padStart(2,'0') + '-' + parts[1].padStart(2,'0');
    }
  }
  var editHtml = '<div class="task-edit-row" id="job-edit-' + jobId + '">';
  editHtml += '<input class="task-edit-notes" type="text" id="editJobName-' + jobId + '" value="' + esc(currentName) + '" placeholder="Job name...">';
  editHtml += '<select id="editJobAssign-' + jobId + '"><option value="">Unassigned</option>' + teamOptionsSelected(currentAssign) + '</select>';
  editHtml += '<input type="date" id="editJobDue-' + jobId + '" value="' + currentDue + '">';
  editHtml += '<button class="save-btn" data-action="job-save" data-id="' + jobId + '">Save</button>';
  editHtml += '<button class="cancel-edit-btn" data-action="job-cancel-edit" data-id="' + jobId + '">Cancel</button>';
  editHtml += '</div>';
  header.insertAdjacentHTML('afterend', editHtml);
  header.classList.add('hidden');
  var inp = document.getElementById('editJobName-' + jobId);
  if (inp) { inp.focus(); inp.select(); }
  if (inp) inp.addEventListener('keydown', function(e) {
    if (e.key === 'Enter') { e.preventDefault(); saveJobEdit(jobId); }
    if (e.key === 'Escape') { cancelJobEdit(jobId); }
  });
}

async function saveJobEdit(jobId) {
  var name = document.getElementById('editJobName-' + jobId);
  var assign = document.getElementById('editJobAssign-' + jobId);
  var due = document.getElementById('editJobDue-' + jobId);
  if (!name || !name.value.trim()) return;
  await fetch(API + '/api/jobs/' + jobId, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.value.trim(), assigned_to: assign ? assign.value : '', due_date: due ? due.value : '' })
  });
  if (currentClientId) loadClient(currentClientId);
}

function cancelJobEdit(jobId) {
  var editRow = document.getElementById('job-edit-' + jobId);
  var row = document.getElementById('job-row-' + jobId);
  if (editRow) editRow.remove();
  if (row) { var header = row.querySelector('.job-header'); if (header) header.classList.remove('hidden'); }
}

// \\u2500\\u2500 Job notes \\u2500\\u2500
function toggleJobNotes(jobId) {
  var panel = document.getElementById('jobNotes-' + jobId);
  if (!panel) return;
  var opening = panel.classList.contains('hidden');
  panel.classList.toggle('hidden');
  if (opening) {
    var ta = document.getElementById('jobNotesInput-' + jobId);
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }
}

async function saveJobNotes(jobId) {
  var ta = document.getElementById('jobNotesInput-' + jobId);
  if (!ta) return;
  var notes = ta.value;
  var savedEl = document.getElementById('jobNotesSaved-' + jobId);
  try {
    var res = await fetch(API + '/api/jobs/' + jobId, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: notes })
    });
    if (!res.ok) throw new Error('save failed');
    // reflect saved state on the button without a full reload
    var row = document.getElementById('job-row-' + jobId);
    if (row) {
      var btn = row.querySelector('.job-notes-btn');
      if (btn) {
        if (notes.trim()) { btn.classList.add('has-notes'); btn.title = 'View / edit notes'; }
        else { btn.classList.remove('has-notes'); btn.title = 'Add notes'; }
      }
    }
    if (savedEl) { savedEl.classList.add('show'); setTimeout(function(){ savedEl.classList.remove('show'); }, 1500); }
  } catch (err) {
    if (savedEl) { savedEl.textContent = 'Save failed'; savedEl.style.color = 'var(--red)'; savedEl.classList.add('show'); }
  }
}

function cancelJobNotes(jobId) {
  var panel = document.getElementById('jobNotes-' + jobId);
  if (panel) panel.classList.add('hidden');
}

// \u2500\u2500 Task delete + undo \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

function deleteTask(taskId, jobId) {
  // Clear any previous pending delete
  if (deleteTimer) { clearTimeout(deleteTimer); executeDelete(); }
  deletePendingId = taskId;
  deletePendingJobId = jobId;
  // Remove from DOM immediately (optimistic)
  var row = document.getElementById('task-row-' + taskId);
  if (row) { deletePendingEl = row.outerHTML; row.remove(); }
  // Cancel edit row if open
  var editRow = document.getElementById('task-edit-' + taskId);
  if (editRow) editRow.remove();
  // Show snackbar
  showSnackbar('Task deleted');
  deleteTimer = setTimeout(function() { executeDelete(); }, 4000);
}

function executeDelete() {
  if (!deletePendingId) return;
  fetch(API + '/api/tasks/' + deletePendingId, { method: 'DELETE' });
  deletePendingId = null;
  deletePendingEl = null;
  deletePendingJobId = null;
  deleteTimer = null;
  hideSnackbar();
  // Refresh dashboard counts silently
  fetch(API + '/api/dashboard').then(function(r) { return r.json(); }).then(function(d) { dashboardData = d; });
}

function undoDelete() {
  if (!deletePendingId) return;
  clearTimeout(deleteTimer);
  deleteTimer = null;
  // Re-insert task row
  if (deletePendingEl) {
    var taskList = document.querySelector('.task-list');
    // Find the add-task row in the correct job and insert before it
    var jobId = deletePendingJobId;
    var addRow = document.querySelector('#addTaskForm-' + jobId);
    if (addRow && addRow.previousElementSibling) {
      addRow.previousElementSibling.insertAdjacentHTML('afterend', deletePendingEl);
    } else if (taskList) {
      taskList.insertAdjacentHTML('afterbegin', deletePendingEl);
    }
  }
  deletePendingId = null;
  deletePendingEl = null;
  deletePendingJobId = null;
  hideSnackbar();
}

function showSnackbar(msg) {
  document.getElementById('snackbarMsg').textContent = msg;
  document.getElementById('snackbar').classList.add('show');
}

function hideSnackbar() {
  document.getElementById('snackbar').classList.remove('show');
}

// \u2500\u2500 Team \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

function toggleGearPanel() {
  document.getElementById('gearPanel').classList.toggle('show');
}

async function addTeamMember() {
  var inp = document.getElementById('newMemberName');
  var name = inp.value.trim();
  if (!name) return;
  var res = await fetch(API + '/api/team', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name })
  });
  if (res.ok) {
    inp.value = '';
    var tr2 = await fetch(API + '/api/team');
    if (tr2.ok) teamMembers = await tr2.json();
    // Refresh dashboard to update gear panel
    var dr = await fetch(API + '/api/dashboard');
    dashboardData = await dr.json();
    renderDashboard();
  } else {
    var err = await res.json();
    alert(err.error || 'Error adding member');
  }
}

async function removeTeamMember(id) {
  if (!confirm('Remove this team member? Their tasks will be unassigned.')) return;
  await fetch(API + '/api/team/' + id, { method: 'DELETE' });
  var tr2 = await fetch(API + '/api/team');
  if (tr2.ok) teamMembers = await tr2.json();
  var dr = await fetch(API + '/api/dashboard');
  dashboardData = await dr.json();
  renderDashboard();
}

function teamOptions() {
  var html = '';
  for (var i = 0; i < teamMembers.length; i++) {
    html += '<option>' + esc(teamMembers[i].name) + '</option>';
  }
  return html;
}

function teamOptionsSelected(selected) {
  var html = '';
  for (var i = 0; i < teamMembers.length; i++) {
    var sel = teamMembers[i].name === selected ? ' selected' : '';
    html += '<option' + sel + '>' + esc(teamMembers[i].name) + '</option>';
  }
  return html;
}

// \u2500\u2500 Client management \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

function toggleAddClientForm() {
  var f = document.getElementById('addClientForm');
  f.classList.toggle('show');
  if (f.classList.contains('show')) document.getElementById('newClientName').focus();
  document.getElementById('addClientError').classList.add('hidden');
}

async function addClient() {
  var name = document.getElementById('newClientName').value.trim();
  var errEl = document.getElementById('addClientError');
  if (!name) return;
  var res = await fetch(API + '/api/clients', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name })
  });
  if (res.ok) {
    document.getElementById('newClientName').value = '';
    toggleAddClientForm();
    var dr = await fetch(API + '/api/dashboard');
    dashboardData = await dr.json();
    renderDashboard();
  } else {
    var err = await res.json();
    errEl.textContent = err.error || 'Error';
    errEl.classList.remove('hidden');
  }
}

async function renameClient(clientId) {
  var current = document.getElementById('clientNameDisplay');
  var newName = prompt('Rename client:', current ? current.textContent : '');
  if (!newName || !newName.trim()) return;
  var res = await fetch(API + '/api/clients/' + clientId, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName.trim() })
  });
  if (res.ok) {
    if (current) current.textContent = newName.trim();
    // Update dashboard data
    var dr = await fetch(API + '/api/dashboard');
    dashboardData = await dr.json();
  } else {
    var err = await res.json();
    alert(err.error || 'Rename failed');
  }
}

async function archiveClient(clientId, activeJobs) {
  if (parseInt(activeJobs) > 0) {
    if (!confirm('This client has ' + activeJobs + ' active job(s). Archive anyway?')) return;
  } else {
    if (!confirm('Archive this client? They will be removed from the dashboard.')) return;
  }
  await fetch(API + '/api/clients/' + clientId + '/archive', { method: 'POST' });
  var dr = await fetch(API + '/api/dashboard');
  dashboardData = await dr.json();
  showDashboard();
}

// \u2500\u2500 Team detail \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

async function loadTeam(encodedName) {
  var name = decodeURIComponent(encodedName);
  currentTeamName = name;
  currentClientId = null;
  document.getElementById('teamDetail').innerHTML = '<div class="loading">Loading...</div>';
  document.getElementById('teamDetail').classList.remove('hidden');
  document.getElementById('dashboard').classList.add('hidden');
  document.getElementById('navBack').style.display = 'flex';
  var res = await fetch(API + '/api/team/' + encodedName);
  if (res.status === 401) { showLoginScreen(); return; }
  var data = await res.json();
  renderTeamDetail(data);
}

function renderTeamDetail(data) {
  var today = new Date().toISOString().split('T')[0];
  var html = '<div class="detail-header"><div><h2>' + esc(data.name) + '</h2><div class="sub">' + data.tasks.length + ' assigned tasks</div></div></div>';
  // Tasks by client
  var byClient = {};
  for (var i = 0; i < data.tasks.length; i++) {
    var t = data.tasks[i];
    if (!byClient[t.client_name]) byClient[t.client_name] = [];
    byClient[t.client_name].push(t);
  }
  var keys = Object.keys(byClient).sort();
  if (keys.length === 0) {
    html += '<div style="color:var(--text-dim);font-size:14px;margin:16px 0">No open tasks assigned.</div>';
  }
  for (var k = 0; k < keys.length; k++) {
    var cn = keys[k];
    html += '<div class="section-title" style="margin-top:16px">' + esc(cn) + '</div>';
    html += '<div class="task-list" style="border:1px solid var(--border);border-radius:8px;margin-bottom:12px">';
    for (var i = 0; i < byClient[cn].length; i++) {
      var t = byClient[cn][i];
      var dueClass = t.due_date ? (t.due_date < today ? 'overdue' : (daysDiff(today, t.due_date) <= 3 ? 'soon' : '')) : '';
      html += '<div class="task-item" id="task-row-' + t.id + '"><div class="task-check" role="checkbox" aria-checked="false" tabindex="0" data-action="task-toggle" data-id="' + t.id + '" data-val="1"></div>';
      html += '<div class="task-notes">' + esc(t.notes || 'Untitled') + '</div>';
      html += '<span class="task-assignee">' + esc(t.job_name || '') + '</span>';
      if (t.due_date) html += '<span class="task-due ' + dueClass + '">' + formatDate(t.due_date) + '</span>';
      html += blockedChip(t) + blockBtn(t, 'task-row-' + t.id);
      html += '</div>';
    }
    html += '</div>';
  }
  // Daily Log section
  var logs = data.logs || [];
  var todayLog = logs.find(function(l) { return l.log_date === today; });
  var todayNotes = todayLog ? todayLog.notes : '';
  var firstName = esc(data.name.split(' ')[0]);
  html += '<div class="section-title" style="margin-top:28px">Daily Log</div>';
  html += '<div style="margin-bottom:20px">';
  html += '<div style="font-size:12px;color:var(--text-dim);margin-bottom:6px">Today — ' + formatDate(today) + '</div>';
  html += '<textarea id="dailyLogTodayInput" style="width:100%;box-sizing:border-box;min-height:80px;padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font-size:14px;font-family:inherit;resize:vertical;outline:none" placeholder="What did ' + firstName + ' work on today?">' + esc(todayNotes) + '</textarea>';
  html += '<div style="display:flex;align-items:center;gap:10px;margin-top:8px">';
  html += '<button class="save-btn" data-action="log-save-today" data-val="' + esc(data.name) + '" style="padding:6px 16px;border-radius:6px;border:none;background:var(--accent);color:#fff;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit">Save</button>';
  html += '<span id="dailyLogSaved" style="font-size:13px;color:var(--green,#22c55e);display:none">Saved ✓</span>';
  html += '</div>';
  html += '</div>';
  // Past log entries
  var pastLogs = logs.filter(function(l) { return l.log_date !== today; });
  if (pastLogs.length > 0) {
    html += '<div style="font-size:12px;color:var(--text-dim);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:.05em">Past Entries</div>';
    for (var p = 0; p < pastLogs.length; p++) {
      var pl = pastLogs[p];
      html += '<div style="border:1px solid var(--border);border-radius:8px;padding:12px 14px;margin-bottom:8px;background:var(--surface)">';
      html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">';
      html += '<span style="font-size:12px;font-weight:600;color:var(--text-dim)">' + formatDate(pl.log_date) + '</span>';
      html += '<button class="task-delete-btn" data-action="log-delete" data-id="' + pl.id + '" data-val="' + esc(data.name) + '" title="Delete" style="background:none;border:none;color:var(--text-dim);cursor:pointer;font-size:16px;line-height:1">&times;</button>';
      html += '</div>';
      html += '<div style="font-size:14px;white-space:pre-wrap">' + esc(pl.notes || '') + '</div>';
      html += '</div>';
    }
  }
  document.getElementById('teamDetail').innerHTML = html;
}

// \u2500\u2500 Task toggle \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

async function toggleTask(taskId, complete, clientId, teamName) {
  var ep = complete ? '/api/tasks/' + taskId + '/complete' : '/api/tasks/' + taskId + '/reopen';
  await fetch(API + ep, { method: 'POST' });
  // Fix BUG-001: refresh team view when toggling from team detail
  if (teamName) {
    loadTeam(encodeURIComponent(teamName));
  } else if (clientId) {
    loadClient(clientId);
  }
  fetch(API + '/api/dashboard').then(function(r) { return r.json(); }).then(function(d) { dashboardData = d; });
}

// \u2500\u2500 Daily Log \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

async function saveLogToday(memberName) {
  var input = document.getElementById('dailyLogTodayInput');
  if (!input) return;
  var notes = input.value.trim();
  var today = new Date().toISOString().split('T')[0];
  var res = await fetch(API + '/api/logs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ team_member_name: memberName, log_date: today, notes: notes })
  });
  if (res.ok) {
    var saved = document.getElementById('dailyLogSaved');
    if (saved) { saved.style.display = 'inline'; setTimeout(function() { saved.style.display = 'none'; }, 2500); }
    loadTeam(encodeURIComponent(memberName));
  }
}

async function deleteLog(logId, memberName) {
  if (!confirm('Delete this log entry?')) return;
  await fetch(API + '/api/logs/' + logId, { method: 'DELETE' });
  loadTeam(encodeURIComponent(memberName));
}

// \u2500\u2500 Job CRUD \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

async function completeJob(jobId, clientId) {
  await fetch(API + '/api/jobs/' + jobId + '/complete', { method: 'POST' });
  if (clientId) loadClient(clientId);
  fetch(API + '/api/dashboard').then(function(r) { return r.json(); }).then(function(d) { dashboardData = d; });
}

async function reopenJob(jobId, clientId) {
  await fetch(API + '/api/jobs/' + jobId + '/reopen', { method: 'POST' });
  if (clientId) loadClient(clientId);
  fetch(API + '/api/dashboard').then(function(r) { return r.json(); }).then(function(d) { dashboardData = d; });
}

async function quickAssignJob(sel, jobId) {
  var val = sel.value;
  sel.className = 'job-assign-select' + (val ? ' has-assignee' : '');
  await fetch(API + '/api/jobs/' + jobId + '/assign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ assigned_to: val })
  });
}

function toggleAddJob(clientId) {
  var f = document.getElementById('addJobForm-' + clientId);
  f.classList.toggle('show');
  if (f.classList.contains('show')) {
    var inp = document.getElementById('newJobName-' + clientId);
    if (inp) inp.focus();
  }
}

async function createJob(clientId) {
  var inp = document.getElementById('newJobName-' + clientId);
  var tmpl = document.getElementById('newJobTemplate-' + clientId);
  var assign = document.getElementById('newJobAssign-' + clientId);
  var due = document.getElementById('newJobDue-' + clientId);
  if (!inp || !inp.value.trim()) return;
  var body = { client_id: clientId, name: inp.value.trim() };
  if (tmpl && tmpl.value) body.template_id = tmpl.value;
  if (assign && assign.value) body.assigned_to = assign.value;
  if (due && due.value) body.due_date = due.value;
  await fetch(API + '/api/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  loadClient(clientId);
}

function toggleAddTask(jobId) {
  var f = document.getElementById('addTaskForm-' + jobId);
  f.classList.toggle('show');
  var inp = document.getElementById('newTaskNotes-' + jobId);
  if (inp) inp.focus();
}

async function createTask(jobId, clientId) {
  var notes = document.getElementById('newTaskNotes-' + jobId);
  var assign = document.getElementById('newTaskAssign-' + jobId);
  var due = document.getElementById('newTaskDue-' + jobId);
  if (!notes || !notes.value.trim()) return;
  await fetch(API + '/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ job_id: jobId, client_id: clientId, notes: notes.value.trim(), assigned_to: assign ? assign.value : '', due_date: due ? due.value : '' })
  });
  loadClient(clientId);
}

// \u2500\u2500 Assistant bar \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

var assistantResponseTimer = null;

async function sendAssistantMessage() {
  var input = document.getElementById('assistantInput');
  var resp = document.getElementById('assistantResponse');
  var btn = document.getElementById('assistantSend');
  var msg = (input.value || '').trim();
  if (!msg) return;
  input.value = '';
  input.disabled = true;
  btn.disabled = true;
  resp.className = 'assistant-response thinking';
  resp.textContent = 'Thinking\u2026';
  clearTimeout(assistantResponseTimer);
  try {
    var r = await fetch(API + '/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: msg })
    });
    var d = await r.json();
    resp.className = 'assistant-response ' + (r.ok && d.response && !d.error ? 'success' : 'error');
    resp.textContent = d.response || d.error || 'Something went wrong';
    if (d.refresh) {
      loadDashboard();
    }
    assistantResponseTimer = setTimeout(function() {
      resp.className = 'assistant-response';
      resp.textContent = '';
    }, 6000);
  } catch(e) {
    resp.className = 'assistant-response error';
    resp.textContent = 'Request failed \u2014 try again';
  }
  input.disabled = false;
  btn.disabled = false;
  input.focus();
}

document.addEventListener('DOMContentLoaded', function() {
  var input = document.getElementById('assistantInput');
  if (input) {
    input.addEventListener('keydown', function(e) {
      if (e.keyCode === 13 && !e.shiftKey) { e.preventDefault(); sendAssistantMessage(); }
    });
  }
});

// \u2500\u2500 Dashboard navigation \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

function showDashboard() {
  document.getElementById('dashboard').classList.remove('hidden');
  document.getElementById('detail').classList.add('hidden');
  document.getElementById('teamDetail').classList.add('hidden');
  document.getElementById('intakeDetail').classList.add('hidden');
  document.getElementById('navBack').style.display = 'none';
  currentClientId = null;
  currentTeamName = null;
  currentIntakeId = null;
  if (dashboardData) renderDashboard(); else loadDashboard();
}

function showLoginScreen() {
  document.getElementById('loginScreen').classList.remove('hidden');
  document.getElementById('appShell').classList.add('hidden');
}

// \u2500\u2500 Intake \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

async function loadIntakeSection() {
  var sec = document.getElementById('intakeSection');
  if (!sec) return;

  // Always render the section shell
  var gmailHtml = '<div class="gmail-settings" id="gmailSettingsBox">' +
    '<div class="gmail-settings-title">Gmail Integration</div>' +
    '<div class="gmail-status-row">' +
    '<div class="gmail-dot" id="gmailDot"></div>' +
    '<div class="gmail-status-text" id="gmailStatusText">Checking...</div>' +
    '<button class="gmail-connect-btn" data-action="gmail-connect" id="gmailConnectBtn">Connect</button>' +
    '<button class="gmail-checknow-btn" id="gmailCheckNowBtn" style="display:none" onclick="gmailCheckNow()">Check now</button>' +
    '</div>' +
    '<div class="gmail-last-checked" id="gmailLastChecked"></div>' +
    '<div class="gmail-error-msg" id="gmailErrorMsg"></div>' +
    '</div>';

  sec.innerHTML = '<div class="intake-section-header">' +
    '<div class="section-title" style="margin-bottom:0">Intake <span class="intake-badge" id="intakeBadge">0</span></div>' +
    '<div style="display:flex;align-items:center;gap:10px;">' +
    '<label class="intake-select-all-wrap"><input type="checkbox" id="intakeSelectAll" class="intake-item-check" onchange="intakeToggleSelectAll(this.checked)"> Select all</label>' +
    '<button class="intake-upload-btn" data-action="upload-proposal">&#128196; Upload Proposal</button>' +
    '</div>' +
    '</div>' +
    '<div class="intake-bulk-bar" id="intakeBulkBar"><span class="intake-bulk-count" id="intakeBulkCount">0 selected</span><button class="intake-bulk-delete-btn" onclick="intakeBulkDelete()">&#128465; Delete Selected</button></div>' +
    '<div class="intake-list" id="intakeList"></div>' +
    gmailHtml;

  sec.classList.remove('hidden');

  // Load intake items
  var res = await fetch(API + '/api/intake');
  if (!res.ok) return;
  var items = await res.json();

  document.getElementById('intakeBadge').textContent = items.length;

  var listEl = document.getElementById('intakeList');
  if (items.length === 0) {
    listEl.innerHTML = '<div class="intake-empty">No pending intake items.</div>';
  } else {
    listEl.innerHTML = items.map(function(item) {
      var icon = item.source === 'email' ? '\u2709\uFE0F' : '\u{1F4C4}';
      var extracted = {};
      try { extracted = JSON.parse(item.extracted_json || '{}'); } catch {}
      var clientLabel = item.suggested_client_name ? item.suggested_client_name : 'Unknown client';
      var jobCount = (extracted.jobs || []).length;
      var actionsHtml = item.source === 'proposal'
        ? '<button class="intake-review-btn" data-action="intake-review" data-id="' + item.id + '">Review &amp; Refine</button>'
        : '<button class="intake-confirm-btn" data-action="intake-confirm" data-id="' + item.id + '">&#10003; Add</button>' +
          '<button class="intake-note-btn" data-action="intake-save-note" data-id="' + item.id + '">&#128196; Note</button>';
      return '<div class="intake-item" id="intake-' + item.id + '">' +
        '<input type="checkbox" class="intake-item-check intake-cb" data-id="' + item.id + '" onchange="intakeCheckChange()">' +
        '<div class="intake-item-icon">' + icon + '</div>' +
        '<div class="intake-item-body">' +
        '<div class="intake-item-subject">' + esc(item.subject || 'Untitled') + '</div>' +
        '<div class="intake-item-meta">' +
        '<span class="intake-item-client">' + esc(clientLabel) + '</span>' +
        (jobCount ? '<span>' + jobCount + ' job' + (jobCount !== 1 ? 's' : '') + '</span>' : '') +
        '</div>' +
        '</div>' +
        '<div class="intake-item-actions">' +
        actionsHtml +
        '<button class="intake-dismiss-btn" data-action="intake-dismiss" data-id="' + item.id + '">&#10005;</button>' +
        '</div>' +
        '</div>';
    }).join('');
  }

  // Load Gmail status
  var gres = await fetch(API + '/api/gmail/status');
  if (gres.ok) {
    var gdata = await gres.json();
    var dot = document.getElementById('gmailDot');
    var statusText = document.getElementById('gmailStatusText');
    var connectBtn = document.getElementById('gmailConnectBtn');
    var lastChecked = document.getElementById('gmailLastChecked');
    var errorMsg = document.getElementById('gmailErrorMsg');
    if (gdata.connected) {
      dot.classList.add('connected');
      statusText.textContent = 'Gmail connected';
      connectBtn.textContent = 'Reconnect';
      var checkNowBtn = document.getElementById('gmailCheckNowBtn');
      if (checkNowBtn) checkNowBtn.style.display = '';
      if (gdata.last_checked) {
        lastChecked.textContent = 'Last checked: ' + new Date(gdata.last_checked).toLocaleString();
      }
      if (gdata.cron_last_error) {
        errorMsg.textContent = 'Last error: ' + gdata.cron_last_error;
      }
    } else {
      statusText.textContent = "Gmail not connected \u2014 emails won\u2019t be captured";
    }
  }
}

async function gmailCheckNow() {
  var btn = document.getElementById('gmailCheckNowBtn');
  var lastChecked = document.getElementById('gmailLastChecked');
  var errorMsg = document.getElementById('gmailErrorMsg');
  if (!btn) return;
  btn.disabled = true;
  btn.textContent = 'Checking\u2026';
  errorMsg.textContent = '';
  try {
    var r = await fetch(API + '/api/gmail/poll', { method: 'POST' });
    var d = await r.json();
    if (d.ok) {
      lastChecked.textContent = 'Last checked: ' + new Date().toLocaleString() + (d.processed ? ' (' + d.processed + ' new)' : ' (0 new)');
    } else {
      errorMsg.textContent = 'Error: ' + (d.error || 'unknown');
    }
  } catch (e) {
    errorMsg.textContent = 'Error: ' + e.message;
  }
  btn.disabled = false;
  btn.textContent = 'Check now';
}

function showIntakeConfirmModal(intakeId) {
  var itemEl = document.getElementById('intake-' + intakeId);
  if (!itemEl) return;

  var items = [];
  try {
    var cached = intakeConfirmData;
    if (!cached || cached.id !== intakeId) {
      // Will need to re-fetch, but we have the DOM data \u2014 build from dashboardData context
    }
  } catch {}

  // Fetch fresh data for the modal
  fetch(API + '/api/intake').then(function(r) { return r.json(); }).then(function(allItems) {
    var item = allItems.find(function(i) { return i.id === intakeId; });
    if (!item) return;
    var extracted = {};
    try { extracted = JSON.parse(item.extracted_json || '{}'); } catch {}

    var jobsHtml = (extracted.jobs || []).map(function(j) {
      return '<div class="ijob">' + esc(j.name) + '</div>' +
        (j.tasks || []).map(function(t) { return '<div class="itask">&#8226; ' + esc(t.name || t.notes || '') + '</div>'; }).join('');
    }).join('');

    // Build client select options
    var clientOpts = '<option value="">\u2014 Create new client \u2014</option>';
    if (dashboardData && dashboardData.clients) {
      clientOpts = (dashboardData.clients || []).map(function(c) {
        var sel = (c.id === item.suggested_client_id) ? ' selected' : '';
        return '<option value="' + c.id + '"' + sel + '>' + esc(c.name) + '</option>';
      }).join('');
      clientOpts = '<option value="">\u2014 Create new client \u2014</option>' + clientOpts;
    }

    var html = '<div class="intake-modal-overlay" id="intakeModalOverlay">' +
      '<div class="intake-modal">' +
      '<h3>Add to tracker</h3>' +
      '<div class="sub">' + esc(item.subject || 'Untitled') + '</div>' +
      '<div class="intake-job-preview">' + (jobsHtml || '<div class="intake-empty">No structured jobs extracted.</div>') + '</div>' +
      '<select id="intakeClientSelect" onchange="toggleNewClientInput()">' + clientOpts + '</select>' +
      '<input type="text" id="intakeNewClientName" placeholder="New client name..." style="display:none">' +
      '<div class="intake-modal-actions">' +
      '<button class="cancel-btn" data-action="intake-modal-cancel">Cancel</button>' +
      '<button class="confirm-btn" data-action="intake-modal-confirm" id="intakeModalConfirmBtn" data-id="' + intakeId + '">Add to Tracker</button>' +
      '</div>' +
      '</div>' +
      '</div>';

    document.body.insertAdjacentHTML('beforeend', html);
    // Show new client input if "create new" is selected
    toggleNewClientInput();
  });
}

function toggleNewClientInput() {
  var sel = document.getElementById('intakeClientSelect');
  var inp = document.getElementById('intakeNewClientName');
  if (!sel || !inp) return;
  inp.style.display = sel.value === '' ? '' : 'none';
}

function closeIntakeModal() {
  var overlay = document.getElementById('intakeModalOverlay');
  if (overlay) overlay.remove();
}

async function confirmIntakeFromModal() {
  var btn = document.getElementById('intakeModalConfirmBtn');
  if (!btn) return;
  var intakeId = btn.getAttribute('data-id');
  var sel = document.getElementById('intakeClientSelect');
  var newName = document.getElementById('intakeNewClientName');

  var body = {};
  if (sel && sel.value) {
    body.client_id = sel.value;
  } else if (newName && newName.value.trim()) {
    body.create_client_name = newName.value.trim();
  } else {
    alert('Please select a client or enter a new client name.');
    return;
  }

  btn.textContent = 'Adding...';
  btn.disabled = true;
  var res = await fetch(API + '/api/intake/' + intakeId + '/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  closeIntakeModal();
  if (res.ok) {
    var data = await res.json();
    loadDashboard();
    // Navigate to client
    if (data.client_id) setTimeout(function() { loadClient(data.client_id); }, 400);
  } else {
    var err = await res.json().catch(function() { return {}; });
    alert(err.error || 'Failed to add to tracker');
    loadIntakeSection();
  }
}

function showIntakeNoteModal(intakeId) {
  // Find the intake item from DOM data
  var itemEl = document.getElementById('intake-' + intakeId);
  if (!itemEl) return;
  var subject = (itemEl.querySelector('.intake-item-subject') || {}).textContent || 'Email note';

  // Build client options
  var clientOpts = '<option value="">\u2014 Select client \u2014</option>';
  if (dashboardData && dashboardData.clients) {
    clientOpts += (dashboardData.clients || []).map(function(c) {
      return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
    }).join('');
  }

  var html = '<div class="note-modal-overlay" id="noteModalOverlay">' +
    '<div class="note-modal">' +
    '<h3>Save as job note</h3>' +
    '<p class="sub">Attach this email to an existing job as a note.</p>' +
    '<div class="note-preview">' + esc(subject) + '</div>' +
    '<label>Client</label>' +
    '<select id="noteClientSelect" data-action="note-client-change">' + clientOpts + '</select>' +
    '<label>Job</label>' +
    '<select id="noteJobSelect"><option value="">\u2014 Select client first \u2014</option></select>' +
    '<div class="note-modal-actions">' +
    '<button class="cancel-btn" data-action="note-modal-cancel">Cancel</button>' +
    '<button class="save-btn" data-action="note-modal-save" data-id="' + intakeId + '">Save note</button>' +
    '</div></div></div>';

  document.body.insertAdjacentHTML('beforeend', html);
}

async function loadNoteJobSelect(clientId) {
  var sel = document.getElementById('noteJobSelect');
  if (!sel) return;
  if (!clientId) { sel.innerHTML = '<option value="">\u2014 Select client first \u2014</option>'; return; }
  sel.innerHTML = '<option value="">Loading...</option>';
  try {
    var r = await fetch(API + '/api/clients/' + clientId);
    var d = await r.json();
    var jobs = (d.jobs || []).filter(function(j) { return j.status === 'Active'; });
    if (!jobs.length) { sel.innerHTML = '<option value="">No active jobs</option>'; return; }
    sel.innerHTML = '<option value="">\u2014 Select job \u2014</option>' +
      jobs.map(function(j) { return '<option value="' + j.id + '">' + esc(j.name) + '</option>'; }).join('');
  } catch(e) { sel.innerHTML = '<option value="">Error loading jobs</option>'; }
}

function closeNoteModal() {
  var overlay = document.getElementById('noteModalOverlay');
  if (overlay) overlay.remove();
}

async function saveIntakeNote(intakeId) {
  var jobSel = document.getElementById('noteJobSelect');
  if (!jobSel || !jobSel.value) { jobSel && jobSel.focus(); return; }
  var jobId = jobSel.value;
  var saveBtn = document.querySelector('#noteModalOverlay .save-btn');
  if (saveBtn) { saveBtn.textContent = 'Saving...'; saveBtn.disabled = true; }
  var res = await fetch(API + '/api/intake/' + intakeId + '/save-as-note', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ job_id: jobId })
  });
  if (res.ok) {
    closeNoteModal();
    var itemEl = document.getElementById('intake-' + intakeId);
    if (itemEl) { itemEl.style.transition = 'opacity 0.3s'; itemEl.style.opacity = '0'; setTimeout(function() { itemEl.remove(); var b = document.getElementById('intakeBadge'); if (b) b.textContent = Math.max(0, parseInt(b.textContent||'0')-1); }, 300); }
    showSnackbar('Note saved to job');
  } else {
    if (saveBtn) { saveBtn.textContent = 'Save note'; saveBtn.disabled = false; }
    showSnackbar('Failed to save note');
  }
}

async function dismissIntakeItem(intakeId) {
  var itemEl = document.getElementById('intake-' + intakeId);
  if (itemEl) itemEl.style.opacity = '0.4';
  await fetch(API + '/api/intake/' + intakeId + '/dismiss', { method: 'POST' });
  loadIntakeSection();
}

function intakeCheckChange() {
  var cbs = document.querySelectorAll('.intake-cb');
  var checked = document.querySelectorAll('.intake-cb:checked');
  var bar = document.getElementById('intakeBulkBar');
  var count = document.getElementById('intakeBulkCount');
  var selectAll = document.getElementById('intakeSelectAll');
  if (bar) {
    if (checked.length > 0) { bar.classList.add('show'); } else { bar.classList.remove('show'); }
  }
  if (count) count.textContent = checked.length + ' selected';
  if (selectAll) selectAll.indeterminate = checked.length > 0 && checked.length < cbs.length;
  if (selectAll && checked.length === cbs.length && cbs.length > 0) selectAll.checked = true;
  if (selectAll && checked.length === 0) selectAll.checked = false;
}

function intakeToggleSelectAll(checked) {
  document.querySelectorAll('.intake-cb').forEach(function(cb) { cb.checked = checked; });
  intakeCheckChange();
}

async function intakeBulkDelete() {
  var checked = document.querySelectorAll('.intake-cb:checked');
  if (!checked.length) return;
  var ids = Array.from(checked).map(function(cb) { return cb.getAttribute('data-id'); });
  var bar = document.getElementById('intakeBulkBar');
  if (bar) bar.innerHTML = '<span class="intake-bulk-count">Deleting ' + ids.length + '...</span>';
  await fetch(API + '/api/intake/bulk-dismiss', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: ids })
  });
  loadIntakeSection();
}

async function loadIntakeDetail(intakeId) {
  currentIntakeId = intakeId;

  // Show intakeDetail, hide others
  document.getElementById('dashboard').classList.add('hidden');
  document.getElementById('detail').classList.add('hidden');
  document.getElementById('teamDetail').classList.add('hidden');
  document.getElementById('intakeDetail').classList.remove('hidden');
  document.getElementById('navBack').style.display = 'flex';

  var detailEl = document.getElementById('intakeDetail');
  detailEl.innerHTML = '<div style="padding:24px;color:var(--text-dim)">Loading...</div>';

  // Fetch intake item + chat history
  var items = await fetch(API + '/api/intake').then(function(r) { return r.json(); });
  var item = items.find(function(i) { return i.id === intakeId; });
  if (!item) { detailEl.innerHTML = '<div style="padding:24px">Item not found.</div>'; return; }

  var extracted = {};
  try { extracted = JSON.parse(item.extracted_json || '{}'); } catch {}

  // Build client select
  var clientOpts = '<option value="">+ Create new client</option>';
  if (dashboardData && dashboardData.clients) {
    clientOpts += dashboardData.clients.map(function(c) {
      return '<option value="' + c.id + '"' + (c.id === item.suggested_client_id ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('');
  }

  var jobsHtml = (extracted.jobs || []).map(function(j) {
    return '<div class="intake-job-card">' +
      '<div class="ijob-name">' + esc(j.name) + '</div>' +
      (j.tasks || []).map(function(t) {
        return '<div class="itask-sm">' + esc(t.name || t.notes || '') + '</div>';
      }).join('') +
      '</div>';
  }).join('') || '<div class="intake-empty">No jobs extracted yet. Ask Claude to extract structure.</div>';

  detailEl.innerHTML = '<div class="intake-split">' +
    '<div class="intake-preview-panel">' +
    '<h2>' + esc(item.subject || 'Proposal') + '</h2>' +
    '<div class="intake-file-meta">\u{1F4C4} ' + esc(item.subject || '') + ' &middot; ' + (item.suggested_client_name ? esc(item.suggested_client_name) : 'No client matched') + '</div>' +
    '<div class="intake-client-row">' +
    '<select id="intakeDetailClientSelect" onchange="toggleDetailNewClient()">' + clientOpts + '</select>' +
    '<input type="text" id="intakeDetailNewClient" placeholder="New client name..." style="display:none">' +
    '<button class="add-to-client-btn" data-action="intake-add-to-client" data-id="' + intakeId + '">Add to Client</button>' +
    '</div>' +
    '<div class="intake-jobs-list" id="intakeJobsList">' + jobsHtml + '</div>' +
    '</div>' +
    '<div class="intake-chat-panel">' +
    '<div class="intake-chat-messages" id="intakeChatMessages"></div>' +
    '<div class="intake-chat-form">' +
    '<textarea id="intakeChatInput" placeholder="Ask Claude to refine the job list..." rows="1" onkeydown="if(event.keyCode===13&&!event.shiftKey){event.preventDefault();sendIntakeChat();}"></textarea>' +
    '<button class="intake-chat-send" id="intakeChatSendBtn" data-action="intake-chat-send">&#8679;</button>' +
    '</div>' +
    '</div>' +
    '</div>';

  // Add opening assistant message (from upload or load from DB)
  var chatEl = document.getElementById('intakeChatMessages');
  var openMsg = 'What would you like to change about this job structure? You can ask me to split, rename, add, or remove any jobs or tasks.';
  chatEl.innerHTML = '<div class="chat-msg assistant">' + esc(openMsg) + '</div>';

  // Handle new client input toggle
  toggleDetailNewClient();
}

function toggleDetailNewClient() {
  var sel = document.getElementById('intakeDetailClientSelect');
  var inp = document.getElementById('intakeDetailNewClient');
  if (!sel || !inp) return;
  inp.style.display = sel.value === '' ? '' : 'none';
}

async function sendIntakeChat() {
  if (!currentIntakeId) return;
  var input = document.getElementById('intakeChatInput');
  var sendBtn = document.getElementById('intakeChatSendBtn');
  var chatEl = document.getElementById('intakeChatMessages');
  var message = input ? input.value.trim() : '';
  if (!message) return;

  // Show user message
  chatEl.insertAdjacentHTML('beforeend', '<div class="chat-msg user">' + esc(message) + '</div>');
  input.value = '';
  sendBtn.disabled = true;
  chatEl.insertAdjacentHTML('beforeend', '<div class="chat-msg assistant" id="intakeChatThinking">Thinking...</div>');
  chatEl.scrollTop = chatEl.scrollHeight;

  var res = await fetch(API + '/api/intake/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ intake_id: currentIntakeId, message: message })
  });
  sendBtn.disabled = false;

  var thinking = document.getElementById('intakeChatThinking');
  if (thinking) thinking.removeAttribute('id');

  if (!res.ok) {
    if (thinking) thinking.textContent = 'Error \u2014 please try again.';
    return;
  }

  var data = await res.json();
  // Replace "Thinking..." with actual reply
  if (thinking) thinking.textContent = data.reply || '';
  chatEl.scrollTop = chatEl.scrollHeight;

  // If extraction was updated, refresh the job list panel
  if (data.updated_extraction) {
    var jobs = data.updated_extraction.jobs || [];
    var jobsHtml = jobs.map(function(j) {
      return '<div class="intake-job-card">' +
        '<div class="ijob-name">' + esc(j.name) + '</div>' +
        (j.tasks || []).map(function(t) {
          return '<div class="itask-sm">' + esc(t.name || t.notes || '') + '</div>';
        }).join('') +
        '</div>';
    }).join('') || '<div class="intake-empty">No jobs yet.</div>';
    var jobsList = document.getElementById('intakeJobsList');
    if (jobsList) jobsList.innerHTML = jobsHtml;
  }
}

async function confirmIntakeProposal(intakeId) {
  var sel = document.getElementById('intakeDetailClientSelect');
  var newClientInput = document.getElementById('intakeDetailNewClient');
  var body = {};
  if (sel && sel.value) {
    body.client_id = sel.value;
  } else if (newClientInput && newClientInput.value.trim()) {
    body.create_client_name = newClientInput.value.trim();
  } else {
    alert('Please select a client or enter a new client name.');
    return;
  }

  var btn = document.querySelector('[data-action="intake-add-to-client"]');
  if (btn) { btn.textContent = 'Adding...'; btn.disabled = true; }

  var res = await fetch(API + '/api/intake/' + intakeId + '/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (res.ok) {
    var data = await res.json();
    currentIntakeId = null;
    document.getElementById('intakeDetail').classList.add('hidden');
    document.getElementById('dashboard').classList.remove('hidden');
    document.getElementById('navBack').style.display = 'none';
    loadDashboard();
    if (data.client_id) setTimeout(function() { loadClient(data.client_id); }, 400);
  } else {
    var err = await res.json().catch(function() { return {}; });
    alert(err.error || 'Failed to add to tracker');
    if (btn) { btn.textContent = 'Add to Client'; btn.disabled = false; }
  }
}

async function handleProposalFile(file) {
  if (!file) return;
  var formData = new FormData();
  formData.append('file', file);

  // Show loading in intake section
  var uploadBtn = document.querySelector('.intake-upload-btn');
  if (uploadBtn) { uploadBtn.textContent = 'Uploading...'; uploadBtn.disabled = true; }

  var res = await fetch(API + '/api/intake/upload', { method: 'POST', body: formData });

  if (uploadBtn) { uploadBtn.textContent = '\u{1F4C4} Upload Proposal'; uploadBtn.disabled = false; }
  // Reset file input so the same file can be re-uploaded
  document.getElementById('proposalFileInput').value = '';

  if (!res.ok) {
    var err = await res.json().catch(function() { return {}; });
    alert(err.error || 'Upload failed');
    return;
  }
  var data = await res.json();
  if (data.intake_id) {
    loadIntakeSection();
    // Auto-open the split panel for the proposal
    setTimeout(function() { loadIntakeDetail(data.intake_id); }, 300);
  }
}

// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// \u2500\u2500 SPRINT TEMPLATE DATA \u2500\u2500
// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550

var SPRINT_PHASES = [
  { id: 'preSprint', name: 'Pre-Sprint', subtitle: 'Foundation Setup', sections: ['preSprint_access','preSprint_vendasta','preSprint_oviond','preSprint_assets'] },
  { id: 'week1', name: 'Week 1', subtitle: 'Technical Foundation', sections: ['week1_technical','week1_speed','week1_listings','week1_diagnosis'] },
  { id: 'week2', name: 'Week 2', subtitle: 'Messaging & Positioning', sections: ['week2_headlines','week2_offer','week2_landing'] },
  { id: 'week3', name: 'Week 3', subtitle: 'Social Proof & Trust', sections: ['week3_reviews','week3_proof','week3_guarantee'] },
  { id: 'week4', name: 'Week 4', subtitle: 'Conversion & Launch', sections: ['week4_cta','week4_retargeting','week4_launch','week4_handoff'] }
];

var SPRINT_SECTIONS = {
  preSprint_access: { title: 'Access & Credentials', items: [
    { id: 'gbp', label: 'Google Business Profile (Owner access)', critical: true },
    { id: 'ga4', label: 'Google Analytics 4 (Admin access)', critical: true },
    { id: 'gads', label: 'Google Ads (Admin access, if existing)', critical: false },
    { id: 'meta', label: 'Meta Business Manager (Admin access)', critical: false },
    { id: 'website', label: 'Website backend access', critical: true },
    { id: 'domain', label: 'Domain registrar access', critical: false },
    { id: 'crm', label: 'CRM access (if applicable)', critical: false },
    { id: 'hosting', label: 'Hosting panel access', critical: false }
  ]},
  preSprint_vendasta: { title: 'Vendasta Setup', items: [
    { id: 'vendasta-account', label: 'Create client account in Vendasta', critical: true },
    { id: 'vendasta-listings', label: 'Activate Business Listings (Listings Sync Pro)', critical: true },
    { id: 'vendasta-reputation', label: 'Activate Reputation Management', critical: false },
    { id: 'vendasta-seo', label: 'Activate Local SEO (if applicable)', critical: false },
    { id: 'vendasta-social', label: 'Activate Social Marketing dashboard', critical: false },
    { id: 'vendasta-chatbot', label: 'Activate Chatbot', critical: false },
    { id: 'vendasta-notifications', label: 'Configure email notifications', critical: false },
    { id: 'vendasta-invite', label: 'Send client portal invitation', critical: false }
  ]},
  preSprint_oviond: { title: 'Oviond Reporting', items: [
    { id: 'oviond-workspace', label: 'Create new client workspace', critical: true },
    { id: 'oviond-ga4', label: 'Connect Google Analytics 4', critical: false },
    { id: 'oviond-gsc', label: 'Connect Google Search Console', critical: false },
    { id: 'oviond-gads', label: 'Connect Google Ads (if applicable)', critical: false },
    { id: 'oviond-meta', label: 'Connect Meta Ads (if applicable)', critical: false },
    { id: 'oviond-gbp', label: 'Connect Google Business Profile', critical: false },
    { id: 'oviond-widgets', label: 'Configure dashboard widgets', critical: false },
    { id: 'oviond-reports', label: 'Set up automated weekly reports', critical: false }
  ]},
  preSprint_assets: { title: 'Asset Collection', items: [
    { id: 'logo', label: 'Logo files (vector preferred)', critical: false },
    { id: 'colors', label: 'Brand colors (hex codes)', critical: false },
    { id: 'fonts', label: 'Brand fonts (if specified)', critical: false },
    { id: 'photos', label: 'Current photography library', critical: false },
    { id: 'testimonials', label: 'Existing testimonials and reviews', critical: false },
    { id: 'service-area', label: 'Service area documentation', critical: false },
    { id: 'pricing', label: 'Current pricing structure', critical: false }
  ]},
  week1_technical: { title: 'Technical Audit', items: [
    { id: 'speed-test', label: 'Run PageSpeed Insights audit', critical: true },
    { id: 'mobile-test', label: 'Mobile responsiveness check', critical: false },
    { id: 'ssl-check', label: 'SSL certificate verification', critical: false },
    { id: 'indexing', label: 'Google Search Console indexing status', critical: false },
    { id: 'broken-links', label: 'Broken link scan', critical: false },
    { id: 'schema', label: 'Schema markup review', critical: false }
  ]},
  week1_speed: { title: 'Speed Optimization', items: [
    { id: 'image-opt', label: 'Image compression and optimization', critical: false },
    { id: 'caching', label: 'Browser caching implementation', critical: false },
    { id: 'minify', label: 'CSS/JS minification', critical: false },
    { id: 'cdn', label: 'CDN setup (if applicable)', critical: false }
  ]},
  week1_listings: { title: 'Listings Audit', items: [
    { id: 'nap-audit', label: 'NAP consistency audit', critical: true },
    { id: 'gbp-optimize', label: 'Google Business Profile optimization', critical: false },
    { id: 'categories', label: 'Category selection review', critical: false },
    { id: 'photos-gbp', label: 'GBP photo upload', critical: false },
    { id: 'services-gbp', label: 'Services/Products setup in GBP', critical: false }
  ]},
  week1_diagnosis: { title: 'Initial Diagnosis', items: [
    { id: 'competitor-review', label: 'Top 3 competitor analysis', critical: false },
    { id: 'keyword-baseline', label: 'Current keyword rankings baseline', critical: false },
    { id: 'traffic-baseline', label: 'Traffic baseline documentation', critical: false },
    { id: 'conversion-baseline', label: 'Conversion baseline setup', critical: false }
  ]},
  week2_headlines: { title: 'Messaging Overhaul', items: [
    { id: 'headline-audit', label: 'Current headline effectiveness audit', critical: false },
    { id: 'value-prop', label: 'Value proposition refinement', critical: true },
    { id: 'headline-variants', label: 'Create 5+ headline variants', critical: false },
    { id: 'subheadline', label: 'Supporting subheadline copy', critical: false }
  ]},
  week2_offer: { title: 'Offer Development', items: [
    { id: 'offer-audit', label: 'Current offer analysis', critical: false },
    { id: 'offer-create', label: 'Develop irresistible offer', critical: true },
    { id: 'urgency', label: 'Add urgency/scarcity elements', critical: false },
    { id: 'guarantee', label: 'Guarantee formulation', critical: false }
  ]},
  week2_landing: { title: 'Landing Page Optimization', items: [
    { id: 'hero-section', label: 'Hero section redesign', critical: false },
    { id: 'benefit-blocks', label: 'Benefit blocks creation', critical: false },
    { id: 'social-proof-section', label: 'Social proof section', critical: false },
    { id: 'cta-placement', label: 'CTA button optimization', critical: false }
  ]},
  week3_reviews: { title: 'Review Generation', items: [
    { id: 'review-audit', label: 'Current review audit', critical: true },
    { id: 'review-response', label: 'Respond to existing reviews', critical: false },
    { id: 'review-system', label: 'Implement review request system', critical: false },
    { id: 'review-training', label: 'Train client on review requests', critical: false }
  ]},
  week3_proof: { title: 'Social Proof Assets', items: [
    { id: 'testimonial-collect', label: 'Collect written testimonials', critical: false },
    { id: 'case-study', label: 'Create 1 case study', critical: false },
    { id: 'before-after', label: 'Before/after examples', critical: false },
    { id: 'credentials', label: 'Credentials/certifications display', critical: false }
  ]},
  week3_guarantee: { title: 'Trust Elements', items: [
    { id: 'guarantee-badge', label: 'Guarantee badge creation', critical: false },
    { id: 'trust-badges', label: 'Trust badges implementation', critical: false },
    { id: 'about-page', label: 'About page humanization', critical: false },
    { id: 'team-photos', label: 'Team photos (if applicable)', critical: false }
  ]},
  week4_cta: { title: 'Conversion Optimization', items: [
    { id: 'cta-audit', label: 'CTA audit and optimization', critical: true },
    { id: 'form-optimization', label: 'Form field optimization', critical: false },
    { id: 'click-to-call', label: 'Click-to-call implementation', critical: false },
    { id: 'chat-widget', label: 'Chat widget setup (if applicable)', critical: false }
  ]},
  week4_retargeting: { title: 'Retargeting Setup', items: [
    { id: 'pixel-install', label: 'Facebook pixel installation', critical: false },
    { id: 'google-remarketing', label: 'Google remarketing tag', critical: false },
    { id: 'audience-creation', label: 'Custom audience creation', critical: false },
    { id: 'retargeting-ads', label: 'Retargeting ad creation', critical: false }
  ]},
  week4_launch: { title: 'Campaign Launch', items: [
    { id: 'campaign-structure', label: 'Campaign structure finalization', critical: false },
    { id: 'ad-copy-final', label: 'Final ad copy approval', critical: false },
    { id: 'budget-confirm', label: 'Budget confirmation', critical: false },
    { id: 'launch', label: 'Campaign launch', critical: true }
  ]},
  week4_handoff: { title: 'Client Handoff', items: [
    { id: 'dashboard-walkthrough', label: 'Reporting dashboard walkthrough', critical: false },
    { id: 'expectations', label: 'Set ongoing expectations', critical: false },
    { id: 'communication', label: 'Establish communication cadence', critical: false },
    { id: 'documentation', label: 'Handoff documentation complete', critical: false }
  ]}
};

// \u2500\u2500 Sprint functions \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

function renderSprintClientBar() {
  if (!dashboardData) {
    fetch(API + '/api/dashboard').then(function(r) { return r.json(); }).then(function(d) {
      dashboardData = d; renderSprintClientBar();
    });
    return;
  }
  var clients = dashboardData.clients;
  var sprintClients = clients.filter(function(c) { return c.has_sprint === 1; });
  var html = '';
  for (var i = 0; i < sprintClients.length; i++) {
    var c = sprintClients[i];
    html += '<button class="sprint-client-btn' + (sprintClientId === c.id ? ' active' : '') + '" data-action="sprint-select-client" data-id="' + c.id + '">' + esc(c.name) + '</button>';
  }
  html += '<button class="sprint-activate-btn" data-action="sprint-activate">+ Activate Sprint</button>';
  document.getElementById('sprintClientBar').innerHTML = html;
}

async function loadSprintClient(clientId) {
  sprintClientId = clientId;
  sprintPhase = 'preSprint';
  document.getElementById('sprintContent').innerHTML = '<div class="loading">Loading checklist...</div>';
  renderSprintClientBar();
  var res = await fetch(API + '/api/sprint/' + clientId);
  var data = await res.json();
  sprintItems = {};
  for (var i = 0; i < data.items.length; i++) {
    var item = data.items[i];
    sprintItems[item.task_id] = { completed: item.completed, completed_by: item.completed_by, completed_date: item.completed_date };
  }
  renderSprintChecklist();
}

function getSprintStats() {
  var total = 0, done = 0;
  var phaseStats = {};
  for (var p = 0; p < SPRINT_PHASES.length; p++) {
    var phase = SPRINT_PHASES[p];
    phaseStats[phase.id] = { total: 0, done: 0 };
    for (var s = 0; s < phase.sections.length; s++) {
      var sec = SPRINT_SECTIONS[phase.sections[s]];
      for (var i = 0; i < sec.items.length; i++) {
        total++; phaseStats[phase.id].total++;
        var item = sprintItems[sec.items[i].id];
        if (item && item.completed) { done++; phaseStats[phase.id].done++; }
      }
    }
  }
  return { total: total, done: done, phaseStats: phaseStats };
}

function renderSprintChecklist() {
  var stats = getSprintStats();
  var pct = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
  var html = '';
  html += '<div class="sprint-progress-wrap">';
  html += '<div class="sprint-progress-header"><span class="pct">' + pct + '%</span><span class="counts">' + stats.done + ' / ' + stats.total + ' tasks complete</span><button class="sprint-graduate-btn" onclick="graduateSprint(\\'' + sprintClientId + '\\')">&#127891; Graduate from Sprint</button></div>';
  html += '<div class="sprint-progress-bar"><div class="sprint-progress-fill" style="width:' + pct + '%"></div></div>';
  html += '</div>';
  html += '<div class="phase-nav">';
  for (var p = 0; p < SPRINT_PHASES.length; p++) {
    var phase = SPRINT_PHASES[p];
    var ps = stats.phaseStats[phase.id];
    var ppct = ps.total > 0 ? Math.round((ps.done / ps.total) * 100) : 0;
    html += '<button class="phase-btn' + (sprintPhase === phase.id ? ' active' : '') + '" data-action="sprint-phase" data-id="' + phase.id + '">';
    html += '<span class="phase-name">' + phase.name + '</span>';
    html += '<span class="phase-sub">' + phase.subtitle + '</span>';
    html += '<span class="phase-pct">' + ppct + '% &middot; ' + ps.done + '/' + ps.total + '</span>';
    html += '</button>';
  }
  html += '</div>';
  var activePhase = SPRINT_PHASES.filter(function(p) { return p.id === sprintPhase; })[0];
  if (activePhase) {
    for (var s = 0; s < activePhase.sections.length; s++) {
      var secKey = activePhase.sections[s];
      var sec = SPRINT_SECTIONS[secKey];
      var secDone = 0;
      for (var i = 0; i < sec.items.length; i++) {
        var it = sprintItems[sec.items[i].id];
        if (it && it.completed) secDone++;
      }
      html += '<div class="sprint-section">';
      html += '<div class="sprint-section-header" data-action="sprint-toggle-section">';
      html += '<span class="sprint-section-title">' + esc(sec.title) + '</span>';
      html += '<span class="sprint-section-count"><span class="done-count">' + secDone + '</span> / ' + sec.items.length + '</span>';
      html += '</div>';
      html += '<div class="sprint-section-items">';
      for (var i = 0; i < sec.items.length; i++) {
        var task = sec.items[i];
        var state = sprintItems[task.id];
        var isDone = state && state.completed;
        html += '<div class="checklist-item" data-action="sprint-toggle-item" data-id="' + task.id + '">';
        html += '<div class="checklist-circle' + (isDone ? ' done' : '') + '"></div>';
        html += '<span class="checklist-label' + (isDone ? ' done' : '') + '">' + esc(task.label) + '</span>';
        if (task.critical) html += '<span class="checklist-badge critical">Critical</span>';
        if (isDone && state.completed_by) html += '<span class="checklist-by">' + esc(state.completed_by) + '</span>';
        html += '</div>';
      }
      html += '</div></div>';
    }
  }
  document.getElementById('sprintContent').innerHTML = html;
}

async function toggleSprintItem(taskId) {
  if (!sprintClientId) return;
  var state = sprintItems[taskId];
  if (state && state.completed) {
    state.completed = 0; state.completed_by = ''; state.completed_date = '';
  } else {
    sprintItems[taskId] = { completed: 1, completed_by: '', completed_date: new Date().toISOString().split('T')[0] };
  }
  renderSprintChecklist();
  await fetch(API + '/api/sprint/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: sprintClientId, task_id: taskId, completed_by: '' })
  });
}

function showActivateModal() {
  if (!dashboardData) return;
  var clients = dashboardData.clients.filter(function(c) { return !c.has_sprint; });
  var html = '<div class="activate-modal-overlay" id="activateOverlay">';
  html += '<div class="activate-modal">';
  html += '<h3>Activate 30-Day Sprint</h3>';
  html += '<label>Client</label>';
  html += '<select id="activateClientSelect">';
  for (var i = 0; i < clients.length; i++) {
    html += '<option value="' + clients[i].id + '">' + esc(clients[i].name) + '</option>';
  }
  html += '</select>';
  html += '<label>Start Date</label>';
  html += '<input type="date" id="activateDate" value="' + new Date().toISOString().split('T')[0] + '">';
  html += '<div class="activate-modal-actions">';
  html += '<button class="cancel-btn" data-action="sprint-activate-cancel">Cancel</button>';
  html += '<button class="confirm-btn" data-action="sprint-activate-confirm">Activate</button>';
  html += '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}

function closeActivateModal() {
  var overlay = document.getElementById('activateOverlay');
  if (overlay) overlay.remove();
}

async function activateSprintClient() {
  var sel = document.getElementById('activateClientSelect');
  var date = document.getElementById('activateDate');
  if (!sel || !sel.value) return;
  var res = await fetch(API + '/api/sprint/activate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: sel.value, start_date: date ? date.value : '' })
  });
  if (!res.ok) {
    var err = await res.json();
    if (err.gate) {
      alert((err.error || 'Activation blocked') + '\\n\\nThe sprint cannot start until the Access tab is green for every service this client has turned on.');
      closeActivateModal();
      switchMode('access');
      return;
    }
    alert(err.error || 'Activation failed');
    return;
  }
  closeActivateModal();
  var dr = await fetch(API + '/api/dashboard');
  dashboardData = await dr.json();
  renderSprintClientBar();
  loadSprintClient(sel.value);
}

async function graduateSprint(clientId) {
  if (!clientId) return;
  if (!confirm('Graduate this client from the 30-Day Sprint?\\n\\nThey leave the Sprint tab (checklist history is kept) and stay an active client. You can re-add them later.')) return;
  await fetch(API + '/api/sprint/deactivate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: clientId }) });
  showSnackbar('Graduated from sprint');
  sprintClientId = null;
  var dr = await fetch(API + '/api/dashboard');
  dashboardData = await dr.json();
  renderSprintClientBar();
  document.getElementById('sprintContent').innerHTML = '<div class="loading">Select a client to view their sprint checklist.</div>';
}

// \u2500\u2500 Google Ads Portal \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

async function loadPortalSection(clientId) {
  var el = document.getElementById('portalSection');
  if (!el) return;
  var res = await fetch(API + '/api/clients/' + clientId + '/portal-token');
  if (res.status === 401) return;
  var d = await res.json();
  var tok = d.token;
  if (tok) {
    var url = location.origin + '/portal/' + tok.token;
    el.innerHTML =
      '<div style="border:1px solid var(--border);border-radius:8px;padding:14px 16px;background:var(--surface)">' +
      '<div class="section-title" style="margin-bottom:10px;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:var(--text-muted)">Google Ads Client Portal</div>' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      '<input type="text" value="' + url + '" readonly style="flex:1;min-width:180px;padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:11px;font-family:monospace;background:var(--bg);color:var(--text)">' +
      '<button data-action="portal-copy" data-id="' + esc(clientId) + '" data-val="' + url + '" style="padding:7px 12px;border-radius:6px;border:1px solid var(--border);background:var(--surface);cursor:pointer;font-size:12px;font-family:inherit">Copy</button>' +
      '<button data-action="portal-revoke" data-id="' + esc(clientId) + '" style="padding:7px 12px;border-radius:6px;border:1px solid var(--border);background:var(--surface);cursor:pointer;font-size:12px;font-family:inherit;color:var(--red)">Revoke</button>' +
      '</div>' +
      '<div style="font-size:11px;color:var(--text-muted);margin-top:8px">Created ' + new Date(tok.created_at).toLocaleDateString() + '</div>' +
      '</div>';
  } else {
    el.innerHTML =
      '<div style="border:1px solid var(--border);border-radius:8px;padding:14px 16px;background:var(--surface)">' +
      '<div class="section-title" style="margin-bottom:10px;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:var(--text-muted)">Google Ads Client Portal</div>' +
      '<button data-action="portal-create" data-id="' + esc(clientId) + '" style="padding:7px 14px;border-radius:6px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:13px;font-weight:600;font-family:inherit">Generate Portal Link</button>' +
      '</div>';
  }
}

async function portalCreate(clientId) {
  var res = await fetch(API + '/api/clients/' + clientId + '/portal-token', { method: 'POST' });
  if (!res.ok) { var e = await res.json(); alert(e.error || 'Failed'); return; }
  loadPortalSection(clientId);
}

async function portalRevoke(clientId) {
  if (!confirm('Revoke this portal link? The client will lose access immediately.')) return;
  await fetch(API + '/api/clients/' + clientId + '/portal-token', { method: 'DELETE' });
  loadPortalSection(clientId);
}

// \u2500\u2500 Client Services Grid \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

var servicesData = null;

var SERVICE_COLS = [
  {key:'weekly_email', label:'Email'},
  {key:'drip',         label:'Drip'},
  {key:'ga4',          label:'GA4'},
  {key:'gads',         label:'G Ads'},
  {key:'meta',         label:'Meta'},
  {key:'clarity',      label:'Clarity'},
  {key:'audiencelab',  label:'Int. Data'},
  {key:'pipeline',     label:'Pipeline'},
  {key:'pixel',        label:'Pixel'},
  {key:'gbp',          label:'GBP'},
  {key:'crm',          label:'Vendasta'},
  {key:'social',       label:'Social'},
  {key:'website',      label:'Website'},
  {key:'seo',          label:'SEO'},
];

var STATUS_CYCLE   = ['none','pending','active','paused','cancelled'];
var WEBSITE_CYCLE  = ['none','B','M','O'];

// ── Tool links: tool_key on a template task → where Aaron goes to run it ──
var TOOL_LINKS = {
  'intake':         { label: '/intake',           href: 'https://sprint.engageengine.cc/#intake' },
  'client-connect': { label: '/client-connect',   href: '' },
  'vendasta':       { label: 'Partner Center',    href: 'https://partners.vendasta.com' },
  'access':         { label: 'Access tab',        href: 'https://sprint.engageengine.cc/#access' },
  'services':       { label: 'Services tab',      href: 'https://sprint.engageengine.cc/#services' },
  'credentials':    { label: 'Credentials Index', href: '' },
  'register':       { label: '/clients',          href: '' },
  'gbp':            { label: 'GBP',               href: 'https://gbp-intelligence.robertlbutt.workers.dev' },
  'dvs':            { label: 'DVS',               href: '' },
  'dcd':            { label: '/demand-collapse-diagnostic', href: '' },
  'ads-audit':      { label: '/ads-audit',        href: 'https://app.engageengine.ai/ads-audit' },
  'ads-build':      { label: '/ads-build',        href: '' },
  'seo_analysis':   { label: 'SEO baseline',      href: '' },
  'page-analyzer':  { label: '/page-cro',         href: '' },
  'tracking-audit': { label: '/tracking-audit',   href: '' },
  'pixel-priority': { label: '/pixel-priority',   href: '' },
  'portal':         { label: 'Portal token',      href: '' },
  'adcheck':        { label: '/adcheck',          href: '' },
  'full_report':    { label: '/full_report',      href: '' },
  'contact_events': { label: '/contact_events',   href: '' },
  'mpgstyle':       { label: '/mpgstyle verify',  href: '' },
  'weekly_email':   { label: '/weekly-emails',    href: '' },
  'vendasta-check': { label: '/vendasta-check',   href: '' },
  'market-watch':   { label: '/market-watch',     href: '' }
};
function toolChip(key) {
  if (!key) return '';
  var t = TOOL_LINKS[key] || { label: key, href: '' };
  var title = 'Runbook: _Internal/Setup/CLIENT-ONBOARDING-RUNBOOK.md \u2192 ' + t.label;
  if (t.href) return '<a class="task-tool" href="' + t.href + '" target="_blank" rel="noopener" title="' + esc(title) + '" onclick="event.stopPropagation()">' + esc(t.label) + ' \u2197</a>';
  return '<span class="task-tool" title="' + esc(title) + '">' + esc(t.label) + '</span>';
}

// ── Client Access Board ──
var accessData = null;
var ACCESS_COLS = ['gads','ga4','gbp','meta','clarity','audiencelab','pixel','crm','weekly_email'];
async function loadAccessBoard() {
  document.getElementById('accessContent').innerHTML = '<div class="loading">Loading...</div>';
  var res = await fetch(API + '/api/access');
  if (res.status === 401) { showLoginScreen(); return; }
  accessData = await res.json();
  renderAccessBoard();
}
function renderAccessBoard() {
  if (!accessData) return;
  var rows = accessData.clients.slice();
  // red first, then not-ready-with-nothing-wanted, then green
  rows.sort(function(a,b){ var ka = a.missing.length ? 0 : (a.wanted_count ? 2 : 1); var kb = b.missing.length ? 0 : (b.wanted_count ? 2 : 1); return ka - kb || a.name.localeCompare(b.name); });
  var blocked = rows.filter(function(r){ return r.missing.length; }).length;
  var html = '<div class="services-wrap">';
  html += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">';
  html += '<div class="section-title" style="margin-bottom:0">Client Access \u2014 ' + blocked + ' of ' + rows.length + ' clients blocked</div>';
  html += '<span style="font-size:11px;color:var(--text-muted)">live from D1 \u00b7 ' + esc((accessData.generated_at||'').replace('T',' ').slice(0,16)) + '</span></div>';
  html += '<div class="ch-sub">A service turned on in Services says we want the platform. A pinned account id says we can read it. Red = wanted but not pinned \u2014 every report for that platform will say MISSING until it is fixed. The 30-Day Sprint will not start for a red client.</div>';
  html += '<div class="services-legend">';
  html += '<span><span class="svc-badge acc-ok" style="width:16px;height:16px;font-size:9px">\u2713</span> Pinned</span>';
  html += '<span><span class="svc-badge acc-missing" style="width:16px;height:16px;font-size:9px">!</span> Wanted, not pinned</span>';
  html += '<span><span class="svc-none" style="font-size:14px">\u2014</span> Not wanted</span>';
  html += '<span style="color:var(--text-muted);font-size:11px">Hover a red cell for how to fix it</span></div>';
  html += '<div class="services-table-wrap"><table class="services-table"><thead><tr><th class="svc-client-col">Client</th><th>Sprint-ready</th>';
  ACCESS_COLS.forEach(function(k){ var any = rows.find(function(r){ return r.platforms[k]; }); html += '<th>' + esc(any ? any.platforms[k].label : k) + '</th>'; });
  html += '</tr></thead><tbody>';
  rows.forEach(function(r) {
    html += '<tr><td class="svc-client-name">' + esc(r.name) + (r.has_sprint ? ' <span style="font-size:10px;color:var(--accent)" title="In the 30-Day Sprint">\u25cf</span>' : '') + '</td>';
    var rc = r.missing.length ? 'no' : (r.wanted_count ? 'yes' : 'na');
    var rt = r.missing.length ? 'Blocked: ' + r.missing.join(', ') : (r.wanted_count ? 'Ready' : 'No services on');
    html += '<td><span class="acc-ready ' + rc + '">' + esc(rt) + '</span></td>';
    ACCESS_COLS.forEach(function(k) {
      var p = r.platforms[k];
      if (!p || !p.wanted) { html += '<td><span class="svc-none">\u2014</span></td>'; return; }
      if (p.pinned) html += '<td><span class="svc-badge acc-ok" title="' + esc(p.id) + '">\u2713</span><span class="acc-id">' + esc(p.id) + '</span></td>';
      else html += '<td><span class="svc-badge acc-missing" title="' + esc(p.label + ' is ' + p.status + ' but no account id is pinned. Fix: ' + p.how) + '">!</span></td>';
    });
    html += '</tr>';
  });
  html += '</tbody></table></div>';
  html += '<div class="acc-how"><b>How a red cell turns green:</b> run <code>/client-connect "Client Name"</code> in Claude Code (it reads the agency inventories and pins HIGH-confidence matches), or paste the id into D1 by hand for Clarity and Vendasta. Full steps: Dropbox \u2192 EngageEngine \u2192 _Internal \u2192 Setup \u2192 CLIENT-ONBOARDING-RUNBOOK.md, Phase 0.</div>';
  html += '</div>';
  document.getElementById('accessContent').innerHTML = html;
}

// ── Client Health ──
var clientHealthData = null;
var CH_SIGNAL_LABELS = {google_ads_cpl:'CPL',google_ads_impressions:'Impressions',ga4_sessions:'Sessions',clarity_scroll_depth:'Scroll depth',email_open_rate:'Email opens',pixel_visitor_volume:'Pixel visitors',gbp_review_recency_days:'GBP review',meta_ctr:'Meta CTR'};
var CH_CSS = '.ch-sub{color:var(--text-dim);font-size:13px;margin-bottom:18px}'
+ '.ch-summary{display:flex;gap:12px;margin-bottom:20px}'
+ '.ch-stat{flex:1;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px 18px}'
+ '.ch-num{font-size:28px;font-weight:700;line-height:1}'
+ '.ch-lbl{font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:var(--text-dim);margin-top:6px;font-weight:600}'
+ '.ch-stat.red .ch-num{color:var(--red)}.ch-stat.amber .ch-num{color:var(--amber)}.ch-stat.green .ch-num{color:var(--green)}'
+ '.ch-row{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px 18px;margin-bottom:10px}'
+ '.ch-row-main{display:flex;align-items:center;gap:16px}'
+ '.ch-pill{font-size:20px;font-weight:700;min-width:54px;height:46px;display:flex;align-items:center;justify-content:center;border-radius:10px}'
+ '.ch-s-red{background:var(--red-bg);color:var(--red)}.ch-s-amber{background:var(--amber-bg);color:var(--amber)}.ch-s-green{background:var(--green-bg);color:var(--green)}.ch-s-none{background:transparent;color:inherit;opacity:.45;border:1px dashed currentColor}'
+ '.ch-name{flex:1}.ch-cn{font-size:16px;font-weight:700}'
+ '.ch-flags{margin-top:5px;display:flex;gap:6px;flex-wrap:wrap}'
+ '.ch-flag{font-size:11px;font-weight:600;background:var(--red-bg);color:var(--red);padding:2px 8px;border-radius:6px}'
+ '.ch-flag-none{font-size:11px;color:var(--text-muted)}'
+ '.ch-trend{font-size:11px;font-weight:700;padding:5px 13px;border-radius:20px;text-transform:uppercase;letter-spacing:.6px;color:#fff}'
+ '.ch-t-flat{background:#78716C}.ch-t-up{background:var(--green)}.ch-t-down{background:var(--amber)}.ch-t-critical{background:var(--red);box-shadow:0 0 0 3px var(--red-bg)}'
+ '.ch-chips{display:flex;gap:7px;flex-wrap:wrap;margin-top:14px;padding-top:14px;border-top:1px solid var(--border)}'
+ '.ch-chip{display:inline-flex;align-items:center;gap:6px;font-size:12px;padding:4px 9px;border-radius:7px;background:var(--surface2);border:1px solid var(--border)}'
+ '.ch-cl{color:var(--text-dim);font-weight:500}.ch-cv{font-weight:700}.ch-cd{font-size:11px;font-weight:600}'
+ '.ch-g .ch-cv{color:var(--green)}.ch-a .ch-cv{color:var(--amber)}.ch-r .ch-cv{color:var(--red)}'
+ '.ch-r .ch-cd{color:var(--red)}.ch-a .ch-cd{color:var(--amber)}';

async function loadClientHealth() {
  document.getElementById('healthContent').innerHTML = '<div class="loading">Loading...</div>';
  var res = await fetch(API + '/api/client-health');
  if (res.status === 401) { showLoginScreen(); return; }
  clientHealthData = await res.json();
  renderClientHealth();
}

function chScoreClass(score, trend) {
  if (score == null || score < 0) return 'none';
  if (trend === 'critical' || score < 60) return 'red';
  if (score < 85) return 'amber';
  return 'green';
}

function chFmtSignal(key, d) {
  var v = d.value, disp = '—';
  if (v != null) {
    if (key === 'gbp_review_recency_days') disp = Math.round(v) + 'd ago';
    else if (key === 'email_open_rate') disp = v.toFixed(1) + '%';
    else if (key === 'meta_ctr') disp = v.toFixed(2) + '%';
    else if (key === 'clarity_scroll_depth') disp = Math.round(v) + '%';
    else if (key === 'google_ads_cpl') disp = '$' + Math.round(v);
    else disp = Math.round(v).toLocaleString();
  }
  var delta = '';
  if (d.delta_pct != null) {
    var a = d.delta_pct > 0 ? '▲' : '▼';
    delta = ' <span class="ch-cd">' + a + Math.abs(d.delta_pct) + '%</span>';
  }
  var dot = ({green:'g',yellow:'a',red:'r'})[d.status] || 'n';
  return '<span class="ch-chip ch-' + dot + '"><span class="ch-cl">' + (CH_SIGNAL_LABELS[key] || key) + '</span><span class="ch-cv">' + disp + '</span>' + delta + '</span>';
}

function renderClientHealth() {
  if (!clientHealthData) return;
  var data = clientHealthData.clients || [];
  var nr = 0, na = 0, ng = 0;
  data.forEach(function(c) { var cl = chScoreClass(c.composite_score, c.trend); if (cl === 'red') nr++; else if (cl === 'amber') na++; else if (cl === 'green') ng++; });
  var html = '<style>' + CH_CSS + '</style>';
  html += '<div class="ch-sub">Daily composite health score across all clients. Updated 7am ET. Lower = at risk.' + (clientHealthData.score_date ? ' · ' + clientHealthData.score_date : '') + '</div>';
  html += '<div class="ch-summary">';
  html += '<div class="ch-stat red"><div class="ch-num">' + nr + '</div><div class="ch-lbl">Critical / At Risk</div></div>';
  html += '<div class="ch-stat amber"><div class="ch-num">' + na + '</div><div class="ch-lbl">Watch</div></div>';
  html += '<div class="ch-stat green"><div class="ch-num">' + ng + '</div><div class="ch-lbl">Healthy</div></div>';
  html += '</div>';
  if (!data.length) { html += '<div class="loading">No health scores yet. The daily job runs at 7am ET.</div>'; }
  data.forEach(function(c) {
    var cl = chScoreClass(c.composite_score, c.trend);
    var chips = '';
    for (var k in c.signals) { chips += chFmtSignal(k, c.signals[k]); }
    var flags = (c.flags && c.flags.length) ? c.flags.map(function(f) { return '<span class="ch-flag">' + esc(f) + '</span>'; }).join('') : '<span class="ch-flag-none">no flags</span>';
    var ti = ({up:'▲',flat:'—',down:'▼',critical:'⚠'})[c.trend] || '—';
    html += '<div class="ch-row"><div class="ch-row-main">';
    html += '<div class="ch-pill ch-s-' + cl + '">' + (cl === 'none' ? '\u2014' : c.composite_score) + '</div>';
    html += '<div class="ch-name"><div class="ch-cn">' + esc(c.client_name) + '</div><div class="ch-flags">' + flags + '</div></div>';
    html += '<span class="ch-trend ch-t-' + c.trend + '">' + ti + ' ' + c.trend + '</span>';
    html += '</div><div class="ch-chips">' + chips + '</div></div>';
  });
  document.getElementById('healthContent').innerHTML = html;
}

async function loadServices() {
  document.getElementById('servicesContent').innerHTML = '<div class="loading">Loading...</div>';
  var res = await fetch(API + '/api/services');
  if (res.status === 401) { showLoginScreen(); return; }
  servicesData = await res.json();
  renderServices();
}

function renderServices() {
  if (!servicesData) return;
  var html = '<div class="services-wrap">';
  html += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px">';
  html += '<div class="section-title" style="margin-bottom:0">Client Services \u2014 ' + servicesData.length + ' clients</div>';
  html += '</div>';
  html += '<div class="services-legend">';
  html += '<span><span class="svc-badge svc-active" style="width:16px;height:16px;font-size:9px">\u2713</span> Active</span>';
  html += '<span><span class="svc-badge svc-paused" style="width:16px;height:16px;font-size:10px">\u23F8</span> Paused</span>';
  html += '<span><span class="svc-badge svc-cancelled" style="width:16px;height:16px;font-size:10px">\u2715</span> Cancelled</span>';
  html += '<span><span class="svc-badge svc-pending" style="width:16px;height:16px;font-size:9px">\u23F3</span> Pending \u2014 wanted, no access yet</span>';
  html += '<span><span class="svc-none" style="font-size:14px">\u2014</span> Not active</span>';
  html += '<span style="color:var(--text-muted);font-size:11px">Click any cell to cycle status</span>';
  html += '</div>';
  html += '<div class="services-table-wrap"><table class="services-table"><thead><tr>';
  html += '<th class="svc-client-col">Client</th>';
  html += '<th class="svc-domain-col">Domain</th>';
  SERVICE_COLS.forEach(function(col) { html += '<th>' + col.label + '</th>'; });
  html += '</tr></thead><tbody>';
  servicesData.forEach(function(client) {
    html += '<tr><td class="svc-client-name">' + esc(client.name) + '</td>';
    html += '<td class="svc-domain-cell"><input class="svc-domain-input" type="text" placeholder="example.com" value="' + esc(client.domain || '') + '" data-client="' + client.id + '" data-orig="' + esc(client.domain || '') + '" onblur="saveDomain(this)" onkeydown="if(event.keyCode===13)this.blur()"></td>';
    SERVICE_COLS.forEach(function(col) {
      var svc = client.services[col.key] || {status:'none',notes:null,social_scheduled_through:null};
      html += '<td class="svc-cell" data-client="' + client.id + '" data-svc="' + col.key + '" data-status="' + (svc.status||'none') + '" onclick="cycleServiceStatus(this)">';
      html += renderSvcBadge(col.key, svc);
      html += '</td>';
    });
    html += '</tr>';
  });
  html += '</tbody></table></div></div>';
  document.getElementById('servicesContent').innerHTML = html;
}

function renderSvcBadge(key, svc) {
  var s = svc.status || 'none';
  if (s === 'none') return '<span class="svc-none">\u2014</span>';
  if (key === 'website') {
    var label = s === 'B' ? 'Burt' : s === 'M' ? 'Mktg Perf' : s === 'O' ? 'Other' : s;
    return '<span class="svc-badge svc-website" title="' + label + '">' + s + '</span>';
  }
  if (s === 'active') {
    var thru = (key === 'social' && svc.social_scheduled_through) ? '<span class="svc-thru">thru ' + svc.social_scheduled_through + '</span>' : '';
    return '<span class="svc-badge svc-active">\u2713</span>' + thru;
  }
  if (s === 'paused') {
    var info = svc.notes ? '<span class="svc-note-icon" title="' + svc.notes.replace(/"/g,"&quot;") + '">\u2139</span>' : '';
    return '<span class="svc-badge svc-paused">\u23F8</span>' + info;
  }
  if (s === 'cancelled') return '<span class="svc-badge svc-cancelled">\u2715</span>';
  if (s === 'pending') {
    var pinfo = svc.notes ? '<span class="svc-note-icon" title="' + svc.notes.replace(/"/g,"&quot;") + '">\u2139</span>' : '';
    return '<span class="svc-badge svc-pending" title="Wanted \u2014 access not confirmed">\u23F3</span>' + pinfo;
  }
  return '<span class="svc-none">\u2014</span>';
}

async function cycleServiceStatus(cell) {
  var clientId = cell.dataset.client;
  var service = cell.dataset.svc;
  var current = cell.dataset.status || 'none';
  var cycle = (service === 'website') ? WEBSITE_CYCLE : STATUS_CYCLE;
  var idx = cycle.indexOf(current);
  if (idx === -1) idx = 0;
  var next = cycle[(idx + 1) % cycle.length];

  var body = {status: next, notes: null, social_scheduled_through: null};

  if ((next === 'paused' || next === 'cancelled') && current === 'active') {
    var reason = prompt('Reason (optional):');
    if (reason === null) return;
    if (reason) body.notes = reason;
  }

  // Optimistic update
  cell.dataset.status = next;
  var client = servicesData.find(function(c) { return c.id === clientId; });
  if (client) {
    if (!client.services[service]) client.services[service] = {};
    client.services[service].status = next;
    client.services[service].notes = body.notes;
    client.services[service].social_scheduled_through = body.social_scheduled_through;
    cell.innerHTML = renderSvcBadge(service, client.services[service]);
  }

  var res = await fetch(API + '/api/services/' + clientId + '/' + service, {
    method: 'PATCH',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    showSnackbar('Update failed');
    cell.dataset.status = current;
    if (client && client.services[service]) {
      client.services[service].status = current;
      cell.innerHTML = renderSvcBadge(service, client.services[service]);
    }
  }
}

async function saveDomain(input) {
  var clientId = input.dataset.client;
  var orig = input.dataset.orig;
  var val = input.value.trim();
  if (val === orig) return;
  var res = await fetch(API + '/api/clients/' + clientId + '/domain', {
    method: 'PATCH',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify({domain: val})
  });
  if (res.ok) {
    var data = await res.json();
    input.value = data.domain || '';
    input.dataset.orig = input.value;
    var client = servicesData.find(function(c) { return c.id === clientId; });
    if (client) client.domain = data.domain;
    showSnackbar('Domain saved');
  } else {
    input.value = orig;
    showSnackbar('Failed to save domain');
  }
}

// \u2500\u2500 Maintenance tab \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

var maintData = null;

async function loadMaintenance() {
  document.getElementById('maintenanceContent').innerHTML = '<div class="loading">Loading...</div>';
  var res = await fetch(API + '/api/maintenance');
  if (res.status === 401) { showLoginScreen(); return; }
  maintData = await res.json();
  renderMaintenance();
}

function daysSince(dateStr) {
  if (!dateStr) return null;
  var d = new Date(dateStr);
  var now = new Date();
  return Math.floor((now - d) / 86400000);
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  var d = new Date(dateStr);
  var now = new Date();
  return Math.floor((d - now) / 86400000);
}

function maintFlag(days, warnAt, redAt) {
  if (days === null) return '<span class="maint-dim">\u2014</span>';
  if (days >= redAt) return '<span class="maint-flag-red">\u{1F534} ' + days + 'd ago</span>';
  if (days >= warnAt) return '<span class="maint-flag-warn">\u26A0\uFE0F ' + days + 'd ago</span>';
  return '<span class="maint-flag-ok">\u2713 ' + days + 'd ago</span>';
}

function renderMaintenance() {
  if (!maintData) return;
  var today = new Date().toISOString().slice(0, 10);
  var html = '<div class="services-wrap">';
  html += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px">';
  html += '<div class="section-title" style="margin-bottom:0">Maintenance \u2014 ' + maintData.length + ' clients</div>';
  html += '<button class="seo-check-btn" onclick="checkAllSeo()" style="padding:5px 14px;font-size:12px">Check All SEO</button>';
  html += '</div>';
  html += '<div class="maint-table-wrap"><table class="maint-table"><thead><tr>';
  html += '<th class="maint-client" style="min-width:140px">Client</th>';
  html += '<th>Website</th>';
  html += '<th>Social</th>';
  html += '<th>Last Report</th>';
  html += '<th>Last Audit</th>';
  html += '<th>SEO</th>';
  html += '<th style="min-width:160px">Notes</th>';
  html += '</tr></thead><tbody>';

  maintData.forEach(function(c) {
    html += '<tr>';
    html += '<td class="maint-client">' + esc(c.name) + '</td>';

    // Website column
    if (c.website_status === 'B' && c.domain) {
      html += '<td class="maint-wp-age" id="wp-' + c.id + '"><span class="maint-loading">checking...</span></td>';
    } else if (c.website_status === 'B' && !c.domain) {
      html += '<td><span class="maint-dim">Burt \u2014 no domain set</span></td>';
    } else {
      html += '<td><span class="maint-dim">\u2014</span></td>';
    }

    // Social column
    if (c.social_status === 'active') {
      var du = daysUntil(c.social_through);
      if (c.social_through === null) {
        html += '<td><span class="maint-flag-red">\u{1F534} no posts scheduled</span></td>';
      } else if (du < 0) {
        html += '<td><span class="maint-flag-red">\u{1F534} expired ' + Math.abs(du) + 'd ago</span></td>';
      } else if (du < 14) {
        html += '<td><span class="maint-flag-warn">\u26A0\uFE0F ' + du + 'd remaining</span></td>';
      } else {
        html += '<td><span class="maint-flag-ok">\u2713 ' + du + 'd remaining</span></td>';
      }
    } else if (c.social_status === 'paused') {
      html += '<td><span class="maint-dim">\u2014 (paused)</span></td>';
    } else {
      html += '<td><span class="maint-dim">\u2014</span></td>';
    }

    // Last Report
    var rDays = daysSince(c.last_report_date);
    html += '<td>';
    if (rDays !== null) html += maintFlag(rDays, 30, 45) + ' ';
    html += '<button class="maint-date-btn" data-client="' + c.id + '" data-field="last_report_date" data-value="' + today + '" onclick="setMaintDate(this)" title="Mark today">Today</button>';
    html += '</td>';

    // Last Audit
    var aDays = daysSince(c.last_audit_date);
    html += '<td>';
    if (aDays !== null) html += maintFlag(aDays, 90, 120) + ' ';
    html += '<button class="maint-date-btn" data-client="' + c.id + '" data-field="last_audit_date" data-value="' + today + '" onclick="setMaintDate(this)" title="Mark today">Today</button>';
    html += '</td>';

    // SEO column
    if (c.domain) {
      html += '<td id="seo-' + c.id + '"><button class="seo-check-btn" data-client="' + c.id + '" onclick="checkSeo(this)">Check</button></td>';
    } else {
      html += '<td><span class="maint-dim">\u2014</span></td>';
    }

    // Notes
    html += '<td><input class="maint-notes-input" type="text" placeholder="notes..." value="' + esc(c.maint_notes || '') + '" data-client="' + c.id + '" data-orig="' + esc(c.maint_notes || '') + '" onblur="saveMaintNotes(this)" onkeydown="if(event.keyCode===13)this.blur()"></td>';

    html += '</tr>';
  });

  html += '</tbody></table></div></div>';
  document.getElementById('maintenanceContent').innerHTML = html;

  // Kick off WP age checks for Burt sites
  maintData.forEach(function(c) {
    if (c.website_status === 'B' && c.domain) {
      fetchWpAge(c.id);
    }
  });
}

async function fetchWpAge(clientId) {
  var cell = document.getElementById('wp-' + clientId);
  if (!cell) return;
  try {
    var res = await fetch(API + '/api/maintenance/wp/' + clientId);
    var data = await res.json();
    if (data.error || !data.modified) {
      cell.innerHTML = '<span class="maint-flag-warn">\u26A0\uFE0F WP API unavailable</span>';
      return;
    }
    var days = daysSince(data.modified);
    cell.innerHTML = maintFlag(days, 60, 90);
  } catch(e) {
    cell.innerHTML = '<span class="maint-dim">error</span>';
  }
}

function checkAllSeo() {
  if (!maintData) return;
  maintData.forEach(function(c) {
    if (!c.domain) return;
    var cell = document.getElementById('seo-' + c.id);
    if (!cell) return;
    var btn = cell.querySelector('button');
    if (btn) checkSeo(btn);
  });
}

async function checkSeo(btn) {
  var clientId = btn.dataset.client;
  var cell = document.getElementById('seo-' + clientId);
  cell.innerHTML = '<span class="maint-loading">checking...</span>';
  try {
    var res = await fetch(API + '/api/maintenance/seo/' + clientId);
    var d = await res.json();
    if (d.error) { cell.innerHTML = '<span class="maint-dim">\u2014</span>'; return; }
    var out = '';
    if (d.score !== null && d.score !== undefined) {
      var cls = d.score >= 90 ? 'seo-score-g' : d.score >= 50 ? 'seo-score-y' : 'seo-score-r';
      out += '<span class="' + cls + '">\u{1F4F1}' + d.score + '</span> ';
    } else {
      out += '<span class="maint-dim">\u{1F4F1}\u2014</span> ';
    }
    if (d.hasMeta === true) {
      out += '<span class="maint-flag-ok">meta\u2713</span> ';
    } else if (d.hasMeta === false) {
      out += '<span class="maint-flag-warn">\u26A0\uFE0Fmeta</span> ';
    }
    if (d.noindex) {
      out += '<span class="maint-flag-red">\u{1F534}noindex</span>';
    } else if (d.hasMeta !== null) {
      out += '<span class="maint-flag-ok">idx\u2713</span>';
    }
    out += ' <button class="seo-check-btn" data-client="' + clientId + '" onclick="checkSeo(this)" style="margin-left:2px">\u21BB</button>';
    cell.innerHTML = out;
  } catch(e) {
    cell.innerHTML = '<span class="maint-dim">error</span>';
  }
}

async function setMaintDate(btn) {
  var clientId = btn.dataset.client;
  var field = btn.dataset.field;
  var value = btn.dataset.value;
  var body = {};
  body[field] = value;
  var res = await fetch(API + '/api/clients/' + clientId + '/maintenance', {
    method: 'PATCH',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify(body)
  });
  if (res.ok) {
    var c = maintData.find(function(x) { return x.id === clientId; });
    if (c) c[field] = value;
    renderMaintenance();
    showSnackbar('Saved');
  } else {
    showSnackbar('Failed to save');
  }
}

async function saveMaintNotes(input) {
  var clientId = input.dataset.client;
  var orig = input.dataset.orig;
  var val = input.value.trim();
  if (val === orig) return;
  var res = await fetch(API + '/api/clients/' + clientId + '/maintenance', {
    method: 'PATCH',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify({maint_notes: val})
  });
  if (res.ok) {
    input.dataset.orig = val;
    var c = maintData.find(function(x) { return x.id === clientId; });
    if (c) c.maint_notes = val;
    showSnackbar('Notes saved');
  } else {
    input.value = orig;
    showSnackbar('Failed to save');
  }
}

function fmtActivityDate(s){if(!s)return'';var d=String(s).split(' ')[0];var p=d.split('-');if(p.length===3)return p[1]+'/'+p[2]+'/'+p[0].slice(2);return d;}

async function loadClientActivity(clientId){
  var wrap=document.getElementById('clientActivity');
  if(!wrap)return;
  window._activityClientId=clientId;
  try{
    var res=await fetch(API+'/api/clients/'+clientId+'/activity');
    if(!res.ok){wrap.innerHTML='';return;}
    var data=await res.json();
    renderClientActivity(data.activity||[]);
  }catch(e){wrap.innerHTML='';}
}

async function addClientChange(){
  var id=window._activityClientId;var t=document.getElementById('changeText');var d=document.getElementById('changeDate');
  if(!id||!t||!t.value.trim())return;
  try{
    var res=await fetch(API+'/api/clients/'+id+'/change',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({date:d.value,text:t.value.trim()})});
    var out=await res.json().catch(function(){return{};});
    if(!res.ok){showSnackbar(out.error||'Failed to save');return;}
    showSnackbar('Change logged');
    loadClientActivity(id);
  }catch(e){showSnackbar('Failed to save');}
}

function renderClientActivity(rows){
  var wrap=document.getElementById('clientActivity');
  if(!wrap)return;
  var today=new Date();var td=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
  var html='<div class="section-title" style="margin-top:24px">Client Activity</div>';
  html+='<div style="display:flex;gap:8px;align-items:center;margin:8px 0 4px;flex-wrap:wrap">';
  html+='<input type="date" id="changeDate" value="'+td+'" max="'+td+'" style="padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:13px">';
  html+='<input type="text" id="changeText" placeholder="Log a change: what changed, in one line" maxlength="1000" style="flex:1;min-width:220px;padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:13px" onkeydown="if(event.key===&quot;Enter&quot;)addClientChange()">';
  html+='<button class="save-btn" onclick="addClientChange()">Add change</button>';
  html+='</div>';
  html+='<div class="activity-list">';
  for(var i=0;i<rows.length;i++){
    var r=rows[i];
    var meta=fmtActivityDate(r.created_at)+' \u00b7 '+esc(r.tool||'')+' \u00b7 '+esc(r.kind||'');
    if(r.score!==null&&r.score!==undefined&&r.score!=='')meta+=' \u00b7 '+esc(String(r.score));
    meta+=loopBadge(r);
    var summary=esc(r.summary||'');
    if(r.artifact_url)summary='<a href="'+esc(r.artifact_url)+'" target="_blank" rel="noopener">'+(summary||'View')+'</a>';
    html+='<div class="activity-item" style="padding:8px 0;border-bottom:1px solid var(--border)">';
    html+='<div style="font-size:12px;color:var(--text-dim)">'+meta+'</div>';
    if(summary)html+='<div style="font-size:14px;margin-top:2px">'+summary+'</div>';
    html+='</div>';
  }
  html+='</div>';
  wrap.innerHTML=html;
}


// -- Verdicts (Client Success Process, step 4; 2026-11-13) --------------------
var vdPeriod=new Date().toISOString().slice(0,7);
var vdData=null;
var VD_LABEL={keep:'Keep',fix:'Fix',swerve:'Swerve',kill:'Kill',too_early:'Too early',fix_tracking:'Fix tracking',on_track:'On track',behind:'Behind',reached:'Reached',not_set:'Not set'};
var VD_LINE=['on_track','behind','reached','not_set'];
var VD_OTHER=['keep','fix','swerve','kill','too_early','fix_tracking'];
function vdShift(n){var a=vdPeriod.split('-');var d=new Date(Date.UTC(Number(a[0]),Number(a[1])-1+n,1));vdPeriod=d.toISOString().slice(0,7);loadVerdicts();}
function vdMonthName(p){var a=p.split('-');return new Date(Date.UTC(Number(a[0]),Number(a[1])-1,1)).toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});}
function vdMoney(v){return (v===null||v===undefined||v==='')?'n/a':'$'+Number(v).toFixed(2);}
async function loadVerdicts(){
  var wrap=document.getElementById('verdictsContent');
  if(!wrap)return;
  wrap.innerHTML='<div class="loading">Loading...</div>';
  try{
    var res=await fetch(API+'/api/verdicts?period='+encodeURIComponent(vdPeriod));
    if(res.status===401){showLoginScreen();return;}
    if(!res.ok){wrap.innerHTML='<div class="loading">Failed to load verdicts.</div>';return;}
    vdData=await res.json();
    renderVerdicts();
  }catch(e){wrap.innerHTML='<div class="loading">Failed to load verdicts.</div>';}
}
function vdRowHtml(r){
  var choices=r.subject_type==='line'?VD_LINE:VD_OTHER;
  var h='<div class="vd-row">';
  h+='<div><div class="vd-subj">'+esc(r.subject_name||r.subject_key)+'</div><div class="vd-meta">'+esc(r.subject_type==='line'?'success line':r.subject_type)+'</div></div>';
  h+='<div class="vd-body"><span class="vd-badge vd-v-'+esc(r.verdict)+'">'+esc(VD_LABEL[r.verdict]||r.verdict)+'</span>';
  if(r.reason)h+='<div>'+esc(r.reason)+'</div>';
  if(r.action)h+='<div class="vd-do">Do: '+esc(r.action)+'</div>';
  var meta='Recheck '+esc(r.recheck_date||'');
  if(r.window_start)meta+=' &middot; window '+esc(r.window_start)+' to '+esc(r.window_end||'');
  if(r.status==='approved')meta+=' &middot; approved by '+esc(r.approved_by||'')+' '+esc((r.approved_at||'').slice(0,10));
  if(r.note)meta+=' &middot; '+esc(r.note);
  h+='<div class="vd-meta">'+meta+'</div></div>';
  h+='<div class="vd-acts">';
  if(r.status==='proposed'){
    h+='<button class="vd-btn vd-primary" data-action="vd-approve" data-id="'+r.id+'">Approve</button>';
    h+='<button class="vd-btn" data-action="vd-change" data-id="'+r.id+'">Change</button>';
  }else{
    h+='<span class="vd-meta">'+esc(r.status)+'</span>';
  }
  h+='</div>';
  if(r.status==='proposed'){
    h+='<div class="vd-edit hidden" id="vdEdit'+r.id+'"><select id="vdSel'+r.id+'">';
    for(var i=0;i<choices.length;i++){h+='<option value="'+choices[i]+'"'+(choices[i]===r.verdict?' selected':'')+'>'+VD_LABEL[choices[i]]+'</option>';}
    h+='</select><input type="date" id="vdDate'+r.id+'" value="'+esc(r.recheck_date||'')+'">';
    h+='<input class="vd-note" type="text" id="vdNote'+r.id+'" placeholder="Why the change (kept with the verdict)">';
    h+='<button class="vd-btn vd-primary" data-action="vd-approve-changed" data-id="'+r.id+'">Approve changed</button></div>';
  }
  h+='</div>';
  return h;
}
function renderVerdicts(){
  var wrap=document.getElementById('verdictsContent');
  if(!wrap)return;
  var d=vdData||{};var s=d.summary||{};
  var h='<div class="vd-head"><div class="section-title" style="margin:0">Verdicts</div>';
  h+='<div class="vd-month"><button class="vd-btn" data-action="vd-month" data-val="-1">&#8592;</button><span>'+esc(vdMonthName(vdPeriod))+'</span><button class="vd-btn" data-action="vd-month" data-val="1">&#8594;</button><a class="vd-btn" href="/api/scorecard" target="_blank" rel="noopener">Scorecard</a></div></div>';
  h+='<div class="vd-sub">Step 4 of the Client Success Process. The monthly report proposes one verdict per campaign and service; you approve. Approving as Robbie.</div>';
  h+='<div class="vd-sum">';
  h+='<div class="vd-stat"><b>'+(s.clients||0)+'</b>clients on the Routine</div>';
  h+='<div class="vd-stat"><b>'+(s.waiting||0)+'</b>waiting for you</div>';
  h+='<div class="vd-stat"><b>'+(s.approved||0)+'</b>approved this month</div>';
  h+='<div class="vd-stat"><b>'+(s.none||0)+'</b>no verdicts yet</div>';
  h+='<div class="vd-stat"><b>'+(s.with_line||0)+'</b>with a success line</div>';
  h+='<div class="vd-stat"><b>'+(s.complete||0)+'</b>month complete</div>';
  h+='<div class="vd-stat"><b>'+(s.warning_clients||0)+'</b>with warning signs</div>';
  h+='</div>';
  var sg=d.signs||[];
  if(sg.length){
    h+='<div class="vd-signs"><b>Open warning signs ('+sg.length+')</b>';
    for(var w=0;w<sg.length;w++){var g=sg[w];
      h+='<div class="vd-sign"><span>'+esc(g.client_name)+' &middot; '+esc(g.label)+(g.note?' &middot; '+esc(g.note):'')+'</span><span class="vd-meta">'+esc(g.noted_on)+(g.source==='auto'?' &middot; from verdicts':'')+'</span>';
      h+='<button class="vd-btn" data-action="vd-sign-resolve" data-id="'+g.id+'">Resolved</button></div>';}
    h+='</div>';
  }
  var od=d.overdue||[];
  if(od.length){
    h+='<div class="vd-overdue"><b>Recheck date passed, no newer verdict ('+od.length+')</b>';
    for(var j=0;j<od.length&&j<12;j++){var o=od[j];h+='<div>'+esc(o.client_name)+' &middot; '+esc(o.subject_name)+' &middot; '+esc(VD_LABEL[o.verdict]||o.verdict)+' &middot; recheck '+esc(o.recheck_date)+'</div>';}
    h+='</div>';
  }
  var cs=d.clients||[];
  for(var k=0;k<cs.length;k++){
    var c=cs[k];
    h+='<div class="vd-card vd-'+esc(c.state)+((c.signs&&c.signs.length)?' vd-warn':'')+'"><div class="vd-card-head"><div class="vd-name">'+esc(c.name)+'</div>';
    var st=c.state==='waiting'?(c.proposed+' waiting'+(c.approved?(', '+c.approved+' approved'):'')):(c.state==='approved'?(c.approved+' approved'):'No verdicts proposed yet');
    h+='<div class="vd-state">'+esc(st)+'</div>';
    if(c.complete)h+='<span class="vd-done">Month complete</span>';
    h+='<a class="vd-btn" href="/api/verdicts/prep/'+encodeURIComponent(c.id)+'" target="_blank" rel="noopener">Prep sheet</a>';
    if(c.proposed)h+='<button class="vd-btn vd-primary" data-action="vd-approve-client" data-id="'+esc(c.id)+'">Approve all '+c.proposed+'</button>';
    h+='</div>';
    if(!c.complete&&c.missing&&c.missing.length)h+='<div class="vd-missing">Still needed this month: '+esc(c.missing.join(', '))+'</div>';
    if(c.signs&&c.signs.length)h+='<div class="vd-missing">'+c.signs.length+' open warning sign'+(c.signs.length>1?'s':'')+(c.signs_recent>=2?' &middot; call the decision-maker':'')+'</div>';
    if(c.line){
      h+='<div class="vd-line">'+esc(c.line.line_text)+'</div>';
      h+='<div class="vd-cpl">Approved bar '+vdMoney(c.line.cpl_bar)+' per call or form &middot; benchmark '+vdMoney(c.line.benchmark_value)+(c.line.open_questions?' &middot; open: '+esc(c.line.open_questions):'')+'</div>';
    }else if(c.rows.length){
      h+='<div class="vd-cpl">No approved success line yet.</div>';
    }
    var lr=null;for(var q=0;q<c.rows.length;q++){if(c.rows[q].subject_type==='line'){lr=c.rows[q];break;}}
    var cp=lr&&lr.metrics&&lr.metrics.cpl;
    if(cp&&cp.actual){h+='<div class="vd-cpl">Cost per call or form this month: what it is '+vdMoney(cp.actual)+' &middot; benchmark '+vdMoney(cp.benchmark)+' &middot; approved bar '+vdMoney(cp.approved_bar)+' &middot; suggested bar '+vdMoney(cp.suggested_bar)+'</div>';}
    for(var r=0;r<c.rows.length;r++){h+=vdRowHtml(c.rows[r]);}
    h+='<div class="vd-log"><select id="vdSign'+esc(c.id)+'"><option value="">Log a warning sign...</option>';
    var lab=d.sign_labels||{};
    for(var key in lab){if(key==='line_behind'||key==='count_untrusted')continue;h+='<option value="'+key+'">'+esc(lab[key])+'</option>';}
    h+='</select><input type="text" id="vdSignNote'+esc(c.id)+'" placeholder="What happened (optional)">';
    h+='<button class="vd-btn" data-action="vd-sign-log" data-id="'+esc(c.id)+'">Log</button></div>';
    h+='</div>';
  }
  if(!cs.length)h+='<div class="loading">No clients on the Routine.</div>';
  wrap.innerHTML=h;
}
async function vdPost(url,body){
  var res=await fetch(API+url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})});
  if(res.status===401){showLoginScreen();return null;}
  var j=await res.json().catch(function(){return {};});
  if(!res.ok){alert(j.error||'Failed');return null;}
  return j;
}
async function vdSignLog(cid){
  var sel=document.getElementById('vdSign'+cid),nt=document.getElementById('vdSignNote'+cid);
  if(!sel||!sel.value){alert('Pick a warning sign first.');return;}
  var j=await vdPost('/api/warning-signs',{client_id:cid,sign:sel.value,note:nt?nt.value.trim():''});
  if(j){if(j.job_created)alert('Second warning sign in 60 days: a call-the-decision-maker job was added.');loadVerdicts();}
}
async function vdSignResolve(id){
  var why=prompt('How was it resolved? (optional)')||'';
  if(await vdPost('/api/warning-signs/'+id+'/resolve',{resolution:why}))loadVerdicts();
}
async function vdApprove(id){if(await vdPost('/api/verdicts/'+id+'/approve',{}))loadVerdicts();}
async function vdApproveClient(cid){if(await vdPost('/api/verdicts/approve-client',{client_id:cid,period:vdPeriod}))loadVerdicts();}
async function vdApproveChanged(id){
  var sel=document.getElementById('vdSel'+id),dt=document.getElementById('vdDate'+id),nt=document.getElementById('vdNote'+id);
  var body={verdict:sel?sel.value:undefined,recheck_date:dt?dt.value:undefined};
  if(nt&&nt.value.trim())body.note=nt.value.trim();
  if(await vdPost('/api/verdicts/'+id+'/approve',body))loadVerdicts();
}

// ── MP Scoreboard (Marketing Performance's own acquisition) ─────────────────
// Served inside a template literal: no regex literals, no backslash escapes, no dollar-brace.
var sbData=null;
var SB_METRICS=[['booked','Booked'],['held','Held'],['proposal_sent','Proposal sent'],['signed','Signed']];
async function loadScoreboard(){
  var wrap=document.getElementById('scoreboardContent');
  if(!wrap)return;
  wrap.innerHTML='<div class="loading">Loading...</div>';
  try{
    var res=await fetch(API+'/api/mp-scoreboard');
    if(res.status===401){showLoginScreen();return;}
    if(!res.ok){wrap.innerHTML='<div class="loading">Failed to load the scoreboard.</div>';return;}
    sbData=await res.json();
    renderScoreboard();
  }catch(e){wrap.innerHTML='<div class="loading">Failed to load the scoreboard.</div>';}
}
function sbDays(n){if(n>0)return n+' days to go';if(n===0)return'today';return Math.abs(n)+' days ago';}
function sbFmtDay(d){var t=new Date(d+'T00:00:00Z');var w=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][t.getUTCDay()];return w+' '+d;}
function renderScoreboard(){
  var wrap=document.getElementById('scoreboardContent');
  if(!wrap||!sbData)return;
  var d=sbData,p=d.progress,ch=d.channels;
  var h='<div class="section-title">MP Scoreboard &middot; our own pipeline</div>';
  h+='<div class="vd-sub">Read every Monday. Each number counts what happened in that week (Mon to Sun). Booked means a call on the calendar; a form submission alone is not a booking. As of '+esc(d.as_of)+'.</div>';
  h+='<div class="vd-sum">';
  h+='<div class="vd-stat">Target &middot; signed by '+esc(p.target.by)+'<b>'+p.target.actual+' / '+p.target.target+'</b>'+sbDays(p.target.days_left)+'</div>';
  h+='<div class="vd-stat">Milestone &middot; held calls by '+esc(p.milestone.by)+'<b>'+p.milestone.actual+' / '+p.milestone.target+'</b>'+sbDays(p.milestone.days_left)+'</div>';
  var td=p.checkpoint.to_date;
  h+='<div class="vd-stat">'+esc(p.checkpoint.label)+' &middot; '+esc(p.checkpoint.date)+'<b>'+td.booked+' booked &middot; '+td.held+' held &middot; '+td.proposal_sent+' sent &middot; '+td.signed+' signed</b>'+sbDays(p.checkpoint.days_left)+' (plan to date)</div>';
  h+='</div>';
  // Entry form
  var wkOpts='';
  for(var i=0;i<d.weeks.length;i++){var w=d.weeks[i].week_start;wkOpts+='<option value="'+esc(w)+'">Week of '+esc(sbFmtDay(w))+(w===d.this_week?' (this week)':'')+'</option>';}
  var chOpts='';
  for(var c=0;c<ch.length;c++)chOpts+='<option value="'+esc(ch[c])+'">'+esc(ch[c])+'</option>';
  h+='<div class="vd-card"><div class="vd-card-head"><div class="vd-name">Enter or edit a week</div></div>';
  h+='<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-top:10px">';
  h+='<label style="font-size:11px;color:var(--text-dim)">Week<br><select id="sbWeek" data-action="sb-form-change">'+wkOpts+'</select></label>';
  h+='<label style="font-size:11px;color:var(--text-dim)">Channel<br><select id="sbChannel" data-action="sb-form-change">'+chOpts+'</select></label>';
  for(var m=0;m<SB_METRICS.length;m++)h+='<label style="font-size:11px;color:var(--text-dim)">'+SB_METRICS[m][1]+'<br><input type="number" min="0" max="999" step="1" id="sbIn_'+SB_METRICS[m][0]+'" style="width:70px"></label>';
  h+='<button class="vd-btn" data-action="sb-save">Save</button><span id="sbMsg" style="font-size:12px;color:var(--text-dim)"></span></div></div>';
  // Plan to date by channel
  h+='<div class="section-title" style="margin-top:18px">Plan to date by channel (since '+esc(d.plan.start_week)+')</div>';
  h+='<div class="services-table-wrap" style="max-height:none;margin-bottom:18px"><table class="services-table"><thead><tr><th class="svc-client-col">Channel</th>';
  for(var m2=0;m2<SB_METRICS.length;m2++)h+='<th>'+SB_METRICS[m2][1]+'</th>';
  h+='</tr></thead><tbody>';
  for(var c2=0;c2<ch.length;c2++){var pc=d.plan_by_channel[ch[c2]];h+='<tr><td style="text-align:left">'+esc(ch[c2])+'</td>';for(var m3=0;m3<SB_METRICS.length;m3++)h+='<td>'+pc[SB_METRICS[m3][0]]+'</td>';h+='</tr>';}
  h+='<tr><td style="text-align:left;font-weight:700">Total</td>';for(var m4=0;m4<SB_METRICS.length;m4++)h+='<td style="font-weight:700">'+d.plan_totals[SB_METRICS[m4][0]]+'</td>';h+='</tr>';
  h+='</tbody></table></div>';
  // Weekly tables, newest first. Every week shows, zeros included.
  h+='<div class="section-title">By week (newest first)</div>';
  for(var k=0;k<d.weeks.length;k++){
    var wk=d.weeks[k];
    h+='<div class="vd-card"><div class="vd-card-head"><div class="vd-name">Week of '+esc(sbFmtDay(wk.week_start))+' to '+esc(sbFmtDay(wk.week_end))+(wk.week_start===d.this_week?' &middot; this week':'')+'</div>';
    h+='<span style="font-size:12px;color:var(--text-dim)">'+(wk.entered?'updated '+esc(wk.updated_at)+' UTC':'nothing entered: all 0')+'</span></div>';
    h+='<div class="services-table-wrap" style="max-height:none;margin-top:10px"><table class="services-table"><thead><tr><th class="svc-client-col"></th>';
    for(var c3=0;c3<ch.length;c3++)h+='<th><span class="allwork-editable-cell" data-action="sb-pick" data-id="'+esc(wk.week_start)+'" data-val="'+esc(ch[c3])+'" title="Edit this week and channel">'+esc(ch[c3])+'</span></th>';
    h+='<th>Total</th></tr></thead><tbody>';
    for(var m5=0;m5<SB_METRICS.length;m5++){
      var key=SB_METRICS[m5][0];
      h+='<tr><td style="text-align:left">'+SB_METRICS[m5][1]+'</td>';
      for(var c4=0;c4<ch.length;c4++)h+='<td>'+wk.channels[ch[c4]][key]+'</td>';
      h+='<td style="font-weight:700">'+wk.totals[key]+'</td></tr>';
    }
    h+='</tbody></table></div></div>';
  }
  wrap.innerHTML=h;
  sbFillForm();
}
function sbFillForm(){
  if(!sbData)return;
  var w=document.getElementById('sbWeek'),c=document.getElementById('sbChannel');
  if(!w||!c)return;
  var wk=null;
  for(var i=0;i<sbData.weeks.length;i++)if(sbData.weeks[i].week_start===w.value)wk=sbData.weeks[i];
  var cur=wk?wk.channels[c.value]:null;
  for(var m=0;m<SB_METRICS.length;m++){var inp=document.getElementById('sbIn_'+SB_METRICS[m][0]);if(inp)inp.value=cur?cur[SB_METRICS[m][0]]:0;}
}
function sbPick(week,channel){
  var w=document.getElementById('sbWeek'),c=document.getElementById('sbChannel');
  if(!w||!c)return;
  w.value=week;c.value=channel;sbFillForm();
  w.scrollIntoView({behavior:'smooth',block:'center'});
}
async function sbSave(btn){
  var msg=document.getElementById('sbMsg');
  var body={week_start:document.getElementById('sbWeek').value,channel:document.getElementById('sbChannel').value};
  for(var m=0;m<SB_METRICS.length;m++){var v=document.getElementById('sbIn_'+SB_METRICS[m][0]).value;body[SB_METRICS[m][0]]=v===''?0:Number(v);}
  try{
    var res=await fetch(API+'/api/mp-scoreboard',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(res.status===401){showLoginScreen();return;}
    var j=await res.json().catch(function(){return {};});
    if(!res.ok){if(msg)msg.textContent=j.error||'Save failed';if(btn)btn.disabled=false;return;}
    await loadScoreboard();
    var w=document.getElementById('sbWeek'),c=document.getElementById('sbChannel');
    if(w&&c){w.value=body.week_start;c.value=body.channel;sbFillForm();}
    var m2=document.getElementById('sbMsg');if(m2)m2.textContent='Saved '+body.channel+', week of '+body.week_start;
  }catch(e){if(msg)msg.textContent='Save failed';if(btn)btn.disabled=false;}
}

// ── Cloud Agent Feed (engageengine-agents) ─────────────────
var agentsFeedData=[];

async function loadAgentsFeed(){
  var wrap=document.getElementById('agentsContent');
  if(!wrap)return;
  wrap.innerHTML='<div class="loading">Loading...</div>';
  try{
    var res=await fetch(API+'/api/agents');
    if(res.status===401){showLoginScreen();return;}
    if(!res.ok){wrap.innerHTML='<div class="loading">Failed to load agents.</div>';return;}
    var data=await res.json();
    agentsFeedData=data.agents||[];
    renderAgentsFeed();
  }catch(e){wrap.innerHTML='<div class="loading">Failed to load agents.</div>';}
}

function agentAgo(ts){
  if(!ts)return'';
  var s=Math.max(0,Math.round((Date.now()-ts)/1000));
  if(s<60)return s+'s ago';
  var m=Math.round(s/60);
  if(m<60)return m+'m ago';
  var h=Math.round(m/60);
  if(h<24)return h+'h ago';
  return Math.round(h/24)+'d ago';
}

function renderAgentsFeed(){
  var wrap=document.getElementById('agentsContent');
  if(!wrap)return;
  var rows=agentsFeedData||[];
  var meta={launched:['Launched','#8668ff'],active:['Working','#00a1b3'],quiet:['Quiet','#ed6300'],completed:['Done','#0071e3'],error:['Error','#b64400']};
  var html='<div class="section-title">Cloud Agents</div>';
  html+='<div style="font-size:13px;color:var(--text-dim);margin-bottom:14px">Live status from claude.ai/code cloud runs reporting to the engageengine-agents feed.</div>';
  if(!rows.length){
    html+='<div class="loading">No agent runs yet.</div>';
    wrap.innerHTML=html;
    return;
  }
  html+='<div class="activity-list">';
  for(var k=0;k<rows.length;k++){
    var r=rows[k];
    var m=meta[r.view_state]||meta.active;
    html+='<div class="activity-item" style="padding:10px 12px;margin-bottom:10px;border:1px solid var(--border);border-left:4px solid '+m[1]+';border-radius:10px;background:var(--surface)">';
    html+='<div style="font-size:12px;color:var(--text-dim)"><span style="color:'+m[1]+';font-weight:600">'+m[0]+'</span> · '+agentAgo(r.last_event_at||r.created_at)+(r.repos?' · '+esc(r.repos):'')+'</div>';
    html+='<div style="font-size:14px;font-weight:600;margin-top:3px">'+esc(r.title||r.run_id)+'</div>';
    if(r.detail)html+='<div style="font-size:13px;color:var(--text-dim);margin-top:2px">'+esc(r.detail)+'</div>';
    var links='';
    if(r.session_url)links+='<a href="'+esc(r.session_url)+'" target="_blank" rel="noopener" style="color:var(--accent);font-size:12px;margin-right:12px">Open session ↗</a>';
    if(r.pr_urls){var prs=String(r.pr_urls).split(',').join(' ').split(' ');for(var p=0;p<prs.length;p++){if(prs[p])links+='<a href="'+esc(prs[p])+'" target="_blank" rel="noopener" style="color:var(--accent);font-size:12px;margin-right:12px">PR ↗</a>';}}
    if(links)html+='<div style="margin-top:8px">'+links+'</div>';
    html+='</div>';
  }
  html+='</div>';
  wrap.innerHTML=html;
}

// ── Firm-wide Activity Feed ─────────────────────────────────

async function loadActivityFeed(){
  var wrap=document.getElementById('activityContent');
  if(!wrap)return;
  wrap.innerHTML='<div class="loading">Loading...</div>';
  try{
    var qs=activityToolFilter?('?tool='+encodeURIComponent(activityToolFilter)):'';
    var res=await fetch(API+'/api/activity'+qs);
    if(res.status===401){showLoginScreen();return;}
    if(!res.ok){wrap.innerHTML='<div class="loading">Failed to load activity.</div>';return;}
    var data=await res.json();
    activityFeedData=data.activity||[];
    try{
      var dueRes=await fetch(API+'/api/activity/due');
      if(dueRes.ok){var dueData=await dueRes.json();activityDueData=dueData.due||[];activityScoreboard=dueData.scoreboard||{};}
    }catch(e2){activityDueData=[];}
    renderActivityFeed();
  }catch(e){wrap.innerHTML='<div class="loading">Failed to load activity.</div>';}
}

function renderActivityFeed(){
  var wrap=document.getElementById('activityContent');
  if(!wrap)return;
  var rows=activityFeedData||[];
  var tools=[];
  for(var i=0;i<rows.length;i++){
    var t=rows[i].tool||'';
    if(t&&tools.indexOf(t)===-1)tools.push(t);
  }
  tools.sort();
  var html='';
  var due=activityDueData||[];
  var sb=activityScoreboard||{};
  var reviewed=(sb.confirmed||0)+(sb.missed||0)+(sb.partial||0);
  if(due.length||reviewed){
    html+='<div class="section-title">The Loop — What Happened Next?</div>';
    if(reviewed){
      var hitPct=Math.round(((sb.confirmed||0)+(sb.partial||0)*0.5)/reviewed*100);
      html+='<div style="font-size:13px;color:var(--text-dim);margin-bottom:10px">Scoreboard: '+(sb.confirmed||0)+' confirmed · '+(sb.partial||0)+' partial · '+(sb.missed||0)+' missed — <strong style="color:var(--text)">'+hitPct+'% hit rate</strong> ('+reviewed+' reviewed)</div>';
    }
    if(!due.length){
      html+='<div style="font-size:13px;color:var(--text-dim);margin-bottom:20px">Nothing due for review. New predictions come back here on their review date.</div>';
    }
    for(var d=0;d<due.length;d++){
      var q=due[d];
      var qmeta=esc(q.client_name||'—')+' · '+esc(q.tool||'')+' · logged '+fmtActivityDate(q.created_at)+' · due '+fmtActivityDate(q.review_at);
      html+='<div class="activity-item" style="padding:10px 12px;margin-bottom:10px;border:1px solid var(--border);border-left:4px solid var(--accent);border-radius:10px;background:var(--surface)">';
      html+='<div style="font-size:12px;color:var(--text-dim)">'+qmeta+'</div>';
      if(q.summary)html+='<div style="font-size:14px;margin-top:2px">'+(q.artifact_url?'<a href="'+esc(q.artifact_url)+'" target="_blank" rel="noopener">'+esc(q.summary)+'</a>':esc(q.summary))+'</div>';
      if(q.expected_outcome)html+='<div style="font-size:13px;margin-top:4px"><strong>Predicted:</strong> '+esc(q.expected_outcome)+'</div>';
      html+='<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">';
      html+='<button data-action="loop-outcome" data-id="'+q.id+'" data-val="confirmed" style="background:#16A34A;color:#fff;border:none;padding:5px 12px;border-radius:6px;font-size:12px;cursor:pointer">Confirmed</button>';
      html+='<button data-action="loop-outcome" data-id="'+q.id+'" data-val="partial" style="background:#D97706;color:#fff;border:none;padding:5px 12px;border-radius:6px;font-size:12px;cursor:pointer">Partial</button>';
      html+='<button data-action="loop-outcome" data-id="'+q.id+'" data-val="missed" style="background:#DC2626;color:#fff;border:none;padding:5px 12px;border-radius:6px;font-size:12px;cursor:pointer">Missed</button>';
      html+='<button data-action="loop-outcome" data-id="'+q.id+'" data-val="na" style="background:var(--surface2);color:var(--text-dim);border:1px solid var(--border);padding:5px 12px;border-radius:6px;font-size:12px;cursor:pointer">N/A</button>';
      html+='</div></div>';
    }
    html+='<div style="height:16px"></div>';
  }
  html+='<div class="section-title">Firm-Wide Activity</div>';
  html+='<div style="margin-bottom:14px">';
  html+='<select data-action="activity-filter-tool" style="background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:6px 10px;border-radius:6px;font-size:13px;outline:none">';
  html+='<option value=""'+(activityToolFilter===''?' selected':'')+'>All tools</option>';
  for(var j=0;j<tools.length;j++){
    var tv=tools[j];
    html+='<option value="'+esc(tv)+'"'+(activityToolFilter===tv?' selected':'')+'>'+esc(tv)+'</option>';
  }
  html+='</select>';
  html+='</div>';
  if(!rows.length){
    html+='<div class="loading">No activity yet.</div>';
    wrap.innerHTML=html;
    return;
  }
  html+='<div class="activity-list">';
  for(var k=0;k<rows.length;k++){
    var r=rows[k];
    var meta=fmtActivityDate(r.created_at)+' \u00b7 '+esc(r.client_name||'\u2014')+' \u00b7 '+esc(r.tool||'')+' \u00b7 '+esc(r.kind||'');
    if(r.score!==null&&r.score!==undefined&&r.score!=='')meta+=' \u00b7 '+esc(String(r.score));
    var summary=esc(r.summary||'');
    if(r.artifact_url)summary='<a href="'+esc(r.artifact_url)+'" target="_blank" rel="noopener">'+(summary||'View')+'</a>';
    html+='<div class="activity-item" style="padding:8px 0;border-bottom:1px solid var(--border)">';
    html+='<div style="font-size:12px;color:var(--text-dim)">'+meta+loopBadge(r)+'</div>';
    if(summary)html+='<div style="font-size:14px;margin-top:2px">'+summary+'</div>';
    if(r.expected_outcome&&!r.outcome_status)html+='<div style="font-size:12px;color:var(--text-dim);margin-top:2px">Predicted: '+esc(r.expected_outcome)+(r.review_at?' (review '+fmtActivityDate(r.review_at)+')':'')+'</div>';
    if(r.outcome_note)html+='<div style="font-size:12px;color:var(--text-dim);margin-top:2px">Outcome: '+esc(r.outcome_note)+'</div>';
    html+='</div>';
  }
  html+='</div>';
  wrap.innerHTML=html;
}

function loopBadge(r){
  if(!r||!r.outcome_status)return'';
  var colors={confirmed:'#16A34A',partial:'#D97706',missed:'#DC2626',na:'#78716C'};
  var labels={confirmed:'CONFIRMED',partial:'PARTIAL',missed:'MISSED',na:'N/A'};
  var c=colors[r.outcome_status]||'#78716C';
  return' <span style="color:'+c+';font-weight:700;font-size:11px;letter-spacing:0.5px">'+(labels[r.outcome_status]||'')+'</span>';
}

async function recordLoopOutcome(id,status){
  var note=window.prompt('What actually happened? (optional note)','');
  if(note===null)return;
  try{
    var res=await fetch(API+'/api/activity/'+id+'/outcome',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:status,note:note})});
    if(res.ok){showSnackbar('Outcome recorded');loadActivityFeed();}
    else{showSnackbar('Failed to record outcome');}
  }catch(e){showSnackbar('Failed to record outcome');}
}

// \u2500\u2500 Init \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

${authed ? "loadDashboard();" : "// Not authed \u2014 wait for login"}
<\/script>
</body>
</html>`;
}
__name(getHTML, "getHTML");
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

