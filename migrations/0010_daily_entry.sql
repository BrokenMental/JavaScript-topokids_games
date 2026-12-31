-- 신규 입장을 잠시 중지한 상태에서 실행한다. 이미 있는 열은 다시 추가하지 않는다.
ALTER TABLE game_visits ADD COLUMN daily_no INTEGER CHECK (daily_no IS NULL OR (daily_no > 0 AND visited_at IS NOT NULL));

-- 과거 기록의 초 단위 동점만 내부 번호로 정렬한다. 이미 표시한 번호는 변경하지 않는다.
WITH numbered AS (
  SELECT visit_no, row_number() OVER (
    PARTITION BY game, date(visited_at, '+9 hours') ORDER BY visited_at, visit_no
  ) AS n
  FROM game_visits WHERE visited_at IS NOT NULL
)
UPDATE game_visits SET daily_no = numbered.n
FROM numbered WHERE game_visits.visit_no = numbered.visit_no AND game_visits.daily_no IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS daily_entries
  ON game_visits(game, date(visited_at, '+9 hours'), daily_no) WHERE daily_no IS NOT NULL;

CREATE INDEX IF NOT EXISTS recent_entries
  ON game_visits(game, coalesce(visited_at,issued_at) DESC, daily_no DESC, visit_no DESC);
