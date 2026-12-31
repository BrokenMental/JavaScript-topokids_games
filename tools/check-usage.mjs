// 가상의 행사 하루를 메모리 SQLite에서 재현한다. D1 청구 행 수나 처리 속도는 측정하지 않는다.
import assert from 'node:assert/strict';
import { fixture } from '../test/fixture.mjs';
import { resultPolls } from '../test/result-polls.mjs';

const { db, run, close, setupKey, env } = fixture();
const polls = {};
for (const reason of ['lost','clear','wrong']) polls[reason] = await resultPolls(reason);
let statements = 0;
const prepare = env.DB.prepare;
env.DB.prepare = sql => { statements++; return prepare(sql); };
const uuid = () => crypto.randomUUID();
const origin = 'https://game.example';
let requests = 0, cookie = '', simulatedUpdates = 0;
async function call(path, data, ip = '192.0.2.1', status = 200) {
  requests++;
  const res = await run(new Request(origin + path, {
    method: data ? 'POST' : 'GET', body: data && JSON.stringify(data),
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, Cookie: cookie }
  }));
  assert.equal(res.status, status, path);
  if (res.headers.has('Set-Cookie')) cookie = res.headers.get('Set-Cookie').split(';')[0];
  if (data) return res.json();
  await res.text();
}
const admin = (action, props) => call('/admin', { action, ...props });
const changes = () => db.prepare('SELECT total_changes() AS n').get().n;
const before = changes();
await call('/admin');
await admin('auth');
await admin('setup', { setupKey,
  proof: (uuid()+uuid()).replaceAll('-', '') });
await admin('access', { game:'runner', enabled:true, confirmed:true });
const games = ['character','runner'];
const runnerAuto = process.argv.includes('--runner-auto');
if (runnerAuto) await admin('directEntry',{game:'runner',enabled:true,autoCode:true,confirmed:true});
async function play(game, {code}, i) {
  const ip = '192.0.2.' + (2 + i % 50);
  const post = (name, data, status) => call('/api/'+name,data,ip,status);
  const key = uuid();
  await call('/');
  await call(game==='runner'?'/runner/':'/find/');
  if (game==='character') await post('visit',{});
  const auto = game==='runner' && runnerAuto;
  if (!auto) await post('start',{game,key:uuid(),direct:true},428);
  const body = auto ? {game,key,direct:true} : {game,key,code};
  const {visitNo} = await post('start',body);
  if (i%10===0) assert.equal((await post('start',body)).visitNo,visitNo);
  if (game==='runner') {
    const loss = {game,key,reason:'lost'};
    await post('result',loss);
    if (i%10===0) await post('result',loss);
    for (const {path} of polls.lost) await call(path);
    return;
  }
  for (let round=1;round<=5;round++) await post('ready',{key,round});
  const result = {key,round:5,reason:i%2?'clear':'wrong',elapsedMs:5000+i,
    types:['picture','chooseName','sequence','pieces','findByName']};
  await post('result',result);
  if (i%10===0) await post('result',result);
  // 직전 응답에서 흐른 시간만큼 시각을 조정한다. 시험용 UPDATE는 집계에서 뺀다.
  const age = db.prepare("UPDATE game_visits SET last_seen=last_seen-? WHERE visit_key=?");
  let previous = 0;
  for (const {path,at,peek} of polls[result.reason]) {
    simulatedUpdates += age.run((at-previous)/1000,key).changes;
    previous = at;
    await call(path,{key,peek},ip);
  }
  if (i%2) {
    await admin('prize',{no:visitNo});
    await admin('list',{game});
  }
}
for (let batch=0;batch<10;batch++) {
  const players = [];
  for (const game of games) {
    if (game==='runner' && runnerAuto) {
      for (let i=0;i<50;i++) players.push(()=>play(game,{},batch*50+i));
      continue;
    }
    const tickets = [];
    for (let n=0;n<5;n++) {
      tickets.push(...(await admin('issue',{game,key:uuid(),count:10})).tickets);
      await admin('list',{game});
    }
    for (const [i,ticket] of tickets.entries()) players.push(()=>play(game,ticket,batch*50+i));
  }
  // 한 묶음에 두 게임을 25판씩 섞는다.
  for (const offset of [0,25]) {
    await Promise.all([...players.slice(offset,offset+25),...players.slice(offset+50,offset+75)].map(f=>f()));
  }
}
// 누적 목록 비용을 넉넉하게 보려고 모든 참여를 마친 상태에서 4시간의 갱신을 실행한다.
for (let i=0;i<480;i++) await admin('list',{game:games[Math.floor(i/4)%2],rowsOnly:i%4!==0});
for (let i=0;i<12;i++) {
  const report=await admin('statistics',{day:'all',game:games[i%2]});
  assert.equal(report.plays.started,500);
  assert.equal(report.plays.finished,500);
  assert.equal(report.codes.used,500);
}
console.log({requests, statements, tableChanges:changes()-before-simulatedUpdates,
  polls: Object.fromEntries(Object.entries(polls).map(([reason,calls])=>[reason,calls.length])),
  visits:db.prepare('SELECT game, count(*) AS n FROM game_visits GROUP BY game').all()});
close();
