// Client Operations worker (Sprint Tracker). This file is the switchboard only:
// the route table, then the request and scheduled entry points. Each domain lives in its own file in src/.
// src/worker.js
import { getHTML } from "./page.js";
import { handleActivityDue, handleActivityFeed, handleActivityIngest, handleActivityOutcome, handleAgentsFeed, handleClientActivity } from "./activity.js";
import { handleAuditClients, handleAuditLatest, handleAuditRun, handleAuditViewPage } from "./audits.js";
import { authMiddleware, handleLogin } from "./auth.js";
import { handleAllWork, handleClientArchive, handleClientChange, handleClientCreate, handleClientDomain, handleClientGet, handleClientNotes, handleClientUpdate, handleClientsList, handleDashboard, handleJobAssign, handleJobCreate, handleJobStatus, handleJobUpdate, handleLogCreate, handleLogDelete, handleTaskBlock, handleTaskCreate, handleTaskDelete, handleTaskStatus, handleTaskUnblock, handleTaskUpdate, handleTeamCreate, handleTeamDelete, handleTeamList, handleTeamMember, handleTemplatesList } from "./clients.js";
import { handleAssistant, handleGmailAuth, handleGmailCallback, handleGmailPollNow, handleGmailStatus, handleIntakeBulkDismiss, handleIntakeChat, handleIntakeConfirm, handleIntakeDismiss, handleIntakeList, handleIntakeSaveAsNote, handleIntakeUpload, runGmailPoll, writeSprintGmailHeartbeat } from "./intake.js";
import { json, keyOk, redirect } from "./lib.js";
import { handleSprintActivate, handleSprintDeactivate, handleSprintGet, handleSprintToggle } from "./onboarding.js";
import { handlePortal, handlePortalData, handlePortalTokenCreate, handlePortalTokenGet, handlePortalTokenRevoke, handlePushAdData } from "./portal.js";
import { generateRoutineJobs, handleRoutineBoard, handleRoutineClientToggle, handleRoutineGenerate, handleRoutineJobTasks, handleRoutineStatus, reapSupersededRoutineTasks, writeRoutineHeartbeat } from "./routines.js";
import { handleMpScoreboard, handleMpScoreboardSave } from "./scoreboard.js";
import { handleAccessBoard, handleClientHealth, handleClientMaintenance, handleHarnessRoster, handleMaintenanceList, handleMaintenanceSeo, handleMaintenanceWp, handleRoster, handleServiceUpdate, handleServicesList } from "./services.js";
import { handleScorecard, handleVerdictApprove, handleVerdictApproveClient, handleVerdictBoard, handleVerdictPrep, handleVerdictPropose, handleVerdictState, handleWarningCreate, handleWarningResolve } from "./verdicts.js";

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
export {
  worker_default as default
};
