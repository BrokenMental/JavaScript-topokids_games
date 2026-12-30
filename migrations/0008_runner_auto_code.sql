-- 달리기에서는 코드 없는 입장을 지원하지 않는다. 수동 입장은 항상 기본값이다.
CREATE TABLE IF NOT EXISTS runner_auto_code (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  ends_at INTEGER
);
INSERT OR IGNORE INTO runner_auto_code (id) VALUES (1);

CREATE VIEW IF NOT EXISTS runner_admission AS
SELECT enabled AND (ends_at IS NULL OR ends_at > unixepoch('now')) AS enabled,
       1 AS auto_code,
       CASE WHEN enabled AND ends_at > unixepoch('now') THEN ends_at END AS deadline
FROM runner_auto_code WHERE id = 1;
