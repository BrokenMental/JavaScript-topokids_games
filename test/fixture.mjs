import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.mjs';

// 로컬 메모리 DB와 일회성 서명 키만 사용한다. 실제 Cloudflare 요청을 보내지 않는다.
const schema = readFileSync(new URL('../migrations/0001_game_visits.sql', import.meta.url), 'utf8');
const { publicKey, privateKey } = await crypto.subtle.generateKey({
  name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1])
}, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', publicKey);
const issuer = 'https://test-team.cloudflareaccess.com';
const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');

export async function assertion(overrides = {}) {
  const header = encode({ alg: 'RS256', kid: 'local' });
  const payload = encode({ iss: issuer, aud: ['test-audience'], email: 'owner@example.test',
    type: 'app', exp: Math.floor(Date.now() / 1000) + 600, ...overrides });
  const input = header + '.' + payload;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, Buffer.from(input));
  return input + '.' + Buffer.from(signature).toString('base64url');
}

export function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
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
  const env = { DB, ACCESS_TEAM: 'test-team', ACCESS_AUD: 'test-audience',
    ADMIN_EMAIL: 'owner@example.test', ASSETS: { fetch: () => new Response('game html') } };
  const original = globalThis.fetch;
  globalThis.fetch = async url => {
    if (url !== issuer + '/cdn-cgi/access/certs') throw Error('Unexpected request');
    return Response.json({ keys: [{ ...jwk, kid: 'local' }] });
  };
  const close = () => { globalThis.fetch = original; db.close(); };
  return { db, env, close, run: request => worker.fetch(request, env) };
}
