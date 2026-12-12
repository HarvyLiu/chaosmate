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
  const PIECE = {p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King', d: 'Dragon'};
  // Duel picks (docs/design/chaos-engine.md section 6.3): Strike beats Guard, Guard beats Special, Special beats Strike.
  const GESTURES = [
    {name: 'Strike', rule: 'beats Guard', icon: '<path d="M44 6h14v14L28 50l-6-6Z"/><path d="m14 40 10 10M10 54l8-8M17 37l10 10"/>'},
    {name: 'Guard', rule: 'beats Special', icon: '<path d="M32 6 52 13v15c0 13-8 23-20 30C20 51 12 41 12 28V13Z"/><path d="M32 14v36M20 26h24"/>'},
    {name: 'Special', rule: 'beats Strike', icon: '<path d="M36 4 20 34h12l-6 26 20-34H34Z"/><path d="M10 14l6 4M54 46l-6-4M8 42l7-2"/>'}
  ];
  const PIPS = {1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9]};
  // Rotation that brings each face to the front (cube faces: 1 front, 6 back, 3 right, 4 left, 2 top, 5 bottom).
  const FACE_TURN = {1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180]};

  let root = null, offs = [], gen = 0;
  const timers = new Set();
  let curtain = null, duel = null, banner = null, promo = null, dlg = null;
  let queue = [];
  let onlineActive = false, leaving = false, recon = null, reconTimer = 0;
  const online = () => !!CM.match.seat;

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
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  // Copy for one effect result (engine applyEffects; M3 stage 2). An extra draw never names the card:
  // the curtain and the other seat's notices are read by the opponent.
  function effectText(e) {
    if (!e) return '';
    // Online the other seat's drawn card arrives as id null with hidden: true (server view.js); null alone is an empty deck.
    if (e.kind === 'draw') return e.id == null && !e.hidden ? 'No card left to draw' : 'Drew an extra card';
    if (e.kind === 'return') return e.id ? `Shuffled ${cardName(e.id)} back into the deck` : '';
    if (e.kind === 'discard') return e.id ? `${e.seat} discarded ${cardName(e.id)}` : `${e.seat} had no card to discard`;
    if (e.kind === 'place') return `Placed a pawn on ${square(e.at)}`;
    // Cards v2 stage 3. A hidden snare is never named to the other seat: online the server sends it to its owner only,
    // and in Pass & Play the curtain is read by the other seat, so the line stays empty there.
    const pn = c => (PIECE[String(c || '').toLowerCase()] || 'piece').toLowerCase();
    if (e.kind === 'trap') return online() && Number.isInteger(e.at) ? `Snare: hidden on ${square(e.at)}` : '';
    if (e.kind === 'spring' && Number.isInteger(e.at)) {
      if (e.result === 'held') return `Your snare on ${square(e.at)} held`;
      if (e.result === 'cleared') return `The king cleared a snare on ${square(e.at)}`;
      return `Snare on ${square(e.at)}: the ${pn(e.piece)} is gone`;
    }
    if (e.kind === 'die' && Number.isInteger(e.at)) return `Plague: the ${pn(e.piece)} on ${square(e.at)} died`;
    if (e.kind === 'convert' && Number.isInteger(e.at)) return `Love Potion: the ${pn(e.piece)} on ${square(e.at)} joins ${e.piece === e.piece.toUpperCase() ? 'White' : 'Black'}`;
    if (e.kind === 'defect' && Array.isArray(e.at)) { const n = Math.max(0, e.at.length - 1); return `Love Potion: the queen defects${n ? ` with ${plural(n, 'follower')}` : ''}`; }
    if (e.kind === 'grow' && Number.isInteger(e.at)) return `Ugly Duckling: the pawn on ${square(e.at)} grew into a ${pn(e.piece)}`;
    // Cards v2 stage 4 (Here Be Dragons): public effects, so both seats read them.
    if (e.kind === 'fuse' && Number.isInteger(e.at)) {
      const [kn, bi] = Array.isArray(e.lost) ? e.lost : [];
      const gone = (Number.isInteger(kn) && kn >= 0 ? `the knight on ${square(kn)}` : '') + (Number.isInteger(kn) && kn >= 0 && Number.isInteger(bi) && bi >= 0 ? ' and ' : '') + (Number.isInteger(bi) && bi >= 0 ? `the bishop on ${square(bi)}` : '');
      return `Here Be Dragons: the knight on ${square(e.at)} becomes a Dragon${gone ? `; ${gone} leave` : ''}`;
    }
    if (e.kind === 'shot' && Number.isInteger(e.at)) return `Blunderbuss: the king shoots the ${pn(e.piece)} on ${square(e.at)}`;
    if (e.kind === 'burn' && Number.isInteger(e.at)) return `The Dragon burns the ${pn(e.piece)} on ${square(e.at)}`;
    if (e.kind === 'scorch' && Number.isInteger(e.at)) return `Fireball: the Dragon on ${square(e.at)} is scorched (${e.n >= 2 ? 2 : 1} of 2)${e.n >= 2 ? ': any piece can capture it now' : ''}`;
    if (e.kind === 'trade') return Number.isInteger(e.a) && Number.isInteger(e.b) ? `Changeling: ${square(e.a)} and ${square(e.b)} traded places` : 'Changeling: no safe trade';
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
    if (e.repeat && (e.key === 'Enter' || e.key === ' ') && (curtain || duel)) { e.preventDefault(); e.stopPropagation(); }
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
    if (!m || m.from == null) return '';
    const who = m.seat + (m.army && m.army !== m.seat ? ` (${m.army} army)` : '');
    return `${who} played ${square(m.from)} → ${square(m.to)}${m.card ? ` with ${cardName(m.card)}` : ''}.`;
  }
  function details(m) {
    const out = [];
    if (m.timeout) out.push('Time ran out: a random move was played');
    if (m.outcome === 'capture won') out.push('Won the duel');
    if (m.outcome === 'defended') out.push('Lost the duel; the attacker fell');
    else if (m.captured) out.push(`Captured a ${PIECE[m.captured.toLowerCase()].toLowerCase()}`);
    // Name the scorer when it is not the mover (a defended duel scores for the defender).
    if (m.gain) out.push(`+${plural(m.gain, 'point')}${m.scorer && m.scorer !== m.seat ? ` to ${m.scorer}` : ''}`);
    // Ashen Foal: the capturing knight leaves a pawn behind (game.js resolveMove: not from the back ranks).
    const foal = m.card === 'phoenix' || !!(CM.match.s && (CM.match.s.laws || []).includes('phoenix')); // Unhinged: a law
    if (foal && m.outcome !== 'defended' && m.captured && m.piece && m.piece.toLowerCase() === 'n' && m.from >= 8 && m.from < 56) out.push(`Left a pawn on ${square(m.from)}`);
    if (m.promo) out.push(`Promoted to a ${PIECE[m.promo].toLowerCase()}`);
    if (m.bonusMs) out.push(`+${Math.round(m.bonusMs / 1000)} s banked`);
    for (const e of m.effects || []) { const t = effectText(e); if (t) out.push(t); }
    // Pandemonium: a move card played under it is a law from now on. Unhinged: lastMove.law says whether it
    // became one and which law it replaced (engine resolveMove).
    const s = CM.match.s, laws = s && s.laws, law = s && s.table === 'unhinged' && s.lastMove ? s.lastMove.law : undefined;
    if (law) out.push(`${cardName(m.card)} is now a law${law.replaces ? `, replacing ${cardName(law.replaces)}` : ''}`);
    else if (law === undefined && m.card && laws && laws[laws.length - 1] === m.card) out.push(`${cardName(m.card)} is now a law`);
    return out.join(' · ');
  }
  function dieNode(value) {
    const wrap = h('div', 'mo-die');
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', `Chaos die shows ${value}`);
    wrap.dataset.value = value;
    const burst = h('div', 'mo-die__burst');
    const cube = h('div', 'mo-die__cube');
    for (let f = 1; f <= 6; f++) {
      const face = h('div', `mo-die__face mo-die__face--${f}`);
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
    const lead = again ? 'Your move again: ' : '';
    if (d.to !== d.army) {
      if (treaty && m.card !== 'swap' && !again) return `You command the ${d.army} army (Treaty).`;
      const card = treaty ? 'the Treaty' : 'Borrowed Banners', how = treaty ? 'from now on' : 'for this one move';
      return `${lead}${card} swapped the armies. You move the ${d.army} army ${how}; it is at the bottom of the board.`;
    }
    if (m.army && m.seat && m.army !== m.seat) return `${lead}${again ? 'the' : 'The'} swap is over. You move your own ${d.army} army again.`;
    return '';
  }
  function buildCurtain(d) {
    const m = d.move || {};
    const body = h('div', 'mo-curtain__content');
    const kicker = h('p', 'mo-kicker mo-kicker--pause', 'Clocks paused');
    const line = swapLine(d), sub = line ? h('p', 'mo-curtain__sub', line) : null;
    const slip = h('div', 'mo-slip');
    slip.append(h('p', 'mo-slip__move', summary(m)));
    const more = details(m);
    if (more) slip.append(h('p', 'mo-slip__more', more));
    if (m.world) {
      const w = h('p', 'mo-slip__world');
      w.append(h('strong', null, `${cardName(m.world)}: `), document.createTextNode(CM.cardText(m.world)));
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
      draw.append(row, h('p', 'mo-caption', `${m.seat} drew a card`));
      stage.append(draw);
      anim.push(start => flyCard(deck, card, start));
    } else if (m.seat) {
      stage.append(h('p', 'mo-caption mo-caption--quiet', `${m.seat}'s deck is empty`));
    }
    // World die (docs/design/chaos-activation.md): m.roll = {die, sides, woke}; a woken id wakes for both players.
    if (m.roll) {
      const six = !!m.roll.woke;
      const block = h('div', 'mo-roll' + (six ? ' is-woke' : ''));
      const die = dieNode(m.roll.die);
      const caption = h('p', 'mo-caption mo-roll__text');
      const result = h('span', six ? 'mo-roll__awake' : null, six ? `${cardName(m.roll.woke)} wakes for both players` : 'No match. World cards stay dormant');
      if (six) result.insertAdjacentHTML('afterbegin', svg('<path d="m32 4 6 18 18-6-12 15 14 11-19 1 1 19-10-16-10 16 1-19-19-1 14-11L4 16l18 6Z"/>', 'mo-roll__spark'));
      caption.append(h('strong', null, `Chaos die: ${m.roll.die}`), result);
      block.append(die.wrap, caption);
      stage.append(block);
      anim.push(start => {
        const at = start + (m.dealt ? 360 : 0);
        tumble(die, caption, six, at);
        if (CM.fx) later(() => CM.fx.cue(six ? 'wake' : 'roll'), at);
      });
    }
    const go = button('btn btn--primary btn--large mo-curtain__go', `I'm ${d.to} — reveal`);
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
    c.handle = openDialog({title: `Pass to ${d.to}`, body: parts.body, actions: [], dismissible: false, className: 'mo-curtain' + (instant ? ' is-instant' : '')});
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
  function showBanner(id, opening, replaced) {
    endBanner();
    const card = cards[id];
    if (!card) return;
    const el = h('div', 'mo-banner' + (reduced() ? ' is-static' : ''));
    el.setAttribute('role', 'status');
    const band = h('div', 'mo-banner__band');
    const text = h('div', 'mo-banner__text');
    text.append(h('p', 'mo-kicker mo-kicker--chaos', opening ? 'This game\'s world' : 'The world changes'), h('p', 'mo-banner__name', CM.cardName(id)), h('p', 'mo-banner__rule', CM.cardText(id)));
    if (cards[replaced]) text.append(h('p', 'mo-banner__replaces', `Replaces ${CM.cardName(replaced)}`));
    band.append(text);
    el.append(band);
    const rect = CM.table && CM.table.boardRect && CM.table.boardRect();
    el.style.top = rect ? `${rect.top + rect.height / 2}px` : '50%';
    const b = banner = {el, sweeping: !reduced(), anim: null};
    const onKey = e => { if (e.key === 'Escape' && banner === b) { e.preventDefault(); endBanner(); } };
    b.offKey = () => document.removeEventListener('keydown', onKey, true);
    document.addEventListener('keydown', onKey, true);
    if (reduced()) {
      band.append(button('btn btn--quiet mo-banner__close', 'Dismiss', endBanner));
    } else {
      band.addEventListener('click', endBanner);
      band.setAttribute('aria-label', `${card[1]}. ${card[2]} Tap to skip.`);
    }
    root.append(el);
    if (!reduced()) {
      b.anim = band.animate([
        {transform: 'translateX(-105%)', offset: 0, easing: ease().enter},
        {transform: 'translateX(0)', offset: .24},
        {transform: 'translateX(0)', offset: .8, easing: ease().exit},
        {transform: 'translateX(105%)', offset: 1}
      ], {duration: 1600, fill: 'both'});
      text.animate([{transform: 'translateX(-40px)'}, {transform: 'none'}], {duration: 700, easing: ease().enter});
      b.anim.finished.then(() => { if (banner === b) endBanner(); }, () => {});
    }
  }
  function endBanner() {
    const b = banner;
    if (!b) return;
    banner = null;
    b.offKey();
    if (b.anim) b.anim.cancel();
    if (b.el) b.el.remove();
    flush();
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
    const el = h('div', `mo-hp mo-hp--${side}`);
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
    bar.el.setAttribute('aria-label', `Health ${Math.max(0, hp)} of ${max}`);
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
    const el = h('p', `fl-keys fl-keys--${side}`);
    el.innerHTML = side === 'a'
      ? `${k('A')}${k('D')} move ${k('W')} jump ${k('S')} guard<br>${k('F')} strike ${k('G')} special`
      : `${k('\u2190')}${k('\u2192')} move ${k('\u2191')} jump ${k('\u2193')} guard<br>${k('K')} strike ${k('L')} special`;
    return el;
  }
  function touchPad(side, D) {
    const el = h('div', `fl-pad fl-pad--${side}`);
    el.dataset.seat = (side === 'a') !== D.flip ? D.d.attacker : D.d.defender;
    const dpad = h('div', 'fl-dpad'), acts = h('div', 'fl-acts');
    const btn = (label, key, cls, aria) => {
      const b = button(`fl-btn ${cls || ''}`, label);
      b.setAttribute('aria-label', aria || label);
      const [seat, k] = control(D, side === 'a' ? 0 : 1, key), bit = CM.fighter.KEY[k];
      const on = e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch {} D.pad[seat] |= bit; b.classList.add('is-down'); };
      const off = () => { D.pad[seat] &= ~bit; b.classList.remove('is-down'); };
      b.addEventListener('pointerdown', on);
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, off);
      b.addEventListener('contextmenu', e => e.preventDefault());
      return b;
    };
    dpad.append(h('span'), btn('\u25b2', 'U', '', 'Jump'), h('span'), btn('\u25c0', 'L', '', 'Left'), btn('\u25bc', 'D', '', 'Guard'), btn('\u25b6', 'R', '', 'Right'));
    acts.append(btn('Special', 'B', 'fl-btn--act fl-btn--sp'), btn('Strike', 'A', 'fl-btn--act'));
    el.append(dpad, acts);
    return el;
  }
  function openDuel(d) {
    const s = CM.match.s;
    const att = (s && s.b[d.from]) || (d.army === 'White' ? 'P' : 'p');
    const def = (s && s.b[d.to]) || (d.army === 'White' ? 'p' : 'P');
    const live = !!d.live && !online();
    const body = h('div', `mo-duel__content fl${live ? ' is-live' : ' is-picks'}${live && touchPads() ? ' fl-touch' : ''}`);
    // HUD
    const hud = h('div', 'mo-hud');
    // White always fights on the left (A D W S F G), Black on the right (arrows K L), whoever attacks: when Black
    // attacks, the sim (attacker 0, defender 1) is drawn mirrored and the controls are mapped to match.
    const flip = att !== att.toUpperCase();
    const A = hpBar(flip ? 'b' : 'a', `${d.attacker} \u00b7 ${PIECE[att.toLowerCase()]}`, 'Attacker');
    const B = hpBar(flip ? 'a' : 'b', `${d.defender} \u00b7 ${PIECE[def.toLowerCase()]}`, 'Defender');
    const badge = h('div', 'mo-hud__badge'), badgeN = h('span', 'mo-hud__n'), badgeK = h('small', null, live ? 'sec' : `of ${DUEL_ROUNDS}`);
    badge.append(badgeN, badgeK);
    hud.append(flip ? B.el : A.el, badge, flip ? A.el : B.el);
    const head = h('p', 'mo-kicker mo-kicker--chaos mo-duel__kicker', 'Trial by Combat');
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
      b.innerHTML = `<span class="mo-gesture__face">${svg(g.icon, 'mo-gesture__icon')}<span class="mo-gesture__name">${g.name}</span><span class="mo-gesture__rule">${g.rule}</span></span>`;
      b.setAttribute('aria-label', `${g.name}, ${g.rule}`);
      grid.append(b);
      return b;
    });
    choose.append(prompt, grid, h('p', 'mo-view__hint', 'Strike hits 2, Special 4. Guard takes 1 from a Strike and stops a Special.'));
    const pass = h('div', 'mo-view mo-view--pass');
    const passTitle = h('p', 'mo-view__title');
    const passGo = button('btn btn--primary btn--large', '', () => { if (duel && duel.stage === 'sealed' && !locked(duel)) showChoose(); });
    const passKicker = h('p', 'mo-kicker', 'Choice sealed'), passHint = h('p', 'mo-view__hint', 'Hand over the device. The first choice stays hidden.');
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
    const pauseBtn = button('btn btn--quiet fl-pause', 'Pause', () => { if (duel && duel.live) setPaused(duel, !duel.paused); });
    fight.append(pauseBtn);
    mid.append(choose, pass, result, fight);
    if (live) foot.append(keyLegend('a'), mid, keyLegend('b'));
    else foot.append(mid);
    body.append(head, round, hud, stage, foot);
    const handle = openDialog({title: 'Trial by Combat', body, actions: [], dismissible: false, className: 'mo-duel'});
    const t = handle.element.querySelector('.cm-dialog__title');
    if (t) t.classList.add('visually-hidden');
    const D = duel = {handle, stage: '', seat: d.seat, d, live, flip, A, B, badgeN, round, prompt, gestureButtons, passTitle, passGo, passKicker, passHint,
      line, sub, next, views: {choose, pass, result, fight}, stage$: stage, F: [FA, FB], call, callText, pauseBtn, body,
      lockUntil: 0, pending: null, max: (d.max || d.h).slice(), sim: null, held: [0, 0], pad: [0, 0], raf: 0, paused: false, acting: false, queue: []};
    if (live) {
      const pads = [touchPad('a', D), touchPad('b', D)];
      foot.prepend(pads[0]); foot.append(pads[1]);
    }
    D.sim = CM.fighter.init(D.max[0], D.max[1]);
    D.sim.f[0].hp = d.h[0]; D.sim.f[1].hp = d.h[1];
    body.addEventListener('keydown', onRepeat, true);
    later(() => { if (duel === D) cover('duel', true); }, (reduced() ? CM.motion.dur.fade : CM.motion.dur.screen) + 60);
    setHp(A, d.h[0], D.max[0]); setHp(B, d.h[1], D.max[1]);
    badgeN.textContent = live ? String(CM.fighter.FIGHT.TIME / 60) : String(Math.min(d.round, DUEL_ROUNDS));
    const onResize = () => { if (duel === D) drawStage(D); };
    addEventListener('resize', onResize);
    requestAnimationFrame(() => { if (duel === D) drawStage(D); });
    handle.closed.then(() => {
      stopLive(D); removeEventListener('resize', onResize);
      if (duel && duel.handle === handle) duel = null; cover('duel', false); flush();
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
        const sp = h('div', `fl-spark ${cls}`);
        sp.style.left = `${x - p.dir * 20}px`; sp.style.top = `${y}px`;
        st.append(sp);
        sp.animate([{transform: 'scale(.3)', opacity: 1}, {transform: 'scale(1.3)', opacity: 0}], {duration: 260, easing: 'ease-out'}).finished.then(() => sp.remove(), () => sp.remove());
        if (e.k === 'smash' || e.k === 'parry') shake(D, e.k === 'smash' ? 9 : 5);
      }
      if (numbers) floatNum(D, x, y - 30, `\u2212${e.n}`, cls);
      if (e.k === 'parry') floatNum(D, place(D, D.sim.f[1 - e.i]).x, y - 70, 'Parry!', 'is-block');
    }
  }
  function floatNum(D, x, y, text, cls) {
    const n = h('div', `fl-num ${cls || ''}`, text);
    n.style.left = `${x}px`; n.style.top = `${y}px`;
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
      if (e.key === 'Escape') { e.preventDefault(); setPaused(D, !D.paused); return; }
      const k = LIVE_KEYS[e.code];
      if (!k) return;
      e.preventDefault();
      const [seat, key] = control(D, k[0], k[1]);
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
    callOut(D, 'Ready', '', 700);
    later(() => {
      if (duel !== D || D.paused || D.running) return; // a pause during Ready: Resume starts the fight
      callOut(D, 'Fight!', '', 700);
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
        CM.fighter.step(D.sim, [D.held[0] | D.pad[0], D.held[1] | D.pad[1]]);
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
    D.pauseBtn.textContent = on ? 'Resume' : 'Pause';
    if (on) { D.running = false; cancelAnimationFrame(D.raf); callOut(D, 'Paused', 'is-paused', 300, true); }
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
    callOut(D, ko ? 'K.O.' : 'Time', ko ? 'is-ko' : 'is-time', 900, true);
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
    D.prompt.textContent = `${D.seat}, choose your move`;
    D.round.textContent = `Round ${D.d.round} of ${DUEL_ROUNDS}`;
    D.badgeN.textContent = String(Math.min(D.d.round, DUEL_ROUNDS));
    showView('choose');
    if (!reduced()) D.views.choose.animate([{opacity: 0, transform: 'translateY(10px)'}, {opacity: 1, transform: 'none'}], {duration: 240, easing: ease().enter});
    D.gestureButtons[0].focus({preventScroll: true});
  }
  // Online: the other seat is choosing. `sealed` means our own pick is in and stays hidden.
  function showWaiting(seat, sealed) {
    const D = duel;
    D.stage = 'waiting';
    D.round.textContent = `Round ${D.d.round} of ${DUEL_ROUNDS}`;
    D.badgeN.textContent = String(Math.min(D.d.round, DUEL_ROUNDS));
    D.passKicker.textContent = sealed ? 'Choice sealed' : 'Choice pending';
    D.passTitle.textContent = `Waiting for ${seat}`;
    D.passHint.textContent = sealed ? 'Your choice stays hidden until both fighters have chosen.' : `${seat} is choosing in secret.`;
    D.passGo.hidden = true;
    showView('pass');
  }
  function roundLine(a, b) {
    if (a === b) return a === 1 ? 'Both guard. Nothing lands.' : `Both chose ${GESTURES[a].name}. Both take ${a === 2 ? 4 : 2}.`;
    const win = b === (a + 1) % 3 ? a : b, lose = win === a ? b : a;
    return `${GESTURES[win].name} beats ${GESTURES[lose].name}.`;
  }
  // Act one round out: fighters close in, the sim plays both picks, then the event's numbers stand.
  function actRound(D, a, b, before, d, done) {
    const S = D.sim, FIGHT = CM.fighter.FIGHT, KEY = CM.fighter.KEY;
    S.over = null; S.end = null; S.stop = 0; S.t = 0;
    S.f.forEach((f, i) => { Object.assign(f, {x: 500 + (i ? 70 : -70), y: 0, vy: 0, vx: 0, dir: i ? -1 : 1, act: 'idle', at: 0, prev: 0, hit: false, hp: 99}); });
    D.F[0].pick.textContent = GESTURES[a].name; D.F[1].pick.textContent = GESTURES[b].name;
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
    if (!duel) openDuel(d);
    if (duel.acting && !duel.live) { duel.queue.push(d); return; }
    const D = duel;
    D.d = d; D.seat = d.seat;
    if (D.live) {
      if (d.stage === 'choose' && !D.stage) { startLive(D); return; }
      if (d.stage !== 'done') return;
      D.stage = 'done';
      const won = d.outcome === 'capture won';
      const pct = i => Math.round(100 * Math.max(0, d.h[i]) / D.max[i]);
      D.line.textContent = d.end === 'time'
        ? (won ? `Time. ${d.attacker} has more left (${pct(0)}% to ${pct(1)}%) and takes ${square(d.to)}.` : `Time. ${d.defender} holds ${square(d.to)} (${pct(1)}% to ${pct(0)}%).`)
        : (won ? `${d.attacker} wins the duel and takes ${square(d.to)}.` : `${d.defender} holds ${square(d.to)}. The attacker falls.`);
      D.sub.textContent = `Health ${Math.max(0, d.h[0])} \u2013 ${Math.max(0, d.h[1])}.`;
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
      D.passKicker.textContent = 'Choice sealed';
      D.passHint.textContent = 'Hand over the device. The first choice stays hidden.';
      D.passGo.hidden = false;
      D.stage = 'sealed';
      D.passTitle.textContent = `Pass to ${d.seat}`;
      D.passGo.textContent = `I'm ${d.seat} \u2014 choose`;
      showView('pass');
      D.passGo.focus({preventScroll: true});
      return;
    }
    const [a, b] = d.last;
    D.stage = d.stage === 'done' ? 'acting-done' : 'acting';
    D.round.textContent = d.stage === 'done' ? (d.end === 'time' ? 'Time' : 'Final round') : `Round ${d.round - 1} of ${DUEL_ROUNDS}`;
    D.prompt.textContent = '';
    showView('fight');
    D.pauseBtn.hidden = true;
    const g = gen;
    actRound(D, a, b, null, d, () => {
      if (duel !== D || g !== gen) return;
      D.stage = d.stage;
      if (d.stage === 'round') {
        D.line.textContent = roundLine(a, b);
        D.sub.textContent = `${d.attacker} \u2212${d.hit ? d.hit[0] : 0} \u00b7 ${d.defender} \u2212${d.hit ? d.hit[1] : 0}. ${d.seat} chooses first next round.`;
        D.next.textContent = online() ? `Round ${d.round}` : `Round ${d.round}: pass to ${d.seat}`;
        D.next.disabled = false;
      } else {
        const won = d.outcome === 'capture won', ko = d.end !== 'time';
        callOut(D, ko ? 'K.O.' : 'Time', ko ? 'is-ko' : 'is-time', 900, true);
        CM.fx.cue(ko ? 'fight-ko' : 'fight-time');
        const pct = i => Math.round(100 * Math.max(0, d.h[i]) / D.max[i]);
        D.line.textContent = ko
          ? (won ? `${d.attacker} wins the duel and takes ${square(d.to)}.` : `${d.defender} holds ${square(d.to)}. The attacker falls.`)
          : (won ? `Time. ${d.attacker} has more left (${pct(0)}% to ${pct(1)}%) and takes ${square(d.to)}.` : `Time. ${d.defender} holds ${square(d.to)} (${pct(1)}% to ${pct(0)}%).`);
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
    D.next.textContent = ready ? 'Continue' : 'Resolving\u2026';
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
    cover('duel', false);
    D.handle.close();
    if (p.kind === 'handoff') later(() => whenFree(() => openCurtain(p.d, p.g)), DUEL_RESULT_MS);
    else showOver(p.d, p.g);
    flush();
  }

  // ---------------------------------------------------------------- promotion
  function openPromo(d) {
    closePromo(false);
    const s = CM.match.s;
    const white = s ? s.turn === 'White' : true;
    const order = ['q', 'n', 'r', 'b'];
    const el = h('div', 'mo-promo');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Promote pawn');
    const scrim = h('div', 'mo-promo__scrim');
    scrim.addEventListener('pointerdown', e => { e.preventDefault(); CM.session.promote(null); });
    const strip = h('div', 'mo-promo__strip');
    const choices = order.map(p => {
      const b = button('mo-promo__piece', null, () => CM.session.promote(p));
      b.dataset.piece = p;
      b.setAttribute('aria-label', `Promote to ${PIECE[p].toLowerCase()}`);
      b.innerHTML = chessman(white ? p.toUpperCase() : p);
      return b;
    });
    const cancel = button('mo-promo__cancel', null, () => CM.session.promote(null));
    cancel.setAttribute('aria-label', 'Cancel promotion');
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
        const total = size * 4 + Math.max(36, size * .5);
        up = board ? sq.top + sq.height / 2 > board.top + board.height / 2 : sq.top > innerHeight / 2;
        left = sq.left;
        top = up ? sq.bottom - total : sq.top;
        el.classList.remove('is-centred');
      } else {
        size = Math.max(52, Math.min(84, innerHeight / 6));
        const total = size * 4 + Math.max(36, size * .5);
        left = innerWidth / 2 - size / 2;
        top = Math.max(8, innerHeight / 2 - total / 2);
        el.classList.add('is-centred');
      }
      P.up = up;
      strip.classList.toggle('is-up', up);
      strip.style.setProperty('--sq', `${size}px`);
      strip.style.left = `${left}px`;
      strip.style.top = `${top}px`;
    };
    P.place = place;
    place();
    addEventListener('resize', place);
    el.addEventListener('keydown', e => {
      const i = items.indexOf(document.activeElement);
      const step = k => { e.preventDefault(); items[(Math.max(0, i) + k + items.length) % items.length].focus(); };
      if (e.key === 'Escape') { e.preventDefault(); CM.session.promote(null); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') step(P.up ? -1 : 1);
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') step(P.up ? 1 : -1);
      else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
      else if (e.key === 'Tab') step(e.shiftKey ? -1 : 1);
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
  const HOWS = ['checkmate', 'time', 'resignation', 'abandoned', 'stalemate'];
  function describe(result) {
    const p = CM.i18n.parseResult(result), how = p.how;
    const words = form => !how ? '' : HOWS.includes(how) ? CM.t(`result.${form}.${how}`)
      : cards[how] ? CM.cardName(how) : CM.t(`result.${form}.other`, {how});
    const out = {detail: words('how'), lead: words('lead'), army: p.army, winner: p.winner, draw: p.draw, how};
    out.headline = p.winner ? CM.t('result.wins', {winnerSeat: p.winner}) : p.draw ? CM.t('result.draw') : p.raw ? CM.t('result.over') : '';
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
      tile.append(h('span', 'mo-score__seat', seat), h('span', 'mo-score__pts tabular', String(M.scores[seat] || 0)), h('span', 'mo-score__unit', 'points'));
      scores.append(tile);
    }
    body.append(scores);
    if (online()) { showOverOnline(v, body); return; }
    const handle = openDialog({title: v.headline, body, dismissible: false, className: 'mo-over-dialog', actions: [
      {label: 'Title', kind: 'quiet', onClick: () => { CM.session.quit(); CM.shell.go('title'); }},
      {label: 'Rematch', kind: 'primary', onClick: ev => {
        const btn = ev.currentTarget;
        if (btn.disabled) return false;
        btn.disabled = true;
        if (CM.session.start()) return undefined;
        btn.disabled = false;
        CM.shell.toast('Both decks need to be full for a rematch. Open Collection from the title screen.');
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
    const handle = openDialog({title: v.headline, body, dismissible: false, className: 'mo-over-dialog', actions: [
      {label: 'Leave room', kind: 'quiet', onClick: () => { leaveRoom(); }},
      {label: 'Rematch', kind: 'primary', onClick: ev => {
        const btn = ev.currentTarget;
        if (btn.disabled) return false;
        const next = enemy(CM.match.seat); // colours swap for the next match
        if (!CM.decks.ready(next) || !CM.online.ready(CM.decks.get(next))) {
          CM.shell.toast('Both decks need to be full for a rematch. Open Collection from the title screen.');
          return false;
        }
        btn.disabled = true;
        wait.textContent = 'Waiting for your friend';
        return false;
      }}
    ]});
    const title = handle.element.querySelector('.cm-dialog__title');
    const how = body.querySelector('.mo-over__how');
    if (title && how) how.before(title);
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
    expired: 'This room has expired.', abandoned: 'Your friend left the room.', left: 'You left the room.', friend_left: 'Your friend left the room.',
    gone: 'This room is gone.', replaced: 'Another tab took your seat.', server: 'The connection to the server was lost.'
  };
  function reasonCopy(code) {
    const copy = CM.screens && CM.screens.online && CM.screens.online.copy;
    return (copy && code && copy(code)) || REASONS[code] || 'The room has closed.';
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
        const body = h('p', 'mo-confirm', 'Trying to get back into the match. Your clock keeps running.');
        const handle = recon = openDialog({title: 'Reconnecting', body, dismissible: false, className: 'mo-reconnect-dialog', actions: [
          {label: 'Leave match', kind: 'danger', onClick: () => { leaveRoom(); }}
        ]});
        handle.closed.then(() => { if (recon === handle) recon = null; });
      }, 3000);
    } else if (d.state === 'playing' || d.state === 'lobby') {
      closeRecon();
    } else if (d.state === 'closed') {
      closeRecon();
      onlineActive = false;
      const code = d.reason || (d.error && d.error.code) || null;
      openDialog({title: 'Room closed', body: h('p', 'mo-confirm', reasonCopy(code)), dismissible: false, className: 'mo-closed-dialog', actions: [
        {label: 'Title', kind: 'primary', onClick: () => { CM.session.quit(); CM.shell.go('title'); }}
      ]});
    }
  }

  // ---------------------------------------------------------------- pause menu and how to play
  function confirm(title, text, label, act) {
    openDialog({title, body: `<p class="mo-confirm">${CM.esc(text)}</p>`, dismissible: true, actions: [
      {label: 'Keep playing', kind: 'quiet'},
      {label, kind: 'danger', onClick: act}
    ]});
  }
  // Sound row for both match menus (docs/review/fx-plan.md): Off / Low / Medium / High in a gliding group.
  function soundRow() {
    const row = h('div', 'mo-menu__sound');
    if (!CM.sound) return row;
    const label = h('span', 'mo-menu__sound-label', 'Sound');
    label.id = 'mo-sound-label';
    const group = h('div', 'segmented mo-menu__seg');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-labelledby', 'mo-sound-label');
    const names = {off: 'Off', low: 'Low', medium: 'Medium', high: 'High'};
    const paint = () => { for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.sound === CM.sound.level())); };
    for (const lv of CM.sound.levels) {
      const b = button('', names[lv], () => { CM.sound.set(lv); paint(); if (lv !== 'off') CM.sound.play('cast', 2); });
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
    if (live) body.append(h('p', 'mo-menu__note', `${CM.session.activeSeat()} to move. The clock keeps running.`));
    const resume = button('btn btn--primary btn--large mo-menu__btn', 'Resume', () => dlg && dlg.close());
    const how = button('btn btn--quiet mo-menu__btn', 'How to play', () => howToPlay({back: pause}));
    body.append(resume, how);
    if (CM.shell.fullscreen.supported()) {
      const fs = button('btn btn--quiet mo-menu__btn', CM.shell.fullscreen.active() ? 'Exit fullscreen' : 'Fullscreen');
      fs.dataset.fullscreen = '';
      fs.setAttribute('aria-pressed', String(CM.shell.fullscreen.active()));
      body.append(fs);
    }
    const resign = button('btn btn--quiet mo-menu__btn mo-menu__btn--danger', 'Resign', () => {
      const seat = CM.session.activeSeat();
      confirm('Resign this game?', `${seat} concedes and ${enemy(seat)} wins.`, 'Resign', () => { CM.session.resign(); });
    });
    resign.disabled = !live;
    const quit = button('btn btn--quiet mo-menu__btn', 'Quit to title', () => {
      confirm('Quit to title?', 'This match ends without a result.', 'Quit', () => { CM.session.quit(); CM.shell.go('title'); });
    });
    body.append(resign, quit, soundRow(), langRow());
    return openDialog({title: 'Menu', body, actions: [], dismissible: true, className: 'mo-menu-dialog'});
  }
  function onlineMenu() {
    const M = CM.match;
    const body = h('div', 'mo-menu');
    const live = M.phase !== 'over' && M.phase !== 'idle';
    body.append(h('p', 'mo-menu__note', 'Playing online. Clocks keep running.'));
    body.append(button('btn btn--primary btn--large mo-menu__btn', 'Resume', () => dlg && dlg.close()));
    body.append(button('btn btn--quiet mo-menu__btn', 'How to play', () => howToPlay({back: pause})));
    if (CM.shell.fullscreen.supported()) {
      const fs = button('btn btn--quiet mo-menu__btn', CM.shell.fullscreen.active() ? 'Exit fullscreen' : 'Fullscreen');
      fs.dataset.fullscreen = '';
      fs.setAttribute('aria-pressed', String(CM.shell.fullscreen.active()));
      body.append(fs);
    }
    const resign = button('btn btn--quiet mo-menu__btn mo-menu__btn--danger', 'Resign', () => {
      confirm('Resign this game?', `You concede and ${enemy(M.seat)} wins.`, 'Resign', () => { CM.session.resign(); });
    });
    resign.disabled = !live;
    const leave = button('btn btn--quiet mo-menu__btn', live ? 'Leave match' : 'Leave room', () => {
      if (!live) { leaveRoom(); return; }
      confirm('Leave this match?', 'Leaving counts as resignation, and you leave the room.', 'Leave match', leaveRoom);
    });
    body.append(resign, leave, soundRow(), langRow());
    const rtt = CM.online.state().rtt;
    if (Number.isFinite(rtt)) body.append(h('p', 'mo-menu__rtt', `Connection ${Math.round(rtt)} ms`));
    return openDialog({title: 'Menu', body, actions: [], dismissible: true, className: 'mo-menu-dialog'});
  }
  const HOW = [
    {title: 'Move and draw', text: 'Each turn, make one chess move. You then draw a card and pass the device. Clocks, hands and points belong to each player; captures score their chess value.',
      art: '<rect x="6" y="10" width="40" height="40" rx="3" fill="#ebecd0"/><path d="M6 20h10v10H6zM26 20h10v10H26zM16 30h10v10H16zM36 30h10v10H36zM16 10h10v10H16zM36 10h10v10H36zM6 40h10v10H6zM26 40h10v10H26z" fill="#739552"/><path d="M21 44V24" stroke="#1b2420" stroke-width="3" stroke-linecap="round"/><path d="m15 29 6-7 6 7" fill="none" stroke="#1b2420" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="44" y="22" width="16" height="22" rx="3" fill="#17382b" stroke="#f4c14f" stroke-width="2" transform="rotate(10 52 33)"/>'},
    {title: 'Play a card before moving', text: 'Pick a card, then move. Its rule bends chess for that one move, like a pawn stepping sideways. Gold diamonds mark squares only the card unlocks. Played cards are spent.',
      art: '<rect x="4" y="12" width="22" height="30" rx="3" fill="#fbf1d9" stroke="#e7a23b" stroke-width="2"/><path d="M9 20h12M9 25h8" stroke="#5c6a61" stroke-width="2" stroke-linecap="round"/><path d="M28 27h10" stroke="#f4c14f" stroke-width="3" stroke-linecap="round"/><path d="m35 22 5 5-5 5" fill="none" stroke="#f4c14f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="42" y="16" width="20" height="20" fill="#739552"/><path d="m52 19 7 7-7 7-7-7Z" fill="#f4c14f" stroke="#1b2420" stroke-width="1.5"/>'},
    {title: 'World cards and the die', text: 'World cards arrive dormant, each with its own number. After each of your moves, while you hold a dormant one, roll the die: the card whose number comes up wakes for both players. Playing a world sets how the game is won; a later world replaces it.',
      art: '<path d="m40 8 3 8 8-3-4 8 8 3-8 3 4 8-8-3-3 8-3-8-8 3 4-8-8-3 8-3-4-8 8 3Z" fill="#e05a4a" opacity=".85"/><rect x="10" y="22" width="30" height="30" rx="6" fill="#fffaf0" stroke="#1b2420" stroke-width="2.5"/><g fill="#1b2420"><circle cx="18" cy="30" r="2.6"/><circle cx="32" cy="30" r="2.6"/><circle cx="18" cy="37" r="2.6"/><circle cx="32" cy="37" r="2.6"/><circle cx="18" cy="44" r="2.6"/><circle cx="32" cy="44" r="2.6"/></g>'},
    {title: 'Trial by Combat', text: 'In this world a capture between non-kings is a fight. Pass and Play fights live on one screen: move, jump, Guard, Strike (2) and Special (4); Guard takes 1 from a Strike and parries a Special. Online, both pick in secret each round, up to 5. Bigger pieces have more health; a tie goes to the defender.',
      art: '<path d="M4 50h56" stroke="#f4c14f" stroke-width="3" stroke-linecap="round"/><rect x="6" y="6" width="22" height="5" rx="1" fill="#f4c14f" transform="skewX(-14)"/><rect x="38" y="6" width="20" height="5" rx="1" fill="#f4c14f" transform="skewX(14)"/><path d="M14 48V34c0-6 4-10 9-10l3 4-5 3 3 4v13Z" fill="#fff5d9" stroke="#4c4636" stroke-width="2" stroke-linejoin="round"/><path d="M40 48V26h4v3h3v-3h4v3h3v-3h4v22Z" fill="#283a39" stroke="#182724" stroke-width="2" stroke-linejoin="round"/><path d="m30 30 6-4-2 6 5-1-7 7 1-5Z" fill="#e05a4a"/>'}
  ];
  function howToPlay(options) {
    const o = options || {};
    const body = h('div', 'mo-howto');
    HOW.forEach((sec, i) => {
      const s = h('section', 'mo-howto__step');
      const art = h('div', 'mo-howto__art');
      art.innerHTML = svg(sec.art, 'mo-howto__svg');
      const text = h('div', 'mo-howto__text');
      text.append(h('h3', 'mo-howto__title', `${i + 1}. ${sec.title}`), h('p', null, sec.text));
      s.append(art, text);
      body.append(s);
    });
    const actions = o.back ? [{label: 'Back to menu', kind: 'quiet', onClick: () => { o.back(); return false; }}] : [];
    actions.push({label: 'Got it', kind: 'primary'});
    return openDialog({title: 'How to play', body, actions, dismissible: true, className: 'mo-howto-dialog'});
  }

  // ---------------------------------------------------------------- wiring
  function reset() {
    gen++;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    queue = [];
    closePromo(false);
    endBanner();
    if (duel) { const D = duel; duel = null; D.handle.close(); }
    if (curtain) { const c = curtain; curtain = null; c.leaving = true; c.handle.element.classList.add('is-leaving'); c.handle.close(); }
    if (dlg && /mo-over-dialog|mo-curtain|mo-duel/.test(dlg.element.className)) dlg.close();
  }
  const handlers = {
    lang: relang,
    handoff(d) {
      if (online()) return;
      const g = gen;
      if (banner && !banner.sweeping) endBanner();
      if (duel) { settleDuel('handoff', d, g); return; }
      later(() => whenFree(() => openCurtain(d, g)), 180);
    },
    reveal() { if (banner && !banner.sweeping) endBanner(); if (curtain && !curtain.leaving) dropCurtain(); },
    world(d) { queueBanner(d.id, !!(d && d.opening), d && d.replaced); },
    duel: onDuel,
    promote: openPromo,
    select() { if (promo && CM.match.phase !== 'promote') closePromo(); },
    move() { closePromo(false); },
    over(d) {
      closePromo(false);
      const g = gen;
      // Online a resignation can end the match mid-duel: nothing to wait for, drop the duel.
      if (duel && online() && duel.d.stage !== 'done' && !duel.queue.some(q => q.stage === 'done')) { const D = duel; duel = null; cover('duel', false); D.handle.close(); }
      if (duel) { settleDuel('over', d, g); return; }
      later(() => whenFree(() => showOver(d, g)), reduced() ? 0 : 420);
    },
    start(d) { reset(); leaving = false; onlineActive = !!(d && d.online); },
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
  CM.moments = {pause, howToPlay, describe, effectText};
})();
