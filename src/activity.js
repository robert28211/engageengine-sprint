// The client activity record: ingest from other tools, feeds, follow-ups due, and outcomes.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.
import { __name, json } from "./lib.js";
import { routineFirmClientId, routinePeriodKey } from "./routines.js";

export function normActivityDomain(d) {
  if (!d) return null;
  return String(d).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim() || null;
}
__name(normActivityDomain, "normActivityDomain");
export async function handleActivityIngest(request, env) {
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
export async function handleClientActivity(request, env, clientId) {
  const rows = await env.DB.prepare(
    "SELECT id, client_id, client_name, tool, kind, score, summary, artifact_url, created_at, expected_outcome, review_at, outcome_status, outcome_note FROM client_activity WHERE client_id = ?1 ORDER BY created_at DESC LIMIT 100"
  ).bind(String(clientId)).all();
  return json({ activity: rows.results || [] });
}
__name(handleClientActivity, "handleClientActivity");
export async function handleActivityFeed(request, env) {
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
export async function handleAgentsFeed(request, env) {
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
export async function handleActivityDue(request, env) {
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
export async function handleActivityOutcome(request, env, activityId) {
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
