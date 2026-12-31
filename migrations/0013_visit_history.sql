-- 0012의 resumed_from은 캐릭터 찾기 전용이다. 달리기도 원본 한 판에서 한 번만 이어 간다.
ALTER TABLE game_visits ADD COLUMN runner_from INTEGER REFERENCES game_visits(visit_no)
  CHECK (runner_from IS NULL OR (game='runner' AND retry_of IS NULL AND code IS NULL AND result='pending'));
ALTER TABLE game_visits ADD COLUMN runner_code TEXT
  CHECK (runner_code IS NULL OR (runner_from IS NOT NULL AND length(runner_code)=6 AND runner_code NOT GLOB '*[^0-9]*'));
ALTER TABLE game_visits ADD COLUMN runner_record TEXT
  CHECK (runner_record IS NULL OR (game='runner' AND runner_lost_at IS NOT NULL AND json_valid(runner_record)));
ALTER TABLE game_visits ADD COLUMN play_code TEXT GENERATED ALWAYS AS (coalesce(code,inherited_code,runner_code)) VIRTUAL;
CREATE UNIQUE INDEX IF NOT EXISTS runner_parent ON game_visits(runner_from) WHERE runner_from IS NOT NULL;
CREATE INDEX IF NOT EXISTS visit_history ON game_visits(game,play_code,visit_no);

-- 첫 기록을 삭제해도 발급 키와 시각, 코드의 유일성을 다음 판으로 넘긴다.
CREATE TRIGGER IF NOT EXISTS keep_issued_code AFTER DELETE ON game_visits
WHEN OLD.code IS NOT NULL AND OLD.visited_at IS NOT NULL
BEGIN
  UPDATE game_visits SET code=OLD.code, issue_key=OLD.issue_key, issued_at=OLD.issued_at,
    resumed_from=NULL, inherited_code=NULL, runner_from=NULL, runner_code=NULL
  WHERE game=OLD.game AND play_code=OLD.code AND (parent_no=OLD.visit_no OR runner_from=OLD.visit_no);
END;

-- 시작만 한 판은 이전 결과를 밀어내지 않는다. 입장 번호는 날짜가 바뀌면 다시 시작한다.
CREATE TRIGGER IF NOT EXISTS trim_finished_visits AFTER UPDATE OF finished_at,runner_lost_at ON game_visits
WHEN NEW.play_code IS NOT NULL AND (NEW.finished_at IS NOT NULL OR NEW.runner_lost_at IS NOT NULL)
BEGIN
  DELETE FROM game_visits WHERE visit_no IN (
    SELECT visit_no FROM game_visits WHERE game=NEW.game AND play_code=NEW.play_code
      AND (finished_at IS NOT NULL OR runner_lost_at IS NOT NULL)
    ORDER BY visit_no DESC LIMIT -1 OFFSET 3
  );
END;
