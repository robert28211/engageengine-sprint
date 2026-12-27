// Routine: recurring-work generation, the cleanup of superseded tasks, the Routine board, and its heartbeat.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.
import { __name, genId, json } from "./lib.js";
import { SVC_ON_SQL } from "./services.js";

export const FIRM_CLIENT_NAME = "Marketing Performance";
export async function routineFirmClientId(env) {
  const r = await env.DB.prepare("SELECT id FROM sprint_clients WHERE name=? AND archived=0 LIMIT 1").bind(FIRM_CLIENT_NAME).first().catch(() => null);
  return r ? r.id : null;
}
__name(routineFirmClientId, "routineFirmClientId");
export function routineAddDays(today, n) {
  const d = new Date(today + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().split("T")[0];
}
__name(routineAddDays, "routineAddDays");
export function routineIsoWeek(today) {
  const d = new Date(today + "T00:00:00Z");
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThu.getTime()) / 864e5 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return d.getUTCFullYear() + "-W" + String(week).padStart(2, "0");
}
__name(routineIsoWeek, "routineIsoWeek");
export function routinePeriodKey(cadence, today) {
  if (cadence === "weekly") return routineIsoWeek(today);
  if (cadence === "monthly") return today.slice(0, 7);
  if (cadence === "45day") return "45-" + Math.floor(new Date(today + "T00:00:00Z").getTime() / 864e5 / 45);
  return today;
}
__name(routinePeriodKey, "routinePeriodKey");
export async function generateRoutineJobs(env, opts = {}) {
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
export async function reapSupersededRoutineTasks(env) {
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
export async function handleRoutineGenerate(request, env) {
  const body = await request.json().catch(() => ({}));
  const report = await generateRoutineJobs(env, { client_id: body.client_id || null, dry_run: !!body.dry_run });
  return json({ ok: true, created: report.filter((r) => r.action === "created").length, count: report.length, report });
}
__name(handleRoutineGenerate, "handleRoutineGenerate");
export async function handleRoutineStatus(request, env) {
  const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  const tmpls = (await env.DB.prepare("SELECT id, name, cadence, applies_when, sort_order FROM sprint_templates WHERE is_routine=1 ORDER BY sort_order").all()).results;
  const gen = (await env.DB.prepare("SELECT template_id, COUNT(*) n, MAX(period_key) last_period, MAX(created_at) last_at FROM routine_generation GROUP BY template_id").all()).results;
  const byT = {};
  for (const g of gen) byT[g.template_id] = g;
  const out = tmpls.map((t) => ({ ...t, generated_total: byT[t.id]?.n || 0, last_period: byT[t.id]?.last_period || null, last_at: byT[t.id]?.last_at || null }));
  return json({ today, templates: out });
}
__name(handleRoutineStatus, "handleRoutineStatus");
export async function handleRoutineBoard(request, env) {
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
export async function handleRoutineClientToggle(request, env, clientId) {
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
export async function handleRoutineJobTasks(request, env, jobId) {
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
// Same table the Gmail poll reports to, so the existing heartbeat watch sees the
// Routine engine too: last_ok goes stale after 26h if the daily run stops or fails.
export async function writeRoutineHeartbeat(env, errorMessage, meta) {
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
