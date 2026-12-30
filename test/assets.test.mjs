import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url));

test('캐릭터 찾기에서 사용하는 모든 그림과 HTML이 500KB 미만이다', () => {
  const html = read('index.html');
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
    'runner/index.html', 'runner/images/*.webp', 'runner/images/*/character.webp']) {
    assert.ok(files.includes('!/' + path), path);
  }
});

test('두 게임 HTML과 관리자 및 API만 Worker 우선 경로를 사용한다', () => {
  const routes = JSON.parse(read('wrangler.jsonc')).assets.run_worker_first;
  for (const route of ['/', '/index', '/index.html', '/runner', '/runner/', '/runner/index', '/runner/index.html', '/admin', '/api/*']) {
    assert.ok(routes.includes(route),route);
  }
  for (const path of ['index.html','runner/index.html']) assert.match(read(path).toString(), /<html lang="ko">/);
  assert.ok(!routes.some(r=>['/*','/runner/*'].includes(r)));
});
