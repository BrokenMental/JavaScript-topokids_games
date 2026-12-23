CREATE TABLE IF NOT EXISTS game_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ip_salt TEXT NOT NULL
);
INSERT OR IGNORE INTO game_settings (id, ip_salt) VALUES (1, lower(hex(randomblob(32))));

CREATE TABLE IF NOT EXISTS admission_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  direct_entry INTEGER NOT NULL DEFAULT 0 CHECK (direct_entry IN (0, 1)),
  recovery_key TEXT NOT NULL
);
INSERT OR IGNORE INTO admission_settings (id, recovery_key) VALUES (1, lower(hex(randomblob(24))));

-- 기존 설정을 그대로 두고 시간제 입장만 별도로 관리한다.
CREATE TABLE IF NOT EXISTS admission_timer (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ends_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO admission_timer (id) VALUES (1);
CREATE VIEW IF NOT EXISTS admission_status AS
SELECT direct_entry = 1 OR ends_at > unixepoch('now') AS enabled,
       CASE WHEN ends_at > unixepoch('now') THEN ends_at END AS deadline
FROM admission_settings JOIN admission_timer USING (id) WHERE id = 1;

CREATE TABLE IF NOT EXISTS ip_activity (
  network TEXT PRIMARY KEY NOT NULL,
  window_start INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0 CHECK (blocked IN (0, 1))
);

CREATE TABLE IF NOT EXISTS game_visits (
  visit_no INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE CHECK (length(code) = 6 AND code NOT GLOB '*[^0-9]*'),
  issue_key TEXT NOT NULL UNIQUE,
  issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  retry_of INTEGER UNIQUE REFERENCES game_visits(visit_no),
  visit_key TEXT UNIQUE CHECK (length(visit_key) = 36),
  network TEXT,
  visited_at TEXT,
  result TEXT NOT NULL DEFAULT 'unused'
    CHECK (result IN ('unused', 'pending', 'clear', 'wrong', 'timeout')),
  round_no INTEGER,
  elapsed_ms INTEGER,
  finished_at TEXT,
  prize_at TEXT,
  CHECK (code IS NOT NULL OR (result <> 'unused' AND retry_of IS NULL)),
  CHECK (prize_at IS NULL OR result = 'clear'),
  CHECK (
    (result = 'unused' AND visit_key IS NULL AND visited_at IS NULL AND network IS NULL)
    OR (result <> 'unused' AND visit_key IS NOT NULL AND visited_at IS NOT NULL AND network IS NOT NULL)
  ),
  CHECK (
    (result IN ('unused', 'pending') AND round_no IS NULL AND elapsed_ms IS NULL AND finished_at IS NULL)
    OR
    (result IN ('clear', 'wrong', 'timeout') AND typeof(round_no) = 'integer' AND round_no BETWEEN 1 AND 5
      AND (result <> 'clear' OR round_no = 5)
      AND typeof(elapsed_ms) = 'integer' AND elapsed_ms BETWEEN 0 AND round_no * 5000
      AND (result <> 'timeout' OR elapsed_ms >= 5000)
      AND finished_at IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS entries_by_result ON game_visits(result, visit_no);
CREATE INDEX IF NOT EXISTS entries_by_network ON game_visits(network, visit_no);
CREATE INDEX IF NOT EXISTS recent_networks ON ip_activity(blocked, window_start);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_attempts (
  network TEXT PRIMARY KEY NOT NULL,
  attempts INTEGER NOT NULL,
  last_try INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_owner (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  setup_key TEXT,
  salt TEXT NOT NULL,
  password_hash TEXT,
  CHECK ((setup_key IS NULL) <> (password_hash IS NULL))
);
INSERT OR IGNORE INTO admin_owner (id, setup_key, salt)
VALUES (1, lower(hex(randomblob(24))), lower(hex(randomblob(16))));
