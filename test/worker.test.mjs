import assert from 'node:assert/strict';
import test from 'node:test';
import { assertion, fixture } from './fixture.mjs';

const origin = 'https://game.example';
const ip = '192.0.2.1';
const uuid = () => crypto.randomUUID();
const owner = await assertion();
const success = { reason: 'clear', round: 5, elapsedMs: 2500 };
const wrong = { reason: 'wrong', round: 3, elapsedMs: 1500 };
const timeout = { reason: 'timeout', round: 2, elapsedMs: 6300 };

function setup(t) {
  const { db, env, run, close } = fixture();
  t.after(close);
  const send = async (path, data, token = '', from = origin, address = ip) => {
    const response = await run(new Request(origin + path, {
      method: data ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined,
      headers: { Origin: from, 'Content-Type': 'application/json', 'CF-Connecting-IP': address,
        'Cf-Access-Jwt-Assertion': token }
    }));
    const result = response.headers.get('content-type').includes('json') ? await response.json() : {};
    return { ...result, status: response.status };
  };
  const admin = (action, props) => send('/admin', { action, ...props }, owner);
  const issue = (retryOf, key = uuid()) => admin('issue', { key, retryOf });
  const start = (code, key = uuid(), address = ip) => send('/api/start', { code, key }, '', origin, address);
  const finish = (key, outcome) => send('/api/result', { key, ...outcome });
  return { db, env, send, admin, issue, start, finish };
}

test('관리자 문서와 모든 관리 동작은 본인 Access 로그인과 동일 출처를 요구한다', async t => {
  const { env, send, db } = setup(t);
  for (const token of ['', 'unverified', owner.slice(0,-20) + 'broken', await assertion({ exp: 1 }),
    await assertion({ type: 'org' }), await assertion({ nbf: Math.floor(Date.now()/1000) + 300 }),
    await assertion({ aud: ['other'] }), await assertion({ iss: 'https://other.example' }),
    await assertion({ email: 'other@example.test' })]) {
    assert.equal((await send('/admin', null, token)).status, 403);
    for (const action of ['list','issue','block','prize'])
      assert.equal((await send('/admin', { action, key: uuid() }, token)).status, 403);
  }
  assert.equal((await send('/admin', { action: 'list' }, owner, 'https://other.example')).status, 403);
  assert.equal((await send('/admin', null, owner)).status, 200);
  env.ADMIN_EMAIL = '';
  assert.equal((await send('/admin', null, owner)).status, 403);
  assert.equal(db.prepare('SELECT count(*) n FROM game_visits').get().n, 0);
});

test('관리자 단건 발급과 동시 사용, 실패 및 시간 초과 재도전, 중복 지급 금지', async t => {
  const { issue, start, finish, admin, db } = setup(t);
  const requestId = uuid();
  const ticket = await issue(null, requestId);
  assert.match(ticket.code, /^\d{6}$/);
  assert.deepEqual(await issue(null, requestId), ticket);
  assert.equal((await admin('prize', { no: ticket.visit_no })).status, 409);
  const first = uuid();
  const results = await Promise.all([start(ticket.code, first), start(ticket.code)]);
  assert.deepEqual(results.map(r => r.status), [200,409]);
  assert.equal((await start(ticket.code, first)).visitNo, ticket.visit_no);
  assert.equal((await finish(first, wrong)).status, 200);
  assert.equal((await finish(first, wrong)).status, 200);
  assert.equal((await finish(first, success)).status, 409);
  const retry = await issue(ticket.visit_no);
  assert.equal(retry.status, 200);
  assert.equal((await issue(ticket.visit_no)).status, 409);
  const second = uuid();
  await start(retry.code, second);
  assert.equal((await finish(second, timeout)).status, 200);
  const last = await issue(retry.visit_no);
  const third = uuid();
  await start(last.code, third);
  await finish(third, success);
  assert.equal((await issue(last.visit_no)).status, 409);
  for (const status of [200,409]) assert.equal((await admin('prize', { no: last.visit_no })).status, status);
  const list = await admin('list');
  assert.deepEqual(list.stats, { total: 3, finished: 3, cleared: 1, lost: 2, paid: 1, unused: 0 });
  assert.ok(list.rows[0].prize_at && list.rows[0].finished_at && list.rows[0].visited_at);
  assert.equal(list.rows[2].replaced_by, retry.visit_no);
  assert.ok(!JSON.stringify(list).includes(first));
  assert.equal(db.prepare('SELECT count(*) n FROM game_visits').get().n, 3);
});

test('중단한 판은 재발급 뒤 종료할 수 없다', async t => {
  const { issue, start, finish } = setup(t);
  const item = await issue();
  const key = uuid();
  await start(item.code, key);
  assert.equal((await issue(item.visit_no)).status, 200);
  assert.equal((await finish(key, success)).status, 409);
  assert.equal((await start(item.code, key)).status, 409);
});

test('발급 내림차순 10건 페이징, 검색, 조건별 총계', async t => {
  const { admin, issue, start, finish } = setup(t);
  const first = await issue();
  const key = uuid();
  await start(first.code, key);
  await finish(key, success);
  for (let i=0; i<12; i++) await issue();
  const list = await admin('list');
  assert.equal(list.rows.length, 10);
  assert.equal(list.total, 13);
  const last = await admin('list', { page: 2 });
  assert.deepEqual(last.rows.map(r => r.visit_no), [3,2,1]);
  assert.equal((await admin('list', { query: first.code })).total, 1);
  const row = last.rows.at(-1);
  const when = dbTimeInKorea(row.issued_at);
  assert.equal((await admin('list', { query: when, filter: 'clear' })).total, 1);
  assert.equal((await admin('list', { query: row.network.slice(0, 10) })).total, 1);
  assert.equal((await admin('list', { query: '없는 기록' })).total, 0);
  assert.equal((await admin('list', { filter: 'due' })).total, 1);
  assert.equal((await admin('list', { filter: 'unused' })).total, 12);
  assert.equal((await admin('list', { filter: 'unknown' })).status, 400);
  assert.equal((await admin('list', { page: -1 })).status, 400);
});

function dbTimeInKorea(utc) {
  const ms = Date.parse(utc.replace(' ', 'T') + 'Z') + 9 * 3600000;
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

test('IP 식별값 경고·차단·해제와 진행 중 결과 보존', async t => {
  const { send, admin, start, finish, issue, db } = setup(t);
  for(let i=0;i<3;i++) await send('/api/visit', {});
  const { alerts } = await admin('list');
  const { network, visits } = alerts[0];
  assert.equal(visits, 3);
  assert.ok(!JSON.stringify(alerts).includes(ip));
  const a = await issue();
  const b = await issue();
  const key = uuid();
  await start(a.code, key);
  assert.equal((await admin('block', { network, blocked: true })).status, 200);
  assert.equal((await start(b.code)).status, 403);
  assert.equal((await send('/api/visit', {})).status, 403);
  assert.equal((await finish(key, success)).status, 200);
  assert.equal((await start(b.code, uuid(), '192.0.2.2')).status, 200);
  assert.equal((await admin('block', { network, blocked: false })).status, 200);
  const unused = await issue();
  for (let i=0; i<10; i++) await start(a.code);
  assert.equal((await start(unused.code)).status, 429);
  db.exec('UPDATE ip_activity SET window_start=0');
  assert.equal((await start(unused.code)).status, 200);
});

test('미발급·잘못된 값은 거부하고 DB 오류를 노출하지 않는다', async t => {
  const { send, finish, db } = setup(t);
  const key = uuid();
  assert.equal((await send('/api/start', { key, code:'123' })).status, 400);
  assert.equal((await finish(key, success)).status, 409);
  for (const invalid of [{ reason: 'pending' }, { round: 4 }, { round: 6 }, { elapsedMs: -1 },
    { elapsedMs: 25001 }, { elapsedMs: 1.2 }, { reason: 'timeout', elapsedMs: 4999 }]) {
    assert.equal((await finish(key, { ...success, ...invalid })).status, 400);
  }
  db.exec('DROP TABLE game_visits');
  assert.deepEqual(await finish(key, success), { status: 503 });
});
