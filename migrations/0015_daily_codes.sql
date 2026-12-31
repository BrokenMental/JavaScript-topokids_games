-- 0014까지 적용하고 쓰기를 멈춘 뒤 백업하고 한 번만 실행한다.
-- 0001의 code UNIQUE는 열 제약이어서 테이블을 복사해 교체한다.
CREATE TABLE game_visits_daily (
  visit_no INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT CHECK (length(code) = 6 AND code NOT GLOB '*[^0-9]*'),
  issue_key TEXT NOT NULL UNIQUE,
  issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  retry_of INTEGER UNIQUE REFERENCES game_visits_daily(visit_no),
  visit_key TEXT UNIQUE CHECK (length(visit_key) = 36),
  network TEXT,
  visited_at TEXT,
  result TEXT NOT NULL DEFAULT 'unused' CHECK (result IN ('unused','pending','clear','wrong','timeout')),
  round_no INTEGER,
  elapsed_ms INTEGER,
  finished_at TEXT,
  prize_at TEXT,
  question_types TEXT CHECK (question_types IS NULL OR (round_no IS NOT NULL AND json_valid(question_types)
    AND json_type(question_types) = 'array' AND json_array_length(question_types) = round_no)),
  started_at TEXT CHECK (started_at IS NULL OR (visited_at IS NOT NULL AND started_at >= visited_at)),
  clear_standing TEXT CHECK (clear_standing IS NULL OR (result = 'clear' AND json_valid(clear_standing)
    AND json_type(clear_standing) = 'object')),
  last_seen INTEGER,
  live_round INTEGER CHECK (live_round BETWEEN 1 AND 5),
  restart_until INTEGER,
  game TEXT NOT NULL DEFAULT 'character' CHECK (game IN ('character','runner')),
  runner_lost_at TEXT CHECK (runner_lost_at IS NULL OR (game = 'runner' AND visited_at IS NOT NULL)),
  device TEXT,
  browser TEXT,
  entry_source TEXT,
  daily_no INTEGER CHECK (daily_no IS NULL OR (daily_no > 0 AND visited_at IS NOT NULL)),
  resumed_from INTEGER REFERENCES game_visits_daily(visit_no)
    CHECK (resumed_from IS NULL OR (game='character' AND retry_of IS NULL AND code IS NULL AND result<>'unused')),
  inherited_code TEXT CHECK (inherited_code IS NULL OR
    (resumed_from IS NOT NULL AND length(inherited_code)=6 AND inherited_code NOT GLOB '*[^0-9]*')),
  parent_no INTEGER GENERATED ALWAYS AS (coalesce(resumed_from,retry_of)) VIRTUAL,
  runner_from INTEGER REFERENCES game_visits_daily(visit_no)
    CHECK (runner_from IS NULL OR (game='runner' AND retry_of IS NULL AND code IS NULL AND result='pending')),
  runner_code TEXT CHECK (runner_code IS NULL OR
    (runner_from IS NOT NULL AND length(runner_code)=6 AND runner_code NOT GLOB '*[^0-9]*')),
  runner_record TEXT CHECK (runner_record IS NULL OR
    (game='runner' AND runner_lost_at IS NOT NULL AND json_valid(runner_record))),
  play_code TEXT GENERATED ALWAYS AS (coalesce(code,inherited_code,runner_code)) VIRTUAL,
  -- 재시작은 실제 입장일과 별개로 최초 코드의 발급일을 이어받는다.
  source_day TEXT,
  issue_day TEXT GENERATED ALWAYS AS (coalesce(source_day,date(issued_at,'+9 hours'))) VIRTUAL NOT NULL,
  CHECK ((source_day IS NOT NULL) = (inherited_code IS NOT NULL OR runner_code IS NOT NULL)),
  CHECK (code IS NOT NULL OR (result <> 'unused' AND retry_of IS NULL)),
  CHECK (prize_at IS NULL OR result = 'clear'),
  CHECK (
    (result = 'unused' AND visit_key IS NULL AND visited_at IS NULL AND network IS NULL)
    OR (result <> 'unused' AND visit_key IS NOT NULL AND visited_at IS NOT NULL AND network IS NOT NULL)
  ),
  CHECK (
    (result IN ('unused','pending') AND round_no IS NULL AND elapsed_ms IS NULL AND finished_at IS NULL)
    OR
    (result IN ('clear','wrong','timeout') AND typeof(round_no) = 'integer' AND round_no BETWEEN 1 AND 5
      AND (result <> 'clear' OR round_no = 5)
      AND typeof(elapsed_ms) = 'integer' AND elapsed_ms BETWEEN 0 AND round_no * 5000
      AND (result <> 'timeout' OR elapsed_ms >= 5000)
      AND finished_at IS NOT NULL)
  )
);
CREATE UNIQUE INDEX daily_codes ON game_visits_daily(code,game,issue_day) WHERE code IS NOT NULL;

-- 기존 DB는 code 자체가 유일하므로 연속 재시작도 최초 발급 행에 바로 연결된다.
INSERT INTO game_visits_daily (
  visit_no,code,issue_key,issued_at,retry_of,visit_key,network,visited_at,result,round_no,
  elapsed_ms,finished_at,prize_at,question_types,started_at,clear_standing,last_seen,live_round,
  restart_until,game,runner_lost_at,device,browser,entry_source,daily_no,resumed_from,
  inherited_code,runner_from,runner_code,runner_record,source_day
)
SELECT v.visit_no,v.code,v.issue_key,v.issued_at,v.retry_of,v.visit_key,v.network,v.visited_at,
  v.result,v.round_no,v.elapsed_ms,v.finished_at,v.prize_at,v.question_types,v.started_at,
  v.clear_standing,v.last_seen,v.live_round,v.restart_until,v.game,v.runner_lost_at,v.device,
  v.browser,v.entry_source,v.daily_no,v.resumed_from,v.inherited_code,v.runner_from,v.runner_code,
  v.runner_record,date(original.issued_at,'+9 hours')
FROM game_visits v LEFT JOIN game_visits original
  ON original.code=coalesce(v.inherited_code,v.runner_code) AND original.game=v.game;

DROP TABLE game_visits;
ALTER TABLE game_visits_daily RENAME TO game_visits;

CREATE INDEX entries_by_result ON game_visits(result, visit_no);
CREATE INDEX entries_by_network ON game_visits(network, visit_no);
CREATE INDEX clear_times ON game_visits(result, elapsed_ms) WHERE result='clear';
CREATE INDEX recent_sessions ON game_visits(last_seen);
CREATE INDEX visits_by_game ON game_visits(game, visit_no);
CREATE UNIQUE INDEX daily_entries
  ON game_visits(game, date(visited_at, '+9 hours'), daily_no) WHERE daily_no IS NOT NULL;
CREATE INDEX recent_entries
  ON game_visits(game, coalesce(visited_at,issued_at) DESC, daily_no DESC, visit_no DESC);
CREATE UNIQUE INDEX restart_parent ON game_visits(parent_no) WHERE parent_no IS NOT NULL;
CREATE UNIQUE INDEX runner_parent ON game_visits(runner_from) WHERE runner_from IS NOT NULL;
CREATE INDEX visits_by_resumed_from ON game_visits(resumed_from) WHERE resumed_from IS NOT NULL;
CREATE INDEX visit_history ON game_visits(game,play_code,issue_day,visit_no);

CREATE TRIGGER keep_issued_code AFTER DELETE ON game_visits
WHEN OLD.code IS NOT NULL AND OLD.visited_at IS NOT NULL
BEGIN
  UPDATE game_visits SET code=OLD.code, issue_key=OLD.issue_key, issued_at=OLD.issued_at,
    resumed_from=NULL, inherited_code=NULL, runner_from=NULL, runner_code=NULL, source_day=NULL
  WHERE game=OLD.game AND play_code=OLD.code AND issue_day=OLD.issue_day
    AND (parent_no=OLD.visit_no OR runner_from=OLD.visit_no);
END;

CREATE TRIGGER trim_finished_visits AFTER UPDATE OF finished_at,runner_lost_at ON game_visits
WHEN NEW.play_code IS NOT NULL AND (NEW.finished_at IS NOT NULL OR NEW.runner_lost_at IS NOT NULL)
BEGIN
  DELETE FROM game_visits WHERE visit_no IN (
    SELECT visit_no FROM game_visits
    WHERE game=NEW.game AND play_code=NEW.play_code AND issue_day=NEW.issue_day
      AND (finished_at IS NOT NULL OR runner_lost_at IS NOT NULL)
    ORDER BY visit_no DESC LIMIT -1 OFFSET 3
  );
END;
