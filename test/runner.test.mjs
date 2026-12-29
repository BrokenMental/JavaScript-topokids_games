import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../runner/index.html', import.meta.url), 'utf8');
const engine = html.match(/<script id="runner-engine">([\s\S]*?)<\/script>/)[1];
const { createRace, feverLook, runningTip } = runInNewContext(engine + '; ({createRace, feverLook, runningTip})');
const config = runInNewContext('(' + html.match(/runner: (\{[^}]+\})/)[1] + ')');
const dt = 1 / 120;

function advance(race, frames) {
  for (let i = 0; i < frames; i++) race.step(dt);
}

test('100m부터 피버를 포함한 달리기 도움말이 멈춘다', () => {
  const tip = (d, fever = false) => runningTip(d, fever, config.doubleAt);
  for (const d of [0, 28, 43, 60, 82]) assert.ok(tip(d));
  assert.match(tip(99, true), /피버/);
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

test('열 번째 별로 가속하고 벽과 낭떠러지를 통과한 뒤 안전하게 돌아온다', () => {
  const race = createRace(config);
  race.distance = 60;
  race.charge = 8;
  race.stars.push({ at: 60, y: 1 }, { at: 62, y: 1 });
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
  assert.ok(race.hazards.find(h => h.at === 127).safe);
  assert.equal(race.reason, '');
  advance(race, 300);
  assert.equal(race.reason, 'tower');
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
function runCourse(settings, offset) {
  const race = createRace(settings);
  let next = 0, second;
  for (let frame = 0; frame < 15000 && !race.reason; frame++) {
    const hazard = race.hazards[next];
    if (!race.fever && hazard) {
      const speed = Math.min(settings.maxSpeed, settings.speed + race.distance * settings.acceleration);
      const double = ['tower', 'wide'].includes(hazard.kind);
      if (hazard.safe || hazard.kind === 'sky') next++;
      else if (hazard.at - race.distance <= speed * ((double ? .67 : .40) + offset)) {
        race.jump();
        if (double) second = frame + 43;
        next++;
      }
    }
    if (frame === second) race.jump();
    race.step(dt);
  }
  assert.equal(race.reason, 'clear', '실패 지점 ' + race.distance);
  assert.equal(race.distance, 1000);
  return race;
}

test('매 200m 경계에서 캐릭터를 교체하고 결승선에서는 마지막 친구를 유지한다', () => {
  const race = createRace(config);
  const order = ['쵸리', '꾸리', '방울이', '그리미', '두루뭉'];
  for (let i = 0; i < order.length; i++) {
    race.distance = i*200;
    assert.equal(config.characters[race.leg], order[i]);
    race.distance += 199.99;
    assert.equal(config.characters[race.leg], order[i]);
    assert.equal(race.reason, '');
    race.fever = 1;
    race.step(dt);
    assert.equal(config.characters[race.leg], order[Math.min(i+1, 4)]);
    assert.equal(race.reason, i === 4 ? 'clear' : '');
    assert.ok(race.fever > 0);
  }
  assert.equal(race.distance, 1000);
});

test('거리 기준은 1,000m로 고정하고 교체 중에도 점프를 유지한다', () => {
  const race = createRace(config);
  assert.equal(race.goal, 1000);
  race.distance = 199.99;
  race.jump();
  race.step(dt);
  assert.equal(race.leg, 1);
  assert.equal(race.used, 1);
  assert.ok(race.y > 0 && race.vy > 0);
  race.distance = 999.99;
  race.step(dt);
  assert.equal(race.reason, 'clear');
  assert.equal(race.leg, 4);
});

test('점프를 0.1초 앞당기거나 늦춰도 피버 유무와 관계없이 완주할 수 있다', () => {
  for (const offset of [-.10, 0, .10]) {
    const boosted = runCourse(config, offset);
    const normal = runCourse({ ...config, stars: Infinity }, offset);
    assert.ok(boosted.time < normal.time);
  }
});
