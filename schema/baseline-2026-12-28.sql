-- Baseline schema: Client Operations (engageengine-sprint)
-- Captured from the live D1 database "command-center" on 2026-12-28 (read-only query of sqlite_master).
-- REFERENCE ONLY. This records what exists; it is not a migration and must not be applied to production.
-- 25 tables, 19 indexes, 2 triggers. Definitions are exactly as stored live.

CREATE TABLE ads_audit_runs (
    id TEXT PRIMARY KEY, client_id TEXT NOT NULL, run_at TEXT DEFAULT (datetime('now')),
    overall_score INTEGER, sections_json TEXT, findings_json TEXT
  );

CREATE TABLE audit_runs (
  id                  TEXT PRIMARY KEY,
  client_id           TEXT NOT NULL REFERENCES sprint_clients(id),
  created_at          TEXT NOT NULL DEFAULT (datetime('now')),
  status              TEXT NOT NULL DEFAULT 'running',  -- running | complete | failed
  error_message       TEXT,
  overall_score       INTEGER,
  section_scores_json TEXT,   -- {"waste":72,"quality":45,"negatives":100,"conversions":100,"pacing":0}
  findings_json       TEXT,   -- JSON array of AuditFinding
  pdf_base64          TEXT    -- base64-encoded PDF bytes (~200KB)
);

CREATE TABLE client_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id TEXT,
  client_name TEXT,
  tool TEXT NOT NULL,
  kind TEXT NOT NULL,
  score REAL,
  summary TEXT,
  artifact_url TEXT,
  created_at TEXT DEFAULT (datetime('now'))
, expected_outcome TEXT, review_at TEXT, outcome_status TEXT, outcome_note TEXT, outcome_recorded_at TEXT);

CREATE TABLE client_ad_cache (
  id           TEXT PRIMARY KEY,
  client_id    TEXT NOT NULL REFERENCES sprint_clients(id),
  data_type    TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  date_range   TEXT NOT NULL DEFAULT '',
  fetched_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(client_id, data_type)
);

CREATE TABLE client_portal_tokens (
  id         TEXT PRIMARY KEY,
  client_id  TEXT NOT NULL REFERENCES sprint_clients(id),
  token      TEXT NOT NULL UNIQUE,
  label      TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE client_services (
  id          TEXT PRIMARY KEY,
  client_id   TEXT NOT NULL REFERENCES sprint_clients(id),
  service     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'none',
  notes       TEXT,
  social_scheduled_through TEXT,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(client_id, service)
);

CREATE TABLE client_success_line (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id       TEXT NOT NULL REFERENCES sprint_clients(id),
  scope           TEXT NOT NULL DEFAULT 'account',   -- e.g. 'Google Ads, Columbia'
  line_text       TEXT NOT NULL,                     -- the one sentence, client's unit
  unit            TEXT NOT NULL,                     -- jobs | calls | booked estimates ...
  per             TEXT NOT NULL DEFAULT 'week',      -- week | month
  start_value     REAL,
  start_basis     TEXT,                              -- where the start number came from
  target_value    REAL NOT NULL,
  target_date     TEXT NOT NULL,                     -- YYYY-MM-DD
  outcome_source  TEXT,                              -- how the unit is counted
  cpl_bar         REAL,                              -- approved cost per lead bar
  cpl_lead_def    TEXT,                              -- what counts as a lead for the bar
  cpl_actual      REAL,                              -- actual shown at approval
  benchmark_value REAL,
  benchmark_key   TEXT,                              -- weekly-emails/benchmarks.json cpl_rows key
  decision_maker  TEXT,                              -- who signs and pays
  day_contact     TEXT,
  status          TEXT NOT NULL DEFAULT 'proposed'
                  CHECK (status IN ('proposed','approved','superseded')),
  approved_by     TEXT,
  approved_at     TEXT,
  provenance      TEXT,                              -- JSON: account id, date range, source
  open_questions  TEXT,
  supersedes_id   INTEGER REFERENCES client_success_line(id),
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  created_by      TEXT DEFAULT 'claude'
, start_per TEXT, outcome_action TEXT, outcome_filter TEXT);

CREATE TABLE client_verdicts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id     TEXT NOT NULL REFERENCES sprint_clients(id),
  period        TEXT NOT NULL,                       -- YYYY-MM the verdict belongs to
  subject_type  TEXT NOT NULL
                CHECK (subject_type IN ('campaign','service','line')),
  subject_key   TEXT NOT NULL,                       -- gads:<campaign id> | gbp:<location> | seo | meta | website | line
  subject_name  TEXT,
  verdict       TEXT NOT NULL,
  reason        TEXT,
  action        TEXT,
  window_start  TEXT,
  window_end    TEXT,
  metrics       TEXT,                                -- JSON numbers the verdict rests on
  provenance    TEXT,                                -- JSON: account id, source/query, pulled_at
  recheck_date  TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'proposed'
                CHECK (status IN ('proposed','approved','superseded')),
  approved_by   TEXT,
  approved_at   TEXT,
  note          TEXT,
  supersedes_id INTEGER REFERENCES client_verdicts(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  created_by    TEXT DEFAULT 'claude',
  CHECK (
    (subject_type = 'line'  AND verdict IN ('on_track','behind','reached','not_set')) OR
    (subject_type != 'line' AND verdict IN ('keep','fix','swerve','kill','too_early','fix_tracking'))
  )
);

CREATE TABLE client_warning_signs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id   TEXT NOT NULL REFERENCES sprint_clients(id),
  sign        TEXT NOT NULL CHECK (sign IN ('line_behind','count_untrusted','cut_pause_cancel',
                'bill_or_late','other_agency','silence','leads_wrong')),
  period      TEXT,                       -- YYYY-MM for auto signs
  noted_on    TEXT NOT NULL DEFAULT (date('now')),
  note        TEXT,
  source      TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','auto')),
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolved_on TEXT,
  resolution  TEXT,
  notified_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  created_by  TEXT DEFAULT 'tracker'
);

CREATE TABLE "mp_scoreboard" (
  week_start    TEXT    NOT NULL,
  channel       TEXT    NOT NULL CHECK (channel IN ('Email','Newsletter','LinkedIn','Facebook/Instagram ad','YouTube','Google search','Referral','Other','Unknown')),
  booked        INTEGER NOT NULL DEFAULT 0 CHECK (booked >= 0),
  held          INTEGER NOT NULL DEFAULT 0 CHECK (held >= 0),
  proposal_sent INTEGER NOT NULL DEFAULT 0 CHECK (proposal_sent >= 0),
  signed        INTEGER NOT NULL DEFAULT 0 CHECK (signed >= 0),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (week_start, channel)
);

CREATE TABLE routine_generation (
  template_id TEXT NOT NULL,
  client_id   TEXT NOT NULL,
  period_key  TEXT NOT NULL,
  job_id      TEXT,
  created_at  TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (template_id, client_id, period_key)
);

CREATE TABLE routine_state (k TEXT PRIMARY KEY, v TEXT);

CREATE TABLE sprint_checklist (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  completed INTEGER DEFAULT 0,
  completed_by TEXT DEFAULT '',
  completed_date TEXT DEFAULT '',
  UNIQUE(client_id, task_id)
);

CREATE TABLE sprint_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, status TEXT DEFAULT 'Active', start_date TEXT, has_sprint INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')), notes TEXT DEFAULT '', archived INTEGER DEFAULT 0, clarity_project_id TEXT DEFAULT NULL, google_ads_customer_id TEXT, vendasta_account_id TEXT, domain TEXT, last_report_date TEXT, last_audit_date TEXT, maint_notes TEXT, on_routine INTEGER DEFAULT 0, stage TEXT DEFAULT 'onboarding');

CREATE TABLE sprint_daily_logs (
  id TEXT PRIMARY KEY,
  team_member_name TEXT NOT NULL,
  log_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sprint_enrollments (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, start_date TEXT NOT NULL, status TEXT DEFAULT 'Active', created_at TEXT DEFAULT (date('now')));

CREATE TABLE sprint_gmail_tokens (
  id TEXT PRIMARY KEY DEFAULT 'main',
  access_token TEXT,
  refresh_token TEXT NOT NULL,
  token_expiry TEXT,
  last_checked TEXT,
  cron_last_run TEXT,
  cron_last_error TEXT
);

CREATE TABLE sprint_intake (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  subject TEXT,
  raw_text TEXT,
  extracted_json TEXT,
  suggested_client_id TEXT,
  suggested_client_name TEXT,
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE sprint_intake_chat (
  id TEXT PRIMARY KEY,
  intake_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE sprint_jobs (id TEXT PRIMARY KEY, client_id TEXT, name TEXT NOT NULL, type TEXT, status TEXT DEFAULT 'Active', notes TEXT, created_date TEXT, due_date TEXT, assigned_to TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));

CREATE TABLE sprint_logs (id TEXT PRIMARY KEY, team_member_name TEXT NOT NULL, log_date TEXT NOT NULL, notes TEXT, created_at TEXT DEFAULT (datetime('now')), UNIQUE(team_member_name, log_date));

CREATE TABLE sprint_tasks (id TEXT PRIMARY KEY, job_id TEXT, client_id TEXT, task_id TEXT, notes TEXT, status TEXT DEFAULT 'Not Started', assigned_to TEXT, due_date TEXT, completed_date TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')), task_notes TEXT DEFAULT '', blocked_by TEXT DEFAULT '', blocked_reason TEXT DEFAULT '', blocked_at TEXT DEFAULT '');

CREATE TABLE sprint_team (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, role TEXT, created_at TEXT DEFAULT (datetime('now')));

CREATE TABLE sprint_template_tasks (id TEXT PRIMARY KEY, template_id TEXT NOT NULL, notes TEXT NOT NULL, assigned_to_role TEXT DEFAULT '', sort_order INTEGER DEFAULT 0, tool_key TEXT DEFAULT '');

CREATE TABLE sprint_templates (id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT DEFAULT '', sort_order INTEGER DEFAULT 0, cadence TEXT DEFAULT '', applies_when TEXT DEFAULT '', is_routine INTEGER DEFAULT 0);

CREATE INDEX idx_audit_client ON audit_runs(client_id);

CREATE INDEX idx_audit_status  ON audit_runs(client_id, status, created_at);

CREATE INDEX idx_ca_client ON client_activity (client_id, created_at DESC);

CREATE INDEX idx_cac_client ON client_ad_cache(client_id);

CREATE INDEX idx_cpt_token ON client_portal_tokens(token);

CREATE INDEX idx_cs_client ON client_services(client_id);

CREATE UNIQUE INDEX idx_daily_log_member_date ON sprint_daily_logs(team_member_name, log_date);

CREATE INDEX idx_enrollments_client ON sprint_enrollments(client_id, status);

CREATE INDEX idx_sprint_jobs_client ON sprint_jobs(client_id);

CREATE INDEX idx_sprint_jobs_status ON sprint_jobs(status);

CREATE INDEX idx_sprint_tasks_client ON sprint_tasks(client_id);

CREATE INDEX idx_sprint_tasks_job ON sprint_tasks(job_id);

CREATE INDEX idx_sprint_tasks_status ON sprint_tasks(status);

CREATE INDEX idx_tasks_status_due ON sprint_tasks(status, due_date, client_id);

CREATE INDEX ix_verdict_recheck ON client_verdicts (recheck_date) WHERE status != 'superseded';

CREATE INDEX ix_warning_open ON client_warning_signs (client_id, status, noted_on);

CREATE UNIQUE INDEX ux_success_line_live
  ON client_success_line (client_id, scope) WHERE status = 'approved';

CREATE UNIQUE INDEX ux_verdict_live
  ON client_verdicts (client_id, period, subject_key) WHERE status != 'superseded';

CREATE UNIQUE INDEX ux_warning_auto ON client_warning_signs (client_id, sign, period) WHERE source = 'auto';

CREATE TRIGGER prospector_supp_client_ai AFTER INSERT ON sprint_clients WHEN NEW.domain IS NOT NULL AND TRIM(NEW.domain) <> '' BEGIN INSERT OR IGNORE INTO prospector_suppression (email, reason, created_at) VALUES ('@' || CASE WHEN instr(REPLACE(REPLACE(REPLACE(LOWER(TRIM(NEW.domain)),'https://',''),'http://',''),'www.',''),'/')>0 THEN substr(REPLACE(REPLACE(REPLACE(LOWER(TRIM(NEW.domain)),'https://',''),'http://',''),'www.',''),1,instr(REPLACE(REPLACE(REPLACE(LOWER(TRIM(NEW.domain)),'https://',''),'http://',''),'www.',''),'/')-1) ELSE REPLACE(REPLACE(REPLACE(LOWER(TRIM(NEW.domain)),'https://',''),'http://',''),'www.','') END, 'client', datetime('now')); END;

CREATE TRIGGER prospector_supp_client_au AFTER UPDATE OF domain ON sprint_clients WHEN NEW.domain IS NOT NULL AND TRIM(NEW.domain) <> '' BEGIN INSERT OR IGNORE INTO prospector_suppression (email, reason, created_at) VALUES ('@' || CASE WHEN instr(REPLACE(REPLACE(REPLACE(LOWER(TRIM(NEW.domain)),'https://',''),'http://',''),'www.',''),'/')>0 THEN substr(REPLACE(REPLACE(REPLACE(LOWER(TRIM(NEW.domain)),'https://',''),'http://',''),'www.',''),1,instr(REPLACE(REPLACE(REPLACE(LOWER(TRIM(NEW.domain)),'https://',''),'http://',''),'www.',''),'/')-1) ELSE REPLACE(REPLACE(REPLACE(LOWER(TRIM(NEW.domain)),'https://',''),'http://',''),'www.','') END, 'client', datetime('now')); END;
