const keyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const reply = (status, data = {}) => Response.json(data, { status, headers });
const positive = n => Number.isSafeInteger(n) && n > 0;
const utf8 = new TextEncoder();

const SESSION_SECONDS = 8 * 3600;
const cookieName = '__Host-booth';
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
const digest = value => crypto.subtle.digest('SHA-256', utf8.encode(value));

async function verifyKey(kind, key, stored) {
  if (typeof key !== 'string' || !/^[a-f0-9]{48}$/.test(key) || !/^[a-f0-9]{64}$/.test(stored)) return false;
  const hash = hex(new Uint8Array(await digest(kind + ':' + key)));
  return crypto.subtle.timingSafeEqual(utf8.encode(hash), utf8.encode(stored));
}

// 비밀번호를 교체하면 이전 쿠키로는 세션 행을 찾을 수 없다.
async function sessionHash(token, salt) {
  return hex(new Uint8Array(await digest(token + ':' + salt)));
}

function sessionResponse(token) {
  const cookie = cookieName + '=' + token + '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='
    + (token ? SESSION_SECONDS : 0);
  return Response.json({}, { headers: { ...headers, 'Set-Cookie': cookie } });
}

async function login(db, owner, network, body, now) {
  const { action, proof, setupKey } = body;
  if (typeof proof !== 'string' || !/^[0-9a-f]{64}$/.test(proof)) return reply(400);
  if ((action === 'setup') !== Boolean(owner.setup_key)) return reply(409);

  // 선착순 등록을 막기 위해 로컬에서 발급한 키를 한 번 사용한다.
  const hash = hex(new Uint8Array(await digest(proof)));
  const valid = action === 'setup'
    ? await verifyKey('setup', setupKey, owner.setup_key)
    : crypto.subtle.timingSafeEqual(utf8.encode(hash), utf8.encode(owner.password_hash));

  if (!valid) {
    const row = await db.prepare(`
      INSERT INTO admin_attempts(network, attempts, last_try) VALUES (?1, 1, ?2)
      ON CONFLICT(network) DO UPDATE SET attempts = attempts + 1, last_try = ?2
      WHERE attempts < 5 RETURNING attempts
    `).bind(network, now).first();
    return reply(!row || row.attempts >= 5 ? 403 : 401);
  }
  if (action === 'setup') {
    const created = await db.prepare(`
      UPDATE admin_owner SET password_hash = ?, setup_key = NULL
      WHERE id = 1 AND setup_key = ? AND password_hash IS NULL RETURNING id
    `).bind(hash, owner.setup_key).first();
    if (!created) return reply(409);
  }

  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const session = await sessionHash(token, owner.salt);
  const [insert] = await db.batch([
    db.prepare(`INSERT INTO admin_sessions(token_hash, expires_at)
      SELECT ?, ? FROM admin_owner WHERE id=1 AND salt=? AND password_hash=?
        AND NOT EXISTS (SELECT 1 FROM admin_attempts WHERE network=? AND attempts>=5)
      RETURNING expires_at`).bind(session, now + SESSION_SECONDS, owner.salt, hash, network),
    db.prepare('DELETE FROM admin_attempts WHERE network = ? AND attempts < 5').bind(network),
    db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').bind(now)
  ]);
  return insert.results.length ? sessionResponse(token) : reply(403);
}

// 로고 터치는 입력창만 연다. 복구 권한은 D1에 검증값을 등록한 일회용 키로 검증한다.
async function recover(db, network, owner, { recoveryKey, salt, proof }) {
  if (!owner.password_hash || typeof recoveryKey !== 'string' || !/^[a-f0-9]{48}$/.test(recoveryKey)
    || typeof salt !== 'string' || !/^[a-f0-9]{32}$/.test(salt) || salt === owner.salt
    || typeof proof !== 'string' || !/^[0-9a-f]{64}$/.test(proof)) return reply(400);
  const settings = await db.prepare('SELECT recovery_key FROM admission_settings WHERE id=1').first();
  if (!settings || !await verifyKey('recovery', recoveryKey, settings.recovery_key))
    return reply(403);
  const hash = hex(new Uint8Array(await digest(proof)));
  // 같은 키로 동시에 요청해도 한 번만 반영되도록 트랜잭션 안에서 다시 검사한다.
  const valid = 'EXISTS (SELECT 1 FROM admission_settings WHERE id=1 AND recovery_key=?)';
  const [changed] = await db.batch([
    db.prepare(`UPDATE admin_owner SET salt=?, password_hash=?, setup_key=NULL
      WHERE id=1 AND ${valid} RETURNING id`).bind(salt, hash, settings.recovery_key),
    db.prepare(`DELETE FROM admin_sessions WHERE ${valid}`).bind(settings.recovery_key),
    db.prepare(`DELETE FROM admin_attempts WHERE network=? AND ${valid}`).bind(network, settings.recovery_key),
    db.prepare(`UPDATE admission_settings SET recovery_key='used'
      WHERE id=1 AND recovery_key=?`).bind(settings.recovery_key)
  ]);
  return reply(changed.results.length ? 200 : 403);
}

async function handleAdmin(request, { DB }, body) {
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip) return reply(503);
  const now = Math.floor(Date.now() / 1000);
  const network = await networkId(DB, ip);
  const owner = await DB.prepare(`SELECT o.salt, o.setup_key, o.password_hash, a.attempts
    FROM admin_owner o LEFT JOIN admin_attempts a ON a.network=? WHERE o.id=1`).bind(network).first();
  if (!owner) return reply(503);
  if (body.action === 'recover') return recover(DB, network, owner, body);
  if (owner.attempts >= 5 && body.action !== 'logout') return reply(403);
  if (body.action === 'auth') return reply(200, { setup: !!owner.setup_key, salt: owner.salt });
  if (body.action === 'login' || body.action === 'setup') return login(DB, owner, network, body, now);
  const cookie = (request.headers.get('Cookie') || '').split(';')
    .map(s => s.trim()).find(s => s.startsWith(cookieName + '='));
  const token = cookie?.slice(cookieName.length + 1);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return reply(401);
  const hash = await sessionHash(token, owner.salt);
  if (body.action === 'logout') {
    await DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(hash).run();
    return sessionResponse('');
  }
  if (!owner.password_hash) return reply(401);
  const active = await DB.prepare('SELECT 1 FROM admin_sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(hash, now).first();
  return active ? admin(DB, body) : reply(401);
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
  return hex(new Uint8Array(mac, 0, 10));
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

// 발급과 만료 모두 D1의 UTC 시각을 사용한다. 결과 제출에는 입장 기한을 적용하지 않는다.
const codeLifetime = 300;
const cutoff = `datetime('now', '-${codeLifetime} seconds')`;
const usableCode = `v.issue_key GLOB 'v4:*' AND v.issued_at > ${cutoff}`;
const expiredCode = `v.result = 'unused' AND NOT (${usableCode})`;

const admission = 'admission_status CROSS JOIN admission_settings';
const admissionFor = game => game === 'runner' ? 'runner_admission' : admission;
const retryWindow = "(v.game='character' OR (v.runner_lost_at IS NULL AND v.visited_at > datetime('now','-120 seconds')))";
// 입장 시점의 표시용 분류만 보관한다. 원본 헤더나 임의의 모델 문자열은 저장하지 않는다.
function entryInfo(request, source) {
  const ua = (request.headers.get('User-Agent') || '').slice(0, 512);
  const model = ua.match(/\b(?:SM-[A-Z]\d{3}[A-Z0-9]{0,3}|Pixel \d{1,2}a?(?: Pro)?(?: XL)?)\b/i)?.[0];
  const device = /iPad|Macintosh.*Mobile/i.test(ua) ? 'iPad'
    : /iPod/i.test(ua) ? 'iPod'
    : /iPhone/i.test(ua) ? 'iPhone'
    : /Android/i.test(ua) ? model || 'Android'
    : /Windows NT/i.test(ua) ? 'Windows'
    : /Macintosh/i.test(ua) ? 'Mac'
    : /CrOS/i.test(ua) ? 'ChromeOS'
    : /Linux/i.test(ua) ? 'Linux' : null;
  const browser = /KAKAOTALK/i.test(ua) ? '카카오톡'
    : /Instagram/i.test(ua) ? 'Instagram'
    : /NAVER\(/i.test(ua) ? '네이버'
    : /SamsungBrowser\//i.test(ua) ? '삼성 인터넷'
    : /Edg(?:e|A|iOS)?\//i.test(ua) ? 'Edge'
    : /Firefox\/|FxiOS\//i.test(ua) ? 'Firefox'
    : /; wv\)/i.test(ua) ? '앱 내 브라우저'
    : /Chrome\/|CriOS\//i.test(ua) ? 'Chrome'
    : /Version\/.*Safari\//i.test(ua) ? 'Safari' : null;
  return [device, browser, source === 'lobby' ? '게임 선택' : source === 'external' ? '외부 링크' : null];
}

// 같은 SQL 안에서 번호를 정하고 입장을 기록한다. 날짜와 visited_at은 같은 DB 시각을 사용한다.
const nextDaily = game => `(SELECT coalesce(max(daily_no),0)+1 FROM game_visits
  WHERE game=${game} AND date(visited_at,'+9 hours')=date('now','+9 hours') AND daily_no IS NOT NULL)`;

function admitted(row, withCode = false) {
  return reply(200, { visitNo: row.visit_no, dailyNo: row.daily_no,
    ...(withCode ? { code: row.code.slice(-4) } : {}) });
}

async function start(db, body, network, info) {
  const { key, game } = body;
  // 기존 발급 내역과 같은 여섯 자리 저장 형식을 유지한다.
  const code = '00' + body.code;
  // 한 요청만 코드를 사용할 수 있다. 다른 브라우저와 경쟁해도 같은 행을 두 번 소비하지 않는다.
  const row = await db.prepare(`
    UPDATE game_visits SET visit_key = ?1, network = ?2, visited_at = CURRENT_TIMESTAMP, result = 'pending',
      device = ?5, browser = ?6, entry_source = ?7, daily_no = ${nextDaily('?4')},
      started_at = CASE WHEN game='runner' THEN CURRENT_TIMESTAMP END,
      last_seen = CASE WHEN game='character' THEN unixepoch('now') END
    WHERE code = ?3 AND game = ?4 AND issue_day >= date(${cutoff},'+9 hours')
      AND EXISTS (SELECT 1 FROM game_access WHERE game=?4 AND enabled=1)
      AND NOT EXISTS (SELECT 1 FROM game_visits WHERE visit_key=?1)
      AND issue_key GLOB 'v4:*' AND result = 'unused' AND issued_at > ${cutoff}
      AND NOT EXISTS (SELECT 1 FROM ip_activity WHERE network = ?2 AND blocked = 1)
    RETURNING visit_no, daily_no
  `).bind(key, network, code, game, ...info).first();
  if (row) return admitted(row);
  // 응답 유실로 같은 요청을 다시 보낸 경우만 허용한다.
  if (!(await db.prepare('SELECT enabled FROM game_access WHERE game=?').bind(game).first())?.enabled)
    return reply(423);
  const same = await db.prepare(`SELECT visit_no, daily_no, game, result, issued_at <= ${cutoff} AS expired,
      visit_key=?2 AND result='pending' AND ${retryWindow}
      AND NOT EXISTS (SELECT 1 FROM game_visits WHERE parent_no=v.visit_no) AS retry
    FROM game_visits v WHERE code=?1 AND issue_key GLOB 'v4:*'
    ORDER BY (game=?3) DESC, (visit_key IS ?2) DESC, issued_at DESC LIMIT 1`).bind(code, key, game).first();
  if (same?.game === game) {
    if (same.retry && (game==='runner' || !same.expired)) return admitted(same);
    if (same.expired && (same.result==='unused' || same.retry)) return reply(410);
  }
  await db.prepare('UPDATE ip_activity SET failed = failed + 1 WHERE network = ?').bind(network).run();
  return reply(409, { reason: !same ? 'invalid' : same.game !== game ? 'otherGame' : 'used' });
}

// 저장 응답에 현재 설정을 실어 결과 화면을 여는 즉시 한 번 더 조회하지 않게 한다.
const replayField = game => `(SELECT enabled AND replay FROM game_access WHERE game='${game}') AS replay`;

async function runnerLoss(db, key, record) {
  const row = await db.prepare(`UPDATE game_visits SET runner_lost_at=CURRENT_TIMESTAMP, runner_record=?
    WHERE game='runner' AND visit_key=? AND runner_lost_at IS NULL
    RETURNING visit_no, ${replayField('runner')}`).bind(record, key).first();
  if (row) return row;
  return db.prepare(`SELECT visit_no, ${replayField('runner')} FROM game_visits
    WHERE game='runner' AND visit_key=? AND runner_lost_at IS NOT NULL`).bind(key).first();
}

// 입장 시각은 코드 사용 집계에 남긴다. 이전 버전의 완료 기록만 입장 시각으로 집계한다.
const playStart = 'coalesce(v.started_at, CASE WHEN v.finished_at IS NOT NULL THEN v.visited_at END)';
// 오프라인 중에 누른 경우 서버 수신 시각에서 경과 초를 빼되 입장보다 앞서지 않게 한다.
const readyTime = "datetime(max(unixepoch(visited_at), unixepoch('now') - ?), 'unixepoch')";

async function ready(db, { key, readyAge = 0, round = 1 }) {
  return db.prepare(`
    UPDATE game_visits SET started_at = coalesce(started_at, ${readyTime}),
      live_round = max(coalesce(live_round, 1), ?), last_seen = unixepoch('now')
    WHERE game='character' AND visit_key = ? AND result = 'pending'
      AND NOT EXISTS (SELECT 1 FROM game_visits child WHERE child.parent_no = game_visits.visit_no)
    RETURNING visit_no
  `).bind(readyAge, round, key).first();
}

async function sessionStatus(db, { key, nextKey, peek = false }) {
  if (typeof peek !== 'boolean') return reply(400);
  const status = db.prepare(`SELECT a.enabled AND a.replay AS replay,
      a.enabled AND coalesce(v.code,v.inherited_code) IS NOT NULL AND v.result IN ('wrong','timeout') AND
      ((v.restart_until > unixepoch('now') AND c.visit_no IS NULL)
       OR (c.visit_key=? AND c.result='pending')) AS allowed
      FROM game_visits v JOIN game_access a ON a.game=v.game LEFT JOIN game_visits c ON c.parent_no=v.visit_no
      WHERE v.game='character' AND v.visit_key=?`).bind(nextKey ?? null, key);
  // 개별 승인만 확인할 때는 쓰기 문장 자체를 보내지 않는다.
  const row = peek ? await status.first() : (await db.batch([
    db.prepare(`UPDATE game_visits SET last_seen=unixepoch('now')
      WHERE game='character' AND visit_key=? AND (last_seen IS NULL OR last_seen <= unixepoch('now')-20)
        AND NOT EXISTS (SELECT 1 FROM game_visits c WHERE c.parent_no=game_visits.visit_no)`).bind(key),
    status
  ]))[1].results[0];
  return row ? reply(200, { allowed: row.allowed === 1, replay: row.replay === 1 }) : reply(404);
}

const questionTypes = ['match', 'picture', 'findByName', 'chooseName', 'pieces', 'sequence', 'missingName', 'missingPicture', 'text'];
const failedType = "CASE WHEN v.result IN ('wrong','timeout') THEN json_extract(v.question_types, '$[#-1]') END";

function validResult({ reason, round, elapsedMs, types }) {
  return ['clear', 'wrong', 'timeout'].includes(reason)
    && Number.isInteger(round) && round >= 1 && round <= 5
    && (types === undefined || (Array.isArray(types) && types.length === round
      && types.every(type => questionTypes.includes(type))))
    && (reason !== 'clear' || round === 5)
    && Number.isInteger(elapsedMs) && elapsedMs >= 0 && elapsedMs <= round * 5000
    && (reason !== 'timeout' || elapsedMs >= 5000);
}

async function finish(db, { key, reason, round, elapsedMs, types, readyAge }) {
  const history = types ? JSON.stringify(types) : null;
  // 글자 대체 판도 참여·상품 기록은 유지하되 순위를 매기거나 모수에 넣지 않는다.
  const ranked = reason === 'clear' && !types?.includes('text');
  // 화면에 표시하는 0.01초 단위로 동점 처리한다. 변경 전 클리어 기록에 이번 판을 더한다.
  const lowerMs = Math.round(elapsedMs / 10) * 10 - 5;
  const row = await db.prepare(`
    UPDATE game_visits SET result = ?, round_no = ?, elapsed_ms = ?, question_types = ?, finished_at = CURRENT_TIMESTAMP,
      started_at = coalesce(started_at, ${readyTime}), last_seen = unixepoch('now'),
      clear_standing = CASE WHEN ? = 1 THEN (
        SELECT json_object('rank', 1 + count(*) FILTER (WHERE elapsed_ms < ?),
                           'total', 1 + count(*))
        FROM game_visits WHERE result = 'clear'
          -- 이번 완료 직후 보관 한도를 넘겨 삭제되는 판은 순위에서도 제외한다.
          AND visit_no NOT IN (
            SELECT visit_no FROM game_visits WHERE game='character' AND finished_at IS NOT NULL
              AND (play_code,issue_day)=(SELECT play_code,issue_day FROM game_visits WHERE visit_key=?)
            ORDER BY visit_no DESC LIMIT -1 OFFSET 2
          )
          AND (question_types IS NULL OR instr(question_types, '"text"') = 0)
      ) END
    WHERE game='character' AND visit_key = ? AND result = 'pending'
      AND NOT EXISTS (SELECT 1 FROM game_visits child WHERE child.parent_no = game_visits.visit_no)
    RETURNING visit_no, clear_standing, ${replayField('character')}
  `).bind(reason, round, elapsedMs, history, readyAge ?? null, Number(ranked), lowerMs, key, key).first();
  if (row) return row;
  return db.prepare(`
    SELECT visit_no, clear_standing, ${replayField('character')} FROM game_visits
    WHERE game='character' AND visit_key = ? AND result = ? AND round_no = ? AND elapsed_ms = ? AND question_types IS ?
  `).bind(key, reason, round, elapsedMs, history).first();
}

// 게임별 한국 발급일 안에서 수동·자동 발급이 같은 조합을 쓴다.
// 자정 직전 발급한 미사용 코드는 원래의 5분이 끝날 때까지 겹치지 않게 한다.
function candidatesFor(count, attempt, gameParam) {
  const random = crypto.getRandomValues(new Uint32Array(count * 2 + 8));
  const candidates = new Set(Array.from(random, n => String(n % 10000).padStart(6, '0')));
  // 마지막에는 전체 범위를 확인해 코드 소진과 무작위 충돌을 구별한다.
  const source = attempt === 3 ? `(
    WITH RECURSIVE numbers(n) AS (
      SELECT 0 UNION ALL SELECT n + 1 FROM numbers WHERE n < 9999
    ) SELECT printf('%06d', n) AS value FROM numbers ORDER BY random()
  )` : 'json_each(?1)';
  const sql = `WITH available AS MATERIALIZED (
    SELECT j.value AS code FROM ${source} j
    WHERE NOT EXISTS (
      SELECT 1 FROM game_visits g WHERE g.code=j.value AND g.game=${gameParam}
        AND g.issue_day >= date(${cutoff},'+9 hours')
        AND (g.issue_day=date('now','+9 hours') OR (g.result='unused' AND g.issued_at > ${cutoff}))
    )
    LIMIT ?2
  )`;
  return { sql, values: JSON.stringify([...candidates]) };
}

// 발급된 code는 원래 행에만 둔다. 이전 재발급과 같은 요청의 재전송도 구분한다.
async function restartVisit(db, { key, restartFrom, game, sameCode }, network, info) {
  const runner=game==='runner';
  const parent=runner ? 'runner_from' : 'parent_no';
  const columns=runner ? 'runner_from, runner_code, started_at' : 'resumed_from, inherited_code, last_seen';
  const open="EXISTS (SELECT 1 FROM game_access WHERE game=v.game AND enabled=1)";
  const eligible=runner ? 'v.runner_lost_at IS NOT NULL' : sameCode
    ? "v.result IN ('clear','wrong','timeout')"
    : "v.result IN ('wrong','timeout') AND v.restart_until > unixepoch('now')";
  const row = await db.prepare(`
    INSERT INTO game_visits(issue_key, visit_key, network, visited_at, result, game,
      device, browser, entry_source, daily_no, source_day, ${columns})
    SELECT 'v4:restart:' || ?1, ?1, ?2, CURRENT_TIMESTAMP, 'pending', ?7,
      ?3, ?4, ?5, ${nextDaily('?7')}, v.issue_day, v.visit_no, v.play_code, ${runner?'CURRENT_TIMESTAMP':"unixepoch('now')"}
    FROM game_visits v WHERE v.visit_key=?6 AND v.game=?7 AND ${open}
      AND v.play_code IS NOT NULL AND ${eligible}
      AND NOT EXISTS (SELECT 1 FROM game_visits c WHERE c.${parent}=v.visit_no)
      AND NOT EXISTS (SELECT 1 FROM ip_activity WHERE network=?2 AND blocked=1)
    ON CONFLICT DO NOTHING RETURNING visit_no, daily_no, play_code AS code
  `).bind(key, network, ...info, restartFrom, game).first();
  if (row) return admitted(row, true);
  const same = await db.prepare(`
    SELECT v.visit_no, v.daily_no, v.play_code AS code
    FROM game_visits v JOIN game_visits p ON p.visit_no=v.${parent}
    WHERE p.visit_key=?1 AND v.visit_key=?2 AND v.issue_key='v4:restart:' || ?2
      AND v.game=?4 AND v.result='pending' AND ${retryWindow} AND ${open}
      AND NOT EXISTS (SELECT 1 FROM ip_activity WHERE network=?3 AND blocked=1)
  `).bind(restartFrom, key, network, game).first();
  return same ? admitted(same, true) : reply(409);
}

async function startWithCode(db, { key, game }, network, info) {
  const issueKey = 'v4:auto:' + key;
  const eligible = `SELECT 1 FROM ${admissionFor(game)} WHERE enabled=1 AND auto_code=1
    AND EXISTS (SELECT 1 FROM game_access WHERE game='${game}' AND enabled=1)`;
  for (let i = 0; i < 4; i++) {
    const { sql, values } = candidatesFor(1, i, '?6');
    const row = await db.prepare(`${sql}
      INSERT INTO game_visits(code, issue_key, visit_key, network, visited_at, result, game, device, browser, entry_source,
        started_at, last_seen, daily_no)
      SELECT code, ?3, ?4, ?5, CURRENT_TIMESTAMP, 'pending', ?6, ?7, ?8, ?9,
        CASE WHEN ?6='runner' THEN CURRENT_TIMESTAMP END,
        CASE WHEN ?6='character' THEN unixepoch('now') END, ${nextDaily('?6')}
      FROM available WHERE EXISTS (${eligible})
        AND NOT EXISTS (SELECT 1 FROM ip_activity WHERE network=?5 AND blocked=1)
        AND NOT EXISTS (SELECT 1 FROM game_visits WHERE visit_key=?4)
      ON CONFLICT DO NOTHING RETURNING visit_no, daily_no, code
    `).bind(values, 1, issueKey, key, network, game, ...info).first();
    if (row) return admitted(row, true);
    const same = await db.prepare(`SELECT v.visit_no, v.daily_no, v.code, v.issue_key=? AND v.game=? AND v.result='pending' AND ${retryWindow}
      AS matches FROM game_visits v WHERE v.visit_key=?
    `).bind(issueKey, game, key).first();
    if (same) return same.matches ? admitted(same, true) : reply(409);
    if (!await db.prepare(eligible).first()) {
      if (!(await db.prepare('SELECT enabled FROM game_access WHERE game=?').bind(game).first())?.enabled) return reply(423);
      return reply(428);
    }
  }
  return reply(507);
}

async function issue(db, { key, count = 1, retryOf, game }) {
  // 구버전의 일반 발급은 null을 보낸다. 이전 참여를 지정한 요청은 새 발급으로 처리하지 않는다.
  if (typeof key !== 'string' || !keyPattern.test(key) || !positive(count) || count > 10 || retryOf != null) return reply(400);

  key = 'v4:' + key;
  for (let i = 0; i < 4; i++) {
    const { sql, values } = candidatesFor(count, i, '?4');
    // 한 문장 안에서 기존 코드와 겹치지 않는 후보가 충분할 때만 전부 발급한다.
    // 첫 행은 기존 단건 키, 나머지는 같은 UUID에 코드 접미사를 붙여 재전송을 구분한다.
    const issued = await db.prepare(`${sql}
      INSERT INTO game_visits(game, code, issue_key)
      SELECT ?4, code, CASE WHEN row_number() OVER () = 1 THEN ?3 ELSE ?3 || ':' || code END
      FROM available
      WHERE (SELECT count(*) FROM available) = ?2
        AND NOT EXISTS (SELECT 1 FROM game_visits WHERE issue_key = ?3)
      RETURNING visit_no, code
    `).bind(values, count, key, game).all();
    let rows = issued.results;
    if (!rows.length) {
      const previous = await db.prepare(`SELECT visit_no, code, retry_of, game FROM game_visits
        WHERE issue_key GLOB ?`).bind(key + '*').all();
      rows = previous.results;
      if (rows.length && (rows.length !== count || rows[0].retry_of !== null || rows[0].game !== game)) return reply(409);
      if (!rows.length) continue;
    }
    const tickets = rows.map(({ visit_no, code }) => ({ visit_no, code: code.slice(-4) })).sort((a, b) => b.visit_no - a.visit_no);
    return reply(200, count === 1 ? tickets[0] : { tickets });
  }
  return reply(507);
}

const pageSize = 10;
const recent = "v.last_seen > unixepoch('now') - 60 AND c.visit_no IS NULL";
const accessFields = `(SELECT enabled FROM game_access WHERE game='character') AS character_open,
  (SELECT enabled FROM game_access WHERE game='runner') AS runner_open,
  (SELECT replay FROM game_access WHERE game='character') AS character_replay,
  (SELECT replay FROM game_access WHERE game='runner') AS runner_replay,
  (SELECT enabled AND auto_code FROM ${admission}) AS character_auto,
  (SELECT deadline FROM ${admission} WHERE auto_code=1) AS character_until,
  (SELECT enabled FROM runner_admission) AS runner_auto,
  (SELECT deadline FROM runner_admission) AS runner_until, unixepoch('now') AS clock`;

function withAccess({ character_open, runner_open, character_replay, runner_replay,
  character_auto, character_until, runner_auto, runner_until, clock, ...values }) {
  return { access: { character: !!character_open, runner: !!runner_open },
    replay: { character: !!character_replay, runner: !!runner_replay },
    automatic: {
      character: { autoCode: !!character_auto, directUntil: character_until },
      runner: { autoCode: !!runner_auto, directUntil: runner_until }
    }, clock, ...values };
}

function validDay(day) {
  return day === 'all' || day === 'today' || (typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day)
    && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day);
}

async function dashboard(db, { game, page = 1, query = '', filter = 'all', day = 'all', rowsOnly = false }) {
  const filters = {
    all: '1', unused: `v.result = 'unused' AND ${usableCode}`,
    expired: expiredCode,
    preparing: "v.result = 'pending' AND v.started_at IS NULL AND c.visit_no IS NULL",
    pending: "v.result = 'pending' AND v.started_at IS NOT NULL AND c.visit_no IS NULL",
    clear: "v.result = 'clear'", lost: game === 'runner' ? 'v.runner_lost_at IS NOT NULL' : "v.result IN ('wrong','timeout')",
    due: "v.result = 'clear' AND v.prize_at IS NULL", paid: 'v.prize_at IS NOT NULL',
    active: recent, auto: "v.issue_key GLOB 'v4:auto:*'"
  };
  for (const type of questionTypes) filters['lost:' + type] = `(${failedType}) = '${type}'`;
  if (typeof rowsOnly !== 'boolean' || !positive(page) || page > 1000000 || typeof query !== 'string' || query.length > 32
    || !validDay(day) || typeof filter !== 'string' || !Object.hasOwn(filters, filter)) return reply(400);
  const term = query.trim().toLowerCase();
  const parent=game==='runner' ? 'runner_from' : 'parent_no';
  const displayCode = "CASE WHEN v.issue_key GLOB 'v4:*' THEN substr(v.play_code, 3) ELSE v.code END";
  const exact = /^\d{4}$/.test(term);
  const args = term ? [exact ? '00' + term : term] : [];
  const search = exact ? " AND v.play_code=?1 AND v.issue_key GLOB 'v4:*'"
    : term ? ` AND (instr(${displayCode}, ?1) > 0 OR instr(datetime(v.issued_at, '+9 hours'), ?1) > 0
    OR instr(lower(v.device), ?1) > 0 OR instr(lower(v.browser), ?1) > 0 OR instr(v.entry_source, ?1) > 0)` : '';
  // 입장 전에는 발급일을 쓴다. 정렬 인덱스와 같은 식을 시간 범위로 비교한다.
  const date = day === 'today' ? "date('now','+9 hours')" : '?' + (args.length + 1);
  if (day !== 'all' && day !== 'today') args.push(day);
  const scope = day === 'all' ? '' : ` AND coalesce(v.visited_at,v.issued_at) >= datetime(${date},'-9 hours')
    AND coalesce(v.visited_at,v.issued_at) < datetime(${date},'+15 hours')`;
  // 과거에 교체되어 결과 제출이 막힌 판은 준비·진행 중으로 되돌리지 않는다.
  // 네 자리 검색에서는 정렬 순서로 모든 과거 판을 훑지 않고 해당 코드만 정렬한다.
  const selection = `FROM game_visits v ${exact ? 'INDEXED BY visit_history' : ''}
    LEFT JOIN game_visits c ON c.${parent} = v.visit_no
    LEFT JOIN game_visits p ON p.visit_no = v.${parent}
    WHERE v.game='${game}' AND ${filters[filter]}${search}${scope}`;
  const now = Math.floor(Date.now() / 1000);
  // 목록만 자동 갱신할 때는 한 행 더 읽어 다음 페이지 유무를 확인한다.
  const statements = [
    db.prepare(rowsOnly ? `SELECT ${accessFields}` : `SELECT count(*) AS total, count(${game === 'runner' ? 'v.runner_lost_at' : 'v.finished_at'}) AS finished,
      count(v.code) AS issued, count(*) FILTER (WHERE v.play_code IS NULL) AS direct, ${accessFields},
      ${game === 'runner' ? 'count(v.visited_at) AS admitted,' : ''}
      count(*) FILTER (WHERE v.result='clear') AS cleared,
      count(*) FILTER (WHERE ${filters.lost}) AS lost,
      count(v.prize_at) AS paid, count(*) FILTER (WHERE ${filters.unused}) AS unused
      FROM game_visits v WHERE game='${game}'`),
    db.prepare(`SELECT v.visit_no, v.daily_no, ${displayCode} AS code, CASE WHEN v.${parent} IS NULL THEN v.issued_at END AS issued_at, v.visited_at, v.round_no,
        ${playStart} AS started_at, ${failedType} AS failed_type,
        v.last_seen, v.live_round, (${recent}) AS active, (${filters.auto}) AS automatic,
        CASE WHEN v.issue_key GLOB 'v4:restart:*' THEN v.${parent} END AS restarted_from,
        p.daily_no AS previous_number, date(p.visited_at,'+9 hours') AS previous_day,
        c.visit_no AS next_visit, c.daily_no AS next_number, date(c.visited_at,'+9 hours') AS next_day,
        CASE WHEN c.visit_no IS NULL AND coalesce(v.code,v.inherited_code) IS NOT NULL AND v.restart_until > unixepoch('now') THEN v.restart_until END AS restart_until,
        CASE WHEN v.runner_lost_at IS NOT NULL THEN 'lost'
          WHEN v.game='runner' AND v.visited_at IS NOT NULL THEN 'admitted'
          WHEN ${filters.expired} THEN 'expired' WHEN ${filters.preparing} THEN 'preparing'
          WHEN v.result='pending' AND c.visit_no IS NOT NULL THEN 'closed' ELSE v.result END AS result,
        CASE WHEN v.result='unused' THEN datetime(v.issued_at, '+${codeLifetime} seconds') END AS expires_at,
        CASE WHEN ${filters.unused} THEN unixepoch(v.issued_at) + ${codeLifetime} - unixepoch('now') END AS seconds_left,
        v.elapsed_ms, v.finished_at, v.device, v.browser, v.entry_source, v.prize_at
      ${selection} ORDER BY coalesce(v.visited_at,v.issued_at) DESC, v.daily_no DESC, v.visit_no DESC
      LIMIT ? OFFSET ?`).bind(...args, rowsOnly ? pageSize + 1 : pageSize, (page - 1) * pageSize),
    db.prepare(`SELECT a.network, a.visits, a.attempts, a.failed, a.blocked, a.last_seen, a.window_start,
        v.visit_no, v.daily_no, v.visited_at, v.device, v.browser, v.game
      FROM ip_activity a LEFT JOIN game_visits v ON v.visit_no = (
        SELECT visit_no FROM game_visits WHERE network=a.network AND visited_at >= datetime(a.window_start,'unixepoch')
        ORDER BY visit_no DESC LIMIT 1)
      WHERE a.blocked = 1 OR (a.blocked = 0 AND a.window_start > ? AND (a.visits >= 3 OR a.attempts >= 3))
      ORDER BY a.blocked DESC, a.last_seen DESC`).bind(now - WINDOW)
  ];
  if (!rowsOnly && (scope || term || (filter !== 'all' && filter !== 'unused'))) {
    const count = db.prepare('SELECT count(*) AS n ' + selection);
    statements.push(args.length ? count.bind(...args) : count);
  }
  const [totals, rows, alerts, count] = await db.batch(statements);
  const { access, replay, automatic, direct, issued, clock, ...stats } = withAccess(totals.results[0]);
  const data = { game, access, replay, automatic, directEntry: automatic[game].autoCode, ...automatic[game], clock,
    rows: rows.results.slice(0, pageSize), alerts: alerts.results, pageSize };
  if (rowsOnly) return reply(200, { ...data, hasMore: rows.results.length > pageSize });
  return reply(200, { ...data, stats, directCount: direct, issuedCount: issued,
    total: count?.results[0].n ?? (filter === 'unused' ? stats.unused : stats.total) });
}

// 참여 날짜는 시작 시각, 코드 통계는 발급 시각이 기준이다. 둘 다 한국 시각으로 구분한다.
async function statistics(db, { game, day = 'today' }) {
  if (!validDay(day)) return reply(400);
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  if (day === 'today') day = today;

  function group(fields, suffix = '', codes = false, join = '') {
    const column = codes ? 'issued_at' : playStart;
    const scope = day === 'all' ? '' : `AND ${column} >= datetime(?1,'-9 hours')
      AND ${column} < datetime(?1,'+15 hours')`;
    const q = db.prepare(`SELECT ${fields} FROM game_visits v ${join}
      WHERE v.game='${game}' AND ${codes ? 'code' : playStart} IS NOT NULL ${scope} ${suffix}`);
    return day === 'all' ? q : q.bind(day);
  }
  const runner = game === 'runner';
  const summary = runner ? `count(runner_lost_at) AS finished` : `count(finished_at) AS finished,
      count(*) FILTER (WHERE result='clear') AS cleared,
      count(*) FILTER (WHERE result='wrong') AS wrong,
      count(*) FILTER (WHERE result='timeout') AS timeout,
      count(*) FILTER (WHERE result='pending' AND NOT EXISTS
        (SELECT 1 FROM game_visits r WHERE r.parent_no=v.visit_no)) AS pending,
      count(*) FILTER (WHERE result='clear' AND prize_at IS NULL) AS due,
      avg(elapsed_ms) FILTER (WHERE result='clear') AS average,
      min(elapsed_ms) FILTER (WHERE result='clear') AS fastest,
      max(elapsed_ms) FILTER (WHERE result='clear') AS slowest`;
  const queries = [
    group(`${accessFields}, count(*) AS started, count(*) FILTER (WHERE v.play_code IS NULL) AS direct, ${summary}`),
    group(`count(*) AS issued, count(visited_at) AS used,
      count(*) FILTER (WHERE ${expiredCode}) AS expired`, '', true),
    group(`strftime('%H',${playStart},'+9 hours') AS hour, count(*) AS n`, 'GROUP BY hour ORDER BY hour')
  ];
  if (!runner) queries.push(
    group(`round_no AS round, count(*) FILTER (WHERE result='wrong') AS wrong,
      count(*) FILTER (WHERE result='timeout') AS timeout`,
      "AND result IN ('wrong','timeout') GROUP BY round_no ORDER BY round_no"),
    // 마지막 문제에서만 탈락한다. 같은 판의 앞선 문제는 출제 횟수에만 더한다.
    group(`q.value AS type, count(*) AS shown,
      count(*) FILTER (WHERE q.key + 1 = round_no AND result='wrong') AS wrong,
      count(*) FILTER (WHERE q.key + 1 = round_no AND result='timeout') AS timeout`,
      'GROUP BY q.value ORDER BY shown DESC, q.value', false, 'JOIN json_each(v.question_types) q')
  );
  // 하루만 조회할 때는 이미 구한 시작 건수가 곧 그 날짜의 막대 값이다.
  if (day === 'all') queries.push(group(`date(${playStart}, '+9 hours') AS day, count(*) AS n`,
    'GROUP BY day ORDER BY day DESC'));
  const results = await db.batch(queries);
  const dates = day === 'all' ? results.pop().results : [];
  const [plays, codes, hours, rounds, types] = results;
  const { access, replay, automatic, clock, ...playStats } = withAccess(plays.results[0]);
  if (day !== 'all' && playStats.started) dates.push({ day, n: playStats.started });
  if (runner) Object.assign(playStats, { cleared:0, wrong:0, timeout:0, pending:0, due:0,
    average:null, fastest:null, slowest:null });
  return reply(200, { game, day, today, access, replay, automatic, clock, plays: playStats, codes: codes.results[0],
    rounds: rounds?.results ?? [], dates, hours: hours.results, types: types?.results ?? [] });
}

async function admin(db, body) {
  if (body.game === 'runner' && ['allowRestart','prize'].includes(body.action)) return reply(400);
  switch (body.action) {
    case 'access':
    case 'replay': {
      if (typeof body.enabled !== 'boolean' || body.confirmed !== true) return reply(400);
      const field = body.action === 'access' ? 'enabled' : 'replay';
      const row = await db.prepare(`UPDATE game_access SET ${field}=? WHERE game=? RETURNING game,${field} AS enabled`)
        .bind(Number(body.enabled), body.game).first();
      return row ? reply(200, { game: row.game, enabled: !!row.enabled }) : reply(503);
    }
    case 'list': return dashboard(db, body);
    case 'history': {
      if (!positive(body.no)) return reply(400);
      const {results} = await db.prepare(`
        SELECT daily_no, visited_at, round_no, elapsed_ms, prize_at,
          CASE WHEN runner_lost_at IS NOT NULL THEN 'lost' ELSE result END AS result, runner_record
        FROM game_visits WHERE game=?1 AND (play_code,issue_day)=(
          SELECT play_code,issue_day FROM game_visits WHERE game=?1 AND visit_no=?2 AND visited_at IS NOT NULL
        ) AND (finished_at IS NOT NULL OR runner_lost_at IS NOT NULL)
        ORDER BY visit_no DESC LIMIT 3`).bind(body.game,body.no).all();
      return reply(200,{rows:results.map(({runner_record,...row})=>({...row,run:runner_record && JSON.parse(runner_record)}))});
    }
    case 'statistics': return statistics(db, body);
    case 'allowRestart': {
      if (!positive(body.no) || body.confirmed !== true) return reply(400);
      const row = await db.prepare(`UPDATE game_visits SET restart_until=unixepoch('now')+300
        WHERE game='character' AND visit_no=? AND result IN ('wrong','timeout')
          AND coalesce(code,inherited_code) IS NOT NULL AND coalesce(restart_until,0) <= unixepoch('now')
          AND NOT EXISTS (SELECT 1 FROM game_visits c WHERE c.parent_no=game_visits.visit_no)
        RETURNING visit_no`).bind(body.no).first();
      return reply(row ? 200 : 409);
    }
    case 'directEntry': {
      const minutes = body.minutes === undefined ? 0 : body.minutes;
      // 구버전의 미발급 모드 요청은 허용하지 않는다. 끌 때만 autoCode 생략이 가능하다.
      if ((body.autoCode ?? false) !== body.enabled) return reply(400);
      if (![0, 10, 30, 60].includes(minutes) || (!body.enabled && minutes)) return reply(400);
      if (typeof body.enabled !== 'boolean' || (body.enabled && body.confirmed !== true)) return reply(400);
      if (body.game === 'runner') {
        const row = await db.prepare(`UPDATE runner_auto_code SET enabled=?1,
          ends_at=CASE WHEN ?2>0 THEN unixepoch('now')+?2 END WHERE id=1
          RETURNING enabled, ends_at, unixepoch('now') AS clock`).bind(Number(body.enabled), minutes * 60).first();
        return row ? reply(200, { directEntry: !!row.enabled, autoCode: !!row.enabled,
          directUntil: row.ends_at, clock: row.clock }) : reply(503);
      }
      const [, , status] = await db.batch([
        db.prepare('UPDATE admission_settings SET direct_entry=?, auto_code=? WHERE id=1')
          .bind(Number(body.enabled && !minutes), Number(body.enabled)),
        db.prepare(`UPDATE admission_timer SET ends_at=CASE WHEN ?1=0 THEN 0 ELSE unixepoch('now')+?1 END
          WHERE id=1`).bind(minutes * 60),
        db.prepare(`SELECT enabled, auto_code, deadline, unixepoch('now') AS clock FROM ${admission}`)
      ]);
      const row = status.results[0];
      return row ? reply(200, { directEntry: row.enabled === 1, autoCode: !!(row.enabled && row.auto_code),
        directUntil: row.deadline, clock: row.clock }) : reply(503);
    }
    case 'issue': return issue(db, body);
    case 'prize': {
      if (!positive(body.no)) return reply(400);
      const row = await db.prepare(`UPDATE game_visits SET prize_at = CURRENT_TIMESTAMP
        WHERE game='character' AND visit_no = ? AND result = 'clear' AND prize_at IS NULL RETURNING visit_no`).bind(body.no).first();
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

const pages = { character: '/find/', runner: '/runner/' };
async function gamePage(env, url, game) {
  // 기존 판과 결과는 DB 장애나 신규 입장 중지 중에도 이 HTML에서 복원한다.
  const html = await env.ASSETS.fetch(new URL(game ? pages[game] : '/', url).href);
  if (!html.ok) return html;
  const access = { character: 'unknown', runner: 'unknown' };
  try {
    const query = game
      ? env.DB.prepare('SELECT game, enabled FROM game_access WHERE game=?').bind(game)
      : env.DB.prepare('SELECT game, enabled FROM game_access');
    for (const row of (await query.all()).results) {
      if (Object.hasOwn(access, row.game)) access[row.game] = row.enabled ? 'open' : 'closed';
    }
  } catch {}
  const flags = game ? `data-access="${access[game]}"`
    : `data-character="${access.character}" data-runner="${access.runner}"`;
  return new Response((await html.text()).replace('<html lang="ko">', `<html lang="ko" ${flags}>`),
    { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
}

async function handle(request, env) {
  const url = new URL(request.url);
  const route = url.pathname;
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (route === '/api/replay') {
      const game = url.searchParams.get('game');
      if (!Object.hasOwn(pages, game)) return reply(400);
      const row = await env.DB.prepare('SELECT enabled, replay FROM game_access WHERE game=?').bind(game).first();
      return reply(200, { enabled: !!(row?.enabled && row.replay) });
    }
    if (['/', '/index', '/index.html'].includes(route)) return gamePage(env, url);
    for (const [game, path] of Object.entries(pages)) {
      if (route === path.slice(0, -1)) return Response.redirect(new URL(path + url.search, url), 308);
      if ([path, path+'index', path+'index.html'].includes(route)) return gamePage(env, url, game);
    }
  }
  if (route === '/admin') {
    if (request.method === 'GET') {
      const html = await env.ASSETS.fetch(new URL(pages.character, url).href);
      return new Response(html.body, { status: html.status, headers: {
        ...headers, 'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        'Referrer-Policy': 'no-referrer'
      } });
    }
  } else if (!['/api/visit', '/api/start', '/api/ready', '/api/result', '/api/session'].includes(route)) return reply(404);

  if (request.method !== 'POST') return reply(405);
  if (request.headers.get('Origin') !== url.origin) return reply(403);
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply(415);
  if (Number(request.headers.get('Content-Length')) > 512) return reply(413);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(400);
  // 기존 캐릭터 클라이언트는 game을 보내지 않는다. 설정 변경에는 명시적인 대상이 필요하다.
  if (body.game === undefined && !['access','replay'].includes(body.action)) body.game = 'character';
  if (!['character', 'runner'].includes(body.game)) return reply(400);
  if (route === '/admin') return handleAdmin(request, env, body);
  if (route !== '/api/visit' && (typeof body.key !== 'string' || !keyPattern.test(body.key))) return reply(400);
  if (body.game === 'runner') {
    if (route === '/api/result' && body.reason === 'lost') {
      const r=body.run;
      if (Object.keys(body).length!==(r===undefined?3:4)) return reply(400);
      if (r!==undefined && (!r || Object.keys(r).length!==5 ||
          ![r.distance,r.ms,r.stars,r.fevers,r.combo].every(n=>Number.isSafeInteger(n)&&n>=0))) return reply(400);
      const row = await runnerLoss(env.DB, body.key, r ? JSON.stringify(r) : null);
      return row ? reply(200, { visitNo: row.visit_no, replay: !!row.replay }) : reply(409);
    }
    if (route !== '/api/start' || (body.restartFrom !== undefined && body.sameCode!==true) ||
        (body.direct !== undefined && (body.direct !== true || body.code !== undefined))) return reply(400);
  }
  if (body.readyAge !== undefined && (!Number.isSafeInteger(body.readyAge) || body.readyAge < 0)) return reply(400);
  if (route === '/api/ready') {
    if (body.round !== undefined && (!positive(body.round) || body.round > 5)) return reply(400);
    const row = await ready(env.DB, body);
    return row ? reply(200, { visitNo: row.visit_no }) : reply(409);
  }
  if (route === '/api/session') {
    if (body.nextKey !== undefined && (typeof body.nextKey !== 'string' || !keyPattern.test(body.nextKey))) return reply(400);
    return sessionStatus(env.DB, body);
  }
  if (route === '/api/result') {
    if (!validResult(body)) return reply(400);
    const row = await finish(env.DB, body);
    if (!row) return reply(409);
    const standing = row.clear_standing && !body.types?.includes('text') ? JSON.parse(row.clear_standing) : undefined;
    return reply(200, { visitNo: row.visit_no, standing, replay: !!row.replay });
  }

  const attempt = route === '/api/start';
  const direct = attempt && body.direct === true && body.code === undefined;
  const restart = attempt && body.restartFrom !== undefined;
  if (body.sameCode !== undefined && (!restart || body.sameCode!==true || body.replay!==undefined)) return reply(400);
  if (restart && (typeof body.restartFrom !== 'string' || !keyPattern.test(body.restartFrom)
    || body.restartFrom === body.key || body.code !== undefined || body.direct !== undefined)) return reply(400);
  if (attempt && !direct && !restart && (typeof body.code !== 'string' || !/^\d{4}$/.test(body.code))) return reply(400);
  const gate = await env.DB.prepare('SELECT enabled, replay FROM game_access WHERE game=?').bind(body.game).first();
  if (!gate?.enabled || (body.replay && !gate.replay)) return reply(423);
  let mode;
  if (direct) {
    // 자동 발급 직후 응답을 잃은 탭은 허용 시간이 지나도 이미 입장한 판을 찾을 수 있다.
    mode = await env.DB.prepare(`SELECT enabled, auto_code, v.visit_no, v.daily_no, v.code
      FROM ${admissionFor(body.game)} LEFT JOIN game_visits v
        ON v.visit_key=? AND v.game=? AND v.issue_key GLOB 'v4:auto:*' AND v.result='pending'
        AND ${retryWindow}`).bind(body.key, body.game).first();
    if (!mode?.visit_no && (mode?.enabled !== 1 || mode.auto_code !== 1)) return reply(428);
  }
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip) return reply(503);
  const network = await networkId(env.DB, ip);
  if (!await activity(env.DB, network, attempt)) {
    const state = await env.DB.prepare('SELECT blocked FROM ip_activity WHERE network = ?').bind(network).first();
    return reply(state?.blocked ? 403 : 429);
  }
  if (mode?.visit_no) return admitted(mode, true);
  if (!attempt) return reply(200);
  const info = entryInfo(request, body.source);
  if (restart) return restartVisit(env.DB, body, network, info);
  if (direct) return startWithCode(env.DB, body, network, info);
  return start(env.DB, body, network, info);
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
