// Node.js 24.2+ 전용. 게임 자산과 메모리 DB만 사용하며 외부와 연결하지 않는다.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fixture } from '../test/fixture.mjs';

const host = '127.0.0.1';
const port = 8787;
const origin = 'http://' + host + ':' + port;

async function asset(url) {
  const path = decodeURIComponent(new URL(url).pathname);
  const html = ['/', '/find/', '/runner/'].includes(path);
  if (!html && path!=='/find/memory.mp3' && !/^\/images\/(?:game-qr\.png|logo\.webp|topokids-v1\.webp|[가-힣]+\/character\.webp)$/.test(path)
      && !/^\/runner\/images\/(?:[a-z]+|[가-힣]+\/character)\.webp$/.test(path))
    return new Response(null, { status: 404 });
  const type = html ? 'text/html; charset=utf-8' : path.endsWith('.mp3') ? 'audio/mpeg' : path.endsWith('.png') ? 'image/png' : 'image/webp';
  const file = new URL('..' + path + (html ? 'index.html' : ''), import.meta.url);
  return new Response(await readFile(file), { headers: { 'Content-Type': type,
    'Cache-Control': html ? 'no-store' : 'public, max-age=604800' } });
}

export function createLocalServer() {
  const { env, db, run, close } = fixture();
  env.ASSETS.fetch = asset;
  const server = createServer(async (req, res) => {
    try {
      if (req.headers.host !== host + ':' + port) return res.writeHead(403).end();
      const url = new URL(req.url, origin);
      if (url.origin !== origin) return res.writeHead(403).end();
      let response;
      if (url.pathname!=='/find/memory.mp3' && !url.pathname.startsWith('/images/') && !url.pathname.startsWith('/runner/images/')) {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 512) return res.writeHead(413).end();
        }
        response = await run(new Request(url, { method: req.method, body: body || undefined,
          headers: { ...req.headers, 'cf-connecting-ip': host } }));
      } else response = await asset(url);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(500).end();
    }
  });
  server.on('close', close);
  return { server, db };
}

if (import.meta.main) {
  const { server, db } = createLocalServer();
  server.listen(port, host, () => {
    console.log('로컬 전용입니다. 종료하면 기록과 비밀번호가 사라집니다.');
    console.log('게임', origin, '관리자', origin + '/admin');
    console.log('로컬 최초 설정 키', db.prepare('SELECT setup_key FROM admin_owner').get().setup_key);
    console.log('로컬 복구 키는 이 창에 recovery를 입력하고 Enter를 누르면 표시됩니다.');
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', input => {
      if (input.trim() === 'recovery')
        console.log('로컬 복구 키', db.prepare('SELECT recovery_key FROM admission_settings').get().recovery_key);
    });
  });
}
