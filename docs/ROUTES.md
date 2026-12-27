# Route index

Generated from the route table in `src/worker.js` by `node test/make-route-index.mjs`. Do not edit by hand.

86 routes. "Session" means the signed sign-in cookie. Routes marked public do their own check inside the handler: a shared secret, a portal token, or the sign-in password.

## `src/auth.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| POST | `/api/auth/login` | `handleLogin` | checked inside the handler (public route) |

## `src/clients.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| GET | `/api/dashboard` | `handleDashboard` | session |
| GET | `/api/clients` | `handleClientsList` | session |
| POST | `/api/clients` | `handleClientCreate` | session |
| GET | `/api/clients/:id` | `handleClientGet` | session |
| PUT | `/api/clients/:id` | `handleClientUpdate` | session |
| POST | `/api/clients/:id/archive` | `handleClientArchive` | session |
| PUT | `/api/clients/:id/notes` | `handleClientNotes` | session |
| GET | `/api/team` | `handleTeamList` | session |
| POST | `/api/team` | `handleTeamCreate` | session |
| DELETE | `/api/team/:id` | `handleTeamDelete` | session |
| GET | `/api/team/:id` | `handleTeamMember` | session |
| POST | `/api/logs` | `handleLogCreate` | session |
| DELETE | `/api/logs/:id` | `handleLogDelete` | session |
| GET | `/api/templates` | `handleTemplatesList` | session |
| POST | `/api/jobs` | `handleJobCreate` | session |
| POST | `/api/jobs/:id/complete` | `handleJobStatus` | session |
| POST | `/api/jobs/:id/reopen` | `handleJobStatus` | session |
| POST | `/api/jobs/:id/assign` | `handleJobAssign` | session |
| PUT | `/api/jobs/:id` | `handleJobUpdate` | session |
| POST | `/api/tasks` | `handleTaskCreate` | session |
| PUT | `/api/tasks/:id` | `handleTaskUpdate` | session |
| DELETE | `/api/tasks/:id` | `handleTaskDelete` | session |
| POST | `/api/tasks/:id/complete` | `handleTaskStatus` | session |
| POST | `/api/tasks/:id/reopen` | `handleTaskStatus` | session |
| POST | `/api/tasks/:id/block` | `handleTaskBlock` | session |
| POST | `/api/tasks/:id/unblock` | `handleTaskUnblock` | session |
| GET | `/api/allwork` | `handleAllWork` | session |
| POST | `/api/clients/:id/change` | `handleClientChange` | session |
| PATCH | `/api/clients/:id/domain` | `handleClientDomain` | session |

## `src/services.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| GET | `/api/internal/roster` | `handleRoster` | checked inside the handler (public route) |
| GET | `/api/services` | `handleServicesList` | session, or read key on GET |
| GET | `/api/roster` | `handleHarnessRoster` | session, or read key on GET |
| GET | `/api/access` | `handleAccessBoard` | session, or read key on GET |
| PATCH | `/api/services/:id/:id` | `handleServiceUpdate` | session |
| GET | `/api/maintenance` | `handleMaintenanceList` | session |
| GET | `/api/maintenance/wp/:id` | `handleMaintenanceWp` | session |
| GET | `/api/maintenance/seo/:id` | `handleMaintenanceSeo` | session |
| PATCH | `/api/clients/:id/maintenance` | `handleClientMaintenance` | session |
| GET | `/api/client-health` | `handleClientHealth` | session |

## `src/onboarding.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| GET | `/api/sprint/:id` | `handleSprintGet` | session |
| POST | `/api/sprint/toggle` | `handleSprintToggle` | session |
| POST | `/api/sprint/activate` | `handleSprintActivate` | session |
| POST | `/api/sprint/deactivate` | `handleSprintDeactivate` | session |

## `src/routines.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| POST | `/api/routine/generate` | `handleRoutineGenerate` | session |
| GET | `/api/routine/status` | `handleRoutineStatus` | session |
| GET | `/api/routine/board` | `handleRoutineBoard` | session |
| GET | `/api/routine/job/:id/tasks` | `handleRoutineJobTasks` | session |
| POST | `/api/routine/client/:id/toggle` | `handleRoutineClientToggle` | session |

## `src/intake.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| GET | `/api/gmail/auth` | `handleGmailAuth` | session |
| GET | `/api/gmail/callback` | `handleGmailCallback` | checked inside the handler (public route) |
| GET | `/api/gmail/status` | `handleGmailStatus` | session |
| POST | `/api/gmail/poll` | `handleGmailPollNow` | session |
| GET | `/api/intake` | `handleIntakeList` | session |
| POST | `/api/intake/upload` | `handleIntakeUpload` | session |
| POST | `/api/intake/chat` | `handleIntakeChat` | session |
| POST | `/api/intake/:id/confirm` | `handleIntakeConfirm` | session |
| POST | `/api/intake/:id/dismiss` | `handleIntakeDismiss` | session |
| POST | `/api/intake/:id/save-as-note` | `handleIntakeSaveAsNote` | session |
| POST | `/api/intake/bulk-dismiss` | `handleIntakeBulkDismiss` | session |
| POST | `/api/assistant` | `handleAssistant` | session |

## `src/portal.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| GET | `/api/portal/:number/data` | `handlePortalData` | checked inside the handler (public route) |
| GET | `/api/clients/:id/portal-token` | `handlePortalTokenGet` | session |
| POST | `/api/clients/:id/portal-token` | `handlePortalTokenCreate` | session |
| DELETE | `/api/clients/:id/portal-token` | `handlePortalTokenRevoke` | session |
| POST | `/api/internal/push-ad-data` | `handlePushAdData` | checked inside the handler (public route) |

## `src/audits.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| GET | `/api/internal/audit/clients` | `handleAuditClients` | checked inside the handler (public route) |
| GET | `/api/internal/audit/:id/latest` | `handleAuditLatest` | checked inside the handler (public route) |
| POST | `/api/internal/audit/:id` | `handleAuditRun` | checked inside the handler (public route) |

## `src/activity.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| POST | `/api/internal/activity` | `handleActivityIngest` | checked inside the handler (public route) |
| GET | `/api/clients/:id/activity` | `handleClientActivity` | session |
| GET | `/api/activity` | `handleActivityFeed` | session |
| GET | `/api/agents` | `handleAgentsFeed` | session |
| GET | `/api/activity/due` | `handleActivityDue` | session |
| POST | `/api/activity/:number/outcome` | `handleActivityOutcome` | session |

## `src/scoreboard.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| GET | `/api/mp-scoreboard` | `handleMpScoreboard` | session, or read key on GET |
| POST | `/api/mp-scoreboard` | `handleMpScoreboardSave` | session |

## `src/verdicts.js`

| Method | Path | Handler | Auth |
|---|---|---|---|
| GET | `/api/verdicts` | `handleVerdictBoard` | session |
| POST | `/api/verdicts/approve-client` | `handleVerdictApproveClient` | session |
| POST | `/api/verdicts/:number/approve` | `handleVerdictApprove` | session |
| POST | `/api/internal/verdicts/propose` | `handleVerdictPropose` | checked inside the handler (public route) |
| GET | `/api/internal/verdicts/state` | `handleVerdictState` | checked inside the handler (public route) |
| POST | `/api/warning-signs` | `handleWarningCreate` | session |
| GET | `/api/scorecard` | `handleScorecard` | session |
| GET | `/api/verdicts/prep/:id` | `handleVerdictPrep` | session |
| POST | `/api/warning-signs/:number/resolve` | `handleWarningResolve` | session |

## Pages

| Path | Served by |
|---|---|
| `/portal/:token` | `handlePortal` in `src/portal.js` |
| `/audit/:id` | `handleAuditViewPage` in `src/audits.js` (session) |
| anything else | the web app, `getHTML` in `src/page.js` |
