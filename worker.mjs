const keyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function reply(status, data = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function validResult({ reason, round, elapsedMs }) {
  return ['clear', 'wrong', 'timeout'].includes(reason)
    && Number.isInteger(round) && round >= 1 && round <= 5
    && (reason !== 'clear' || round === 5)
    && Number.isInteger(elapsedMs) && elapsedMs >= 0 && elapsedMs <= round * 5000
    && (reason !== 'timeout' || elapsedMs >= 5000);
}

async function register(db, key) {
  // 재요청에서는 이미 발급한 번호를 사용한다.
  const row = await db.prepare(`
    INSERT INTO game_visits (visit_key)
    SELECT ?1 WHERE NOT EXISTS (SELECT 1 FROM game_visits WHERE visit_key = ?1)
    RETURNING visit_no
  `).bind(key).first();
  return row ?? await db.prepare(
    'SELECT visit_no FROM game_visits WHERE visit_key = ?'
  ).bind(key).first();
}

async function finish(db, { key, reason, round, elapsedMs }) {
  // 응답이 유실돼 다시 보내도 최초 결과와 기록 시각은 유지한다.
  const row = await db.prepare(`
    UPDATE game_visits
    SET result = ?, round_no = ?, elapsed_ms = ?, finished_at = CURRENT_TIMESTAMP
    WHERE visit_key = ? AND result = 'pending'
    RETURNING visit_no
  `).bind(reason, round, elapsedMs, key).first();
  if (row) return row;
  return db.prepare(`
    SELECT visit_no FROM game_visits
    WHERE visit_key = ? AND result = ? AND round_no = ? AND elapsed_ms = ?
  `).bind(key, reason, round, elapsedMs).first();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!['/api/visit', '/api/result'].includes(url.pathname)) return reply(404);
    if (request.method !== 'POST') return reply(405);
    if (request.headers.get('Origin') !== url.origin) return reply(403);
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply(415);
    if (Number(request.headers.get('Content-Length')) > 512) return reply(413);

    const body = await request.json().catch(() => null);
    if (typeof body?.key !== 'string' || !keyPattern.test(body.key)) return reply(400);
    const isResult = url.pathname === '/api/result';
    if (isResult && !validResult(body)) return reply(400);
    try {
      const row = isResult ? await finish(env.DB, body) : await register(env.DB, body.key);
      return row ? reply(200, { visitNo: row.visit_no }) : reply(409);
    } catch {
      return reply(503);
    }
  },
};
