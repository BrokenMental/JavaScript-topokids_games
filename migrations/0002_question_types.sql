-- 기존 결과는 NULL로 유지한다. 게임 시작 후 실제로 도달한 문제 유형만 순서대로 저장한다.
ALTER TABLE game_visits ADD COLUMN question_types TEXT
  CHECK (question_types IS NULL OR (
    round_no IS NOT NULL AND json_valid(question_types)
    AND json_type(question_types) = 'array' AND json_array_length(question_types) = round_no
  ));
