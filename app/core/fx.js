'use strict';
// CM.fx (M3 stage 3, docs/review/fx-plan.md, mockup docs/review/fx-mockup.html): visuals and sound for
// moves, card casts by rarity, card effects, worlds, laws, duels and the end of a game. It listens on the
// bus, never changes game state and never delays settle(). Visuals are WAAPI transform/opacity on two
// overlays: .fx inside the board (square effects) and .fx-table over the table (worlds, bars, cards in flight).
// Reduced motion: fades only, no transform keyframes, no board-wide wave, rim glow, sweep or jolt.
// Look: Wild (user, 2026-12-11): the board jolts on Mythic/Legendary casts, worlds, duel wins and mate.
// Privacy: an extra draw always flies as a card back; duel picks are silent; every effect hangs on a public event.
// Off under automation (navigator.webdriver) unless CM.fx.enable(true); localStorage['cm.fx'] = 'on'|'off' overrides.
// CM.fx.clear() removes everything; it runs on 'cover' (the curtain is up), 'quit' and 'start'.
(function () {
  const MAX = 48;                // live fx elements at most; past it new ones are skipped
  const LAND = 200;              // the piece glide (CM.motion.flip, dur.slide) before square effects land
  let forced = null;
  try { const v = localStorage.getItem('cm.fx'); if (v === 'on' || v === 'off') forced = v === 'on'; } catch {}
  const enabled = () => forced !== null ? forced : !navigator.webdriver;
  const reduced = () => CM.motion.reduced();
  const live = new Set(), timers = new Set(), played = [];
  const RANGED = new Set(['burn', 'shot', 'scorch']);
  const CARD_STATUS = {tin: 'shield', cloak: 'taunt', blunder: 'gun', potion: 'charm', plague: 'sick'}; // game.js CARD_STATUS plus Love Potion
  let lawKey = '';

  // ---------- helpers ----------
  const rootVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const ms = (name, fallback) => parseFloat(rootVar(name, '')) || fallback;
  const RARITY = ['--rarity-normal', '--rarity-rare', '--rarity-epic', '--rarity-mythic', '--rarity-legendary', '--rarity-chaos', '--rarity-jester'];
  const colour = rank => rootVar(RARITY[rank] || RARITY[0], '#8fbf7f');
  const ease = () => rootVar('--fx-ease', 'cubic-bezier(0.2, 0.7, 0.2, 1)');
  const board = () => document.querySelector('[data-board]');
  const table = () => document.querySelector('[data-table]');
  function later(fn, delay) {
    const t = setTimeout(() => { timers.delete(t); fn(); }, delay);
    timers.add(t);
  }
  function boardLayer() {
    const b = board();
    if (!b || !b.offsetWidth) return null;
    let l = b.querySelector(':scope > .fx');
    if (!l) { l = document.createElement('div'); l.className = 'fx'; l.setAttribute('aria-hidden', 'true'); b.append(l); }
    return l;
  }
  function tableLayer() {
    let l = document.querySelector('body > .fx-table');
    if (!l) { l = document.createElement('div'); l.className = 'fx-table'; l.setAttribute('aria-hidden', 'true'); document.body.append(l); }
    return l;
  }
  function el(cls, style, parent) {
    if (!parent || live.size >= MAX) return null;
    const e = document.createElement('div');
    e.className = cls;
    for (const [k, v] of Object.entries(style || {})) { if (k.startsWith('--')) e.style.setProperty(k, v); else e.style[k] = v; }
    parent.append(e);
    live.add(e);
    return e;
  }
  function run(e, frames, o) {
    if (!e) return null;
    const a = e.animate(frames, Object.assign({fill: 'both', easing: ease()}, o));
    const done = () => { live.delete(e); e.remove(); };
    a.finished.then(done, done);
    return a;
  }
  const fade = (peak, dur, delay) => [[{opacity: 0}, {opacity: peak, offset: .3}, {opacity: 0}], {duration: dur, delay: delay || 0}];
  // A square's box in board-layer pixels.
  function sq(i) {
    const b = board(), s = b && b.querySelector(`[data-sq="${i}"]`);
    if (!s) return null;
    const br = b.getBoundingClientRect(), r = s.getBoundingClientRect();
    return {x: r.left - br.left, y: r.top - br.top, w: r.width, h: r.height, cx: r.left - br.left + r.width / 2, cy: r.top - br.top + r.height / 2};
  }
  const box = (r, inset) => ({left: r.x + inset * r.w + 'px', top: r.y + inset * r.h + 'px', width: r.w * (1 - 2 * inset) + 'px', height: r.h * (1 - 2 * inset) + 'px'});
  function visible(node) { if (!node) return null; const r = node.getBoundingClientRect(); return r.width && r.height ? r : null; }

  // ---------- board effects ----------
  function ring(i, c, o) {
    o = o || {};
    const r = sq(i), L = boardLayer();
    if (!r || !L) return;
    const e = el('fx-ring', Object.assign(box(r, .05), {'--c': c}), L), dur = o.dur || ms('--fx-ring', 520);
    if (reduced()) return run(e, ...fade(.9, dur, o.delay));
    run(e, [{opacity: 1, transform: 'scale(.35)'}, {opacity: .9, offset: .45}, {opacity: 0, transform: `scale(${o.scale || 1.45})`}], {duration: dur, delay: o.delay || 0});
  }
  function diamond(i, c) {
    const r = sq(i), L = boardLayer();
    if (!r || !L) return;
    const e = el('fx-diamond', Object.assign(box(r, .33), {'--c': c}), L);
    if (reduced()) return run(e, [{opacity: 0, transform: 'rotate(45deg)'}, {opacity: 1, transform: 'rotate(45deg)', offset: .3}, {opacity: 0, transform: 'rotate(45deg)'}], {duration: 400});
    run(e, [{opacity: 0, transform: 'rotate(45deg) scale(.2)'}, {opacity: 1, transform: 'rotate(45deg) scale(1.1)', offset: .35}, {opacity: 0, transform: 'rotate(45deg) scale(.6)'}], {duration: 420});
  }
  function trail(a, b, c) {
    const A = sq(a), B = sq(b), L = boardLayer();
    if (!A || !B || !L) return;
    const dx = B.cx - A.cx, dy = B.cy - A.cy, len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx) * 180 / Math.PI, d = ms('--fx-trail', 420);
    const rot = `rotate(${ang}deg)`;
    const t = el('fx-trail', {left: A.cx + 'px', top: A.cy + 'px', width: len + 'px', '--c': c}, L);
    if (reduced()) { run(t, [{opacity: 0, transform: rot}, {opacity: .9, transform: rot, offset: .3}, {opacity: 0, transform: rot}], {duration: d + 200}); return; }
    run(t, [{opacity: .95, transform: `${rot} scaleX(0)`}, {opacity: .95, transform: `${rot} scaleX(1)`, offset: .55}, {opacity: 0, transform: `${rot} scaleX(1)`}], {duration: d + 220});
    const m = el('fx-comet', {left: A.cx + 'px', top: A.cy + 'px', '--c': c}, L);
    run(m, [{opacity: 1, transform: 'translate(0, 0) scale(.6)'}, {opacity: 1, transform: `translate(${dx}px, ${dy}px) scale(1.1)`, offset: .8},
      {opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(1.6)`}], {duration: d});
  }
  function glow(c, dur) {
    if (reduced()) return;
    const e = el('fx-glow', {'--c': c}, boardLayer());
    run(e, [{opacity: 0}, {opacity: .85, offset: .3}, {opacity: 0}], {duration: dur || ms('--fx-pulse', 700)});
  }
  function wave(i, c, dur) {
    const r = sq(i), L = boardLayer();
    if (reduced() || !r || !L) return;
    const s = r.w * 8.4, e = el('fx-wave', {left: r.cx - s / 2 + 'px', top: r.cy - s / 2 + 'px', width: s + 'px', height: s + 'px', '--c': c}, L);
    run(e, [{opacity: .8, transform: 'scale(.05)'}, {opacity: 0, transform: 'scale(1)'}], {duration: dur || ms('--fx-pulse', 700)});
  }
  function shards(i, white, n) {
    const r = sq(i), L = boardLayer();
    if (!r || !L) return;
    const c = white ? '#fff5d9' : '#1b2420', edge = white ? '#4c4636' : '#0b2019';
    if (reduced()) { run(el('fx-veil', Object.assign(box(r, 0), {'--c': c}), L), ...fade(.5, 360)); return; }
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2 + Math.random() * .5, dist = (.6 + Math.random() * .6) * r.w;
      const e = el('fx-shard', {left: r.cx + 'px', top: r.cy + 'px', '--c': c, '--e': edge}, L);
      run(e, [{opacity: 1, transform: 'translate(0, 0) rotate(45deg) scale(1.1)'},
        {opacity: 0, transform: `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist + 8}px) rotate(${200 + Math.random() * 160}deg) scale(.5)`}],
      {duration: ms('--fx-burst', 460) + Math.random() * 120, easing: 'cubic-bezier(0.1, 0.6, 0.3, 1)'});
    }
  }
  function jolt(strength) {
    const b = board();
    if (reduced() || !b) return;
    const s = strength || 5;
    b.animate([{transform: 'none'}, {transform: `translate(${s}px, ${-s / 2}px)`}, {transform: `translate(${-s}px, ${s / 3}px)`},
      {transform: `translate(${s / 2}px, 0)`}, {transform: 'none'}], {duration: 240, easing: 'linear', id: 'cm-fx-jolt'});
  }
  function beam(i) {
    const r = sq(i), L = boardLayer();
    if (!r || !L) return;
    const top = Math.max(0, r.y - r.h * 3);
    const e = el('fx-beam', {left: r.x + r.w * .16 + 'px', width: r.w * .68 + 'px', top: top + 'px', height: r.y + r.h - top + 'px'}, L);
    if (reduced()) return run(e, ...fade(.7, 600));
    run(e, [{opacity: .9, transform: 'scaleY(0)'}, {opacity: .8, transform: 'scaleY(1)', offset: .5}, {opacity: 0, transform: 'scaleY(1)'}], {duration: 650});
  }
  function puff(i) {
    const r = sq(i), L = boardLayer();
    if (!r || !L) return;
    if (reduced()) { run(el('fx-veil', Object.assign(box(r, 0), {'--c': '#9aa39a'}), L), ...fade(.6, 500)); return; }
    for (let k = 0; k < 6; k++) {
      const e = el('fx-puff', {left: r.cx + (k - 2.5) * r.w * .13 + 'px', top: r.cy + r.h * .25 + 'px'}, L);
      run(e, [{opacity: .75, transform: 'translate(0, 0) scale(.5)'}, {opacity: 0, transform: `translate(${(k - 2.5) * 6}px, ${-40 - k * 6}px) scale(1.6)`}], {duration: 600 + k * 40, delay: k * 25});
    }
  }
  function hatch(i, open) {
    const r = sq(i), L = boardLayer();
    if (!r || !L) return;
    const e = el('fx-hatch', box(r, .1), L);
    if (reduced()) return run(e, ...fade(.8, 380));
    run(e, open ? [{opacity: .95, transform: 'scale(1)'}, {opacity: 0, transform: 'scale(.1)'}]
      : [{opacity: 0, transform: 'scale(.1)'}, {opacity: .95, transform: 'scale(1)', offset: .6}, {opacity: 0, transform: 'scale(1)'}], {duration: 380});
  }
  function dim() {
    const e = el('fx-veil fx-veil--dim', {}, boardLayer());
    run(e, [{opacity: 0}, {opacity: 1, offset: .25}, {opacity: 1, offset: .7}, {opacity: 0}], {duration: 1600});
  }
  // A board shake (Wild) with its own keyframes in px; reduced motion has none.
  function shake(points, delay, dur) {
    const b = board();
    if (reduced() || !b) return;
    b.animate(points.map(([x, y]) => ({transform: `translate(${x}px, ${y}px)`})), {duration: dur, delay, easing: 'linear', id: 'cm-fx-jolt'});
  }

  // ---------- VFX v2 (docs/review/vfx-v2-mockup.html, the user's approved mockup, 2026-12-12) ----------
  // A port of the mockup's scene kit. A scene draws into a square layer that is a size container (.fx, or the
  // world banner stage): positions are % of the layer ([x, y]) or a square index, sizes % of its width, offsets cqw,
  // colours token names. Every element is removed when its animations end. Reduced motion keeps only the opacity of
  // each keyframe, so nothing moves.
  const tok = k => `var(--${k})`;
  const turn = a => `rotate(${a}deg)`;
  const shift = (x, y) => `translate(${x}cqw, ${y}cqw)`;
  // The Trial by Combat plate's layers and four chessmen as <symbol>s, built once from the game's own art.
  function artLib() {
    if (document.getElementById('fx-art-lib')) return;
    const NS = 'http://www.w3.org/2000/svg', lib = document.createElementNS(NS, 'svg');
    lib.id = 'fx-art-lib';
    lib.setAttribute('aria-hidden', 'true');
    lib.setAttribute('width', '0'); lib.setAttribute('height', '0');
    lib.style.position = 'absolute';
    const t = document.createElement('template');
    const sym = (name, vb, markup) => lib.insertAdjacentHTML('beforeend', `<symbol id="fx-art-${name}" viewBox="${vb}" stroke-linejoin="round" stroke-linecap="round">${markup}</symbol>`);
    if (typeof cardFace === 'function') {
      t.innerHTML = cardFace('duel');
      const svg = t.content.querySelector('svg'), parts = svg ? [...svg.children].slice(2) : [];
      const layer = (name, a, b) => sym(name, '0 0 160 104', parts.slice(a, b).map(e => e.outerHTML).join(''));
      layer('guard', 0, 3); layer('left', 3, 4); layer('right', 4, 5); layer('flash', 5);
    }
    if (typeof chessman === 'function') for (const p of ['K', 'k', 'P', 'n']) {
      t.innerHTML = chessman(p);
      const svg = t.content.querySelector('svg');
      if (svg) sym(p, '0 0 64 60', svg.innerHTML);
    }
    document.body.append(lib);
  }
  function scene(layer, o) {
    o = o || {};
    const red = reduced(), soft = !!o.soft, anims = [];
    const W = layer.clientWidth || 1, H = layer.clientHeight || 1;
    const pt = p => { if (Array.isArray(p)) return p; const r = sq(p); return r ? [r.cx / W * 100, r.cy / H * 100] : null; };
    // owner: the element removed once all its animations (its own and its parts') have ended.
    function animate(e, frames, start, end, owner) {
      if (!e) return null;
      if (red) {
        frames = frames.filter(f => f.opacity != null).map(f => f.offset == null ? {opacity: f.opacity} : {opacity: f.opacity, offset: f.offset});
        if (frames.length < 2) return null;
      }
      const host = owner || e, a = e.animate(frames, {duration: Math.max(1, end - start), delay: start, fill: 'both'});
      anims.push(a);
      host._fxn = (host._fxn || 0) + 1;
      const done = () => { if (--host._fxn <= 0) { live.delete(host); host.remove(); } };
      a.finished.then(done, done);
      return a;
    }
    function sprite(cls, pos, w, h, c, start, end, from = 'scale(.4)', to = 'scale(1.4)', hold = .56, peak = 1) {
      const p = pt(pos);
      if (!p) return null;
      const e = el(`fx-${cls} fx-v2${soft ? ' is-soft' : ''}`, {left: p[0] + '%', top: p[1] + '%', width: w + '%', height: h ? h + '%' : 'auto', '--c': tok(c)}, layer);
      if (!e || hold === null) return e;
      animate(e, [{opacity: 0, transform: from}, {opacity: peak, offset: .13}, {opacity: peak, offset: hold}, {opacity: 0, transform: to}], start, end);
      return e;
    }
    const pulse = (pos, c, t, end, w = 12) => sprite('halo', pos, w, w, c, t, end, 'scale(.32)', 'scale(1.65)');
    function sparks(pos, c, t, end, n = 10, r = 13) {
      for (let i = 0; i < n; i++) {
        const a = i * 6.283 / n, d = r * (i % 2 ? .7 : 1);
        sprite('spark', pos, soft ? 1.1 : 1.6, soft ? 2.4 : 2.8, i % 3 ? c : 'cream-0', t, end, turn(i * 36),
          shift(Math.cos(a) * d, Math.sin(a) * d) + turn(160 + i * 36) + ' scale(.35)', .35);
      }
    }
    function line(a, b, c, t, end, w) {
      const A = pt(a), B = pt(b);
      if (!A || !B) return;
      const len = Math.hypot(B[0] - A[0], B[1] - A[1]), rot = turn(Math.atan2(B[1] - A[1], B[0] - A[0]) * 180 / Math.PI);
      const e = sprite('line', [A[0] + len / 2, A[1]], len, w, c, t, end, rot + ' scaleX(0)', rot, .72);
      if (e) e.style.transform = rot;
    }
    function arrive(cls, pos, w, h, c, start, end, from, rest = 'none') {
      const e = sprite(cls, pos, w, h, c, start, end, from, rest, null);
      if (!e) return null;
      e.style.transform = rest;
      animate(e, [{opacity: 0, transform: from}, {opacity: 1, transform: rest, offset: .25}, {opacity: 1, transform: rest, offset: .86}, {opacity: 0, transform: rest}], start, end);
      return e;
    }
    function art(name, pos, w, h, c, start, end, from, rest) {
      artLib();
      const e = arrive('art', pos, w, h, c, start, end, from, rest);
      if (!e) return;
      e.style.setProperty('--body', tok(c));
      e.style.setProperty('--edge', tok('felt-0'));
      e.innerHTML = `<svg aria-hidden="true"><use href="#fx-art-${name}"/></svg>`;
    }
    // A removed or changed piece, drawn on its square until it fades at t (the table has already updated).
    function ghost(i, piece, t) {
      if (!piece || typeof chessman !== 'function') return;
      const e = sprite('ghost', i, 12.5, 12.5, 'cream-0', 0, t + 110, null, null, null);
      if (!e) return;
      e.innerHTML = chessman(piece);
      animate(e, [{opacity: 1}, {opacity: 1, offset: t / (t + 110)}, {opacity: 0}], 0, t + 110);
    }
    return {pt, animate, sprite, pulse, sparks, line, arrive, art, ghost, red, stop: () => { for (const a of anims) a.cancel(); }};
  }

  // World entrances: art over the board under moments.js's name plate (the stage is a size container sized like the
  // board). 1600 ms; a tap or Escape skips (moments calls stop()).
  const WORLD = {duel: ['chaos', 'clash'], race: ['rarity-mythic', 'wake'], hill: ['gold', 'promote'], chaos: ['chaos', 'world']};
  function entrance(stage, id) {
    const S = scene(stage), c = WORLD[id] ? WORLD[id][0] : 'chaos', {sprite, sparks, line, arrive, art} = S;
    sprite('shade', [50, 50], 100, 100, c, 0, 1600, 'none', 'none', .9);
    if (id === 'duel') {
      const at = [50, 30];
      art('guard', at, 58, 38, c, 0, 1490, 'scale(.2)');
      art('left', at, 58, 38, c, 35, 1470, shift(48, 8) + turn(-55));
      art('right', at, 58, 38, c, 35, 1470, shift(-48, 8) + turn(55));
      art('flash', at, 58, 38, c, 320, 1420, 'scale(.1)');
      sparks(at, 'gold', 350, 1130, 10, 31);
      if (enabled()) {
        shake([[0, 0], [4, 0], [-3, 0], [2, 0], [0, 0]], 365, 155);
        if (!S.red) stage.animate([0, 4, -3, 2, 0].map(x => ({transform: `translateX(${x}px)`})), {duration: 155, delay: 365, easing: 'linear'});
      }
    } else if (id === 'race') {
      for (const i of [-1, 1]) {
        const x = 50 + 22 * i;
        arrive('finish', [50, 50 + i * 43.75], 100, 4.8, c, 0, 1490, shift(-100 * i, 0));
        line([x, 50 - i * 45], [x, 50 + i * 36], 'gold', 0, 660, 1.4);
        art(i === 1 ? 'k' : 'K', [x, 50 + i * 32], 26, 25, i === 1 ? 'gold' : 'cream-1', 100, 1530, shift(0, -i * 72) + turn(-i * 18), turn(i * 8));
        for (let j = -1; j <= 1; j++) arrive('spark', [x + j * 3, 50 + i * (19 + Math.abs(j) * 2)], 1.2, 7 - Math.abs(j) * 2, 'gold', 180, 1220, shift(0, -i * 48));
        sparks([x, 50 + i * 36], 'gold', 450, 1200, 4, 17);
      }
    } else if (id === 'hill') {
      for (const x of [-1, 1]) for (const y of [-1, 1]) {
        const at = [50 + x * 6.25, 50 + y * 6.25];
        arrive('spark', at, 12.5, 12.5, x === y ? 'gold' : 'gold-dark', 0, 1450, shift(x * 41, y * 41) + ' rotate(135deg) scale(.15)');
        line([50 + x * 48, 50 + y * 48], at, c, 0, 590, 1);
      }
      art('K', [50, 34], 38, 36, 'gold', 160, 1520, 'translateY(-30cqw) scale(.6)');
      for (const i of [-1, 1]) for (let j = 0; j < 3; j++) arrive('spark', [50 + i * (15 + j * 3), 20 + j * 6], 1.7, 6, j === 1 ? 'cream-1' : 'gold', 400 + j * 40, 1410, 'scale(.1)', turn(i * (28 + j * 20)));
    } else {
      for (const i of [-1, 1]) for (let j = 0; j < 3; j++) {
        const x = 50 + i * (14 + j * 11), y = 50 + i * (32 - j * 2);
        arrive('cardback', [x, y], 14, 20, 'gold', 80 + j * 60, 1520, shift(50 - x, 50 - y) + turn(-i * 135) + ' scale(.2)', turn(i * (j * 19 - 12)));
      }
      art('K', [68, 20], 30, 29, 'gold', 0, 1520, shift(-18, 30) + turn(-112), turn(24));
      art('P', [44, 79], 27, 26, 'cream-1', 65, 1460, shift(6, -29) + turn(144), turn(-32));
      art('n', [22, 80], 21, 20, 'chaos', 145, 1510, shift(28, -30) + turn(175), turn(-19));
      sparks([50, 50], 'chaos', 180, 1410, 10, 60);
    }
    if (enabled()) { note('world:' + id); sound(WORLD[id] ? WORLD[id][1] : 'world'); }
    return S.stop;
  }

  // Ranged moves: the mover stays; a projectile flies from it to the target. from may be null (then only the impact).
  // A fireball (scorch) is inked like the worlds and passes over the pieces between; burn and shot are soft.
  function rangedFx(kind, from, at, e) {
    const L = boardLayer();
    if (!L) return;
    const fire = kind === 'scorch', shot = kind === 'shot', second = fire && e.n >= 2;
    const total = fire ? 900 : shot ? 680 : 820, t = from == null ? 0 : fire ? 530 : shot ? 280 : 420;
    const c = fire ? (second ? 'st-scorch-hot' : 'st-scorch') : shot ? 'st-blunder' : 'st-duck';
    const S = scene(L, {soft: !fire}), {sprite, pulse, sparks, line, arrive} = S;
    const A = from == null ? null : S.pt(from), B = S.pt(at);
    if (!B) return;
    if (shot) arrive('sight', at, 13, 13, 'gold', 0, 360, 'scale(1.5) rotate(-20deg)');
    if (A) {
      const rot = turn(Math.atan2(B[1] - A[1], B[0] - A[0]) * 180 / Math.PI);
      pulse(from, shot ? 'gold' : c, 0, 310, 9);
      line(from, at, shot ? 'gold' : c, 60, t + 90, shot ? .85 : 1.5);
      for (let i = 0; i < (fire ? 1 : shot ? 3 : 5); i++) {
        const size = fire ? 6 : shot ? 2.35 : 5 - i * .64, off = shot ? (i - 1) * 2 : 0;
        const p = sprite(shot ? 'pellet' : 'orb', [A[0], A[1] + off], size, size, i % 2 ? 'gold' : c, 70 + i * 23, t + i * 15, rot, shift(B[0] - A[0], B[1] - A[1]) + rot, .98);
        if (p && S.red) Object.assign(p.style, {left: B[0] + '%', top: B[1] + off + '%', transform: rot});
      }
    }
    if (!fire) S.ghost(at, e.piece, t);
    pulse(at, c, t, total);
    sparks(at, shot ? 'ink-0' : c, t, total);
    if (!fire) for (let i = -2; i <= 2; i++) sprite('smoke', shot && A ? from : at, 9, 9, shot ? 'cream-2' : 'st-scorch', shot ? 80 : t, total, 'scale(.2)', shift(i * 3, -9 + Math.abs(i) * 2) + ' scale(1.6)', .35, .78);
    sound(fire ? (second ? 'special' : 'ash') : shot ? 'clank' : 'ash', 0, t);
  }

  // Status moments (soft look). at: a square; the board already shows the result, so lost pieces are ghosts.
  const HEART = '50% 100%,0 43%,0 20%,18% 0,34% 0,50% 17%,66% 0,82% 0,100% 20%,100% 43%';
  const SHIELD = '50% 0,95% 12%,87% 68%,50% 100%,13% 68%,5% 12%';
  const flipCase = p => p && (p === p.toUpperCase() ? p.toLowerCase() : p.toUpperCase());
  const near = (a, b) => a !== b && Math.abs(a % 8 - b % 8) <= 1 && Math.abs((a >> 3) - (b >> 3)) <= 1;
  function statusFx(kind, at, e) {
    const L = boardLayer();
    if (!L) return;
    const S = scene(L, {soft: true}), {sprite, pulse, sparks, line, arrive, animate, ghost} = S, s = CM.match && CM.match.s;
    const seal = (i, c, path, t, end) => { const x = arrive('seal', i, 10, 10, c, t, end, 'translateY(-10cqw) scale(1.6)'); if (x) x.style.clipPath = `polygon(${path})`; };
    const P = S.pt(Array.isArray(at) ? at[0] : at);
    if (!P) return;
    const rel = (dx, dy) => [P[0] + dx, P[1] + dy];
    if (kind === 'fuse') {
      const total = 900, c = 'st-scorch', white = !!(s && s.b[at]) && s.b[at] === s.b[at].toUpperCase();
      (e.lost || []).forEach((q, k) => {
        if (!Number.isInteger(q) || q < 0) return;
        ghost(q, white ? 'NB'[k] : 'nb'[k], 135);
        pulse(q, 'gold', 0, 410);
        line(q, at, c, 130, 510, 2);
      });
      shake([[0, 0], [-3, 7], [5, -5], [-4, 3], [3, -2], [-2, 1], [1, -1], [0, 0]], 490, 240);
      pulse(at, c, 360, total, 18);
      sparks(at, 'gold', 410, total, 14, 19);
      sound('special');
    } else if (kind === 'spring') {
      const total = 610, c = 'st-snare';
      sprite('snare', at, 12, 12, c, 0, 480, 'scale(1)', 'scale(.88)');
      const loop = sprite('loop', at, 10, 5, 'gold', 0, 480, null, null, null);
      animate(loop, [
        {opacity: 0, transform: shift(0, 4) + ' scale(1.4)'},
        {opacity: 1, transform: shift(0, 3) + ' scale(1.35)', offset: .18},
        {opacity: 1, transform: shift(0, 0) + ' scale(.8)', offset: .48},
        {opacity: 1, transform: shift(0, -1) + ' scale(.65)', offset: .63},
        {opacity: 0, transform: shift(1, -6) + ' scale(.2)'}
      ], 0, 480);
      ghost(at, e.piece, 235);
      sparks(at, c, 260, total, 8, 10);
      sound('hatch');
    } else if (kind === 'die') {
      const total = 900, c = 'st-plague';
      ghost(at, e.piece, 160);
      sprite('smoke', at, 14, 14, c, 0, 560, 'scale(.35)', 'scale(1.1)', .4, .54);
      // The spirit: overlapping tapered links follow the head with growing delay; the group fades as one.
      const spirit = sprite('spirit', at, 5.5, 5.5, c, 60, total, null, null, null), links = 20;
      if (spirit) {
        animate(spirit, [{opacity: 0}, {opacity: .8, offset: .22}, {opacity: .74, offset: .7}, {opacity: 0}], 60, total);
        for (let i = links; i >= 0; i--) {
          const part = document.createElement(i ? 'i' : 'b'), u = i / links;
          spirit.append(part);
          const pose = t => {
            const phase = t * 3.4 * Math.PI - u * 4.6, lift = 17 * t * (.55 + .45 * t), len = Math.min(9.4, lift + 2);
            const dx = (1.65 - .65 * u) * Math.sin(phase), wd = (1 - .94 * Math.pow(u, .72)) * (.62 + .38 * Math.sin(Math.PI * t));
            const ht = i ? Math.max(.2, wd) : wd * (1.05 + .13 * Math.sin(phase));
            return shift(dx, len * u - lift) + turn(i ? 0 : 15 * Math.cos(phase)) + ` scale(${wd}, ${ht})`;
          };
          if (S.red) part.style.transform = pose(.46);
          else animate(part, Array.from({length: 41}, (_, j) => ({transform: pose(j / 40)})), 60, total, spirit);
        }
      }
      sound('discard');
    } else if (kind === 'convert' || kind === 'defect') {
      const total = kind === 'convert' ? 640 : 740, c = 'st-charm', list = [].concat(at).filter(Number.isInteger);
      // Convert: the charmed queen beside the won piece. Defect: the queen leads, her followers go with her.
      let queen = kind === 'defect' ? list[0] : null;
      if (kind === 'convert' && s) { const q = (s.status || []).find(x => x.kind === 'charm' && near(x.at, list[0])); if (q) queen = q.at; }
      for (const q of list) {
        if (queen != null && q !== queen) line(queen, q, c, 0, 350, 1);
        if (s && s.b[q]) ghost(q, flipCase(s.b[q]), 230);
        seal(q, c, HEART, 110, 510);
        sparks(q, c, 300, total, 5, 9);
      }
      sound(kind === 'convert' ? 'place' : 'swap');
    } else if (kind === 'grow') {
      const total = 830, c = 'st-duck', p = s && s.b[at];
      sprite('line', at, 13, 3, 'gold', 0, 670, 'scaleX(.1)', 'scaleX(1)');
      for (const i of [-1, 1]) for (let j = 0; j < 4; j++) sprite('spark', at, 2, 8, j % 2 ? 'gold' : 'cream-0', j * 37, total, turn(0), shift(i * (7 + j * 2), -15 + j * 4) + turn(i * (23 + j * 12)), .64);
      if (p) ghost(at, p === p.toUpperCase() ? 'P' : 'p', 320);
      pulse(at, c, 330, total);
      sound('promote');
    } else {
      // A status card lands on its piece: shield, taunt, gun, charm, sick.
      const total = {shield: 500, taunt: 540, gun: 620, charm: 500, sick: 520}[kind] || 500;
      const c = {shield: 'st-shield', taunt: 'chaos', gun: 'st-blunder', charm: 'st-charm', sick: 'st-plague'}[kind] || 'gold';
      if (kind === 'sick') {
        for (let i = -3; i <= 3; i++) sprite('halo', rel(i * 1.8, -.25), 3, 3, c, Math.abs(i) * 35, total, 'scale(.25)', shift(i, -10 - i % 3 * 2) + ' scale(1.3)');
        sound('buzz');
        return;
      }
      if (kind === 'gun') arrive('sight', at, 14, 14, 'gold', 0, total, 'scale(1.85) rotate(-40deg)');
      else {
        if (kind === 'taunt') arrive('mantle', at, 10, 10, c, 0, total - 60, shift(0, -7) + ' scale(1.15)');
        else seal(at, c, kind === 'shield' ? SHIELD : HEART, 0, total - 60);
        pulse(at, c, 110, total);
      }
      sparks(at, c, kind === 'taunt' ? 310 : 160, total, kind === 'gun' ? 10 : 5, 10);
      if (kind !== 'taunt') sound(kind === 'charm' ? 'place' : 'clank'); // Red Cloak's cast sound already played
    }
  }

  // ---------- table effects (fixed layer, viewport pixels) ----------
  function veil(target, c, dur, radius) {
    const r = visible(target);
    if (!r) return;
    const e = el('fx-veil', {left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: radius || '12px', '--c': c}, tableLayer());
    run(e, ...fade(.55, dur || 600));
  }
  function floatText(target, text) {
    const r = visible(target);
    if (!r) return;
    const e = el('fx-float', {left: r.left + r.width / 2 + 'px', top: r.top + 'px'}, tableLayer());
    if (!e) return;
    e.textContent = text;
    if (reduced()) return run(e, [{opacity: 0, transform: 'translate(-50%, -100%)'}, {opacity: 1, transform: 'translate(-50%, -100%)', offset: .2}, {opacity: 0, transform: 'translate(-50%, -100%)'}], {duration: 900});
    run(e, [{opacity: 0, transform: 'translate(-50%, -60%)'}, {opacity: 1, transform: 'translate(-50%, -140%)', offset: .3}, {opacity: 0, transform: 'translate(-50%, -260%)'}], {duration: 900});
  }
  function fly(from, to, html, o) {
    const a = visible(from), b = visible(to);
    if (!a || !b) return;
    o = o || {};
    const w = o.w || 34, x0 = a.left + a.width / 2 - w / 2, y0 = a.top + a.height / 2 - w * .7;
    const dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top + b.height / 2 - a.top - a.height / 2;
    const e = el('fx-fly', {left: x0 + 'px', top: y0 + 'px', '--card-w': w + 'px'}, tableLayer());
    if (!e) return;
    e.innerHTML = html;
    if (reduced()) { e.style.left = x0 + dx + 'px'; e.style.top = y0 + dy + 'px'; return run(e, ...fade(1, 450)); }
    const end = o.end || .7;
    run(e, [{opacity: 0, transform: `translate(0, 0) rotate(${o.rot || 0}deg)`}, {opacity: 1, offset: .15},
      {opacity: 1, transform: `translate(${dx}px, ${dy}px) rotate(0deg) scale(${end})`, offset: .85},
      {opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(${end})`}], {duration: 520, easing: 'cubic-bezier(0.3, 0, 0.2, 1)'});
  }
  function sweep(target, c, o) {
    const r = visible(target);
    if (!r) return;
    o = o || {};
    const w = el('fx-sweep', {left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: o.radius || '12px'}, tableLayer());
    if (!w) return;
    const i = document.createElement('i');
    i.style.setProperty('--c', c);
    w.append(i);
    const dur = o.dur || 650, skew = o.skew ? ` skewX(${o.skew}deg)` : '';
    const a = reduced()
      ? i.animate([{opacity: 0, transform: 'translateX(80%)'}, {opacity: .8, transform: 'translateX(80%)', offset: .3}, {opacity: 0, transform: 'translateX(80%)'}], {duration: 600, fill: 'both'})
      : i.animate([{opacity: .9, transform: `translateX(-110%)${skew}`}, {opacity: .9, transform: `translateX(270%)${skew}`}], {duration: dur, delay: o.delay || 0, fill: 'both', easing: 'cubic-bezier(0.65, 0, 0.35, 1)'});
    const done = () => { live.delete(w); w.remove(); };
    a.finished.then(done, done);
  }
  function objGlow(strength) {
    const r = visible(document.querySelector('[data-obj]'));
    if (!r) return;
    const e = el('fx-objglow', {left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px'}, tableLayer());
    run(e, [{opacity: 0}, {opacity: strength || 1, offset: .3}, {opacity: .6 * (strength || 1), offset: .7}, {opacity: 0}], {duration: ms('--fx-world', 1100) + 300});
  }
  // VFX v2: each world's own entrance plays on the banner stage (entrance(), called by moments.js); here only the
  // objective glows.
  function world() { objGlow(1); }
  function lawLight() {
    const row = document.querySelector('[data-llist] > .tbl__law.is-latest');
    const target = visible(row) ? row : document.querySelector('[data-laws-pill]');
    const r = visible(target);
    if (!r) return;
    const w = el('fx-sweep', {left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: '8px'}, tableLayer());
    if (!w) return;
    const i = document.createElement('i');
    i.className = 'fx-sweep__law';
    w.append(i);
    const a = reduced() ? i.animate([{opacity: 0}, {opacity: 1, offset: .3}, {opacity: 0}], {duration: 700, fill: 'both'})
      : i.animate([{opacity: 1, transform: 'translateX(-100%)'}, {opacity: 1, transform: 'translateX(100%)'}], {duration: 700, fill: 'both', easing: 'cubic-bezier(0.65, 0, 0.35, 1)'});
    const done = () => { live.delete(w); w.remove(); };
    a.finished.then(done, done);
  }
  const barOf = seat => document.querySelector(`[data-bar][data-seat="${seat}"]`);
  const viewer = () => { const b = document.querySelector('[data-bar="bottom"]'); return b && b.dataset.seat; };

  // ---------- events ----------
  const sound = (name, arg, delay) => { if (CM.sound) CM.sound.play(name, arg, delay); };
  function note(name) { played.push(name); if (played.length > 40) played.shift(); }
  const lawsKey = () => { const s = CM.match && CM.match.s; return s && s.laws ? s.laws.join(',') : ''; };
  function onMove(d) {
    const M = CM.match, s = M.s, rank = d.card && cards[d.card] ? cards[d.card][0] : -1;
    const land = reduced() ? 0 : LAND, white = p => !!p && p === p.toUpperCase();
    note(d.card ? `cast:${rank}` : 'move');
    const lm = M.lastMove, rangedHit = !!(lm && lm.from === d.from && lm.to === d.to && (lm.effects || []).some(x => RANGED.has(x.kind) && x.at === d.to));
    const landed = CARD_STATUS[d.card] && d.outcome !== 'defended' && s && (s.status || []).some(x => x.kind === CARD_STATUS[d.card] && x.at === d.to);
    if (rank >= 0 && rank < 5) sound('cast', rank); else sound('move');
    if (rank >= 1 && rank < 5 && d.card !== 'tunnel') trail(d.from, d.to, colour(rank));
    if (d.card === 'understudy') { trail(d.to, d.from, colour(rank)); sound('swap'); note('swap'); }
    if (d.card === 'tunnel') { hatch(d.from, false); sound('hatch'); note('hatch'); }
    // A status card's status lands once the played card has begun to fade from its flight over the board centre (it is gone at 400 ms; the curtain rises at about 660 ms).
    if (landed) { note('status:' + CARD_STATUS[d.card]); later(() => statusFx(CARD_STATUS[d.card], d.to, {}), reduced() ? 0 : 320); }
    later(() => {
      if (rank >= 0 && rank < 5) {
        ring(d.to, colour(rank)); diamond(d.to, colour(rank));
        if (d.card === 'understudy') ring(d.from, colour(rank));
        if (d.card === 'tunnel') hatch(d.to, true);
        if (rank >= 3) { glow(colour(rank)); wave(d.to, colour(rank)); jolt(rank === 4 ? 6 : 4); }
      }
      if (d.captured && !rangedHit) {
        sound('capture'); note('capture');
        if (d.outcome === 'defended') { shards(d.from, white(d.piece), 10); ring(d.to, rootVar('--gold', '#f4c14f'), {scale: 1.2}); }
        else shards(d.to, white(d.captured), 10);
      }
      // Ashen Foal: a pawn appeared on the square the knight left.
      const left = s && s.b[d.from];
      if (left && left.toLowerCase() === 'p' && d.piece && d.piece.toLowerCase() === 'n' && d.captured && d.outcome !== 'defended') { puff(d.from); sound('ash'); note('ash'); }
      if (d.promo) { beam(d.to); ring(d.to, rootVar('--gold', '#f4c14f')); sound('promote'); note('promote'); }
      if (d.card === 'swap') { for (const b of document.querySelectorAll('[data-bar]')) sweep(b, 'rgba(244, 193, 79, .6)'); sound('treaty'); note('treaty'); }
      if (d.card === 'borrow') { for (const b of document.querySelectorAll('[data-bar]')) veil(b, rootVar('--gold', '#f4c14f'), 700); sound('banners'); note('banners'); }
      if (d.card === 'watch') { const b = barOf(d.seat); floatText(b && b.querySelector('[data-clock]'), '+5 s'); sound('tick'); note('watch'); }
      if (M.lastMove && M.lastMove.timeout) { const b = barOf(d.seat); veil(b && b.querySelector('[data-clock]'), rootVar('--chaos', '#e05a4a'), 700, '8px'); sound('buzz'); note('timeout'); }
      if (s && !M.result) {
        const k = s.b.indexOf(s.turn === 'White' ? 'K' : 'k');
        if (k >= 0 && threat(s, k, s.turn)) { ring(k, rootVar('--chaos', '#e05a4a'), {scale: 1.6}); sound('check', 0, 60); note('check'); }
      }
      const key = lawsKey();
      if (key && key !== lawKey && key.split(',').pop() !== lawKey.split(',').pop()) { lawLight(); sound('law', 0, 120); note('law'); }
      lawKey = key;
    }, land);
  }
  function onEffect(e) {
    const M = CM.match, land = reduced() ? 0 : LAND, me = viewer();
    if (e.kind === 'draw') {
      if (e.id == null && !e.hidden) return; // empty deck: nothing was drawn (moments says so); hidden = the opponent's card online
      // Always a card back: the drawn card's rarity must never show.
      note('draw'); sound('draw', 0, land);
      later(() => {
        if (e.seat === me) fly(document.querySelector('[data-pile]'), document.querySelector('[data-hand-slot]'), CM.cardBack(), {end: 1.2});
        else veil(document.querySelector('[data-fan]') || barOf(e.seat), rootVar('--cream-1', '#fbf1d9'), 500, '6px');
      }, land);
    } else if (e.kind === 'return' && e.id && cards[e.id]) {
      note('return'); sound('ret', 0, land);
      later(() => {
        const from = document.querySelector('[data-played]'), to = e.seat === me ? document.querySelector('[data-pile]') : barOf(e.seat);
        fly(from, to, CM.card(e.id, {variant: 'mini'}), {rot: -8, end: .5});
      }, land);
    } else if (e.kind === 'discard' && e.id && cards[e.id]) {
      note('discard'); sound('discard', 0, land);
      later(() => {
        const bar = barOf(e.seat);
        veil(bar, rootVar('--chaos', '#e05a4a'), 500);
        const from = e.seat === me ? document.querySelector('[data-hand-slot]') : (document.querySelector('[data-fan]') || bar);
        fly(from, board(), CM.card(e.id, {variant: 'mini'}), {rot: 12, end: 1.4, w: 40});
      }, land);
    } else if (e.kind === 'place' && Number.isInteger(e.at)) {
      note('place');
      later(() => { ring(e.at, 'rgba(241, 226, 189, .9)', {scale: 1.25, dur: 380}); sound('place'); }, land + (reduced() ? 0 : 120));
    } else if (e.kind === 'trade' && Number.isInteger(e.a) && Number.isInteger(e.b)) {
      note('trade');
      later(() => { for (const q of [e.a, e.b]) ring(q, rootVar('--rarity-jester', '#c2415a'), {scale: 1.3, dur: 460}); sound('place'); }, land + (reduced() ? 0 : 180));
    } else if (e.kind === 'spring' && Number.isInteger(e.at) && e.result !== 'held') {
      // Cards v2 stage 3. 'trap' and a 'held' snare stay silent: in Pass & Play they would show the mover a hidden snare.
      // Only a sprung snare (public: it kills the piece) gets the VFX v2 spring; a cleared one keeps the quiet ring.
      note('spring');
      later(() => { if (e.result === 'sprung') statusFx('spring', e.at, e); else ring(e.at, rootVar('--st-snare', '#4fb3a9'), {scale: 1.5, dur: 520}); }, land);
    } else if (['die', 'convert', 'grow', 'fuse'].includes(e.kind) && Number.isInteger(e.at)) {
      note(e.kind);
      later(() => statusFx(e.kind, e.at, e), land);
    } else if (e.kind === 'defect' && Array.isArray(e.at)) {
      note('defect');
      later(() => statusFx('defect', e.at, e), land);
    } else if (RANGED.has(e.kind) && Number.isInteger(e.at)) {
      // The mover stays on its square, so nothing glides: the shot leaves at once from the move's own from square.
      note(e.kind);
      const from = recent && recent.to === e.at ? recent.from : null;
      rangedFx(e.kind, from, e.at, e);
    }
  }
  function onOver() {
    const M = CM.match, s = M.s, r = String(M.result || '');
    if (!/checkmate/i.test(r) || !s) { if (/wins/i.test(r)) { sound('mate'); note('over'); } return; }
    note('mate'); sound('mate');
    const k = s.b.indexOf(s.turn === 'White' ? 'K' : 'k');
    later(() => {
      dim();
      if (k >= 0) { ring(k, rootVar('--chaos', '#e05a4a'), {scale: 2.2, dur: 800}); wave(k, rootVar('--chaos', '#e05a4a'), 1000); }
      jolt(8);
    }, reduced() ? 0 : LAND);
  }
  function clear() {
    for (const t of timers) clearTimeout(t);
    timers.clear();
    for (const e of live) { for (const a of e.getAnimations()) a.cancel(); e.remove(); }
    live.clear();
    const b = board();
    if (b) for (const a of b.getAnimations()) if (a.id === 'cm-fx-jolt') a.cancel();
  }
  const safe = (fn, d) => { try { fn(d); } catch (err) { console.error('fx', err); } };
  const guard = fn => d => { if (enabled()) { try { fn(d); } catch (err) { console.error('fx', err); } } };
  const on = (name, fn) => CM.bus.on(name, guard(fn));
  // An online welcome or rejoin re-emits 'over' or 'duel' right after 'start' in the same task: those restore a
  // match, they are not new moments, so they stay silent.
  let restoring = false;
  on('start', () => { clear(); held = []; underDuel = false; lawKey = lawsKey(); restoring = true; queueMicrotask(() => { restoring = false; }); });
  on('reveal', () => { lawKey = lawsKey(); });
  // A microtask: the table has applied the move to its DOM by then (its listener runs in the same emit).
  // A duel commits its move under the fight layer: hold that move's effects and play them on the board once the
  // layer has gone (moments.js shows the board for a beat before the curtain), so both players see what happened.
  let underDuel = false, held = [];
  const play = (fn, arg) => { if (underDuel) held.push([fn, arg]); else queueMicrotask(() => safe(fn, arg)); };
  // The latest move's squares: a ranged effect (burn, shot, fireball) flies from its from square.
  let recent = null;
  on('move', d => { if (d && d.from != null) { recent = {from: d.from, to: d.to}; play(onMove, d); } });
  on('effect', e => { if (e) play(onEffect, e); });
  on('world', d => { if (!d || !cards[d.id]) return; note('world'); sound('world'); later(world, d.opening ? 0 : (reduced() ? 0 : LAND)); });
  // Online there is no curtain: the die is a toast, so it sounds here. Pass & Play sounds in the curtain's tumble.
  on('draw', d => { if (d && d.roll && CM.match.seat) cue(d.roll.woke ? 'wake' : 'roll'); });
  // Duel sounds come from the fight screen at each impact (cue 'fight-*'); the result itself is only noted here.
  on('duel', d => {
    if (!d || restoring) return;
    if (d.stage === 'round' || d.stage === 'done') note('duel');
  });
  on('over', () => { if (!restoring) queueMicrotask(() => safe(onOver)); });
  CM.bus.on('cover', d => {
    if (d && d.kind === 'duel') {
      underDuel = !!d.covered;
      if (!underDuel) { const list = held; held = []; for (const [fn, arg] of list) queueMicrotask(() => safe(fn, arg)); }
    }
    if (d && d.covered) clear();
  });
  CM.bus.on('quit', () => { held = []; underDuel = false; clear(); });
  // The fight screen (moments.js duel) cues each impact; the jolt on a duel result stays with the move.
  const FIGHT_SOUND = {'fight-start': 'clash', 'fight-hit': 'clash', 'fight-block': 'clank', 'fight-special': 'special', 'fight-ko': 'ko', 'fight-time': 'clank'};
  // A named moment from another screen (the curtain's die tumble): sound plus a small visual.
  function cue(name) {
    if (!enabled()) return;
    note(name);
    if (name === 'roll') sound('roll');
    else if (FIGHT_SOUND[name]) sound(FIGHT_SOUND[name]);
    else if (name === 'wake') { sound('roll'); sound('wake', 0, 740); later(() => objGlow(.7), reduced() ? 0 : 740); }
  }
  CM.fx = {
    enabled,
    enable(v) { forced = v == null ? null : !!v; if (!enabled()) clear(); },
    clear,
    cue,
    entrance,
    count: () => live.size,
    played: () => played.slice()
  };
})();
