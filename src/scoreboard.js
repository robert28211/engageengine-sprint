// Marketing Performance's own pipeline scoreboard.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.
import { __name, json } from "./lib.js";
import { isDay } from "./verdicts.js";

// ── MP Scoreboard: Marketing Performance's OWN client acquisition (2026-11-24) ──
// Weekly counts per channel, entered by hand. Every number is events that happened in
// that week (Mon-Sun). Booked = a call on the calendar, never a bare form submission.
export const MP_CHANNELS = ["Email", "Newsletter", "LinkedIn", "Facebook/Instagram ad", "YouTube", "Google search", "Referral", "Other", "Unknown"];
export const MP_METRICS = ["booked", "held", "proposal_sent", "signed"];
export const MP_PLAN = {
  start_week: "2026-11-23",
  checkpoint: { date: "2026-12-24", label: "Day-30 checkpoint" },
  milestone: { metric: "held", target: 6, by: "2027-01-25", label: "6 held calls" },
  target: { metric: "signed", target: 3, by: "2027-02-22", label: "3 signed" }
};
export function mpIsMonday(d) {
  if (!isDay(d)) return false;
  const t = new Date(d + "T00:00:00Z");
  return !isNaN(t) && t.getUTCDay() === 1 && t.toISOString().slice(0, 10) === d;
}
export function mpMondayOf(d) {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}
export function mpAddDays(d, n) {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
export async function handleMpScoreboard(request, env) {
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
export async function handleMpScoreboardSave(request, env) {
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
