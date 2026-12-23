CREATE TABLE IF NOT EXISTS game_visits (
  visit_no INTEGER PRIMARY KEY AUTOINCREMENT,
  visit_key TEXT NOT NULL UNIQUE CHECK (length(visit_key) = 36),
  visited_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  result TEXT NOT NULL DEFAULT 'pending'
    CHECK (result IN ('pending', 'clear', 'wrong', 'timeout')),
  round_no INTEGER,
  elapsed_ms INTEGER,
  finished_at TEXT,
  CHECK (
    (result = 'pending' AND round_no IS NULL AND elapsed_ms IS NULL AND finished_at IS NULL)
    OR
    (result <> 'pending' AND typeof(round_no) = 'integer' AND round_no BETWEEN 1 AND 5
      AND (result <> 'clear' OR round_no = 5)
      AND typeof(elapsed_ms) = 'integer' AND elapsed_ms BETWEEN 0 AND round_no * 5000
      AND (result <> 'timeout' OR elapsed_ms >= 5000)
      AND finished_at IS NOT NULL)
  )
);
