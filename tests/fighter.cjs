'use strict';
// Real-time fighter sim (docs/design/chaos-engine.md section 6.4): pure, integer, deterministic.
const test = require('node:test'), assert = require('node:assert/strict');
const src = require('node:fs').readFileSync(require.resolve('../app/core/fighter.js'), 'utf8');
const CM = {};
new Function('CM', src)(CM);
const {FIGHT, KEY, init, step} = CM.fighter;
const gameSrc = require('node:fs').readFileSync(require.resolve('../game.js'), 'utf8');
const {duelRound} = new Function(gameSrc + ';return {duelRound}')();

test('Solo fighter reacts to a delayed visible pose and ignores same-tick opponent input', () => {
  for (const [difficulty, delay] of [['normal', 14], ['easy', 26]]) {
    const a = init(6, 6), b = init(6, 6);
    const chooseA = CM.fighter.computerInput(0, () => .65, difficulty);
    const chooseB = CM.fighter.computerInput(0, () => .65, difficulty);
    for (const s of [a, b]) { s.f[0].x = 430; s.f[1].x = 570; }
    b.f[1].act = 'special';
    for (let t = 0; t < delay; t++) {
      a.t = b.t = t;
      a.f[1].prev = KEY.A | KEY.B;
      assert.equal(chooseA(a), 0);
      assert.equal(chooseB(b), 0);
    }
    a.t = b.t = delay;
    a.f[1].act = 'special'; b.f[1].act = 'idle';
    assert.equal(chooseA(a), KEY.A);
    assert.equal(chooseB(b), KEY.D);
    assert.equal(chooseB(b), KEY.D, 'hit stop repeats the commitment');
  }
});

test('Easy starts both attacks later and leaves longer recovery as either fighter', () => {
  for (const index of [0, 1]) for (const [kind, roll] of [['strike', .65], ['special', .4]]) {
    const timings = ['normal', 'easy'].map(difficulty => {
      const state = init(100, 100), starts = [];
      const choose = CM.fighter.computerInput(index, () => roll, difficulty);
      while (state.t < 260) {
        state.f[0].x = 430;
        state.f[1].x = 570;
        const inputs = [0, 0], before = state.t;
        inputs[index] = choose(state);
        step(state, inputs);
        if (state.t !== before && state.f[index].act === kind && state.f[index].at === 0) starts.push(state.t);
      }
      assert.ok(starts.length >= 3, `${difficulty} ${kind} as fighter ${index}`);
      return starts;
    });
    const [normal, easy] = timings;
    assert.deepEqual([normal[0], easy[0]], [15, 27]);
    const {start, active, rec} = FIGHT[kind];
    assert.ok(easy.slice(1).every((tick, i) => tick - easy[i] >= start + active + rec + 18));
    assert.ok(easy[1] - easy[0] > normal[1] - normal[0]);
  }
});

test('Solo fighter closes distance, guards briefly and leaves gaps as either fighter', () => {
  for (const index of [0, 1]) {
    const s = init(12, 12), actions = [];
    let seed = 1;
    const choose = CM.fighter.computerInput(index, () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32));
    for (let i = 0; i < 420 && !s.over; i++) {
      const input = [0, 0];
      input[index] = choose(s);
      actions.push(input[index]);
      step(s, input);
    }
    assert.ok(actions.includes(index === 0 ? KEY.R : KEY.L));
    for (const k of [KEY.D, KEY.A, KEY.B, 0]) assert.ok(actions.includes(k), String(k));
    assert.ok(s.f[1 - index].hp < s.f[1 - index].max);
    assert.ok(actions.join(',').includes(`${KEY.D},0`), 'guard is released');
  }
});

// Both commit once from close range (Guard is held): the stage acts out one pick round.
function exchange(a, b, hp = [15, 15]) {
  const s = init(hp[0], hp[1]);
  s.f[0].x = 430; s.f[1].x = 570;
  const key = p => p === 1 ? KEY.D : p === 0 ? KEY.A : KEY.B;
  for (let t = 0; t < 70 && !s.over; t++) step(s, [a, b].map(p => (p === 1 || t === 0) ? key(p) : 0));
  return s;
}
const run = (s, ticks, inputs) => { for (let t = 0; t < ticks && !s.over; t++) step(s, typeof inputs === 'function' ? inputs(t, s) : inputs); return s; };

test('every pick pairing acted out from close range gives the section 6.3 table', () => {
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
    const s = exchange(a, b), want = duelRound({h: [15, 15], max: [15, 15], round: 1}, a, b).hit;
    assert.deepEqual([15 - s.f[0].hp, 15 - s.f[1].hp], want, `${a} vs ${b}`);
  }
});
test('start: health, positions, facing; inputs are bitmasks', () => {
  const s = init(7, 15);
  assert.deepEqual(s.f.map(f => [f.hp, f.max, f.x, f.dir]), [[7, 7, 330, 1], [15, 15, 670, -1]]);
  assert.deepEqual(KEY, {L: 1, R: 2, U: 4, D: 8, A: 16, B: 32});
  assert.equal(FIGHT.TIME, 1800);
});
test('Strike into Guard chips 1; Special into Guard is parried (user takes 2, stunned)', () => {
  let s = exchange(0, 1); assert.deepEqual([s.f[0].hp, s.f[1].hp], [15, 14]);
  assert.ok(s.ev !== undefined);
  s = exchange(2, 1); assert.deepEqual([s.f[0].hp, s.f[1].hp], [13, 15]);
});
test('armour: a Strike lands on a Special in wind-up without stopping it', () => {
  const s = init(15, 15); s.f[0].x = 430; s.f[1].x = 570;
  step(s, [KEY.B, 0]);
  let t = 0;
  while (s.f[0].act === 'special' && s.f[0].at < 3) { step(s, [0, 0]); t++; }
  step(s, [0, KEY.A]);
  run(s, 12, [0, 0]);
  assert.equal(s.f[0].hp, 13, 'the Strike landed');
  assert.equal(s.f[0].act, 'special', 'the Special goes on');
  run(s, 30, [0, 0]);
  assert.equal(s.f[1].hp, 11, 'the Special landed 4');
});
test('a guard only blocks on the ground; a guarding fighter cannot walk', () => {
  const s = init(15, 15); s.f[0].x = 430; s.f[1].x = 570;
  run(s, 5, [0, KEY.D | KEY.R]);
  assert.equal(s.f[1].x, 570); assert.equal(s.f[1].act, 'guard');
});
test('pieces always face the opponent when free on the ground (walking back is a backstep)', () => {
  const s = init(9, 12);
  run(s, 20, [KEY.L, 0]);
  assert.equal(s.f[0].dir, 1); assert.ok(s.f[0].x < 330);
  s.f[0].x = 800; run(s, 1, [0, 0]);
  assert.deepEqual([s.f[0].dir, s.f[1].dir], [-1, 1]);
});
test('bodies never overlap when level and fighters stay on the stage', () => {
  const s = init(9, 9);
  run(s, 400, t => [t % 90 < 60 ? KEY.R : KEY.L, t % 70 < 50 ? KEY.L : KEY.R]);
  for (let t = 0; t < 600 && !s.over; t++) {
    step(s, [[KEY.R, KEY.L, KEY.U | KEY.R, 0][t % 4], [KEY.L, KEY.U | KEY.L, KEY.R, KEY.L][(t >> 2) % 4]]);
    for (const f of s.f) assert.ok(f.x >= FIGHT.BODY && f.x <= FIGHT.W - FIGHT.BODY, `x ${f.x}`);
    if (Math.abs(s.f[0].y - s.f[1].y) < 90) assert.ok(Math.abs(s.f[0].x - s.f[1].x) >= 2 * FIGHT.BODY, `gap at ${t}`);
  }
});
test('a jump leaves the ground and lands about 0.6 s later', () => {
  const s = init(9, 9);
  step(s, [KEY.U, 0]);
  assert.ok(s.f[0].y > 0);
  let t = 1; while (s.f[0].y > 0 && t < 100) { step(s, [0, 0]); t++; }
  assert.ok(t >= 30 && t <= 45, `air time ${t}`);
});
test('K.O.: the defender at 0 loses; a double K.O. is defended', () => {
  let s = exchange(2, 0, [9, 4]); assert.equal(s.over, 'capture won'); assert.equal(s.end, 'ko');
  s = exchange(0, 2, [4, 9]); assert.equal(s.over, 'defended'); assert.equal(s.end, 'ko');
  s = exchange(2, 2, [3, 3]); assert.equal(s.over, 'defended', 'double knockout'); assert.deepEqual([s.f[0].act, s.f[1].act], ['ko', 'ko']);
});
test('time: a strictly higher share wins, an equal share is defended', () => {
  let s = run(init(9, 12), 2000, [0, 0]);
  assert.deepEqual([s.over, s.end, s.t], ['defended', 'time', FIGHT.TIME]);
  s = init(9, 12); s.f[1].hp = 11; run(s, 2000, [0, 0]);
  assert.equal(s.over, 'capture won', '9/9 > 11/12');
  s = init(9, 12); s.f[0].hp = 8; s.f[1].hp = 11; run(s, 2000, [0, 0]);
  assert.equal(s.over, 'defended', '8/9 < 11/12');
});
test('after the end the state no longer changes', () => {
  const s = exchange(2, 0, [9, 4]), copy = JSON.stringify(s.f);
  run(s, 50, [KEY.R, KEY.A]);
  assert.equal(JSON.stringify(s.f), copy);
});
test('the same inputs give the same fight; random fights always end', () => {
  const fight = seed => { let r = seed; const rnd = () => (r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const k = [KEY.L, KEY.R, KEY.U, KEY.D, KEY.A, KEY.B, 0]; const s = init(9, 12);
    for (let n = 0; n < 4000 && !s.over; n++) step(s, [k[rnd() * 7 | 0], k[rnd() * 7 | 0]]);
    return s; };
  for (let seed = 1; seed < 40; seed++) {
    const a = fight(seed), b = fight(seed);
    assert.deepEqual(JSON.stringify(a.f), JSON.stringify(b.f));
    assert.ok(a.over === 'capture won' || a.over === 'defended');
    assert.ok(a.f.every(f => Number.isInteger(f.x) && Number.isInteger(f.y) && Number.isInteger(f.hp)));
  }
});

test('cornered: bodies never overlap at a wall', () => {
  for (const dir of [KEY.L, KEY.R]) {
    const s = init(7, 7);
    for (let t = 0; t < 400; t++) step(s, [dir, dir]);
    const gap = Math.abs(s.f[0].x - s.f[1].x);
    assert.ok(gap >= 2 * FIGHT.BODY, `gap ${gap} after both walk ${dir === KEY.L ? 'left' : 'right'}`);
    assert.ok(s.f.every(f => f.x >= FIGHT.BODY && f.x <= FIGHT.W - FIGHT.BODY), 'on stage');
  }
});
