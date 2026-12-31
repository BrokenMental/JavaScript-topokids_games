import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url));

test('메인 카드에는 짧은 이름을 쓰고 게임과 관리자에는 전체 이름을 쓴다',()=>{
  const home=read('index.html').toString();
  const quiz=read('find/index.html').toString();
  const run=read('runner/index.html').toString();
  assert.ok(home.includes('<title>토포키즈를 즐겨라!</title>'));
  assert.deepEqual(Array.from(home.matchAll(/<h2>([^<]+)<\/h2>/g),m=>m[1]),['퀴즈','달리기']);
  for (const [page,name] of [[quiz,'토포키즈 퀴즈'],[run,'토포키즈 달리기']]) {
    assert.ok(page.includes('<title>'+name+'</title>'));
    assert.ok(page.replace(/<\/?em>/g,'').includes('>'+name+'</h1>'));
    assert.ok(quiz.includes('role="switch" disabled>'+name+'</button>'));
  }
});

test('세 공개 화면의 공유 미리보기는 각 화면의 주소와 제목, 공용 PNG를 쓴다', () => {
  const root = 'https://game.topokids.workers.dev/';
  const path = 'images/share-v1.png';
  const image = read(path);
  assert.equal(image.toString('hex',0,8),'89504e470d0a1a0a');
  assert.ok(read('.assetsignore').toString().split(/\r?\n/).includes('!/'+path));
  for (const route of ['', 'find/', 'runner/']) {
    const head = read(route+'index.html').toString().split('</head>')[0];
    const meta = Object.fromEntries(Array.from(head.matchAll(/<meta property="og:([^"]+)" content="([^"]+)"/g), m => [m[1],m[2]]));
    assert.equal(meta.url,root+route);
    assert.equal(meta.title,head.match(/<title>(.+)<\/title>/)[1]);
    assert.equal(meta.image,root+path);
    assert.equal(+meta['image:width'],image.readUInt32BE(16));
    assert.equal(+meta['image:height'],image.readUInt32BE(20));
    assert.ok(meta.description && meta['image:alt']);
  }
});

test('QR에서 공용 주소만 공유하고 취소 시 복사하지 않으며 미지원 시 복사로 대체한다', async () => {
  const home = read('index.html').toString();
  const url = 'https://game.topokids.workers.dev/';
  const copies = [];
  const navigator = { clipboard:{writeText:value=>copies.push(value)} };
  const dialog = {querySelector:()=>({}),showModal(){}};
  const nodes = {qr:{},share:{},'share-status':{},'share-url':{select(){}}};
  const document = {
    title:'토포키즈를 즐겨라!', documentElement:{dataset:{}}, querySelectorAll:()=>[],
    querySelector:s=>s==='dialog'?dialog:s==='meta[property="og:url"]'?{content:url}:{},
    getElementById:id=>nodes[id]
  };
  runInNewContext(home.match(/<script>([\s\S]*?)<\/script>/)[1],{document,navigator,addEventListener(){},
    location:{href:url+'?private=1#private'}});
  nodes.qr.onclick();
  let payload;
  navigator.share = data=>{ payload=data; };
  await nodes.share.onclick();
  assert.deepEqual({...payload},{title:document.title,url});
  navigator.share = ()=>{ throw new DOMException('','AbortError'); };
  await nodes.share.onclick();
  assert.deepEqual(copies,[]);
  delete navigator.share;
  await nodes.share.onclick();
  assert.deepEqual(copies,[url]);
  delete navigator.clipboard;
  await nodes.share.onclick();
  assert.equal(nodes['share-url'].value,url);
  assert.equal(nodes['share-url'].hidden,false);
  nodes.qr.onclick();
  assert.equal(nodes['share-url'].hidden,true);
  assert.equal(nodes['share-status'].textContent,'');
});

test('토포키즈 퀴즈에서 사용하는 모든 그림과 HTML이 500KB 미만이다', () => {
  const html = read('find/index.html');
  const page = html.toString();
  const images = new Set(['logo.webp', 'topokids-v1.webp']);
  for (const name of images) assert.ok(page.includes('images/' + name + '?v='));
  const config = page.match(/characters: \{([\s\S]*?)\n      \}/)[1];
  for (const [, name] of config.matchAll(/'([^']+)': \[/g)) images.add(name + '/character.webp');
  assert.ok([...images].filter(path => path.endsWith('/character.webp')).length >= 5);
  let bytes = html.length;
  for (const path of images) {
    const file = read('images/' + path);
    if (path.endsWith('.webp')) assert.equal(file.toString('ascii', 8, 12), 'WEBP');
    bytes += file.length;
  }
  assert.ok(bytes < 500_000, bytes + ' bytes');
});

test('게임 선택에는 로고와 QR, 인스타그램이 있고 세 화면 모두 웹 프로필을 대체 주소로 쓴다',()=>{
  const home=read('index.html').toString();
  assert.doesNotMatch(home,/어떤 게임을 할까요|id="refresh"/);
  assert.match(home,/id="qr"/);
  for (const page of [home,read('find/index.html').toString(),read('runner/index.html').toString()]) {
    assert.match(page,/aria-label="토포키즈 인스타그램"[^>]*><svg .*<\/svg>토포키즈<\/a>/);
    assert.match(page,/package=com\.instagram\.android;S\.browser_fallback_url='\+encodeURIComponent/);
    assert.ok(page.includes('https://www.instagram.com/') && page.includes('topokki_08'));
  }
});

test('관리할 게임은 공통 설정 아래에 있고 각 설정 도움말은 버튼으로 연다', () => {
  const page = read('find/index.html').toString();
  assert.doesNotMatch(page, /코드 없(?:이|는) 입장|id="entry-kind"|value="direct"|id="direct-count"/);
  const header = page.slice(page.indexOf('<div class="games"'), page.indexOf('<nav class="tabs"'));
  const [settings, selection] = header.split('<div id="manage-game"');
  assert.match(settings, /<\/div>\s*<\/div>\s*$/);
  assert.match(selection, /role="radiogroup"/);
  assert.doesNotMatch(selection, /role="switch"/);
  for (const id of ['access','replay','automatic']) {
    const group = settings.split('<div id="' + id + '"')[1].split('</div>')[0];
    assert.ok(group.includes('aria-describedby="' + id + '-note"'));
    assert.ok(group.includes('aria-controls="' + id + '-note" aria-expanded="false"'));
    assert.ok(group.includes('<small id="' + id + '-note" role="tooltip" hidden>'));
    for (const game of ['character','runner']) {
      assert.ok(group.includes('id="' + game + '-' + id + '"'));
      if (id === 'automatic') assert.ok(group.includes('<select id="' + game + '-minutes"'));
    }
  }
});

test('두 게임의 결과는 같은 로고와 다시 하기, 홈 아이콘, 토포키즈 인스타그램 순서를 사용한다', () => {
  for (const path of ['find/index.html','runner/index.html']) {
    const page = read(path).toString();
    assert.ok(page.includes('/images/logo.webp?v=1'));
    const links = page.split(/<div id="(?:result|run)-links"/)[1].split('</div>')[0];
    const items=links.match(/<(?:button|a) [^>]*>.*?<\/(?:button|a)>/g);
    if (path==='runner/index.html') {
      assert.match(page, /<button id="run-action"[^>]*><span>달리기 시작<\/span><\/button>\s*<div id="run-links"/);
    } else {
      assert.match(items.shift(), /<button [^>]*hidden>다시 하기<\/button>/);
    }
    assert.equal(items.length,2);
    const [home,instagram]=items;
    assert.match(home, /aria-label="홈" href="\/"><svg .*<use href="#house"\/><\/svg><\/a>/);
    assert.match(instagram, /aria-label="토포키즈 인스타그램"[^>]*><svg .*<\/svg>토포키즈<\/a>/);
  }
});

test('찾기 배경음악은 사용 시에만 읽고 배포 대상에 포함한다', () => {
  const audio=read('find/memory.mp3');
  assert.ok(audio.length>0 && audio.length<200_000);
  assert.match(read('find/index.html').toString(), /<audio .*src="\/find\/memory.mp3" preload="none" loop/);
  assert.match(read('.assetsignore').toString(), /^!\/find\/memory\.mp3$/m);
});

test('두 게임의 장기 캐시 규칙은 정적 그림에만 적용된다', () => {
  for (const path of ['_headers', 'runner/_headers']) {
    const rule = '/images/*\n  Cache-Control: public, max-age=604800';
    assert.equal(read(path).toString().replaceAll('\r','').trim(), path === '_headers' ? rule+'\n/runner'+rule : rule);
  }
  const files = read('.assetsignore').toString().split(/\r?\n/);
  for (const path of ['_headers', 'images/logo.webp', 'images/topokids-v1.webp', 'images/game-qr.png',
    'index.html', 'find/index.html', 'runner/index.html', 'runner/images/*.webp', 'runner/images/*/character.webp']) {
    assert.ok(files.includes('!/' + path), path);
  }
});

test('로비와 두 게임 HTML, 관리자 및 API에 Worker 우선 경로를 사용한다', () => {
  const routes = JSON.parse(read('wrangler.jsonc')).assets.run_worker_first;
  for (const route of ['/', '/index', '/index.html', '/find', '/find/', '/find/index', '/find/index.html',
    '/runner', '/runner/', '/runner/index', '/runner/index.html', '/admin', '/api/*']) {
    assert.ok(routes.includes(route),route);
  }
  for (const path of ['index.html','find/index.html','runner/index.html']) assert.match(read(path).toString(), /<html lang="ko">/);
  assert.ok(!routes.some(r=>['/*','/runner/*','/find/*'].includes(r)));
});

test('게임 선택은 대표 그림만 불러오며 QR을 포함해 400KB 미만이다', () => {
  const html = read('index.html');
  const files = new Set(Array.from(html.toString().matchAll(/['"]\/((?:runner\/)?images\/[^'"]+?\.(?:webp|png))\?v=/g), m => m[1]));
  assert.ok(files.has('images/game-qr.png') && files.has('images/topokids-v1.webp'));
  assert.ok(!files.has('runner/images/worlds.webp'));
  const bytes = [...files].reduce((size,path)=>size+read(path).length,html.length);
  assert.ok(bytes < 400_000,bytes+' bytes');
});

test('공용 접속 QR은 선택 화면에만 있고 게임과 관리자에서 전용 QR을 만들지 않는다', () => {
  const lobby = read('index.html').toString();
  assert.equal(lobby.match(/id="qr"/g)?.length,1);
  const qr=lobby.match(/<button id="qr"[^>]*>[\s\S]*?<\/button>/)[0];
  assert.match(qr,/aria-label="접속 QR 열기" aria-haspopup="dialog"/);
  assert.match(qr,/>\s*<svg [^>]*aria-hidden="true"[\s\S]*<\/svg>\s*<\/button>$/);
  assert.match(lobby,/<dialog aria-label="게임 선택 화면 접속 QR">\s*<img /);
  assert.doesNotMatch(lobby,/#code=|location\.replace/);
  for (const path of ['find/index.html','runner/index.html']) {
    const page = read(path).toString();
    assert.doesNotMatch(page,/game-qr|pass-qr|qr-open|drawPassQR|#code=|location\.hash/);
  }
  assert.match(read('find/index.html').toString(),/button\('크게'/);
});
