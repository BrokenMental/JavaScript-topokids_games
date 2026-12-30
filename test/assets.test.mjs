import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url));

test('캐릭터 찾기에서 사용하는 모든 그림과 HTML이 500KB 미만이다', () => {
  const html = read('find/index.html');
  const page = html.toString();
  const images = new Set(['game-qr.png', 'logo.webp', 'topokids-v1.webp']);
  for (const name of images) assert.ok(page.includes('images/' + name + '?v='));
  const config = page.match(/characters: \{([\s\S]*?)\n      \}/)[1];
  for (const [, name] of config.matchAll(/'([^']+)': \[/g)) images.add(name + '/character.webp');
  assert.ok(images.size >= 8);
  let bytes = html.length;
  for (const path of images) {
    const file = read('images/' + path);
    if (path.endsWith('.webp')) assert.equal(file.toString('ascii', 8, 12), 'WEBP');
    bytes += file.length;
  }
  assert.ok(bytes < 500_000, bytes + ' bytes');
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

test('공용 주소는 게임 선택에 머물고 기존 4자리 QR만 캐릭터 찾기로 전달한다', () => {
  const script = read('index.html').toString().match(/<script>([\s\S]*?)<\/script>/)[1];
  const visits = [];
  const location = { hash: '', replace: url => visits.push(url) };
  const events = {};
  runInNewContext(script, { location, addEventListener(name, fn) { events[name] = fn; } });
  for (const hash of ['#code=123', '#code=12345', '#code=1234&next=/', '#code=0012']) {
    location.hash = hash;
    events.hashchange();
  }
  assert.deepEqual(visits, ['/find/#code=0012']);
});
