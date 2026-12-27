// Views and event redaction (design section 1): for every message of scripted and seeded games,
// what seat X receives holds no card id outside the listed public fields, never Y's hand ids,
// no deck order and no duel choices.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/match.js';
import {view, redact, lobby, clockLeft, startsIn} from '../src/view.js';
import {cards, makeDecks, cardReady, picks, threat} from '../src/gen/engine.js';
import {json, mulberry32, startedRoom, moveList, promoting, controller, TOKENS, SETTINGS, T0} from './helpers/harness.mjs';

const isCard = x => typeof x === 'string' && Object.hasOwn(cards, x);
// Paths ('#' = any index) where a card id may legitimately appear for seat X.
const PUBLIC_PATHS = new Set(['view.world', 'view.s.mode', 'view.s.laws.#', 'view.s.lastMove.law.replaces', 'view.lastMove.card', 'view.lastMove.world',
  'view.fight.card', 'view.phase', 'view.history.#.card', 'events.#.name', 'events.#.detail.card',
  'events.#.detail.id', 'view.used.White.#', 'view.used.Black.#', 'view.lastMove.effects.#.id',
  // docs/design/chaos-activation.md: woken worlds, world die results and a replaced world are public
  'view.s.woken.#', 'view.lastMove.roll.woke', 'events.#.detail.roll.woke', 'view.lastMove.replaced', 'events.#.detail.replaced']); // world ids; draw ids are checked per event below;
  // used piles are public (chaos-engine design 3.5): both seats saw every card played

function audit(msg, seat, room) {
  const other = seat === 'White' ? 'Black' : 'White';
  const walk = (x, path) => {
    if (Array.isArray(x)) return x.forEach((v, i) => walk(v, [...path, '#']));
    if (x && typeof x === 'object') {
      for (const [k, v] of Object.entries(x)) {
        assert.ok(!['decks', 'choices', 'deck', 'hash', 'token'].includes(k), `${msg.t} to ${seat} carries ${[...path, k].join('.')}`);
        walk(v, [...path, k]);
      }
      return;
    }
    if (!isCard(x)) return;
    const p = path.join('.');
    if (PUBLIC_PATHS.has(p) || p === 'view.hand.#') return;
    assert.ok(false, `${msg.t} to ${seat}: card id ${x} at ${p}`);
  };
  walk(msg, []);
  if (msg.view && msg.view.lastMove && msg.view.lastMove.effects) {
    for (const e of msg.view.lastMove.effects) if (e.kind === 'draw' && e.seat !== seat) assert.equal(e.id, null, 'lastMove extra draw redacted');
  }
  if (msg.view) {
    assert.deepStrictEqual(msg.view.hand, room.m.hands[seat], 'own hand only');
    assert.equal(msg.view.handCount[other], room.m.hands[other].length);
  }
  for (const e of msg.events || []) {
    if (e.name === 'draw') {
      if (e.detail.seat === seat) assert.ok(isCard(e.detail.id) || (e.detail.id === null && !!e.detail.roll), 'own draw: a card, or only a world die roll on an empty deck');
      else assert.equal(e.detail.id, null, 'opponent draw redacted');
    }
    if (e.name === 'effect' && e.detail.kind === 'draw') {
      if (e.detail.seat === seat) assert.ok(e.detail.id === null || isCard(e.detail.id));
      else assert.equal(e.detail.id, null, 'opponent extra draw redacted');
    }
    assert.ok(['start', 'move', 'effect', 'world', 'duel', 'over', 'draw'].includes(e.name), 'only public event names');
    if (e.name === 'world') assert.ok(isCard(e.detail.id));
  }
}
const auditOut = (out, room) => { for (const o of out) if (o.msg && o.to) audit(o.msg, o.to, room || {m: null}); };

test('redact: draw id hidden from the other seat; local UI events never leave', () => {
  const events = [
    {name: 'arm', detail: {index: 0, id: 'boots'}}, {name: 'select', detail: {sq: 12}},
    {name: 'promote', detail: {from: 9, to: 1}}, {name: 'clock', detail: {seat: 'White', ms: 1}},
    {name: 'handoff', detail: {}}, {name: 'reveal', detail: {seat: 'White', newest: 'boots'}},
    {name: 'move', detail: {from: 52, to: 36, card: null}}, {name: 'world', detail: {id: 'hill'}},
    {name: 'draw', detail: {seat: 'White', id: 'boots', roll: {die: 2, sides: 6, woke: 'race'}}},
    {name: 'over', detail: {result: 'x'}}
  ];
  const w = redact(events, 'White'), b = redact(events, 'Black');
  assert.deepStrictEqual(w.map(e => e.name), ['move', 'world', 'draw', 'over']);
  assert.equal(w[2].detail.id, 'boots'); assert.equal(b[2].detail.id, null);
  assert.deepStrictEqual(b[2].detail.roll, {die: 2, sides: 6, woke: 'race'}, 'the world die is public');
  assert.equal(events[8].detail.id, 'boots', 'input not mutated');
});

test('redact: an extra draw is hidden from the other seat but still reads as a draw', () => {
  const events = [{name: 'effect', detail: {kind: 'draw', seat: 'White', id: 'post'}}, {name: 'effect', detail: {kind: 'draw', seat: 'White', id: null}}];
  const w = redact(events, 'White'), b = redact(events, 'Black');
  assert.deepStrictEqual(w.map(e => e.detail), events.map(e => e.detail), 'the drawing seat sees its card');
  assert.deepStrictEqual(b[0].detail, {kind: 'draw', seat: 'White', id: null, hidden: true}, 'a drawn card: id hidden, flagged');
  assert.deepStrictEqual(b[1].detail, {kind: 'draw', seat: 'White', id: null}, 'an empty deck: no flag');
});

test('view: fields, own hand, counts, sealed fight without choices, clocks as of now', () => {
  const list = makeDecks(SETTINGS).starter();
  let {room} = startedRoom({decks: {White: list, Black: list}, random: mulberry32(3)});
  assert.equal(view({...room, m: null}, 'White', T0), null);
  room = json(room);
  room.m.hands = {White: ['boots', 'leap'], Black: ['swap']};
  room.m.fight = {from: 1, to: 2, promo: null, card: 'duel', army: 'White', attacker: 'White', defender: 'Black',
    chooser: 'Black', round: 1, h: [2, 2], choices: [2], last: null};
  room.m.phase = 'duel';
  room.m.running = 'White'; room.m.since = T0 + 260;
  const v = view(room, 'Black', T0 + 1260);
  assert.deepStrictEqual(Object.keys(v).sort(), ['clock', 'clocks', 'deckCount', 'deckSize', 'drawOffer', 'fight', 'format', 'fresh', 'hand', 'handCount',
    'lastMove', 'moveSec', 'names', 'phase', 'preset', 'result', 'running', 's', 'scores', 'used', 'world'].sort());
  assert.deepStrictEqual(v.hand, ['swap']);
  assert.deepStrictEqual(v.used, {White: [], Black: []}, 'used piles are public');
  assert.deepStrictEqual(v.handCount, {White: 2, Black: 1});
  assert.deepStrictEqual(v.deckCount, {White: 18, Black: 18});
  assert.equal(v.fight.sealed, true); assert.equal('choices' in v.fight, false);
  assert.equal(room.m.fight.choices.length, 1, 'room not mutated');
  assert.deepStrictEqual(v.clocks, {White: 600000 - 1000, Black: 600000});
  assert.equal(clockLeft(room.m, 'White', T0 + 100), 600000);
  assert.equal(startsIn(room.m, T0 + 100), 160);
  assert.deepStrictEqual(lobby(room).seats.White, {taken: true, connected: true, ready: false, graceUntil: null, nickname: ''});
});

test('spectator snapshots and events protect both seats', () => {
  const deck = makeDecks(SETTINGS).starter();
  const {room} = startedRoom({decks: {White: deck, Black: deck}, random: mulberry32(7)});
  assert.equal(R.watchWelcome(room, T0), null, 'older rooms default to Off');
  room.watch = 'code';
  const trap = {kind: 'trap', seat: 'White', at: 18};
  const held = {kind: 'spring', result: 'held', by: 'Black', at: 41};
  const sprung = {...held, result: 'sprung'};
  const extra = {kind: 'draw', seat: 'White', id: 'boots'};
  const discard = {kind: 'discard', seat: 'Black', id: 'watch'};
  const roll = {die: 1, sides: 6, woke: 'race'};
  const effects = [trap, held, extra, discard, sprung];
  room.m.s.status = [trap, {...trap, seat: 'Black', at: 41}];
  room.m.s.woken = ['race'];
  room.m.s.lastMove = {mover: 'White', effects};
  room.m.lastMove = {from: 52, to: 36, card: 'snare', effects, roll, dealt: true};
  room.m.history = [{seq: 1, from: 52, to: 36, card: 'snare'}];
  room.m.fight = {card: 'snare', attacker: 'White', defender: 'Black', place: 18, choices: [2], round: 1, h: [2, 2], chooser: 'Black'};
  const welcome = JSON.parse(JSON.stringify(R.watchWelcome(room, T0)));
  for (const key of ['code', 'seat', 'lobby']) assert.ok(!(key in welcome), key);
  const v = welcome.view;
  for (const key of ['hand', 'handCount', 'deckCount', 'used', 'fresh']) assert.ok(!(key in v), key);
  assert.deepEqual(v.s.b, room.m.s.b);
  assert.deepEqual(v.s.status, []);
  assert.ok(!('woken' in v.s));
  assert.deepEqual(v.s.lastMove.effects, [sprung]);
  assert.deepEqual(v.lastMove.effects, [sprung]);
  assert.ok(!('roll' in v.lastMove));
  assert.deepEqual(v.history, room.m.history);
  assert.equal(v.lastMove.card, 'snare');
  assert.equal(v.fight.sealed, true);
  for (const key of ['choices', 'place', 'card']) assert.ok(!(key in v.fight), key);
  assert.equal(room.m.fight.choices[0], 2);
  room.watch = 'public';
  room.watchId = 'current';
  assert.equal(R.watchWelcome(room, T0, 'stale'), null);
  room.seats.White.nickname = 'Example nickname';
  const randomWelcome = R.watchWelcome(room, T0, 'current');
  assert.equal(randomWelcome.watchId, 'current');
  assert.deepEqual(randomWelcome.view.names, {});
  assert.deepEqual(R.watchWelcome(room, T0).view.names, {}, 'Public code watchers are anonymous too');
  room.watch = 'code';
  assert.equal(R.watchWelcome(room, T0).view.names.White, 'Example nickname');
  room.state = 'over';
  assert.equal(R.watchWelcome(room, T0, 'current'), null);
  assert.ok(R.watchWelcome(room, T0), 'code watchers can still view the result');
  const move = {name: 'move', detail: room.m.history[0]};
  assert.deepEqual(redact([
    move, {name: 'draw', detail: {...extra, roll}}, ...effects.map(detail => ({name: 'effect', detail}))
  ], null), [move, {name: 'effect', detail: sprung}]);
});

test('every message of seeded games is redacted for its seat', () => {
  const runs = [[SETTINGS, 6], [{format: 'Blitz', preset: 'Unhinged'}, 4]];
  let messages = 0, duels = 0;
  for (const [settings, seeds] of runs) {
    const list = makeDecks(settings).starter();
    for (let seed = 1; seed <= seeds; seed++) {
      const random = mulberry32(seed), choose = mulberry32(seed + 104729);
      let {room, outs} = startedRoom({settings, decks: {White: list, Black: list.slice().reverse()}, random});
      auditOut(outs, room);
      let now = T0 + 1000;
      for (let ply = 0; room.state === 'playing' && ply < 120; ply++) {
        const m = room.m;
        let msg, seat;
        if (m.phase === 'duel') { seat = m.fight.chooser; msg = {t: 'duel', v: room.v, pick: Math.floor(choose() * 3)}; duels++; }
        else {
          seat = controller(m.s, m.s.turn);
          const moves = moveList(m.s, m.hands[seat], id => cards[id][0] !== 5 || ((m.s.woken || []).includes(id) && m.s.mode !== id));
          const a = moves[Math.floor(choose() * moves.length)];
          msg = {t: 'move', v: room.v, from: a.from, to: a.to, card: a.card, promo: promoting(m.s, a.from, a.to) ? 'q' : null};
        }
        const r = R.intent(room, {seat, msg, now: now += 50, random});
        room = r.room; auditOut(r.out, room); messages += r.out.length;
        if (ply % 7 === 3) { // a rejected intent, and a reconnect snapshot
          const bad = R.intent(room, {seat: 'White', msg: {...msg, v: room.v + 5}, now, random});
          auditOut(bad.out, bad.room); messages += bad.out.length;
          const re = R.hello(room, {sid: 'r' + ply, hash: TOKENS.Black, now, random});
          auditOut(re.out, re.room); messages += re.out.length;
        }
      }
    }
  }
  console.log(`view audit: ${messages} messages, ${duels} duel picks`);
  assert.ok(duels > 0 && messages > 1000);
});

test('Cards A: every message of seeded games with the stage 2 cards is redacted for its seat', () => {
  const settings = {format: 'Rapid', preset: 'Standard'};
  const deck = ['post', 'post', 'boots', 'boots', 'watch', 'tiptoe', 'found', 'found', 'understudy', 'understudy', 'bridge',
    'drummer', 'drummer', 'pickpocket', 'pickpocket', 'holiday', 'holiday', 'chaos'];
  let messages = 0, effects = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const random = mulberry32(seed + 50), choose = mulberry32(seed + 9001);
    let {room, outs} = startedRoom({settings, decks: {White: deck, Black: deck.slice().reverse()}, random});
    auditOut(outs, room);
    let now = T0 + 1000;
    for (let ply = 0; room.state === 'playing' && ply < 100; ply++) {
      const m = room.m;
      let msg, seat;
      if (m.phase === 'duel') { seat = m.fight.chooser; msg = {t: 'duel', v: room.v, pick: Math.floor(choose() * 3)}; }
      else {
        seat = controller(m.s, m.s.turn);
        const moves = moveList(m.s, m.hands[seat], id => cardReady(m.s, id, m.used[seat]));
        const a = moves[Math.floor(choose() * moves.length)];
        const promo = promoting(m.s, a.from, a.to) ? 'q' : null, pl = picks(m.s, a.from, a.to, promo || undefined, a.card || undefined);
        msg = {t: 'move', v: room.v, from: a.from, to: a.to, card: a.card, promo, place: pl.length ? pl[0] : null};
      }
      const r = R.intent(room, {seat, msg, now: now += 50, random});
      assert.deepStrictEqual(r.out.filter(o => o.msg && o.msg.t === 'error').map(o => o.msg.code), [], 'every intent accepted');
      room = r.room; auditOut(r.out, room); messages += r.out.length;
      effects += r.out.filter(o => o.msg && o.msg.events).reduce((n, o) => n + o.msg.events.filter(e => e.name === 'effect').length, 0);
    }
  }
  console.log(`cards A view audit: ${messages} messages, ${effects} effect events`);
  assert.ok(effects > 20);
});

test('redact: a Changeling trade is public, the same for both seats', () => {
  const events = [{name: 'effect', detail: {kind: 'trade', seat: 'White', army: 'White', a: 57, b: 6}}, {name: 'effect', detail: {kind: 'trade', seat: 'Black', army: 'Black', a: null, b: null}}];
  for (const seat of ['White', 'Black']) assert.deepStrictEqual(redact(events, seat).map(e => e.detail), events.map(e => e.detail), seat);
});

test('Changeling: seeded games apply the server-drawn trade, keep the mover safe and redact every message', () => {
  const settings = {format: 'Rapid', preset: 'Standard'};
  const deck = ['changeling', 'post', 'post', 'boots', 'boots', 'watch', 'tiptoe', 'found', 'found', 'understudy', 'understudy', 'bridge',
    'drummer', 'drummer', 'pickpocket', 'pickpocket', 'holiday', 'holiday'];
  let trades = 0, played = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const random = mulberry32(seed + 700), choose = mulberry32(seed + 7000);
    // The chooser prefers Changeling whenever it is legal, so most games play it.
    let {room, outs} = startedRoom({settings, decks: {White: deck, Black: deck.slice().reverse()}, random});
    auditOut(outs, room);
    let now = T0 + 1000;
    for (let ply = 0; room.state === 'playing' && ply < 120; ply++) {
      const m = room.m;
      let msg, seat;
      if (m.phase === 'duel') { seat = m.fight.chooser; msg = {t: 'duel', v: room.v, pick: Math.floor(choose() * 3)}; }
      else {
        seat = controller(m.s, m.s.turn);
        const moves = moveList(m.s, m.hands[seat], id => cardReady(m.s, id, m.used[seat]));
        const ch = moves.filter(a => a.card === 'changeling'), a = (ch.length ? ch : moves)[Math.floor(choose() * (ch.length || moves.length))];
        const promo = promoting(m.s, a.from, a.to) ? 'q' : null, pl = picks(m.s, a.from, a.to, promo || undefined, a.card || undefined);
        msg = {t: 'move', v: room.v, from: a.from, to: a.to, card: a.card, promo, place: pl.length ? pl[0] : null};
      }
      const army = room.m.s.turn, before = room.m.s.b.slice();
      const r = R.intent(room, {seat, msg, now: now += 50, random});
      assert.deepStrictEqual(r.out.filter(o => o.msg && o.msg.t === 'error').map(o => o.msg.code), [], 'every intent accepted');
      room = r.room; auditOut(r.out, room);
      if (msg.card !== 'changeling') continue;
      played++;
      const fx = room.m.lastMove.effects.filter(e => e.kind === 'trade');
      assert.equal(fx.length, 1);
      const e = fx[0];
      assert.equal(e.army, army);
      if (e.a == null) continue;
      trades++;
      const b = room.m.s.b;
      assert.equal(b[e.a] && b[e.a] === b[e.a].toUpperCase() ? 'White' : 'Black', army === 'White' ? 'Black' : 'White', 'the enemy piece now stands on the own square');
      assert.ok(!threat(room.m.s, b.indexOf(army === 'White' ? 'K' : 'k'), army), 'the mover\'s king is safe after the trade');
      for (const o of r.out) if (o.msg && o.msg.view) assert.deepStrictEqual(o.msg.view.s.b, b, 'both seats see the traded board');
      assert.notDeepStrictEqual(before, b);
    }
  }
  console.log(`changeling audit: ${played} played, ${trades} trades`);
  assert.ok(played >= 8 && trades >= 8);
});

// ---- Cards v2 stage 3 (docs/design/cards-v2.md 2.5): a snare's square reaches only the seat that hid it ----
const DECK_S = ['tin', 'phoenix', 'cloak', 'cloak', 'duckling', 'duckling', 'blunder', 'snare', 'snare', 'potion', 'plague',
  'boots', 'boots', 'tiptoe', 'tiptoe', 'post', 'post', 'watch'];
// Every snare fact in a message for `seat` must belong to `seat`: statuses, raw and applied effects, events, a duel's place.
function snareAudit(msg, seat, room) {
  const v = msg.view, seen = {own: 0};
  if (v) {
    for (const x of v.s.status || []) if (x.kind === 'trap') { assert.equal(x.seat, seat, 'another seat\'s snare in view.s.status'); seen.own++; }
    for (const e of (v.s.lastMove && v.s.lastMove.effects) || []) {
      if (e.kind === 'trap') assert.equal(v.s.lastMove.mover, seat, 'another seat\'s snare in view.s.lastMove.effects');
      if (e.kind === 'spring' && e.result === 'held') assert.equal(e.by, seat, 'a held snare reached the mover');
    }
    for (const e of (v.lastMove && v.lastMove.effects) || []) {
      if (e.kind === 'trap') assert.equal(e.seat, seat, 'another seat\'s snare in view.lastMove.effects');
      if (e.kind === 'spring' && e.result === 'held') assert.equal(e.by, seat);
    }
    if (v.fight && v.fight.card === 'snare' && v.fight.attacker !== seat) assert.equal(v.fight.place, null, 'the duel leaks the snare square');
  }
  for (const e of msg.events || []) if (e.name === 'effect') {
    if (e.detail.kind === 'trap') assert.equal(e.detail.seat, seat, 'another seat\'s snare event');
    if (e.detail.kind === 'spring' && e.detail.result === 'held') assert.equal(e.detail.by, seat);
  }
  return seen.own;
}
test('redact: a snare placement and a held snare reach only their seat; sprung and cleared are public', () => {
  const events = [{name: 'effect', detail: {kind: 'trap', seat: 'White', at: 40}},
    {name: 'effect', detail: {kind: 'spring', seat: 'Black', at: 40, piece: 'n', result: 'held', by: 'White'}},
    {name: 'effect', detail: {kind: 'spring', seat: 'Black', at: 40, piece: 'n', result: 'sprung', by: 'White'}},
    {name: 'effect', detail: {kind: 'spring', seat: 'Black', at: 41, piece: 'k', result: 'cleared', by: 'White'}}];
  assert.deepStrictEqual(redact(events, 'White').map(e => e.detail), events.map(e => e.detail));
  assert.deepStrictEqual(redact(events, 'Black').map(e => e.detail.result || e.detail.kind), ['sprung', 'cleared']);
});
test('Status cards: seeded games redact every snare and keep every intent legal', () => {
  const settings = {format: 'Rapid', preset: 'Standard'};
  assert.ok(makeDecks(settings).valid(DECK_S), 'DECK_S is a valid Rapid deck');
  let snares = 0, ownSeen = 0, statuses = new Set();
  for (let seed = 1; seed <= 10; seed++) {
    const random = mulberry32(seed + 900), choose = mulberry32(seed + 9000);
    let {room, outs} = startedRoom({settings, decks: {White: DECK_S, Black: DECK_S.slice().reverse()}, random});
    auditOut(outs, room);
    let now = T0 + 1000;
    for (let ply = 0; room.state === 'playing' && ply < 120; ply++) {
      const m = room.m;
      let msg, seat;
      if (m.phase === 'duel') { seat = m.fight.chooser; msg = {t: 'duel', v: room.v, pick: Math.floor(choose() * 3)}; }
      else {
        seat = controller(m.s, m.s.turn);
        const moves = moveList(m.s, m.hands[seat], id => cardReady(m.s, id, m.used[seat])), carded = moves.filter(a => a.card);
        const list = carded.length && choose() < 0.8 ? carded : moves, a = list[Math.floor(choose() * list.length)];
        const promo = promoting(m.s, a.from, a.to) ? 'q' : null, pl = picks(m.s, a.from, a.to, promo || undefined, a.card || undefined);
        msg = {t: 'move', v: room.v, from: a.from, to: a.to, card: a.card, promo, place: pl.length ? pl[Math.floor(choose() * pl.length)] : null};
        if (a.card === 'snare') snares++;
      }
      const r = R.intent(room, {seat, msg, now: now += 50, random});
      assert.deepStrictEqual(r.out.filter(o => o.msg && o.msg.t === 'error').map(o => o.msg.code), [], 'every intent accepted');
      room = r.room; auditOut(r.out, room);
      for (const o of r.out) if (o.msg && o.to) ownSeen += snareAudit(o.msg, o.to, room);
      for (const x of room.m.s.status || []) statuses.add(x.kind);
    }
  }
  console.log(`status audit: ${snares} snares, ${ownSeen} own snare sightings, statuses ${[...statuses].sort().join(' ')}`);
  assert.ok(snares >= 5 && ownSeen > 0);
  for (const k of ['shield', 'taunt', 'cygnet', 'gun', 'charm', 'sick', 'trap']) assert.ok(statuses.has(k), k + ' never seen');
});

// Cards v2 stage 4: Here Be Dragons. Fusion, burns and fireballs are public; the bishop pick rides in place like any pick.
test('redact: a fusion, a burn and a fireball are public, the same for both seats', () => {
  const events = [{name: 'effect', detail: {kind: 'fuse', seat: 'White', at: 45, lost: [57, 58]}}, {name: 'effect', detail: {kind: 'burn', seat: 'White', at: 20, piece: 'p'}},
    {name: 'effect', detail: {kind: 'scorch', seat: 'Black', at: 45, n: 1}}];
  for (const seat of ['White', 'Black']) assert.deepStrictEqual(redact(events, seat).map(e => e.detail), events.map(e => e.detail), seat);
});

test('Here Be Dragons: seeded games fuse, burn and scorch through the server and redact every message', () => {
  const settings = {format: 'Rapid', preset: 'Standard'};
  const deck = ['dragon', 'post', 'post', 'boots', 'boots', 'watch', 'tiptoe', 'found', 'found', 'understudy', 'understudy', 'bridge',
    'drummer', 'drummer', 'pickpocket', 'pickpocket', 'holiday', 'holiday'];
  const seen = {fuse: 0, picked: 0, burn: 0, scorch: 0, curse: 0};
  for (let seed = 1; seed <= 12; seed++) {
    const random = mulberry32(seed + 900), choose = mulberry32(seed + 9000);
    let {room, outs} = startedRoom({settings, decks: {White: deck, Black: deck.slice().reverse()}, random});
    auditOut(outs, room);
    let now = T0 + 1000;
    for (let ply = 0; room.state === 'playing' && ply < 140; ply++) {
      const m = room.m;
      let msg, seat;
      if (m.phase === 'duel') { seat = m.fight.chooser; msg = {t: 'duel', v: room.v, pick: Math.floor(choose() * 3)}; }
      else {
        seat = controller(m.s, m.s.turn);
        const b = m.s.b, moves = moveList(m.s, m.hands[seat], id => cardReady(m.s, id, m.used[seat]));
        const kind = a => a.card === 'dragon' ? 0 : !a.card && b[a.from].toLowerCase() === 'r' && b[a.to] && b[a.to].toLowerCase() === 'd' ? 1 :
          !a.card && b[a.from].toLowerCase() === 'd' && b[a.to] && b[a.to].toLowerCase() === 'p' ? 2 : 3;
        const best = Math.min(...moves.map(kind)), pool = moves.filter(a => kind(a) === best), a = pool[Math.floor(choose() * pool.length)];
        if (best === 3 && b.some(p => p && p.toLowerCase() === 'd') && b[a.from].toLowerCase() === 'p' && Math.abs(a.from - a.to) === 8 &&
          (b[a.from] === 'P') === (a.to > a.from)) seen.curse++;
        const promo = promoting(m.s, a.from, a.to) ? 'q' : null, pl = picks(m.s, a.from, a.to, promo || undefined, a.card || undefined);
        if (a.card === 'dragon' && pl.length) seen.picked++;
        msg = {t: 'move', v: room.v, from: a.from, to: a.to, card: a.card, promo, place: pl.length ? pl[pl.length - 1] : null};
      }
      const army = room.m.s.turn;
      const r = R.intent(room, {seat, msg, now: now += 50, random});
      assert.deepStrictEqual(r.out.filter(o => o.msg && o.msg.t === 'error').map(o => o.msg.code), [], 'every intent accepted');
      room = r.room; auditOut(r.out, room);
      if (msg.t !== 'move' || room.m.phase === 'duel') continue;
      const b = room.m.s.b, fx = room.m.lastMove.effects;
      for (const e of fx) if (e.kind in seen) seen[e.kind]++;
      const fuse = fx.find(e => e.kind === 'fuse');
      if (fuse) {
        assert.equal(b[fuse.at], army === 'White' ? 'D' : 'd');
        for (const q of fuse.lost) assert.equal(b[q], '', 'the other knight and the bishop are gone');
        assert.ok(!threat(room.m.s, b.indexOf(army === 'White' ? 'K' : 'k'), army), 'the mover\'s king is safe after the fusion');
      }
      for (const o of r.out) if (o.msg && o.msg.view) assert.deepStrictEqual(o.msg.view.s.b, b, 'both seats see the same board');
    }
  }
  console.log('dragon audit: ' + JSON.stringify(seen));
  assert.ok(seen.fuse >= 6 && seen.burn >= 3 && seen.scorch >= 2, JSON.stringify(seen));
});
