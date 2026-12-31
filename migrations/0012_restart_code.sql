-- 기존 code는 발급된 코드에만 쓰고, 개별 승인으로 재시작한 판에는 표시용 코드를 복사한다.
-- 0001의 retry_of는 code가 있는 기존 재발급 기록에만 사용할 수 있다.
ALTER TABLE game_visits ADD COLUMN resumed_from INTEGER REFERENCES game_visits(visit_no)
  CHECK (resumed_from IS NULL OR (game='character' AND retry_of IS NULL AND code IS NULL AND result<>'unused'));
ALTER TABLE game_visits ADD COLUMN inherited_code TEXT
  CHECK (inherited_code IS NULL OR (resumed_from IS NOT NULL AND length(inherited_code)=6 AND inherited_code NOT GLOB '*[^0-9]*'));

-- 기존 재발급과 새 재시작을 합쳐 원래 판당 한 건만 허용한다.
ALTER TABLE game_visits ADD COLUMN parent_no INTEGER GENERATED ALWAYS AS (coalesce(resumed_from,retry_of)) VIRTUAL;
CREATE UNIQUE INDEX IF NOT EXISTS restart_parent ON game_visits(parent_no) WHERE parent_no IS NOT NULL;
