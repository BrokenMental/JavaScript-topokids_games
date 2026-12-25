ALTER TABLE admission_settings ADD COLUMN auto_code INTEGER NOT NULL DEFAULT 0 CHECK (auto_code IN (0, 1));
ALTER TABLE game_visits ADD COLUMN last_seen INTEGER;
ALTER TABLE game_visits ADD COLUMN live_round INTEGER CHECK (live_round BETWEEN 1 AND 5);
ALTER TABLE game_visits ADD COLUMN restart_until INTEGER;
CREATE INDEX IF NOT EXISTS recent_sessions ON game_visits(last_seen);
