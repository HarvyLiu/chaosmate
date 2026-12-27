'use strict';
// CM.session: the match controller. No DOM. Ported from v2 match.js / hand.js / ui.js.
// Hands, clocks and scores belong to seats; legality and board orientation follow the army
// (engine `controller`). State lives in CM.match (read-only for screens).
// Phases: idle → play → (promote) → (place) → (duel) → resolving → (handoff → play | over).
// 'place' (Drummer Boy, Snare, a charmed queen: engine picks()) picks a square before the move is sent or committed: place(sq | null).
// Clocks run in 'play', 'promote' and 'place'; they pause in 'resolving', 'handoff', 'duel' and 'over'.
// Time control (docs/design/time-control.md): M.clock 'game' (Classic) spends a game clock with increment and loses
// on time; 'move' (Standard) gives each ply a fresh M.moveSec budget (Pocket Watch adds 5 s to the mover's next
// one), and a budget that runs out plays a random legal action, marked lastMove.timeout.
// start() returns false unless both seats' decks are full (CM.decks.ready).
// Table rules (docs/design/table-rules.md): Chaos starts with its world in force (Random drawn here) and emits
// 'world' {id, opening: true} right after 'start'; Unhinged starts the engine with table 'unhinged'.
// After 'move' the table calls CM.session.settle(). Fixed-seat local games include a generation/ply token
// captured before queuing the presentation callback. Solo also releases its opening with readySolo(token).
// Duels (docs/design/chaos-engine.md section 6): health by piece (engine duelStart). Online, and locally in
// 'picks' mode (duelMode('picks'), the test pages), duelChoose(n, seat) — n is 0 Strike, 1 Guard, 2 Special; seat must
// be the current chooser (CM.match.fight.chooser, also `seat` in the 'duel' event) or the call returns false.
// Locally the default mode is 'live': the duel event carries live: true, the screen runs the real-time fighter and
// reports with duelEnd(outcome, h); outcome is 'capture won' or 'defended', h the final [attacker, defender] health.
// Events of a match stop as soon as start() or quit() replaces it, even mid-dispatch.
(function () {
  const SEATS = ['White', 'Black'];
  const emit = (name, detail) => CM.bus.emit(name, detail);
  const newGame = start; // engine start(); local names below avoid the engine's globals.
  const E2 = xy(4, 6), E4 = xy(4, 4);
  const TUTORIAL_REPLIES = [
    {t: 'move', from: xy(4, 1), to: xy(4, 3)},
    {t: 'move', from: xy(5, 0), to: xy(1, 4)}
  ];
  const blank = () => ({
    s: null, hands: {White: [], Black: []}, decks: {White: [], Black: []},
    clocks: {White: 0, Black: 0}, scores: {White: 0, Black: 0}, used: {White: [], Black: []}, phase: 'idle',
    selected: -1, held: -1, result: '', lastMove: null, history: [], names: {}, fresh: {White: false, Black: false},
    fight: null, promotion: null, placing: null, format: null, preset: null, clock: null, moveSec: null, deckSize: null,
    mode: 'local', spectator: false, humanSeat: null, soloDifficulty: null, drawOffer: null
  });
  const M = CM.match = blank();
  let random = Math.random, now = () => performance.now(), last = null, duelLive = true;
  let dispatching = false, settleQueued = false, generation = 0, timedOut = false;
  let charging = false;
  let soloSetup = null;
  let positions = {}, drawSequence = 0;
  // Online mode (docs/design/online.md section 6): `link` is null in Pass & Play. Online, the server is
  // the authority: intents go out through link.send, state comes back through receive(msg).
  M.seat = null;
  let link = null, view = null, version = 0, awaiting = false, clockBase = null;
  let onlineNow = () => performance.now();
  const SERVER_EVENTS = ['start', 'move', 'effect', 'world', 'draw', 'duel', 'over'];

  const activeSeat = () => M.s ? controller(M.s, M.s.turn) : null;
  const armyOf = seat => M.s ? SEATS.find(army => controller(M.s, army) === seat) : null;
  const playerSeat = () => M.humanSeat || M.seat;
  const viewer = () => M.spectator ? null : playerSeat() ||
    (M.phase === 'resolving' || M.phase === 'over' ? M.lastMove?.seat || activeSeat() :
      ['duel', 'handoff'].includes(M.phase) ? null : activeSeat());
  const projections = new WeakMap();
  function boardView() {
    const s = M.s, seat = viewer();
    if (link || !s?.status?.some(x => x.kind === 'concealed')) return s;
    let bySeat = projections.get(s);
    if (!bySeat) projections.set(s, bySeat = new Map());
    if (!bySeat.has(seat)) bySeat.set(seat, sniperView(s, seat));
    return bySeat.get(seat);
  }
  const moveView = () => link ? M.lastMove : sniperMoveView(M.lastMove, viewer());
  const historyView = () => link ? M.history : M.history.map(move => sniperMoveView(move, viewer()));
  const playerTurn = () => !M.spectator && (!playerSeat() || activeSeat() === playerSeat());
  const settleToken = () => M.humanSeat ? {generation, ply: M.history.length} : null;
  const currentPly = token => !!token && token.generation === generation && token.ply === M.history.length;
  const soloToken = () => M.mode === 'solo' ? settleToken() : null;
  const soloCurrent = token => M.mode === 'solo' && currentPly(token);
  const computerTurn = token => soloCurrent(token) && M.phase === 'play' && activeSeat() === enemy(M.humanSeat);
  // Engine cardReady(): a world card needs its id woken and another (or no) world in force; Banners and Treaty follow
  // locked(); Lost and Found needs a used card. `seat` defaults to the seat to move.
  const playable = (id, seat) => cardReady(M.s, id, M.used[seat || activeSeat()] || []);
  const armed = () => M.s && M.held >= 0 ? M.hands[activeSeat()][M.held] : undefined;
  const running = () => M.phase === 'play' || M.phase === 'promote' || M.phase === 'place';
  const onlineClockSeat = () => clockBase?.running || null;
  const openingClockHeld = () => !!M.s && M.clock === 'game' && !M.history.length && !M.lastMove && (!link || !clockBase?.running);

  function movable(sq) {
    const s = boardView(), card = armed(), p = s?.b[sq];
    return M.phase === 'play' && !!s && card !== SPLIT_CROWN && side(p) === s.turn &&
      (splitPartner(s, sq) >= 0 || availableMoves(sq, card).length > 0 ||
       s.sniperFog && (!PIECE_OF[card] || PIECE_OF[card].includes(p.toLowerCase())));
  }
  function tutorialMove(from, to, card) {
    if (M.history.length === 0) return from === E2 && to === E4 && !card;
    if (M.history.length === 2) return from === E4 && (to === E4 - 1 || to === E4 + 1) && card === 'boots';
    return M.history.length === 4;
  }
  function tutorialCue() {
    if (M.mode !== 'tutorial' || M.phase !== 'play' || !playerTurn()) return -1;
    if (!M.history.length) return M.selected === E2 ? E4 : E2;
    if (M.history.length === 2 && armed() === 'boots' && M.selected < 0) return E4;
    return -1;
  }
  function castTargets() {
    if (M.phase !== 'play' || armed() !== SPLIT_CROWN || !playable(SPLIT_CROWN)) return [];
    const s = boardView();
    return M.selected < 0 ? Array.from(actionBases(s, SPLIT_CROWN), action => action.from) : castSquares(s, M.selected);
  }
  function availableMoves(from, card) {
    const all = legal(boardView(), from, card);
    if (M.mode !== 'tutorial' || !playerTurn()) return all;
    return all.filter(to => tutorialMove(from, to, card));
  }
  function moveTargets() {
    const from = M.selected;
    if (!M.s || from < 0) return {all: [], cardOnly: []};
    const card = armed(), all = availableMoves(from, card);
    if (!card) return {all, cardOnly: []};
    const ordinary = legal(boardView(), from);
    return {all, cardOnly: all.filter(j => !ordinary.includes(j))};
  }
  function mergeTarget() {
    if (M.phase !== 'play' || !M.s || armed() === SPLIT_CROWN) return -1;
    const s = boardView(), to = splitPartner(s, M.selected);
    return to >= 0 && mergeLegal(s, M.selected, to) ? to : -1;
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
    if (charging) return true;
    if (link) return false; // online clocks belong to the server
    if (!running() || last == null) return false;
    t = t == null ? now() : t;
    const seat = activeSeat(), g = generation, ply = M.history.length, phase = M.phase;
    M.clocks[seat] = Math.max(0, M.clocks[seat] - Math.max(0, t - last));
    last = t;
    charging = true;
    try { emit('clock', {seat, ms: M.clocks[seat]}); }
    finally { charging = false; }
    if (g !== generation || ply !== M.history.length || phase !== M.phase) return true;
    if (M.clocks[seat] > 0) return false;
    if (M.clock === 'move' && timeout()) return true;
    M.result = `${enemy(seat)} seat wins · time`;
    finishMatch();
    return true;
  }
  // Standard: finish the move using a safe promotion and a random pick, or choose a random legal action.
  function timeout() {
    last = null; // the budget is spent: attempt()'s pause() must not charge it again
    const seat = activeSeat();
    let action;
    if (M.phase === 'place' || M.phase === 'promote') {
      const {from, to, promo = M.promotion?.choices[0]} = M.placing || M.promotion, card = armed() || null;
      const choices = picks(M.s, from, to, promo || undefined, card || undefined);
      action = {t: 'move', from, to, promo, card, place: choices.length ? choices[Math.floor(random() * choices.length)] : null};
      if (!actionLegal(M.s, action, M.hands[seat], M.used[seat])) action = null;
    }
    if (!action) {
      action = randomAction(M.s, random, M.hands[seat].filter(id => playable(id)));
      if (action) M.held = M.hands[seat].indexOf(actionCard(action));
    }
    if (!action) return false;
    M.selected = -1;
    timedOut = true;
    attempt(action);
    return true;
  }
  // Stop the clock. Returns true if the final charge ended the match on time.
  function pause() { const ended = charge(); if (!ended) last = null; return ended; }
  function resume() { last = openingClockHeld() ? null : now(); }
  function finishMatch() {
    M.phase = 'over'; M.selected = M.held = -1; M.promotion = null; M.placing = null; M.fight = null; last = null;
    M.drawOffer = null;
    emit('over', {result: M.result});
  }

  function begin(options) {
    if (link) return false; // online matches start from receive()
    if (!SEATS.every(seat => CM.decks.ready(seat))) return false;
    const decks = Object.fromEntries(SEATS.map(seat => [seat, CM.decks.get(seat)]));
    const o = options || {};
    random = typeof o.random === 'function' ? o.random : Math.random;
    now = typeof o.now === 'function' ? o.now : () => performance.now();
    return startLocal(CM.settings, decks);
  }

  function startSolo({side = 'White', difficulty = 'easy', random: rng = Math.random, now: time = () => performance.now()} = {}) {
    if (link || !['White', 'Black', 'Random'].includes(side) || !['easy', 'normal'].includes(difficulty)) return false;
    const settings = CM.settings.values(), human = CM.decks.get('White');
    if (human.length !== CM.decks.size(settings) || !CM.decks.valid(human, settings)) return false;
    return beginSolo({side, difficulty, settings, human, rng, time});
  }

  function rematchSolo() {
    return !link && M.phase === 'over' && !!soloSetup && beginSolo(soloSetup);
  }

  function beginSolo(setup) {
    const {side, settings, human, rng, time} = setup;
    const humanSeat = side === 'Random' ? SEATS[Math.floor(rng() * SEATS.length)] : side;
    const computer = CM.decks.randomDeck(rng, settings);
    if (computer.length !== CM.decks.size(settings) || !CM.decks.valid(computer, settings)) return false;
    random = rng;
    now = time;
    return startLocal(settings, {[humanSeat]: human, [enemy(humanSeat)]: computer}, humanSeat, setup);
  }

  function startTutorial() {
    if (link || (M.phase !== 'idle' && M.mode !== 'tutorial')) return false;
    generation++;
    soloSetup = null;
    Object.assign(M, blank());
    M.mode = 'tutorial'; M.humanSeat = 'White'; M.phase = 'play';
    M.s = newGame();
    M.s.b.fill('');
    for (const [at, piece] of [[xy(4, 0), 'k'], [xy(5, 0), 'b'], [xy(4, 1), 'p'], [xy(2, 6), 'P'], [E2, 'P'], [xy(4, 7), 'K']]) {
      M.s.b[at] = piece;
    }
    M.s.rights = '';
    M.decks.White = ['boots'];
    random = Math.random;
    last = null; dispatching = settleQueued = timedOut = false;
    positions = {};
    countPosition(positions, M);
    emit('start', {});
    return true;
  }

  function startLocal(settings, decks, humanSeat = null, setup = null) {
    const g = ++generation;
    soloSetup = setup;
    Object.assign(M, blank());
    M.humanSeat = humanSeat;
    M.mode = humanSeat ? 'solo' : 'local';
    M.soloDifficulty = setup?.difficulty ?? null;
    M.format = settings.format; M.preset = settings.preset;
    M.clock = settings.clock === 'move' ? 'move' : 'game';
    M.moveSec = M.clock === 'move' ? settings.moveSec : null;
    M.deckSize = M.clock === 'move' ? settings.deckSize : formats[M.format][2];
    // The opening world: the chosen one, or Random drawn before the shuffles (server match.js startMatch does the same).
    const worlds = Object.keys(cards).filter(id => cards[id][0] === 5), pick = settings.world;
    const opening = M.preset !== 'Chaos' ? null : worlds.includes(pick) ? pick : worlds[Math.floor(random() * worlds.length)];
    M.s = newGame({mode: opening, table: M.preset === 'Unhinged' ? 'unhinged' : null});
    for (const seat of SEATS) {
      M.decks[seat] = shuffled(decks[seat]);
      M.clocks[seat] = M.clock === 'move' ? M.moveSec * 1000 : formats[M.format][0] * 1000;
    }
    settleQueued = timedOut = false;
    positions = {};
    countPosition(positions, M);
    dispatching = !!humanSeat;
    M.phase = humanSeat ? 'opening' : 'play';
    if (humanSeat) last = null;
    else resume();
    try {
      emit('start', {format: M.format, preset: M.preset, clock: M.clock});
      if (opening && g === generation) emit('world', {id: opening, opening: true});
    } finally { if (g === generation) dispatching = false; }
    return true;
  }

  // The opening presentation releases the first ply, with White to move and both clocks still full.
  function readySolo(token) {
    if (!soloCurrent(token) || M.phase !== 'opening' || dispatching) return false;
    return readySoloPly();
  }

  function readySoloPly() {
    M.phase = 'play';
    resume();
    emit('solo-ready', {seat: activeSeat(), token: soloToken()});
    return true;
  }

  function canTry(from, to) {
    const s = boardView(), card = armed();
    if (!s?.sniperFog || !inBoard(from) || !inBoard(to) || side(s.b[from]) !== s.turn ||
        card === SPLIT_CROWN || card && (!cardReady(s, card, M.used[activeSeat()]) ||
          PIECE_OF[card] && !PIECE_OF[card].includes(s.b[from].toLowerCase()))) return false;
    if (targets(s, from, card).includes(to)) return true;
    if (!isPawn(s.b[from]) || s.b[to] || from === to) return false;
    const b = s.b.slice();
    b[to] = armyPiece('b', enemy(s.turn));
    return targets({...s, b}, from, card).includes(to);
  }

  function select(sq, choice) {
    if (!playerTurn()) return false;
    if (M.phase !== 'play') return false;
    sq = Number(sq);
    if (charge()) return false;
    if (armed() === SPLIT_CROWN) {
      // Both picks stay in play so a Standard timeout still chooses from all legal actions.
      if (M.selected === sq && sq >= 0) M.selected = -1;
      else if (!castTargets().includes(sq)) return false;
      else if (M.selected >= 0) return submit({t: 'cast', from: M.selected, to: sq});
      else M.selected = sq;
      emit('select', {sq: M.selected});
      return true;
    }
    const ordinary = M.selected >= 0 && moveTargets().all.includes(sq);
    if (sq >= 0 && sq === mergeTarget() && choice !== 'swap') {
      const from = M.selected;
      if (!ordinary || choice === 'merge') return submit({t: 'merge', from, to: sq});
      emit('merge-choice', {from, to: sq});
      return true;
    }
    if (ordinary || canTry(M.selected, sq)) {
      const from = M.selected;
      if (M.s.b[from].toLowerCase() === 'p' && (sq < 8 || sq > 55)) {
        M.phase = 'promote'; // the clock keeps running while the player picks a piece
        M.promotion = {from, to: sq, choices: ordinary ? promotionChoices(boardView(), from, sq, armed()) : PROMOTIONS.slice()};
        emit('promote', {...M.promotion});
      } else proceed(from, sq);
      return true;
    }
    M.selected = sq !== M.selected && (movable(sq) || splitPartner(boardView(), sq) >= 0) ? sq : -1;
    emit('select', {sq: M.selected});
    return true;
  }

  function arm(index) {
    if (!playerTurn()) return false;
    if (M.phase !== 'play') return false;
    index = Number(index);
    const hand = M.hands[activeSeat()];
    let next;
    if (index < 0 || index === M.held) next = -1;
    else if (index < hand.length && playable(hand[index])) next = index;
    else return false;
    const previous = M.selected, wasCasting = armed() === SPLIT_CROWN;
    M.held = next;
    if (previous >= 0 && (wasCasting || !movable(previous))) M.selected = -1;
    emit('arm', {index: next, id: next >= 0 ? hand[next] : null});
    if (M.selected !== previous) emit('select', {sq: M.selected});
    return true;
  }

  function promote(piece) {
    if (!playerTurn()) return false;
    if (M.phase !== 'promote') return false;
    if (charge()) return false;
    const {from, to, choices} = M.promotion;
    if (!piece) { // cancel: back to the board with the piece still selected; the clock never stopped
      M.promotion = null; M.phase = 'play';
      emit('select', {sq: M.selected});
      return true;
    }
    if (!choices.includes(piece)) return false;
    proceed(from, to, piece);
    return true;
  }

  // A pick phase follows when engine picks() offers squares: kind 'place' (Drummer Boy's pawn), 'snare' (Snare's hidden
  // square), 'convert' (a charmed queen's neighbour) or 'fuse' (Here Be Dragons: the bishop to lose); every other move goes on.
  function proceed(from, to, promo) {
    const card = armed(), squares = picks(boardView(), from, to, promo || undefined, card || undefined);
    if (!squares.length) return attempt(moveIntent(from, to, promo));
    const kind = card === 'drummer' ? 'place' : card === 'snare' ? 'snare' : card === 'dragon' ? 'fuse' : 'convert';
    M.promotion = null;
    M.phase = 'place';
    M.placing = {from, to, promo: promo || null, squares, kind};
    emit('place', {from, to, squares: squares.slice(), kind});
  }
  function place(sq) {
    if (!playerTurn()) return false;
    if (M.phase !== 'place') return false;
    if (charge()) return false;
    const {from, to, promo, squares} = M.placing;
    if (sq == null) { // back: the board with the piece still selected; the clock never stopped
      M.placing = null; M.phase = 'play';
      emit('select', {sq: M.selected});
      return true;
    }
    sq = Number(sq);
    if (!squares.includes(sq)) return false;
    attempt(moveIntent(from, to, promo, sq));
    return true;
  }

  function moveIntent(from, to, promo = null, place = null) {
    return {t: 'move', from, to, card: armed() || null, promo, place};
  }
  function submit(action) {
    if (!action || M.phase !== 'play' || !playerTurn() || charge()) return false;
    return validateAndAttempt(action);
  }

  function submitComputer(token, action) {
    if (!action || !computerTurn(token) || charge() || !computerTurn(token)) return false;
    return validateAndAttempt(action);
  }

  function computerPosition() {
    const token = soloToken();
    if (!computerTurn(token)) return null;
    const seat = activeSeat(), s = sniperView(M.s, seat);
    const status = (s.status || []).filter(x => x.kind !== 'trap' || x.seat === seat).map(x => {
      const {kind, at, owner, seat: ownerSeat, plies, n, id, power} = x;
      return {kind, at, ...(owner != null && {owner}), ...(ownerSeat != null && {seat: ownerSeat}),
        ...(plies != null && {plies}), ...(n != null && {n}), ...(id != null && {id}), ...(power != null && {power})};
    });
    const clocks = {...M.clocks};
    if (last != null) clocks[seat] = Math.max(0, clocks[seat] - Math.max(0, now() - last));
    return {
      token,
      snapshot: {
        seat, difficulty: M.soloDifficulty,
        state: {b: s.b.slice(), turn: s.turn, rights: s.rights, ep: s.ep, mode: s.mode,
          woken: s.woken.slice(), table: s.table, laws: s.laws?.slice(), loanMask: s.loanMask,
          swapped: s.swapped, splitId: s.splitId, losses: s.losses && {...s.losses},
          ...(s.sealedCenter && {sealedCenter: true}), ...(Object.hasOwn(s, 'sniperFog') && {sniperFog: s.sniperFog, oblivionGuaranteed: s.oblivionGuaranteed}), ...(status.length && {status})},
        // The previous mover is public and determines whether a control card can be played.
        previousSeat: s.lastMove?.mover ?? null,
        hand: M.hands[seat].slice(), used: {White: M.used.White.slice(), Black: M.used.Black.slice()},
        handCount: {White: M.hands.White.length, Black: M.hands.Black.length},
        deckCount: {White: M.decks.White.length, Black: M.decks.Black.length}, clocks, clockRunning: last != null
      }
    };
  }

  // Both callers validate against live state. Only the authority decides effects, draws and cast results.
  function validateAndAttempt(action) {
    const {t, from, to, card = null, promo = null, place = null} = action;
    const intent = t === 'cast' || t === 'merge' ? {t, from, to} : {t, from, to, card, promo, place};
    return M.phase === 'play' && attempt(intent);
  }
  // Only an ordinary move can open a duel. The clock stops before a local action commits.
  function attempt(action) {
    if (link) return onlineAttempt(action);
    if (M.mode === 'tutorial' && playerTurn() && (action.t !== 'move' || !tutorialMove(action.from, action.to, action.card))) return false;
    const acting = activeSeat();
    if (!timedOut && !actionLegal(M.s, action, M.hands[acting], M.used[acting])) {
      M.promotion = null; M.placing = null; M.phase = 'play';
      emit('select', {sq: M.selected});
      emit('illegal', {});
      return false;
    }
    if (pause()) return false;
    M.promotion = null; M.placing = null;
    const {t, from, to, promo, card, place: at} = action;
    const outcome = oblivionOutcome(M.s, action, random);
    if (!outcome && t === 'move' && duelOpens(M.s, from, to, card, at == null ? undefined : at)) {
      timedOut = false; // only a move that commits at once is marked as a timeout
      const army = M.s.turn, attacker = activeSeat();
      M.phase = 'duel';
      M.fight = {
        from, to, promo: promo || null, place: at == null ? null : at, card: card || null, army, attacker,
        privacy: sniperSecrets(M.s, M.s, action, []),
        defender: controller(M.s, enemy(army)), chooser: attacker, round: 1,
        ...duelStart(M.s, from, to), fighters: [M.s.b[from], M.s.b[to]], choices: [], last: null, hit: null, end: null, live: M.mode === 'solo' || duelLive
      };
      emit('duel', duelDetail('choose'));
      return true;
    }
    commit(action, outcome);
    return true;
  }
  function duelDetail(stage, extra) {
    const f = M.fight;
    return sniperFightView({stage, seat: f.chooser, privacy: f.privacy, attacker: f.attacker, defender: f.defender, army: f.army,
      from: f.from, to: f.to, ...(f.privacy && {fighters: f.fighters}), h: f.h.slice(), max: (f.max || f.h).slice(), round: f.round, last: f.last && f.last.slice(),
      hit: f.hit ? f.hit.slice() : null, end: f.end || null, ...(f.live ? {live: true} : {}), ...extra}, playerSeat());
  }
  // Round rules live in the engine (duelRound, section 6.3): Strike beats Guard, Guard beats Special, Special beats
  // Strike; a double knockout is defended; after DUEL_ROUNDS the higher share of health wins, ties defended.
  function duelChoose(n, seat) {
    if (link) return onlineDuel(n, seat);
    if (M.phase !== 'duel' || ![0, 1, 2].includes(n) || !M.fight || M.fight.live || seat !== M.fight.chooser) return false;
    const f = M.fight;
    f.choices.push(n);
    if (f.choices.length === 1) {
      f.chooser = f.defender;
      emit('duel', duelDetail('sealed'));
      return true;
    }
    const [a, b] = f.choices, round = duelRound(f, a, b);
    f.h = round.h; f.choices = []; f.last = [a, b]; f.hit = round.hit; f.end = round.end;
    if (round.outcome) return finishDuel(round.outcome);
    f.round++; f.chooser = f.attacker;
    emit('duel', duelDetail('round'));
    return true;
  }
  // The local real-time fight (section 6.4) reports its result; only a live local duel accepts it.
  function duelEnd(outcome, h, end) {
    if (link || M.phase !== 'duel' || !M.fight || !M.fight.live) return false;
    if (outcome !== 'capture won' && outcome !== 'defended') return false;
    const okH = Array.isArray(h) && h.length === 2 && h.every(Number.isInteger);
    if (h !== undefined && !okH) return false;
    const f = M.fight;
    if (okH) f.h = h.slice();
    f.end = end === 'time' ? 'time' : 'ko';
    return finishDuel(outcome);
  }
  function finishDuel(outcome) {
    const f = M.fight, detail = duelDetail('done', {outcome, seat: null});
    M.fight = null;
    const g = generation;
    emit('duel', detail);
    if (g === generation && M.phase === 'duel') commit({t: 'move', from: f.from, to: f.to, promo: f.promo, card: f.card, place: f.place}, outcome);
    return true;
  }
  // 'live' (default) or 'picks' for local duels; online is always picks. Takes effect at the next duel.
  function duelMode(mode) { if (mode === 'live' || mode === 'picks') duelLive = mode === 'live'; return duelLive ? 'live' : 'picks'; }

  // Solo keeps the complete effects in the authority. Its presentation events follow the room's per-seat visibility.
  function emitEffect(e) {
    const human = M.humanSeat;
    if (human) {
      if (e.kind === 'trap' && e.seat !== human || e.kind === 'spring' && e.result === 'held' && e.by !== human) return;
      if (e.kind === 'draw' && e.seat !== human && e.id != null) e = {...e, id: null, hidden: true};
    }
    emit('effect', e);
  }

  function commit(action, outcome) {
    const s0 = M.s, s = resolveAction(s0, action, {outcome, random});
    const record = actionRecord(s0, s, action, outcome), {army, seat, card} = record;
    M.s = s;
    const {gain, scorer} = actionScore(s0, s, action, outcome);
    if (scorer) M.scores[scorer] += gain;
    if (card) {
      const hand = M.hands[seat];
      hand.splice(hand[M.held] === card ? M.held : hand.indexOf(card), 1);
      M.used[seat].push(card);
    }
    const effects = applyEffects(M, seat, s.lastMove.effects, random);
    // Standard refills the mover's next budget (plus a banked Pocket Watch); Classic adds increment and the bonus.
    if (M.clock) {
      M.clocks[seat] = M.clock === 'move' ? M.moveSec * 1000 + s.lastMove.clockBonusMs
        : M.clocks[seat] + formats[M.format][1] * 1000 + s.lastMove.clockBonusMs;
    }
    const wasTimeout = timedOut;
    timedOut = false;
    const dealt = M.decks[seat].length > 0;
    const drawn = draw(M.decks[seat], M.hands[seat]);
    // docs/design/chaos-activation.md: one world die per turn, after the draw, while the mover holds a dormant world card.
    const roll = rollWorlds(s, M.hands[seat], random);
    M.fresh[seat] = dealt;
    const verdict = ending(s, M.hands[activeSeat()].filter(id => playable(id)));
    const repeated = countPosition(positions, M) >= 3;
    // Name the winning seat; a Treaty on the mating ply credits the seat that moved.
    M.result = verdict.replace(/^(White|Black) wins/, (_, w) => `${w === army ? seat : enemy(seat)} seat wins (${w} army)`) ||
      (repeated ? REPETITION_DRAW : '');
    const expiredOffer = M.drawOffer && M.drawOffer.from !== seat;
    if (expiredOffer) M.drawOffer = null;
    M.selected = M.held = -1; M.promotion = null; M.placing = null; M.fight = null; last = null;
    M.phase = 'resolving';
    const world = card && cards[card][0] === 5 ? card : null, replaced = world ? s0.mode || null : null;
    const privacy = sniperSecrets(s0, s, s.lastMove.outcome === 'refused' ? {...action, card: null} : action, effects);
    M.lastMove = {...record, gain, scorer, ...(privacy && {privacy}),
      world, replaced, dealt, roll, bonusMs: s.lastMove.clockBonusMs, effects, timeout: wasTimeout};
    const move = publicMove(record, M.history.length + 1);
    M.history.push(move.bomb && privacy ? {...move, privacy} : move);
    const g = generation;
    dispatching = true;
    try {
      const {effects: visibleEffects, ...visibleMove} = sniperMoveView({...move, gain, effects}, viewer(), privacy);
      emit('move', visibleMove);
      for (const e of visibleEffects) if (g === generation) emitEffect(e);
      if (world && g === generation) emit('world', {id: world, replaced});
      if ((dealt || roll) && g === generation) emit('draw', {seat, id: M.humanSeat && seat !== M.humanSeat ? null : drawn, roll});
      if (expiredOffer && g === generation) emit('draw-offer', null);
    } finally { if (g === generation) dispatching = false; }
    if (g !== generation) return;
    if (settleQueued) { settleQueued = false; settle(settleToken()); }
  }

  function settle(token) {
    if (M.humanSeat ? !currentPly(token) : token != null) return false;
    if (link) return onlineSettle();
    if (M.phase !== 'resolving') return false;
    if (dispatching) { settleQueued = true; return true; }
    if (M.mode === 'tutorial') {
      const ply = M.history.length;
      M.phase = ply === 5 ? 'complete' : 'play';
      if (ply === 1 || ply === 3) return validateAndAttempt(TUTORIAL_REPLIES[(ply - 1) / 2]);
      emit('settled', {});
      return true;
    }
    if (M.result) { finishMatch(); return true; }
    if (M.mode === 'solo') return readySoloPly();
    M.phase = 'handoff';
    emit('handoff', {to: activeSeat(), army: M.s.turn, from: M.lastMove.seat, move: sniperMoveView(M.lastMove, activeSeat())});
    return true;
  }

  function reveal() {
    if (link) return false; // online there is no curtain; settle() emits 'reveal' itself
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
    if (link) return onlineResign();
    if (M.mode === 'tutorial') return false;
    if (!running() && !(M.mode === 'solo' && !M.result && ['opening', 'resolving', 'duel'].includes(M.phase))) return false;
    const g = generation;
    if (charge() && (!M.humanSeat || g !== generation || M.result)) return false;
    M.result = `${enemy(M.humanSeat || activeSeat())} seat wins · resignation`;
    finishMatch();
    return true;
  }

  function offerDraw() {
    if (M.spectator || M.phase !== 'play' || M.result || M.humanSeat || M.drawOffer) return false;
    if (link) { link.send({t: 'offerDraw', v: version}); return true; }
    if (charge()) return false;
    M.drawOffer = {from: activeSeat(), id: ++drawSequence};
    emit('draw-offer', M.drawOffer);
    return true;
  }

  function respondDraw(id, accept) {
    if (M.spectator || M.phase !== 'play' || M.result || M.humanSeat || !M.drawOffer || M.drawOffer.id !== id || typeof accept !== 'boolean') return false;
    if (link) {
      if (M.drawOffer.from === M.seat) return false;
      link.send({t: 'respondDraw', id, accept});
      return true;
    }
    if (charge()) return false;
    M.drawOffer = null;
    if (accept) { M.result = AGREEMENT_DRAW; finishMatch(); }
    else emit('draw-offer', null);
    return true;
  }

  function tick(nowMs) {
    if (link) return onlineTick(nowMs);
    if (!running() || last == null) return false;
    charge(nowMs);
    return true;
  }

  function quit() {
    if (link) { detach(); return quit(); }
    generation++;
    soloSetup = null;
    Object.assign(M, blank());
    positions = {};
    last = null; dispatching = settleQueued = false;
    emit('quit', {});
  }

  // ---- Online mode. attach({seat, send, now?}) hands the session to a server link (CM.online);
  // send(obj) transmits one intent. receive(msg) takes server 'welcome', 'update' and 'error' messages.
  // detach() drops the link; a match on screen keeps its last state but takes no more input.
  const PHASES = {play: 'play', duel: 'duel', over: 'over'};
  const phaseOf = v => v && PHASES[v.phase] || 'play';
  const count = (o, seat) => o && Number.isInteger(o[seat]) && o[seat] > 0 ? o[seat] : 0;
  const nulls = n => Array(n).fill(null);
  // CM.match fields from a per-seat server view (common.md view contract). The opponent's hand and
  // both decks become arrays of null of the right length, so every count on screen reads .length.
  function fromView(v, seat) {
    const num = (o, k) => o && Number.isFinite(o[k]) ? o[k] : 0;
    const hands = {White: nulls(count(v.handCount, 'White')), Black: nulls(count(v.handCount, 'Black'))};
    const fresh = {White: false, Black: false};
    if (seat) {
      hands[seat] = Array.isArray(v.hand) ? v.hand.slice() : [];
      fresh[seat] = !!v.fresh;
    }
    return {
      s: v.s || null, hands, decks: {White: nulls(count(v.deckCount, 'White')), Black: nulls(count(v.deckCount, 'Black'))},
      clocks: {White: num(v.clocks, 'White'), Black: num(v.clocks, 'Black')},
      scores: {White: num(v.scores, 'White'), Black: num(v.scores, 'Black')},
      used: {White: Array.isArray(v.used && v.used.White) ? v.used.White.slice() : [], Black: Array.isArray(v.used && v.used.Black) ? v.used.Black.slice() : []},
      mode: 'online', phase: phaseOf(v), selected: -1, held: -1, result: v.result || '', lastMove: v.lastMove || null,
      drawOffer: v.drawOffer || null,
      names: v.names || {}, fresh,
      fight: v.fight ? {...v.fight, choices: []} : null, promotion: null, placing: null, format: v.format || null, preset: v.preset || null,
      clock: v.clock === 'move' ? 'move' : 'game', moveSec: v.moveSec || null, deckSize: v.deckSize || null
    };
  }
  function takeView(msg) {
    view = msg.view;
    const v = view.clocks || {};
    clockBase = {clocks: {White: Number(v.White) || 0, Black: Number(v.Black) || 0},
      running: view.running === 'White' || view.running === 'Black' ? view.running : null,
      at: onlineNow(), startsIn: Math.max(0, Number(msg.startsIn) || 0)};
    Object.assign(M, fromView(view, link.seat));
    M.seat = link.seat;
    M.spectator = link.spectator;
  }
  function attach(o) {
    if (!o || (!o.spectator && (!SEATS.includes(o.seat) || typeof o.send !== 'function'))) return false;
    if (!link) { // a local match in progress stops here
      generation++;
      soloSetup = null;
      Object.assign(M, blank());
      last = null; dispatching = settleQueued = false; view = null; clockBase = null; version = 0; awaiting = false;
    }
    link = o.spectator ? {seat: null, spectator: true, send: () => false} : {seat: o.seat, spectator: false, send: o.send};
    onlineNow = typeof o.now === 'function' ? o.now : () => performance.now();
    M.mode = 'online';
    M.seat = link.seat;
    M.spectator = link.spectator;
    return true;
  }
  function detach() {
    if (!link) return false;
    link = null; view = null; clockBase = null; version = 0; awaiting = false;
    generation++; dispatching = settleQueued = false;
    M.seat = null;
    if (M.phase !== 'idle') { M.phase = 'over'; M.selected = M.held = -1; M.promotion = null; }
    return true;
  }
  // Reject malformed snapshots before the transport or the session adopts their state.
  function acceptsView(view) {
    const s = view?.s;
    return !!s && SEATS.includes(s.turn) && Array.isArray(s.b) && s.b.length === 64 &&
      s.b.every(p => typeof p === 'string' && (p === '' || /^[pnbrqkd]$/i.test(p))) &&
      (s.status == null || Array.isArray(s.status) && s.status.every(x => x && inBoard(x.at) && typeof x.kind === 'string')) &&
      (view.history == null || Array.isArray(view.history) && view.history.every(move => move && typeof move.piece === 'string'));
  }
  function receive(msg) {
    if (!link || !msg || typeof msg !== 'object') return false;
    if (msg.view != null && !acceptsView(msg.view)) return false;
    if (Number.isInteger(msg.v)) version = msg.v;
    if (msg.t === 'welcome') return onlineWelcome(msg);
    if (msg.t === 'update') return onlineUpdate(msg);
    if (msg.t === 'error') return onlineError(msg);
    return false;
  }
  // The full snapshot (also every reconnect): rebuild CM.match, then let screens rebuild from 'start'.
  function onlineWelcome(msg) {
    if (!link.spectator && SEATS.includes(msg.seat)) link.seat = M.seat = msg.seat;
    awaiting = false;
    if (!msg.view || typeof msg.view !== 'object') return true; // lobby: no match yet
    generation++; dispatching = settleQueued = false;
    Object.assign(M, blank());
    takeView(msg);
    M.history = Array.isArray(view.history) ? view.history.map(move => publicMove(move, move.seq)) : [];
    const g = generation;
    emit('start', {format: M.format, preset: M.preset, online: true});
    if (g !== generation) return true;
    if (M.phase === 'duel' && M.fight) emit('duel', duelDetail(M.fight.sealed ? 'sealed' : M.fight.round > 1 ? 'round' : 'choose'));
    else if (M.phase === 'over') emit('over', {result: M.result});
    return true;
  }
  function onlineUpdate(msg) {
    // An offer or decline changes no move state. Keep any selection, pick or presentation in flight.
    if (msg.events?.length === 1 && msg.events[0]?.name === 'draw-offer') {
      M.drawOffer = msg.view?.drawOffer || null;
      if (view) view.drawOffer = M.drawOffer;
      emit('draw-offer', M.drawOffer);
      return true;
    }
    const events = (Array.isArray(msg.events) ? msg.events : []).filter(e => e && SERVER_EVENTS.includes(e.name));
    const begins = events.some(e => e.name === 'start'), moved = events.some(e => e.name === 'move');
    // A result in its own update while the last move still animates (the server's chunked end check
    // sends a mate after the move) waits for settle(), exactly like [move, over] in one update.
    const animating = !begins && !moved && M.phase === 'resolving' && !awaiting && events.some(e => e.name === 'over');
    awaiting = false;
    if (begins) { generation++; dispatching = settleQueued = false; Object.assign(M, blank()); }
    const previousOffer = M.drawOffer;
    if (msg.view && typeof msg.view === 'object') takeView(msg);
    if (moved || animating) M.phase = 'resolving'; // the table animates, then settle() moves on
    const g = generation;
    dispatching = true;
    try {
      for (const e of events) {
        if (g !== generation) break;
        if (e.name === 'start') emit('start', {format: M.format, preset: M.preset, online: true});
        else if (e.name === 'over' && (moved || animating)) continue; // settle() ends the match after the move animates
        else {
          if (e.name === 'move' && e.detail) {
            const seq = e.detail.seq || M.history.length + 1;
            if (!M.history.length || seq > M.history.at(-1).seq) M.history.push(publicMove(e.detail, seq));
          }
          emit(e.name, e.detail);
        }
      }
      if (previousOffer && !M.drawOffer && g === generation) emit('draw-offer', null);
    } finally { if (g === generation) dispatching = false; }
    if (g !== generation) return true;
    if (settleQueued) { settleQueued = false; settle(); }
    return true;
  }
  // A rejected intent: unlock input with the phase of the last view (a fresh 'welcome' usually follows).
  function onlineError() {
    if (!awaiting) return true;
    awaiting = false;
    M.phase = view ? phaseOf(view) : 'play';
    M.selected = -1; M.promotion = null; M.placing = null;
    emit('select', {sq: -1});
    return true;
  }
  function onlineAttempt(action) {
    if (M.spectator) return false;
    const {t, ...fields} = action;
    M.promotion = null; M.placing = null; M.phase = 'resolving'; awaiting = true; // no optimistic board change
    link.send({t, v: version, ...fields});
    return true;
  }
  function onlineDuel(n, seat) {
    if (M.spectator || M.phase !== 'duel' || ![0, 1, 2].includes(n) || !M.fight || awaiting) return false;
    if (seat !== M.seat || seat !== M.fight.chooser) return false;
    awaiting = true;
    link.send({t: 'duel', v: version, pick: n});
    return true;
  }
  function onlineSettle() {
    if (M.phase !== 'resolving' || awaiting) return false;
    if (dispatching) { settleQueued = true; return true; }
    const phase = phaseOf(view);
    if (phase === 'over') { finishMatch(); return true; }
    M.phase = phase;
    if (phase === 'play') {
      if (M.spectator) { emit('settled', {seat: null, newest: null}); return true; }
      const hand = M.hands[M.seat];
      const ownTurn = activeSeat() === M.seat;
      const newest = M.fresh[M.seat] && hand.length ? hand[hand.length - 1] : null;
      if (ownTurn) M.fresh[M.seat] = false;
      emit(ownTurn ? 'reveal' : 'settled', {seat: M.seat, newest});
    }
    return true;
  }
  function onlineResign() {
    if (M.spectator || M.phase === 'idle' || M.phase === 'over') return false;
    link.send({t: 'resign'});
    return true;
  }
  // Display only: counts down the server's running seat from receipt + startsIn; never ends a match.
  function onlineTick(nowMs) {
    if (!clockBase || !clockBase.running || M.phase === 'over' || M.phase === 'idle') return false;
    const t = nowMs == null ? onlineNow() : nowMs, seat = clockBase.running;
    M.clocks[seat] = Math.max(0, clockBase.clocks[seat] - Math.max(0, t - clockBase.at - clockBase.startsIn));
    emit('clock', {seat, ms: M.clocks[seat]});
    return true;
  }

  CM.playerName = seat => M.mode === 'solo' && seat === enemy(M.humanSeat) ? CM.t('solo.computer') : M.names[seat] || CM.seatName(seat);
  CM.rulePreview = (id, banner = false) => id === 'duel'
    ? CM.t(banner ? 'rules.duel.banner' : 'rules.duel.preview', {format: CM.t(M.seat || M.spectator || (!M.humanSeat && !duelLive) ? 'rules.duel.picks' : 'rules.duel.live')})
    : CM.t(id === 'potion' ? 'rules.potion.preview' : 'rules.dragon.preview');
  CM.session = {
    start: begin, select, submit, arm, promote, place, reveal, duelChoose, duelEnd, duelMode, resign, offerDraw, respondDraw, tick, quit, settle,
    activeSeat, armyOf, playable, boardView, moveView, historyView, canTry, targets: moveTargets, movable, armed, castTargets, mergeTarget, openingClockHeld, onlineClockSeat,
    attach, detach, receive, fromView, acceptsView,
    startSolo, rematchSolo, readySolo, soloToken, soloCurrent, computerTurn, computerPosition, submitComputer, playerSeat,
    startTutorial, tutorialCue, settleToken
  };
})();
