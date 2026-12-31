import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { resultPolls } from './result-polls.mjs';

const html = readFileSync(new URL('../runner/index.html', import.meta.url), 'utf8');
const engine = html.match(/<script id="runner-engine">([\s\S]*?)<\/script>/)[1];
const { createRace: start, feverLook, runningTip, relayFrame } =
  runInNewContext(engine + '; ({createRace, feverLook, runningTip, relayFrame})');
const config = runInNewContext('(' + html.match(/runner: (\{[^}]+\})/)[1] + ')');
const runnerRecords = runInNewContext(engine + '; runnerRecords');

class TestStorage {
  getItem(key) { return this[key] ?? null; }
  setItem(key, value) { this[key] = String(value); }
  removeItem(key) { delete this[key]; }
}

const resultAt = distance => ({distance,best:distance,total:3,time:8,reason:'rush'});

test('같은 참가 코드의 네 번째 기록은 가장 오래된 판을 밀어내고 최고 거리를 유지한다',()=>{
  const records=runnerRecords(new TestStorage(),'run');
  for (const d of [120,30,70,10]) records.save({...resultAt(d),visitCode:'0042',best:120});
  const {top,last,best}=records.load(true);
  assert.deepEqual(Array.from(top,r=>r.distance),[70,30,10]);
  assert.equal(best,120);
  assert.equal(last.distance,10);
});

test('오래 열린 탭에서 더 짧은 기록을 저장해도 최고 거리와 상위 다섯 판이 남는다', () => {
  const storage = new TestStorage();
  const first = runnerRecords(storage,'run'), second = runnerRecords(storage,'run');
  assert.equal(second.load().best,0);
  first.save(resultAt(126));
  second.save(resultAt(15));
  assert.equal(first.load().best,126);
  assert.equal(first.load().last.distance,15);
  for (const d of [90,20,102,92,92,87,1]) second.save(resultAt(d));
  const {top,last,best}=first.load(true);
  assert.deepEqual(Array.from(top,r=>r.distance),[126,102,92,92,90]);
  assert.equal(last.distance,1);
  assert.equal(best,126);
  assert.ok(top.every(r=>new Date(r.date).getTime()>0));
  assert.equal(Object.keys(storage).filter(k=>k.startsWith('run-top-')).length,5);
  first.checkpoint(200);
  second.checkpoint(120);
  assert.equal(second.load().best,200);
  assert.equal(second.load().top[0].distance,126);
  storage['run-mute']='1';
  storage['run-quality']='low';
  storage['quiz']='original';
  first.clear();
  assert.equal(second.load().last,null);
  assert.deepEqual(Object.keys(storage).sort(),['quiz','run-mute','run-quality','run-reset']);
});

test('예전 완주 기록을 한 번만 옮기고 잘못된 결과, 최고값, 순위 항목을 복구한다', () => {
  const storage = new TestStorage();
  const book = runnerRecords(storage,'run');
  storage.run=JSON.stringify({...resultAt(1000),reason:'clear'});
  book.load(true);
  book.load(true);
  book.save(resultAt(53));
  storage.run='{';
  storage['run-peak']='-12';
  storage['run-top-bad']=JSON.stringify({...resultAt(9000),date:1e30});
  assert.equal(book.load(true).last.distance,53);
  assert.equal(JSON.parse(storage.run).distance,53);
  assert.equal(storage['run-peak'],'1000');
  assert.equal(storage['run-top-bad'],undefined);
  assert.deepEqual(Array.from(book.load().top,r=>r.distance),[1000,53]);
  assert.equal(book.load().top[0].date,undefined);
  storage.run=storage['run-last']=JSON.stringify({...resultAt(87),total:'2'});
  assert.equal(book.load(true).last.distance,53);
  const offline=runnerRecords(undefined,'run');
  assert.equal(offline.save(resultAt(13)).last.distance,13);
  assert.equal(offline.temporary,true);
});

test('통계는 종료한 판만 한 번씩 합산하고 이전 버전과 순위 밖 결과를 구분한다', () => {
  const storage=new TestStorage();
  storage.run=JSON.stringify({...resultAt(990),version:1});
  const a=runnerRecords(storage,'run'), b=runnerRecords(storage,'run');
  assert.equal(a.load(true).stats.runs,0);
  a.checkpoint(1100);
  assert.equal(b.load().stats.distance,0);
  for (let i=1;i<=12;i++) (i%2?a:b).save({...resultAt(i),total:i*2});
  const state=a.load(true);
  assert.equal(state.last.version,2);
  assert.equal(state.stats.runs,12);
  assert.equal(state.stats.distance,78);
  assert.equal(state.stats.stars,156);
  assert.equal(state.top[0].distance,990);
  assert.equal(state.top.length,5);
  assert.equal(Object.keys(storage).filter(k=>k.startsWith('run-add-')).length,0);
  storage['run-sum']='{';
  assert.equal(b.load(true).stats.runs,12);
  assert.equal(JSON.parse(storage['run-sum']).distance,78);
  a.clear();
  assert.equal(b.load().stats.runs,0);
  assert.deepEqual(Object.keys(storage),['run-reset']);
});

test('합산 도중 닫거나 미래 버전 기록을 열어도 중복 합산과 덮어쓰기를 막는다', () => {
  const storage=new TestStorage();
  const key='run-add-1';
  storage[key]=JSON.stringify({version:2,distance:34,stars:2});
  const book=runnerRecords(storage,'run');
  assert.equal(book.load(true).stats.runs,1);
  storage[key]=JSON.stringify({version:2,distance:34,stars:2});
  assert.equal(book.load(true).stats.distance,34);
  assert.equal(book.load(true).stats.stars,2);
  const future=JSON.stringify({...resultAt(345),version:3});
  storage.run=future;
  book.load(true);
  book.save(resultAt(123));
  assert.equal(storage.run,future);
  assert.equal(book.temporary,true);
});

test('저장 거부 중에도 같은 탭에서 순위와 통계를 유지하고 초기화할 수 있다', () => {
  class Full extends TestStorage {
    setItem() { throw Error('full'); }
  }
  const storage=new Full();
  storage.run=JSON.stringify(resultAt(80));
  const book=runnerRecords(storage,'run');
  book.load(true);
  for(let i=1;i<=20;i++) book.save(resultAt(i));
  const state=book.load();
  assert.equal(book.temporary,true);
  assert.equal(state.last.distance,20);
  assert.equal(state.best,80);
  assert.deepEqual(Array.from(state.top,r=>r.distance),[80,20,19,18,17]);
  assert.equal(state.stats.runs,20);
  assert.equal(state.stats.distance,210);
  book.clear();
  assert.equal(book.load().stats.runs,0);
  assert.equal(book.load().last,null);
});

test('피버 시작은 발 위치를 고정해 커지고 동작 줄이기와 판정에서는 즉시 커진다', () => {
  const small=feverLook(0).size, large=feverLook(3.5).size;
  assert.equal(feverLook(3.5,false,0).size,small);
  assert.equal(feverLook(3.5,true,0).size,large);
  const middle=feverLook(3.34,false,.16);
  assert.ok(middle.size>small && middle.size<large);
  assert.equal(middle.alpha,1);
  assert.equal(feverLook(3.18,false,.32).size,large);
  assert.equal(feverLook(.75,false,2.75).alpha,feverLook(.75).alpha);
});

// 그림과 타이머만 대체하고 실제 메뉴·일시 정지·기록 저장 코드를 실행한다.
function runnerPage(storage, access) {
  const nodes=new Map(), events={}, timers=new Set();
  const style={setProperty(){}};
  function get(id) {
    if (!nodes.has(id)) nodes.set(id,{
      firstElementChild:{}, parentElement:{style}, style, dataset:{},
      classList:{add(){},remove(){},toggle(){}}, addEventListener(){}, setAttribute(){},
      insertBefore(){}, focus(){}, querySelector(){return get('form');},
      showModal(){this.open=true;},close(){this.open=false;}
    });
    return nodes.get(id);
  }
  const env={
    localStorage:storage, performance:{now:()=>0}, matchMedia:()=>({matches:true}),
    document:{documentElement:{dataset:{access}},getElementById:get,addEventListener(){}},
    location:{hash:'',reload(){env.reloaded=true;}},
    crypto,AbortController,sessionStorage:new TestStorage(),
    window:{addEventListener:(name,fn)=>{events[name]=fn;}},
    requestAnimationFrame:fn=>{env.frame=fn;}, cancelAnimationFrame(){},
    setTimeout:fn=>{timers.add(fn);return fn;}, clearTimeout:fn=>timers.delete(fn)
  };
  const scripts=Array.from(html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g),m=>m[1]).join('\n');
  runInNewContext(scripts.slice(0,scripts.lastIndexOf('openRunner();'))+`
    runnerScene=()=>({draw(){},setQuality(){},fallDepth:8});
    const original=createRace;
    createRace=(...args)=>globalThis.current=original(...args);
    openRunner();
  `,env);
  return {
    get,events,env,
    action(){
      get('run-action').onclick({});
      if(get('rules').open) get('ready').onclick();
    },
    finish(distance){
      env.current.distance=distance;
      env.current.reason='rush';
      env.frame(16);
    },
    flush(){ for (const fn of timers) fn(); timers.clear(); }
  };
}

test('화면 설정은 게임 방법과 따로 열리고 달리던 판은 직접 재개할 때까지 멈춘다',()=>{
  const storage=new TestStorage(), page=runnerPage(storage);
  const gear=page.get('gear'), settings=page.get('settings');
  gear.onclick();
  assert.ok(settings.open && !page.get('rules').open);
  page.get('quality').value='low';
  page.get('quality').onchange();
  page.get('shake').checked=false;
  page.get('shake').onchange();
  settings.close();
  const restored=runnerPage(storage);
  assert.equal(restored.get('quality').value,'low');
  assert.equal(restored.get('shake').checked,false);
  page.action();
  page.env.frame(3000);
  const race=page.env.current;
  race.distance=42;
  gear.onclick();
  assert.ok(settings.open);
  settings.close();
  assert.equal(page.get('run-action').firstElementChild.textContent,'계속 달리기');
  page.action();
  assert.ok(gear.disabled);
  page.env.frame(3100);
  assert.equal(gear.disabled,false);
  assert.equal(page.env.current,race);
  assert.equal(race.distance,42);
});

test('일시 정지 때 최고 거리를 갱신하고 경신 폭은 이번 판의 중간 기록과 구분한다',()=>{
  const storage=new TestStorage(), key='topokids-runner-v1';
  const page=runnerPage(storage);
  runnerRecords(storage,key).save(resultAt(126));
  page.action();
  page.env.frame(3000);
  page.env.current.distance=315;
  page.get('run-pause').onclick();
  assert.equal(page.get('peak').textContent,'최고 거리 315 m');
  assert.equal(page.get('run-best').hidden,true);
  page.action();
  page.env.frame(3100);
  page.finish(350);
  page.flush();
  assert.equal(page.get('run-best').hidden,false);
  assert.equal(page.get('peak').textContent,'최고 기록 350 m');
  assert.equal(page.get('run-goal').hidden,true);
  assert.equal(page.get('gain').textContent,'+224m');
  assert.equal(runnerRecords(storage,key).load().stats.runs,2);
  const restored=runnerPage(storage);
  assert.equal(restored.get('peak').textContent,'최고 기록 350 m');
  assert.equal(restored.get('gain').textContent,'+224m');
  runnerRecords(storage,key).checkpoint(500);
  restored.events.storage({key:key+'-peak',newValue:'500'});
  assert.equal(restored.get('peak').textContent,'최고 기록 500 m');
  assert.equal(restored.get('gain').textContent,'');
});

test('충돌 연출 중 다른 탭에서 지우면 예약된 결과 화면도 취소한다',()=>{
  const storage=new TestStorage(), key='topokids-runner-v1';
  const page=runnerPage(storage);
  page.action();
  page.env.frame(3000);
  page.finish(126);
  runnerRecords(storage,key).clear();
  page.events.storage({key,newValue:null});
  page.flush();
  assert.equal(page.get('peak').textContent,'최고 거리 0 m');
  assert.equal(page.get('run-action').firstElementChild.textContent,'달리기 시작');
  assert.equal(runnerRecords(storage,key).load().last,null);
});

test('두 사본 중 한 쪽 쓰기만 실패해도 최신 결과와 합계로 양쪽을 복구한다',()=>{
  for (const key of ['run','run-last','run-sum','run-sum-copy']) {
    let fail=false;
    class Partial extends TestStorage {
      setItem(k,v) {
        if (fail && k===key) throw Error('partial');
        super.setItem(k,v);
      }
    }
    const store=new Partial(), book=runnerRecords(store,'run');
    book.save({...resultAt(100),maxCombo:3,reason:'box'});
    fail=true;
    book.save({...resultAt(250),maxCombo:9});
    fail=false;
    const recovered=runnerRecords(store,'run').load(true);
    assert.equal(recovered.last.distance,250,key);
    assert.equal(recovered.stats.runs,2,key);
    assert.equal(recovered.stats.distance,350,key);
    assert.equal(recovered.stats.walls,1,key);
    assert.equal(recovered.stats.sheep,1,key);
    assert.equal(recovered.stats.combo,9,key);
    assert.equal(store.run,store['run-last']);
    assert.equal(store['run-sum'],store['run-sum-copy']);
  }
});

test('과거 합계를 보존하고 최고 콤보와 새 실패 원인만 집계한다',()=>{
  const storage=new TestStorage();
  storage.run=JSON.stringify({...resultAt(8),maxCombo:17});
  storage['run-sum']=JSON.stringify({version:2,runs:4,stars:7,distance:30,ids:[]});
  const book=runnerRecords(storage,'run');
  assert.equal(book.load(true).stats.combo,17);
  for (const reason of ['box','low','tower','rush','sky','fall']) {
    book.save({...resultAt(50),reason,maxCombo:10});
  }
  const stats=runnerRecords(storage,'run').load(true).stats;
  assert.deepEqual([stats.runs,stats.distance,stats.stars],[10,330,25]);
  assert.deepEqual([stats.combo,stats.walls,stats.sheep,stats.falls],[17,3,2,1]);
  book.save({...resultAt(10),maxCombo:21});
  assert.equal(book.load().stats.combo,21);
  book.clear();
  const cleared=book.load().stats;
  assert.deepEqual([cleared.combo,cleared.walls,cleared.sheep,cleared.falls],[0,0,0,0]);
});

test('잠금을 기다리는 동안 초기화한 통계와 콤보가 되살아나지 않는다',()=>{
  const queue=[];
  const locks={request:(_,fn)=>{queue.push(fn);return Promise.resolve();}};
  const make=runInNewContext(engine+';runnerRecords',{navigator:{locks}});
  const storage=new TestStorage(), book=make(storage,'run');
  book.save({...resultAt(112),maxCombo:9});
  assert.ok(queue.length>0);
  book.clear();
  for (const flush of queue) flush();
  assert.deepEqual(Object.keys(storage),['run-reset']);
  assert.equal(book.load().stats.combo,0);
});

test('자동 화질은 잠깐의 지연을 무시하고 안정되면 복원하며 반복 저하 때 더 기다린다',()=>{
  const changes=[];
  const sample=runInNewContext(engine+';autoQuality')(low=>changes.push(low));
  const frames=(n,ms)=>{for(let i=0;i<n;i++)sample(ms/1000);};
  frames(10,50); frames(150,16.67);
  assert.deepEqual(changes,[]);
  frames(41,50); frames(450,16.67);
  assert.deepEqual(changes,[true]);
  frames(40,16.67);
  assert.deepEqual(changes,[true,false]);
  frames(41,50); frames(510,16.67);
  assert.deepEqual(changes,[true,false,true]);
  frames(480,16.67);
  assert.deepEqual(changes,[true,false,true,false]);
  frames(610,16.67); frames(41,50); frames(490,16.67);
  assert.deepEqual(changes,[true,false,true,false,true,false]);
});

test('방패로 올라오는 중 연타해도 상승 속도와 2단 점프를 보존한다',()=>{
  for (const fallDepth of [5,8.51,11.4]) {
    for (const gap of [309,363,910]) {
      const a=createRace(config,{fallDepth}), b=createRace(config,{fallDepth});
      for (const race of [a,b]) {
        race.distance=gap-8;
        race.shield=true;
        for (let i=0;i<300 && race.shield;i++) race.step(dt);
        assert.ok(race.lifting && race.y<0);
      }
      let frames=0;
      while (a.lifting && frames++<120) {
        b.jump();
        a.step(dt);
        b.step(dt);
        assert.equal(b.y,a.y);
        assert.equal(b.vy,a.vy);
        assert.equal(b.used,1);
      }
      assert.ok(b.y>=0 && !b.lifting && !b.shield);
      b.jump();
      assert.equal(b.used,2);
      assert.equal(b.vy,12.8);
      assert.equal(b.reason,'');
    }
  }
});

test('261m에서 방패를 얻은 뒤 309m 구조 직후 눌러도 다시 추락하지 않는다',()=>{
  for (const delay of [0,12,24,30]) {
    const r=createRace(config);
    r.distance=259;
    let second=-1, rescue=-1;
    for (let f=0;f<1100 && !r.reason && r.distance<318;f++) {
      if (second<0 && r.distance>=273-r.speed*.67) {
        assert.ok(r.shield);
        r.jump();
        second=f+43;
      }
      if (f===second) r.jump();
      if (r.lifting && rescue<0) rescue=f;
      if (rescue>=0 && f===rescue+delay) r.jump();
      r.step(dt);
    }
    assert.ok(rescue>0 && r.distance>=318 && !r.reason);
  }
});

test('첫 출발과 처음부터는 3초간 조작과 기록이 멈추고 중단 후에는 다시 센다',()=>{
  const {get,env,action,events}=runnerPage(new TestStorage());
  let clock=0;
  env.performance.now=()=>clock;
  const frame=now=>{clock=now;env.frame(now);};
  action();
  const race=env.current;
  for(const [now,left] of [[0,3],[999,3],[1000,2],[1999,2],[2000,1],[2999,1]]) {
    frame(now);
    action();
    assert.equal(get('run-title').textContent,String(left));
    assert.equal(get('run-hud').hidden,true);
    assert.equal(env.current,race);
    assert.deepEqual([race.distance,race.time,race.used],[0,0,0]);
  }
  frame(3000);
  assert.equal(get('run-hud').hidden,false);
  frame(3016);
  assert.ok(race.time>0 && race.time<=.016);
  get('run-pause').onclick();
  get('restart').onclick();
  const second=env.current;
  assert.notEqual(second,race);
  frame(5116);
  assert.equal(get('run-title').textContent,'1');
  events.pagehide();
  assert.equal(get('run-title').textContent,'잠깐 쉬기');
  action();
  assert.equal(get('run-title').textContent,'3');
  frame(8116);
  assert.equal(env.current,second);
  assert.equal(second.time,0);
});

test('복원한 최종 기록을 10초 안에 10번 누를 때만 같은 코드로 새 입장을 요청한다',async()=>{
  const storage=new TestStorage(), visitKey=crypto.randomUUID();
  runnerRecords(storage,'topokids-runner-v1').save({...resultAt(145),visitKey,visitCode:'0042'});
  const {get,env}=runnerPage(storage,'open'), requests=[];
  env.fetch=async(url,options)=>{
    const body=JSON.parse(options.body);
    requests.push({url,body});
    return {ok:true,json:async()=>({visitNo:2,code:'0042'})};
  };
  for(let i=0;i<9;i++) get('run-title').onclick();
  env.performance.now=()=>10001;
  for(let i=0;i<9;i++) get('run-title').onclick();
  assert.equal(requests.length,0);
  await get('run-title').onclick();
  assert.deepEqual(requests.map(r=>r.url),['/api/result','/api/start']);
  const {key,...entry}=requests[1].body;
  assert.notEqual(key,visitKey);
  assert.deepEqual(entry,{game:'runner',restartFrom:visitKey,sameCode:true});
  assert.equal(get('run-title').textContent,'3');
  assert.equal(get('run-code').textContent,'0042');
});

test('결과 상단에 한 판의 네 수치를 복원하고 이전 기록의 빈 값은 0과 구분한다',()=>{
  for(const [extra,expected] of [[{},['—','—']],[{fevers:0,maxCombo:0},['0회','0']],[{fevers:2,maxCombo:7},['2회','7']]]) {
    const storage=new TestStorage();
    runnerRecords(storage,'topokids-runner-v1').save({...resultAt(1000),reason:'tower',...extra});
    const {get}=runnerPage(storage);
    assert.equal(get('summary').hidden,false);
    assert.deepEqual(['elapsed','stars','fevers','combo'].map(id=>get(id).textContent),['8.0초','3개',...expected]);
    assert.equal(get('run-title').textContent,'1,000 m');
    assert.equal(get('run-detail').textContent,'');
    assert.equal(get('run-tag').textContent,'');
    assert.equal(get('run-goal').hidden,true);
    assert.equal(get('gain').textContent,'');
  }
});

const dt = 1 / 120;
// 390×844 세로 화면의 지면은 692px에 있다.
const portrait = { fallDepth: (844 - 692) / (390 / 16.5) + feverLook(0).size };
function createRace(settings, field = portrait, route = 0) {
  return start(settings, field, route);
}

function advance(race, frames) {
  for (let i = 0; i < frames; i++) race.step(dt);
}

test('독립 실행에 필요한 그림이 WebP이고 HTML 포함 전송량이 800KB 미만이다', () => {
  const paths = new Set(config.characters.map(name => name + '/character.webp'));
  for (const [,path] of html.matchAll(/load\(['"]([^'"]+?\.webp)/g)) paths.add(path);
  assert.ok(paths.has('jewels.webp') && paths.has('flock.webp'));
  let bytes = Buffer.byteLength(html);
  for (const path of paths) {
    const file = readFileSync(new URL('../runner/images/' + path, import.meta.url));
    assert.equal(file.toString('ascii', 8, 12), 'WEBP', path);
    bytes += file.length;
  }
  assert.ok(bytes < 800_000, bytes + ' bytes');
  const integrated = bytes + readFileSync(new URL('../images/logo.webp', import.meta.url)).length;
  assert.ok(integrated < 1_000_000, integrated + ' bytes');
});

test('시작 화면에만 주자 다섯 명을 그리고 결과에서는 최고 기록 폭죽만 유지한다', () => {
  const calls = [];
  let result = false;
  const source = html.slice(html.indexOf('function draw(race,'), html.indexOf('return {\n    draw,'));
  const draw = runInNewContext(source + ';draw', {
    w:390, h:844, floor:680, config, landscape(){}, platform(){}, oval(){},
    get:()=>({classList:{contains:name=>name==='result' && result}}),
    character:i=>calls.push(i), fireworks:t=>calls.push('폭죽 '+t)
  });
  draw(null);
  assert.deepEqual(calls.splice(0),[0,1,2,3,4]);
  result = true;
  draw(null);
  assert.deepEqual(calls,[]);
  draw(null,0);
  assert.deepEqual(calls,['폭죽 0']);
});

test('결과 로고는 바깥 흰색만 투명하게 하고 윤곽선 안쪽 흰색을 보존한다', () => {
  const source = html.slice(html.indexOf('function portrait('), html.indexOf('const friends = []'));
  const portrait = runInNewContext(source + ';portrait');
  const data = new Uint8ClampedArray(64*64*4).fill(255);
  const index = (x,y)=>(y*64+x)*4;
  for (let p=16;p<=48;p++) {
    for (const i of [index(p,16),index(p,48),index(16,p),index(48,p)]) data.fill(0,i,i+3);
  }
  const logo = { getContext:()=>({
    fillRect(){}, drawImage(){}, getImageData:()=>({data}), clearRect(){},
    putImageData(pixels,x,y){ assert.deepEqual([x,y],[0,0]); }
  }) };
  portrait({width:42,height:42},logo);
  assert.equal(logo.width,64);
  assert.equal(data[index(5,5)+3],0);
  assert.equal(data[index(32,32)+3],255);
  assert.equal(data[index(16,32)+3],255);
});

test('첫 구간 이미지가 끝나거나 지연되면 후반 두 장을 한 번씩 요청한다', () => {
  const scene = html.slice(html.indexOf('function runnerScene('), html.indexOf('function openRunner('));
  for (const delayed of [false, true]) {
    const requests = [];
    let timer, retry;
    const run = runInNewContext(scene + ';runnerScene', {
      GAME_CONFIG: { runner: config },
      Image: class { set src(url) { requests.push({ url, image: this }); } },
      ResizeObserver: class { observe() {} },
      get: () => ({}), matchMedia: () => ({}), requestAnimationFrame: () => 1,
      setTimeout: (callback, ms) => {
        if (ms === 300) retry = callback;
        else timer = callback;
      }, clearTimeout: () => { timer = null; }
    });
    run({ getContext: () => ({}) }, () => {});
    assert.equal(requests.length, 10);
    const initial = requests.slice();
    assert.ok(initial.every(({ url }) => !/(worlds|tiles)\.webp/.test(url)));
    for (const { image } of initial.slice(1)) image.onload({ type: 'load' });
    assert.equal(requests.length, 10);
    if (delayed) {
      timer();
      assert.equal(requests.length, 12);
    }
    initial[0].image.onerror({ type: 'error' });
    assert.equal(timer, null);
    assert.deepEqual(requests.slice(10).map(r => r.url.split('?')[0]).sort(), ['images/tiles.webp', 'images/worlds.webp']);
    assert.ok(requests.every(r => /\?v=\d+$/.test(r.url)));
    retry();
    retry = null;
    assert.equal(requests[12].url, initial[0].url + '&retry=1');
    initial[0].image.onerror({ type: 'error' });
    assert.equal(retry, null);
    assert.equal(requests.length, 13);
  }
});

test('화면 오른쪽에서 반복을 끝낼 수 있도록 장애물과 별이 거리순으로 배치된다', () => {
  const { hazards, stars } = createRace(config);
  for (const entries of [hazards, stars]) {
    assert.ok(entries.every((entry, i) => !i || entry.at >= entries[i-1].at));
  }
  assert.ok(hazards.every(h => h.rate >= 1));
  const gaps = hazards.filter(h => h.gap).map(h => h.at - h.width / 2);
  assert.ok(gaps.every((left, i) => !i || left >= gaps[i-1]));
});

test('100m부터 피버를 포함한 달리기 도움말이 멈춘다', () => {
  const tip = (d, fever = false) => runningTip(d, fever, config.doubleAt);
  for (const d of [0, 28, 43, 60, 82]) assert.ok(tip(d));
  assert.match(tip(99, true), /피버/);
  assert.match(runningTip(49, false, config.doubleAt, true, true), /한 번 더/);
  assert.equal(runningTip(108, false, config.doubleAt, true, true), '');
  for (const d of [100, 200, 999]) {
    assert.equal(tip(d), '');
    assert.equal(tip(d, true), '');
  }
});

test('피버 마지막 1초에 크기가 줄면서 두 번 깜빡이고 동작 줄이기에서는 밝기가 유지된다', () => {
  const giant = feverLook(config.feverSeconds);
  assert.equal(giant.size, 5.3);
  assert.equal(feverLook(1).size, giant.size);
  let prev = giant.size;
  for (let i = 119; i >= 0; i--) {
    const look = feverLook(i*dt);
    const reduced = feverLook(i*dt, true);
    assert.ok(look.size < prev && look.size >= 2.08);
    assert.equal(reduced.size, look.size);
    assert.equal(reduced.alpha, 1);
    prev = look.size;
  }
  assert.equal(prev, 2.08);
  assert.equal(feverLook(0).glow, 0);
  for (const t of [1, .5, 0]) assert.equal(feverLook(t).alpha, 1);
  for (const t of [.75, .25]) assert.ok(Math.abs(feverLook(t).alpha - .45) < .001);
});

test('첫 장애물 충돌과 낭떠러지 추락은 각각 판을 끝낸다', () => {
  for (const [start, reason] of [[0, 'low'], [44, 'fall'], [28, 'rush']]) {
    const race = createRace(config);
    race.distance = start;
    advance(race, 360);
    assert.equal(race.reason, reason);
    const at = race.distance;
    race.jump();
    advance(race, 60);
    assert.equal(race.distance, at);
  }
});

test('발판을 떠날 때부터 추락이 확정될 때까지 같은 중력으로 가속한다', () => {
  const race = createRace(config);
  race.distance = 47.22;
  let lastDrop = 0;
  for (let i=0; i<120 && !race.reason; i++) {
    const { y, distance, vy } = race;
    race.step(dt);
    const drop = y - race.y;
    assert.ok(drop > lastDrop);
    assert.ok(Math.abs(race.vy - vy + 32*dt) < 1e-9);
    assert.ok(Math.abs(drop + race.vy*dt) < 1e-9);
    assert.ok(race.distance > distance);
    lastDrop = drop;
  }
  assert.equal(race.reason, 'fall');
  assert.ok(-race.y >= portrait.fallDepth && -race.y - lastDrop < portrait.fallDepth);
});

test('구출 점프는 누른 지점에서 평지와 같은 높이만큼 올라가며 깊이 빠지면 지면에 못 닿는다', () => {
  function jumpHeight(race) {
    const y = race.y;
    race.jump();
    assert.equal(race.y, y);
    assert.ok(race.vy > 0);
    for (let i=0; i<120 && race.vy > 0; i++) race.step(dt);
    return race.y - y;
  }
  const normal = jumpHeight(createRace(config));
  assert.ok(normal > 2.5 && normal < 2.51);
  for (const gap of createRace(config).hazards.filter(h => h.gap)) {
    for (const [field, depth] of [[portrait, 0], [portrait, 1], [portrait, 3], [portrait, 8], [{fallDepth: 5.3}, 5]]) {
      const race = createRace(config, field);
      race.distance = gap.at - gap.width/2 - 1;
      for (let i=0; i<150 && (!race.rescue || -race.y < depth); i++) race.step(dt);
      assert.equal(race.rescue?.at, gap.at);
      assert.ok(-race.y >= depth && -race.y < field.fallDepth);
      assert.ok(Math.abs(jumpHeight(race) - normal) < 1e-9);
      assert.equal(race.rescue, null);
      assert.equal(race.y > 0, depth < normal);
      for (let i=0; i<180 && !race.grounded && !race.reason; i++) race.step(dt);
      if (depth < normal) {
        assert.equal(race.reason, '');
        assert.ok(race.grounded && race.distance > gap.at + gap.width/2);
      } else {
        assert.equal(race.reason, 'fall');
        assert.ok(-race.y >= field.fallDepth);
      }
    }
  }
});

test('추락 중 화면이 길어지면 새 화면 끝까지 방패가 남고 그 뒤에만 자동으로 튀어 오른다', () => {
  const field = { fallDepth: 5.3 };
  const race = createRace(config, field);
  race.shield = true;
  race.distance = 47.22;
  advance(race, 60);
  assert.ok(race.y < -4 && race.shield);
  field.fallDepth = portrait.fallDepth;
  advance(race, 20);
  assert.ok(race.y < -5.3 && race.shield && race.rescue);
  for (let i=0; i<20 && race.shield; i++) race.step(dt);
  assert.ok(!race.shield && race.vy > 0 && -race.y >= field.fallDepth);
  advance(race, 150);
  assert.ok(race.grounded && race.distance > 51 && !race.reason);
});

test('2단 점프 뒤 깊은 곳에서 구출 점프를 써도 화면 밖으로 나가야 방패가 작동한다', () => {
  const race = createRace(config);
  race.distance = 95;
  race.shield = true;
  race.jump();
  advance(race, 42);
  race.jump();
  for (let i=0; i<200 && race.y > -8; i++) race.step(dt);
  assert.ok(race.y < -8 && race.shield);
  assert.equal(race.used, 2);
  assert.equal(race.rescue?.at, 108);
  race.jump();
  advance(race, 15);
  const vy = race.vy;
  race.jump();
  assert.equal(race.vy, vy);
  advance(race, 33);
  assert.ok(race.y < -5 && race.shield);
  for (let i=0; i<100 && race.shield; i++) race.step(dt);
  assert.ok(!race.shield && -race.y >= portrait.fallDepth && race.vy > 0);
  advance(race, 150);
  assert.ok(race.grounded && race.distance > 112);
  assert.equal(race.reason, '');
});

test('2단 점프 후 틈에 빠지기 직전의 입력을 구출 점프로 이어 준다', () => {
  const race = createRace(config);
  race.distance = 95;
  race.jump();
  advance(race, 42);
  race.jump();
  advance(race, 108);
  assert.ok(race.y > 0 && race.vy < 0);
  race.jump();
  advance(race, 12);
  assert.ok(race.vy > 0 && race.hazards.find(h => h.at === 108).recovered);
  advance(race, 100);
  assert.ok(!race.reason && race.grounded && race.distance > 112);
});

test('같은 틈에 다시 빠져도 구출 점프를 반복할 수 없다', () => {
  const race = createRace(config);
  // 첫 구출 점프로 건너가지 못하도록 시험 중에만 틈을 넓힌다.
  const gap = race.hazards.find(h => h.kind === 'wide');
  gap.width = 16;
  race.distance = gap.at - gap.width/2;
  advance(race, 25);
  assert.equal(race.rescue, gap);
  race.jump();
  for (let i=0; i<200 && !race.reason; i++) {
    race.step(dt);
    assert.equal(race.rescue, null);
  }
  assert.equal(race.reason, 'fall');
});

test('모든 틈에서 화면 밖으로 완전히 나간 뒤에만 추락과 기록이 확정된다', () => {
  for (const gap of createRace(config).hazards.filter(h => h.gap)) {
    const race = createRace(config);
    race.distance = gap.at - gap.width/2 - 1;
    for (let i=0; i<150 && !race.reason; i++) {
      assert.ok(-race.y < portrait.fallDepth);
      if (race.y < -1.2) assert.equal(race.rescue?.at, gap.at);
      race.step(dt);
    }
    assert.equal(race.reason, 'fall', gap.at + 'm');
    const { distance, time, total, y } = race;
    assert.ok(-y >= portrait.fallDepth);
    race.jump();
    advance(race, 60);
    assert.deepEqual([race.distance, race.time, race.total, race.y], [distance, time, total, y]);
  }
});

test('50m 이전은 한 번, 이후는 두 번까지 점프하고 착지하면 회복한다', () => {
  for (const [start, jumps] of [[0, 1], [55, 2]]) {
    const race = createRace(config);
    race.distance = start;
    race.jump();
    advance(race, 40);
    race.jump();
    advance(race, 10);
    race.jump();
    assert.equal(race.used, jumps);
    assert.ok(race.vy < 12.8);
    advance(race, 110);
    assert.equal(race.reason, '');
    assert.equal(race.used, 0);
    assert.equal(race.grounded, true);
  }
});

test('높은 벽은 1단 점프만으로 넘을 수 없다', () => {
  const race = createRace(config);
  race.distance = 65;
  race.jump();
  advance(race, 90);
  assert.equal(race.reason, 'tower');
});

test('첫 2단 점프의 입력 여유는 69m 연습 기둥에만 적용된다', () => {
  const towers = createRace(config).hazards.filter(h => h.kind === 'tower');
  assert.equal(towers[0].at, 69);
  assert.ok(towers.slice(1).every(h => h.width === 1.28));
  assert.deepEqual(Array.from(towers,h => h.height), [2.65,2.85,2.85,2.85,3.1,3.1,3.35,3.35,3.6,3.6]);
  // 중심 약 0.65초 전에 뛰고, 두 번째 입력을 26~60틱 뒤에 준다.
  for (let delay = 26; delay <= 60; delay++) {
    const race = createRace(config);
    race.distance = 57;
    while (69 - race.distance > (config.speed + race.distance * config.acceleration) * .65) race.step(dt);
    race.jump();
    advance(race, delay);
    race.jump();
    advance(race, 90);
    assert.equal(race.reason, '', delay + '틱');
    assert.ok(race.distance > 70);
  }
});

test('열 번째 별로 가속해 벽과 낭떠러지를 통과한 뒤에는 다음 벽에 충돌한다', () => {
  const race = createRace(config);
  race.distance = 60;
  race.charge = 8;
  race.stars.push({ at: 60, y: 1 }, { at: 62, y: 1 });
  race.stars.sort((a,b) => a.at-b.at);
  race.step(dt);
  assert.equal(race.charge, 9);
  assert.equal(race.fever, 0);
  advance(race, 20);
  assert.equal(race.charge, 0);
  assert.ok(race.fever > 3);
  race.jump();
  assert.equal(race.used, 1);
  advance(race, 100);
  assert.equal(race.grounded, true);
  assert.ok(race.impact > 0);
  advance(race, 300);
  assert.equal(race.impact, 0);
  assert.ok(race.distance > 116);
  advance(race, 100);
  assert.equal(race.fever, 0);
  assert.ok(!race.hazards.find(h => h.at === 127).safe);
  assert.equal(race.reason, 'box');
});

test('피버 직후의 점프와 피버 중 시작한 점프 모두 양과 충돌하고 방패만 한 번 막는다', () => {
  for (const [at,kind,note] of [[33,'rush','점프'],[87,'sky','아래로']]) {
    for (const shield of [false,true]) {
      for (const early of [false,true]) {
        const race = createRace(config);
        race.distance = at - (kind === 'sky' ? 4 : 1.2);
        race.fever = dt;
        race.shield = shield;
        if (early) race.jump();
        assert.equal(race.warning, note);
        race.step(dt);
        assert.equal(race.fever, 0);
        if (!early) race.jump();
        advance(race, 60);
        assert.equal(race.reason, shield ? '' : kind);
        assert.equal(race.shield, false);
        assert.equal(!!race.hazards.find(h => h.at === at).safe, shield);
      }
    }
  }
});

test('피버 마지막 순간에 실제로 겹친 대상만 통과하며 공중 양 아래에서는 면제되지 않는다', () => {
  const race = createRace(config);
  race.distance = 32.8;
  race.shield = true;
  race.fever = dt;
  advance(race, 30);
  assert.ok(race.shield && !race.reason);
  assert.deepEqual(Array.from(race.hazards.filter(h => h.safe), h => h.at), [33]);
  race.distance = 86.4;
  race.fever = dt;
  race.step(dt);
  assert.ok(!race.hazards.find(h => h.at === 87).safe);
});

test('피버가 유지되는 동안은 모든 틈을 점프나 방패 사용 없이 통과한다', () => {
  for (const gap of createRace(config).hazards.filter(h => h.gap)) {
    const race = createRace(config);
    race.distance = gap.at - gap.width/2 - 1;
    race.fever = config.feverSeconds;
    race.shield = true;
    for (let i=0; i<100 && race.distance < gap.at + gap.width/2; i++) {
      race.step(dt);
      assert.ok(race.fever > 0 && race.grounded && race.y === 0 && race.shield);
    }
    assert.ok(race.distance >= gap.at + gap.width/2 && !race.reason);
  }
});

test('모든 틈 진입 전이나 한가운데, 반대편 직전에 피버가 끝나면 입력 없이는 추락한다', () => {
  for (const gap of createRace(config).hazards.filter(h => h.gap)) {
    for (const start of [gap.at - gap.width/2 - 3, gap.at, gap.at + gap.width/2 - .5]) {
      const race = createRace(config);
      race.distance = start;
      race.fever = dt;
      advance(race, 150);
      assert.equal(race.reason, 'fall', start + 'm');
      assert.ok(race.distance < gap.at + gap.width/2);
    }
  }
});

test('피버로 틈에 진입해서 원래 크기로 돌아오면 구출 점프나 방패로 건널 수 있다', () => {
  for (const manual of [true, false]) {
    const race = createRace(config);
    race.distance = 101;
    race.fever = .35;
    race.shield = true;
    advance(race, 38);
    assert.ok(race.distance > 104.2 && race.grounded && race.fever > 0);
    advance(race, 24);
    assert.equal(race.rescue?.at, 108);
    assert.ok(race.shield);
    if (manual) race.jump();
    for (let i=0; i<240 && !race.grounded; i++) race.step(dt);
    assert.ok(race.distance > 112 && race.grounded);
    assert.equal(race.reason, '');
    assert.equal(race.shield, manual);
  }
});

test('피버 마지막 1초가 지나면 바로 틈으로 떨어진다', () => {
  const race = createRace(config);
  race.distance = 89.8;
  race.fever = 1;
  advance(race, 119);
  assert.ok(race.fever > 0 && race.grounded);
  race.step(dt);
  assert.equal(race.fever, 0);
  assert.ok(!race.grounded && race.y < 0);
});

test('피버 점프 도중 작아지면 원래 궤적으로 내려와 발판이 없는 곳에서 떨어진다', () => {
  const race = createRace(config);
  race.distance = 99;
  race.fever = .15;
  race.jump();
  advance(race, 25);
  assert.ok(!race.fever && race.y > 0 && race.vy > 0);
  advance(race, 150);
  assert.equal(race.reason, 'fall');
  assert.ok(race.distance < 111.8);
});

test('날아오는 양은 달리면 통과하고 같은 높이로 점프하면 부딪힌다', () => {
  for (const jump of [false, true]) {
    const race = createRace(config);
    race.distance = 83;
    if (jump) race.jump();
    advance(race, 105);
    assert.equal(race.reason, jump ? 'sky' : '');
    if (!jump) assert.equal(race.total, 2);
  }
});

test('피버 중에는 일반 별과 황금별을 지나쳐도 충전, 콤보, 효과음이 바뀌지 않는다',()=>{
  const cues=[];
  const r=start(config,portrait,0,Math.random,name=>cues.push(name));
  r.stars.splice(0,r.stars.length,{at:1,y:1},{at:3,y:1,gold:true},{at:6,y:1,gold:true});
  Object.assign(r,{charge:2,total:12,combo:4,maxCombo:4,fevers:1,fever:.3,lastStar:0});
  advance(r,36);
  assert.equal(r.fever,0);
  assert.ok(r.stars.slice(0,2).every(s=>s.skipped&&!s.taken));
  assert.deepEqual([r.charge,r.total,r.combo,r.maxCombo,r.fevers,r.goldTime],[2,12,4,4,1,-1]);
  assert.deepEqual(cues,[]);
  advance(r,15);
  assert.ok(r.stars[2].taken);
  assert.deepEqual([r.charge,r.total,r.combo,r.maxCombo],[5,15,5,5]);
  assert.deepEqual(cues,['star']);
});

test('황금별은 3개로 합산하고 피버 기준을 넘은 별은 다음 충전에 남긴다', () => {
  for (const count of [6, 7, 8, 9]) {
    const race = createRace(config);
    assert.equal(race.stars.filter(s => s.gold).length, 9);
    const gold = race.stars.find(s => s.gold);
    race.distance = gold.at;
    race.grounded = false;
    race.y = gold.y - .8;
    race.charge = count;
    advance(race, 4);
    assert.equal(race.total, 3);
    assert.equal(race.charge, (count+3)%10);
    assert.equal(race.fever > 0, count >= 7);
    assert.ok(gold.taken);
  }
});

test('두 보호막 지점에서 획득할 수 있고 한 번의 충돌만 막는다', () => {
  for (const at of config.shieldMeters) {
    const race = createRace(config);
    race.distance = at-1;
    advance(race, 15);
    assert.equal(race.shield, true);
    const [first,second] = race.hazards.filter(h => h.at > at && h.kind !== 'sky');
    while (race.distance < first.at && !race.reason) race.step(dt);
    assert.equal(race.reason, '');
    assert.equal(race.shield, false);
    assert.ok(race.burst > 0 && first.safe);
    advance(race, 600);
    assert.equal(race.reason, second.gap ? 'fall' : second.kind);
    assert.equal(race.burst, 0);
  }
});

test('보호막은 피버 중 유지되고 이미 보유한 상태에서는 중첩되지 않는다', () => {
  const race = createRace(config);
  race.distance = 260;
  race.fever = 2;
  advance(race, 100);
  assert.equal(race.shield, true);
  assert.equal(race.reason, '');
  assert.equal(race.total, 0);
  assert.equal(race.charge, 0);
  race.fever = 0;
  race.distance = 776;
  advance(race, 150);
  assert.equal(race.shield, false);
  assert.equal(race.reason, '');
  advance(race, 190);
  assert.equal(race.reason, 'low');
});

test('보호막은 공중 양과 부딪히거나 좁고 넓은 낭떠러지에 빠질 때도 한 번만 작동한다', () => {
  for (const at of [49,87,108]) {
    const race = createRace(config);
    race.distance = at-5;
    race.shield = true;
    if (at === 87) race.jump();
    while (race.distance < at+9 && !race.reason) race.step(dt);
    assert.equal(race.reason, '');
    assert.equal(race.shield, false);
    assert.ok(race.hazards.find(h => h.at === at).safe);
    assert.equal(race.grounded, true);
  }
});

test('낭떠러지 끝에서 늦게 점프해도 추락하기 전에는 보호막을 쓰지 않는다', () => {
  const race = createRace(config);
  race.distance = 47;
  race.shield = true;
  advance(race, 8);
  assert.ok(race.y < 0);
  race.jump();
  advance(race, 120);
  assert.equal(race.reason, '');
  assert.equal(race.shield, true);
  assert.equal(race.grounded, true);
});

test('피버 2단 점프는 공중에서 끝나도 착지 때 한 번만 흔들리고 일반 착지는 흔들리지 않는다', () => {
  for (const fever of [0, .55]) {
    const race = createRace(config);
    race.distance = 120;
    race.fever = fever;
    race.jump();
    advance(race, 36);
    race.jump();
    assert.equal(race.used, 2);
    advance(race, 40);
    assert.equal(race.fever, 0);
    assert.ok(race.y > 0);
    assert.equal(race.impact, 0);
    for (let i = 0; i < 120 && !race.grounded; i++) race.step(dt);
    assert.equal(race.reason, '');
    assert.equal(race.grounded, true);
    assert.equal(race.impact, fever ? config.shakeSeconds : 0);
    advance(race, 32);
    assert.equal(race.impact, 0);
  }
});

// 장애물 중심에 도달하기 약 0.4초 전 점프. 높은 벽과 넓은 틈에서는 먼저 뛰고 정점 부근에서 다시 뛴다.
function runCourse(settings, offset, route, delay, target=2200, starts=[]) {
  let seed = route+661;
  const random = () => ((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const race = start(settings,portrait,route,random);
  let last = 0, second;
  for (let frame = 0; frame < target*16 && !race.reason && race.distance<target; frame++) {
    const hazard = race.hazards.find(h=>h.at>last && !h.safe && h.kind!=='sky' && h.at+h.width/2>=race.distance);
    if (!race.fever && hazard) {
      const double = ['tower', 'wide'].includes(hazard.kind);
      if (hazard.at-race.distance <= race.speed*((double ? .67 : .40)+offset)) {
        race.jump();
        if (double && hazard.at > race.distance) second = frame + delay;
        last = hazard.at;
      }
    }
    if (frame === second) race.jump();
    const before=race.fevers;
    race.step(dt);
    if (race.fevers>before) starts.push(race.distance);
  }
  assert.equal(race.reason, '', `코스 ${route} 입력 ${offset}s·${delay}틱 실패 지점 ${race.distance}`);
  assert.ok(race.distance>=target);
  return race;
}

test('피버 마지막 1초에 끝나는 위치가 틈 안이거나 바로 앞일 때만 경고한다', () => {
  for (const gap of createRace(config).hazards.filter(h => h.gap)) {
    const race = createRace(config);
    const edge = gap.at - gap.width/2;
    race.distance = edge - 14;
    race.fever = 1.1;
    assert.equal(race.warning, '');
    race.fever = .25;
    assert.notEqual(race.warning, '낭떠러지');
    race.distance = edge - 7;
    assert.equal(race.warning, '낭떠러지');
    race.distance = gap.at - race.speed * config.boost * race.fever;
    assert.equal(race.warning, '낭떠러지');
    advance(race, 30);
    assert.equal(race.fever, 0);
    assert.equal(race.warning, '');
    assert.ok(!race.grounded);
    race.distance = gap.at + gap.width/2 - 1;
    race.fever = .25;
    assert.notEqual(race.warning, '낭떠러지');
  }
});

test('피버가 장애물 직전이나 중앙에서 끝나도 미리 입력하면 피할 수 있다', () => {
  const settings = {...config, stars: Infinity, shieldMeters: []};
  for (let route=0; route<8; route++) {
    const make = () => start(settings,portrait,route%3,()=>(route+.1)/8);
    const sample = make();
    const targets = route<3 ? sample.hazards.slice() : [];
    sample.distance=900;
    sample.fever=20;
    for (const base of [1000,1200]) {
      while (sample.distance<base-99 && !sample.reason) sample.step(dt);
      targets.push(...sample.hazards.filter(h=>h.at>=base && h.at<base+200));
    }
    for (const h of targets) {
      if (h.at<69) continue;
      for (const delta of [0,.15,.35,.55]) {
        const r = make();
        r.distance=h.at;
        const high = h.kind==='wide' || h.kind==='tower';
        // 목표 지점까지의 남은 시간을 피버 이동과 일반 이동으로 나눈다.
        r.fever=.75;
        r.distance-=r.speed*(r.fever*config.boost+delta);
        const jump=Math.round((r.fever+delta-(high ? .67 : .40))/dt);
        for (let i=0; i<260 && !r.reason && r.distance<h.at+h.width/2+.5; i++) {
          if (h.kind!=='sky' && (i===jump || high && i===jump+43)) r.jump();
          r.step(dt);
        }
        assert.ok(r.hazards.some(o=>o.at===h.at && o.kind===h.kind));
        assert.ok(!r.reason && !r.fever && r.y>=0 && r.distance>h.at+h.width/2,
          `배치 ${route}, ${h.at}m, 종료 여유 ${delta}초`);
      }
    }
  }
});

test('보너스 별의 점수와 콤보는 따로 세고, 놓친 별이 있으면 콤보를 새로 시작한다', () => {
  const cues=[];
  const r=start(config,portrait,0,Math.random,name=>cues.push(name));
  r.stars.splice(0,r.stars.length,...[1,3,5,7,9].map(at=>({at,y:at===5 ? 5 : 1,gold:at===3})));
  advance(r,60);
  assert.equal(r.total,4);
  assert.equal(r.combo,2);
  advance(r,40);
  assert.equal(r.combo,1);
  advance(r,40);
  assert.equal(r.maxCombo,2);
  assert.equal(cues.filter(c=>c==='star').length,4);
});

test('좁은 간격으로 벽을 비켜 갈 때만 Perfect를 한 번 판정한다',()=>{
  for (const close of [true,false]) {
    const cues=[];
    const r=start(config,portrait,0,Math.random,name=>cues.push(name));
    r.distance=close ? 15.22 : 13.5;
    r.jump();
    advance(r,110);
    assert.ok(!r.reason);
    assert.equal(cues.filter(c=>c==='perfect').length,close?1:0);
  }
});

test('1,000m 이후에도 교대선에서 다음 주자가 기다렸다가 나란히 달리고 이전 주자가 뒤로 빠진다', () => {
  const race = createRace(config);
  for (const glow of [0, .5, 1]) {
    assert.equal(relayFrame(0, config, glow), undefined);
    for (const mark of [200,400,600,800,1000,1200,10000]) {
      assert.ok(race.hazards.every(h => Math.abs(h.at-mark) >= 6));
      const at = d => relayFrame(mark+d,config,glow);
      assert.equal(at(-10).front, 10);
      assert.equal(at(-8).front, 8);
      assert.equal(at(-8).back, 0);
      assert.equal(at(0).n, mark/200);
      assert.equal(at(0).front, at(0).back);
      assert.ok(at(0).front >= 1);
      for (let i=-39; i<=40; i++) {
        const prev = at((i-1)/10), curr = at(i/10);
        assert.ok(curr.back >= prev.back && curr.back-prev.back <= .101);
        assert.ok(curr.front <= prev.front && prev.front-curr.front <= .101);
      }
      assert.ok(at(4).front < at(0).front);
      assert.equal(at(8), undefined);
    }
  }
});

test('첫 1,000m는 쵸리부터 다섯 주자가 200m씩 한 번만 달리고 나머지 네 명의 순서가 모두 가능하다', () => {
  const orders=new Set();
  for (let a=0;a<4;a++) for (let b=0;b<3;b++) for (let c=0;c<2;c++) {
    const draws=[(a+.5)/4,(b+.5)/3,(c+.5)/2];
    const race=start(config,portrait,0,()=>draws.shift() ?? 0);
    assert.equal(race.leg,0);
    const order=[race.leg];
    for (const mark of [200,400,600,800]) {
      race.distance=mark-.01;
      race.fever=1;
      race.step(dt);
      order.push(race.leg);
    }
    assert.deepEqual([...order].sort(),[0,1,2,3,4]);
    orders.add(order.join());
  }
  assert.equal(orders.size,24);
});

test('200m마다 대기 중인 친구에게 교대하고 같은 주자가 연속 등장하지 않는다', () => {
  const possible = new Set();
  for (const value of [0,.26,.51,.76]) {
    const race = start(config,portrait,0,()=>value);
    possible.add(race.next);
    for(let i=1;i<=50;i++){
      const old = race.leg, next = race.next;
      assert.notEqual(old,next);
      race.distance=i*200-.01;
      race.fever=1;
      race.step(dt);
      assert.equal(race.previous,old);
      assert.equal(race.leg,next);
      assert.equal(race.section,i);
      assert.ok(race.fever>0 && !race.reason);
    }
  }
  assert.deepEqual([...possible],[1,2,3,4]);
});

test('1,000m를 지나도 점프와 보호막, 별과 기록이 이어진다', () => {
  const race=createRace(config);
  race.distance=999.99;
  race.shield=true;
  race.charge=6;
  race.jump();
  race.step(dt);
  assert.ok(race.distance>1000 && race.y>0 && race.used===1 && race.shield);
  assert.equal(race.charge,6);
  assert.equal(race.reason,'');
  assert.ok(race.hazards.some(h=>h.at>1000));
});

test('10km까지 50번 교대하는 동안 지난 구간의 객체가 남지 않는다',()=>{
  const r=createRace({...config,stars:Infinity});
  r.fever=1000;
  while(r.distance<10000 && !r.reason) {
    r.step(dt);
    if(r.distance>900){
      assert.ok(r.hazards.length<=24 && r.stars.length<=24 && r.shields.length<=2);
      assert.ok(r.hazards[0].at>=r.distance-261);
    }
  }
  assert.equal(r.section,50);
  assert.equal(r.reason,'');
});

test('1km 이후 별과 장애물이 함께 변하고 피버 간격이 달라져도 10km를 달릴 수 있다', () => {
  const starts=[];
  const r=runCourse(config,0,0,43,10000,starts);
  assert.equal(r.section,50);
  const late=starts.filter(d=>d>=1000);
  const intervals=late.slice(1).map((d,i)=>d-late[i]);
  assert.ok(Math.min(...intervals)<190 && Math.max(...intervals)>210);
  const layouts=[new Set(),new Set()];
  for (let n=0;n<8;n++) {
    const u=(n+.1)/8;
    const race=start({...config,stars:Infinity},portrait,0,()=>u);
    race.distance=900;
    race.fever=100;
    for (const base of [1000,1200]) {
      while (race.distance<base-98) race.step(dt);
      const part=list=>list.filter(s=>s.at>=base && s.at<base+200);
      const hazards=part(race.hazards), stars=part(race.stars);
      layouts[base===1000 ? 0 : 1].add(hazards.map(h=>h.at+h.kind).join(','));
      assert.equal(stars.length,hazards.length);
      assert.ok(stars.every((s,i)=>Math.abs(s.at-hazards[i].at)<=.6+1e-9 && s.gold===(hazards[i].kind==='tower')));
      assert.ok(hazards.every((h,i)=>!i || hazards[i-1].at+hazards[i-1].width/2<h.at-h.width/2));
    }
  }
  assert.deepEqual(layouts.map(s=>s.size),[8,8]);
});

test('구간마다 속도가 계속 오르고 후반 지상 양과 공중 양의 간격이 좁아진다', () => {
  const race = createRace(config);
  const speeds = [8,11.6,12.4,13.2,14,14.8];
  for (const [index, speed] of speeds.entries()) {
    race.distance = index * config.legMeters;
    assert.ok(Math.abs(race.speed-speed) < 1e-8);
  }
  const pairs = race.hazards.flatMap((h,i,a) => h.kind === 'sky' && a[i+1]?.kind === 'rush' ? [a[i+1].at-h.at] : []);
  // 778m의 방패가 놓인 평지에는 여유를 남긴다.
  assert.deepEqual(Array.from(pairs), [18,14,14,20,12,12]);
  assert.equal(race.hazards.filter(h => h.gap).length, 15);
});

test('세 코스의 연습 구간은 같고 교대 후 배치가 다르며 충돌 검사 순서가 유지된다', () => {
  const courses = [0,1,2].map(route => createRace(config, portrait, route));
  for (const race of courses) {
    assert.deepEqual(race.hazards.filter(h=>h.at<200), courses[0].hazards.filter(h=>h.at<200));
    assert.equal(race.hazards.length,56);
    assert.equal(race.stars.filter(s=>s.gold).length,9);
    assert.ok(race.stars.every((s,i,a)=>!i || a[i-1].at<s.at));
    assert.ok(race.hazards.every((h,i,a)=>!i || a[i-1].at+a[i-1].width/2 < h.at-h.width/2));
  }
  for (const start of [200,400,600,800]) {
    const layouts = courses.map(r => r.hazards.filter(h=>h.at>=start && h.at<start+200));
    assert.equal(new Set(layouts.map(layout=>JSON.stringify(layout))).size,3);
  }
});

test('빠른 후반에도 넓은 틈에서 한 번의 점프로 건널 수 있는 시간이 길어지지 않는다', () => {
  const settings = {...config, stars: Infinity, shieldMeters: []};
  for (const gap of createRace(settings).hazards.filter(h=>h.kind==='wide')) {
    const approach = createRace(settings);
    approach.distance = gap.at-10;
    let passed = 0;
    while (approach.distance < gap.at-gap.width/2) {
      const r = createRace(settings);
      r.distance = approach.distance;
      r.jump();
      for (let i=0; i<150 && !r.reason && (!r.grounded || r.distance<gap.at+gap.width/2); i++) r.step(dt);
      if (r.grounded && r.distance>=gap.at+gap.width/2) passed++;
      approach.step(dt);
    }
    assert.ok(passed<=6, gap.at+'m에서 '+passed+'틱');
  }
});

test('지상 충돌은 추락 위치로 저장되지 않고 착지 효과는 착지할 때 한 번 시작한다', () => {
  const r = createRace(config);
  r.jump();
  advance(r,100);
  assert.ok(r.landed>0 && r.grounded);
  const landed = r.landed;
  advance(r,180);
  assert.equal(r.landed,landed);
  assert.equal(r.reason,'low');
  assert.equal(r.y,0);
});

for (const route of [0,1,2]) {
  test(`코스 ${route+1}에서 첫 점프와 두 번째 입력을 달리해도 피버 유무와 관계없이 2,200m를 넘는다`, () => {
    for (const offset of [-.10,-.05,0,.05,.10]) {
      for (const delay of [38,43,48]) {
        const boosted = runCourse(config,offset,route,delay);
        const normal = runCourse({ ...config, stars: Infinity, shieldMeters: [] },offset,route,delay);
        assert.ok(boosted.time < normal.time);
        assert.ok(boosted.fevers>=1 && normal.fevers===0);
      }
    }
  });
}

test('쓰기 복구 후 다른 탭의 판과 임시 기록을 중복 없이 합치고 가장 높은 거리를 유지한다',()=>{
  const storage=new TestStorage();
  const a=runnerRecords(storage,'run'), b=runnerRecords(storage,'run');
  a.save(resultAt(100));
  storage.setItem=()=>{throw Error('full');};
  a.save(resultAt(225));
  a.save(resultAt(310));
  assert.equal(a.temporary,true);
  delete storage.setItem;
  b.save(resultAt(520));
  b.checkpoint(650);
  for (let i=0;i<3;i++) a.load(true);
  assert.equal(a.temporary,false);
  const state=runnerRecords(storage,'run').load();
  assert.equal(state.stats.runs,4);
  assert.equal(state.stats.distance,1155);
  assert.equal(state.best,650);
  assert.deepEqual(Array.from(state.top,r=>r.distance),[520,310,225,100]);
  assert.ok(!Object.keys(storage).some(k=>k.startsWith('run-add-')));
});

test('다른 탭의 초기화 뒤 늦게 재시도해도 임시 판을 되살리지 않는다',()=>{
  const storage=new TestStorage();
  const a=runnerRecords(storage,'run'), b=runnerRecords(storage,'run');
  storage.setItem=()=>{throw Error('full');};
  a.save(resultAt(990));
  delete storage.setItem;
  b.clear();
  b.save(resultAt(27));
  a.load(true);
  const state=b.load();
  assert.equal(state.best,27);
  assert.equal(state.stats.runs,1);
  assert.equal(state.stats.distance,27);
  assert.equal(state.top.length,1);
});

test('통계 두 사본이 모두 실패해도 다른 탭이 합산한 판을 다시 더하지 않는다',()=>{
  const storage=new TestStorage();
  const a=runnerRecords(storage,'run'), b=runnerRecords(storage,'run');
  storage.setItem=function(k,v) {
    if (k.startsWith('run-sum')) throw Error('full');
    TestStorage.prototype.setItem.call(this,k,v);
  };
  a.save(resultAt(89));
  assert.equal(a.temporary,true);
  delete storage.setItem;
  b.save(resultAt(57));
  assert.equal(a.load(true).stats.distance,146);
  assert.equal(a.temporary,false);
  assert.equal(b.load().stats.runs,2);
});

test('달리기 결과 저장 응답으로 다시 하기를 표시하고 5분간 여섯 번만 갱신한다',async ()=>{
  const calls=await resultPolls('lost');
  assert.ok(calls.every(c=>c.path==='/api/replay?game=runner'));
  assert.deepEqual(calls.map(c=>c.at/1000),[30,60,120,180,240,300]);
  for (const replay of [false,true]) {
    const page=runnerPage(new TestStorage(),'open');
    const paths=[];
    page.env.fetch=async path=>{
      paths.push(path);
      return Response.json({visitNo:1,replay});
    };
    const settle=()=>new Promise(resolve=>setImmediate(resolve));
    page.action();
    await settle();
    page.env.frame(3000);
    page.finish(100);
    await settle();
    page.flush();
    await settle();
    const action=page.get('run-action');
    assert.equal(action.hidden,!replay);
    assert.equal(action.firstElementChild.textContent,'다시 하기');
    assert.deepEqual(paths,['/api/start','/api/result']);
  }
});

test('관리형 달리기는 응답 유실 재시도만 같은 키를 쓰며 새 판과 이어 달리기를 구분한다',async ()=>{
  const page=runnerPage(new TestStorage(),'open');
  const {get,env}=page, requests=[];
  env.fetch=async (path,options)=>{
    if(path==='/api/replay?game=runner') return Response.json({enabled:true});
    const body=JSON.parse(options.body);
    if (body.direct) return Response.json({},{status:428});
    requests.push(body);
    if (requests.length===1) throw Error('lost');
    return Response.json({visitNo:1});
  };
  const enter=()=>get('form').onsubmit({preventDefault(){}});
  page.action();
  assert.equal(env.current,undefined);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(get('entry').open);
  assert.equal(get('code').value,'');
  get('code').value='0042';
  await enter();
  assert.match(get('feedback').textContent,/연결/);
  assert.equal(env.current,undefined);
  await enter();
  assert.equal(requests[0].game,'runner');
  assert.deepEqual(requests[0],requests[1]);
  assert.equal(get('run-title').textContent,'3');
  env.frame(3000);
  const race=env.current;
  get('run-pause').onclick();
  env.confirm=()=>true;
  get('restart').onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(get('entry').open);
  get('cancel').onclick();
  page.action();
  env.frame(3100);
  assert.equal(env.current,race);
  assert.equal(requests.length,2);
  page.finish(52);
  assert.deepEqual(requests[2],{game:'runner',key:requests[0].key,reason:'lost',
    run:{distance:52,ms:0,stars:0,fevers:0,combo:0}});
  page.flush();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(get('run-action').hidden,false);
  page.action();
  await new Promise(resolve=>setImmediate(resolve));
  get('code').value='0043';
  await enter();
  assert.equal(requests[3].replay,true);
  assert.notEqual(requests[3].key,requests[0].key);
  assert.notEqual(env.current,race);
  const closed=runnerPage(new TestStorage(),'closed');
  closed.action();
  assert.equal(closed.env.current,undefined);
  assert.ok(closed.env.reloaded);
});

test('달리기 탈락 통신이 끊겨도 결과를 보여 주고 복귀 시 같은 판만 재전송한다',async ()=>{
  const page=runnerPage(new TestStorage(),'open');
  const {env,events,get}=page, losses=[];
  env.navigator={onLine:false};
  env.fetch=async (url,options)=>{
    if(url==='/api/replay?game=runner') return Response.json({enabled:false});
    if(url==='/api/start') return Response.json({visitNo:1});
    assert.equal(url,'/api/result');
    assert.equal(options.keepalive,true);
    losses.push(JSON.parse(options.body));
    if(losses.length===1) throw Error('offline');
    return Response.json({visitNo:1});
  };
  page.action();
  await new Promise(resolve=>setImmediate(resolve));
  env.frame(3000);
  page.finish(125);
  page.flush();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(get('run-title').textContent,'125 m');
  assert.ok(get('run-action').hidden && !get('run-links').hidden);
  page.action();
  assert.equal(get('run-title').textContent,'125 m');
  assert.equal(losses.length,1);
  env.navigator.onLine=true;
  await events.online();
  assert.equal(losses.length,2);
  assert.deepEqual(losses[0],losses[1]);
});

test('달리기는 시작할 때만 자동 발급하고 응답 유실·이어 달리기·재도전을 구분한다',async ()=>{
  const storage=new TestStorage();
  const page=runnerPage(storage,'open');
  const {env,get}=page, requests=[];
  env.location.hash='';
  env.fetch=async (path,options)=>{
    if(path==='/api/replay?game=runner') return Response.json({enabled:true});
    const data=JSON.parse(options.body);
    if (path==='/api/result') return Response.json({visitNo:1});
    requests.push(data);
    if(requests.length===1) throw Error('offline');
    return Response.json({visitNo:requests.length+100,dailyNo:requests.length,code:requests.length===2?'0042':'0000'});
  };
  assert.equal(requests.length,0);
  page.action();
  page.action();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,1);
  assert.equal(requests[0].direct,true);
  assert.equal(requests[0].game,'runner');
  assert.ok(get('entry').open);
  await get('form').onsubmit({preventDefault(){}});
  assert.deepEqual(requests[0],requests[1]);
  assert.ok(!get('entry').open);
  assert.equal(get('run-code').textContent,'0042');
  assert.equal(get('run-title').textContent,'3');
  env.frame(3000);
  get('run-pause').onclick();
  assert.equal(get('run-code').textContent,'0042');
  page.action();
  env.frame(3200);
  assert.equal(requests.length,2);
  page.finish(10);
  page.flush();
  assert.equal(get('run-code').textContent,'0042');
  assert.equal(runnerPage(storage,'open').get('run-code').textContent,'0042');
  await new Promise(resolve=>setImmediate(resolve));
  page.action();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,3);
  assert.equal(get('run-code').textContent,'0000');
  assert.notEqual(requests[0].key,requests[2].key);
});

test('자동 발급을 끄면 이전 QR 주소의 코드도 자동 입력하지 않고 수동 입력을 기다린다',async ()=>{
  for(const hash of ['', '#code=0012']){
    const page=runnerPage(new TestStorage(),'open');
    const {env,get}=page, requests=[];
    env.location.hash=hash;
    env.fetch=async (path,options)=>{
      const body=JSON.parse(options.body);
      requests.push(body);
      return body.direct?Response.json({},{status:428}):Response.json({visitNo:1});
    };
    page.action();
    await new Promise(resolve=>setImmediate(resolve));
    assert.ok(get('entry').open);
    assert.equal(requests.length,1);
    assert.equal(requests[0].direct,true);
    assert.equal(get('code').value,'');
    get('code').value='0012';
    await get('form').onsubmit({preventDefault(){}});
    assert.equal(requests.at(-1).code,'0012');
    assert.equal(get('run-code').textContent,'0012');
    assert.ok(env.current);
  }
});
