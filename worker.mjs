const keyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const reply = (status, data = {}) => Response.json(data, { status, headers });
const positive = n => Number.isSafeInteger(n) && n > 0;
const utf8 = new TextEncoder();

// Static Assets 라우터 뒤에서는 ctx.access가 전달되지 않으므로 서명된 Access 토큰을 확인한다.
const decode64 = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const decodePart = s => JSON.parse(new TextDecoder().decode(decode64(s)));
let signingKeys;

async function isOwner(request, env) {
  const { ACCESS_TEAM, ACCESS_AUD, ADMIN_EMAIL } = env;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || !ADMIN_EMAIL || !ACCESS_AUD || !ACCESS_TEAM || !/^[a-z0-9-]+$/.test(ACCESS_TEAM)) return false;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const [header, payload, signature] = parts;
    const { alg, kid } = decodePart(header);
    const claims = decodePart(payload);
    const issuer = `https://${ACCESS_TEAM}.cloudflareaccess.com`;
    const now = Date.now() / 1000;
    if (alg !== 'RS256' || typeof kid !== 'string' || claims.iss !== issuer
      || ![claims.aud].flat().includes(ACCESS_AUD) || claims.type !== 'app'
      || !Number.isFinite(claims.exp) || claims.exp <= now
      || (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > now))
      || typeof claims.email !== 'string' || claims.email.toLowerCase() !== ADMIN_EMAIL.trim().toLowerCase()) return false;

    if (signingKeys?.issuer !== issuer || signingKeys.until <= now) {
      const response = await fetch(issuer + '/cdn-cgi/access/certs', { redirect: 'error' });
      if (!response.ok) return false;
      const { keys } = await response.json();
      signingKeys = { issuer, keys, until: now + 300 };
    }
    const jwk = signingKeys.keys.find(k => k.kid === kid && k.kty === 'RSA');
    if (!jwk) return false;
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
    return await crypto.subtle.verify(algorithm, key, decode64(signature), utf8.encode(header + '.' + payload));
  } catch {
    return false;
  }
}

// DB마다 다른 키를 사용해 같은 IP인지 비교한다. 원문은 DB와 브라우저에 보내지 않는다.
const salts = new WeakMap();
async function networkId(db, ip) {
  if (!salts.has(db)) {
    const row = await db.prepare('SELECT ip_salt FROM game_settings WHERE id=1').first();
    if (!row?.ip_salt) throw new Error('Missing IP salt');
    salts.set(db, await crypto.subtle.importKey('raw', utf8.encode(row.ip_salt),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  }
  const mac = await crypto.subtle.sign('HMAC', salts.get(db), utf8.encode(ip));
  return Array.from(new Uint8Array(mac, 0, 10), n => n.toString(16).padStart(2, '0')).join('');
}

const WINDOW = 300;
async function activity(db, network, attempt) {
  const now = Math.floor(Date.now() / 1000);
  return db.prepare(`
    INSERT INTO ip_activity(network, window_start, last_seen, visits, attempts)
    VALUES (?1, ?2, ?2, ?3, ?4)
    ON CONFLICT(network) DO UPDATE SET
      visits = (CASE WHEN window_start <= ?5 THEN 0 ELSE visits END) + ?3,
      attempts = (CASE WHEN window_start <= ?5 THEN 0 ELSE attempts END) + ?4,
      failed = CASE WHEN window_start <= ?5 THEN 0 ELSE failed END,
      window_start = CASE WHEN window_start <= ?5 THEN ?2 ELSE window_start END,
      last_seen = ?2
    WHERE blocked = 0 AND (failed < 10 OR window_start <= ?5)
    RETURNING network
  `).bind(network, now, attempt ? 0 : 1, attempt ? 1 : 0, now - WINDOW).first();
}

async function start(db, body, network) {
  const { key, code } = body;
  // 한 요청만 코드를 사용할 수 있다. 다른 브라우저와 경쟁해도 같은 행을 두 번 소비하지 않는다.
  const row = await db.prepare(`
    UPDATE game_visits SET visit_key = ?, network = ?, visited_at = CURRENT_TIMESTAMP, result = 'pending'
    WHERE code = ? AND result = 'unused'
      AND NOT EXISTS (SELECT 1 FROM ip_activity WHERE network = ? AND blocked = 1)
    RETURNING visit_no
  `).bind(key, network, code, network).first();
  if (row) return reply(200, { visitNo: row.visit_no });
  // 응답 유실로 같은 요청을 다시 보낸 경우만 허용한다.
  const same = await db.prepare(`SELECT visit_no FROM game_visits v
    WHERE code = ? AND visit_key = ? AND result = 'pending'
    AND NOT EXISTS (SELECT 1 FROM game_visits WHERE retry_of = v.visit_no)`).bind(code, key).first();
  if (same) return reply(200, { visitNo: same.visit_no });
  await db.prepare('UPDATE ip_activity SET failed = failed + 1 WHERE network = ?').bind(network).run();
  return reply(409);
}

function validResult({ reason, round, elapsedMs }) {
  return ['clear', 'wrong', 'timeout'].includes(reason)
    && Number.isInteger(round) && round >= 1 && round <= 5
    && (reason !== 'clear' || round === 5)
    && Number.isInteger(elapsedMs) && elapsedMs >= 0 && elapsedMs <= round * 5000
    && (reason !== 'timeout' || elapsedMs >= 5000);
}

async function finish(db, { key, reason, round, elapsedMs }) {
  const row = await db.prepare(`
    UPDATE game_visits SET result = ?, round_no = ?, elapsed_ms = ?, finished_at = CURRENT_TIMESTAMP
    WHERE visit_key = ? AND result = 'pending'
      AND NOT EXISTS (SELECT 1 FROM game_visits child WHERE child.retry_of = game_visits.visit_no)
    RETURNING visit_no
  `).bind(reason, round, elapsedMs, key).first();
  if (row) return row;
  return db.prepare(`
    SELECT visit_no FROM game_visits
    WHERE visit_key = ? AND result = ? AND round_no = ? AND elapsed_ms = ?
  `).bind(key, reason, round, elapsedMs).first();
}

async function issue(db, { key, retryOf = null }) {
  if (typeof key !== 'string' || !keyPattern.test(key) || (retryOf !== null && !positive(retryOf))) return reply(400);
  for (let i = 0; i < 8; i++) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    const issued = await db.prepare(`
      INSERT INTO game_visits(code, issue_key, retry_of)
      SELECT ?1, ?2, ?3
      WHERE ?3 IS NULL OR EXISTS (
        SELECT 1 FROM game_visits WHERE visit_no = ?3 AND result IN ('wrong','timeout','pending')
      )
      ON CONFLICT DO NOTHING RETURNING visit_no, code
    `).bind(code, key, retryOf).first();
    if (issued) return reply(200, issued);
    const previous = await db.prepare('SELECT visit_no, code FROM game_visits WHERE issue_key = ?').bind(key).first();
    if (previous) return reply(200, previous);
    if (retryOf !== null) {
      const eligible = await db.prepare(`SELECT 1 FROM game_visits WHERE visit_no = ?1
        AND result IN ('wrong','timeout','pending')
        AND NOT EXISTS (SELECT 1 FROM game_visits WHERE retry_of = ?1)`).bind(retryOf).first();
      if (!eligible) return reply(409);
    }
  }
  return reply(503);
}

const pageSize = 10;
async function dashboard(db, { page = 1, query = '', filter = 'all' }) {
  const filters = {
    all: '1', unused: "v.result = 'unused'", pending: "v.result = 'pending' AND c.visit_no IS NULL",
    clear: "v.result = 'clear'", lost: "v.result IN ('wrong','timeout')",
    due: "v.result = 'clear' AND v.prize_at IS NULL", paid: 'v.prize_at IS NOT NULL',
    retry: 'v.retry_of IS NOT NULL'
  };
  if (!positive(page) || page > 1000000 || typeof query !== 'string' || query.length > 32
    || typeof filter !== 'string' || !Object.hasOwn(filters, filter)) return reply(400);
  const term = query.trim().toLowerCase();
  const args = term ? [term, term, term, term] : [];
  const selection = `FROM game_visits v LEFT JOIN game_visits c ON c.retry_of = v.visit_no
    WHERE ${filters[filter]}${term ? ` AND (CAST(v.visit_no AS TEXT) = ? OR instr(v.code, ?) > 0
      OR instr(v.network, ?) > 0 OR instr(datetime(v.issued_at, '+9 hours'), ?) > 0)` : ''}`;
  const now = Math.floor(Date.now() / 1000);
  const statements = [
    db.prepare(`SELECT count(*) AS total, count(v.finished_at) AS finished,
      count(*) FILTER (WHERE v.result='clear') AS cleared,
      count(*) FILTER (WHERE v.result IN ('wrong','timeout')) AS lost,
      count(v.prize_at) AS paid, count(*) FILTER (WHERE v.result='unused') AS unused
      FROM game_visits v`),
    db.prepare(`SELECT v.visit_no, v.code, v.issued_at, v.visited_at, v.result, v.round_no,
        v.elapsed_ms, v.finished_at, v.network, v.retry_of, v.prize_at, c.visit_no AS replaced_by
      ${selection} ORDER BY v.visit_no DESC LIMIT ? OFFSET ?`).bind(...args, pageSize, (page - 1) * pageSize),
    db.prepare(`SELECT network, visits, attempts, failed, blocked, last_seen, window_start
      FROM ip_activity WHERE blocked = 1 OR (blocked = 0 AND window_start > ? AND (visits >= 3 OR attempts >= 3))
      ORDER BY blocked DESC, last_seen DESC`).bind(now - WINDOW)
  ];
  if (term || filter !== 'all') {
    const count = db.prepare('SELECT count(*) AS n ' + selection);
    statements.push(args.length ? count.bind(...args) : count);
  }
  const [totals, rows, alerts, count] = await db.batch(statements);
  const stats = totals.results[0];
  return reply(200, { stats, rows: rows.results, alerts: alerts.results,
    total: count?.results[0].n ?? stats.total, pageSize });
}

async function admin(db, body) {
  switch (body.action) {
    case 'list': return dashboard(db, body);
    case 'issue': return issue(db, body);
    case 'prize': {
      if (!positive(body.no)) return reply(400);
      const row = await db.prepare(`UPDATE game_visits SET prize_at = CURRENT_TIMESTAMP
        WHERE visit_no = ? AND result = 'clear' AND prize_at IS NULL RETURNING visit_no`).bind(body.no).first();
      return reply(row ? 200 : 409);
    }
    case 'block': {
      if (typeof body.network !== 'string' || !/^[0-9a-f]{20}$/.test(body.network)
        || typeof body.blocked !== 'boolean') return reply(400);
      const row = await db.prepare(`UPDATE ip_activity SET blocked = ?, failed = 0
        WHERE network = ? RETURNING network`).bind(Number(body.blocked), body.network).first();
      return reply(row ? 200 : 404);
    }
    default: return reply(400);
  }
}

async function handle(request, env) {
  const url = new URL(request.url);
  const route = url.pathname;
  if (route === '/admin') {
    if (!await isOwner(request, env)) return reply(403);
    if (request.method === 'GET') {
      const html = await env.ASSETS.fetch(new URL('/', url).href);
      return new Response(html.body, { status: html.status, headers: {
        ...headers, 'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        'Referrer-Policy': 'no-referrer'
      } });
    }
  } else if (!['/api/visit', '/api/start', '/api/result'].includes(route)) return reply(404);

  if (request.method !== 'POST') return reply(405);
  if (request.headers.get('Origin') !== url.origin) return reply(403);
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply(415);
  if (Number(request.headers.get('Content-Length')) > 512) return reply(413);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(400);
  if (route === '/admin') return admin(env.DB, body);
  if (route !== '/api/visit' && (typeof body.key !== 'string' || !keyPattern.test(body.key))) return reply(400);
  if (route === '/api/result') {
    if (!validResult(body)) return reply(400);
    const row = await finish(env.DB, body);
    return row ? reply(200, { visitNo: row.visit_no }) : reply(409);
  }

  const attempt = route === '/api/start';
  if (attempt && (typeof body.code !== 'string' || !/^\d{6}$/.test(body.code))) return reply(400);
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip) return reply(503);
  const network = await networkId(env.DB, ip);
  if (!await activity(env.DB, network, attempt)) {
    const state = await env.DB.prepare('SELECT blocked FROM ip_activity WHERE network = ?').bind(network).first();
    return reply(state?.blocked ? 403 : 429);
  }
  return attempt ? start(env.DB, body, network) : reply(200);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch {
      return reply(503);
    }
  },
};
