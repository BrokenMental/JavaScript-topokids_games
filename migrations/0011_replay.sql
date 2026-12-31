-- 두 게임 모두 기존 입장 설정을 보존하고 다시 하기 버튼은 기본으로 숨긴다.
ALTER TABLE game_access ADD COLUMN replay INTEGER NOT NULL DEFAULT 0 CHECK (replay IN (0,1));
