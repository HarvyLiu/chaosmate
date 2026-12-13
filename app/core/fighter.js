'use strict';
// CM.fighter: the real-time Trial by Combat sim (docs/design/chaos-engine.md section 6.4). Pure, integer,
// fixed-step at 60 ticks a second, deterministic: the same inputs give the same fight. No DOM, no clock.
// Client only: Pass & Play and Solo fight live. Online duels are secret picks (engine duelRound), and their rounds are
// acted out on the same stage with this sim, while the engine's numbers decide.
//   init(maxA, maxB) -> state {t, stop, over, end, f: [attacker, defender], ev}
//   step(state, [inputA, inputB]) -> state (mutated). Inputs are KEY bitmasks. state.ev lists this tick's events:
//     {k: 'hit'|'smash'|'block'|'parry'|'armour', i: fighter that took damage, n} and {k: 'jump'|'land', i}.
//   over: null | 'capture won' | 'defended'; end: null | 'ko' | 'time'. A double K.O. and an equal share are defended.
// Matchups follow the picks: Guard takes 1 from a Strike; a Special shrugs off a Strike in its wind-up and active
// ticks (armour) and lands 4; Guard parries a Special (its user takes 2 and is stunned). Fighters face each other.
(function () {
  const FIGHT = Object.freeze({W: 1000, BODY: 46, WALK: 7, JUMP: 19, GRAV: 1, TIME: 30 * 60, STOP: 5, START: [330, 670],
    strike: Object.freeze({start: 6, active: 4, rec: 12, reach: 110, dmg: 2, chip: 1, stun: 16, push: 40}),
    special: Object.freeze({start: 22, active: 10, rec: 26, reach: 120, lunge: 9, dmg: 4, parried: 2, pstun: 44, stun: 24, push: 80})});
  const KEY = Object.freeze({L: 1, R: 2, U: 4, D: 8, A: 16, B: 32});
  const fighter = (x, max, dir) => ({x, y: 0, vy: 0, vx: 0, dir, hp: max, max, act: 'idle', at: 0, hit: false, prev: 0});
  function init(maxA, maxB) {
    return {t: 0, stop: 0, over: null, end: null, f: [fighter(FIGHT.START[0], maxA, 1), fighter(FIGHT.START[1], maxB, -1)], ev: []};
  }
  const clamp = f => { f.x = Math.max(FIGHT.BODY, Math.min(FIGHT.W - FIGHT.BODY, f.x)); };
  function act(s, f, i, o, inp) {
    const press = inp & ~f.prev, ground = f.y === 0 && f.vy === 0;
    f.prev = inp;
    if (f.act === 'stun') { if (--f.at <= 0) f.act = 'idle'; }
    else if (f.act === 'strike' || f.act === 'special') {
      const m = FIGHT[f.act];
      f.at++;
      if (f.act === 'special' && f.at >= m.start && f.at < m.start + m.active) f.x += m.lunge * f.dir;
      if (f.at >= m.start + m.active + m.rec) f.act = ground ? 'idle' : 'jump';
    } else if (!ground) {
      if (press & KEY.A) { f.act = 'strike'; f.at = 0; f.hit = false; }
    } else if (press & KEY.B) { f.act = 'special'; f.at = 0; f.hit = false; }
    else if (press & KEY.A) { f.act = 'strike'; f.at = 0; f.hit = false; }
    else if (press & KEY.U) {
      f.act = 'jump'; f.vy = FIGHT.JUMP; f.vx = inp & KEY.L ? -FIGHT.WALK : inp & KEY.R ? FIGHT.WALK : 0;
      s.ev.push({k: 'jump', i});
    } else if (inp & KEY.D) f.act = 'guard';
    else if (inp & (KEY.L | KEY.R)) { f.act = 'walk'; f.x += inp & KEY.L ? -FIGHT.WALK : FIGHT.WALK; }
    else f.act = 'idle';
    if (f.y > 0 || f.vy > 0) {
      f.y += f.vy; f.vy -= FIGHT.GRAV; f.x += f.vx;
      if (f.y <= 0) { f.y = 0; f.vy = 0; f.vx = 0; if (f.act === 'jump') f.act = 'idle'; s.ev.push({k: 'land', i}); }
    }
  }
  function step(s, inputs) {
    s.ev = [];
    if (s.over) return s;
    if (s.stop > 0) { s.stop--; return s; }
    s.t++;
    s.f.forEach((f, i) => act(s, f, i, s.f[1 - i], (inputs && inputs[i]) | 0));
    const [a, b] = s.f;
    // Level bodies never overlap; the stage edges hold.
    if (Math.abs(a.y - b.y) < 90) {
      const gap = Math.abs(a.x - b.x), need = 2 * FIGHT.BODY;
      if (gap < need) {
        const d = Math.ceil((need - gap) / 2), l = a.x <= b.x ? a : b, r = l === a ? b : a;
        l.x -= d; r.x += d; clamp(l); clamp(r);
        // Against a wall the cornered fighter cannot give way, so the other takes the whole push.
        if (r.x - l.x < need) { if (l.x === FIGHT.BODY) r.x = l.x + need; else l.x = r.x - need; }
      }
    }
    s.f.forEach(clamp);
    // Each fighter on the ground and free turns to face the other (walking back is a backstep).
    for (const [f, o] of [[a, b], [b, a]]) {
      if (f.y === 0 && (f.act === 'idle' || f.act === 'walk' || f.act === 'guard') && o.x !== f.x) f.dir = o.x > f.x ? 1 : -1;
    }
    // Hits: both are found before either applies, so a trade lands together.
    const hits = [];
    s.f.forEach((f, i) => {
      if ((f.act !== 'strike' && f.act !== 'special') || f.hit) return;
      const m = FIGHT[f.act];
      if (f.at < m.start || f.at >= m.start + m.active) return;
      const o = s.f[1 - i], dx = (o.x - f.x) * f.dir;
      if (dx > 0 && dx <= m.reach + FIGHT.BODY && Math.abs(f.y - o.y) < 110) { f.hit = true; hits.push([i, f.act]); }
    });
    const was = s.f.map(f => ({act: f.act, at: f.at, y: f.y, dir: f.dir}));
    for (const [i, kind] of hits) {
      const f = s.f[i], o = s.f[1 - i], w = was[1 - i];
      const guarding = w.act === 'guard' && w.y === 0 && w.dir === -f.dir;
      const armoured = w.act === 'special' && w.at < FIGHT.special.start + FIGHT.special.active;
      if (guarding && kind === 'strike') { o.hp -= FIGHT.strike.chip; o.x += 18 * f.dir; s.ev.push({k: 'block', i: 1 - i, n: FIGHT.strike.chip}); }
      else if (guarding && kind === 'special') {
        f.hp -= FIGHT.special.parried; f.act = 'stun'; f.at = FIGHT.special.pstun; f.x -= 30 * f.dir;
        s.ev.push({k: 'parry', i, n: FIGHT.special.parried});
      } else if (armoured && kind === 'strike') { o.hp -= FIGHT.strike.dmg; s.ev.push({k: 'armour', i: 1 - i, n: FIGHT.strike.dmg}); }
      else {
        const m = FIGHT[kind];
        o.hp -= m.dmg; o.act = 'stun'; o.at = m.stun; o.x += m.push * f.dir;
        s.ev.push({k: kind === 'special' ? 'smash' : 'hit', i: 1 - i, n: m.dmg});
      }
    }
    if (hits.length) s.stop = FIGHT.STOP;
    s.f.forEach(clamp);
    if (a.hp <= 0 || b.hp <= 0) { s.over = a.hp <= 0 ? 'defended' : 'capture won'; s.end = 'ko'; }
    else if (s.t >= FIGHT.TIME) { s.over = a.hp * b.max > b.hp * a.max ? 'capture won' : 'defended'; s.end = 'time'; }
    if (s.over) for (const f of s.f) if (f.hp <= 0 || (s.end === 'time' && f === (s.over === 'defended' ? a : b))) f.act = 'ko';
    return s;
  }
  // Solo reads an older visible pose: 14 ticks on Normal and 26 ticks on Easy.
  // Attacks are single presses. Walking, guarding and their gaps are short commitments.
  function computerInput(index, random = Math.random, difficulty = 'normal') {
    const easy = difficulty === 'easy';
    const delay = easy ? 26 : 14, poses = new Array(delay);
    let sensedTick = -1, until = delay, recoverUntil = 0, input = 0;
    return ({t, f}) => {
      if (t === sensedTick) return input; // hit stop repeats the scene without a new observation
      sensedTick = t;
      const me = f[index], other = f[1 - index], slot = t % delay;
      const seen = poses[slot];
      poses[slot] = {x: other.x, y: other.y, dir: other.dir, act: other.act, at: other.at, hp: other.hp, max: other.max};
      if (!seen || t < until) return input;
      if (t < recoverUntil) { input = 0; return input; }

      const dx = seen.x - me.x, gap = Math.abs(dx), walk = dx < 0 ? KEY.L : KEY.R;
      const reach = FIGHT.strike.reach + FIGHT.BODY;
      const canStrike = me.y === 0 && ['idle', 'guard', 'walk'].includes(me.act);
      const ahead = me.hp * seen.max > seen.hp * me.max;
      const roll = random();
      const guarded = input === KEY.D;
      input = 0;
      until = t + 6 + Math.floor(roll * 5);
      if (!canStrike || guarded) return input;
      if (gap > reach + 35) input = walk;
      else if (seen.y > 110 || (seen.act === 'special' && seen.at < 15 && seen.dir * dx < 0) || roll < (ahead ? .27 : .23)) input = KEY.D;
      else if (roll < .48) input = KEY.B;
      else if (gap > reach) input = walk;
      else if (roll < .85) input = KEY.A;
      if (easy && (input === KEY.A || input === KEY.B)) {
        const {start, active, rec} = input === KEY.A ? FIGHT.strike : FIGHT.special;
        recoverUntil = t + start + active + rec + 18;
      }
      return input;
    };
  }
  CM.fighter = {FIGHT, KEY, init, step, computerInput};
})();
