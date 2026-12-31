// The Services switchboard: what each client buys, access status, health, maintenance, and the roster other tools read.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.
import { __name, json } from "./lib.js";

// ── Client Access Board ──────────────────────────────────────────────────────
// A service flipped on in client_services says we WANT the platform. A row in
// client_platform_ids says we can actually QUERY it. The gap between the two is
// exactly the hole Charlotte Dumpster Rentals sat in for 30 days (GA4-only
// footprint, "no Google Ads customer id", "not in the GBP roster"). This board
// shows the gap per client, and the sprint-start gate refuses while it is open.
export const ACCESS_PINS = [
  { service: "gads",        col: "gads_cid",      label: "Google Ads",     how: "/client-connect (MCC inventory) or paste the 10-digit customer id" },
  { service: "ga4",         col: "ga4_pid",       label: "GA4",            how: "/client-connect (GA4 property list) — access must be granted to marketingperformancemcc@gmail.com first" },
  { service: "gbp",         col: "gbp_locations", label: "GBP",            how: "/client-connect (gbp-intelligence sync) — client must add the agency as a Manager first" },
  { service: "meta",        col: "meta_aid",      label: "Meta",           how: "/client-connect (ad account list) — client must grant partner access in Business Manager first" },
  { service: "clarity",     col: "clarity_pid",   label: "Clarity",        how: "hand-entered: project id from the Clarity dashboard + per-client token via clarity_token.py" },
  { service: "audiencelab", col: "al_id",         label: "Intent data",    how: "/client-connect (audience list) — audience must exist in AudienceLab first" },
  // alt: a pixel read straight from the AudienceLab API (no sheet) counts as pinned too. Those
  // clients must keep pixel_file_id EMPTY, or weekly-emails switches them to the sheet path. (2026-12-31)
  { service: "pixel",       col: "pixel_file_id", alt: "al_pixel_uuid", label: "Pixel", how: "/client-connect (shared pixel-sheets folder), or for a pixel read straight from AudienceLab save its pixel id in al_pixel_uuid" }
];
export const WANTED_STATUSES = /* @__PURE__ */ new Set(["active", "pending", "paused"]);
export async function accessRows(env, onlyClientId) {
  const where = onlyClientId ? "WHERE c.archived=0 AND c.id=?" : "WHERE c.archived=0";
  const q = env.DB.prepare(`SELECT c.id, c.name, c.has_sprint, c.on_routine, c.vendasta_account_id, c.domain,
      p.gads_cid, p.ga4_pid, p.gbp_locations, p.meta_aid, p.clarity_pid, p.al_id, p.pixel_file_id, p.al_pixel_uuid, p.contact_email, p.updated_at AS pins_updated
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
      if (pin.alt && !(raw && String(raw).trim())) raw = c[pin.alt];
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
export async function handleAccessBoard(request, env) {
  const rows = await accessRows(env, null);
  return json({ generated_at: (/* @__PURE__ */ new Date()).toISOString(), clients: rows });
}
__name(handleAccessBoard, "handleAccessBoard");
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
export const SVC_ON_SQL = "(status='active' OR (service='website' AND status IN ('B','M','O')))";
export async function handleClientHealth(request, env) {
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
export async function handleServicesList(request, env) {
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
export async function handleHarnessRoster(request, env) {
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
export async function handleServiceUpdate(request, env, clientId, service) {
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
export async function handleMaintenanceList(request, env) {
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
export async function handleMaintenanceWp(request, env, clientId) {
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
export async function handleMaintenanceSeo(request, env, clientId) {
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
export async function handleClientMaintenance(request, env, clientId) {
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
export async function handleRoster(request, env) {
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
