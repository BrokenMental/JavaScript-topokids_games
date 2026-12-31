-- 오래된 판 삭제 시 외래 키 검사는 가상 열 parent_no 대신 resumed_from을 직접 조회한다.
CREATE INDEX IF NOT EXISTS visits_by_resumed_from
  ON game_visits(resumed_from) WHERE resumed_from IS NOT NULL;
