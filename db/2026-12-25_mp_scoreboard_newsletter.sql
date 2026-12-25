-- 2026-12-25: add 'Newsletter' (4 Minutes Til Monday) as a scoreboard channel (Robbie 2026-12-25).
-- SQLite cannot alter a CHECK, so the table is rebuilt and its rows copied. Applied to
-- command-center on 2026-12-25; 7 rows carried over.
CREATE TABLE mp_scoreboard_new (
  week_start    TEXT    NOT NULL,
  channel       TEXT    NOT NULL CHECK (channel IN ('Email','Newsletter','LinkedIn','Facebook/Instagram ad','YouTube','Google search','Referral','Other','Unknown')),
  booked        INTEGER NOT NULL DEFAULT 0 CHECK (booked >= 0),
  held          INTEGER NOT NULL DEFAULT 0 CHECK (held >= 0),
  proposal_sent INTEGER NOT NULL DEFAULT 0 CHECK (proposal_sent >= 0),
  signed        INTEGER NOT NULL DEFAULT 0 CHECK (signed >= 0),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (week_start, channel)
);
INSERT INTO mp_scoreboard_new SELECT week_start, channel, booked, held, proposal_sent, signed, updated_at FROM mp_scoreboard;
DROP TABLE mp_scoreboard;
ALTER TABLE mp_scoreboard_new RENAME TO mp_scoreboard;
