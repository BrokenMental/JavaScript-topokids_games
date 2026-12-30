-- 기존 참여와 이후 구버전 Worker의 발급은 캐릭터 찾기에 귀속한다.
ALTER TABLE game_visits ADD COLUMN game TEXT NOT NULL DEFAULT 'character' CHECK (game IN ('character','runner'));
CREATE INDEX IF NOT EXISTS visits_by_game ON game_visits(game, visit_no);
CREATE TABLE IF NOT EXISTS game_access (
  game TEXT PRIMARY KEY NOT NULL CHECK (game IN ('character','runner')),
  enabled INTEGER NOT NULL CHECK (enabled IN (0,1))
);
INSERT OR IGNORE INTO game_access(game,enabled) VALUES ('character',1),('runner',0);
