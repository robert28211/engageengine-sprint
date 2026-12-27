// The client portal: token management, the data it shows, the ad-data push it reads, and its two pages.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.
import { __name, genId, json } from "./lib.js";

export async function handlePushAdData(request, env) {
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
export async function handlePortal(request, env, token) {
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
export async function handlePortalData(request, env, token) {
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
export async function handlePortalTokenGet(request, env, clientId) {
  const token = await env.DB.prepare(
    "SELECT * FROM client_portal_tokens WHERE client_id=? AND revoked=0 ORDER BY created_at DESC LIMIT 1"
  ).bind(clientId).first();
  return json({ token: token || null });
}
__name(handlePortalTokenGet, "handlePortalTokenGet");
export async function handlePortalTokenCreate(request, env, clientId) {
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
export async function handlePortalTokenRevoke(request, env, clientId) {
  await env.DB.prepare(
    "UPDATE client_portal_tokens SET revoked=1 WHERE client_id=? AND revoked=0"
  ).bind(clientId).run();
  return json({ success: true });
}
__name(handlePortalTokenRevoke, "handlePortalTokenRevoke");
export function getPortalNotFoundHTML() {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dashboard Not Found</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#F8F7F4;display:flex;align-items:center;justify-content:center;min-height:100vh}.card{background:#fff;border:1px solid #E5E2DB;border-radius:12px;padding:40px;text-align:center;max-width:380px}h2{font-size:18px;margin-bottom:8px}p{color:#6B6963;font-size:14px;line-height:1.5}</style>
</head><body><div class="card"><h2>Dashboard Link Not Found</h2><p>This link is invalid or has been revoked. Please contact your account manager for an updated link.</p></div></body></html>`;
}
__name(getPortalNotFoundHTML, "getPortalNotFoundHTML");
export function getPortalHTML(token, clientName) {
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
