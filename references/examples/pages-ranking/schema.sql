-- 온라인 순위의 기록. 여러 번 돌려도 같다. 배포(파일 올리기)와 따로 있으므로 게임을 다시 올려도 남는다.
-- scores 는 덧붙이기만 한다: 고치기(UPDATE) · 지우기(DELETE) · 덮어쓰기(REPLACE)를 데이터베이스가 거절한다.
CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, course TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS runs_at ON runs (at);
CREATE TABLE IF NOT EXISTS scores (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  run TEXT NOT NULL UNIQUE,
  course TEXT NOT NULL,
  name TEXT NOT NULL,
  pts INTEGER NOT NULL,
  text TEXT NOT NULL,
  detail TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scores_rank ON scores (course, pts DESC, seq);
CREATE TRIGGER IF NOT EXISTS scores_no_update BEFORE UPDATE ON scores BEGIN SELECT RAISE(ABORT, 'scores is append-only'); END;
CREATE TRIGGER IF NOT EXISTS scores_no_delete BEFORE DELETE ON scores BEGIN SELECT RAISE(ABORT, 'scores is append-only'); END;
CREATE TRIGGER IF NOT EXISTS scores_no_replace BEFORE INSERT ON scores WHEN EXISTS (SELECT 1 FROM scores WHERE run = NEW.run OR seq = NEW.seq) BEGIN SELECT RAISE(ABORT, 'scores is append-only'); END;
-- 화면에서 가릴 기록(부적절한 닉네임 등). 기록 자체는 그대로 남는다
CREATE TABLE IF NOT EXISTS hidden (seq INTEGER PRIMARY KEY, why TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
