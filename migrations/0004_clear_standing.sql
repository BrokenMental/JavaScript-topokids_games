ALTER TABLE game_visits ADD COLUMN clear_standing TEXT CHECK (clear_standing IS NULL OR (result = 'clear' AND json_valid(clear_standing) AND json_type(clear_standing) = 'object'));
CREATE INDEX IF NOT EXISTS clear_times ON game_visits(result, elapsed_ms) WHERE result = 'clear';
