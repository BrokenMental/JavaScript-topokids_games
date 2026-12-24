ALTER TABLE game_visits ADD COLUMN started_at TEXT CHECK (started_at IS NULL OR (visited_at IS NOT NULL AND started_at >= visited_at));
