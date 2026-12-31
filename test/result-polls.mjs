import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// 결과 저장 직후부터 실제 화면의 타이머를 진행한다. 통신 지연은 0으로 둔다.
export async function resultPolls(reason) {
  const runner = reason === 'lost';
  const html = readFileSync(new URL(runner ? '../runner/index.html' : '../find/index.html', import.meta.url), 'utf8');
  const timers = new Map(), calls = [];
  let now = 0;
  const env = {
    Date: { now: () => now },
    setTimeout: (fn, delay) => { timers.set(fn, now + delay); return fn; },
    clearTimeout: fn => timers.delete(fn),
    document: { hidden: false },
    access: 'open', closed: false, mode: 'result', action: {},
    fetch: async path => {
      calls.push({ path, at: now });
      return { ok: true, json: async () => ({ enabled: false }) };
    },
    GAME_CONFIG: { recordVisits: true }, restart: {},
    displayedResult: { visitKey: 'demo', visitNo: 1, reason },
    stopSync() {}, showResultStatus() {}, readResult() {}, showRestart() {},
    postData: async (path, { peek }) => {
      calls.push({ path, at: now, peek });
      return { allowed: false, replay: false };
    }
  };
  const section = (from, to) => html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from)));
  const source = runner
    ? section('let replayTimer', 'function screen(') + '\nreplay(Promise.resolve(false))'
    : section('function completeSync', 'async function recordResult') +
      section('let sessionTimer', 'function resumeSession') + '\ncompleteSync(displayedResult, false)';
  await runInNewContext(source, env);
  // 즉시 실행한 비동기 조회가 다음 타이머를 등록할 때까지 기다린다.
  await new Promise(resolve => setImmediate(resolve));
  while (timers.size) {
    const [[fn, due]] = timers;
    if (due > 300000 || calls.length > 100) throw Error('결과 조회 타이머 범위 초과');
    timers.delete(fn);
    now = due;
    await fn();
  }
  return calls;
}
