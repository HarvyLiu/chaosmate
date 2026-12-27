'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const files = ['game.js', ...['bus', 'settings', 'decks', 'session', 'solo-planner', 'solo', 'fighter'].map(id => `app/core/${id}.js`)];
const scripts = files.map(file => new vm.Script(readFileSync(join(__dirname, '..', file), 'utf8'), {filename: file}));
const plain = value => JSON.parse(JSON.stringify(value));
const rng = seed => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const sq = name => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);
const move = (from, to, card = null, place = null, promo = null) => ({t: 'move', from: sq(from), to: sq(to), card, promo, place});
const split = (t, from, to) => ({t, from: sq(from), to: sq(to)});

function app(storage = new Map()) {
  const localStorage = {getItem: id => storage.get(id), setItem: (id, value) => storage.set(id, value)};
  const ctx = vm.createContext({performance, localStorage, setTimeout, clearTimeout});
  ctx.window = ctx;
  for (const script of scripts) script.runInContext(ctx);
  const {session: S, match: M, settings, decks, solo, soloPlanner, bus} = ctx.CM;
  const engine = vm.runInContext('({start, legalActions, actionLegal, ending, resolveAction, randomAction, controller, cards})', ctx);
  let clock = 0;
  function begin(side = 'Black', random = rng(49372), difficulty = 'normal') {
    assert.ok(S.startSolo({side, difficulty, random, now: () => clock}));
    assert.ok(S.readySolo(S.soloToken()));
  }
  function board(pieces, flags = {}) {
    M.s = engine.start();
    M.s.b.fill('');
    M.s.rights = '';
    for (const [at, piece] of Object.entries(pieces)) M.s.b[sq(at)] = piece;
    Object.assign(M.s, flags);
  }
  const advance = ms => { clock += ms; };
  const settle = () => S.settle(S.soloToken());
  const computer = action => S.submitComputer(S.soloToken(), action);
  function decision(seed = 12) {
    const {snapshot} = S.computerPosition();
    const plan = soloPlanner.plan(snapshot, seed);
    let result;
    do { result = plan.advance(Infinity); } while (!result.done);
    assert.ok(!result.action || engine.actionLegal(M.s, result.action, M.hands[snapshot.seat], M.used[snapshot.seat]));
    return plain(result);
  }
  return {S, M, settings, decks, solo, soloPlanner, engine, fighter: ctx.CM.fighter, bus, storage, begin, board, advance, settle, computer, decision};
}

for (const [preset, side, seed] of [['Standard', 'White', 3], ['Chaos', 'Black', 65], ['Unhinged', 'Black', 10]]) {
  test(`complete Normal Solo match from the initial position under ${preset}`, t => {
    const {S, M, settings, engine, fighter, begin, settle, computer, decision} = app();
    settings.set({preset, world: 'race', deckSize: 6});
    begin(side, rng(seed));
    const human = rng(seed + 1);
    let duels = 0;
    while (M.phase === 'play' && M.history.length < 120) {
      const cpu = S.activeSeat() !== side;
      const action = cpu ? decision(seed + M.history.length).action
        : engine.randomAction(M.s, human, M.hands[side].filter(id => S.playable(id, side)));
      assert.ok(action && (cpu ? computer(action) : S.submit(action)));
      if (M.phase === 'duel') {
        const {h} = M.fight, state = fighter.init(...h);
        const inputs = [fighter.computerInput(0, rng(seed)), fighter.computerInput(1, rng(seed + 5))];
        while (!state.over) fighter.step(state, inputs.map(choose => choose(state)));
        assert.ok(S.duelEnd(state.over, state.f.map(f => f.hp), state.end));
        duels++;
      }
      assert.ok(settle());
    }
    assert.equal(M.phase, 'over', JSON.stringify({plies: M.history.length, world: M.s.mode}));
    assert.ok(M.history.length > 3 && M.result);
    if (preset === 'Unhinged') assert.ok(M.s.laws.length, 'at least one slot law was played');
    t.diagnostic(`${M.history.length} plies, ${duels} duels, ${M.result}`);
  });
}

test('Solo previews public Oblivion losses and settles a refused computer move with its full next budget', () => {
  const {S, M, settings, begin, board, advance, computer, settle} = app();
  settings.set({preset: 'Chaos', world: 'oblivion', clock: 'move', moveSec: 15, deckSize: 6});
  begin('Black', () => 0);
  board({a8: 'k', h6: 'p', f3: 'N', g1: 'K'}, {mode: 'oblivion', losses: {White: 3}});
  M.hands.White = ['watch']; M.decks.White = ['boots'];
  const snapshot = S.computerPosition().snapshot;
  assert.deepEqual(plain(snapshot.state.losses), {White: 3});
  snapshot.state.losses.White = 20;
  assert.equal(M.s.losses.White, 3);
  advance(2400);
  assert.ok(computer(move('f3', 'g5', 'watch')));
  assert.equal(M.s.b[sq('f3')], 'N'); assert.equal(M.s.b[sq('g5')], '');
  assert.equal(M.clocks.White, 15000);
  assert.deepEqual(plain(M.hands.White), ['watch', 'boots']);
  assert.deepEqual(plain(M.used.White), []);
  assert.equal(M.history[0].outcome, 'refused');
  assert.ok(settle()); assert.equal(S.activeSeat(), 'Black');
});

test('Solo commits a Nuclear Bomb and receives detached powers and barriers on its next turn', () => {
  const {S, M, begin, board, decision, settle, computer} = app();
  begin('Black', () => 0);
  board({d4: 'K', b2: 'N', e5: 'p', h8: 'k'}, {mode: 'hill'});
  M.hands.White = ['bomb'];
  assert.ok(decision().action, 'plans from the hand containing the Bomb');
  assert.ok(computer(move('d4', 'c3', 'bomb')));
  assert.equal(M.history[0].bomb.length, 3);
  assert.ok(settle());
  assert.ok(S.submit(move('h8', 'h7')));
  assert.ok(settle());
  const {snapshot} = S.computerPosition();
  assert.equal(snapshot.state.sealedCenter, true);
  const knight = snapshot.state.status.find(x => x.kind === 'power' && x.at === sq('b2'));
  assert.equal(knight.power, 'relay');
  assert.ok(decision().action);
  knight.power = 'echo';
  assert.equal(M.s.status.find(x => x.kind === 'power' && x.at === sq('b2')).power, 'relay');
  assert.ok(computer(move('b2', 'b3')));
});

test('Solo assigns White, Black and Random, waits for presentation, and preserves the draft and setup on rematch', () => {
  const {S, M, settings, decks, storage, begin} = app();
  settings.set({preset: 'Chaos', world: 'hill', deckSize: 20});
  const human = plain(decks.starter()).reverse(), savedBlack = decks.starter().slice(1);
  const stored = JSON.stringify({[decks.key('White')]: human, [decks.key('Black')]: savedBlack});
  storage.set('cmDecks', stored);
  decks.reload();
  assert.ok(S.startSolo());
  assert.equal(M.soloDifficulty, 'easy');
  S.quit();
  assert.equal(M.soloDifficulty, null);
  assert.equal(S.rematchSolo(), false);
  for (const seat of ['White', 'Black']) {
    begin(seat);
    assert.equal(S.playerSeat(), seat);
    assert.equal(S.armyOf(seat), seat);
    assert.equal(S.activeSeat(), 'White');
    assert.equal(M.s.mode, 'hill');
    assert.equal(M.seat, null);
    assert.deepEqual(plain(M.decks[seat]).sort(), human.slice().sort());
    assert.equal(storage.get('cmDecks'), stored);
    S.quit();
    assert.equal(M.soloDifficulty, null);
  }
  const samples = [0, .499999, .5, .999999];
  for (const [i, value] of samples.entries()) {
    const difficulty = i % 2 ? 'normal' : 'easy';
    const stream = rng(48092);
    let next = value;
    const random = () => { const v = next ?? stream(); next = null; return v; };
    assert.ok(S.startSolo({side: 'Random', difficulty, random, now: () => 2000}));
    const opening = S.soloToken(), seat = i < 2 ? 'White' : 'Black';
    assert.equal(M.phase, 'opening');
    assert.equal(S.playerSeat(), seat);
    assert.equal(M.soloDifficulty, difficulty);
    assert.equal(S.computerPosition(), null);
    assert.equal(S.tick(), false);
    assert.ok(S.readySolo(opening));
    assert.equal(S.activeSeat(), 'White');
    if (seat === 'Black') assert.equal(S.computerPosition().snapshot.difficulty, difficulty);
    assert.equal(M.clocks.White, 30000);
    const first = plain(M.decks[seat === 'White' ? 'Black' : 'White']).sort();
    assert.ok(S.resign());
    assert.equal(M.result, `${seat === 'White' ? 'Black' : 'White'} seat wins · resignation`);
    next = i < 2 ? .75 : .25;
    settings.set({preset: 'Standard', deckSize: 6});
    assert.ok(S.rematchSolo());
    const other = seat === 'White' ? 'Black' : 'White';
    assert.equal(S.playerSeat(), other);
    assert.equal(M.soloDifficulty, difficulty);
    assert.equal(S.readySolo(opening), false);
    assert.ok(S.readySolo(S.soloToken()));
    if (other === 'Black') assert.equal(S.computerPosition().snapshot.difficulty, difficulty);
    assert.deepEqual(plain(M.decks[other]).sort(), human.slice().sort());
    assert.notDeepEqual(plain(M.decks[seat]).sort(), first);
    assert.equal(M.deckSize, 20);
    assert.equal(M.s.mode, 'hill');
    assert.equal(storage.get('cmDecks'), stored);
    settings.set({preset: 'Chaos', deckSize: 20});
  }
  settings.set({preset: 'Standard', deckSize: 10});
  decks.remove('White', decks.get('White')[0]);
  assert.equal(S.startSolo(), false, 'an unfinished human deck cannot start over the live game');
  assert.equal(M.phase, 'play');
});

test('1,536 random full decks across all 24 configurations obey pool, rank and copy limits', () => {
  const {decks, settings, engine, storage} = app();
  for (const preset of settings.presets) {
    const configs = [
      ...settings.deckSizes.map(deckSize => ({clock: 'move', deckSize, preset})),
      ...settings.formats.map(format => ({clock: 'game', format, preset}))
    ];
    for (const config of configs) {
      settings.set(config);
      const random = rng(827154), choices = new Set(), pool = decks.pool(), quotas = decks.quotas();
      for (let i = 0; i < 64; i++) {
        const list = decks.randomDeck(random);
        assert.equal(list.length, decks.size());
        assert.ok(decks.valid(list));
        for (const id of list) {
          assert.ok(pool.includes(id));
          assert.ok(list.filter(x => x === id).length <= decks.cap(id));
          const rank = engine.cards[id][0];
          assert.ok(list.filter(x => engine.cards[x][0] === rank).length <= quotas[rank]);
        }
        choices.add(list.sort().join());
      }
      assert.ok(choices.size > 1);
    }
  }
  assert.equal(storage.has('cmDecks'), false);
});

test('Easy and the session resolve a complete card-only Drummer Boy defense', () => {
  const {S, M, engine, begin, board, bus, computer, decision} = app();
  begin('Black', undefined, 'easy');
  board({a8: 'k', h2: 'K', a1: 'r', a2: 'r', a3: 'r', d5: 'N'});
  M.hands.White = ['drummer'];
  assert.match(engine.ending(M.s), /checkmate/);
  assert.equal(engine.ending(M.s, M.hands.White), '');
  const {action, fallback} = decision();
  assert.ok(fallback && action);
  assert.equal(action.card, 'drummer');
  assert.equal(sq('h2') > action.place && action.place >= sq('b2'), true);
  let preview = 0;
  for (const event of ['select', 'arm', 'promote', 'place']) bus.on(event, () => preview++);
  S.select(sq('d5'));
  assert.equal(M.selected, -1);
  assert.equal(S.arm(0), false);
  assert.equal(S.place(action.place), false);
  assert.equal(S.promote('q'), false);
  assert.equal(S.submit(action), false);
  assert.ok(computer(action));
  assert.equal(M.s.b[action.place], 'P');
  assert.equal(M.used.White[0], 'drummer');
  assert.equal(M.placing, null);
  assert.equal(M.promotion, null);
  assert.equal(preview, 0);
});

test('cast-only and ordered merge-only defenses round-trip with one authority cast roll', () => {
  const {S, M, engine, begin, board, computer, decision, settle} = app();
  let calls = 0;
  begin('Black', () => { calls++; return .99; }, 'easy');
  board({b7: 'k', d7: 'p', e7: 'p', d8: 'Q', a1: 'r', a2: 'r', a3: 'r', h2: 'K'});
  M.hands.White = ['split']; M.decks.White = [];
  assert.match(engine.ending(M.s), /checkmate/);
  const before = calls, cast = split('cast', 'd8', 'g2');
  const choice = decision();
  assert.equal(choice.action.t, 'cast');
  assert.equal(computer(split('cast', 'd8', 'b3')), false);
  assert.equal(calls, before);
  assert.ok(computer(cast));
  assert.equal(calls - before, 1);
  assert.deepEqual(plain(M.history[0].split), {id: 1, at: sq('g2'), first: 'n', second: 'b'});
  assert.equal(M.used.White[0], 'split');
  assert.ok(settle());
  assert.ok(S.submit(move('b7', 'c7')));
  assert.ok(settle());
  assert.ok(computer(split('merge', 'd8', 'g2')));
  assert.equal(M.history.at(-1).action, 'merge');
  assert.equal(M.s.b[sq('g2')], 'Q');
  assert.equal(M.s.b[sq('d8')], '');

  begin();
  const marks = ['a8', 'g2'].map(at => ({kind: 'split-link', at: sq(at), id: 8}));
  board({d8: 'k', a8: 'B', b7: 'b', a1: 'r', a2: 'r', a3: 'r', g2: 'N', h2: 'K', f3: 'n'},
    {status: [...marks, {kind: 'sick', at: sq('f3'), plies: 1}, {kind: 'shield', at: sq('b7'), owner: 'Black', plies: 3}]});
  const order = split('merge', 'a8', 'g2');
  assert.deepEqual(decision().action, order);
  assert.equal(computer(split('merge', 'g2', 'a8')), false);
  assert.ok(computer(order));
  assert.equal(M.s.b[sq('g2')], 'Q');
  assert.equal(M.s.b[sq('f3')], '');
  assert.equal(M.scores.White, 0);
});

test('Borrowed Banners and Treaty can schedule consecutive computer or human plies across army changes', () => {
  for (const humanSeat of ['White', 'Black']) {
    const {S, M, begin, settle, computer} = app();
    begin(humanSeat);
    M.hands.White = ['borrow', 'swap'];
    const play = (action, seat) => {
      const token = S.soloToken();
      assert.equal(S.activeSeat(), seat);
      assert.equal(S.computerTurn(token), seat !== humanSeat);
      assert.ok(seat === humanSeat ? S.submit(action) : computer(action));
      assert.equal(S.computerPosition(), null);
      assert.ok(settle());
      assert.equal(S.computerTurn(token), false);
      assert.equal(S.settle(token), false);
    };
    play(move('e2', 'e4', 'borrow'), 'White');
    assert.equal(S.armyOf(humanSeat), humanSeat === 'White' ? 'Black' : 'White');
    assert.equal(M.s.turn, 'Black');
    assert.equal(S.computerPosition()?.snapshot.previousSeat ?? null, humanSeat === 'Black' ? 'White' : null);
    const token = S.soloToken();
    assert.equal(humanSeat === 'White' ? S.submit(move('e7', 'e5', 'swap')) : S.submitComputer(token, move('e7', 'e5', 'swap')), false);
    play(move('e7', 'e5'), 'White');
    M.hands.Black = ['swap'];
    play(move('g1', 'f3', 'swap'), 'Black');
    assert.equal(M.s.swapped, true);
    assert.equal(M.s.loanMask, 0);
    assert.equal(S.armyOf(humanSeat), humanSeat === 'White' ? 'Black' : 'White');
    assert.equal(S.activeSeat(), 'White');
  }
});

test('human and computer submissions share live RNG, commit effects, time, winning seat and history', () => {
  for (const action of [move('e2', 'e4', 'post'), move('e2', 'e4', 'watch'), move('e2', 'e4', 'changeling'),
    move('e2', 'e4', 'snare', sq('e3')), move('e2', 'e4', 'drummer', sq('e2')), move('a7', 'a8', null, null, 'n'),
    move('h2', 'h8', 'swap'), split('cast', 'd1', 'b3')]) {
    const result = seat => {
      const {S, M, settings, begin, board, advance, settle, computer} = app();
      settings.set({clock: 'game', format: 'Blitz'});
      begin(seat);
      M.hands.White = [action.t === 'cast' ? 'split' : action.card].filter(Boolean);
      M.decks.White = ['boots', 'race'];
      M.decks.Black = ['plague'];
      if (action.promo) board({a7: 'P', h8: 'k', g1: 'K'});
      if (action.card === 'swap') board({b6: 'K', a8: 'k', h2: 'R'});
      advance(520);
      assert.ok(seat === 'White' ? S.submit(action) : computer(action), JSON.stringify(action));
      assert.ok(settle());
      const {s, hands, decks, scores, clocks, result, used, lastMove, history} = M;
      if (action.card === 'swap') assert.match(result, /^White seat wins \(White army\) · checkmate$/);
      return plain({s, hands, decks, scores, clocks, result, used, lastMove, history});
    };
    assert.deepEqual(result('Black'), result('White'), JSON.stringify(action));
  }
});

test('the detached computer payload and seeded plan are invariant to private human state', () => {
  const {S, M, begin, decision} = app();
  begin();
  M.s.status = [{kind: 'trap', at: sq('e3'), owner: 'White', seat: 'White'}, {kind: 'trap', at: sq('e6'), owner: 'Black', seat: 'Black'},
    {kind: 'shield', at: sq('b1'), owner: 'White', plies: 2}];
  M.s.lastMove = {mover: 'Black', effects: [{kind: 'spring', result: 'held', at: sq('e6'), by: 'Black'}]};
  M.hands.White = ['watch']; M.hands.Black = ['boots', 'split']; M.used.Black = ['snare'];
  M.history.push({seq: 1, seat: 'Black'});
  const before = S.computerPosition();
  const action = decision();
  M.s.status[1].at = sq('d6');
  M.s.lastMove.effects[0].at = sq('d6');
  M.s.lastMove.hidden = 'private';
  M.s.hiddenField = {at: sq('e6')};
  M.lastMove = {effects: [{kind: 'draw', seat: 'Black', id: 'split'}]};
  M.history[0].private = 'held Snare report';
  M.hands.Black.splice(0, 2, 'tin', 'race');
  M.decks.White.reverse(); M.decks.Black.reverse();
  M.selected = 42;
  const after = S.computerPosition();
  assert.deepEqual(plain(before.token), plain(after.token));
  assert.deepEqual(plain(before.snapshot), plain(after.snapshot));
  assert.deepEqual(decision(), action);
  assert.equal(after.snapshot.previousSeat, 'Black');
  assert.equal(after.snapshot.state.status.length, 2);
  assert.deepEqual(plain(after.snapshot.handCount), {White: 1, Black: 2});
  after.snapshot.hand.length = 0;
  after.snapshot.state.status[0].at = -1;
  after.snapshot.state.b.fill('');
  after.snapshot.used.Black.length = 0;
  assert.equal(M.s.status[0].at, sq('e3'));
  assert.equal(M.s.b[sq('e1')], 'K');
  assert.equal(M.hands.White.length, 1);
  assert.equal(M.used.Black[0], 'snare');
});

test('the planner takes public wins, avoids a visible mating reply, and weighs a live duel loss', () => {
  const {S, M, engine, begin, board, decision, computer, settle} = app();
  begin();
  board({b7: 'K', h8: 'k'},{mode: 'race'});
  const goal = decision().action;
  assert.ok(goal.to < 8);
  assert.ok(computer(goal));
  assert.ok(settle());
  assert.match(M.result, /White seat wins.*Crown Run/);
  begin();
  board({b6: 'K', a8: 'k', h2: 'R'});
  const mate = decision().action;
  assert.equal(engine.ending(engine.resolveAction(M.s, mate)), 'White wins · checkmate');
  assert.ok(computer(mate)); assert.ok(settle());
  begin();
  board({a7: 'Q', f7: 'p', e5: 'K', g4: 'q', g3: 'k', d2: 'R'});
  const replyMates = action => {
    const next = engine.resolveAction(M.s, action);
    return [...engine.legalActions(next)].some(reply => engine.ending(engine.resolveAction(next, reply)) === 'Black wins · checkmate');
  };
  assert.ok(replyMates(move('d2', 'd5')));
  assert.equal(replyMates(decision(84).action), false);
  begin();
  board({h1: 'K', a8: 'k', d4: 'Q', d5: 'p'});
  assert.deepEqual(decision().action, move('d4', 'd5'));
  M.s.mode = 'duel';
  assert.notDeepEqual(decision().action, move('d4', 'd5'));
});

test('Easy scores the immediate position and saves Pocket Watch where Normal spends it', () => {
  const {M, engine, begin, board, decision} = app();
  for (const difficulty of ['easy', 'normal']) {
    begin('Black', undefined, difficulty);
    board({a1: 'K', c2: 'q', c3: 'k', b8: 'R', a8: 'b'});
    const action = decision(84).action;
    assert.deepEqual(action, difficulty === 'easy' ? move('b8', 'a8') : move('b8', 'c8'));
    const next = engine.resolveAction(M.s, action);
    const matingReply = [...engine.legalActions(next)].find(reply => engine.ending(engine.resolveAction(next, reply)) === 'Black wins · checkmate');
    assert.deepEqual(matingReply && plain(matingReply), difficulty === 'easy' ? move('c2', 'b2') : undefined);

    board({e1: 'K', e8: 'k', d2: 'P', e2: 'P'});
    M.hands.White = ['watch'];
    assert.deepEqual(decision(84).action, move('e2', 'e4', difficulty === 'easy' ? null : 'watch'));
  }
});

test('Easy takes immediate checkmate and recognizes both public objectives', () => {
  const {M, begin, board, decision, computer, settle} = app();
  for (const [pieces, mode, result] of [
    [{b6: 'K', a8: 'k', h2: 'R'}, null, /checkmate/],
    [{b7: 'K', h8: 'k'}, 'race', /Crown Run/]
  ]) {
    begin('Black', undefined, 'easy');
    board(pieces, {mode});
    assert.ok(computer(decision().action));
    assert.ok(settle());
    assert.match(M.result, result);
  }
  begin('White', undefined, 'easy');
  board({d4: 'K', h8: 'k', h7: 'r'}, {mode: 'hill', turn: 'Black'});
  assert.ok(computer(decision().action));
  assert.ok(settle());
  assert.equal(M.result, '', 'the computer checks the king before it can win on the throne');
});

test('the Solo session holds the clock through a defended duel and evaluates the actual next position', () => {
  const {S, M, begin, board, advance, computer, settle} = app();
  begin();
  board({h1: 'K', a8: 'k', d4: 'P', c5: 'q'}, {mode: 'duel'});
  M.decks.White = [];
  const action = move('d4', 'c5');
  const token = S.soloToken();
  assert.ok(computer(action));
  assert.equal(M.fight.live, true);
  assert.equal(S.submitComputer(token, action), false);
  advance(31000);
  assert.equal(S.tick(), false);
  assert.ok(S.duelEnd('defended', [0, 2]));
  assert.equal(M.s.b[sq('c5')], 'q');
  assert.equal(M.s.b[sq('d4')], '');
  assert.equal(M.scores.Black, 1);
  assert.equal(M.clocks.Black, 30000);
  assert.equal(S.computerPosition(), null);
  assert.ok(settle());
  assert.equal(M.result, '');
});

test('phase, Classic flags, Standard deadlines, reentrant clock, quit and stale settles beat late intents', () => {
  const {S, M, settings, bus, begin, advance, settle, computer} = app();
  settings.set({clock: 'game', format: 'Bullet'});
  begin();
  let token = S.soloToken();
  advance(61000);
  assert.equal(S.tick(), false);
  assert.deepEqual(plain(M.clocks), {White:60000, Black:60000});
  assert.equal(S.computerPosition().snapshot.clockRunning, false);
  assert.ok(computer(move('e2', 'e4')));
  assert.ok(settle());
  advance(60000);
  assert.ok(S.tick());
  assert.equal(M.phase, 'over'); assert.match(M.result, /^White seat wins · time$/);
  assert.equal(M.history.length, 1);
  assert.ok(S.rematchSolo()); assert.ok(S.readySolo(S.soloToken()));
  assert.equal(S.submitComputer(token, move('e2', 'e4')), false);
  assert.deepEqual(plain(M.clocks), {White:60000, Black:60000});
  begin('White');
  assert.ok(S.submit(move('e2', 'e4'))); assert.ok(settle());
  assert.equal(S.computerPosition().snapshot.clockRunning, true);
  advance(60000);
  assert.equal(computer(move('e7', 'e5')), false);
  assert.match(M.result, /^White seat wins · time$/);
  settings.set({clock: 'move', moveSec: 15});
  begin();
  token = S.soloToken();
  advance(15000);
  assert.equal(computer(move('e2', 'e4')), false);
  assert.equal(M.lastMove.timeout, true);
  assert.equal(M.history.length, 1);
  const oldSettle = S.soloToken();
  assert.ok(settle());
  assert.ok(S.submit(move('e7', 'e5')));
  assert.equal(S.settle(oldSettle), false);
  assert.ok(settle());
  assert.equal(S.submitComputer(token, move('g1', 'f3')), false);
  const off = bus.on('clock', () => { off(); S.quit(); });
  assert.equal(computer(move('g1', 'f3')), false);
  assert.equal(M.phase, 'idle');
  assert.equal(M.history.length, 0);
  assert.ok(S.start());
  assert.equal(M.soloDifficulty, null);
  assert.ok(S.submit(move('e2', 'e4')));
  assert.equal(S.settle(oldSettle), false);
  assert.equal(M.phase, 'resolving');
  assert.ok(S.settle());
  assert.equal(M.phase, 'handoff');
});

test('Solo starts its planner on a stopped Classic clock and filters computer underpromotions', async () => {
  const {S, M, settings, solo, begin, board, advance, computer, decision} = app();
  settings.set({clock:'game', format:'Bullet'});
  begin();
  board({b8:'r', h8:'K', f7:'k', f6:'n', e7:'P'}, {status:[{kind:'sick', at:sq('e7'), owner:'Black', plies:1}]});
  advance(75000);
  assert.equal(S.tick(), false);
  assert.equal(S.offerDraw(), false);
  assert.equal(computer(move('e7','e8',null,null,'n')), false);
  assert.ok(['q','b'].includes(decision().action.promo));
  let workerBudget;
  const result = await solo.playTurn({minThink:0, maxThink:30, createWorker:() => ({
    postMessage(message) { workerBudget = message.budget; }, terminate() {}
  })});
  assert.ok(workerBudget > 0);
  assert.ok(result.committed);
  assert.ok(['Q','B'].includes(M.s.b[sq('e8')]));
});

test('Solo counts settled board and card positions through threefold and resets the tally on rematch', () => {
  const {S, M, settings, begin, settle, computer} = app();
  settings.set({clock:'game', format:'Bullet'});
  begin('White');
  const cycle = [move('g1','f3'), move('g8','f6'), move('f3','g1'), move('f6','g8')];
  for (let i = 0; i < 5; i++) {
    for (const [j, action] of cycle.entries()) {
      assert.ok(j % 2 ? computer(action) : S.submit(action));
      assert.ok(settle());
    }
    assert.equal(M.result, i === 4 ? 'Draw · threefold repetition' : '');
  }
  assert.ok(S.rematchSolo() && S.readySolo(S.soloToken()));
  assert.ok(S.submit(cycle[0]) && settle());
  assert.equal(M.result, '');
});

test('opening and move presentation release each Solo ply once, after the associated events', () => {
  const {S, M, settings, bus, computer} = app();
  settings.set({preset: 'Chaos', world: 'chaos'});
  const events = [];
  bus.on('world', ({opening}) => {
    assert.ok(opening);
    assert.equal(S.readySolo(S.soloToken()), false);
    events.push('opening');
  });
  bus.on('solo-ready', () => events.push('ready'));
  assert.ok(S.startSolo({side: 'Black'}));
  const token = S.soloToken();
  assert.ok(S.readySolo(token));
  assert.equal(S.readySolo(token), false);
  assert.deepEqual(events, ['opening', 'ready']);
  bus.on('move', () => {
    events.push('move');
    assert.equal(S.settle(token), false);
    assert.ok(S.settle(S.soloToken()));
    assert.ok(S.settle(S.soloToken()));
  });
  bus.on('draw', () => events.push('draw'));
  assert.ok(computer(move('e2', 'e4')));
  assert.deepEqual(events, ['opening', 'ready', 'move', 'draw', 'ready']);
  assert.equal(M.phase, 'play');
  assert.equal(S.activeSeat(), 'Black');
});

test('silent worker returns a complete fallback; failures, deadline and route exit report their actual paths', async () => {
  const {S, M, solo, begin, advance, bus, board, engine} = app();
  begin('Black', undefined, 'easy');
  let sent = null, terminated = 0;
  const silent = () => ({postMessage(data) { sent = data; }, terminate() { terminated++; }});
  const request = solo.playTurn({createWorker: silent, minThink: 0, maxThink: 25});
  assert.equal(solo.playTurn(), request);
  const fallback = await request;
  assert.equal(sent.snapshot.seat, 'White');
  assert.equal(sent.snapshot.difficulty, 'easy');
  assert.equal(Object.hasOwn(sent, 'token'), false);
  assert.equal(fallback.source, 'fallback'); assert.equal(fallback.reason, 'deadline');
  assert.equal(terminated, 1); assert.equal(fallback.committed, true);
  assert.equal(M.history.length, 1);
  begin();
  const fail = () => { throw new Error('Worker blocked'); };
  const local = await solo.playTurn({createWorker: fail, minThink: 0});
  assert.equal(local.source, 'local'); assert.equal(local.reason, 'worker-unavailable'); assert.equal(local.committed, true);
  begin();
  const invalid = () => ({
    postMessage() { setTimeout(() => this.onmessage({data: {action: move('e7', 'e5')}}), 0); },
    terminate() {}
  });
  const recovered = await solo.playTurn({createWorker: invalid, minThink: 0});
  assert.equal(recovered.source, 'local'); assert.equal(recovered.reason, 'worker-invalid-action');
  assert.equal(recovered.committed, true);
  begin();
  board({b7: 'k', d7: 'p', e7: 'p', d8: 'Q', a1: 'r', a2: 'r', a3: 'r', h2: 'K'});
  M.hands.White = ['split'];
  const forced = await solo.analyze(S.computerPosition().snapshot, {createWorker: silent, minThink: 0, maxThink: 0}).promise;
  assert.equal(forced.source, 'fallback'); assert.equal(forced.action.t, 'cast');
  assert.ok(engine.actionLegal(M.s, forced.action, M.hands.White, M.used.White));
  begin();
  const late = solo.playTurn({createWorker: silent, minThink: 0, maxThink: 25});
  advance(30000);
  S.tick();
  assert.equal((await late).committed, false); assert.equal(M.history.length, 1);
  assert.equal(M.lastMove.timeout, true);
  begin();
  const leaving = solo.playTurn({createWorker: silent});
  bus.emit('screen', {name: 'title'});
  const cancelled = await leaving;
  assert.equal(cancelled.reason, 'cancelled'); assert.equal(cancelled.committed, false);
  assert.equal(M.history.length, 0);
  const restarting = solo.playTurn({createWorker: silent});
  assert.ok(S.resign()); assert.ok(S.rematchSolo()); assert.ok(S.readySolo(S.soloToken()));
  assert.equal((await restarting).committed, false);
  assert.equal(M.history.length, 0);
});

test('a throwing Solo planner falls back to a legal move on the untimed Classic opening', async () => {
  const {M, settings, begin, solo, soloPlanner} = app();
  settings.set({clock:'game'});
  begin('Black');
  soloPlanner.plan = () => ({advance() { throw new Error('planner failed'); }});
  const result = await solo.playTurn({minThink:0, maxThink:25, createWorker: () => { throw new Error('worker unavailable'); }});
  assert.equal(result.reason, 'planner-error');
  assert.equal(result.committed, true);
  assert.equal(M.history.length, 1);
});

test('stale deck tabs preserve independent drafts and recent edits to the same deck', () => {
  const store = new Map(), one = app(store), two = app(store);
  const draft = plain(one.decks.get('White'));
  assert.ok(one.decks.remove('White', draft[0]));
  assert.ok(two.decks.remove('Black', draft[0]));
  assert.ok(two.decks.remove('White', draft[1]));
  const after = draft.slice();
  after.splice(after.indexOf(draft[0]), 1);
  assert.deepEqual(plain(two.decks.get('Black')), after);
  after.splice(after.indexOf(draft[1]), 1);
  assert.deepEqual(plain(one.decks.get('White')), after);
  assert.equal(one.decks.decode(null).error, 'syntax');
});

test('Solo projects Sniper for the planner and retries only against the authority', async () => {
  const {S, M, begin, board, computer, settle, solo, soloPlanner, bus} = app();
  const events = [];
  bus.on('move', move => events.push(move));
  begin('White', () => .5);
  const setup = at => board({a8:'k', h1:'K', g8:'r', h6:'p', [at]:'B'}, {
    turn:'Black', status:[{kind:'concealed',at:sq(at),owner:'White',seat:'White',plies:5}]
  });
  setup('g5');
  const snapshot = plain(S.computerPosition().snapshot);
  assert.equal(snapshot.state.b[sq('g5')], '');
  assert.equal(snapshot.state.status, undefined);
  assert.equal(S.boardView().b[sq('g5')], 'B', 'human caster keeps their bishop on screen');
  const blocked = move('g8','g3');
  assert.ok(soloPlanner.accepts(snapshot, blocked));
  assert.equal(computer(blocked), false);
  assert.equal(M.history.length, 0);
  setup('f4');
  assert.deepEqual(plain(S.computerPosition().snapshot), snapshot);
  setup('g5');
  const result = await solo.playTurn({minThink: 0, maxThink: 1000, createWorker: () => ({
    postMessage() { queueMicrotask(() => this.onmessage({data: {action: blocked, done: true}})); },
    terminate() {}
  })});
  assert.ok(result.committed);
  assert.equal(M.history.length, 1);
  assert.notEqual(events[0].to, sq('g3'));
  assert.ok(settle());
});

test('Solo human receives a redacted computer Sniper cast', () => {
  const {S, M, begin, board, computer, settle, bus} = app();
  const events = [];
  bus.on('move', event => events.push(event));
  begin('Black', () => .5);
  board({a8:'k', h1:'K', c1:'B', g8:'r'});
  M.hands.White = ['sniper'];
  assert.ok(computer(move('c1','g5','sniper')));
  assert.equal(events[0].to, null);
  assert.equal(S.moveView().from, null);
  assert.ok(settle());
  assert.equal(S.boardView().b[sq('g5')], '');
  assert.equal(S.historyView()[0].hidden, true);
  assert.equal(M.s.b[sq('g5')], 'B');
});

test('Standard timeout abandons a speculative promotion to an empty diagonal', () => {
  const {S, M, settings, begin, board, advance} = app();
  settings.set({clock:'move', moveSec:15});
  begin('White', () => 0);
  board({h8:'k', h1:'K', b7:'P', e6:'b'}, {
    status:[{kind:'concealed',at:sq('e6'),owner:'Black',seat:'Black',plies:5}]
  });
  assert.ok(S.select(sq('b7')));
  assert.ok(S.select(sq('a8')));
  assert.equal(M.phase, 'promote');
  advance(15100);
  assert.ok(S.tick());
  assert.equal(M.s.b[sq('a8')], '');
  assert.equal(M.history.length, 1);
  assert.equal(M.lastMove.timeout, true);
});
