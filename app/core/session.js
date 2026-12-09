'use strict';
// CM.session: the match controller. No DOM. Ported from v2 match.js / hand.js / ui.js.
// Hands, clocks and scores belong to seats; legality and board orientation follow the army
// (engine `controller`). State lives in CM.match (read-only for screens).
// Phases: idle → play → (promote | duel) → resolving → (handoff → play | over).
// Clocks run in 'play' and 'promote'; they pause in 'resolving', 'handoff', 'duel' and 'over'.
// start() returns false unless both seats' decks are full (CM.decks.ready).
// After 'move' the table calls CM.session.settle().
// Duels: duelChoose(n, seat) — n is 0 Strike, 1 Guard, 2 Feint; seat must be the current
// chooser (CM.match.fight.chooser, also `seat` in the 'duel' event) or the call returns false.
// Events of a match stop as soon as start() or quit() replaces it, even mid-dispatch.
(function () {
  const SEATS = ['White', 'Black'];
  const MATERIAL = {p: 1, n: 3, b: 3, r: 5, q: 9, k: 0};
  const STAMINA = {p: 2, n: 3, b: 3, r: 4, q: 5};
  const emit = (name, detail) => CM.bus.emit(name, detail);
  const newGame = start; // engine start(); local names below avoid the engine's globals.
  const blank = () => ({
    s: null, hands: {White: [], Black: []}, decks: {White: [], Black: []},
    clocks: {White: 0, Black: 0}, scores: {White: 0, Black: 0}, phase: 'idle',
    selected: -1, held: -1, result: '', lastMove: null, fresh: {White: false, Black: false},
    fight: null, promotion: null, format: null, preset: null
  });
  const M = CM.match = blank();
  let random = Math.random, now = () => performance.now(), last = null;
  let dispatching = false, settleQueued = false, generation = 0;

  const activeSeat = () => M.s ? controller(M.s, M.s.turn) : null;
  const armyOf = seat => M.s ? SEATS.find(army => controller(M.s, army) === seat) : null;
  const playable = id => !!cards[id] && (cards[id][0] !== 5 || (!!M.s && !!M.s.awake && !M.s.mode));
  const armed = () => M.s && M.held >= 0 ? M.hands[activeSeat()][M.held] : undefined;
  const material = (pos, army) => pos.b.reduce((sum, p) => sum + (side(p) === army ? MATERIAL[p.toLowerCase()] : 0), 0);
  const running = () => M.phase === 'play' || M.phase === 'promote';

  function movable(sq) {
    return M.phase === 'play' && !!M.s && side(M.s.b[sq]) === M.s.turn && legal(M.s, sq, armed()).length > 0;
  }
  function moveTargets() {
    if (!M.s || M.selected < 0) return {all: [], cardOnly: []};
    const all = legal(M.s, M.selected, armed());
    if (M.held < 0) return {all, cardOnly: []};
    const ordinary = legal(M.s, M.selected);
    return {all, cardOnly: all.filter(j => !ordinary.includes(j))};
  }
  function shuffled(list) { // same Fisher–Yates as game.js shuffle(), with an injectable RNG
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Charge elapsed time to the active seat. Returns true if that ended the match.
  function charge(t) {
    if (!running() || last == null) return false;
    t = t == null ? now() : t;
    const seat = activeSeat();
    M.clocks[seat] = Math.max(0, M.clocks[seat] - Math.max(0, t - last));
    last = t;
    emit('clock', {seat, ms: M.clocks[seat]});
    if (M.clocks[seat] > 0) return false;
    M.result = `${enemy(seat)} seat wins · time`;
    finishMatch();
    return true;
  }
  // Stop the clock. Returns true if the final charge ended the match on time.
  function pause() { const ended = charge(); last = null; return ended; }
  function resume() { last = now(); }
  function finishMatch() {
    M.phase = 'over'; M.selected = M.held = -1; M.promotion = null; M.fight = null; last = null;
    emit('over', {result: M.result});
  }

  function begin(options) {
    if (!SEATS.every(seat => CM.decks.ready(seat))) return false;
    const o = options || {};
    generation++;
    random = typeof o.random === 'function' ? o.random : Math.random;
    now = typeof o.now === 'function' ? o.now : () => performance.now();
    Object.assign(M, blank());
    M.format = CM.settings.format; M.preset = CM.settings.preset;
    M.s = newGame();
    for (const seat of SEATS) {
      M.decks[seat] = shuffled(CM.decks.get(seat));
      M.clocks[seat] = formats[M.format][0] * 1000;
    }
    dispatching = settleQueued = false;
    M.phase = 'play';
    resume();
    emit('start', {format: M.format, preset: M.preset});
    return true;
  }

  function select(sq) {
    if (M.phase !== 'play') return false;
    if (charge()) return false;
    sq = Number(sq);
    if (M.selected >= 0 && moveTargets().all.includes(sq)) {
      const from = M.selected;
      if (M.s.b[from].toLowerCase() === 'p' && (sq < 8 || sq > 55)) {
        M.phase = 'promote'; // the clock keeps running while the player picks a piece
        M.promotion = {from, to: sq};
        emit('promote', {from, to: sq});
      } else attempt(from, sq);
      return true;
    }
    M.selected = sq !== M.selected && movable(sq) ? sq : -1;
    emit('select', {sq: M.selected});
    return true;
  }

  function arm(index) {
    if (M.phase !== 'play') return false;
    index = Number(index);
    const hand = M.hands[activeSeat()];
    let next;
    if (index < 0 || index === M.held) next = -1;
    else if (index < hand.length && playable(hand[index])) next = index;
    else return false;
    M.held = next;
    emit('arm', {index: next, id: next >= 0 ? hand[next] : null});
    if (M.selected >= 0 && !movable(M.selected)) {
      M.selected = -1;
      emit('select', {sq: -1});
    }
    return true;
  }

  function promote(piece) {
    if (M.phase !== 'promote') return false;
    if (charge()) return false;
    const {from, to} = M.promotion;
    if (!piece) { // cancel: back to the board with the piece still selected; the clock never stopped
      M.promotion = null; M.phase = 'play';
      emit('select', {sq: M.selected});
      return true;
    }
    if (typeof piece !== 'string' || piece.length !== 1 || !'qrbn'.includes(piece)) return false;
    attempt(from, to, piece);
    return true;
  }

  // A move either opens a duel (Trial by Combat) or commits. The clock stops here.
  function attempt(from, to, promo) {
    if (pause()) return;
    M.promotion = null;
    const card = armed();
    if (contested({...M.s, mode: M.s.mode || (card === 'duel' ? 'duel' : null)}, from, to)) {
      const army = M.s.turn, attacker = activeSeat();
      M.phase = 'duel';
      M.fight = {
        from, to, promo: promo || null, card: card || null, army, attacker,
        defender: controller(M.s, enemy(army)), chooser: attacker, round: 1,
        h: [STAMINA[M.s.b[from].toLowerCase()], STAMINA[(M.s.b[to] || 'p').toLowerCase()]],
        choices: [], last: null
      };
      emit('duel', duelDetail('choose'));
      return;
    }
    commit(from, to, promo);
  }
  function duelDetail(stage, extra) {
    const f = M.fight;
    return {stage, seat: f.chooser, attacker: f.attacker, defender: f.defender, army: f.army,
      from: f.from, to: f.to, h: f.h.slice(), round: f.round, last: f.last && f.last.slice(), ...extra};
  }
  // Guard beats Strike, Feint beats Guard, Strike beats Feint.
  // A tie drains both; the defender holds a double knockout.
  function duelChoose(n, seat) {
    if (M.phase !== 'duel' || ![0, 1, 2].includes(n) || !M.fight || seat !== M.fight.chooser) return false;
    const f = M.fight;
    f.choices.push(n);
    if (f.choices.length === 1) {
      f.chooser = f.defender;
      emit('duel', duelDetail('sealed'));
      return true;
    }
    const [a, b] = f.choices;
    if (a === b || b === (a + 1) % 3) f.h[0]--;
    if (a === b || a === (b + 1) % 3) f.h[1]--;
    f.choices = []; f.last = [a, b];
    if (Math.min(...f.h) <= 0) {
      const outcome = f.h[0] <= 0 ? 'defended' : 'capture won';
      const detail = duelDetail('done', {outcome, seat: null});
      M.fight = null;
      const g = generation;
      emit('duel', detail);
      if (g === generation) commit(f.from, f.to, f.promo || undefined, outcome);
      return true;
    }
    f.round++; f.chooser = f.attacker;
    emit('duel', duelDetail('round'));
    return true;
  }

  function commit(from, to, promo, outcome) {
    const s0 = M.s, army = s0.turn, seat = activeSeat(), card = armed() || null, piece = s0.b[from];
    // Compare only the opponent of the successful combatant, before any ownership change.
    // Relocations, friendly sacrifices and respawns score zero.
    const lostArmy = outcome === 'defended' ? army : enemy(army);
    const scorer = controller(s0, enemy(lostArmy)), before = material(s0, lostArmy);
    const s = resolveMove(s0, from, to, promo || undefined, card || undefined, outcome);
    M.s = s;
    const gain = Math.max(0, before - material(s, lostArmy));
    M.scores[scorer] += gain;
    if (card) M.hands[seat].splice(M.held, 1);
    M.clocks[seat] += formats[M.format][1] * 1000 + s.lastMove.clockBonusMs;
    const wasAwake = !!s.awake, dealt = M.decks[seat].length > 0;
    const rollText = draw(s, M.decks[seat], M.hands[seat], random);
    M.fresh[seat] = dealt;
    const drawn = dealt ? M.hands[seat][M.hands[seat].length - 1] : null;
    const awakened = !wasAwake && !!s.awake;
    const verdict = ending(s, M.hands[activeSeat()].filter(playable));
    // Name the winning seat; a Treaty on the mating ply credits the seat that moved.
    M.result = verdict.replace(/^(White|Black) wins/, (_, w) => `${w === army ? seat : enemy(seat)} seat wins (${w} army)`);
    M.selected = M.held = -1; M.promotion = null; M.fight = null; last = null;
    M.phase = 'resolving';
    const promoted = outcome !== 'defended' && piece.toLowerCase() === 'p' && (to < 8 || to > 55);
    const world = card && cards[card][0] === 5 ? card : null;
    const roll = rollText ? Number(rollText.match(/\d/)[0]) : null;
    M.lastMove = {from, to, piece, captured: s.lastMove.captured, gain, card, outcome: outcome || null,
      promo: promoted ? (promo || 'q') : null, army, seat, scorer: gain ? scorer : null,
      world, dealt, roll, rollText, awakened, bonusMs: s.lastMove.clockBonusMs};
    const g = generation;
    dispatching = true;
    try {
      emit('move', {from, to, piece, captured: s.lastMove.captured, gain, card, outcome: outcome || null,
        promo: M.lastMove.promo, army, seat});
      if (world && g === generation) emit('world', {id: world});
      if (dealt && g === generation) emit('draw', {seat, id: drawn, roll, text: rollText, awakened});
    } finally { if (g === generation) dispatching = false; }
    if (g !== generation) return;
    if (settleQueued) { settleQueued = false; settle(); }
  }

  function settle() {
    if (M.phase !== 'resolving') return false;
    if (dispatching) { settleQueued = true; return true; }
    if (M.result) { finishMatch(); return true; }
    M.phase = 'handoff';
    emit('handoff', {to: activeSeat(), army: M.s.turn, from: M.lastMove.seat, move: {...M.lastMove}});
    return true;
  }

  function reveal() {
    if (M.phase !== 'handoff') return false;
    const seat = activeSeat(), hand = M.hands[seat];
    const newest = M.fresh[seat] && hand.length ? hand[hand.length - 1] : null;
    M.fresh[seat] = false;
    M.phase = 'play';
    resume();
    emit('reveal', {seat, newest});
    return true;
  }

  function resign() {
    if (!running()) return false;
    if (charge()) return false;
    M.result = `${enemy(activeSeat())} seat wins · resignation`;
    finishMatch();
    return true;
  }

  function tick(nowMs) {
    if (!running() || last == null) return false;
    charge(nowMs);
    return true;
  }

  function quit() {
    generation++;
    Object.assign(M, blank());
    last = null; dispatching = settleQueued = false;
    emit('quit', {});
  }

  CM.session = {
    start: begin, select, arm, promote, reveal, duelChoose, resign, tick, quit, settle,
    activeSeat, armyOf, playable, targets: moveTargets, movable, armed
  };
})();
