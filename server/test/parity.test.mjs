// Parity (design section 8, risk R2): the same seeded games through app/core/session.js (in node:vm)
// and server/src/match.js must agree on s, hands, decks, scores, result, lastMove, phase and the
// names and payloads of move/world/draw/duel/over (draw unredacted) after every ply and pick.
// Clock values are excluded here (session.js pauses during duels, the server does not); match
// tests cover clocks. A pending end check (match.js "End check") is drained by alarms after each
// ply, so the server's events may split into [move, draw] + [over]: the concatenation is compared.
// The seeded games run at CHUNK and at chunk 1 (every mate or stalemate with 2+ cards goes pending).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/match.js';
import {makeDecks, start, picks} from '../src/gen/engine.js';
import {json, mulberry32, scripted, die, deckFor, startedRoom, loadSession, eventsOf, errorsIn, moveList, drain,
  promoting, controller, SETTINGS, T0} from './helpers/harness.mjs';

const GAME_EVENTS = new Set(['move', 'effect', 'world', 'draw', 'duel', 'over']);

function pair({settings = SETTINGS, decks, rng, chunk = R.CHUNK}) {
  const sess = loadSession({settings, decks});
  assert.equal(sess.S.start({random: rng(), now: () => 0}), true);
  const random = rng();
  const {room} = startedRoom({settings, decks, random});
  const p = {sess, room, random, chunk, now: T0 + 1000, plies: 0, seen: {duel: 0, world: 0, awakened: 0, dormant: 0, pending: 0}};
  sess.events.length = 0;
  compare(p, 'start');
  return p;
}

function compare(p, label, sessionEvents, roomEvents) {
  const S = p.sess.match, m = p.room.m;
  for (const k of ['s', 'hands', 'decks', 'used', 'scores', 'result', 'lastMove', 'history']) {
    assert.deepStrictEqual(json(m[k]), json(S[k]), `${label}: ${k}`);
  }
  assert.equal(m.phase, S.phase, `${label}: phase`);
  if (sessionEvents) assert.deepStrictEqual(roomEvents, sessionEvents, `${label}: events`);
}

function inject(p, fn) {
  const st = {s: json(p.room.m.s), hands: json(p.room.m.hands), decks: json(p.room.m.decks)};
  fn(st);
  const S = p.sess.match;
  S.s = json(st.s); S.hands = json(st.hands); S.decks = json(st.decks);
  const room = json(p.room);
  Object.assign(room.m, json(st));
  room.m.running = controller(room.m.s, room.m.s.turn);
  p.room = room;
  compare(p, 'inject');
}

function step(p, a0) {
  let a = a0;
  const {S} = p.sess, SM = p.sess.match;
  const label = `ply ${++p.plies} ${JSON.stringify(a)}`;
  const mark = p.sess.events.length;
  // session.js, driven the way the table drives it
  if (a.pick != null) assert.equal(S.duelChoose(a.pick, SM.fight.chooser), true, label + ' duelChoose');
  else if (a.t) assert.equal(S.submit(a), true, label + ' submit');
  else {
    if (a.card) assert.equal(S.arm(SM.hands[S.activeSeat()].indexOf(a.card)), true, label + ' arm');
    S.select(a.from);
    assert.equal(SM.selected, a.from, label + ' select');
    S.select(a.to);
    if (SM.phase === 'promote') assert.equal(S.promote(a.promo || 'q'), true, label + ' promote');
    // Drummer Boy: the place phase, then the same square rides in the server's move message.
    if (SM.phase === 'place') { a = {...a, place: a.place != null ? a.place : SM.placing.squares[0]}; assert.equal(S.place(a.place), true, label + ' place'); }
  }
  if (SM.phase === 'resolving') S.settle();
  if (SM.phase === 'handoff') S.reveal();
  const sessionEvents = p.sess.events.slice(mark).filter(e => GAME_EVENTS.has(e.name));
  // match.js through intents
  const m = p.room.m;
  const seat = a.pick != null ? m.fight.chooser : controller(m.s, m.s.turn);
  const msg = a.pick != null ? {t: 'duel', v: p.room.v, pick: a.pick}
    : a.t ? {...a, v: p.room.v}
    : {t: 'move', v: p.room.v, from: a.from, to: a.to, card: a.card || null,
      promo: promoting(m.s, a.from, a.to) ? a.promo || 'q' : null, place: a.place == null ? null : a.place};
  p.now += 10;
  const r = R.intent(p.room, {seat, msg, now: p.now, random: p.random, chunk: p.chunk});
  assert.deepStrictEqual(errorsIn(r.out), [], label + ' rejected');
  if (r.room.pending) p.seen.pending++;
  const d = drain(r.room, {now: p.now + 1, random: p.random, chunk: p.chunk});
  p.room = d.room;
  const roomEvents = [...eventsOf(r.out), ...eventsOf(d.out)];
  for (const e of roomEvents) {
    if (e.name === 'duel' && e.detail.stage === 'choose') p.seen.duel++;
    if (e.name === 'world') p.seen.world++;
    if (e.name === 'draw' && e.detail.roll != null) p.seen[e.detail.roll.woke ? 'awakened' : 'dormant']++;
  }
  compare(p, label, sessionEvents, roomEvents);
  return roomEvents;
}

const play = (p, actions) => { for (const a of actions) step(p, a); return p; };
const mv = (from, to, card, promo) => ({from, to, card: card || null, promo});
const pk = pick => ({pick});
// Rapid decks: 18 cards, so 17 identity shuffle values per seat before any die.
const SKIP = 34;
const decks = (white = [], black = []) => ({White: deckFor(SETTINGS, white), Black: deckFor(SETTINGS, black)});
const QUIET = ['watch', 'watch'];

test('Pass & Play and Online roll Oblivion before duels and settle a refusal with the card still private', () => {
  const p = pair({decks: decks(), rng: () => scripted(SKIP, [.2499, die(5), .30])});
  inject(p, ({s, hands, decks}) => {
    s.mode = 'oblivion'; s.woken = ['duel']; s.losses = {White: 3}; s.ep = 20;
    s.b.fill(''); Object.assign(s.b, {4: 'k', 23: 'p', 30: 'b', 45: 'N', 60: 'K', 63: 'R'});
    s.rights = 'K';
    s.status = [{kind: 'sick', at: 63, owner: 'White', plies: 1}];
    hands.White = ['duel']; decks.White = ['oblivion'];
    hands.Black = []; decks.Black = [];
  });
  p.sess.match.drawOffer = {from: 'Black'};
  p.room.m.drawOffer = {from: 'Black'};
  const events = step(p, mv(45, 30, 'duel'));
  const {m} = p.room;
  assert.deepEqual(events.map(e => e.name), ['move', 'effect', 'draw']);
  assert.equal(m.history[0].outcome, 'refused'); assert.equal(m.history[0].card, null);
  assert.equal(m.s.b[45], 'N'); assert.equal(m.s.b[30], 'b'); assert.equal(m.s.b[63], '');
  assert.equal(m.s.ep, -1); assert.equal(m.s.rights, ''); assert.equal(m.s.losses.White, 4);
  assert.equal(m.s.mode, 'oblivion'); assert.equal(m.drawOffer, null); assert.equal(p.sess.match.drawOffer, null);
  assert.deepEqual(m.hands.White, ['duel', 'oblivion']); assert.deepEqual(m.used.White, []);
  assert.deepEqual(m.lastMove.roll, {die: 5, sides: 6, woke: 'oblivion'});
  const watched = R.welcome(p.room, null, p.now);
  assert.ok(watched?.view?.history?.some(move => move.outcome === 'refused' && move.card === null));
  step(p, mv(4, 5));
  assert.equal(step(p, mv(45, 30, 'duel'))[0].name, 'duel', 'the exact 30% boundary permits the duel');
  play(p, Array.from({length: 10}, () => pk(1)));
  assert.equal(p.room.m.history.at(-1).outcome, 'defended');
  assert.equal(p.room.m.s.mode, 'duel');
  assert.equal(p.room.m.s.losses.White, 5);
});

test('Pass & Play and Online end on the third settled occurrence after card draws stop', () => {
  const settings = {format: 'Bullet', preset: 'Standard'};
  const deck = deckFor(settings);
  const p = pair({settings, decks: {White: deck, Black: deck}, rng: () => mulberry32(7)});
  const cycle = [mv(62,45), mv(6,21), mv(45,62), mv(21,6)];
  for (let i = 0; i < 5; i++) {
    play(p, cycle);
    assert.equal(p.room.m.result, i === 4 ? 'Draw · threefold repetition' : '');
  }
  assert.equal(p.room.m.history.length, 20);
  assert.equal(p.sess.S.start({random: mulberry32(7), now: () => 0}), true);
  assert.equal(p.sess.match.drawOffer, null);
  assert.equal(p.sess.match.result, '');
});

test('Pass & Play and Online settle both plague escapes through their normal move paths', () => {
  const pairWithPlague = (pieces, at, hand) => {
    const p = pair({decks: decks(QUIET, QUIET), rng: () => scripted(SKIP)});
    inject(p, st => {
      st.s.b.fill(''); st.s.rights = '';
      Object.assign(st.s.b, {1:'r', 7:'K', 13:'k', 21:'n'}, pieces);
      st.s.status = [{kind:'sick', at, owner:'Black', plies:1}];
      st.hands.White = hand;
    });
    return p;
  };
  let p = pairWithPlague({12:'P'}, 12, []);
  const illegal = {t:'move', v:p.room.v, from:12, to:4, promo:'r'};
  assert.equal(p.sess.S.submit(illegal), false);
  assert.deepEqual(errorsIn(R.intent(p.room, {seat:'White', msg:illegal, now:p.now, random:p.random}).out), ['illegal']);
  step(p, mv(12, 4, null, 'b'));
  assert.equal(p.room.m.s.b[4], 'B');
  p = pairWithPlague({10:'N', 48:'N', 49:'B'}, 10, ['dragon']);
  step(p, mv(10, 4, 'dragon'));
  assert.equal(p.room.m.s.b[4], 'D');
});

test('Pass & Play draw confirmation declines, expires and agrees from the normal session API', () => {
  const settings = {format: 'Bullet', preset: 'Standard'};
  const deck = deckFor(settings);
  let t = 0;
  const {S, match: m} = loadSession({settings, decks: {White: deck, Black: deck}});
  assert.ok(S.start({random: mulberry32(9), now: () => t}));
  assert.ok(S.offerDraw());
  assert.equal(m.drawOffer.from, 'White');
  assert.ok(S.respondDraw(m.drawOffer.id, false));
  assert.equal(m.result, '');
  assert.ok(S.offerDraw());
  const id = m.drawOffer.id;
  assert.ok(S.submit({t:'move', from:52, to:36}));
  assert.equal(S.respondDraw(id, true), false, 'move presentation keeps its result');
  assert.ok(S.settle() && S.reveal());
  t = 400;
  assert.ok(S.submit({t:'move', from:12, to:28}));
  assert.ok(S.settle() && S.reveal());
  assert.equal(S.respondDraw(id, true), false, 'response expired when Black moved');
  assert.ok(S.offerDraw());
  t = 700;
  assert.ok(S.respondDraw(m.drawOffer.id, true));
  assert.equal(m.result, 'Draw · agreement');
  assert.deepEqual(json(m.clocks), {White:59700, Black:59600});
});

test('a Standard flag during promotion confirmation still commits a safe promotion', () => {
  const settings = {clock:'move', moveSec:15, deckSize:6, preset:'Standard'};
  const deck = deckFor(settings);
  const {S, match:m} = loadSession({settings, decks:{White:deck, Black:deck}});
  let t = 0, timeCalls = 0;
  assert.ok(S.start({random:mulberry32(7), now:() => t + timeCalls++}));
  m.s.b.fill(''); m.s.rights = '';
  Object.assign(m.s.b, {1:'r', 7:'K', 12:'P', 13:'k', 21:'n'});
  m.s.status = [{kind:'sick', at:12, owner:'Black', plies:1}];
  assert.ok(S.select(12) && S.select(4));
  assert.deepEqual(json(m.promotion.choices), ['q','b']);
  t = 14999 - timeCalls;
  S.promote('b');
  assert.equal(m.s.b[4], 'Q');
  assert.equal(m.lastMove.timeout, true);
  assert.equal(m.history.length, 1);
});

test('ordinary chess to mate (fool\'s mate)', () => {
  const p = play(pair({decks: decks(QUIET, QUIET), rng: () => scripted(SKIP)}),
    [mv(53, 45), mv(12, 28), mv(54, 38), mv(3, 39)]);
  assert.equal(p.room.m.result, 'Black seat wins (Black army) \u00b7 checkmate');
  assert.equal(p.room.state, 'over');
});

// 17 distinct cards (plus a copy) that give White no move in the fool's mate position.
const NO_ESCAPE = ['watch', 'watch', 'tiptoe', 'relay', 'slip', 'leap', 'feint', 'lance', 'vault', 'ram',
  'echo', 'anchor', 'escort', 'tunnel', 'ferryman', 'mirror', 'phoenix', 'borrow'];
for (const [name, hand, result] of [
  ['mate with a full hand: the end check runs through alarms', NO_ESCAPE, 'Black seat wins (Black army) \u00b7 checkmate'],
  ['full hand whose last card escapes: the game goes on', [...NO_ESCAPE.slice(0, 17), 'compass'], '']
]) {
  test(name, () => {
    const p = play(pair({decks: decks(QUIET, QUIET), rng: () => scripted(SKIP)}), [mv(53, 45), mv(12, 28), mv(54, 38)]);
    inject(p, st => { st.hands.White = hand.slice(); });
    play(p, [mv(3, 39)]);
    assert.equal(p.seen.pending, 1, 'the mating ply left an end check pending (drained in step)');
    assert.equal(p.room.m.result, result);
    assert.equal(p.room.state, result ? 'over' : 'playing');
    if (!result) play(p, [mv(45, 53, 'compass')]);
  });
}

test('en passant and an ordinary game continues', () => {
  const p = play(pair({decks: decks(QUIET, QUIET), rng: () => scripted(SKIP)}),
    [mv(52, 36), mv(8, 16), mv(36, 28), mv(11, 27), mv(28, 19)]);
  assert.equal(p.room.m.s.b[27], '');
  assert.equal(p.room.m.lastMove.captured, 'p');
});

test('stalemate', () => {
  const p = pair({decks: decks(), rng: () => scripted(SKIP)});
  inject(p, st => {
    st.s = {...start(), rights: '', b: Array(64).fill('')};
    Object.assign(st.s.b, {0: 'k', 18: 'K', 25: 'Q'});
    st.hands = {White: [], Black: []}; st.decks = {White: [], Black: []};
  });
  play(p, [mv(25, 17)]);
  assert.equal(p.room.m.result, 'Draw \u00b7 stalemate');
});

test('promotion and underpromotion', () => {
  const p = pair({decks: decks(), rng: () => scripted(SKIP)});
  inject(p, st => {
    st.s = {...start(), rights: '', b: Array(64).fill('')};
    Object.assign(st.s.b, {7: 'k', 56: 'K', 9: 'P', 10: 'P', 50: 'p'});
    st.hands = {White: [], Black: []};
  });
  play(p, [mv(9, 1, null, 'q'), mv(7, 14), mv(10, 2, null, 'n'), mv(50, 58, null, 'r'), mv(56, 48)]);
  assert.equal(p.room.m.s.b[1], 'Q');
  assert.equal(p.room.m.s.b[2], 'N');
  assert.equal(p.room.m.s.b[58], 'r');
});

for (const [name, picks, outcome, end] of [
  // section 6.3, pawn (7) takes pawn (7): picks alternate attacker, defender
  ['capture won', [2, 0, 2, 0], 'capture won', 'ko'],
  ['defended', [0, 2, 0, 2], 'defended', 'ko'],
  ['tie then double knockout', [0, 0, 2, 2, 2, 2], 'defended', 'ko'],
  ['time, higher share', [0, 1, 0, 1, 0, 1, 0, 1, 0, 1], 'capture won', 'time'],
  ['time, equal share', [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 'defended', 'time']
]) {
  test(`Trial by Combat duel: ${name}`, () => {
    // White's first draw is Trial by Combat and the die shows its number, 1: it wakes for both seats.
    const p = pair({decks: decks(['duel', 'watch', 'watch'], QUIET), rng: () => scripted(SKIP, [die(1)])});
    play(p, [mv(52, 36), mv(11, 27), mv(36, 27, 'duel')]);
    assert.equal(p.room.m.phase, 'duel');
    let last;
    for (const n of picks) last = step(p, pk(n));
    const done = last.find(e => e.name === 'duel' && e.detail.stage === 'done');
    assert.equal(done.detail.outcome, outcome); assert.equal(done.detail.end, end);
    assert.equal(p.room.m.s.mode, 'duel');
    // the world stays: after a won capture the queen's recapture duels too
    if (outcome === 'defended') { play(p, [mv(3, 19)]); assert.equal(p.room.m.phase, 'play'); }
    else { play(p, [mv(3, 27)]); assert.equal(p.room.m.phase, 'duel'); }
  });
}

test('Trial by Combat: capturing the checking piece opens no duel (D6)', () => {
  const p = pair({decks: decks(), rng: () => scripted(SKIP)});
  inject(p, st => {
    st.s = {...start(), rights: '', mode: 'duel', b: Array(64).fill('')};
    Object.assign(st.s.b, {0: 'k', 60: 'K', 36: 'r', 46: 'N', 9: 'p'});
    st.hands = {White: [], Black: []};
  });
  const events = step(p, mv(46, 36));
  assert.ok(!events.some(e => e.name === 'duel'), 'no duel');
  assert.equal(p.room.m.s.b[36], 'N');
  assert.equal(p.room.m.phase, 'play');
  play(p, [mv(9, 17)]);
  step(p, mv(36, 19)); // N takes nothing: a quiet move
  assert.equal(p.room.m.phase, 'play');
});

test('Crown Run', () => {
  const p = pair({decks: decks(), rng: () => scripted(SKIP)});
  inject(p, st => {
    st.s = {...start(), rights: '', woken: ['race'], b: Array(64).fill('')};
    Object.assign(st.s.b, {0: 'k', 12: 'K', 55: 'p'});
    st.hands = {White: ['race'], Black: []};
  });
  play(p, [mv(12, 4, 'race')]);
  assert.equal(p.room.m.result, 'White seat wins (White army) \u00b7 Crown Run');
});

test('Claim the Throne from the opening, Chaos die 3 (its number)', () => {
  const p = pair({decks: decks(['hill', 'watch', 'tiptoe', 'tiptoe'], ['watch', 'watch', 'boots', 'boots']),
    rng: () => scripted(SKIP, [die(3)])});
  play(p, [mv(52, 36), mv(6, 21), mv(60, 52, 'hill'), mv(21, 6), mv(52, 44), mv(6, 21), mv(44, 35)]);
  assert.equal(p.seen.awakened, 1);
  assert.equal(p.room.m.result, '', 'D7: landing on the throne does not win yet');
  play(p, [mv(21, 6)]);
  assert.equal(p.room.m.result, 'White seat wins (White army) \u00b7 Claim the Throne');
});

test('World die: a dormant card rolls each turn; only the roller\'s own card wakes; rolling stops when none is dormant', () => {
  // White draws Crown Run, then Claim the Throne; Black draws Trial by Combat on its second move.
  const p = pair({decks: decks(['race', 'hill', 'watch', 'watch'], ['watch', 'duel', 'watch']),
    rng: () => scripted(SKIP, [die(5), die(3), die(3), die(2), die(6)])});
  play(p, [mv(52, 36), mv(12, 28), mv(62, 45), mv(1, 18), mv(61, 34)]);
  assert.equal(p.seen.dormant, 2, 'White misses with 5; Black rolls 3, but Claim the Throne is not in its hand');
  assert.equal(p.seen.awakened, 2, 'Claim the Throne, then Crown Run');
  assert.deepStrictEqual(p.room.m.s.woken, ['race', 'hill']);
  assert.deepStrictEqual(p.room.m.lastMove.roll, {die: 2, sides: 6, woke: 'race'});
  play(p, [mv(11, 19)]);
  assert.deepStrictEqual(p.room.m.lastMove.roll, {die: 6, sides: 6, woke: null}, 'Black still rolls for its dormant Trial by Combat');
  play(p, [mv(60, 61)]);
  assert.deepStrictEqual(p.room.m.lastMove.roll, null, 'nothing dormant in White\'s hand: no roll');
});

test('Borrowed Banners: the other seat moves each army for two plies', () => {
  const p = pair({decks: decks(['borrow', 'watch', 'watch'], QUIET), rng: () => scripted(SKIP)});
  play(p, [mv(52, 36), mv(12, 28), mv(62, 45, 'borrow')]);
  assert.equal(controller(p.room.m.s, 'Black'), 'White');
  play(p, [mv(1, 18)]);
  assert.equal(p.room.m.lastMove.seat, 'White');
  play(p, [mv(61, 34)]);
  assert.equal(p.room.m.lastMove.seat, 'Black');
  play(p, [mv(6, 21), mv(51, 43)]);
  assert.equal(p.room.m.lastMove.seat, 'White');
});

test('Treaty of Two Crowns still works in matches already underway', () => {
  const legacy = seat => {
    const p = pair({decks: decks(QUIET, QUIET), rng: () => scripted(SKIP)});
    inject(p, st => { st.decks[seat][st.decks[seat].length - 1] = 'swap'; });
    return p;
  };
  const p = play(legacy('Black'), [mv(53, 45), mv(12, 28), mv(54, 38), mv(3, 39, 'swap')]);
  assert.equal(p.room.m.result, 'Black seat wins (Black army) \u00b7 checkmate');
  const q = play(legacy('White'), [mv(52, 36), mv(12, 28), mv(62, 45, 'swap'), mv(1, 18), mv(61, 34), mv(6, 21)]);
  assert.equal(q.room.m.s.swapped, true);
  assert.equal(q.room.m.lastMove.seat, 'White');
});

// Seeded random games: random legal moves (with cards) and duel picks, several settings.
const FUZZ = [
  [{format: 'Rapid', preset: 'Standard'}, 12],
  [{format: 'Blitz', preset: 'Unhinged'}, 8],
  [{format: 'Bullet', preset: 'Chaos', world: 'random'}, 4],
  [{format: 'Rapid', preset: 'Unhinged'}, 8],
  // Standard time control (docs/design/time-control.md): deck sizes 25 and 6; clocks are not compared here.
  [{clock: 'move', moveSec: 30, deckSize: 25, preset: 'Standard'}, 4],
  [{clock: 'move', moveSec: 15, deckSize: 6, preset: 'Chaos', world: 'chaos'}, 2]
];
test('seeded random games agree ply by ply', () => {
  const seen = {duel: 0, world: 0, awakened: 0, dormant: 0, pending: 0, plies: 0, over: 0};
  for (const chunk of [R.CHUNK, 1]) for (const [settings, seeds] of FUZZ) {
    const list = makeDecks(settings).starter();
    for (let seed = 1; seed <= seeds; seed++) {
      const p = pair({settings, decks: {White: list, Black: list.slice().reverse()}, rng: () => mulberry32(seed), chunk});
      const choose = mulberry32(seed + 7919);
      while (p.room.state === 'playing' && p.plies < 160) {
        const m = p.room.m;
        if (m.phase === 'duel') { step(p, pk(Math.floor(choose() * 3))); continue; }
        const seat = controller(m.s, m.s.turn);
        const moves = moveList(m.s, m.hands[seat], id => p.sess.CM.session.playable(id));
        const a = moves[Math.floor(choose() * moves.length)];
        step(p, {...a, promo: 'qrbn'[Math.floor(choose() * 4)]});
      }
      for (const k of ['duel', 'world', 'awakened', 'dormant', 'pending']) seen[k] += p.seen[k];
      seen.plies += p.plies;
      if (p.room.state === 'over') seen.over++;
    }
  }
  test.diagnostic?.(JSON.stringify(seen));
  console.log('fuzz coverage', JSON.stringify(seen));
  // Pending end checks are not required here: since D6 (stage 1) random games rarely mate a defender who
  // holds 2+ playable cards. The full-hand tests above assert a pending check and its parity.
  assert.ok(seen.duel > 0 && seen.world > 0 && seen.awakened > 0 && seen.dormant > 0, JSON.stringify(seen));
});

// ---- M3 stage 2: Cards A ----
const CARDS_A = {format: 'Rapid', preset: 'Standard'};
// Cards v2 stage 2: one Changeling (Jester) replaces a Second Post, so the trade's random draw is checked for parity too.
const DECK_A = ['changeling', 'post', 'boots', 'boots', 'watch', 'tiptoe', 'found', 'found', 'understudy', 'understudy', 'bridge',
  'drummer', 'drummer', 'pickpocket', 'pickpocket', 'holiday', 'holiday', 'chaos'];

test('Cards A: the test deck is a valid Rapid Standard deck', () => assert.ok(makeDecks(CARDS_A).valid(DECK_A) && DECK_A.length === 18));

test('Cards A: seeded games with every stage 2 card agree ply by ply (effects, placements, laws)', () => {
  const seen = {effect: {}, place: 0, laws: 0, plies: 0};
  for (let seed = 1; seed <= 10; seed++) {
    const p = pair({settings: CARDS_A, decks: {White: DECK_A, Black: DECK_A.slice().reverse()}, rng: () => mulberry32(seed + 300)});
    const choose = mulberry32(seed + 1301);
    while (p.room.state === 'playing' && p.plies < 140) {
      const m = p.room.m;
      if (m.phase === 'duel') { step(p, pk(Math.floor(choose() * 3))); continue; }
      const seat = controller(m.s, m.s.turn);
      // Prefer card moves, so the stage 2 cards are played often.
      const all = moveList(m.s, m.hands[seat], id => p.sess.CM.session.playable(id)), carded = all.filter(x => x.card);
      const moves = carded.length && choose() < 0.7 ? carded : all;
      const a = moves[Math.floor(choose() * moves.length)];
      const pl = picks(m.s, a.from, a.to, promoting(m.s, a.from, a.to) ? 'q' : undefined, a.card || undefined);
      const events = step(p, {...a, promo: 'q', place: pl.length ? pl[Math.floor(choose() * pl.length)] : undefined});
      for (const e of events) if (e.name === 'effect') seen.effect[e.detail.kind] = (seen.effect[e.detail.kind] || 0) + 1;
      if (p.room.m.s.laws && p.room.m.s.laws.length) seen.laws++;
    }
    seen.plies += p.plies;
  }
  console.log('cards A coverage', JSON.stringify(seen));
  for (const k of ['draw', 'return', 'discard', 'place', 'trade']) assert.ok(seen.effect[k] > 0, k + ' never happened: ' + JSON.stringify(seen));
  assert.ok(seen.laws > 0, 'no law was ever in force');
});

// Cards v2 stage 3: the seven status cards (statuses, picks, plague, snares) agree ply by ply between session.js and match.js.
const DECK_S = ['tin', 'phoenix', 'cloak', 'cloak', 'duckling', 'duckling', 'blunder', 'snare', 'snare', 'potion', 'plague',
  'boots', 'boots', 'tiptoe', 'tiptoe', 'post', 'post', 'watch'];
test('the local pick flow and room agree on Love Potion and Blunderbuss escapes', () => {
  const at = name => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);
  for (const fixture of [
    {card: 'potion', pieces: {a8: 'k', f2: 'K', d6: 'Q', g4: 'n', e4: 'p', g3: 'd'}, from: 'd6', to: 'f4', place: 'g4', effect: 'convert'},
    {card: 'blunder', pieces: {a1: 'K', a3: 'r', c2: 'b', c3: 'k'}, from: 'a1', to: 'a3', effect: 'shot'}
  ]) {
    const p = pair({settings: CARDS_A, decks: {White: DECK_S, Black: DECK_S}, rng: () => mulberry32(22)});
    inject(p, st => {
      st.s.b.fill('');
      for (const [name, piece] of Object.entries(fixture.pieces)) st.s.b[at(name)] = piece;
      st.s.rights = '';
      st.hands.White = [fixture.card];
    });
    const events = step(p, {from: at(fixture.from), to: at(fixture.to), card: fixture.card,
      ...(fixture.place && {place: at(fixture.place)})});
    assert.ok(events.some(e => e.name === 'effect' && e.detail.kind === fixture.effect));
  }
});
test('Status cards: seeded games agree ply by ply (statuses, picks, plague, snares)', () => {
  const seen = {effect: {}, status: {}, plies: 0};
  for (let seed = 1; seed <= 10; seed++) {
    const p = pair({settings: CARDS_A, decks: {White: DECK_S, Black: DECK_S.slice().reverse()}, rng: () => mulberry32(seed + 500)});
    const choose = mulberry32(seed + 1501);
    while (p.room.state === 'playing' && p.plies < 140) {
      const m = p.room.m;
      if (m.phase === 'duel') { step(p, pk(Math.floor(choose() * 3))); continue; }
      const seat = controller(m.s, m.s.turn);
      const all = moveList(m.s, m.hands[seat], id => p.sess.CM.session.playable(id)), carded = all.filter(x => x.card);
      const moves = carded.length && choose() < 0.8 ? carded : all;
      const a = moves[Math.floor(choose() * moves.length)];
      const pl = picks(m.s, a.from, a.to, promoting(m.s, a.from, a.to) ? 'q' : undefined, a.card || undefined);
      const events = step(p, {...a, promo: 'q', place: pl.length ? pl[Math.floor(choose() * pl.length)] : undefined});
      for (const e of events) if (e.name === 'effect') seen.effect[e.detail.kind] = (seen.effect[e.detail.kind] || 0) + 1;
      for (const x of p.room.m.s.status || []) seen.status[x.kind] = (seen.status[x.kind] || 0) + 1;
    }
    seen.plies += p.plies;
  }
  console.log('status coverage', JSON.stringify(seen));
  for (const k of ['shield', 'taunt', 'cygnet', 'gun', 'charm', 'sick', 'trap']) assert.ok(seen.status[k] > 0, k + ' never seen');
  for (const k of ['trap', 'die']) assert.ok(seen.effect[k] > 0, k + ' never happened');
});
// Cards v2 stage 4: Here Be Dragons (fusion with a bishop pick, burns, fireballs, the Cold Feet curse) agrees ply by ply.
const DECK_D = ['tin', 'phoenix', 'cloak', 'cloak', 'duckling', 'duckling', 'blunder', 'snare', 'snare', 'potion', 'dragon',
  'boots', 'boots', 'tiptoe', 'tiptoe', 'post', 'post', 'watch'];
test('Here Be Dragons: the test deck is a valid Rapid Standard deck', () => assert.ok(makeDecks(CARDS_A).valid(DECK_D) && DECK_D.length === 18));
test('Here Be Dragons: seeded games agree ply by ply (fusion, burns, fireballs, scorch marks)', () => {
  const seen = {effect: {}, plies: 0};
  for (let seed = 1; seed <= 10; seed++) {
    const p = pair({settings: CARDS_A, decks: {White: DECK_D, Black: DECK_D.slice().reverse()}, rng: () => mulberry32(seed + 700)});
    const choose = mulberry32(seed + 1701);
    while (p.room.state === 'playing' && p.plies < 140) {
      const m = p.room.m;
      if (m.phase === 'duel') { step(p, pk(Math.floor(choose() * 3))); continue; }
      const seat = controller(m.s, m.s.turn), b = m.s.b;
      const all = moveList(m.s, m.hands[seat], id => p.sess.CM.session.playable(id));
      // Prefer the card, then fireballs and burns, so every Dragon rule is played often.
      const kind = a => a.card === 'dragon' ? 0 : !a.card && b[a.to] && (b[a.from].toLowerCase() === 'r' && b[a.to].toLowerCase() === 'd' || b[a.from].toLowerCase() === 'd' && b[a.to].toLowerCase() === 'p') ? 1 : 2;
      const best = Math.min(...all.map(kind)), pool = best < 2 && choose() < 0.8 ? all.filter(a => kind(a) === best) : all;
      const a = pool[Math.floor(choose() * pool.length)];
      const pl = picks(m.s, a.from, a.to, promoting(m.s, a.from, a.to) ? 'q' : undefined, a.card || undefined);
      const events = step(p, {...a, promo: 'q', place: pl.length ? pl[Math.floor(choose() * pl.length)] : undefined});
      for (const e of events) if (e.name === 'effect') seen.effect[e.detail.kind] = (seen.effect[e.detail.kind] || 0) + 1;
    }
    seen.plies += p.plies;
  }
  console.log('dragon coverage', JSON.stringify(seen));
  for (const k of ['fuse', 'burn', 'scorch']) assert.ok(seen.effect[k] > 0, k + ' never happened: ' + JSON.stringify(seen));
});
test('Status cards: a plague death scores nobody (session and server agree)', () => {
  const p = pair({decks: decks(QUIET, QUIET), rng: () => scripted(SKIP)});
  inject(p, st => { st.s.status = [{kind: 'sick', at: 0, owner: 'White', plies: 1}]; });
  step(p, mv(57, 42));
  assert.equal(p.room.m.s.b[0], '', 'the a8 rook died');
  assert.deepEqual(p.room.m.scores, {White: 0, Black: 0});
});


test('Split Crown parity: both armies, controller loan, distinct IDs, merge, public history and one draw/roll', () => {
  const p = pair({decks: decks(), rng: () => scripted(SKIP, [0, die(2), 0.7])});
  inject(p, st => {
    st.s.b.fill('');
    Object.assign(st.s.b, {0: 'k', 9: 'q', 54: 'Q', 63: 'K'});
    st.s.loanMask = 3;
    st.s.mode = 'duel';
    st.hands = {White: ['split'], Black: ['split', 'race']};
    st.decks = {White: [], Black: ['watch']};
  });
  const castEvents = step(p, {t: 'cast', from: 54, to: 32});
  assert.deepEqual(castEvents.map(e => e.name), ['move', 'draw']);
  assert.deepEqual(p.room.m.lastMove.roll, {die: 2, sides: 6, woke: 'race'});
  assert.deepEqual(p.room.m.lastMove.split, {id: 1, at: 32, first: 'r', second: 'b'});
  assert.equal(p.room.m.lastMove.seat, 'Black');
  assert.deepEqual(p.room.m.used.Black, ['split']);
  assert.deepEqual(p.room.m.hands.Black, ['race', 'watch']);
  assert.equal(p.room.m.running, 'White');
  step(p, {t: 'cast', from: 9, to: 22});
  assert.deepEqual(p.room.m.lastMove.split, {id: 2, at: 22, first: 'n', second: 'r'});
  step(p, {t: 'merge', from: 32, to: 54});
  assert.equal(p.room.m.s.b[54], 'Q');
  assert.equal(p.room.m.s.splitId, 2);
  assert.deepEqual(p.room.m.s.status, [{kind: 'split-link', at: 9, id: 2}, {kind: 'split-link', at: 22, id: 2}]);
  assert.deepEqual(p.room.m.history.map(row => [row.seq, row.action, row.army, row.seat, row.split.id]),
    [[1, 'cast', 'White', 'Black', 1], [2, 'cast', 'Black', 'White', 2], [3, 'merge', 'White', 'White', 1]]);
  assert.deepEqual(p.room.m.scores, {White: 0, Black: 0});
});

test('Split Crown in Pass & Play uses the clock deadline before a submission and ignores arm/selection on a Standard flag', () => {
  const settings = {clock: 'move', moveSec: 15, deckSize: 6, preset: 'Standard'};
  let t = 0;
  const local = loadSession({settings, decks: {White: deckFor(settings), Black: deckFor(settings)}});
  const {S, match: m} = local;
  S.start({random: scripted(10, [0, 0.5, 0, 0]), now: () => t});
  m.s = start();
  m.s.b.fill(''); m.s.rights = '';
  Object.assign(m.s.b, {3: 'Q', 9: 'k', 11: 'p', 40: 'r', 48: 'r', 55: 'K', 56: 'r'});
  m.hands.White = ['split', 'watch']; m.decks.White = [];
  assert.equal(S.arm(0), true);
  assert.equal(S.select(3), true);
  assert.deepEqual([m.phase, m.selected, m.history.length], ['play', 3, 0]);
  t = 15000;
  assert.equal(S.select(51), false, 'the deadline action won over the chosen landing');
  assert.deepEqual(json(m.lastMove.split), {id: 1, at: 52, first: 'r', second: 'b'});
  assert.equal(m.lastMove.timeout, true);
  assert.equal(m.clocks.White, 15000);
  assert.deepEqual(json(m.hands.White), ['watch']);
  assert.equal(m.history.length, 1);

  t = 0;
  S.start({random: scripted(10, [0]), now: () => t});
  m.hands.White = ['split']; m.decks.White = [];
  assert.equal(S.arm(0), true);
  assert.equal(S.select(59), true);
  t = 15000;
  assert.equal(S.tick(t), true);
  assert.equal(m.lastMove.timeout, true);
  assert.equal(m.lastMove.action, undefined, 'the ordinary move pool takes precedence over the selected queen');
  assert.equal(m.selected, -1);
  assert.deepEqual(json(m.hands.White), ['split']);

  t = 0;
  S.start({random: scripted(10, [0, 0]), now: () => t});
  m.s.b.fill(''); m.s.rights = '';
  Object.assign(m.s.b, {0: 'B', 3: 'k', 9: 'b', 40: 'r', 45: 'n', 48: 'r', 54: 'N', 55: 'K', 56: 'r'});
  m.s.status = [{kind: 'split-link', id: 1, at: 0}, {kind: 'split-link', id: 1, at: 54},
    {kind: 'sick', owner: 'Black', at: 45, plies: 1}, {kind: 'shield', owner: 'Black', at: 9, plies: 3}];
  m.hands.White = ['split']; m.decks.White = [];
  S.arm(0);
  t = 15000;
  assert.equal(S.tick(t), true);
  assert.equal(m.lastMove.action, 'merge');
  assert.equal(m.lastMove.timeout, true);
  assert.equal(m.s.b[54], 'Q');
  assert.deepEqual(json(m.hands.White), ['split']);
  assert.equal(m.clocks.White, 15000);
});

test('Split Crown in Pass & Play charges Classic time, adds one increment, and loses on the flag', () => {
  const settings = {clock: 'game', format: 'Blitz', preset: 'Standard'};
  let t = 0;
  const {S, match: m} = loadSession({settings, decks: {White: deckFor(settings), Black: deckFor(settings)}});
  S.start({random: scripted(18, [0]), now: () => t});
  m.hands.White = ['split'];
  assert.equal(S.arm(0), true);
  t = 500;
  assert.equal(S.select(59), true);
  assert.equal(m.clocks.White, 180000);
  t = 1300;
  assert.equal(S.select(42), true);
  assert.equal(m.clocks.White, 182000);
  assert.equal(m.clocks.Black, 180000);
  S.settle(); S.reveal();
  m.hands.Black = ['split'];
  assert.equal(S.arm(0), true);
  assert.equal(S.select(3), true);
  t += 180000;
  assert.equal(S.select(19), false);
  assert.equal(m.result, 'White seat wins \u00b7 time');
  assert.deepEqual(json(m.hands.Black), ['split']);
  assert.equal(m.history.length, 1);
});

test('Split Crown Online session sends typed intents and uses the saved outcome and history on reconnect', () => {
  const p = pair({decks: decks(), rng: () => scripted(SKIP, [0.25])});
  inject(p, st => {
    st.hands.White = ['split'];
    st.s.status = [{kind: 'trap', at: 20, owner: 'Black', seat: 'Black'}];
  });
  const {S, match: m} = p.sess;
  const sent = [];
  S.attach({seat: 'White', now: () => 0, send: msg => sent.push(json(msg))});
  const welcome = R.welcome(p.room, 'White', p.now);
  S.receive(welcome);
  const before = json(m.s);
  const malformed = json(welcome);
  malformed.v++;
  malformed.view.s.b = ['K'];
  assert.equal(S.receive(malformed), false);
  assert.deepEqual(json(m.s), before, 'an invalid reconnect snapshot leaves the last board intact');
  assert.equal(S.arm(0), true);
  assert.equal(S.select(59), true);
  assert.equal(S.select(20), false, 'a rejected square sends no intent');
  assert.equal(m.selected, 59);
  assert.deepEqual(sent, []);
  assert.ok(S.select(42));
  assert.deepEqual(sent, [{t: 'cast', from: 59, to: 42, v: p.room.v}]);
  assert.deepEqual(json(m.s), before);
  const r = R.intent(p.room, {seat: 'White', msg: sent[0], now: p.now, random: p.random});
  S.receive(r.out.find(o => o.to === 'White').msg);
  assert.equal(m.history.length, 1);
  assert.equal(m.lastMove.action, 'cast');
  assert.equal(m.lastMove.to, 42);
  assert.equal(m.s.status.some(x => x.kind === 'trap'), false);
  const history = json(m.history);
  S.detach();
  S.attach({seat: 'White', now: () => 0, send: msg => sent.push(json(msg))});
  S.receive(R.welcome(json(r.room), 'White', p.now + 20));
  assert.deepEqual(json(m.history), history);
  assert.deepEqual(json(m.lastMove.split), history[0].split);
  assert.deepEqual(json(m.s.status), [{kind: 'split-link', at: 59, id: 1}, {kind: 'split-link', at: history[0].to, id: 1}]);
});
