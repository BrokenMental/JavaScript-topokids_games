import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../runner/index.html', import.meta.url), 'utf8');
const engine = html.match(/<script id="runner-engine">([\s\S]*?)<\/script>/)[1];
const createRace = runInNewContext(engine + '; createRace');
const config = runInNewContext('(' + html.match(/runner: (\{[^}]+\})/)[1] + ')');
const dt = 1 / 120;

function advance(race, frames) {
  for (let i = 0; i < frames; i++) race.step(dt);
}

test('첫 장애물 충돌과 낭떠러지 추락은 각각 판을 끝낸다', () => {
  for (const [start, reason] of [[0, 'low'], [44, 'fall'], [82, 'rush']]) {
    const race = createRace(config, 100);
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
    const race = createRace(config, 100);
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
  const race = createRace(config, 100);
  race.distance = 65;
  race.jump();
  advance(race, 90);
  assert.equal(race.reason, 'tower');
});

test('열 번째 별로 가속하고 벽과 낭떠러지를 통과한 뒤 안전하게 돌아온다', () => {
  const race = createRace(config, 300);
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
  assert.equal(race.used, 0);
  advance(race, 400);
  assert.ok(race.distance > 116);
  advance(race, 100);
  assert.equal(race.fever, 0);
  assert.ok(race.hazards.find(h => h.at === 127).safe);
  assert.equal(race.reason, '');
  advance(race, 300);
  assert.equal(race.reason, 'tower');
});

// 장애물 중심에 도달하기 약 0.4초 전 점프. 높은 벽과 넓은 틈에서는 먼저 뛰고 정점 부근에서 다시 뛴다.
function runCourse(goal, settings, offset) {
  const race = createRace(settings, goal);
  let next = 0, second;
  for (let frame = 0; frame < 15000 && !race.reason; frame++) {
    const hazard = race.hazards[next];
    if (!race.fever && hazard) {
      const speed = Math.min(settings.maxSpeed, settings.speed + race.distance * settings.acceleration);
      const double = ['tower', 'wide'].includes(hazard.kind);
      if (hazard.safe) next++;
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
  assert.equal(race.distance, goal);
  return race;
}

test('모든 목표 거리에 도달하고 300m에서 피버가 두 번 발생한다', () => {
  for (let goal = config.minGoal; goal <= config.maxGoal; goal += config.goalStep) {
    const race = runCourse(goal, config, 0);
    if (goal === 300) assert.equal(Math.floor(race.total / config.stars), 2);
  }
});

test('점프를 0.1초 앞당기거나 늦춰도 피버 유무와 관계없이 완주할 수 있다', () => {
  for (const offset of [-.10, 0, .10]) {
    const boosted = runCourse(1000, config, offset);
    const normal = runCourse(1000, { ...config, stars: Infinity }, offset);
    assert.ok(boosted.time < normal.time);
  }
});
