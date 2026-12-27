// The 30-day Sprint: checklist, activation, and graduating a client to Routine.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.
import { __name, genId, json } from "./lib.js";
import { generateRoutineJobs } from "./routines.js";
import { accessRows } from "./services.js";

export async function handleSprintGet(request, env, clientId) {
  const items = await env.DB.prepare(
    `SELECT * FROM sprint_checklist WHERE client_id=?`
  ).bind(clientId).all();
  return json({ items: items.results });
}
__name(handleSprintGet, "handleSprintGet");
export async function handleSprintToggle(request, env) {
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
export async function handleSprintActivate(request, env) {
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
export async function handleSprintDeactivate(request, env) {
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
