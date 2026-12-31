-- 기존 참여와 미사용 코드에는 추정값을 채우지 않는다.
ALTER TABLE game_visits ADD COLUMN device TEXT;
ALTER TABLE game_visits ADD COLUMN browser TEXT;
ALTER TABLE game_visits ADD COLUMN entry_source TEXT;
