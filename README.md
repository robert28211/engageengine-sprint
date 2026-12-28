# Client Operations (Sprint Tracker)

The system of record for who the clients are, what each one buys, where each service stands, and the recurring work owed. About 20 other tools read their client list and service list from here.

The product name is **Client Operations**. The infrastructure keeps its original names: worker `engageengine-sprint`, repo `engageengine-sprint`, tables `sprint_*`. Do not rename those.

The original README, with its early endpoint summary and point-in-time counts, is kept as [HISTORY.md](HISTORY.md).

## 1. What it is responsible for

```text
Services        the authority for what each client buys and each service's status
30-day Sprint   onboarding: establishes a client and their services
Routine         the record of recurring fulfillment after a service graduates
Verdicts        the periodic judgment on each client, warning signs, the scorecard
Activity        the cross-tool record of work done for each client
Portal, audits, intake, scoreboard
```

Client stage and service status are separate. A client is `onboarding`, `sprint`, `routine` or `former`. A service is `none`, `pending`, `active`, `paused` or `cancelled`.

## 2. Where it runs

- Cloudflare Worker `engageengine-sprint`, at `https://engageengine-sprint.robertlbutt.workers.dev` and `sprint.engageengine.cc`.
- Database: the shared D1 database `command-center` (binding `DB`). Twelve workers share it; see section 5.
- No build step of its own. `wrangler` bundles the files in `src/` at deploy.

## 3. Source layout

`src/worker.js` is the switchboard only: the route table, then the request and scheduled entry points. Everything else is one file per domain.

| File | Holds |
|---|---|
| `worker.js` | route table, request entry, scheduled entry |
| `lib.js` | JSON responses, redirects, ids, key comparison |
| `auth.js` | password sign-in, signed session cookies, shared-secret check |
| `clients.js` | clients, team, logs, templates, jobs, tasks, dashboard, All Work |
| `services.js` | services, access board, health, maintenance, roster |
| `onboarding.js` | the 30-day Sprint and graduating to Routine |
| `routines.js` | Routine generation, cleanup, board, heartbeat |
| `intake.js` | Gmail connection and polling, uploads, intake chat, assistant |
| `portal.js` | client portal tokens, data and pages |
| `audits.js` | Google Ads audit engine and audit page |
| `activity.js` | activity ingest, feeds, follow-ups, outcomes |
| `scoreboard.js` | Marketing Performance's own scoreboard |
| `verdicts.js` | verdicts, warning signs, scorecard, the one phone alert |
| `page.js` | the whole web app, as one HTML page |

Every route, with its handler, file and auth rule: [docs/ROUTES.md](docs/ROUTES.md). That file is generated from the route table; regenerate it with `node test/make-route-index.mjs` after adding a route.

## 4. Schedule and outside effects

One cron, `0 10 * * *` (UTC), pinned in `wrangler.toml`:

1. Polls Gmail for intake, and writes the `sprint-gmail-poll` heartbeat.
2. Routine engine. **Paused since 2026-12-27** by `ROUTINE_GENERATION = "paused"` in `wrangler.toml`. While paused it skips both the cleanup of superseded tasks and task generation, and still writes the `sprint-routine` heartbeat so the pause does not read as a dead job. No tasks or history are deleted. To resume, set it to `"on"` and deploy.

Manual Generate, graduating a client, and Ops Hub's chat commands can still create tasks while paused.

Outside calls: Gmail, Google Ads, PageSpeed, Anthropic, client websites, and ee-notify for one message type (a client warning sign). The relay holds that message for the 5 PM digest.

## 5. Data ownership

This worker is the intended owner of `sprint_*`, `client_services`, `client_activity`, `routine_*`, `client_verdicts`, `client_warning_signs`, `client_portal_tokens`, `client_ad_cache`, `ads_audit_runs` and `mp_scoreboard`.

Known overlaps, not yet resolved:

- Ops Hub also writes `sprint_clients`, `sprint_jobs` and `sprint_tasks`, and alters `sprint_tasks`.
- `client_activity` is also written by the GBP, DVS and IndexHub workers.
- `offboard.py` writes `sprint_clients` and `client_services` directly.

Schema changes live in `db/` as dated SQL files. There is no migration ledger, and the base `sprint_*` table definitions are not in this repo. One table, `ads_audit_runs`, is created by the code at run time.

## 6. Auth

- **Session:** `POST /api/auth/login` with the password sets two signed 30-day cookies.
- **Read key:** `x-read-key` on GET routes marked for it. Each person has their own key, so one can be revoked alone.
- **Internal secret:** `X-Internal-Secret`, checked inside the handler, for calls from other tools.
- **Portal token:** in the URL, checked against `client_portal_tokens`.

Secret names only: `APP_PASSWORD`, `SSO_SIGNING_KEY`, `SERVICES_READ_KEY`, `SERVICES_READ_KEY_AARON`, `SERVICES_READ_KEY_GEORGE`, `INTERNAL_PUSH_SECRET`, `INTERNAL_AUDIT_SECRET`, `ROSTER_READ_SECRET`, `SESSION_LOG_SECRET`, `NOTIFY_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GADS_CLIENT_ID`, `GADS_CLIENT_SECRET`, `GADS_REFRESH_TOKEN`, `GADS_DEVELOPER_TOKEN`.

## 7. Tests

Offline, no network, no Cloudflare login:

```bash
node --test test/behavior.test.mjs test/routine-pause.test.mjs
```

- `behavior.test.mjs` checks that the web page is byte-for-byte what was recorded, signed in and signed out, and that every route still exists and answers with the same status. It is the guard for moving code between files. When behavior is meant to change, regenerate the recording with `node test/make-golden.mjs` and review the diff of `test/golden/behavior.json`.
- `routine-pause.test.mjs` checks the Routine pause.

Reads production (export only), runs against a local copy:

```bash
test/run-lifecycle-rehearsal.sh
```

**Do not run `db/success_process_constraints_test.py`.** It sends INSERTs to the production database and relies on them being refused.

## 8. Deploy, roll back, diagnose

- **Deploy:** `eedeploy` from this folder. It commits, pushes, deploys and tags. Each deploy needs Robbie's approval. Afterward read the active version with `npx wrangler deployments list --name engageengine-sprint` before calling it live.
- **Roll back:** `npx wrangler rollback`, or check out the previous `deployed/...` tag and deploy it.
- **A route is missing or changed:** run the behavior test; it names the route.
- **Routine did not run:** check `ROUTINE_GENERATION` first. Then the `sprint-routine` heartbeat in `pipeline_heartbeats`; its `meta` shows `paused` or the counts.

## 9. Known gaps

1. The service-status update accepts any value; nothing validates it against the five allowed statuses.
2. Routine work is generated per template and client, not per service. A service finishing onboarding does not, by itself, switch on only that service's Routine.
3. `src/app.html` is an old page that nothing serves.
4. The GitHub workflow `email-scan.yml` posts to `/api/email-logs`, which is not a route.
5. `node_modules` is tracked in git.
6. Warning-sign alerts call the relay by its public address from inside the same Cloudflare account, which may fail; whether they have ever arrived is unverified.

## Database baseline

`schema/baseline-2026-12-28.sql` is the definition of every table this tool owns in the shared database, exactly as it was live on 2026-12-28. It is a reference, not a migration: do not apply it to production. The full ownership map is in the vault under Projects ("Tools Simplification — Shared Database Ownership Map 2026-12-28").
