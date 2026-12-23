import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from '../worker.mjs';

const schema = readFileSync(new URL('../migrations/0001_game_visits.sql', import.meta.url), 'utf8');
const origin = 'https://game.example';

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(schema);
  const DB = {
    prepare(sql) {
      const statement = db.prepare(sql);
      return { bind: (...args) => ({ first: async () => statement.get(...args) ?? null }) };
    }
  };
  const post = (path, data, from = origin) => worker.fetch(new Request(origin + path, {
    method: 'POST', headers: { Origin: from, 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  }), { DB });
  return { db, post };
}

test('재접속은 같은 번호를 받고 결과 재전송은 처음 기록한 값을 유지한다', async t => {
  const { db, post } = setup(t);
  for (const [i, reason] of ['clear', 'wrong', 'timeout', 'pending'].entries()) {
    const key = crypto.randomUUID();
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.deepEqual(await (await post('/api/visit', { key })).json(), { visitNo: i + 1 });
    }
    if (reason === 'pending') break;
    const outcome = { key, reason, round: 5, elapsedMs: 6100 };
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.deepEqual(await (await post('/api/result', outcome)).json(), { visitNo: i + 1 });
    }
    assert.equal((await post('/api/result', { ...outcome, elapsedMs: 6200 })).status, 409);
  }
  db.exec(schema);
  const records = db.prepare('SELECT * FROM game_visits ORDER BY visit_no').all();
  assert.deepEqual(records.map(row => row.result), ['clear', 'wrong', 'timeout', 'pending']);
  assert.deepEqual(records.map(row => row.elapsed_ms), [6100, 6100, 6100, null]);
  assert.deepEqual(records.map(row => !!row.finished_at), [true, true, true, false]);
});

test('잘못된 요청과 발급되지 않은 번호는 기록하지 않는다', async t => {
  const { db, post } = setup(t);
  const key = crypto.randomUUID();
  assert.equal((await post('/api/visit', { key }, 'https://other.example')).status, 403);
  assert.equal((await post('/api/visit', { key: 'invalid' })).status, 400);
  const result = { key, reason: 'clear', round: 5, elapsedMs: 2500 };
  assert.equal((await post('/api/result', result)).status, 409);
  for (const invalid of [{ reason: 'pending' }, { round: 4 }, { round: 6 }, { elapsedMs: -1 },
    { elapsedMs: 25001 }, { elapsedMs: 1.2 }, { reason: 'timeout', elapsedMs: 4999 }]) {
    assert.equal((await post('/api/result', { ...result, ...invalid })).status, 400);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM game_visits').get().n, 0);
});

test('DB 장애는 내부 오류나 접속 번호를 노출하지 않는다', async t => {
  const { db, post } = setup(t);
  db.exec('DROP TABLE game_visits');
  const response = await post('/api/visit', { key: crypto.randomUUID() });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {});
});
