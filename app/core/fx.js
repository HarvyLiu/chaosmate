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
  function world() {
    const d = ms('--fx-world', 1100);
    objGlow(1);
    if (reduced()) return;
    run(el('fx-vignette', {}, tableLayer()), [{opacity: 0}, {opacity: 1, offset: .25}, {opacity: 0}], {duration: d});
    const b = board();
    for (let s = 0; s < 2; s++) sweep(b, 'rgba(224, 90, 74, .55)', {dur: d * .7, delay: s * 260, skew: -18, radius: '6px'});
    glow(rootVar('--chaos', '#e05a4a'), d);
    jolt(7);
  }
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
    if (rank >= 0 && rank < 5) sound('cast', rank); else sound('move');
    if (rank >= 1 && rank < 5 && d.card !== 'tunnel') trail(d.from, d.to, colour(rank));
    if (d.card === 'understudy') { trail(d.to, d.from, colour(rank)); sound('swap'); note('swap'); }
    if (d.card === 'tunnel') { hatch(d.from, false); sound('hatch'); note('hatch'); }
    later(() => {
      if (rank >= 0 && rank < 5) {
        ring(d.to, colour(rank)); diamond(d.to, colour(rank));
        if (d.card === 'understudy') ring(d.from, colour(rank));
        if (d.card === 'tunnel') hatch(d.to, true);
        if (rank >= 3) { glow(colour(rank)); wave(d.to, colour(rank)); jolt(rank === 4 ? 6 : 4); }
      }
      if (d.captured) {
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
      note('spring');
      later(() => { ring(e.at, rootVar('--st-snare', '#4fb3a9'), {scale: 1.5, dur: 520}); if (e.result === 'sprung') sound('discard'); }, land);
    } else if (e.kind === 'die' && Number.isInteger(e.at)) {
      note('die');
      later(() => { ring(e.at, rootVar('--st-plague', '#9bd46a'), {scale: 1.4, dur: 520}); sound('discard'); }, land);
    } else if ((e.kind === 'convert' && Number.isInteger(e.at)) || (e.kind === 'defect' && Array.isArray(e.at))) {
      note(e.kind);
      later(() => { for (const q of [].concat(e.at)) ring(q, rootVar('--st-charm', '#f29ab0'), {scale: 1.4, dur: 520}); sound('place'); }, land);
    } else if (e.kind === 'grow' && Number.isInteger(e.at)) {
      note('grow');
      later(() => { ring(e.at, rootVar('--gold', '#f4c14f'), {scale: 1.5, dur: 560}); sound('place'); }, land);
    } else if (e.kind === 'fuse' && Number.isInteger(e.at)) {
      // Cards v2 stage 4: an ember ring where the Dragon is born, a paler one on each square that was lost.
      note('fuse');
      later(() => {
        ring(e.at, rootVar('--st-scorch', '#e0702e'), {scale: 1.6, dur: 640});
        for (const q of e.lost || []) if (Number.isInteger(q) && q >= 0) ring(q, rootVar('--st-scorch', '#e0702e'), {scale: 1.2, dur: 420});
        sound('place');
      }, land);
    } else if (e.kind === 'shot' && Number.isInteger(e.at)) {
      note('shot');
      later(() => { ring(e.at, rootVar('--st-blunder', '#3a4440'), {scale: 1.5, dur: 520}); sound('discard'); }, land);
    } else if (e.kind === 'burn' && Number.isInteger(e.at)) {
      note('burn');
      later(() => { ring(e.at, rootVar('--st-scorch', '#e0702e'), {scale: 1.5, dur: 520}); sound('discard'); }, land);
    } else if (e.kind === 'scorch' && Number.isInteger(e.at)) {
      note('scorch');
      later(() => { ring(e.at, rootVar(e.n >= 2 ? '--st-scorch-hot' : '--st-scorch', '#e0702e'), {scale: 1.5, dur: 560}); sound('discard'); }, land);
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
  on('move', d => { if (d && d.from != null) play(onMove, d); });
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
    count: () => live.size,
    played: () => played.slice()
  };
})();
