// Clients, team, daily logs, templates, jobs and tasks, plus the dashboard and All Work views built from them.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.
import { __name, genId, json } from "./lib.js";
import { routineFirmClientId } from "./routines.js";

// Decide-or-kill: an open task nobody has touched in 14+ days and that isn't
// scheduled for later is stuck. It gets a forced choice (do today / shrink /
// kill) instead of rotting quietly. Any edit resets updated_at, so re-dating
// or rewording counts as a decision. Routine cadence tasks are excluded: the
// reaper owns those. Blocked tasks are excluded: they are waiting on someone
// named, not rotting. Expects sprint_tasks aliased as t.
export const STALE_TASK_SQL = `t.status='Not Started'
  AND COALESCE(t.blocked_by,'') = ''
  AND date(t.updated_at) <= date('now','-14 days')
  AND (t.due_date IS NULL OR t.due_date = '' OR t.due_date <= date('now'))
  AND NOT EXISTS (SELECT 1 FROM routine_generation rg WHERE rg.job_id = t.job_id)`;
export async function handleDashboard(request, env) {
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
export async function handleAllWork(request, env) {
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
export async function handleClientsList(request, env) {
  const clients = await env.DB.prepare(
    `SELECT * FROM sprint_clients WHERE archived=0 ORDER BY name`
  ).all();
  return json(clients.results);
}
__name(handleClientsList, "handleClientsList");
export async function handleClientGet(request, env, clientId) {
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
export async function handleClientCreate(request, env) {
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
export async function handleClientUpdate(request, env, clientId) {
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
export async function handleClientArchive(request, env, clientId) {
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
export async function handleClientNotes(request, env, clientId) {
  const body = await request.json().catch(() => ({}));
  const notes = body.notes || "";
  await env.DB.prepare(
    `UPDATE sprint_clients SET notes=?, updated_at=date('now') WHERE id=?`
  ).bind(notes, clientId).run();
  return json({ success: true });
}
__name(handleClientNotes, "handleClientNotes");
export async function handleTeamList(request, env) {
  const team = await env.DB.prepare(`SELECT * FROM sprint_team ORDER BY name`).all();
  return json(team.results);
}
__name(handleTeamList, "handleTeamList");
export async function handleTeamCreate(request, env) {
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
export async function handleTeamDelete(request, env, id) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE sprint_tasks SET assigned_to=NULL WHERE assigned_to=(SELECT name FROM sprint_team WHERE id=?)`).bind(id),
    env.DB.prepare(`DELETE FROM sprint_team WHERE id=?`).bind(id)
  ]);
  return json({ success: true });
}
__name(handleTeamDelete, "handleTeamDelete");
export async function handleTeamMember(request, env, encodedName) {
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
export async function handleLogCreate(request, env) {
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
export async function handleLogDelete(request, env, logId) {
  await env.DB.prepare(`DELETE FROM sprint_logs WHERE id = ?`).bind(logId).run();
  return json({ ok: true });
}
__name(handleLogDelete, "handleLogDelete");
export async function handleTemplatesList(request, env) {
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
export async function handleJobCreate(request, env) {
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
export async function handleJobStatus(request, env, jobId, status) {
  await env.DB.prepare(`UPDATE sprint_jobs SET status=?, updated_at=date('now') WHERE id=?`).bind(status, jobId).run();
  return json({ success: true });
}
__name(handleJobStatus, "handleJobStatus");
export async function handleJobAssign(request, env, jobId) {
  const body = await request.json().catch(() => ({}));
  await env.DB.prepare(`UPDATE sprint_jobs SET assigned_to=?, updated_at=date('now') WHERE id=?`).bind(body.assigned_to || "", jobId).run();
  return json({ success: true });
}
__name(handleJobAssign, "handleJobAssign");
export async function handleJobUpdate(request, env, jobId) {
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
export async function handleTaskCreate(request, env) {
  const body = await request.json().catch(() => ({}));
  const id = genId("task");
  const taskId = `manual-${body.job_id}-${Date.now()}`;
  await env.DB.prepare(
    `INSERT INTO sprint_tasks (id, job_id, client_id, task_id, notes, status, assigned_to, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'Not Started', ?, ?, date('now'), date('now'))`
  ).bind(id, body.job_id, body.client_id, taskId, body.notes, body.assigned_to || "", body.due_date || "").run();
  return json({ success: true, id });
}
__name(handleTaskCreate, "handleTaskCreate");
export async function handleTaskUpdate(request, env, taskId) {
  const body = await request.json().catch(() => ({}));
  await env.DB.prepare(
    `UPDATE sprint_tasks SET notes=?, assigned_to=?, due_date=?, updated_at=date('now') WHERE id=?`
  ).bind(body.notes || "", body.assigned_to || "", body.due_date || "", taskId).run();
  return json({ success: true });
}
__name(handleTaskUpdate, "handleTaskUpdate");
export async function handleTaskDelete(request, env, taskId) {
  await env.DB.prepare(`DELETE FROM sprint_tasks WHERE id=?`).bind(taskId).run();
  return json({ success: true });
}
__name(handleTaskDelete, "handleTaskDelete");
export async function handleTaskStatus(request, env, taskId, status) {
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
export async function handleTaskBlock(request, env, taskId) {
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
export async function handleTaskUnblock(request, env, taskId) {
  await env.DB.prepare(
    `UPDATE sprint_tasks SET blocked_by='', blocked_reason='', blocked_at='', updated_at=date('now') WHERE id=?`
  ).bind(taskId).run();
  return json({ success: true });
}
__name(handleTaskUnblock, "handleTaskUnblock");
export async function handleClientDomain(request, env, clientId) {
  const body = await request.json().catch(() => ({}));
  const domain = (body.domain || "").trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  await env.DB.prepare(
    `UPDATE sprint_clients SET domain=?, updated_at=datetime('now') WHERE id=?`
  ).bind(domain || null, clientId).run();
  return json({ success: true, domain });
}
__name(handleClientDomain, "handleClientDomain");
// Manual changelog entry: a dated change that never came up in a meeting or email.
// tool "manual" / kind "change" — internal only (ledger.WORK_TOOLS never reads it).
export async function handleClientChange(request, env, clientId) {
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
