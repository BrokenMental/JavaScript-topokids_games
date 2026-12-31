import { issue } from '../tools/issue-admin-key.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.mjs';

// Workers 전용 비교 함수를 Node의 동일한 API로 대체한다.
import { timingSafeEqual } from 'node:crypto';
crypto.subtle.timingSafeEqual ??= timingSafeEqual;
const schema = readFileSync(new URL('../migrations/0001_game_visits.sql', import.meta.url), 'utf8');
const questions = readFileSync(new URL('../migrations/0002_question_types.sql', import.meta.url), 'utf8');
const started = readFileSync(new URL('../migrations/0003_started_at.sql', import.meta.url), 'utf8');
const standing = readFileSync(new URL('../migrations/0004_clear_standing.sql', import.meta.url), 'utf8');
const sessions = readFileSync(new URL('../migrations/0005_live_sessions.sql', import.meta.url), 'utf8');

export function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  db.exec(questions);
  db.exec(started);
  db.exec(standing);
  db.exec(sessions);
  db.exec(readFileSync(new URL('../migrations/0006_game_access.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0007_runner_loss.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0008_runner_auto_code.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0009_entry_info.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0010_daily_entry.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0011_replay.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0012_restart_code.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0013_visit_history.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0014_resume_lookup.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0015_daily_codes.sql', import.meta.url), 'utf8'));
  const DB = {
    prepare(sql) {
      const q = db.prepare(sql);
      function statement(args) {
        return {
          bind: (...values) => statement(values),
          first: async () => q.get(...args) ?? null,
          all: async () => ({ results: q.all(...args) }),
          run: async () => q.run(...args)
        };
      }
      return statement([]);
    },
    batch: queries => Promise.all(queries.map(q => q.all()))
  };
  const env = { DB,
    ASSETS: { fetch: () => new Response('game html') } };
  const close = () => db.close();
  const setup = issue('setup');
  db.exec(setup.sql);
  const issueRecovery = () => {
    const recovery = issue('recovery');
    db.exec(recovery.sql);
    return recovery.key;
  };
  return { setupKey: setup.key, issueRecovery, db, env, close, run: request => worker.fetch(request, env) };
}
