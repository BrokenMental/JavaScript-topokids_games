import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fixture } from './fixture.mjs';

const origin = 'https://game.example';
const ip = '192.0.2.1';
const uuid = () => crypto.randomUUID();
const randomProof = () => (uuid() + uuid()).replaceAll('-', '');
const success = { reason: 'clear', round: 5, elapsedMs: 2500 };
const wrong = { reason: 'wrong', round: 3, elapsedMs: 1500 };
const timeout = { reason: 'timeout', round: 2, elapsedMs: 6300 };

test('기존 코드와 관리자 설정을 유지하며 두 게임의 공개 기본값을 한 번만 추가한다', t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const migration=name=>readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8');
  for (const name of ['0001_game_visits','0002_question_types','0003_started_at','0004_clear_standing','0005_live_sessions'])
    db.exec(migration(name));
  db.exec("INSERT INTO game_visits(code,issue_key) VALUES ('001234','v4:test'); UPDATE admission_settings SET auto_code=1");
  const sql=migration('0006_game_access');
  db.exec(sql);
  assert.equal(db.prepare("SELECT game FROM game_visits WHERE code='001234'").get().game,'character');
  assert.equal(db.prepare('SELECT auto_code FROM admission_settings').get().auto_code,1);
  db.exec("UPDATE game_access SET enabled=1 WHERE game='runner'");
  db.exec(sql.slice(sql.indexOf('CREATE INDEX')));
  assert.equal(db.prepare('SELECT sum(enabled) AS n FROM game_access').get().n,2);
  db.exec(migration('0007_runner_loss'));
  db.exec(migration('0008_runner_auto_code'));
  db.exec(migration('0009_entry_info'));
  const old=db.prepare('SELECT code,device,browser,entry_source FROM game_visits').get();
  assert.deepEqual({...old},{code:'001234',device:null,browser:null,entry_source:null});
  assert.equal(db.prepare('SELECT runner_lost_at FROM game_visits').get().runner_lost_at,null);
  const add=db.prepare(`INSERT INTO game_visits(game,issue_key,visit_key,visited_at,network,result)
    VALUES (?,?,?,?,'test','pending')`);
  for (const [game,time] of [['character','15:00:01'],['character','14:59:59'],['character','15:00:00'],
    ['runner','15:00:00'],['character','15:00:00']]) add.run(game,uuid(),uuid(),'2026-12-31 '+time);
  const daily=migration('0010_daily_entry');
  db.exec(daily);
  db.exec(daily.slice(daily.indexOf('WITH numbered')));
  assert.deepEqual(db.prepare('SELECT daily_no FROM game_visits ORDER BY visit_no').all().map(r=>r.daily_no),
    [null,3,1,1,1,2]);
  assert.throws(()=>db.exec('UPDATE game_visits SET daily_no=1 WHERE visit_no=2'),/UNIQUE/);
  assert.throws(()=>db.exec('UPDATE game_visits SET daily_no=1 WHERE visit_no=1'),/CHECK/);
  db.exec("INSERT INTO game_visits(code,issue_key,retry_of) VALUES ('004321','v4:old',2)");
  db.exec(migration('0011_replay'));
  db.exec(migration('0012_restart_code'));
  assert.deepEqual({...db.prepare("SELECT code,parent_no,inherited_code FROM game_visits WHERE issue_key='v4:old'").get()},
    {code:'004321',parent_no:2,inherited_code:null});
  assert.throws(()=>db.exec('UPDATE game_visits SET resumed_from=2 WHERE visit_no=3'),/UNIQUE/);
  assert.throws(()=>db.exec("UPDATE game_visits SET inherited_code='000042' WHERE visit_no=3"),/CHECK/);
  db.exec(migration('0013_visit_history'));
  db.exec(migration('0014_resume_lookup'));
  db.exec(`UPDATE game_visits SET code='000042', issued_at='2026-12-30 14:59:59' WHERE visit_no=3;
    UPDATE game_visits SET resumed_from=3, inherited_code='000042' WHERE visit_no=4;
    UPDATE game_visits SET code='000043', runner_lost_at=visited_at WHERE visit_no=5;
    UPDATE game_visits SET game='runner', runner_from=5, runner_code='000043' WHERE visit_no=6;`);
  const before=db.prepare('SELECT * FROM game_visits ORDER BY visit_no').all();
  // 콘솔에 붙여넣는 과정에서 줄바꿈이 공백으로 바뀌어도 모든 문장이 실행돼야 한다.
  db.exec(migration('0015_daily_codes').replace(/\r?\n/g,' '));
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE type='trigger' AND tbl_name='game_visits' AND instr(sql,'issue_day')>0").get().n,2);
  const after=db.prepare('SELECT * FROM game_visits ORDER BY visit_no').all();
  assert.deepEqual(after.map(({source_day,issue_day,...row})=>row),before.map(row=>({...row})));
  assert.equal(after[3].issue_day,'2026-12-30');
  assert.equal(after[5].issue_day,after[4].issue_day);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});

async function setup(t, authorized = true) {
  const { db, env, run, close, setupKey: key, issueRecovery } = fixture();
  t.after(close);
  const send = async (path, data, token = '', from = origin, address = ip, ua = '') => {
    const response = await run(new Request(origin + path, {
      method: data ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined,
      headers: { Origin: from, 'Content-Type': 'application/json', 'CF-Connecting-IP': address,
        Cookie: token, 'User-Agent': ua }
    }));
    const result = response.headers.get('content-type').includes('json') ? await response.json() : {};
    const cookie = response.headers.get('Set-Cookie');
    return cookie ? { ...result, status: response.status, cookie } : { ...result, status: response.status };
  };
  const proof = randomProof();
  assert.notEqual(key, db.prepare('SELECT setup_key FROM admin_owner').get().setup_key);
  const register = (setupKey = key, value = proof) => send('/admin', { action: 'setup', setupKey, proof: value });
  const login = (value = proof) => send('/admin', { action: 'login', proof: value });
  const owner = authorized ? (await register()).cookie.split(';')[0] : '';
  const admin = (action, props) => send('/admin', { action, ...props }, owner);
  const issue = (key = uuid()) => admin('issue', { key });
  const start = (code, key = uuid(), address = ip) => send('/api/start', { code, key }, '', origin, address);
  const finish = (key, outcome) => send('/api/result', { key, ...outcome });
  return { db, env, send, admin, issue, start, finish, login, owner, register, proof, key, issueRecovery };
}

test('최초 설정 키 확인과 동시 등록, 재설정 금지, 동일 출처 검사', async t => {
  const { send, db, login, register, key, proof } = await setup(t, false);
  assert.equal((await send('/admin')).status, 200);
  for (const token of ['', '__Host-booth=' + '0'.repeat(64)]) {
    for (const action of ['list','issue','block','prize'])
      assert.equal((await send('/admin', { action, key: uuid() }, token)).status, 401);
  }
  const info = await send('/admin', { action: 'auth' });
  assert.equal(info.setup, true);
  assert.ok(!JSON.stringify(info).includes(key));
  assert.equal((await register('invalid')).status, 401);
  assert.equal((await login()).status, 409);
  assert.equal((await send('/admin', { action: 'setup', setupKey: key, proof }, '', 'https://other.example')).status, 403);
  const results = await Promise.all([register(), register()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal((await register(key, randomProof())).status, 409);
  assert.equal((await send('/admin', { action: 'auth' })).setup, false);
  const owner = db.prepare('SELECT * FROM admin_owner').get();
  assert.equal(owner.setup_key, null);
  assert.notEqual(owner.password_hash, proof);
  assert.equal((await login()).status, 200);
  db.exec('DELETE FROM admin_owner');
  assert.equal((await login()).status, 503);
});

test('D1 복구 키로만 관리자 차단을 풀고 모든 세션과 이전 키를 폐기한다', async t => {
  const { db, send, admin, login, issue, issueRecovery } = await setup(t);
  const readKey = () => db.prepare('SELECT recovery_key FROM admission_settings').get().recovery_key;
  const statusSql = readFileSync(new URL('../tools/check-recovery.sql', import.meta.url), 'utf8');
  const status = () => ({...db.prepare(statusSql).get()});
  db.prepare("UPDATE admission_settings SET recovery_key = 'legacy' WHERE id = 1").run();
  assert.deepEqual(status(), {recovery_status: 'registration_required'});
  const recoveryKey = issueRecovery();
  assert.deepEqual(status(), {recovery_status: 'verifier_present'});
  assert.notEqual(readKey(), recoveryKey);
  const proof = randomProof();
  const recover = (key = recoveryKey, from = origin) => send('/admin', {
    action: 'recover', recoveryKey: key, salt: uuid().replaceAll('-', ''), proof
  }, '', from);
  await issue();
  const other = (await login()).cookie.split(';')[0];
  assert.ok(!JSON.stringify(await admin('list')).includes(recoveryKey));
  assert.ok(!JSON.stringify(await send('/admin', { action: 'auth' })).includes(recoveryKey));
  for (let i = 0; i < 5; i++) await login(randomProof());
  assert.equal((await admin('list')).status, 403);
  assert.equal((await recover('0'.repeat(48))).status, 403);
  assert.equal((await recover(recoveryKey, 'https://other.example')).status, 403);
  assert.equal((await login()).status, 403);
  db.exec("INSERT INTO admin_attempts VALUES ('other',5,1)");
  const results = await Promise.all([recover(), recover()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 403]);
  assert.notEqual(readKey(), recoveryKey);
  assert.deepEqual(status(), {recovery_status: 'used'});
  assert.equal((await recover()).status, 403);
  assert.equal(db.prepare('SELECT count(*) AS n FROM admin_sessions').get().n, 0);
  assert.equal(db.prepare('SELECT network FROM admin_attempts').get().network, 'other');
  assert.equal((await admin('list')).status, 401);
  assert.equal((await send('/admin', { action: 'list' }, other)).status, 401);
  assert.equal((await login()).status, 401);
  const token = (await login(proof)).cookie.split(';')[0];
  assert.equal((await send('/admin', { action: 'list' }, token)).total, 1);
});

test('입장할 때 코드를 소진하고 준비 완료부터 시작 시간과 통계를 기록한다', async t => {
  const { admin, issue, start, send, finish, db } = await setup(t);
  const list = filter => admin('list', { filter });
  const stats = () => admin('statistics', { day: 'all' });
  const key = uuid();
  const { code, visit_no } = await issue();
  await start(code, key);
  assert.equal((await start(code)).status, 409);
  const before = (await list('preparing')).rows[0];
  assert.equal(before.result, 'preparing');
  assert.equal(before.started_at, null);
  assert.equal(before.seconds_left, null);
  assert.equal((await list('pending')).total, 0);
  assert.equal((await stats()).codes.used, 1);
  assert.equal((await stats()).plays.started, 0);
  assert.equal((await send('/api/ready', { key: uuid() })).status, 409);
  assert.equal((await send('/api/ready', { key, readyAge: -1 })).status, 400);
  db.exec("UPDATE game_visits SET visited_at='2020-01-01 14:59:59'");
  assert.equal((await send('/api/ready', { key })).visitNo, visit_no);
  const started = (await list('pending')).rows[0].started_at;
  assert.ok(started > '2020-01-01 14:59:59');
  assert.equal((await list('preparing')).total, 0);
  assert.equal((await stats()).plays.pending, 1);
  assert.equal((await send('/api/ready', { key, readyAge: 60 })).visitNo, visit_no);
  await finish(key, { ...wrong, readyAge: 120 });
  assert.equal((await list('lost')).rows[0].started_at, started);
  assert.equal((await send('/api/ready', { key })).status, 409);
});

test('다른 코드 발급은 준비 중인 판에 영향을 주지 않고 자동 발급과 시작 알림 유실도 처리한다', async t => {
  const { admin, issue, start, send, finish, db } = await setup(t);
  const ticket = await issue();
  const key = uuid();
  await start(ticket.code, key);
  await issue();
  assert.equal((await admin('list', { filter: 'preparing' })).total, 1);
  assert.equal((await send('/api/ready', { key })).status, 200);
  const direct = uuid();
  await admin('directEntry', { enabled: true, autoCode: true, confirmed: true });
  await send('/api/start', { key: direct, direct: true });
  await admin('directEntry', { enabled: false });
  assert.equal((await admin('list', { filter: 'preparing' })).total, 1);
  assert.equal((await send('/api/ready', { key: direct })).status, 200);
  const offline = uuid();
  await start((await issue()).code, offline);
  db.prepare("UPDATE game_visits SET visited_at=datetime('now','-30 seconds') WHERE visit_key=?").run(offline);
  assert.equal((await finish(offline, { ...success, readyAge: 15 })).status, 200);
  const [row] = (await admin('list', { filter: 'clear' })).rows;
  assert.equal(Date.parse(row.finished_at + 'Z') - Date.parse(row.started_at + 'Z'), 15000);
  assert.equal((await admin('statistics', { day: 'all' })).plays.started, 3);
});

test('미발급 설정과 이전 관리자의 요청은 새 입장을 열지 않고 수동 코드와 기존 결과는 보존한다', async t => {
  const { db, send, admin, issue, start, finish } = await setup(t);
  const ticket = await issue();
  const old = { enabled: true, confirmed: true };
  assert.equal((await send('/admin', { action: 'directEntry', ...old })).status, 401);
  for (const args of [old, {...old,autoCode:false}, {...old,minutes:10}, {...old,autoCode:1}])
    assert.equal((await admin('directEntry',args)).status,400);
  assert.equal((await admin('list',{filter:'direct'})).status,400);
  for (const permanent of [0,1]) {
    db.exec(`UPDATE admission_settings SET direct_entry=${permanent},auto_code=0;
      UPDATE admission_timer SET ends_at=${permanent ? 0 : "unixepoch('now')+600"}`);
    for (const rowsOnly of [false,true]) {
      const data = await admin('list',{rowsOnly});
      assert.equal(data.directEntry,false);
      assert.equal(data.autoCode,false);
      assert.equal(data.directUntil,null);
    }
    assert.equal((await send('/api/start',{direct:true,key:uuid()})).status,428);
  }
  assert.equal((await admin('list')).stats.total,1);
  assert.equal((await start(ticket.code)).visitNo,1);
  const key=uuid();
  db.prepare(`INSERT INTO game_visits(issue_key,visit_key,visited_at,result,network)
    VALUES ('direct:'||?1,?1,CURRENT_TIMESTAMP,'pending','legacy')`).run(key);
  assert.equal((await finish(key,success)).visitNo,2);
  assert.equal((await admin('prize',{no:2})).status,200);
  const list=await admin('list');
  assert.equal(list.issuedCount,1);
  assert.ok(list.rows.find(r=>r.visit_no===2).prize_at);
  assert.equal((await admin('directEntry',{...old,autoCode:true})).autoCode,true);
  assert.match((await send('/api/start',{key:uuid(),direct:true})).code,/^\d{4}$/);
});

test('과거 미발급 기록은 개별 승인이나 이전 승인으로 새 판을 만들 수 없다', async t => {
  const { db, send, admin, finish }=await setup(t);
  const key=uuid();
  db.prepare(`INSERT INTO game_visits(issue_key,visit_key,visited_at,result,network)
    VALUES ('direct:'||?1,?1,CURRENT_TIMESTAMP,'pending','legacy')`).run(key);
  const {visitNo:no}=await finish(key,timeout);
  assert.equal((await admin('allowRestart',{no,confirmed:true})).status,409);
  db.exec("UPDATE game_visits SET restart_until=unixepoch('now')+300");
  assert.equal((await send('/api/session',{key})).allowed,false);
  assert.equal((await send('/api/start',{key:uuid(),restartFrom:key})).status,409);
  const list=await admin('list');
  assert.equal(list.total,1);
  assert.equal(list.rows[0].restart_until,null);
  assert.equal(list.rows[0].result,'timeout');
});

test('자동 발급은 시작할 때 한 번만 사용하고 수동 코드, 차단과 자동 종료를 유지한다', async t => {
  const { db, admin, send, start, issue, finish } = await setup(t);
  const manual = await issue();
  const enable = { enabled: true, autoCode: true, minutes: 10, confirmed: true };
  assert.equal((await admin('directEntry', { ...enable, confirmed: false })).status, 400);
  assert.equal((await admin('directEntry', enable)).autoCode, true);
  await send('/api/visit', {});
  assert.equal((await admin('list')).stats.total, 1);
  const key = uuid();
  const enter = key => send('/api/start', { key, direct: true });
  const [a, b] = await Promise.all([enter(key), enter(key)]);
  assert.equal(a.status, 200);
  assert.deepEqual(a, b);
  assert.match(a.code, /^\d{4}$/);
  assert.notEqual(a.code, manual.code);
  assert.equal((await start(a.code)).status, 409);
  assert.equal((await start(manual.code)).status, 200);
  const list = await admin('list', { filter: 'auto' });
  assert.equal(list.total, 1);
  assert.equal(list.stats.unused, 0);
  assert.equal(list.directCount, 0);
  assert.equal(list.rows[0].code, a.code);
  assert.equal(list.rows[0].result, 'preparing');
  const {network} = db.prepare('SELECT network FROM game_visits WHERE visit_no=?').get(a.visitNo);
  await admin('block', { network, blocked: true });
  assert.equal((await enter(uuid())).status, 403);
  await admin('block', { network, blocked: false });
  db.exec("UPDATE admission_timer SET ends_at=unixepoch('now')-1");
  assert.equal((await enter(uuid())).status, 428);
  assert.equal((await admin('list')).autoCode, false);
  assert.deepEqual(await enter(key), a);
  assert.equal((await finish(key, wrong)).status, 200);
  assert.equal((await enter(key)).status, 428);
});

test('자동 발급은 마지막 코드까지 사용한 뒤 미사용 판을 만들지 않고 중단한다', async t => {
  const { db, admin, send } = await setup(t);
  db.exec("WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM nums WHERE n<9999) " +
    "INSERT INTO game_visits(code, issue_key) SELECT printf('%06d',n),'v4:'||n FROM nums");
  t.mock.method(crypto, 'getRandomValues', a => a.fill(1));
  await admin('directEntry', { enabled: true, autoCode: true, confirmed: true });
  const enter = () => send('/api/start', { key: uuid(), direct: true });
  assert.equal((await enter()).code, '0000');
  assert.equal((await enter()).status, 507);
  assert.equal((await admin('list', { filter: 'auto' })).total, 1);
});

test('같은 IP에서도 최근 응답과 진행 라운드는 세션별로 구분하고 늦은 알림은 무시한다', async t => {
  const { db, admin, issue, start, send, finish } = await setup(t);
  const key = uuid();
  await start((await issue()).code, key);
  await start((await issue()).code);
  const active = () => admin('list', { filter: 'active' });
  assert.equal((await active()).total, 2);
  const ready = round => send('/api/ready', { key, round });
  assert.equal((await ready(6)).status, 400);
  for (const round of [1, 3, 2]) assert.equal((await ready(round)).status, 200);
  db.exec("UPDATE game_visits SET last_seen=unixepoch('now')-61");
  assert.equal((await active()).total, 0);
  assert.equal((await send('/api/session', { key: uuid() })).status, 404);
  assert.equal((await send('/api/session', { key })).allowed, false);
  const list = await active();
  assert.equal(list.total, 1);
  assert.equal(list.rows[0].live_round, 3);
  assert.equal(list.rows[0].result, 'pending');
  assert.ok(!JSON.stringify(list).includes(key));
  await finish(key, wrong);
  assert.equal((await ready(4)).status, 409);
  assert.equal((await active()).rows[0].result, 'wrong');
});

test('오래된 판 삭제 시 외래 키 확인을 위해 참여 내역 전체를 읽지 않는다', t => {
  const { db, close } = fixture();
  t.after(close);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  const plan = db.prepare('EXPLAIN QUERY PLAN DELETE FROM game_visits WHERE visit_no = ?')
    .all(1).map(row => row.detail).join('\n');
  assert.doesNotMatch(plan, /SCAN game_visits\b/);
  assert.match(plan, /SEARCH game_visits .*\(resumed_from=\?\)/);
});

for (const game of ['character','runner']) {
  test(game+' 같은 코드 재시작은 완료할 때마다 최근 세 결과만 남기고 발급과 중복 요청을 구분한다',async t=>{
    const {db,admin,send,finish}=await setup(t);
    await admin('access',{game,enabled:true,confirmed:true});
    const {code}=await admin('issue',{key:uuid(),game});
    let key=uuid(), visit=await send('/api/start',{game,key,code});
    const first=visit.visitNo;
    const history=no=>admin('history',{game,no});
    const keys=[];
    assert.equal((await send('/admin',{action:'history',game,no:first})).status,401);
    for (let n=1;n<=6;n++) {
      keys.push(key);
      assert.equal(visit.dailyNo,n);
      const next={game,key:uuid(),restartFrom:key,sameCode:true};
      const restart=body=>send('/api/start',body);
      assert.equal((await restart(next)).status,409);
      const run={distance:n*20,ms:5000,stars:3,fevers:0,combo:3};
      const outcome=game==='runner'?{game,reason:'lost',run}:n%2?success:wrong;
      const saved=await finish(key,outcome);
      assert.equal(saved.status,200);
      if (outcome===success) assert.deepEqual(saved.standing,{rank:1,total:n===1?1:2});
      assert.deepEqual(await finish(key,outcome),saved);
      if (n===1) {
        await admin('access',{game,enabled:false,confirmed:true});
        assert.notEqual((await restart(next)).status,200);
        await admin('access',{game,enabled:true,confirmed:true});
      }
      const rows=(await history(visit.visitNo)).rows;
      const expected=Array.from({length:Math.min(n,3)},(_,i)=>n-i);
      assert.deepEqual(rows.map(r=>r.daily_no),expected);
      if(game==='runner') assert.deepEqual(rows[0].run,run);
      else assert.equal(rows[0].result,outcome.reason);
      assert.ok(!JSON.stringify(rows).includes(key));
      assert.equal(db.prepare('SELECT count(*) n FROM game_visits').get().n,Math.min(n,3));
      if(n>3)assert.equal(db.prepare('SELECT 1 FROM game_visits WHERE visit_key=?').get(keys[n-4]),undefined);
      if(n===6) break;
      const other=game==='runner'?'character':'runner';
      assert.notEqual((await restart({...next,game:other})).status,200);
      visit=await restart(next);
      assert.equal(visit.status,200);
      assert.equal(visit.code,code);
      assert.deepEqual(await restart(next),visit);
      assert.equal((await restart({...next,key:uuid()})).status,409);
      assert.deepEqual((await history(visit.visitNo)).rows.map(r=>r.daily_no),expected);
      key=next.key;
    }
    const list=await admin('list',{game,query:code});
    assert.deepEqual(list.rows.map(r=>r.daily_no),[6,5,4]);
    assert.equal(list.issuedCount,1);
    assert.equal(list.directCount,0);
    assert.equal(list.rows[0].restarted_from,list.rows[1].visit_no);
    assert.deepEqual((await history(list.rows[2].visit_no)).rows.map(r=>r.daily_no),[6,5,4]);
    assert.equal((await send('/api/start',{game,key:uuid(),code})).status,409);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  });
}

test('관리자가 승인한 탈락 세션만 한 번 재시작하고 응답 유실과 중복 요청에도 원본을 남긴다', async t => {
  const { db, admin, issue, start, send, finish } = await setup(t);
  const key = uuid();
  const { visit_no: no, code } = await issue();
  const props = { no, confirmed: true };
  const allow = () => admin('allowRestart', props);
  const status = nextKey => send('/api/session', { key, nextKey });
  const restart = (next = uuid(), from = key) => send('/api/start', { key: next, restartFrom: from });
  await start(code, key);
  assert.equal((await allow()).status, 409);
  await finish(key, wrong);
  assert.equal((await restart()).status, 409);
  assert.equal((await send('/admin', { action: 'allowRestart', ...props })).status, 401);
  assert.equal((await admin('allowRestart', { no })).status, 400);
  assert.equal((await allow()).status, 200);
  assert.equal((await allow()).status, 409);
  assert.equal((await status()).allowed, true);
  assert.equal((await restart(uuid(), uuid())).status, 409);
  db.exec("UPDATE game_visits SET restart_until=unixepoch('now')");
  assert.equal((await status()).allowed, false);
  assert.equal((await restart()).status, 409);
  assert.equal((await allow()).status, 200);
  const keys = [uuid(), uuid()];
  const results = await Promise.all(keys.map(k => restart(k)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const i = results.findIndex(r => r.status === 200);
  const next = keys[i];
  assert.equal((await status()).allowed, false);
  assert.equal((await status(next)).allowed, true);
  assert.deepEqual(await restart(next), results[i]);
  assert.equal(results[i].code, code);
  assert.equal(results[i].dailyNo, 2);
  assert.equal((await start(code)).status, 409);
  assert.equal((await allow()).status, 409);
  assert.equal((await finish(next, success)).status, 200);
  assert.equal((await admin('allowRestart', { ...props, no: results[i].visitNo })).status, 409);
  const list = await admin('list');
  assert.deepEqual(list.rows.map(r => r.result), ['clear', 'wrong']);
  assert.equal(list.rows[0].restarted_from, no);
  assert.equal(list.rows[0].issued_at,null);
  assert.deepEqual(list.rows.map(r=>r.code),[code,code]);
  assert.equal((await admin('list',{query:code})).total,2);
  assert.equal((await admin('list',{filter:'auto'})).total,0);
  assert.equal(list.issuedCount,1);
  assert.equal(list.directCount,0);
  const report = await admin('statistics',{day:'all'});
  assert.equal(report.codes.issued,1);
  assert.equal(report.codes.used,1);
  assert.equal(report.plays.direct,0);
  assert.equal(report.plays.finished,2);
  assert.equal(list.rows[1].next_visit, results[i].visitNo);
  assert.equal((await admin('list', { filter: 'active' })).total, 1);
});

test('코드 소진 후 연속 개별 승인도 처음 자동 발급한 0000을 유지한다', async t => {
  const {db,admin,send,finish}=await setup(t);
  db.exec("WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM nums WHERE n<9999) " +
    "INSERT INTO game_visits(code,issue_key) SELECT printf('%06d',n),'v4:'||n FROM nums");
  await admin('directEntry',{enabled:true,autoCode:true,confirmed:true});
  let key=uuid();
  let visit=await send('/api/start',{key,direct:true});
  assert.equal(visit.code,'0000');
  for (const n of [2,3]) {
    await finish(key,timeout);
    assert.equal((await admin('allowRestart',{no:visit.visitNo,confirmed:true})).status,200);
    const restartFrom=key;
    key=uuid();
    visit=await send('/api/start',{key,restartFrom});
    assert.equal(visit.status,200);
    assert.equal(visit.code,'0000');
    assert.equal(visit.dailyNo,n);
    assert.deepEqual(await send('/api/start',{key,restartFrom}),visit);
  }
  const list=await admin('list',{query:'0000'});
  assert.equal(list.issuedCount,10000);
  assert.deepEqual(list.rows.map(r=>r.daily_no),[3,2,1]);
  assert.equal((await admin('list',{filter:'auto'})).total,1);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
});

test('자동 발급 판도 차단 중에는 승인을 소모하지 않고 해제 후 같은 코드로 재시작한다', async t => {
  const { admin, send, finish, db } = await setup(t);
  await admin('directEntry', { enabled: true, autoCode: true, confirmed: true });
  const key = uuid();
  const { visitNo: no, code } = await send('/api/start', { key, direct: true });
  await admin('directEntry', { enabled: false });
  await finish(key, timeout);
  const { network } = db.prepare('SELECT network FROM game_visits WHERE visit_no=?').get(no);
  assert.equal((await admin('allowRestart', { no, confirmed: true })).status, 200);
  const restart = () => send('/api/start', { key: uuid(), restartFrom: key });
  await admin('block', { network, blocked: true });
  assert.equal((await restart()).status, 403);
  await admin('block', { network, blocked: false });
  const child = await restart();
  assert.equal(child.status, 200);
  assert.equal(child.code, code);
  assert.equal((await admin('list')).issuedCount,1);
  assert.equal((await admin('list',{query:code})).total,2);
});

test('시간제 자동 발급은 DB 시각으로 종료되고 수동 전환과 진행 중 결과를 보존한다', async t => {
  const { admin, db, send, finish } = await setup(t);
  const startAuto = key => send('/api/start', { key, direct: true });
  const enable = minutes => admin('directEntry', { enabled: true, autoCode: true, confirmed: true, minutes });
  for (const invalid of [1, -10, 90, null, '30']) assert.equal((await enable(invalid)).status, 400);
  assert.equal((await admin('directEntry', { enabled: true, minutes: 10 })).status, 400);
  for (const minutes of [10, 30, 60]) {
    const status = await enable(minutes);
    assert.equal(status.directEntry, true);
    assert.ok(Math.abs(status.directUntil - status.clock - minutes * 60) <= 1);
    assert.equal((await admin('list')).directUntil, status.directUntil);
  }
  const key = uuid();
  assert.equal((await startAuto(key)).visitNo, 1);
  db.exec("UPDATE admission_timer SET ends_at=unixepoch('now')");
  assert.equal((await startAuto(uuid())).status, 428);
  assert.equal((await admin('list')).directEntry, false);
  assert.equal((await finish(key, success)).visitNo, 1);
  assert.equal((await finish(key, success)).visitNo, 1);
  assert.equal((await admin('list')).stats.finished, 1);
  await enable(30);
  await admin('directEntry', { enabled: false });
  assert.equal((await startAuto(uuid())).status, 428);
  await enable(10);
  assert.equal((await enable(0)).directUntil, null);
  assert.equal((await startAuto(uuid())).visitNo, 2);
});

test('상세 통계는 달리기에서 퀴즈 집계를 생략하고 단일 날짜는 시작 건수로 표시한다',async t=>{
  const {env,admin}=await setup(t);
  const batch=env.DB.batch;
  const counts=[];
  env.DB.batch=queries=>{counts.push(queries.length);return batch(queries);};
  for (const game of ['character','runner']) {
    for (const day of ['today','all']) {
      const report=await admin('statistics',{game,day});
      assert.equal(report.status,200);
      for (const key of ['dates','hours','rounds','types']) assert.deepEqual(report[key],[]);
      assert.equal(report.plays.pending,0);
      assert.equal(report.plays.average,null);
    }
  }
  assert.deepEqual(counts,[5,6,3,4]);
});

test('상세 통계는 수동·자동 코드의 발급일과 시작일을 한국 시각으로 나눈다', async t => {
  const { send, admin, db, issue, start, finish } = await setup(t);
  const stats = day => admin('statistics', { day });
  assert.equal((await send('/admin', { action: 'statistics' })).status, 401);
  for (const invalid of ['2026-02-29', '2026-13-01', 'invalid', 1, null])
    assert.equal((await stats(invalid)).status, 400);
  const empty = await stats('today');
  assert.equal(empty.day, dbTimeInKorea(new Date().toISOString().slice(0, 19)).slice(0, 10));
  assert.equal(empty.plays.started, 0);
  assert.equal(empty.plays.average, null);
  const play = async outcome => {
    const ticket = await issue();
    const key = uuid();
    await start(ticket.code, key);
    await send('/api/ready', { key });
    if (outcome) await finish(key, outcome);
    return ticket.visit_no;
  };
  await play(wrong);
  await admin('prize', { no: await play(success) });
  await play(timeout);
  await play();
  await issue();
  await admin('directEntry', { enabled: true, autoCode: true, confirmed: true });
  const key = uuid();
  await send('/api/start', { key, direct: true });
  await finish(key, { ...success, elapsedMs: 3500 });
  db.exec(`UPDATE game_visits SET issued_at='2020-01-01 14:59:59',
    visited_at=CASE WHEN visited_at IS NOT NULL THEN '2020-01-01 14:59:59' END,
    started_at=CASE WHEN visited_at IS NOT NULL THEN '2020-01-01 15:00:00' END;
    UPDATE game_visits SET started_at='2020-01-02 14:59:59' WHERE visit_no=1;`);
  await play();
  const before = await stats('2020-01-01');
  assert.equal(before.plays.started, 0);
  assert.deepEqual(before.codes, { issued: 6, used: 5, expired: 1 });
  const next = await stats('2020-01-02');
  assert.deepEqual(next.plays, { started: 5, finished: 4, cleared: 2, wrong: 1, timeout: 1,
    pending: 1, direct: 0, due: 1,
    average: 3000, fastest: 2500, slowest: 3500 });
  assert.equal(next.codes.issued, 0);
  assert.deepEqual(next.dates, [{ day: '2020-01-02', n: 5 }]);
  assert.deepEqual(next.hours, [{ hour: '00', n: 4 }, { hour: '23', n: 1 }]);
  assert.deepEqual(next.rounds, [{ round: 2, wrong: 0, timeout: 1 }, { round: 3, wrong: 1, timeout: 0 }]);
  const all = await stats('all');
  assert.equal(all.plays.pending, 2);
  assert.equal(all.plays.started, 6);
  assert.equal(all.dates.length, 2);
  assert.equal(all.codes.issued, 7);
});

test('실제 출제 유형별 집계와 탈락 필터는 이전 기록과 재전송을 구분한다', async t => {
  const { admin, issue, start, finish, db } = await setup(t);
  const record = async outcome => {
    const key = uuid();
    const ticket = await issue();
    await start(ticket.code, key);
    assert.equal((await finish(key, outcome)).status, 200);
    return key;
  };
  const failed = { ...wrong, types: ['missingName', 'picture', 'sequence'] };
  const key = await record(failed);
  assert.equal((await finish(key, failed)).status, 200);
  assert.equal((await finish(key, { ...failed, types: ['picture', 'sequence', 'missingName'] })).status, 409);
  await record({ ...timeout, types: ['sequence', 'missingPicture'] });
  await record({ ...success, types: ['findByName', 'chooseName', 'pieces', 'sequence', 'missingPicture'] });
  await record(wrong);
  const list = (filter, query) => admin('list', { filter, query });
  assert.deepEqual((await list('all')).rows.map(r => r.failed_type), [null, null, 'missingPicture', 'sequence']);
  assert.equal((await list('lost')).total, 3);
  assert.equal((await list('lost:sequence')).total, 1);
  assert.equal((await list('lost:sequence', '없는 기록')).total, 0);
  assert.equal((await list('lost:missingName')).total, 0);
  assert.equal((await list('lost:unknown')).status, 400);
  const stats = async day => (await admin('statistics', { day })).types;
  const rows = await stats('all');
  assert.equal(rows.reduce((n,r) => n + r.shown, 0), 10);
  assert.deepEqual(rows.find(r => r.type === 'sequence'), { type: 'sequence', shown: 3, wrong: 1, timeout: 0 });
  assert.deepEqual(rows.find(r => r.type === 'missingPicture'), { type: 'missingPicture', shown: 2, wrong: 0, timeout: 1 });
  db.prepare("UPDATE game_visits SET visited_at='2020-01-01 15:00:00' WHERE visit_key=?").run(key);
  assert.equal((await stats('2020-01-02')).length, 3);
  assert.deepEqual(await stats('2020-01-01'), []);
});

test('첫 라운드 같은 그림 찾기는 기존 그림 조각 힌트와 별도로 집계한다', async t => {
  const {admin,issue,start,finish}=await setup(t);
  const key=uuid();
  await start((await issue()).code,key);
  assert.equal((await finish(key,{...wrong,round:1,types:['match']})).status,200);
  assert.equal((await admin('list',{filter:'lost:match'})).total,1);
  assert.equal((await admin('list',{filter:'lost:picture'})).total,0);
  assert.deepEqual((await admin('statistics',{day:'all'})).types,[{type:'match',shown:1,wrong:1,timeout:0}]);
});

test('잘못된 출제 기록을 거부해도 정상 결과를 제출할 수 있다', async t => {
  const { issue, start, finish } = await setup(t);
  const key = uuid();
  await start((await issue()).code, key);
  for (const types of [[], null, 'abc', ['picture'], ['unknown','text','text'], ['text',null,'sequence']])
    assert.equal((await finish(key, { ...wrong, types })).status, 400);
  assert.equal((await finish(key, { ...wrong, types: ['text','text','text'] })).status, 200);
});

test('세션 쿠키 보호, 로그아웃, 만료와 비밀번호 초기화', async t => {
  const { send, db, login, register } = await setup(t, false);
  const { cookie } = await register();
  assert.match(cookie, /^__Host-booth=[a-f0-9]{64}; Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=28800$/);
  const owner = cookie.split(';')[0];
  const list = () => send('/admin', { action: 'list' }, owner);
  assert.equal((await list()).status, 200);
  assert.notEqual(db.prepare('SELECT token_hash FROM admin_sessions').get().token_hash, owner.split('=')[1]);
  assert.equal((await send('/admin', { action: 'list' }, owner, 'https://other.example')).status, 403);
  assert.match((await send('/admin', { action: 'logout' }, owner)).cookie, /Max-Age=0/);
  assert.equal((await list()).status, 401);
  const second = (await login()).cookie.split(';')[0];
  db.exec('UPDATE admin_sessions SET expires_at=0');
  assert.equal((await send('/admin', { action: 'list' }, second)).status, 401);
  const third = (await login()).cookie.split(';')[0];
  db.exec('UPDATE admin_owner SET password_hash=NULL, salt=lower(hex(randomblob(16))), setup_key=lower(hex(randomblob(24))) WHERE id=1');
  assert.equal((await send('/admin', { action: 'list' }, third)).status, 401);
  assert.equal((await login()).status, 409);
});

test('연속 5회 실패한 IP는 수동 해제까지 관리자 접근만 차단한다', async t => {
  const { db, login, send, admin, proof } = await setup(t);
  for (let i = 0; i < 4; i++) assert.equal((await login(randomProof())).status, 401);
  assert.equal((await login()).status, 200);
  for (let i = 0; i < 4; i++) assert.equal((await login(randomProof())).status, 401);
  assert.equal((await login(randomProof())).status, 403);
  db.exec('UPDATE admin_attempts SET last_try=0');
  assert.equal((await login()).status, 403);
  assert.equal((await admin('list')).status, 403);
  assert.equal((await send('/admin', { action: 'login', proof }, '', origin, '192.0.2.2')).status, 200);
  assert.equal((await send('/api/visit', {})).status, 200);
  db.exec('DELETE FROM admin_attempts WHERE attempts>=5');
  assert.equal((await login()).status, 200);
});

test('관리자 단건 발급과 동시 사용, 오답 및 시간 초과 기록, 중복 지급 금지', async t => {
  const { issue, start, finish, admin, db } = await setup(t);
  const requestId = uuid();
  const ticket = await issue(requestId);
  assert.match(ticket.code, /^\d{4}$/);
  assert.deepEqual(await issue(requestId), ticket);
  assert.equal((await admin('prize', { no: ticket.visit_no })).status, 409);
  const keys = [uuid(), uuid()];
  const results = await Promise.all(keys.map(key => start(ticket.code, key)));
  assert.deepEqual(results.map(r => r.status).sort(), [200,409]);
  const first = keys[results.findIndex(r => r.status === 200)];
  assert.equal((await start(ticket.code, first)).visitNo, ticket.visit_no);
  assert.equal((await finish(first, wrong)).status, 200);
  assert.equal((await finish(first, wrong)).status, 200);
  assert.equal((await finish(first, success)).status, 409);
  const next = await issue();
  assert.equal(next.status, 200);
  const second = uuid();
  await start(next.code, second);
  assert.equal((await finish(second, timeout)).status, 200);
  const last = await issue();
  const third = uuid();
  await start(last.code, third);
  await finish(third, success);
  for (const status of [200,409]) assert.equal((await admin('prize', { no: last.visit_no })).status, status);
  const list = await admin('list');
  assert.deepEqual(list.stats, { total: 3, finished: 3, cleared: 1, lost: 2, paid: 1, unused: 0 });
  assert.ok(list.rows[0].prize_at && list.rows[0].finished_at && list.rows[0].visited_at);
  assert.deepEqual(list.rows.map(r => r.result), ['clear', 'timeout', 'wrong']);
  assert.ok(!JSON.stringify(list).includes(first));
  assert.equal(db.prepare('SELECT count(*) n FROM game_visits').get().n, 3);
});

test('동시 일괄 발급과 재전송에서 각 코드와 요청이 한 번만 저장된다', async t => {
  const { admin, issue, db } = await setup(t);
  const key = uuid();
  const batch = () => admin('issue', { key, count: 10 });
  const [first, repeated, other] = await Promise.all([batch(), batch(), admin('issue', { key: uuid(), count: 10 })]);
  assert.equal(first.status, 200);
  assert.deepEqual(first, repeated);
  assert.equal(first.tickets.length, 10);
  assert.equal(other.tickets.length, 10);
  const codes = [...first.tickets, ...other.tickets].map(row => row.code);
  assert.equal(new Set(codes).size, 20);
  assert.ok(codes.every(code => /^\d{4}$/.test(code)));
  assert.equal((await issue(key)).status, 409);
  for (const count of [0, -1, 1.5, '10', 11, 100, null])
    assert.equal((await admin('issue', { key: uuid(), count })).status, 400);
  assert.equal((await admin('issue', { key: uuid(), count: 2, retryOf: 1 })).status, 400);
  assert.equal(db.prepare('SELECT count(*) n FROM game_visits').get().n, 20);
});

test('후보 중복과 기존 사용 코드를 제외하고 앞자리 0을 유지한다', async t => {
  const { admin, issue, start, db } = await setup(t);
  let values = [0];
  t.mock.method(crypto, 'getRandomValues', array => {
    array.set(values);
    return array;
  });
  const first = await issue();
  assert.equal(first.code, '0000');
  await start(first.code);
  const key = uuid();
  values = [0, 1, 1, 2];
  const result = await admin('issue', { key, count: 2 });
  assert.deepEqual(result.tickets.map(row => row.code).sort(), ['0001', '0002']);
  await start('0001');
  const list = await admin('list', { filter: 'unused' });
  assert.equal(list.total, 1);
  assert.equal(list.rows[0].code, '0002');
  assert.equal((await admin('list', { filter: 'unused', query: '0001' })).total, 0);
  assert.deepEqual(await admin('issue', { key, count: 2 }), result);
});

test('기존 6자리 기록과 새 4자리 코드를 분리하고 잘못된 길이는 거절한다', async t => {
  const { db, start, admin, issue } = await setup(t);
  db.prepare("INSERT INTO game_visits(code,issue_key) VALUES ('001234',?)").run(uuid());
  assert.equal((await admin('list', { filter: 'unused' })).total, 0);
  assert.equal((await admin('statistics', { day: 'all' })).codes.expired, 1);
  assert.equal((await start('1234')).status, 409);
  assert.equal((await start('001234')).status, 400);
  t.mock.method(crypto, 'getRandomValues', a => { a.set([1234, 42]); return a.fill(42, 2); });
  assert.equal((await issue()).code, '0042');
  assert.equal((await start('000042')).status, 400);
  assert.equal((await start('0042')).status, 200);
  assert.deepEqual((await admin('list')).rows.map(r => r.code), ['0042', '001234']);
  assert.equal((await admin('list', { query: '000042' })).total, 0);
});

test('게임별로 매일 1만 개를 발급하고 남은 수량이 부족하면 일부만 발급하지 않는다', async t => {
  const { db, issue, admin } = await setup(t);
  db.exec("WITH RECURSIVE nums(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM nums WHERE n<9998) " +
    "INSERT INTO game_visits(code, issue_key, game, issued_at) " +
    "SELECT printf('%06d',n),'v4:'||n,'character',CURRENT_TIMESTAMP FROM nums");
  t.mock.method(crypto, 'getRandomValues', a => a.fill(0));
  assert.equal((await admin('issue', { key: uuid(), count: 2 })).status, 507);
  assert.equal((await issue()).code, '9999');
  assert.equal((await issue()).status, 507);
  assert.equal(db.prepare('SELECT count(*) n FROM game_visits').get().n, 10000);
  assert.equal((await admin('issue',{game:'runner',key:uuid()})).code,'0000');
  db.exec("UPDATE game_visits SET issued_at=datetime('now','-1 day') WHERE game='character'");
  assert.equal((await issue()).code,'0000');
  assert.throws(()=>db.exec("INSERT INTO game_visits(code,issue_key) VALUES ('000000','duplicate')"),/UNIQUE/);
});

for (const game of ['character','runner']) {
  test(game+' 전날 255번 이후 같은 코드 재발급과 원래 이용자의 재시작·기록·지급을 구분한다', async t=>{
    const {db,admin,send,finish}=await setup(t);
    await admin('access',{game,enabled:true,confirmed:true});
    t.mock.method(crypto,'getRandomValues',a=>a.fill(42));
    const enter=body=>send('/api/start',{game,...body});
    const save=key=>finish(key,game==='runner'?{game,reason:'lost'}:success);
    const history=no=>admin('history',{game,no});
    const {code}=await admin('issue',{game,key:uuid()});
    assert.equal(code,'0042');
    const key=uuid();
    const first=await enter({key,code});
    await save(key);
    if(game==='character') assert.equal((await admin('prize',{no:first.visitNo})).status,200);
    db.exec("UPDATE game_visits SET daily_no=255, issued_at=datetime('now','-1 day'), visited_at=datetime('now','-1 day')");
    const yesterday=db.prepare('SELECT issue_day FROM game_visits').get().issue_day;
    await admin('directEntry',{game,confirmed:true,enabled:true,autoCode:true});
    let current=uuid();
    const auto=await enter({key:current,direct:true});
    assert.equal(auto.code,code);
    assert.equal(auto.dailyNo,1);
    assert.equal((await enter({key:current,direct:true})).visitNo,auto.visitNo);
    assert.equal((await enter({key:uuid(),code})).status,409);
    for(let i=1;i<=4;i++){
      const result=await save(current);
      assert.equal(result.status,200);
      if(game==='character') assert.equal(result.standing.total,1+Math.min(i,3));
      if(i<4) {
        const next=uuid();
        assert.equal((await enter({key:next,restartFrom:current,sameCode:true})).dailyNo,i+1);
        current=next;
      }
    }
    const other=uuid();
    const restarted=await enter({key:other,restartFrom:key,sameCode:true});
    assert.equal(restarted.dailyNo,5);
    await save(other);
    const records=(await history(first.visitNo)).rows;
    assert.deepEqual(records.map(r=>r.daily_no),[5,255]);
    if(game==='character')assert.ok(records[1].prize_at);
    const list=day=>admin('list',{game,query:code,day});
    assert.equal((await list(yesterday)).total,1);
    const today=await list('today');
    assert.equal(today.total,4);
    assert.equal(today.issuedCount,2);
    assert.deepEqual((await history(today.rows.find(r=>r.daily_no===4).visit_no)).rows.map(r=>r.daily_no),[4,3,2]);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  });
}

test('참여 내역 날짜와 상태·검색·페이지는 한국 자정과 미입장 발급일을 기준으로 함께 적용한다',async t=>{
  const {db,admin}=await setup(t);
  const list=props=>admin('list',{day:'2026-12-31',...props});
  for(const day of ['2026-02-29','2026-1-1','',null,{}]) assert.equal((await list({day})).status,400);
  const add=db.prepare("INSERT INTO game_visits(code,issue_key,issued_at) VALUES (?,?,?)");
  for(let n=0;n<14;n++) add.run(String(n).padStart(6,'0'),'v4:'+n,
    n===0?'2026-12-30 14:59:59':n===13?'2026-12-31 15:00:00':n===12?'2026-12-31 14:59:59':'2026-12-30 15:00:00');
  assert.equal((await list()).total,12);
  assert.equal((await list({page:2})).rows.length,2);
  assert.equal((await list({rowsOnly:true})).hasMore,true);
  assert.equal((await list({query:'0012'})).total,1);
  assert.equal((await list({query:'12-31'})).total,12);
  assert.equal((await list({query:'0013'})).total,0);
  assert.equal((await list({filter:'clear'})).total,0);
  assert.equal((await list({day:'all'})).total,14);
});

test('자정 전 미사용 코드의 5분을 보장하고 새날 입장·재전송과 만료 후 재발급을 구분한다',async t=>{
  const {db,env,issue,start,admin}=await setup(t);
  const prepare=env.DB.prepare;
  const {midnight,today,yesterday}=db.prepare(`SELECT datetime(date('now','+9 hours'),'-9 hours') midnight,
    date('now','+9 hours') today, date('now','+9 hours','-1 day') yesterday`).get();
  let utc=midnight;
  env.DB.prepare=sql=>prepare(sql.replace(/'now'|CURRENT_TIMESTAMP/g,"'"+utc+"'"));
  db.prepare(`INSERT INTO game_visits(code,issue_key,issued_at) VALUES
    ('000042','v4:live',datetime(?1,'-1 minute')),('000044','v4:expires',datetime(?1,'-1 minute'))`).run(midnight);
  let candidate=42;
  t.mock.method(crypto,'getRandomValues',a=>{a.fill(43);a[0]=candidate;return a;});
  assert.equal((await issue()).code,'0043');
  const key=uuid();
  const visit=await start('0042',key);
  assert.equal(visit.dailyNo,1);
  assert.equal((await admin('list',{day:today,query:'0042'})).total,1);
  assert.equal((await admin('list',{day:yesterday,query:'0042'})).total,0);
  assert.equal((await issue()).code,'0042');
  assert.equal((await start('0042',key)).visitNo,visit.visitNo);
  assert.equal((await start('0042')).dailyNo,2);
  utc=midnight.slice(0,14)+'04:00';
  assert.equal((await start('0044')).status,410);
  candidate=44;
  assert.equal((await issue()).code,'0044');
});

test('발급 후 5분에 입장은 만료되고 이미 시작한 판은 결과를 제출할 수 있다', async t => {
  const { db, admin, start, issue, finish } = await setup(t);
  const { tickets } = await admin('issue', { key: uuid(), count: 3 });
  const [active, expired, fresh] = tickets;
  const age = db.prepare("UPDATE game_visits SET issued_at=datetime('now', ?) WHERE visit_no=?");
  age.run('-298 seconds', active.visit_no);
  const key = uuid();
  assert.equal((await start(active.code, key)).status, 200);
  age.run('-300 seconds', expired.visit_no);
  age.run('-301 seconds', active.visit_no);
  assert.equal((await start(expired.code)).status, 410);
  assert.equal((await start(active.code, key)).status, 410);
  const unused = await admin('list', { filter: 'unused' });
  assert.equal(unused.total, 1);
  assert.equal(unused.stats.unused, 1);
  assert.equal(unused.rows[0].code, fresh.code);
  assert.ok(unused.rows[0].seconds_left > 0 && unused.rows[0].seconds_left <= 300);
  const past = await admin('list', { filter: 'expired', query: expired.code });
  assert.equal(past.total, 1);
  assert.equal(past.rows[0].result, 'expired');
  assert.equal(past.rows[0].visited_at, null);
  assert.equal((await finish(key, wrong)).status, 200);
  const extra = await issue();
  age.run('-300 seconds', extra.visit_no);
  assert.equal((await start(extra.code)).status, 410);
  assert.equal((await admin('list', { filter: 'expired' })).total, 2);
  assert.equal((await start(fresh.code)).status, 200);
});

test('이전 화면의 재도전 요청과 필터를 거절하고 일반 발급은 진행 중인 판을 유지한다', async t => {
  const { db, admin, send, issue, start, finish } = await setup(t);
  const item = await issue();
  const key = uuid();
  await start(item.code, key);
  await send('/api/ready', { key });
  const requestId = uuid();
  for (const retryOf of [item.visit_no, 0, false, '1']) {
    assert.equal((await admin('issue', { key: requestId, retryOf })).status, 400);
  }
  assert.equal((await admin('list', { filter: 'retry' })).status, 400);
  assert.equal((await admin('list')).total, 1);
  const normal = await admin('issue', { key: requestId, retryOf: null });
  assert.equal(normal.status, 200);
  assert.deepEqual(await issue(requestId), normal);
  assert.equal((await admin('list', { filter: 'pending' })).total, 1);
  assert.equal((await finish(key, success)).status, 200);
  assert.equal(db.prepare('SELECT count(retry_of) n FROM game_visits').get().n, 0);
});

test('이전 버전의 연결 기록과 상품 지급을 보존하고 중단된 판을 다시 열지 않는다', async t => {
  const { db, admin, send, issue, start, finish } = await setup(t);
  const first = await issue();
  const key = uuid();
  await start(first.code, key);
  await send('/api/ready', { key });
  const requestId = uuid();
  const second = await issue(requestId);
  db.prepare('UPDATE game_visits SET retry_of=? WHERE visit_no=?').run(first.visit_no, second.visit_no);
  assert.equal((await issue(requestId)).status, 409);
  assert.equal((await start(first.code, key)).status, 409);
  assert.equal((await send('/api/ready', { key })).status, 409);
  assert.equal((await finish(key, success)).status, 409);
  const next = uuid();
  assert.equal((await start(second.code, next)).status, 200);
  assert.equal((await finish(next, success)).status, 200);
  assert.equal((await admin('prize', { no: second.visit_no })).status, 200);
  const { rows } = await admin('list');
  assert.deepEqual(rows.map(r => r.result), ['clear', 'closed']);
  assert.ok(rows[0].prize_at);
  assert.ok(rows.every(r => !('retry_of' in r) && !('replaced_by' in r)));
  assert.equal((await admin('list', { filter: 'pending' })).total, 0);
  const { plays } = await admin('statistics', { day: 'all' });
  assert.equal(plays.pending, 0);
  assert.equal(plays.cleared, 1);
  assert.equal(db.prepare('SELECT retry_of FROM game_visits WHERE visit_no=?').get(second.visit_no).retry_of, first.visit_no);
});

test('최근 입장·발급 순 10건 페이징, 검색, 조건별 총계', async t => {
  const { admin, issue, start, finish, db } = await setup(t);
  const first = await issue();
  const key = uuid();
  await start(first.code, key);
  await finish(key, success);
  db.prepare("UPDATE game_visits SET visited_at=datetime('now','-1 minute') WHERE visit_no=?").run(first.visit_no);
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
  assert.equal('network' in row, false);
  assert.equal((await admin('list', { query: '#1' })).total, 0);
  assert.equal((await admin('list', { query: '없는 기록' })).total, 0);
  assert.equal((await admin('list', { filter: 'due' })).total, 1);
  assert.equal((await admin('list', { filter: 'unused' })).total, 12);
  assert.equal((await admin('list', { filter: 'unknown' })).status, 400);
  assert.equal((await admin('list', { page: -1 })).status, 400);
});

test('목록 자동 갱신은 집계 없이 다음 쪽과 최신 상태를 확인한다', async t => {
  const { admin, env, issue, start, finish } = await setup(t);
  await admin('issue', { key: uuid(), count: 10 });
  const ticket = await issue();
  const key = uuid();
  await start(ticket.code, key);
  await finish(key, success);
  const original = env.DB.prepare;
  const queries = [];
  env.DB.prepare = sql => { queries.push(sql); return original(sql); };
  const live = params => admin('list', { rowsOnly: true, ...params });
  const first = await live();
  assert.equal(first.hasMore, true);
  assert.equal(first.rows.length, 10);
  assert.equal(first.rows[0].result, 'clear');
  assert.ok(!('stats' in first) && !('total' in first));
  assert.equal(typeof first.clock, 'number');
  assert.equal(typeof first.directEntry, 'boolean');
  const last = await live({ page: 2 });
  assert.equal(last.hasMore, false);
  assert.deepEqual(last.rows.map(r => r.visit_no), [1]);
  const unused = await live({ filter: 'unused' });
  assert.equal(unused.rows.length, 10);
  assert.equal(unused.hasMore, false);
  const found = await live({ filter: 'due', query: ticket.code });
  assert.deepEqual(found.rows.map(r => r.visit_no), [ticket.visit_no]);
  assert.equal(found.hasMore, false);
  assert.ok(!queries.some(sql => /\bcount\s*\(/i.test(sql)));
  assert.equal((await live({ rowsOnly: 'true' })).status, 400);
  assert.equal((await admin('list')).stats.cleared, 1);
});

function dbTimeInKorea(utc) {
  const ms = Date.parse(utc.replace(' ', 'T') + 'Z') + 9 * 3600000;
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

test('클리어 순위는 저장 시점의 통과 기록만 세고 표시 시간이 같으면 공동 순위다', async t => {
  const { db, start, issue, finish } = await setup(t);
  const enter = async () => {
    const key = uuid();
    assert.equal((await start((await issue()).code, key)).status, 200);
    return key;
  };
  const first = await enter();
  const second = await enter();
  assert.equal((await finish(await enter(), wrong)).standing, undefined);
  assert.equal((await finish(await enter(), timeout)).standing, undefined);
  await issue();
  const play = (key, elapsedMs) => finish(key, { ...success, elapsedMs, standing: { rank: 1, total: 999 } });
  const original = await play(second, 2495);
  assert.deepEqual(original.standing, { rank: 1, total: 1 });
  assert.deepEqual((await play(first, 2504)).standing, { rank: 1, total: 2 });
  assert.deepEqual((await play(await enter(), 2505)).standing, { rank: 3, total: 3 });
  assert.deepEqual((await play(await enter(), 2494)).standing, { rank: 1, total: 4 });
  assert.deepEqual(await play(second, 2495), original);
  assert.equal((await play(second, 2496)).status, 409);
  assert.equal(db.prepare('SELECT count(clear_standing) n FROM game_visits').get().n, 4);
});

test('글자가 하나라도 섞인 판은 상품 기록만 남기고 순위와 집계에서 제외한다', async t => {
  const { db, start, issue, finish, admin } = await setup(t);
  const enter = async () => {
    const key = uuid();
    assert.equal((await start((await issue()).code, key)).status, 200);
    return key;
  };
  const mixed = { ...success, types: ['picture', 'text', 'pieces', 'sequence', 'findByName'] };
  const key = await enter();
  const saved = await finish(key, mixed);
  assert.equal(saved.status, 200);
  assert.equal(saved.standing, undefined);
  assert.equal((await admin('prize', { no: saved.visitNo })).status, 200);
  db.exec(`UPDATE game_visits SET clear_standing='{"rank":1,"total":1}' WHERE result='clear'`);
  assert.deepEqual(await finish(key, mixed), saved);
  assert.equal((await finish(await enter(), { ...success, types: Array(5).fill('text') })).standing, undefined);
  const normal = { ...success, elapsedMs: 3000, types: ['picture','chooseName','pieces','sequence','findByName'] };
  assert.deepEqual((await finish(await enter(), normal)).standing, { rank: 1, total: 1 });
  assert.deepEqual((await finish(await enter(), { ...normal, elapsedMs: 3200 })).standing, { rank: 2, total: 2 });
  assert.equal((await admin('list')).stats.cleared, 4);
});

test('기존 클리어는 집계에 포함하고 동시 저장과 재전송은 한 번만 반영한다', async t => {
  const { db, start, issue, finish } = await setup(t);
  const keys = [uuid(), uuid(), uuid()];
  for (const key of keys) await start((await issue()).code, key);
  await finish(keys[0], success);
  db.exec('UPDATE game_visits SET clear_standing=NULL');
  assert.equal((await finish(keys[0], success)).standing, undefined);
  const submit = key => finish(key, { ...success, elapsedMs: 3200 });
  const [a, b, retry] = await Promise.all([submit(keys[1]), submit(keys[2]), submit(keys[1])]);
  assert.deepEqual(a, retry);
  assert.deepEqual([a.standing.total, b.standing.total].sort(), [2, 3]);
  assert.equal(a.standing.rank, 2);
  assert.equal(b.standing.rank, 2);
});

test('게임별 입장 순번은 한국 날짜별로 부여하며 미사용·실패·재전송은 건너뛴다',async t=>{
  const {admin,db,send,start,issue}=await setup(t);
  let number=0;
  t.mock.method(crypto,'getRandomValues',a=>a.fill(++number));
  const first=await issue(), second=await issue(), unused=await issue();
  const game='runner';
  const run=await admin('issue',{game,key:uuid()});
  assert.ok((await admin('list')).rows.every(r=>r.daily_no===null));
  await admin('access',{game,enabled:true,confirmed:true});
  assert.equal((await start(run.code)).status,409);
  const key=uuid();
  assert.equal((await start(second.code,key)).dailyNo,1);
  assert.equal((await start(second.code,key)).dailyNo,1);
  assert.equal((await send('/api/start',{game,key:uuid(),code:run.code})).dailyNo,1);
  assert.equal((await start(first.code)).dailyNo,2);
  const list=await admin('list');
  assert.deepEqual(list.rows.filter(r=>r.daily_no).map(r=>[r.visit_no,r.daily_no]),
    [[first.visit_no,2],[second.visit_no,1]]);
  db.exec("UPDATE game_visits SET visited_at=datetime(visited_at,'-1 day') WHERE visited_at IS NOT NULL");
  assert.equal((await start(unused.code)).dailyNo,1);
  await admin('directEntry',{confirmed:true,enabled:true,autoCode:true});
  const direct={direct:true,key:uuid()};
  assert.equal((await send('/api/start',direct)).dailyNo,2);
  assert.equal((await send('/api/start',direct)).dailyNo,2);
  await admin('directEntry',{game,confirmed:true,enabled:true,autoCode:true});
  const auto={direct:true,key:uuid(),game};
  assert.equal((await send('/api/start',auto)).dailyNo,1);
  assert.equal((await send('/api/start',auto)).dailyNo,1);
  const more=await Promise.all([uuid(),uuid()].map(key=>send('/api/start',{...auto,key})));
  assert.deepEqual(more.map(r=>r.dailyNo).sort(),[2,3]);
  db.exec("UPDATE game_visits SET daily_no=9876543 WHERE visit_no=1");
  assert.equal((await admin('list',{query:'9876543'})).total,0);
});

test('입장 번호별 기기와 경로는 최초 입장 때만 기록하고 일반 조회에서 네트워크를 제외한다', async t => {
  const { db, send, admin, issue, finish } = await setup(t);
  const enter = (data, ua) => send('/api/start', data, '', origin, ip, ua);
  const row = async (visitNo, game='character') => (await admin('list',{game})).rows.find(r=>r.visit_no===visitNo);
  const manual = await issue();
  assert.equal((await row(manual.visit_no)).device, null);
  const key = uuid(), data = {code:manual.code,key,source:'lobby'};
  const first = await enter(data,'Mozilla/5.0 (iPhone; CPU iPhone OS 18) Version/18 Mobile Safari/604.1');
  assert.equal(first.visitNo,manual.visit_no);
  assert.equal((await enter({...data,source:'external'},'Android Chrome/131')).visitNo,first.visitNo);
  const saved = await row(first.visitNo);
  assert.deepEqual([saved.device,saved.browser,saved.entry_source],['iPhone','Safari','게임 선택']);
  assert.ok(!('network' in saved));
  for (const query of ['iphone','SAFARI','게임 선택']) assert.equal((await admin('list',{query})).total,1);
  const {network} = db.prepare('SELECT network FROM game_visits WHERE visit_no=?').get(first.visitNo);
  assert.equal((await admin('list',{query:network})).total,0);
  await finish(key,wrong);
  await admin('allowRestart',{no:first.visitNo,confirmed:true});
  const retry = await enter({key:uuid(),restartFrom:key,source:'external'},'Android 14; SM-S921N Build/PRIVATE SamsungBrowser/25 Chrome/123');
  const next = await row(retry.visitNo);
  assert.equal(next.daily_no,2);
  assert.equal(next.previous_number,1);
  assert.equal((await row(first.visitNo)).next_number,2);
  assert.equal(next.restarted_from,first.visitNo);
  assert.deepEqual([next.device,next.browser,next.entry_source],['SM-S921N','삼성 인터넷','외부 링크']);
  const alert = (await admin('list')).alerts[0];
  assert.equal(alert.visit_no,retry.visitNo);
  assert.equal(alert.browser,'삼성 인터넷');
  await admin('directEntry',{enabled:true,autoCode:true,confirmed:true});
  const direct = await enter({key:uuid(),direct:true,source:'https://example.test/private'},'Android 10; K; wv) Chrome/123 KAKAOTALK');
  const issued = await row(direct.visitNo);
  assert.equal(issued.code,direct.code);
  assert.deepEqual([issued.device,issued.browser,issued.entry_source],['Android','카카오톡',null]);
  const game='runner';
  await admin('access',{game,enabled:true,confirmed:true});
  await admin('directEntry',{game,enabled:true,autoCode:true,confirmed:true});
  const auto = await enter({key:uuid(),game,direct:true},'Windows NT 10.0 Chrome/123 Edg/123');
  const run = await row(auto.visitNo,game);
  assert.equal(run.daily_no,1);
  assert.deepEqual([run.device,run.browser,run.automatic],['Windows','Edge',1]);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM game_visits').all()).includes('PRIVATE'));
  assert.ok(!JSON.stringify(await admin('list')).includes('example.test'));
});

test('IP 식별값 경고·차단·해제와 진행 중 결과 보존', async t => {
  const { send, admin, start, finish, issue, db } = await setup(t);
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
  const { send, finish, db } = await setup(t);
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

test('결과와 재전송 응답은 게임별 다시 하기와 신규 입장 설정을 함께 확인한다',async t=>{
  const {admin,send,finish}=await setup(t);
  for(const game of ['character','runner']){
    const toggle=(action,enabled)=>admin(action,{game,enabled,confirmed:true});
    await toggle('access',true);
    await toggle('replay',true);
    const {code}=await admin('issue',{key:uuid(),game});
    const key=uuid();
    await send('/api/start',{game,key,code});
    const save=()=>finish(key,game==='runner'?{game,reason:'lost'}:wrong);
    assert.equal((await save()).replay,true);
    await toggle('access',false);
    assert.equal((await save()).replay,false);
    await toggle('access',true);
    await toggle('replay',false);
    assert.equal((await save()).replay,false);
  }
});

test('승인만 확인할 때는 접속 시각 갱신 쿼리 없이 최신 허용 상태를 받는다',async t=>{
  const {db,env,admin,send,issue,start,finish}=await setup(t);
  const key=uuid();
  const {visitNo:no}=await start((await issue()).code,key);
  await finish(key,wrong);
  await admin('allowRestart',{no,confirmed:true});
  db.exec('UPDATE game_visits SET last_seen=0');
  const prepare=env.DB.prepare, queries=[];
  env.DB.prepare=sql=>{queries.push(sql);return prepare(sql);};
  assert.equal((await send('/api/session',{key,peek:true})).allowed,true);
  assert.equal(queries.length,1);
  assert.match(queries[0],/^SELECT/);
  assert.equal(db.prepare('SELECT last_seen FROM game_visits').get().last_seen,0);
  assert.equal((await send('/api/session',{key,peek:'true'})).status,400);
  assert.equal((await send('/api/session',{key})).allowed,true);
  assert.ok(db.prepare('SELECT last_seen FROM game_visits').get().last_seen>0);
});

test('다시 하기는 게임별 기본 OFF이며 관리자 두 탭, 결과와 재입장에 적용된다',async t=>{
  const {admin,send,issue,start,finish}=await setup(t);
  const action={action:'replay',game:'character',enabled:true,confirmed:true};
  assert.equal((await send('/admin',action)).status,401);
  assert.equal((await admin('replay',{enabled:true,confirmed:true})).status,400);
  assert.equal((await admin('replay',{game:'runner',enabled:true})).status,400);
  assert.equal((await admin('replay',{...action,enabled:'yes'})).status,400);
  assert.equal((await send('/api/replay?game=other')).status,400);
  const key=uuid();
  await start((await issue()).code,key);
  await finish(key,success);
  assert.deepEqual((await admin('list')).replay,{character:false,runner:false});
  assert.equal((await send('/api/session',{key})).replay,false);
  const next={key:uuid(),code:(await issue()).code,replay:true};
  assert.equal((await send('/api/start',next)).status,423);
  await admin('replay',action);
  assert.equal((await send('/api/session',{key})).replay,true);
  assert.equal((await send('/api/start',next)).status,200);
  assert.deepEqual((await admin('statistics')).replay,{character:true,runner:false});
  await admin('replay',{...action,game:'runner'});
  assert.equal((await send('/api/replay?game=runner')).enabled,false);
  await admin('access',{game:'runner',enabled:true,confirmed:true});
  assert.equal((await send('/api/replay?game=runner')).enabled,true);
  await admin('replay',{...action,enabled:false});
  assert.deepEqual((await admin('list',{rowsOnly:true})).replay,{character:false,runner:true});
  assert.equal((await send('/api/session',{key})).replay,false);
});

test('신규 입장 네 조합에서 게임 주소와 관리자, 기존 판과 자동 발급을 분리한다', async t => {
  const { admin, send, env, db, issue, start, finish } = await setup(t);
  const worker = (await import('../worker.mjs')).default;
  const page = path => worker.fetch(new Request(origin + path), env);
  env.ASSETS.fetch = url => new Response('<html lang="ko">' + new URL(url).pathname);
  const access = (game, enabled) => admin('access', { game, enabled, confirmed:true });
  assert.deepEqual((await admin('list')).access, {character:true, runner:false});
  assert.equal((await send('/admin', {action:'access',game:'runner',enabled:true,confirmed:true})).status,401);
  assert.equal((await access('unknown', true)).status,400);
  assert.equal((await admin('access',{enabled:true,confirmed:true})).status,400);
  assert.equal((await admin('access',{game:'runner',enabled:true})).status,400);
  assert.equal((await admin('directEntry',{game:'runner',enabled:true,confirmed:true})).status,400);
  const key=uuid();
  await start((await issue()).code,key);
  await admin('directEntry',{enabled:true,autoCode:true,confirmed:true});
  for (const character of [true,false]) for (const runner of [false,true]) {
    await access('character',character);
    await access('runner',runner);
    assert.deepEqual((await admin('list',{rowsOnly:true})).access,{character,runner});
    assert.equal(await (await page('/admin')).text(),'<html lang="ko">/find/');
    for (const lobby of ['/','/index','/index.html']) {
      const res=await page(lobby);
      assert.equal(res.headers.get('Cache-Control'),'no-store');
      assert.equal(await res.text(),`<html lang="ko" data-character="${character?'open':'closed'}" data-runner="${runner?'open':'closed'}">/`);
    }
    assert.equal((await send('/api/start',{direct:true,key:uuid()})).status,character?200:423);
    for (const [game, open] of Object.entries({character,runner})) {
      const report=await admin('statistics',{game,day:'2000-01-01'});
      assert.deepEqual(report.access,{character,runner});
      assert.equal(report.plays.started,0);
      const root=game==='character'?'/find/':'/runner/';
      const ticket=await admin('issue',{key:uuid(),game});
      for (const suffix of ['','index','index.html']) {
        const res=await page(root+suffix);
        assert.equal(res.headers.get('Cache-Control'),'no-store');
        assert.equal(await res.text(),'<html lang="ko" data-access="'+(open?'open':'closed')+'">'+root);
      }
      const entry=await send('/api/start',{key:uuid(),code:ticket.code,game});
      assert.equal(entry.status,open?200:423);
      assert.equal(db.prepare('SELECT result FROM game_visits WHERE visit_no=?').get(ticket.visit_no).result,open?'pending':'unused');
    }
  }
  assert.equal((await send('/api/ready',{key})).status,200);
  assert.equal((await finish(key,wrong)).status,200);
  const no=db.prepare('SELECT visit_no FROM game_visits WHERE visit_key=?').get(key).visit_no;
  await admin('allowRestart',{no,confirmed:true});
  assert.equal((await send('/api/start',{key:uuid(),restartFrom:key})).status,423);
  const redirect=await page('/runner');
  assert.equal(redirect.headers.get('location'),origin+'/runner/');
  assert.equal((await page('/find')).headers.get('location'),origin+'/find/');
  db.exec('DROP TABLE game_access');
  assert.match(await (await page('/')).text(),/data-character="unknown" data-runner="unknown"/);
  assert.match(await (await page('/find/')).text(),/data-access="unknown"/);
  assert.equal((await send('/api/start',{direct:true,key:uuid()})).status,503);
});

test('달리기 발급과 입장은 게임별로 분리하고 동시 제출과 응답 유실을 구별한다',async t=>{
  const {admin, db, issue, start, send, finish}=await setup(t);
  let number=0;
  t.mock.method(crypto,'getRandomValues',a=>a.map(()=>++number));
  const game='runner', issueKey=uuid();
  const issueRuns=()=>admin('issue',{game,count:3,key:issueKey});
  const {tickets}=await issueRuns();
  assert.deepEqual((await issueRuns()).tickets,tickets);
  assert.equal((await admin('issue',{game:'character',count:3,key:issueKey})).status,409);
  const [{code},extra,old]=tickets;
  const enter=(code,key=uuid())=>send('/api/start',{game,key,code});
  assert.equal((await enter(code)).status,423);
  await admin('access',{game,enabled:true,confirmed:true});
  assert.equal((await start(code)).status,409);
  const other=await issue();
  assert.equal((await enter(other.code)).reason,'otherGame');
  assert.equal((await send('/api/start',{game,direct:true,key:uuid()})).status,428);
  assert.equal((await enter('abc')).status,400);
  db.prepare("UPDATE game_visits SET issued_at=datetime('now','-300 seconds') WHERE visit_no=?").run(old.visit_no);
  assert.equal((await enter(old.code)).status,410);
  const keys=[uuid(),uuid()];
  const results=await Promise.all(keys.map(k=>enter(code,k)));
  const key=keys[results.findIndex(r=>r.status===200)];
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal((await enter(code)).reason,'used');
  assert.equal((await enter(extra.code,key)).status,409);
  db.prepare("UPDATE game_visits SET issued_at=datetime('now','-301 seconds') WHERE visit_key=?").run(key);
  assert.equal((await enter(code,key)).visitNo,tickets[0].visit_no);
  assert.equal((await send('/api/ready',{key})).status,409);
  assert.equal((await send('/api/session',{key})).status,404);
  assert.equal((await finish(key,success)).status,409);
  const data=await admin('list',{game});
  assert.equal(data.stats.admitted,1);
  assert.deepEqual(data.rows.map(r=>r.result),['admitted','unused','expired']);
  assert.equal((await admin('list',{game,filter:'pending'})).total,1);
  assert.deepEqual((await admin('list')).rows.map(r=>r.code),[other.code]);
  const report=await admin('statistics',{game,day:'all'});
  assert.deepEqual(report.codes,{issued:3,used:1,expired:1});
  assert.equal(report.plays.started,1);
  assert.equal(report.plays.pending,0);
  assert.equal((await admin('statistics',{day:'all'})).plays.started,0);
  db.prepare("UPDATE game_visits SET visited_at=datetime('now','-120 seconds') WHERE visit_key=?").run(key);
  assert.equal((await enter(code,key)).status,409);
});

test('상태 확인과 코드 사용 사이에 닫혀도 소진과 실패 누적 없이 다시 연 뒤 입장한다',async t=>{
  const {admin,db,env,send}=await setup(t);
  const game='runner';
  const {code}=await admin('issue',{key:uuid(),game});
  const body={game,code,key:uuid()};
  const enable=()=>admin('access',{game,enabled:true,confirmed:true});
  await enable();
  const original=env.DB.prepare;
  env.DB.prepare=sql=>{
    if (/UPDATE game_visits SET visit_key/.test(sql)) {
      db.exec("UPDATE game_access SET enabled=0 WHERE game='runner'");
      env.DB.prepare=original;
    }
    return original(sql);
  };
  assert.equal((await send('/api/start',body)).status,423);
  assert.equal(db.prepare('SELECT failed FROM ip_activity').get().failed,0);
  assert.equal((await admin('list',{game})).stats.unused,1);
  await enable();
  assert.equal((await send('/api/start',body)).status,200);
});

test('달리기 탈락은 입장한 판에 한 번만 기록하고 날짜·게임·코드 상태를 구분한다',async t=>{
  const {admin,db,send,issue,start}=await setup(t);
  const game='runner', key=uuid();
  const loss=k=>send('/api/result',{game,key:k,reason:'lost'});
  const other=uuid();
  await start((await issue()).code,other);
  assert.equal((await loss(other)).status,409);
  assert.equal((await loss(key)).status,409);
  await admin('access',{game,enabled:true,confirmed:true});
  const {tickets}=await admin('issue',{game,key:uuid(),count:3});
  const body={game,key,code:tickets[0].code};
  assert.equal((await send('/api/start',body)).status,200);
  await send('/api/start',{game,key:uuid(),code:tickets[1].code});
  assert.equal((await send('/api/result',{game,key,reason:'clear'})).status,400);
  assert.equal((await send('/api/result',{game,key,reason:'lost',distance:1})).status,400);
  assert.equal((await admin('list',{game})).stats.lost,0);
  await admin('access',{game,enabled:false,confirmed:true});
  const results=await Promise.all([loss(key),loss(key)]);
  for (const r of results) {
    assert.equal(r.status,200);
    assert.equal(r.visitNo,tickets[0].visit_no);
  }
  const stamp=()=>db.prepare('SELECT runner_lost_at FROM game_visits WHERE visit_key=?').get(key).runner_lost_at;
  assert.ok(stamp());
  db.prepare("UPDATE game_visits SET visited_at='2026-12-01 16:00:00',started_at='2026-12-01 16:00:00',runner_lost_at='2026-12-02 16:00:00' WHERE visit_key=?").run(key);
  assert.equal((await loss(key)).status,200);
  assert.equal(stamp(),'2026-12-02 16:00:00');
  await admin('access',{game,enabled:true,confirmed:true});
  assert.equal((await send('/api/start',body)).status,409);
  const {stats,rows}=await admin('list',{game,filter:'lost'});
  assert.equal(stats.admitted,2);
  assert.equal(stats.lost,1);
  assert.equal(stats.unused,1);
  assert.deepEqual(rows.map(r=>r.result),['lost']);
  assert.equal((await admin('list')).stats.lost,0);
  assert.equal((await admin('statistics',{game,day:'2026-12-02'})).plays.finished,1);
  assert.equal((await admin('statistics',{game,day:'2026-12-03'})).plays.finished,0);
  const report=await admin('statistics',{game,day:'all'});
  assert.deepEqual(report.codes,{issued:3,used:2,expired:0});
  assert.equal(report.plays.finished,1);
  assert.equal(report.plays.started,2);
});

test('목록·자동 갱신·상세 통계에서 관리할 게임과 무관하게 두 자동 발급 상태와 만료 시각을 받는다', async t => {
  const { admin, db } = await setup(t);
  const enable = { enabled:true, autoCode:true, confirmed:true };
  const { directUntil } = await admin('directEntry', { ...enable, game:'runner', minutes:10 });
  await admin('directEntry', { ...enable, game:'character' });
  const expected = { character:{ autoCode:true, directUntil:null }, runner:{ autoCode:true, directUntil } };
  for (const game of ['character','runner']) {
    for (const data of [await admin('list',{game}), await admin('list',{game,rowsOnly:true}), await admin('statistics',{game})]) {
      assert.deepEqual(data.automatic, expected);
      assert.ok(data.clock < directUntil);
    }
  }
  db.exec("UPDATE runner_auto_code SET ends_at=unixepoch('now')-1");
  expected.runner = { autoCode:false, directUntil:null };
  assert.deepEqual((await admin('statistics',{game:'character'})).automatic, expected);
});

test('달리기 자동 발급은 찾기와 독립적이고 게임 접속·만료·차단과 기존 코드 사용을 지킨다',async t=>{
  const {admin,send,db}=await setup(t);
  const game='runner', key=uuid(), auto={enabled:true,autoCode:true,confirmed:true};
  const enter=(key=uuid(),game='runner')=>send('/api/start',{game,direct:true,key});
  const list=()=>admin('list',{game,filter:'auto'});
  assert.equal((await list()).autoCode,false);
  assert.equal((await admin('directEntry',{...auto,game,confirmed:false})).status,400);
  assert.equal((await admin('directEntry',{...auto,game,minutes:5})).status,400);
  for(const minutes of [0,30,60,10]){
    const mode=await admin('directEntry',{...auto,game,minutes});
    assert.equal(mode.autoCode,true);
    assert.equal(mode.directUntil,minutes?mode.clock+minutes*60:null);
  }
  db.exec(readFileSync(new URL('../migrations/0008_runner_auto_code.sql',import.meta.url),'utf8'));
  assert.equal((await admin('list',{game,rowsOnly:true})).autoCode,true);
  assert.equal((await enter()).status,423);
  assert.equal((await list()).total,0);
  await admin('access',{game,enabled:true,confirmed:true});
  assert.equal((await enter(uuid(),'character')).status,428);
  const manual=await admin('issue',{game,key:uuid()});
  assert.equal((await send('/api/start',{game,key:uuid(),code:manual.code})).status,200);
  assert.equal((await send('/api/start',{game,direct:true,code:manual.code,key:uuid()})).status,400);
  const [a,b]=await Promise.all([enter(key),enter(key)]);
  assert.equal(a.status,200);
  assert.deepEqual(a,b);
  assert.match(a.code,/^\d{4}$/);
  assert.notEqual(a.code,manual.code);
  const data=await list();
  assert.equal(data.total,1);
  assert.equal(data.stats.admitted,2);
  assert.equal(data.stats.unused,0);
  assert.equal(data.rows[0].automatic,1);
  assert.equal(data.rows[0].result,'admitted');
  assert.equal(data.rows[0].started_at,data.rows[0].visited_at);
  assert.equal(data.rows[0].last_seen,null);
  const {network}=db.prepare('SELECT network FROM game_visits WHERE visit_no=?').get(a.visitNo);
  await admin('block',{network,blocked:true});
  assert.equal((await enter()).status,403);
  await admin('block',{network,blocked:false});
  await admin('directEntry',auto);
  assert.equal((await enter(key,'character')).status,409);
  const otherKey=uuid();
  assert.equal((await enter(otherKey,'character')).status,200);
  assert.equal((await enter(otherKey)).status,409);
  db.exec("UPDATE runner_auto_code SET ends_at=unixepoch('now')");
  assert.equal((await list()).autoCode,false);
  assert.equal((await admin('list')).autoCode,true);
  assert.equal((await enter()).status,428);
  assert.deepEqual(await enter(key),a);
  assert.equal((await send('/api/result',{game,key,reason:'lost'})).status,200);
  assert.equal((await enter(key)).status,428);
  await admin('directEntry',{...auto,game});
  assert.equal((await enter(key)).status,409);
  const retryKey=uuid();
  assert.equal((await enter(retryKey)).status,200);
  db.prepare("UPDATE game_visits SET visited_at=datetime('now','-120 seconds') WHERE visit_key=?").run(retryKey);
  assert.equal((await enter(retryKey)).status,409);
  assert.equal((await admin('directEntry',{game,enabled:false})).directEntry,false);
  assert.equal((await admin('list')).autoCode,true);
  const report=await admin('statistics',{game,day:'all'});
  assert.equal(report.plays.started,3);
  assert.equal(report.plays.finished,1);
  assert.deepEqual(report.codes,{issued:3,used:3,expired:0});
});

test('달리기 자동 발급 직전에 자동 발급 또는 게임 접속이 꺼지면 코드를 만들지 않는다',async t=>{
  const {admin,send,db,env}=await setup(t);
  const game='runner', original=env.DB.prepare;
  await admin('access',{game,enabled:true,confirmed:true});
  for (const [change,status] of [['UPDATE runner_auto_code SET enabled=0',428],
    ["UPDATE game_access SET enabled=0 WHERE game='runner'",423]]){
    await admin('directEntry',{game,enabled:true,autoCode:true,confirmed:true});
    env.DB.prepare=sql=>{
      if(sql.includes('INSERT INTO game_visits(')){
        db.exec(change);
        env.DB.prepare=original;
      }
      return original(sql);
    };
    assert.equal((await send('/api/start',{game,direct:true,key:uuid()})).status,status);
    assert.equal((await admin('list',{game})).stats.total,0);
  }
});
