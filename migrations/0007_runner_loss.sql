-- 입장만 기록한 기존 판은 탈락으로 추정하지 않는다.
ALTER TABLE game_visits ADD COLUMN runner_lost_at TEXT
  CHECK (runner_lost_at IS NULL OR (game = 'runner' AND visited_at IS NOT NULL));
