'use strict';
// Moments layer (writer D). CM.layers.moments = {mount(overlayRoot), unmount()} is mounted once by
// CM.shell.boot(); CM.moments = {pause(), howToPlay(options), describe(result)} is public.
// describe(result) → {headline:'White wins'|'Draw'|'Game over', detail:'by checkmate'|'on time'|
// 'by resignation'|'<world card name>'|'by stalemate', lead: detail as a line start ('By checkmate'),
// army:'Black'|null, winner:'White'|'Black'|null, draw, how}; army is set only when the winning seat
// commanded the other army (Borrow/Treaty). The result is parsed by CM.i18n.parseResult (the engine and
// server stay English) and the words come from CM.t in the reader's language.
// Owns: handoff curtain (CM.shell.dialog, class mo-curtain), world banner (#overlay), duel
// (dialog, class mo-duel), promotion strip (#overlay, anchored to CM.table.squareRect(to) or centred),
// game over, pause menu and how-to-play dialogs.
// Cover signal: emits bus 'cover' {covered:true, kind:'curtain'|'duel'} once the opaque layer fully
// covers the table and {covered:false, kind} once it has completely gone. After a Pass & Play duel
// the board shows the result for 1.5 s (DUEL_RESULT_MS), then the curtain rises.
// Timing: the curtain starts rising 180 ms after 'handoff' (the hand has dropped by then) and waits
// for a running world banner. A duel stays up after its result (Continue shows "Resolving…" while
// the move settles) until 'handoff' (Continue: the board, then the curtain) or 'over'.
// Input: every duel view ignores clicks for 300 ms after it appears; held Enter/Space repeats are
// swallowed while the curtain or duel is up.
// Privacy: nothing here renders a card face; the curtain shows only card backs, the public move
// summary (the played card's name is public) and the die. The first duel pick is never written to the DOM.
// Online (CM.match.seat set): no curtain; the non-chooser sees the sealed view as "Waiting for <seat>"; game over offers
// Rematch (CM.online.ready) and Leave room; the menu has Resign / Leave match and no pause; a lost link for over 3 s
// opens a non-dismissible Reconnecting dialog, a closed room a dialog with the reason copy.
// Motion: curtain rise/fall are CSS transform transitions (moments.css); everything else is WAAPI on
// transform/opacity and is skipped (or opacity-only) under CM.motion.reduced().
(function () {
  // Duel picks (docs/design/chaos-engine.md section 6.3): Strike beats Guard, Guard beats Special, Special beats Strike.
  const GESTURES = [
    {key: 'strike', icon: '<path d="M44 6h14v14L28 50l-6-6Z"/><path d="m14 40 10 10M10 54l8-8M17 37l10 10"/>'},
    {key: 'guard', icon: '<path d="M32 6 52 13v15c0 13-8 23-20 30C20 51 12 41 12 28V13Z"/><path d="M32 14v36M20 26h24"/>'},
    {key: 'special', icon: '<path d="M36 4 20 34h12l-6 26 20-34H34Z"/><path d="M10 14l6 4M54 46l-6-4M8 42l7-2"/>'}
  ];
  const gName = i => CM.t('moments.gesture.' + GESTURES[i].key), gRule = i => CM.t('moments.gesture.' + GESTURES[i].key + '.rule');
  const PIPS = {1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9]};
  // Rotation that brings each face to the front (cube faces: 1 front, 6 back, 3 right, 4 left, 2 top, 5 bottom).
  const FACE_TURN = {1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180]};

  let root = null, offs = [], gen = 0;
  const timers = new Set();
  let curtain = null, duel = null, banner = null, promo = null, dlg = null;
  let queue = [];
  let onlineActive = false, leaving = false, recon = null, reconTimer = 0;
  const online = () => !!CM.match.seat || CM.match.spectator;
  const solo = () => !!CM.match.humanSeat;

  const reduced = () => CM.motion.reduced();
  const ease = () => CM.motion.ease;
  function h(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(cls, text, onClick) {
    const b = h('button', cls, text);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function later(fn, ms) {
    const t = setTimeout(() => { timers.delete(t); fn(); }, ms);
    timers.add(t);
    return t;
  }
  const svg = (inner, cls) => `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true" focusable="false">${inner}</svg>`;
  const cardName = id => (cards[id] ? CM.cardName(id) : '');
  const army = seat => CM.session.armyOf(seat) || seat;
  // Copy for one effect result (engine applyEffects; M3 stage 2). An extra draw never names the card:
  // the curtain and the other seat's notices are read by the opponent.
  function effectText(e) {
    if (!e) return '';
    // Online the other seat's drawn card arrives as id null with hidden: true (server view.js); null alone is an empty deck.
    if (e.kind === 'draw') return CM.t(e.id == null && !e.hidden ? 'moments.fx.draw.none' : 'moments.fx.draw.extra');
    if (e.kind === 'return') return e.id ? CM.t('moments.fx.return', {backCard: e.id}) : '';
    if (e.kind === 'discard') return CM.t(e.id ? 'moments.fx.discard' : 'moments.fx.discard.none', {discardSeat: e.seat, discardedCard: e.id});
    if (e.kind === 'place') return CM.t('moments.fx.place', {sq: square(e.at)});
    // Cards v2 stage 3. A hidden snare is never named to the other seat: online the server sends it to its owner only,
    // and in Pass & Play the curtain is read by the other seat, so the line stays empty there.
    const pc = c => /^[pnbrqkd]$/i.test(c || '') ? c : '*'; // an unknown piece letter reads as "piece" (piece.*)
    if (e.kind === 'trap') return CM.session.playerSeat() && Number.isInteger(e.at) ? CM.t('moments.fx.trap', {sq: square(e.at)}) : '';
    if (e.kind === 'spring' && Number.isInteger(e.at)) {
      if (e.result === 'held') return CM.t('moments.fx.spring.held', {sq: square(e.at)});
      if (e.result === 'cleared') return CM.t('moments.fx.spring.cleared', {sq: square(e.at)});
      return CM.t('moments.fx.spring.gone', {sq: square(e.at), gonePiece: pc(e.piece)});
    }
    if (e.kind === 'die' && Number.isInteger(e.at)) return CM.t('moments.fx.plague', {sq: square(e.at), diedPiece: pc(e.piece)});
    if (e.kind === 'convert' && Number.isInteger(e.at)) return CM.t('moments.fx.convert', {sq: square(e.at), convertedPiece: pc(e.piece), joinSeat: e.piece === e.piece.toUpperCase() ? 'White' : 'Black'});
    if (e.kind === 'defect' && Array.isArray(e.at)) { const n = Math.max(0, e.at.length - 1); return n ? CM.t('moments.fx.defect.with', {n}) : CM.t('moments.fx.defect'); }
    if (e.kind === 'grow' && Number.isInteger(e.at)) return CM.t('moments.fx.grow', {sq: square(e.at), grewPiece: pc(e.piece)});
    // Cards v2 stage 4 (Here Be Dragons): public effects, so both seats read them.
    if (e.kind === 'fuse' && Number.isInteger(e.at)) {
      const [kn, bi] = Array.isArray(e.lost) ? e.lost : [];
      const kOk = Number.isInteger(kn) && kn >= 0, bOk = Number.isInteger(bi) && bi >= 0;
      return CM.t(kOk ? (bOk ? 'moments.fx.fuse.both' : 'moments.fx.fuse.knight') : bOk ? 'moments.fx.fuse.bishop' : 'moments.fx.fuse.none', {sq: square(e.at), knSq: kOk ? square(kn) : '', biSq: bOk ? square(bi) : ''});
    }
    if (e.kind === 'shot' && Number.isInteger(e.at)) return CM.t('moments.fx.shot', {sq: square(e.at), shotPiece: pc(e.piece)});
    if (e.kind === 'burn' && Number.isInteger(e.at)) return CM.t('moments.fx.burn', {sq: square(e.at), burnedPiece: pc(e.piece)});
    if (e.kind === 'scorch' && Number.isInteger(e.at)) return CM.t(e.n >= 2 ? 'moments.fx.scorch.final' : 'moments.fx.scorch.first', {sq: square(e.at)});
    if (e.kind === 'trade') return CM.t(Number.isInteger(e.a) && Number.isInteger(e.b) ? 'moments.fx.trade' : 'moments.fx.trade.none', {sq: square(e.a), sq2: square(e.b)});
    return '';
  }

  // Cover state per layer; 'cover' is emitted only on a change.
  const covering = {curtain: false, duel: false};
  function cover(kind, on) {
    if (covering[kind] === on) return;
    covering[kind] = on;
    CM.bus.emit('cover', {covered: on, kind});
  }
  const LOCK_MS = 300;
  const locked = D => performance.now() < D.lockUntil;
  function onRepeat(e) {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ') && (curtain || duel)) { e.preventDefault(); e.stopPropagation(); } // i18n-ok: key name
  }

  // A running world sweep holds back the curtain and game over.
  const blocked = () => !!(banner && banner.sweeping);
  function whenFree(fn) { if (blocked()) queue.push(fn); else fn(); }
  function flush() { while (queue.length && !blocked()) queue.shift()(); }

  function openDialog(options) {
    const handle = CM.shell.dialog(options);
    dlg = handle;
    handle.closed.then(() => { if (dlg === handle) dlg = null; });
    return handle;
  }

  // ---------------------------------------------------------------- handoff curtain
  function summary(m) {
    if (!m) return '';
    if (m.hidden) return m.card === 'sniper' ? CM.t('table.sniper.played') + CM.t('table.sep') + '??' : '??';
    if (m.from == null) return '';
    if (m.outcome === 'refused') return CM.t('moments.oblivion.summary', {moverSeat: m.seat, from: square(m.from), to: square(m.to)});
    const viaArmy = !!(m.army && m.army !== m.seat);
    return CM.t('moments.summary' + (viaArmy ? '.army' : '') + (m.card ? '.card' : ''), {moverSeat: m.seat, moverArmy: m.army, from: square(m.from), to: square(m.to), playedCard: m.card});
  }
  function details(m) {
    const out = [];
    if (m.timeout) out.push(CM.t('moments.detail.timeout'));
    if (m.outcome === 'capture won') out.push(CM.t('moments.detail.won'));
    if (m.outcome === 'defended') out.push(CM.t('moments.detail.lost'));
    else if (m.captured) out.push(CM.t('moments.detail.captured', {capturedPiece: m.captured}));
    // Name the scorer when it is not the mover (a defended duel scores for the defender).
    if (m.gain) out.push(CM.t(m.scorer && m.scorer !== m.seat ? 'moments.detail.gain.to' : 'moments.detail.gain', {n: m.gain, scorerSeat: m.scorer}));
    // Ashen Foal: the capturing knight leaves a pawn behind (game.js resolveMove: not from the back ranks).
    const foal = m.card === 'phoenix' || !!(CM.match.s && (CM.match.s.laws || []).includes('phoenix')); // Unhinged: a law
    if (foal && m.outcome !== 'defended' && m.captured && m.piece && m.piece.toLowerCase() === 'n' && m.from >= 8 && m.from < 56) out.push(CM.t('moments.detail.foal', {sq: square(m.from)}));
    if (m.promo) out.push(CM.t('moments.detail.promoted', {promoPiece: m.promo}));
    if (m.bonusMs) out.push(CM.t('moments.detail.bonus', {n: Math.round(m.bonusMs / 1000)}));
    for (const e of m.effects || []) { const t = effectText(e); if (t) out.push(t); }
    // Pandemonium: a move card played under it is a law from now on. Unhinged: lastMove.law says whether it
    // became one and which law it replaced (engine resolveMove).
    const s = CM.match.s, laws = s && s.laws, law = s && s.table === 'unhinged' && s.lastMove ? s.lastMove.law : undefined;
    if (law) out.push(CM.t(law.replaces ? 'moments.detail.law.replacing' : 'moments.detail.law', {lawCard: m.card, replacedCard: law.replaces}));
    else if (law === undefined && m.card && laws && laws[laws.length - 1] === m.card) out.push(CM.t('moments.detail.law', {lawCard: m.card}));
    return out.join(CM.t('moments.detail.sep'));
  }
  function dieNode(value) {
    const wrap = h('div', 'mo-die');
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', CM.t('moments.die.label', {value}));
    wrap.dataset.value = value;
    const burst = h('div', 'mo-die__burst');
    const cube = h('div', 'mo-die__cube');
    for (let f = 1; f <= 6; f++) {
      const face = h('div', `mo-die__face mo-die__face--${f}`); // i18n-ok: CSS class names
      for (let i = 1; i <= 9; i++) {
        const pip = h('span', 'mo-die__pip');
        if (PIPS[f].includes(i)) pip.classList.add('is-on');
        face.append(pip);
      }
      cube.append(face);
    }
    const [rx, ry] = FACE_TURN[value];
    cube.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
    wrap.append(burst, cube);
    return {wrap, cube, burst};
  }
  // The curtain's control line after Borrowed Banners or a Treaty: who moves which army, and when the swap ends ('' if none).
  function swapLine(d) {
    const m = d.move || {}, s = CM.match.s || {}, again = d.from === d.to, treaty = s.swapped && !s.loanMask;
    if (d.to !== d.army) {
      if (treaty && m.card !== 'swap' && !again) return CM.t('moments.swap.command', {commandArmy: d.army});
      return CM.t('moments.swap.' + (treaty ? 'treaty' : 'banners') + (again ? '.again' : ''), {moveArmy: d.army});
    }
    if (m.army && m.seat && m.army !== m.seat) return CM.t(again ? 'moments.swap.over.again' : 'moments.swap.over', {ownArmy: d.army});
    return '';
  }
  function buildCurtain(d) {
    const m = d.move || {};
    const body = h('div', 'mo-curtain__content');
    const kicker = h('p', 'mo-kicker mo-kicker--pause', CM.t('moments.curtain.paused'));
    const line = swapLine(d), sub = line ? h('p', 'mo-curtain__sub', line) : null;
    const slip = h('div', 'mo-slip');
    slip.append(h('p', 'mo-slip__move', summary(m)));
    const more = details(m);
    if (more) slip.append(h('p', 'mo-slip__more', more));
    if (m.world) {
      const w = h('p', 'mo-slip__world');
      w.append(h('strong', null, CM.t('moments.slip.world', {worldCard: m.world})), document.createTextNode(CM.cardText(m.world)));
      slip.append(w);
    }
    const stage = h('div', 'mo-stage');
    const anim = [];
    if (m.dealt) {
      const draw = h('div', 'mo-draw');
      const deck = h('div', 'mo-draw__deck');
      deck.innerHTML = CM.cardBack() + CM.cardBack();
      const slot = h('div', 'mo-draw__slot');
      const card = h('div', 'mo-draw__card');
      card.innerHTML = CM.cardBack();
      slot.append(card);
      const row = h('div', 'mo-draw__row');
      row.append(deck, slot);
      draw.append(row, h('p', 'mo-caption', CM.t('moments.caption.drew', {drawSeat: m.seat})));
      stage.append(draw);
      anim.push(start => flyCard(deck, card, start));
    } else if (m.seat) {
      stage.append(h('p', 'mo-caption mo-caption--quiet', CM.t('moments.caption.empty', {deckSeat: m.seat})));
    }
    // World die (docs/design/chaos-activation.md): m.roll = {die, sides, woke}; a woken id wakes for both players.
    if (m.roll) {
      const six = !!m.roll.woke;
      const block = h('div', 'mo-roll' + (six ? ' is-woke' : ''));
      const die = dieNode(m.roll.die);
      const caption = h('p', 'mo-caption mo-roll__text');
      const result = h('span', six ? 'mo-roll__awake' : null, six ? CM.t('moments.roll.woke', {wokeCard: m.roll.woke}) : CM.t('moments.roll.none'));
      if (six) result.insertAdjacentHTML('afterbegin', svg('<path d="m32 4 6 18 18-6-12 15 14 11-19 1 1 19-10-16-10 16 1-19-19-1 14-11L4 16l18 6Z"/>', 'mo-roll__spark'));
      caption.append(h('strong', null, CM.t('moments.roll.die', {value: m.roll.die})), result);
      block.append(die.wrap, caption);
      stage.append(block);
      anim.push(start => {
        const at = start + (m.dealt ? 360 : 0);
        tumble(die, caption, six, at);
        if (CM.fx) later(() => CM.fx.cue(six ? 'wake' : 'roll'), at);
      });
    }
    const go = button('btn btn--primary btn--large mo-curtain__go', CM.t('moments.curtain.reveal', {toSeat: d.to}));
    // lead and info are display:contents on wide screens and become two columns on short landscape.
    const lead = h('div', 'mo-curtain__lead'), info = h('div', 'mo-curtain__info');
    lead.append(kicker, ...(sub ? [sub] : []), go);
    info.append(slip, ...(stage.childNodes.length ? [stage] : []));
    body.append(lead, info);
    return {body, kicker, go, anim};
  }
  function flyCard(deck, card, delay) {
    if (reduced()) return;
    const a = deck.getBoundingClientRect(), b = card.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    card.animate([
      {transform: `translate(${dx}px, ${dy}px) rotate(-8deg)`, opacity: 1},
      {transform: `translate(${dx * .45}px, ${dy - 28}px) rotate(-4deg) scale(1.08)`, opacity: 1, offset: .5},
      {transform: 'none', opacity: 1}
    ], {duration: 420, delay, easing: ease().inPlace, fill: 'backwards'});
  }
  function tumble(die, caption, six, delay) {
    if (reduced()) {
      caption.animate([{opacity: 0}, {opacity: 1}], {duration: 150, delay: 0, fill: 'backwards'});
      return;
    }
    const [rx, ry] = FACE_TURN[die.wrap.dataset.value];
    const end = `rotateX(${rx}deg) rotateY(${ry}deg)`;
    die.cube.animate([
      {transform: `translate3d(-70px, -46px, 0) rotateX(${rx + 540}deg) rotateY(${ry + 460}deg)`, offset: 0},
      {transform: `translate3d(-18px, 0, 0) rotateX(${rx + 250}deg) rotateY(${ry + 200}deg)`, offset: .45},
      {transform: `translate3d(4px, -14px, 0) rotateX(${rx + 70}deg) rotateY(${ry + 50}deg)`, offset: .68},
      {transform: `translate3d(0, 0, 0) ${end}`, offset: .86},
      {transform: `translate3d(0, -3px, 0) ${end}`, offset: .93},
      {transform: `translate3d(0, 0, 0) ${end}`, offset: 1}
    ], {duration: 880, delay, easing: 'cubic-bezier(0.25,0.6,0.35,1)', fill: 'backwards'});
    die.wrap.animate([{opacity: 0}, {opacity: 1}], {duration: 120, delay, fill: 'backwards'});
    caption.animate([{opacity: 0, transform: 'translateY(6px)'}, {opacity: 1, transform: 'none'}], {duration: 220, delay: delay + 760, easing: ease().enter, fill: 'backwards'});
    if (six) die.burst.animate([
      {transform: 'scale(.3)', opacity: 0}, {transform: 'scale(1)', opacity: 1, offset: .35}, {transform: 'scale(1.7)', opacity: 0}
    ], {duration: 700, delay: delay + 740, easing: ease().enter, fill: 'backwards'});
  }
  // instant: the duel layer already covers the table; the curtain replaces it in the same task, settled.
  function openCurtain(d, g, instant) {
    if (g !== gen || CM.match.phase !== 'handoff' || curtain) return;
    const parts = buildCurtain(d);
    const c = curtain = {ready: false, leaving: false, handle: null};
    c.handle = openDialog({title: CM.t('moments.curtain.pass', {toSeat: d.to}), body: parts.body, actions: [], dismissible: false, className: 'mo-curtain' + (instant ? ' is-instant' : '')});
    if (instant) cover('curtain', true);
    const title = c.handle.element.querySelector('.cm-dialog__title');
    if (title) parts.kicker.after(title);
    parts.body.addEventListener('keydown', onRepeat, true);
    parts.go.focus({preventScroll: true});
    const settle = instant ? LOCK_MS : (reduced() ? CM.motion.dur.fade : CM.motion.dur.curtain) + 60;
    for (const run of parts.anim) run(reduced() ? 0 : instant ? 200 : 560);
    later(() => {
      if (curtain !== c || c.leaving) return;
      c.ready = true;
      c.handle.element.classList.add('is-ready');
      cover('curtain', true);
    }, settle);
    parts.go.addEventListener('click', () => {
      if (!c.ready || c.leaving || curtain !== c) return;
      c.leaving = true;
      CM.session.reveal();
      dropCurtain();
    });
    c.handle.closed.then(() => { if (curtain === c) curtain = null; cover('curtain', false); flush(); });
  }
  function dropCurtain() {
    if (!curtain) return;
    const c = curtain;
    c.leaving = true;
    c.handle.element.classList.add('is-leaving');
    c.handle.close();
  }

  // ---------------------------------------------------------------- world banner
  // The banner waits for the played card's flight to the board centre (hand: ≤ 400 ms) to finish.
  // opening: a Chaos table's world, announced as the match starts (docs/design/table-rules.md).
  // replaced: the world this one ends (docs/design/chaos-activation.md), shown under the rule.
  function queueBanner(id, opening, replaced) {
    endBanner();
    if (!cards[id]) return;
    if (reduced()) { showBanner(id, opening, replaced); return; }
    const b = banner = {el: null, sweeping: true, anim: null, offKey: () => {}, pending: true};
    later(() => { if (banner === b) { banner = null; showBanner(id, opening, replaced); } }, 440);
  }
  function soloWorld(id, opening, replaced, after) {
    if (cards[id]) showBanner(id, opening, replaced, after);
    else after();
  }
  // VFX v2 (docs/review/vfx-v2-mockup.html, approved 2026-12-12): each world arrives with its own art over the board
  // (CM.fx.entrance draws it on this stage, sized like the board) under a name plate: the kicker (this game's world,
  // the world changes, or Replaces ...), the name and the rule. 1600 ms; a tap anywhere on the stage or Escape skips.
  // Reduced motion: the art only fades, and the plate stays still with a Dismiss button; clicks pass everywhere else.
  const PLATE = {duel: [71, 84], race: [50, 74], hill: [80, 84], chaos: [50, 84]}; // plate centre y and width, % of the board
  function showBanner(id, opening, replaced, after) {
    endBanner();
    const card = cards[id];
    if (!card) return;
    const still = reduced();
    const el = h('div', 'mo-banner' + (still ? ' is-static' : ''));
    el.setAttribute('role', 'status');
    const rect = CM.table && CM.table.boardRect && CM.table.boardRect();
    if (rect && rect.width) Object.assign(el.style, {left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px'}); // i18n-ok: CSS pixel values
    else el.classList.add('is-centred');
    const [y, w] = PLATE[id] || [50, 84];
    const band = h('div', 'mo-banner__band');
    band.style.top = y + '%'; band.style.width = w + '%'; // i18n-ok: CSS percentages
    const kicker = cards[replaced] ? h('p', 'mo-banner__kicker mo-banner__replaces', CM.t('moments.banner.replaces', {replacedCard: replaced}))
      : h('p', 'mo-banner__kicker', CM.t(opening ? 'moments.banner.opening' : 'moments.banner.changes'));
    band.append(kicker, h('p', 'mo-banner__name', CM.cardName(id)), h('p', 'mo-banner__rule', id === 'duel' ? CM.rulePreview(id, true) : CM.cardText(id)));
    el.append(band);
    const b = banner = {el, sweeping: !still || !!after, anim: null, stop: null, after};
    const onKey = e => { if (e.key === 'Escape' && banner === b) { e.preventDefault(); endBanner(); } }; // i18n-ok: key name
    b.offKey = () => document.removeEventListener('keydown', onKey, true);
    document.addEventListener('keydown', onKey, true);
    if (still) {
      band.append(button('btn btn--quiet mo-banner__close', CM.t('moments.banner.dismiss'), endBanner));
      if (after) later(() => { if (banner === b) endBanner(); }, 1600);
    } else {
      el.addEventListener('click', endBanner);
      el.setAttribute('aria-label', CM.t('moments.banner.skip', {name: CM.cardName(id), rule: CM.cardText(id)}));
    }
    root.append(el);
    // The art goes in under the plate (CM.fx is absent on the test pages that do not load it).
    if (CM.fx && CM.fx.entrance) { try { b.stop = CM.fx.entrance(el, id); } catch (err) { console.error('fx', err); } el.append(band); }
    if (!still) {
      b.anim = band.animate([{opacity: 0, transform: 'scale(.95)'}, {opacity: 1, transform: 'none', offset: .25},
        {opacity: 1, transform: 'none', offset: .86}, {opacity: 0, transform: 'none'}], {duration: 1600, fill: 'both'});
      b.anim.finished.then(() => { if (banner === b) endBanner(); }, () => {});
    }
  }
  function endBanner() {
    const b = banner;
    if (!b) return;
    banner = null;
    b.offKey();
    if (b.anim) b.anim.cancel();
    if (b.stop) b.stop();
    if (b.el) b.el.remove();
    flush();
    b.after?.();
  }

  // ---------------------------------------------------------------- duel
  // The fight screen (docs/design/chaos-engine.md section 6.6): HUD, side-view stage, bottom strip.
  // Pass & Play duels are live (d.live): CM.fighter runs here and reports with CM.session.duelEnd. Online (and local
  // picks mode on the test pages) the picks decide (engine duelRound); each round is acted out on the stage with the
  // same sim, and the event's numbers are what the bars show.
  const LIVE_KEYS = {
    KeyA: [0, 'L'], KeyD: [0, 'R'], KeyW: [0, 'U'], KeyS: [0, 'D'], KeyF: [0, 'A'], KeyG: [0, 'B'],
    ArrowLeft: [1, 'L'], ArrowRight: [1, 'R'], ArrowUp: [1, 'U'], ArrowDown: [1, 'D'], KeyK: [1, 'A'], KeyL: [1, 'B']
  };
  const FX_CUE = {hit: 'fight-hit', armour: 'fight-hit', block: 'fight-block', parry: 'fight-block', smash: 'fight-special'};
  const touchPads = () => matchMedia('(hover: none) and (pointer: coarse)').matches;
  function hpBar(side, name, role) {
    const el = h('div', `mo-hp mo-hp--${side}`); // i18n-ok: CSS class names
    const top = h('div', 'mo-hp__top');
    top.append(h('span', 'mo-hp__name', name), h('small', null, role));
    const track = h('div', 'mo-hp__track'), chunk = h('div', 'mo-hp__chunk'), fill = h('div', 'mo-hp__fill');
    track.append(chunk, fill);
    const num = h('span', 'mo-hp__num');
    el.append(top, track, num);
    el.setAttribute('role', 'img');
    return {el, chunk, fill, num, shown: null};
  }
  function setHp(bar, hp, max, animate) {
    const q = Math.max(0, Math.min(1, Math.max(0, hp) / max));
    if (bar.shown === q && bar.num.textContent) return;
    bar.shown = q;
    bar.fill.style.transform = `scaleX(${q})`;
    if (!animate || reduced()) { bar.chunk.style.transition = 'none'; bar.chunk.style.transform = `scaleX(${q})`; void bar.chunk.offsetWidth; bar.chunk.style.transition = ''; }
    else bar.chunk.style.transform = `scaleX(${q})`;
    bar.el.classList.toggle('is-low', q <= .3);
    bar.num.textContent = `${Math.max(0, hp)} / ${max}`;
    bar.el.setAttribute('aria-label', CM.t('moments.duel.health', {hp: Math.max(0, hp), max}));
  }
  function stageFighter(piece, side) {
    const el = h('div', `fl-f fl-f--${side}`);
    const body = h('div', 'fl-f__body');
    body.innerHTML = chessman(piece);
    if (piece.toLowerCase() === 'd') body.classList.add('is-faces-right'); // the Dragon art faces right, every other chessman left
    const pick = h('p', 'mo-pick');
    el.append(h('div', 'fl-f__shadow'), h('div', 'fl-f__fx'), body, pick);
    return {el, pick};
  }
  function keyLegend(side) {
    const k = t => `<kbd>${t}</kbd>`;
    const el = h('p', `fl-keys fl-keys--${side}`); // i18n-ok: CSS class names
    el.innerHTML = side === 'a'
      ? CM.t('moments.duel.keys.top', {move: k('A') + k('D'), jump: k('W'), guard: k('S')}) + '<br>' + CM.t('moments.duel.keys.bottom', {strike: k('F'), special: k('G')})
      : CM.t('moments.duel.keys.top', {move: k('\u2190') + k('\u2192'), jump: k('\u2191'), guard: k('\u2193')}) + '<br>' + CM.t('moments.duel.keys.bottom', {strike: k('K'), special: k('L')});
    return el;
  }
  function touchPad(side, D) {
    const el = h('div', `fl-pad fl-pad--${side}`); // i18n-ok: CSS class names
    el.dataset.seat = (side === 'a') !== D.flip ? D.d.attacker : D.d.defender;
    el.dataset.seatLabel = CM.seatName(el.dataset.seat);
    const dpad = h('div', 'fl-dpad'), acts = h('div', 'fl-acts');
    const btn = (label, key, cls, aria) => {
      const b = button(`fl-btn ${cls || ''}`, label); // i18n-ok: CSS class names
      b.setAttribute('aria-label', aria || label);
      const [seat, k] = control(D, side === 'a' ? 0 : 1, key), bit = CM.fighter.KEY[k];
      const on = e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch {} D.pad[seat] |= bit; b.classList.add('is-down'); };
      const off = () => { D.pad[seat] &= ~bit; b.classList.remove('is-down'); };
      b.addEventListener('pointerdown', on);
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, off);
      b.addEventListener('contextmenu', e => e.preventDefault());
      return b;
    };
    dpad.append(h('span'), btn('\u25b2', 'U', '', CM.t('moments.pad.jump')), h('span'), btn('\u25c0', 'L', '', CM.t('moments.pad.left')), btn('\u25bc', 'D', '', gName(1)), btn('\u25b6', 'R', '', CM.t('moments.pad.right')));
    acts.append(btn(gName(2), 'B', 'fl-btn--act fl-btn--sp'), btn(gName(0), 'A', 'fl-btn--act'));
    el.append(dpad, acts);
    return el;
  }
  function openDuel(d) {
    const s = CM.match.s;
    const att = d.fighters?.[0] || (s && s.b[d.from]) || (d.army === 'White' ? 'P' : 'p');
    const def = d.fighters?.[1] || (s && s.b[d.to]) || (d.army === 'White' ? 'p' : 'P');
    const live = !!d.live && !online();
    const body = h('div', `mo-duel__content fl${live ? ' is-live' : ' is-picks'}${live && touchPads() ? ' fl-touch' : ''}`); // i18n-ok: CSS class names
    // HUD
    const hud = h('div', 'mo-hud');
    // White always fights on the left (A D W S F G), Black on the right (arrows K L), whoever attacks: when Black
    // attacks, the sim (attacker 0, defender 1) is drawn mirrored and the controls are mapped to match.
    const flip = att !== att.toUpperCase();
    const human = CM.match.humanSeat;
    const humanIndex = !human ? null : d.attacker === human ? 0 : 1;
    const humanSide = humanIndex === null ? null : humanIndex === Number(flip) ? 'a' : 'b';
    body.classList.toggle('is-solo', humanIndex !== null);
    const A = hpBar(flip ? 'b' : 'a', CM.t('moments.duel.fighter', {fighterSeat: d.attacker, fighterPieceLabel: att}), CM.t('moments.duel.attacker'));
    const B = hpBar(flip ? 'a' : 'b', CM.t('moments.duel.fighter', {fighterSeat: d.defender, fighterPieceLabel: def}), CM.t('moments.duel.defender'));
    const badge = h('div', 'mo-hud__badge'), badgeN = h('span', 'mo-hud__n'), badgeK = h('small', null, CM.t(live ? 'moments.duel.sec' : 'moments.duel.of', {total: DUEL_ROUNDS}));
    badge.append(badgeN, badgeK);
    hud.append(flip ? B.el : A.el, badge, flip ? A.el : B.el);
    const head = h('p', 'mo-kicker mo-kicker--chaos mo-duel__kicker', CM.cardName('duel'));
    const round = h('p', 'mo-duel__round visually-hidden');
    // Stage
    const stage = h('div', 'fl-stage');
    const FA = stageFighter(att, flip ? 'b' : 'a'), FB = stageFighter(def, flip ? 'a' : 'b');
    const call = h('div', 'fl-call'), callText = h('span');
    call.append(callText);
    call.setAttribute('aria-live', 'polite');
    stage.append(h('div', 'fl-floor'), FA.el, FB.el, call);
    // Bottom strip
    const foot = h('div', 'fl-foot');
    const mid = h('div', 'fl-mid');
    const choose = h('div', 'mo-view mo-view--choose');
    const prompt = h('p', 'mo-view__title');
    const grid = h('div', 'mo-gestures');
    const gestureButtons = GESTURES.map((g, i) => {
      const b = button(`mo-gesture${i === 2 ? ' mo-gesture--special' : ''}`, null, () => {
        if (!duel || duel.stage !== 'choose' || locked(duel)) return;
        CM.session.duelChoose(i, CM.match.seat || duel.seat);
      });
      b.dataset.g = i;
      b.innerHTML = `<span class="mo-gesture__face">${svg(g.icon, 'mo-gesture__icon')}<span class="mo-gesture__name">${CM.esc(gName(i))}</span><span class="mo-gesture__rule">${CM.esc(gRule(i))}</span></span>`;
      b.setAttribute('aria-label', CM.t('moments.gesture.label', {name: gName(i), rule: gRule(i)}));
      grid.append(b);
      return b;
    });
    choose.append(prompt, grid, h('p', 'mo-view__hint', CM.t('moments.duel.hint')));
    const pass = h('div', 'mo-view mo-view--pass');
    const passTitle = h('p', 'mo-view__title');
    const passGo = button('btn btn--primary btn--large', '', () => { if (duel && duel.stage === 'sealed' && !locked(duel)) showChoose(); });
    const passKicker = h('p', 'mo-kicker', CM.t('moments.duel.sealed')), passHint = h('p', 'mo-view__hint', CM.t('moments.duel.hand.over'));
    pass.append(passKicker, passTitle, passHint, passGo);
    const result = h('div', 'mo-view mo-view--result');
    const line = h('p', 'mo-view__title mo-result__line');
    const sub = h('p', 'mo-view__hint');
    const next = button('btn btn--primary btn--large', '', () => {
      if (!duel || locked(duel)) return;
      if (duel.stage === 'round') { if (online() && duel.d.seat !== CM.match.seat) showWaiting(duel.d.seat, false); else showChoose(); }
      else if (duel.stage === 'done' && (duel.pending || online())) finishDuel(); // online a non-final duel never gets 'pending'
    });
    result.append(line, sub, next);
    const fight = h('div', 'mo-view mo-view--fight');
    const pauseBtn = button('btn btn--quiet fl-pause', CM.t('moments.duel.pause'), () => { if (duel && duel.live) setPaused(duel, !duel.paused); });
    fight.append(pauseBtn);
    mid.append(choose, pass, result, fight);
    if (live && humanSide !== 'b') foot.append(keyLegend('a'));
    foot.append(mid);
    if (live && humanSide !== 'a') foot.append(keyLegend('b'));
    body.append(head, round, hud, stage, foot);
    const handle = openDialog({title: CM.cardName('duel'), body, actions: [], dismissible: false, className: 'mo-duel'});
    const t = handle.element.querySelector('.cm-dialog__title');
    if (t) t.classList.add('visually-hidden');
    const D = duel = {handle, stage: '', seat: d.seat, d, live, flip, A, B, badgeN, round, prompt, gestureButtons, passTitle, passGo, passKicker, passHint,
      line, sub, next, views: {choose, pass, result, fight}, stage$: stage, F: [FA, FB], call, callText, pauseBtn, body,
      lockUntil: 0, pending: null, max: (d.max || d.h).slice(), sim: null, held: [0, 0], pad: [0, 0], raf: 0, paused: false, acting: false, queue: [],
      humanIndex, cpu: humanIndex === null ? null : CM.fighter.computerInput(1 - humanIndex, Math.random, CM.match.soloDifficulty)};
    if (live) {
      if (humanSide !== 'b') foot.prepend(touchPad('a', D));
      if (humanSide !== 'a') foot.append(touchPad('b', D));
    }
    D.sim = CM.fighter.init(D.max[0], D.max[1]);
    D.sim.f[0].hp = d.h[0]; D.sim.f[1].hp = d.h[1];
    body.addEventListener('keydown', onRepeat, true);
    if (humanIndex !== null) cover('duel', true);
    else later(() => { if (duel === D) cover('duel', true); }, (reduced() ? CM.motion.dur.fade : CM.motion.dur.screen) + 60);
    setHp(A, d.h[0], D.max[0]); setHp(B, d.h[1], D.max[1]);
    badgeN.textContent = live ? String(CM.fighter.FIGHT.TIME / 60) : String(Math.min(d.round, DUEL_ROUNDS));
    const onResize = () => { if (duel === D) drawStage(D); };
    addEventListener('resize', onResize);
    requestAnimationFrame(() => { if (duel === D) drawStage(D); });
    handle.closed.then(() => {
      stopLive(D); removeEventListener('resize', onResize);
      if (duel === D) duel = null;
      if (!duel) cover('duel', false);
      flush();
    });
  }
  function showView(name) {
    for (const [k, v] of Object.entries(duel.views)) v.hidden = k !== name;
    duel.lockUntil = performance.now() + LOCK_MS;
  }
  // ---- stage drawing (transform only) ----
  function drawStage(D) {
    const st = D.stage$, w = st.clientWidth, hgt = st.clientHeight;
    if (!w || !hgt) return;
    const fw = Math.round(Math.min(Math.max(170 * w / CM.fighter.FIGHT.W, 90), hgt * .5));
    if (D.fw !== fw) { st.style.setProperty('--fw', fw + 'px'); D.fw = fw; }
    D.sim.f.forEach((f, i) => {
      const el = D.F[i].el, m = CM.fighter.FIGHT[f.act], p = place(D, f);
      el.style.transform = `translate(${Math.round(p.x - fw / 2)}px, ${Math.round(-f.y * p.k)}px) scaleX(${p.dir})`;
      const pose = f.act === 'ko' ? 'ko' : f.act === 'stun' ? 'stun' : f.act === 'guard' ? 'guard'
        : f.act === 'special' ? (f.at < m.start ? 'wind' : f.at < m.start + m.active + 6 ? 'special' : '')
        : f.act === 'strike' && f.at >= m.start && f.at < m.start + m.active + 4 ? 'strike' : f.y > 0 ? 'air' : '';
      if (D.F[i].pose !== pose) { if (D.F[i].pose) el.classList.remove('is-' + D.F[i].pose); if (pose) el.classList.add('is-' + pose); D.F[i].pose = pose; }
    });
  }
  // Sim x runs BODY..W-BODY; on screen the piece's centre runs fw/2..width-fw/2, so it never clips at a wall.
  // Screen side (0 left) and key -> sim fighter and key. Mirrored, the left player drives the defender and
  // left on screen is right in the sim.
  function control(D, side, key) {
    if (!D.flip) return [side, key];
    return [1 - side, key === 'L' ? 'R' : key === 'R' ? 'L' : key];
  }
  function place(D, f) {
    const F = CM.fighter.FIGHT, w = D.stage$.clientWidth, fw = D.fw || 0, k = Math.max(0, w - fw) / (F.W - 2 * F.BODY);
    const x = D.flip ? F.W - f.x : f.x;
    return {x: fw / 2 + (x - F.BODY) * k, k, dir: D.flip ? -f.dir : f.dir};
  }
  function fightEvents(D, ev, numbers) {
    for (const e of ev) {
      if (!FX_CUE[e.k]) continue;
      CM.fx.cue(FX_CUE[e.k]);
      const f = D.sim.f[e.i], st = D.stage$, p = place(D, f);
      const x = p.x, y = st.clientHeight * .58 - f.y * p.k;
      const cls = e.k === 'smash' ? 'is-special' : e.k === 'block' || e.k === 'parry' ? 'is-block' : '';
      if (!reduced()) {
        const sp = h('div', `fl-spark ${cls}`); // i18n-ok: CSS class names
        sp.style.left = `${x - p.dir * 20}px`; sp.style.top = `${y}px`; // i18n-ok: CSS pixel values
        st.append(sp);
        sp.animate([{transform: 'scale(.3)', opacity: 1}, {transform: 'scale(1.3)', opacity: 0}], {duration: 260, easing: 'ease-out'}).finished.then(() => sp.remove(), () => sp.remove());
        if (e.k === 'smash' || e.k === 'parry') shake(D, e.k === 'smash' ? 9 : 5);
      }
      if (numbers) floatNum(D, x, y - 30, `\u2212${e.n}`, cls);
      if (e.k === 'parry') floatNum(D, place(D, D.sim.f[1 - e.i]).x, y - 70, CM.t('moments.call.parry'), 'is-block');
    }
  }
  function floatNum(D, x, y, text, cls) {
    const n = h('div', `fl-num ${cls || ''}`, text); // i18n-ok: CSS class names
    n.style.left = `${x}px`; n.style.top = `${y}px`; // i18n-ok: CSS pixel values
    D.stage$.append(n);
    const a = reduced()
      ? n.animate([{opacity: 0}, {opacity: 1, offset: .15}, {opacity: 1, offset: .8}, {opacity: 0}], {duration: 900})
      : n.animate([{opacity: 0, transform: 'translateY(8px) scale(.6)'}, {opacity: 1, transform: 'translateY(-10px) scale(1.15)', offset: .2},
        {opacity: 1, transform: 'translateY(-30px)', offset: .75}, {opacity: 0, transform: 'translateY(-44px)'}], {duration: 900, easing: ease().enter});
    a.finished.then(() => n.remove(), () => n.remove());
  }
  function shake(D, px) {
    if (reduced()) return;
    D.stage$.animate([{transform: 'none'}, {transform: `translate(${-px}px,2px)`}, {transform: `translate(${px * .7}px,-2px)`}, {transform: `translate(${-px * .4}px,0)`}, {transform: 'none'}], {duration: 240, easing: 'linear'});
  }
  // A big call over the stage ("Ready", "Fight!", "K.O.", "Time", "Paused"); held stays up.
  function callOut(D, text, cls, ms, held) {
    D.call.className = 'fl-call' + (cls ? ' ' + cls : '');
    D.callText.textContent = text;
    const sp = D.callText;
    sp.getAnimations().forEach(a => a.cancel());
    const keep = held ? 1 : 0;
    if (reduced()) sp.animate([{opacity: 0}, {opacity: 1, offset: .2}, {opacity: 1, offset: .8}, {opacity: keep}], {duration: ms, fill: 'forwards'});
    else sp.animate([{opacity: 0, transform: 'scale(2)'}, {opacity: 1, transform: 'scale(.95)', offset: .3}, {opacity: 1, transform: 'none', offset: .8},
      {opacity: keep, transform: held ? 'none' : 'scale(1.2)'}], {duration: ms, easing: ease().enter, fill: 'forwards'});
  }
  // ---- live fight (Pass & Play) ----
  function startLive(D) {
    D.stage = 'fight';
    showView('fight');
    D.pauseBtn.focus({preventScroll: true});
    D.keyDown = e => {
      if (duel !== D || D.stage !== 'fight') return;
      if (e.key === 'Escape') { e.preventDefault(); setPaused(D, !D.paused); return; } // i18n-ok: key name
      const k = LIVE_KEYS[e.code];
      if (!k) return;
      const [seat, key] = control(D, k[0], k[1]);
      if (D.humanIndex !== null && seat !== D.humanIndex) return;
      e.preventDefault();
      D.held[seat] |= CM.fighter.KEY[key];
    };
    D.keyUp = e => { const k = LIVE_KEYS[e.code]; if (!k) return; const [seat, key] = control(D, k[0], k[1]); D.held[seat] &= ~CM.fighter.KEY[key]; };
    D.blur = () => { D.held = [0, 0]; };
    D.hidden = () => { if (document.hidden && D.stage === 'fight') setPaused(D, true); };
    addEventListener('keydown', D.keyDown, true);
    addEventListener('keyup', D.keyUp, true);
    addEventListener('blur', D.blur);
    document.addEventListener('visibilitychange', D.hidden);
    D.running = false;
    D.hidden();
    if (D.paused) return;
    callOut(D, CM.t('moments.call.ready'), '', 700);
    later(() => {
      if (duel !== D || D.paused || D.running) return; // a pause during Ready: Resume starts the fight
      callOut(D, CM.t('moments.call.fight'), '', 700);
      CM.fx.cue('fight-start');
      later(() => { if (duel === D && !D.paused && !D.running) go(D); }, 300);
    }, 700);
  }
  function go(D) {
    if (D.running) return;
    D.running = true; D.last = performance.now(); D.acc = 0;
    const STEP = 1000 / 60;
    const frame = now => {
      if (duel !== D || !D.running) return;
      D.raf = requestAnimationFrame(frame);
      D.acc += Math.min(200, now - D.last); D.last = now;
      let ev = [];
      while (D.acc >= STEP && !D.sim.over) {
        D.acc -= STEP;
        const inputs = [D.held[0] | D.pad[0], D.held[1] | D.pad[1]];
        if (D.cpu) inputs[1 - D.humanIndex] = D.cpu(D.sim);
        CM.fighter.step(D.sim, inputs);
        if (D.sim.ev.length) ev = ev.concat(D.sim.ev);
      }
      drawStage(D);
      if (ev.length) fightEvents(D, ev, true);
      setHp(D.A, D.sim.f[0].hp, D.max[0], true); setHp(D.B, D.sim.f[1].hp, D.max[1], true);
      const sec = Math.max(0, Math.ceil((CM.fighter.FIGHT.TIME - D.sim.t) / 60));
      if (D.badgeN.textContent !== String(sec)) { D.badgeN.textContent = String(sec); D.badgeN.parentNode.classList.toggle('is-low', sec <= 5); }
      if (D.sim.over) endLive(D);
    };
    D.raf = requestAnimationFrame(frame);
  }
  function setPaused(D, on) {
    if (D.stage !== 'fight' || D.sim.over || D.paused === on) return;
    D.paused = on;
    D.held = [0, 0];
    D.pad = [0, 0];
    D.body.querySelectorAll('.fl-btn.is-down').forEach(b => b.classList.remove('is-down'));
    D.pauseBtn.textContent = CM.t(on ? 'moments.duel.resume' : 'moments.duel.pause');
    if (on) { D.running = false; cancelAnimationFrame(D.raf); callOut(D, CM.t('moments.call.paused'), 'is-paused', 300, true); }
    else { D.callText.getAnimations().forEach(a => a.cancel()); D.callText.style.opacity = ''; go(D); }
  }
  function stopLive(D) {
    D.running = false;
    cancelAnimationFrame(D.raf);
    if (D.keyDown) { removeEventListener('keydown', D.keyDown, true); removeEventListener('keyup', D.keyUp, true); removeEventListener('blur', D.blur); document.removeEventListener('visibilitychange', D.hidden); D.keyDown = null; }
  }
  function endLive(D) {
    stopLive(D);
    D.stage = 'ending';
    drawStage(D);
    const ko = D.sim.end === 'ko';
    callOut(D, CM.t(ko ? 'moments.call.ko' : 'moments.call.time'), ko ? 'is-ko' : 'is-time', 900, true);
    CM.fx.cue(ko ? 'fight-ko' : 'fight-time');
    shake(D, 10);
    const h2 = D.sim.f.map(f => f.hp);
    later(() => { if (duel === D) CM.session.duelEnd(D.sim.over, h2, D.sim.end); }, reduced() ? 300 : 900);
  }
  // ---- picks (online; local picks mode) ----
  function showChoose() {
    const D = duel;
    D.stage = 'choose';
    D.F.forEach(f => { f.pick.textContent = ''; });
    D.stage$.classList.remove('is-revealed');
    D.prompt.textContent = CM.t('moments.duel.choose', {chooseSeat: D.seat});
    D.round.textContent = CM.t('moments.duel.round', {round: D.d.round, total: DUEL_ROUNDS});
    D.badgeN.textContent = String(Math.min(D.d.round, DUEL_ROUNDS));
    showView('choose');
    if (!reduced()) D.views.choose.animate([{opacity: 0, transform: 'translateY(10px)'}, {opacity: 1, transform: 'none'}], {duration: 240, easing: ease().enter});
    D.gestureButtons[0].focus({preventScroll: true});
  }
  // Online: the other seat is choosing. `sealed` means our own pick is in and stays hidden.
  function showWaiting(seat, sealed) {
    const D = duel;
    D.stage = 'waiting';
    D.round.textContent = CM.t('moments.duel.round', {round: D.d.round, total: DUEL_ROUNDS});
    D.badgeN.textContent = String(Math.min(D.d.round, DUEL_ROUNDS));
    D.passKicker.textContent = CM.t(sealed ? 'moments.duel.sealed' : 'moments.duel.pending');
    D.passTitle.textContent = CM.t('moments.duel.waiting', {waitSeat: seat});
    D.passHint.textContent = CM.t(sealed ? 'moments.duel.stay.hidden' : 'moments.duel.choosing.secret', {waitSeat: seat});
    D.passGo.hidden = true;
    showView('pass');
  }
  function roundLine(a, b) {
    if (a === b) return a === 1 ? CM.t('moments.round.both.guard') : CM.t('moments.round.both.chose', {gesture: gName(a), n: a === 2 ? 4 : 2});
    const win = b === (a + 1) % 3 ? a : b, lose = win === a ? b : a;
    return CM.t('moments.round.beats', {win: gName(win), lose: gName(lose)});
  }
  // The duel's result sentence (time: it ended on the clock or after the last round).
  function duelLine(d, time, max) {
    const won = d.outcome === 'capture won', pct = i => Math.round(100 * Math.max(0, d.h[i]) / max[i]);
    const p = {attackerSeat: d.attacker, defenderSeat: d.defender, sq: d.hidden ? '??' : square(d.to), aPct: pct(0), dPct: pct(1)};
    return CM.t(time ? (won ? 'moments.duel.time.won' : 'moments.duel.time.held') : (won ? 'moments.duel.won' : 'moments.duel.held'), p);
  }
  // Act one round out: fighters close in, the sim plays both picks, then the event's numbers stand.
  function actRound(D, a, b, before, d, done) {
    const S = D.sim, FIGHT = CM.fighter.FIGHT, KEY = CM.fighter.KEY;
    S.over = null; S.end = null; S.stop = 0; S.t = 0;
    S.f.forEach((f, i) => { Object.assign(f, {x: 500 + (i ? 70 : -70), y: 0, vy: 0, vx: 0, dir: i ? -1 : 1, act: 'idle', at: 0, prev: 0, hit: false, hp: 99}); });
    D.F[0].pick.textContent = gName(a); D.F[1].pick.textContent = gName(b);
    D.stage$.classList.add('is-revealed');
    const key = p => p === 1 ? KEY.D : p === 0 ? KEY.A : KEY.B;
    const settleRound = () => {
      S.f.forEach((f, i) => { f.hp = d.h[i]; f.act = d.h[i] <= 0 ? 'ko' : 'idle'; f.x = FIGHT.START[i]; f.dir = i ? -1 : 1; });
      if (d.stage === 'done' && d.h[0] > 0 && d.h[1] > 0) S.f[d.outcome === 'defended' ? 0 : 1].act = 'ko';
      drawStage(D);
      [0, 1].forEach(i => { if (d.hit && d.hit[i]) floatNum(D, place(D, S.f[i]).x, D.stage$.clientHeight * .3, `\u2212${d.hit[i]}`, d.hit[i] >= 4 ? 'is-special' : ''); });
      setHp(D.A, d.h[0], D.max[0], true); setHp(D.B, d.h[1], D.max[1], true);
      done();
    };
    if (reduced()) { settleRound(); return; }
    D.acting = true;
    let tick = 0;
    const run = () => {
      if (duel !== D) return;
      for (let n = 0; n < 2 && tick < 56; n++, tick++) {
        CM.fighter.step(S, [a, b].map(p => (p === 1 || tick === 0) ? key(p) : 0));
        if (S.ev.length) fightEvents(D, S.ev, false);
      }
      drawStage(D);
      if (tick < 56) later(run, 33);
      // Events that arrived while the round played (online, the other seat may already be choosing) replay after it.
      else later(() => { D.acting = false; if (duel === D) { settleRound(); for (const q of D.queue.splice(0)) if (duel === D) onDuel(q); } }, 120);
    };
    drawStage(D);
    later(run, 120);
  }
  function onDuel(d) {
    if (CM.match.spectator) return;
    if (!duel) openDuel(d);
    if (duel.acting && !duel.live) { duel.queue.push(d); return; }
    const D = duel;
    D.d = d; D.seat = d.seat;
    if (D.live) {
      if (d.stage === 'choose' && !D.stage) { startLive(D); return; }
      if (d.stage !== 'done') return;
      D.stage = 'done';
      D.line.textContent = duelLine(d, d.end === 'time', D.max);
      D.sub.textContent = CM.t('moments.duel.health.line', {a: Math.max(0, d.h[0]), b: Math.max(0, d.h[1])});
      setContinue(D);
      showView('result');
      return;
    }
    if (online() && (d.stage === 'choose' || d.stage === 'sealed')) {
      if (d.seat === CM.match.seat) showChoose(); else showWaiting(d.seat, d.stage === 'sealed');
      return;
    }
    if (d.stage === 'choose') { showChoose(); return; }
    if (d.stage === 'sealed') {
      D.passKicker.textContent = CM.t('moments.duel.sealed');
      D.passHint.textContent = CM.t('moments.duel.hand.over');
      D.passGo.hidden = false;
      D.stage = 'sealed';
      D.passTitle.textContent = CM.t('moments.curtain.pass', {toSeat: d.seat});
      D.passGo.textContent = CM.t('moments.duel.im.choose', {toSeat: d.seat});
      showView('pass');
      D.passGo.focus({preventScroll: true});
      return;
    }
    const [a, b] = d.last;
    D.stage = d.stage === 'done' ? 'acting-done' : 'acting';
    D.round.textContent = d.stage === 'done' ? CM.t(d.end === 'time' ? 'moments.call.time' : 'moments.duel.final.round') : CM.t('moments.duel.round', {round: d.round - 1, total: DUEL_ROUNDS});
    D.prompt.textContent = '';
    showView('fight');
    D.pauseBtn.hidden = true;
    const g = gen;
    actRound(D, a, b, null, d, () => {
      if (duel !== D || g !== gen) return;
      D.stage = d.stage;
      if (d.stage === 'round') {
        D.line.textContent = roundLine(a, b);
        D.sub.textContent = CM.t('moments.duel.round.sub', {attackerSeat: d.attacker, hitA: d.hit ? d.hit[0] : 0, defenderSeat: d.defender, hitB: d.hit ? d.hit[1] : 0, firstSeat: d.seat});
        D.next.textContent = online() ? CM.t('moments.duel.next.round', {round: d.round}) : CM.t('moments.duel.next.pass', {round: d.round, toSeat: d.seat});
        D.next.disabled = false;
      } else {
        const ko = d.end !== 'time';
        callOut(D, CM.t(ko ? 'moments.call.ko' : 'moments.call.time'), ko ? 'is-ko' : 'is-time', 900, true);
        CM.fx.cue(ko ? 'fight-ko' : 'fight-time');
        D.line.textContent = duelLine(d, !ko, D.max);
        D.sub.textContent = roundLine(a, b);
        setContinue(D);
        // Online the clock runs on, so the result does not wait for a tap forever.
        if (online()) later(() => { if (duel === D && D.stage === 'done') finishDuel(); }, 6000);
      }
      showView('result');
      D.next.focus({preventScroll: true});
    });
  }
  // After the result the duel stays up until the move has settled ('handoff' or 'over' arrived).
  function setContinue(D) {
    const ready = !!D.pending || online();
    D.next.disabled = !ready;
    D.next.textContent = CM.t(ready ? 'moments.duel.continue' : 'moments.duel.resolving');
    if (ready && (!document.activeElement || document.activeElement === document.body || D.handle.element.contains(document.activeElement))) D.next.focus({preventScroll: true});
  }
  function settleDuel(kind, d, g) {
    if (online() && kind === 'handoff') return;
    duel.pending = {kind, d, g};
    if (duel.stage === 'done') setContinue(duel);
  }
  // Pass & Play: the fight closes onto the board, which shows the capture (or the repelled attacker) and any card
  // effect for a beat (fx.js holds them until the fight layer has gone), then the curtain rises as after any move.
  // The hand has already dropped on 'handoff' and the board keeps the mover's view until the curtain covers it.
  // Game over swaps straight to its dialog.
  const DUEL_RESULT_MS = 1500;
  function finishDuel() {
    const D = duel, p = D && D.pending;
    if (!p && D && online() && D.stage === 'done') { duel = null; cover('duel', false); D.handle.close(); flush(); return; }
    if (!p) return;
    duel = null;
    if (p.kind === 'solo') {
      D.handle.close().then(() => { if (p.g === gen) p.d(); });
      return;
    }
    cover('duel', false);
    D.handle.close();
    const blast = CM.fx?.bombDuration(CM.match.lastMove) || 0;
    if (p.kind === 'handoff') later(() => whenFree(() => openCurtain(p.d, p.g)), Math.max(DUEL_RESULT_MS, blast));
    else if (blast) later(() => showOver(p.d, p.g), blast);
    else showOver(p.d, p.g);
    flush();
  }

  // The table provides the move's queued settle callback. Continue releases the board presentation first.
  function afterSoloDuel(resume) {
    if (duel && duel.stage === 'done') settleDuel('solo', resume, gen);
    else resume();
  }

  function introSolo(seat, after) {
    return openDialog({title: CM.t('solo.assigned', {assignedSeat: seat}), body: h('p', '', CM.t('solo.white.opens')),
      className: 'mo-solo-intro', dismissible: false,
      actions: [{label: CM.t('moments.duel.continue'), kind: 'primary', onClick: (_e, handle) => handle.closed.then(after)}]});
  }

  // ---------------------------------------------------------------- promotion
  function openPromo(d) {
    closePromo(false);
    const s = CM.match.s;
    const white = s ? s.turn === 'White' : true;
    const order = ['q', 'n', 'r', 'b'].filter(p => d.choices.includes(p));
    const el = h('div', 'mo-promo');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', CM.t('moments.promo.title'));
    const scrim = h('div', 'mo-promo__scrim');
    scrim.addEventListener('pointerdown', e => { e.preventDefault(); CM.session.promote(null); });
    const strip = h('div', 'mo-promo__strip');
    const choices = order.map(p => {
      const b = button('mo-promo__piece', null, () => CM.session.promote(p));
      b.dataset.piece = p;
      b.setAttribute('aria-label', CM.t('moments.promo.to', {promoPiece: p}));
      b.innerHTML = chessman(white ? p.toUpperCase() : p);
      if (s?.mode === 'oblivion') {
        const odds = oblivionRouteOdds(s, d.from, d.to, CM.session.armed(), p);
        const text = CM.oblivionOddsText(odds);
        b.setAttribute('aria-label', b.getAttribute('aria-label') + '. ' + text);
        b.append(h('span', 'mo-promo__odds', odds.length > 1 ? CM.t('table.oblivion.percent-range', {min: odds[0], max: odds.at(-1)}) : CM.t('table.oblivion.percent', {n: odds[0]})));
      }
      return b;
    });
    const cancel = button('mo-promo__cancel', null, () => CM.session.promote(null));
    cancel.setAttribute('aria-label', CM.t('moments.promo.cancel'));
    cancel.innerHTML = svg('<path d="M20 20 44 44M44 20 20 44"/>', 'mo-promo__x');
    strip.append(...choices, cancel);
    el.append(scrim, strip);
    root.append(el);
    const items = [...choices, cancel];
    const P = promo = {el, strip, items, to: d.to, opener: document.activeElement, up: false};
    const place = () => {
      const sq = CM.table && CM.table.squareRect ? CM.table.squareRect(d.to) : null;
      const board = CM.table && CM.table.boardRect ? CM.table.boardRect() : null;
      let size, left, top, up = false;
      if (sq && sq.width) {
        size = sq.width;
        const total = size * choices.length + Math.max(36, size * .5);
        up = board ? sq.top + sq.height / 2 > board.top + board.height / 2 : sq.top > innerHeight / 2;
        left = sq.left;
        top = up ? sq.bottom - total : sq.top;
        el.classList.remove('is-centred');
      } else {
        size = Math.max(52, Math.min(84, innerHeight / 6));
        const total = size * choices.length + Math.max(36, size * .5);
        left = innerWidth / 2 - size / 2;
        top = Math.max(8, innerHeight / 2 - total / 2);
        el.classList.add('is-centred');
      }
      P.up = up;
      strip.classList.toggle('is-up', up);
      strip.style.setProperty('--sq', `${size}px`); // i18n-ok: CSS pixel value
      strip.style.left = `${left}px`; // i18n-ok: CSS pixel value
      strip.style.top = `${top}px`; // i18n-ok: CSS pixel value
    };
    P.place = place;
    place();
    addEventListener('resize', place);
    el.addEventListener('keydown', e => {
      const i = items.indexOf(document.activeElement);
      const step = k => { e.preventDefault(); items[(Math.max(0, i) + k + items.length) % items.length].focus(); };
      if (e.key === 'Escape') { e.preventDefault(); CM.session.promote(null); } // i18n-ok: key name
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') step(P.up ? -1 : 1);
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') step(P.up ? 1 : -1);
      else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); } // i18n-ok: key name
      else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); } // i18n-ok: key name
      else if (e.key === 'Tab') step(e.shiftKey ? -1 : 1); // i18n-ok: key name
    });
    if (!reduced()) strip.animate([{opacity: 0, transform: `scaleY(.6)`}, {opacity: 1, transform: 'none'}], {duration: 150, easing: ease().enter});
    else strip.animate([{opacity: 0}, {opacity: 1}], {duration: 120});
    choices[0].focus({preventScroll: true});
  }
  function closePromo(restore = true) {
    const P = promo;
    if (!P) return;
    promo = null;
    removeEventListener('resize', P.place);
    P.el.remove();
    if (restore && P.opener && P.opener.isConnected && P.opener !== document.body) P.opener.focus({preventScroll: true});
  }

  // ---------------------------------------------------------------- game over
  // Result wording shared with the table (common.md "Result wording").
  const HOWS = ['checkmate', 'time', 'resignation', 'abandoned', 'stalemate', 'agreement', 'repetition'];
  function describe(result) {
    const p = CM.i18n.parseResult(result), how = p.how;
    const key = how === 'threefold repetition' ? 'repetition' : how;
    const words = form => !how ? '' : HOWS.includes(key) ? CM.t(`result.${form}.${key}`) // i18n-ok: string-table key built from the result form
      : cards[how] ? CM.cardName(how) : CM.t(`result.${form}.other`, {how}); // i18n-ok: string-table key built from the result form
    const out = {detail: words('how'), lead: words('lead'), army: p.army, winner: p.winner, draw: p.draw, how};
    const namedWinner = CM.match.names[p.winner] || (solo() && p.winner === enemy(CM.match.humanSeat));
    out.headline = p.winner ? (namedWinner ? CM.t('result.player.wins', {player: CM.playerName(p.winner)}) : CM.t('result.wins', {winnerSeat: p.winner})) : p.draw ? CM.t('result.draw') : p.raw ? CM.t('result.over') : '';
    return out;
  }
  function showOver(d, g) {
    if (g !== gen || CM.match.phase !== 'over') return;
    const v = describe(d.result);
    const winner = v.winner;
    const M = CM.match;
    const body = h('div', 'mo-over');
    if (winner) {
      const crown = h('div', 'mo-over__crown');
      crown.innerHTML = chessman(army(winner) === 'White' ? 'K' : 'k');
      body.append(crown);
    }
    body.append(h('p', 'mo-over__how', v.lead + (v.army ? ' \u00b7 ' + CM.t('result.commanding', {commandArmy: v.army}) : '')));
    const scores = h('div', 'mo-over__scores');
    for (const seat of ['White', 'Black']) {
      const tile = h('div', 'mo-score' + (seat === winner ? ' is-winner' : ''));
      const label = h('bdi', 'mo-score__seat', CM.playerName(seat));
      if (CM.session.playerSeat()) {
        const mark = h('span', 'mo-score__mark');
        mark.innerHTML = chessman(seat === 'White' ? 'K' : 'k');
        mark.setAttribute('aria-label', CM.seatName(seat));
        tile.append(mark);
      }
      tile.append(label, h('span', 'mo-score__pts tabular', String(M.scores[seat] || 0)), h('span', 'mo-score__unit', CM.t('moments.over.points')));
      scores.append(tile);
    }
    body.append(scores);
    if (CM.match.spectator) {
      openDialog({title: v.headline, body, dismissible: true, className: 'mo-over-dialog', actions: [
        {label: CM.t('online.watch.leave'), kind: 'quiet', onClick: leaveRoom},
        {label: CM.t('shell.close'), kind: 'primary'}
      ]});
      return;
    }
    if (online()) { showOverOnline(v, body); return; }
    const handle = openDialog({title: v.headline, body, dismissible: false, className: 'mo-over-dialog', actions: [
      {label: CM.t('moments.over.title'), kind: 'quiet', onClick: () => { CM.session.quit(); CM.shell.go('title'); }},
      {label: CM.t('moments.over.rematch'), kind: 'primary', onClick: ev => {
        const btn = ev.currentTarget;
        if (btn.disabled) return false;
        btn.disabled = true;
        if (M.humanSeat ? CM.session.rematchSolo() : CM.session.start()) return undefined;
        btn.disabled = false;
        CM.shell.toast(CM.t('moments.over.decks'));
        return false;
      }}
    ]});
    const title = handle.element.querySelector('.cm-dialog__title');
    const how = body.querySelector('.mo-over__how');
    if (title && how) how.before(title);
  }

  function showOverOnline(v, body) {
    const wait = h('p', 'mo-over__wait');
    wait.setAttribute('role', 'status');
    body.append(wait);
    const room = CM.online.state();
    let updateWatch = null;
    if (room.lobby?.host === CM.match.seat) {
      const group = h('div', 'setup__seg setup__seg--kind online__visibility');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', CM.t('online.watch.visibility'));
      const choices = ['off','code','public'].map(id => {
        const control = button('btn btn--quiet', CM.t('online.watch.' + id), () => CM.online.setWatchVisibility(id));
        group.append(control);
        return {id,control};
      });
      body.append(h('p', 'mo-over__wait', CM.t('online.watch.rematch')), group);
      const sync = () => {
        const state = CM.online.state();
        for (const {id,control} of choices) {
          control.disabled = state.state !== 'lobby';
          control.setAttribute('aria-pressed', String(id === state.lobby?.watch));
        }
      };
      sync();
      updateWatch = CM.bus.on('net', sync);
    }
    const handle = openDialog({title: v.headline, body, dismissible: false, className: 'mo-over-dialog', actions: [
      {label: CM.t('moments.menu.leave.room'), kind: 'quiet', onClick: () => { leaveRoom(); }},
      {label: CM.t('moments.over.rematch'), kind: 'primary', onClick: ev => {
        const btn = ev.currentTarget;
        if (btn.disabled) return false;
        const next = enemy(CM.match.seat); // colours swap for the next match
        if (!CM.decks.ready(next) || !CM.online.ready(CM.decks.get(next))) {
          CM.shell.toast(CM.t('moments.over.decks'));
          return false;
        }
        btn.disabled = true;
        wait.textContent = CM.t('moments.over.wait.friend');
        return false;
      }}
    ]});
    const title = handle.element.querySelector('.cm-dialog__title');
    const how = body.querySelector('.mo-over__how');
    if (title && how) how.before(title);
    if (updateWatch) handle.closed.then(updateWatch);
  }

  // ---------------------------------------------------------------- online: leaving, connection states
  function leaveRoom() {
    leaving = true; onlineActive = false;
    clearTimeout(reconTimer); reconTimer = 0;
    CM.online.leave();
    CM.session.quit();
    CM.shell.go('title');
  }
  const REASONS = {
    expired: 'moments.reason.expired', abandoned: 'moments.reason.abandoned', left: 'moments.reason.left', friend_left: 'moments.reason.abandoned',
    gone: 'moments.reason.gone', replaced: 'moments.reason.replaced', server: 'moments.reason.server'
  };
  function reasonCopy(code) {
    const copy = CM.screens && CM.screens.online && CM.screens.online.copy;
    return (copy && code && copy(code)) || (Object.prototype.hasOwnProperty.call(REASONS, code) && CM.t(REASONS[code])) || CM.t('moments.reason.closed');
  }
  function closeRecon() {
    clearTimeout(reconTimer); reconTimer = 0;
    const r = recon; recon = null;
    if (r) r.close();
  }
  function onNet(d) {
    if (!onlineActive || leaving) return;
    if (d.state === 'reconnecting') {
      if (reconTimer || recon) return;
      reconTimer = setTimeout(() => {
        reconTimer = 0;
        if (!onlineActive) return;
        const watching = CM.match.spectator;
        const body = watching ? '' : h('p', 'mo-confirm', CM.t('moments.recon.body'));
        const handle = recon = openDialog({title: CM.t('moments.recon.title'), body, dismissible: false, className: 'mo-reconnect-dialog', actions: [
          {label: CM.t(watching ? 'online.watch.leave' : 'moments.menu.leave.match'), kind: watching ? 'quiet' : 'danger', onClick: leaveRoom}
        ]});
        handle.closed.then(() => { if (recon === handle) recon = null; });
      }, 3000);
    } else if (d.state === 'playing' || d.state === 'lobby') {
      closeRecon();
    } else if (d.state === 'closed') {
      closeRecon();
      onlineActive = false;
      const code = d.reason || (d.error && d.error.code) || null;
      openDialog({title: CM.t('moments.closed.title'), body: h('p', 'mo-confirm', reasonCopy(code)), dismissible: false, className: 'mo-closed-dialog', actions: [
        {label: CM.t('moments.over.title'), kind: 'primary', onClick: () => { CM.session.quit(); CM.shell.go('title'); }}
      ]});
    }
  }

  // ---------------------------------------------------------------- pause menu and how to play
  function confirm(title, text, label, act) {
    openDialog({title, body: `<p class="mo-confirm">${CM.esc(text)}</p>`, dismissible: true, actions: [
      {label: CM.t('moments.menu.keep.playing'), kind: 'quiet'},
      {label, kind: 'danger', onClick: act}
    ]});
  }

  function confirmDraw(offer) {
    const seat = enemy(offer.from);
    openDialog({title: CM.t('moments.draw.title', {responseSeat: seat}),
      body: h('p', 'mo-confirm', CM.t('moments.draw.from', {offerSeat: offer.from})),
      dismissible: true, className: 'mo-draw-dialog', actions: [
        {label: CM.t('moments.draw.decline'), kind: 'quiet', autofocus: true, onClick: () => { CM.session.respondDraw(offer.id, false); }},
        {label: CM.t('moments.draw.accept'), kind: 'primary', onClick: () => { CM.session.respondDraw(offer.id, true); }}
      ]});
  }

  function paintDrawButton(b = dlg?.element.querySelector('[data-request-draw]')) {
    if (!b) return;
    const M = CM.match, offer = M.drawOffer, waiting = offer && offer.from === M.seat;
    b.textContent = CM.t(waiting ? 'moments.draw.pending' : offer ? 'moments.draw.respond' : 'moments.draw.request');
    b.disabled = M.phase !== 'play' || !!waiting;
  }

  function matchMenuNote() {
    if (CM.session.openingClockHeld()) return CM.t('moments.menu.clock.waiting');
    return online() ? CM.t('moments.menu.online') : CM.t('moments.menu.to.move', {moverSeat: CM.session.activeSeat()});
  }

  function paintMatchMenu() {
    const note = dlg?.element.querySelector('.mo-menu__note');
    if (note) note.textContent = matchMenuNote();
    paintDrawButton();
  }

  function drawButton() {
    const b = button('btn btn--quiet mo-menu__btn', null, () => {
      if (CM.match.drawOffer) confirmDraw(CM.match.drawOffer);
      else if (CM.session.offerDraw()) {
        if (online()) dlg?.close();
        else if (CM.match.drawOffer) confirmDraw(CM.match.drawOffer);
      }
    });
    b.dataset.requestDraw = '';
    paintDrawButton(b);
    return b;
  }

  function onDrawOffer(offer) {
    paintDrawButton();
    if (!offer && dlg?.element.classList.contains('mo-draw-dialog')) dlg.close();
    if (offer && online() && offer.from !== CM.match.seat) {
      CM.shell.toast(CM.t('moments.draw.notice', {offerSeat: offer.from}), {ms: 5000});
    }
  }
  // Sound row for both match menus (docs/review/fx-plan.md): Off / Low / Medium / High in a gliding group.
  function soundRow() {
    const row = h('div', 'mo-menu__sound');
    if (!CM.sound) return row;
    const label = h('span', 'mo-menu__sound-label', CM.t('moments.menu.sound'));
    label.id = 'mo-sound-label';
    const group = h('div', 'segmented mo-menu__seg');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-labelledby', 'mo-sound-label');
    const names = {off: 'moments.sound.off', low: 'moments.sound.low', medium: 'moments.sound.medium', high: 'moments.sound.high'};
    const paint = () => { for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.sound === CM.sound.level())); };
    for (const lv of CM.sound.levels) {
      const b = button('', CM.t(names[lv]), () => { CM.sound.set(lv); paint(); if (lv !== 'off') CM.sound.play('cast', 2); });
      b.dataset.sound = lv;
      group.append(b);
    }
    paint();
    row.append(label, group);
    requestAnimationFrame(() => {
      if (!row.isConnected) return;
      const off = CM.motion.glide(group);
      if (dlg) dlg.closed.then(off);
    });
    return row;
  }
  // Language row for both match menus (docs/design/i18n.md section 2): English / \u4e2d\u6587 in a gliding group.
  // The language names are written in their own language. Switching reopens the menu in the new language.
  function langRow() {
    const row = h('div', 'mo-menu__sound mo-menu__lang');
    const label = h('span', 'mo-menu__sound-label', CM.t('menu.language'));
    label.id = 'mo-lang-label';
    const group = h('div', 'segmented mo-menu__seg');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-labelledby', 'mo-lang-label');
    for (const lang of CM.i18n.langs) {
      const b = button('', CM.t('lang.name.' + lang), () => { CM.i18n.set(lang); });
      b.dataset.lang = lang;
      b.lang = CM.i18n.htmlLang(lang);
      b.setAttribute('aria-pressed', String(lang === CM.i18n.lang()));
      group.append(b);
    }
    row.append(label, group);
    requestAnimationFrame(() => {
      if (!row.isConnected) return;
      const off = CM.motion.glide(group);
      if (dlg) dlg.closed.then(off);
    });
    return row;
  }
  // A language switch while the menu is open: reopen it in the new language, focus on the chosen language.
  function relang() {
    const el = document.getElementById('dialog');
    if (!el || !el.open || !el.classList.contains('mo-menu-dialog')) return;
    pause();
    const b = el.querySelector(`.mo-menu__lang [data-lang="${CM.i18n.lang()}"]`);
    if (b) b.focus({preventScroll: true});
  }
  function pause() {
    const M = CM.match;
    const body = h('div', 'mo-menu');
    if (online()) return onlineMenu();
    const live = M.phase === 'play' || M.phase === 'promote';
    if (live) body.append(h('p', 'mo-menu__note', matchMenuNote()));
    const resume = button('btn btn--primary btn--large mo-menu__btn', CM.t('moments.menu.resume'), () => dlg && dlg.close());
    const how = button('btn btn--quiet mo-menu__btn', CM.t('moments.menu.how.to'), () => howToPlay({back: pause}));
    body.append(resume, how);
    if (CM.shell.fullscreen.supported()) {
      const fs = button('btn btn--quiet mo-menu__btn', CM.t(CM.shell.fullscreen.active() ? 'moments.menu.exit.fullscreen' : 'moments.menu.fullscreen'));
      fs.dataset.fullscreen = '';
      fs.setAttribute('aria-pressed', String(CM.shell.fullscreen.active()));
      body.append(fs);
    }
    const resign = button('btn btn--quiet mo-menu__btn mo-menu__btn--danger', CM.t('moments.menu.resign'), () => {
      const seat = CM.session.playerSeat() || CM.session.activeSeat();
      confirm(CM.t('moments.menu.resign.title'), CM.t('moments.menu.concedes', {loserSeat: seat, winnerSeat: enemy(seat)}), CM.t('moments.menu.resign'), () => { CM.session.resign(); });
    });
    resign.disabled = !live && M.phase !== 'place' && !(M.humanSeat && !M.result && ['opening', 'resolving'].includes(M.phase));
    const quit = button('btn btn--quiet mo-menu__btn', CM.t('moments.menu.quit.title'), () => {
      confirm(CM.t('moments.menu.quit.confirm.title'), CM.t('moments.menu.quit.confirm'), CM.t('moments.menu.quit'), () => { CM.session.quit(); CM.shell.go('title'); });
    });
    body.append(resign);
    if (!solo()) body.append(drawButton());
    body.append(quit, soundRow(), langRow());
    return openDialog({title: CM.t('moments.menu.title'), body, actions: [], dismissible: true, className: 'mo-menu-dialog'});
  }
  function onlineMenu() {
    const M = CM.match;
    const body = h('div', 'mo-menu');
    const live = M.phase !== 'over' && M.phase !== 'idle';
    if (!M.spectator) body.append(h('p', 'mo-menu__note', matchMenuNote()));
    body.append(button('btn btn--primary btn--large mo-menu__btn', CM.t('moments.menu.resume'), () => dlg && dlg.close()));
    body.append(button('btn btn--quiet mo-menu__btn', CM.t('moments.menu.how.to'), () => howToPlay({back: pause})));
    if (CM.shell.fullscreen.supported()) {
      const fs = button('btn btn--quiet mo-menu__btn', CM.t(CM.shell.fullscreen.active() ? 'moments.menu.exit.fullscreen' : 'moments.menu.fullscreen'));
      fs.dataset.fullscreen = '';
      fs.setAttribute('aria-pressed', String(CM.shell.fullscreen.active()));
      body.append(fs);
    }
    if (M.spectator) {
      body.append(button('btn btn--quiet mo-menu__btn', CM.t('online.watch.leave'), leaveRoom), soundRow(), langRow());
      return openDialog({title: CM.t('online.watch.watching'), body, actions: [], dismissible: true, className: 'mo-menu-dialog'});
    }
    const resign = button('btn btn--quiet mo-menu__btn mo-menu__btn--danger', CM.t('moments.menu.resign'), () => {
      confirm(CM.t('moments.menu.resign.title'), CM.t('moments.menu.you.concede', {winnerSeat: enemy(M.seat)}), CM.t('moments.menu.resign'), () => { CM.session.resign(); });
    });
    resign.disabled = !live;
    const leave = button('btn btn--quiet mo-menu__btn', CM.t(live ? 'moments.menu.leave.match' : 'moments.menu.leave.room'), () => {
      if (!live) { leaveRoom(); return; }
      confirm(CM.t('moments.menu.leave.confirm.title'), CM.t('moments.menu.leave.confirm'), CM.t('moments.menu.leave.match'), leaveRoom);
    });
    body.append(resign, drawButton(), leave, soundRow(), langRow());
    const rtt = CM.online.state().rtt;
    if (Number.isFinite(rtt)) body.append(h('p', 'mo-menu__rtt', CM.t('moments.menu.rtt', {rtt: Math.round(rtt)})));
    return openDialog({title: CM.t('moments.menu.title'), body, actions: [], dismissible: true, className: 'mo-menu-dialog'});
  }
  const HOW = [
    {title: 'moments.how.1.title', text: 'moments.how.1.text',
      art: '<rect x="6" y="10" width="40" height="40" rx="3" fill="#ebecd0"/><path d="M6 20h10v10H6zM26 20h10v10H26zM16 30h10v10H16zM36 30h10v10H36zM16 10h10v10H16zM36 10h10v10H36zM6 40h10v10H6zM26 40h10v10H26z" fill="#739552"/><path d="M21 44V24" stroke="#1b2420" stroke-width="3" stroke-linecap="round"/><path d="m15 29 6-7 6 7" fill="none" stroke="#1b2420" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="44" y="22" width="16" height="22" rx="3" fill="#17382b" stroke="#f4c14f" stroke-width="2" transform="rotate(10 52 33)"/>'},
    {title: 'moments.how.2.title', text: 'moments.how.2.text',
      art: '<rect x="4" y="12" width="22" height="30" rx="3" fill="#fbf1d9" stroke="#e7a23b" stroke-width="2"/><path d="M9 20h12M9 25h8" stroke="#5c6a61" stroke-width="2" stroke-linecap="round"/><path d="M28 27h10" stroke="#f4c14f" stroke-width="3" stroke-linecap="round"/><path d="m35 22 5 5-5 5" fill="none" stroke="#f4c14f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="42" y="16" width="20" height="20" fill="#739552"/><path d="m52 19 7 7-7 7-7-7Z" fill="#f4c14f" stroke="#1b2420" stroke-width="1.5"/>'},
    {title: 'moments.how.3.title', text: 'moments.how.3.text',
      art: '<path d="m40 8 3 8 8-3-4 8 8 3-8 3 4 8-8-3-3 8-3-8-8 3 4-8-8-3 8-3-4-8 8 3Z" fill="#e05a4a" opacity=".85"/><rect x="10" y="22" width="30" height="30" rx="6" fill="#fffaf0" stroke="#1b2420" stroke-width="2.5"/><g fill="#1b2420"><circle cx="18" cy="30" r="2.6"/><circle cx="32" cy="30" r="2.6"/><circle cx="18" cy="37" r="2.6"/><circle cx="32" cy="37" r="2.6"/><circle cx="18" cy="44" r="2.6"/><circle cx="32" cy="44" r="2.6"/></g>'},
    {title: 'moments.how.4.title', text: 'moments.how.4.text',
      art: '<path d="M4 50h56" stroke="#f4c14f" stroke-width="3" stroke-linecap="round"/><rect x="6" y="6" width="22" height="5" rx="1" fill="#f4c14f" transform="skewX(-14)"/><rect x="38" y="6" width="20" height="5" rx="1" fill="#f4c14f" transform="skewX(14)"/><path d="M14 48V34c0-6 4-10 9-10l3 4-5 3 3 4v13Z" fill="#fff5d9" stroke="#4c4636" stroke-width="2" stroke-linejoin="round"/><path d="M40 48V26h4v3h3v-3h4v3h3v-3h4v22Z" fill="#283a39" stroke="#182724" stroke-width="2" stroke-linejoin="round"/><path d="m30 30 6-4-2 6 5-1-7 7 1-5Z" fill="#e05a4a"/>'}
  ];
  function howToPlay(options) {
    const o = options || {};
    const body = h('div', 'mo-howto');
    if (o.tutorial) {
      const launch = button('btn btn--primary mo-howto__start', CM.t('tutorial.start'), () => {
        if (handle.closing) return;
        handle.close().then(() => {
          if (CM.shell.current() === 'title') CM.shell.go('table', {tutorial: true});
        });
      });
      launch.autofocus = true;
      body.append(launch);
    }
    HOW.forEach((sec, i) => {
      const s = h('section', 'mo-howto__step');
      const art = h('div', 'mo-howto__art');
      art.innerHTML = svg(sec.art, 'mo-howto__svg');
      const text = h('div', 'mo-howto__text');
      text.append(h('h3', 'mo-howto__title', CM.t('moments.how.heading', {n: i + 1, title: CM.t(sec.title)})), h('p', null, CM.t(sec.text)));
      s.append(art, text);
      body.append(s);
    });
    const actions = o.back ? [{label: CM.t('moments.menu.back.menu'), kind: 'quiet', onClick: () => { o.back(); return false; }}] : [];
    actions.push({label: CM.t('moments.menu.got.it'), kind: 'primary'});
    const handle = openDialog({title: CM.t('moments.menu.how.to'), body, actions, dismissible: true, className: 'mo-howto-dialog'});
    if (o.tutorial) handle.element.scrollTop = 0;
    return handle;
  }

  // ---------------------------------------------------------------- wiring
  function reset() {
    gen++;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    queue = [];
    closePromo(false);
    if (banner) banner.after = null;
    endBanner();
    if (duel) { const D = duel; duel = null; D.handle.close(); }
    if (curtain) { const c = curtain; curtain = null; c.leaving = true; c.handle.element.classList.add('is-leaving'); c.handle.close(); }
    if (dlg && /mo-over-dialog|mo-curtain|mo-duel|mo-solo-intro|mo-draw-dialog/.test(dlg.element.className)) dlg.close();
  }
  const handlers = {
    lang: relang,
    handoff(d) {
      if (online()) return;
      const g = gen;
      if (banner && !banner.sweeping) endBanner();
      if (duel) { settleDuel('handoff', d, g); return; }
      later(() => whenFree(() => openCurtain(d, g)), Math.max(180, CM.fx?.bombRemaining() || 0));
    },
    reveal() { paintMatchMenu(); if (banner && !banner.sweeping) endBanner(); if (curtain && !curtain.leaving) dropCurtain(); },
    settled: paintMatchMenu,
    'draw-offer': onDrawOffer,
    world(d) { if (!solo() && !CM.match.spectator) queueBanner(d.id, !!(d && d.opening), d && d.replaced); },
    duel: onDuel,
    promote: openPromo,
    select() { if (promo && CM.match.phase !== 'promote') closePromo(); },
    move() {
      closePromo(false);
      paintMatchMenu();
      if (dlg?.element.classList.contains('mo-draw-dialog')) dlg.close();
    },
    over(d) {
      closePromo(false);
      onDrawOffer(null);
      const g = gen;
      // Online a resignation can end the match mid-duel: nothing to wait for, drop the duel.
      if (duel && (online() || solo()) && duel.d.stage !== 'done' && !duel.queue.some(q => q.stage === 'done')) { const D = duel; duel = null; cover('duel', false); D.handle.close(); }
      if (duel) { settleDuel('over', d, g); return; }
      later(() => whenFree(() => showOver(d, g)), reduced() ? 0 : Math.max(420, CM.fx?.bombRemaining() || 0));
    },
    start(d) {
      reset(); leaving = false; onlineActive = !!(d && d.online);
      onDrawOffer(CM.match.drawOffer);
    },
    quit() { reset(); onlineActive = false; leaving = false; closeRecon(); },
    net: onNet
  };
  CM.layers.moments = {
    mount(el) {
      root = el || document.getElementById('overlay');
      root.classList.add('mo-layer');
      offs = Object.entries(handlers).map(([n, fn]) => CM.bus.on(n, fn));
    },
    unmount() {
      offs.forEach(f => f()); offs = [];
      reset();
      if (root) root.classList.remove('mo-layer');
      root = null;
    }
  };
  CM.moments = {pause, howToPlay, describe, effectText, introSolo, soloWorld, afterSoloDuel};
})();
