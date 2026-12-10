// Reducer unit tests (design section 8 "Server unit"): generated engine, lobby and v rules,
// every intent's rejections, duel sequencing and clocks, increment and watch bonus, flag-fall in
// play and in duel, resign by the waiting seat, grace and abandonment, both-gone pause, hello
// and join deadlines, expiry and the 4 h cap, rematch with colour swap, nextAlarm, purity, CPU.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/match.js';
import {GAME_SRC, DECKS_SRC, cards, controller, ending} from '../src/gen/engine.js';
import {read, json, mulberry32, scripted, die, deckFor, startedRoom, errorsIn, msgsTo, eventsOf,
  TOKENS, SETTINGS, T0} from './helpers/harness.mjs';

const MIN = 60000;
const BLITZ = {format: 'Blitz', preset: 'Standard', worlds: ['duel', 'race', 'hill']};
const BULLET = {format: 'Bullet', preset: 'Standard', worlds: ['duel', 'race', 'hill']};
const plainDecks = settings => ({White: deckFor(settings), Black: deckFor(settings)});
const start = (settings = SETTINGS, extra = {}) =>
  startedRoom({settings, decks: plainDecks(settings), random: mulberry32(1), ...extra});
const go = (room, seat, msg, now, random = mulberry32(2)) => R.intent(room, {seat, msg, now, random});
const mv = (room, from, to, card = null, promo = null) => ({t: 'move', v: room.v, from, to, card, promo});
const overOf = out => eventsOf(out).find(e => e.name === 'over');

function deepFreeze(x) {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); for (const v of Object.values(x)) deepFreeze(v); }
  return x;
}
function expectError(res, seat, code, room) {
  assert.deepStrictEqual(errorsIn(res.out), [code]);
  const mine = res.out.filter(o => o.to === seat).map(o => o.msg.t);
  assert.deepStrictEqual(mine, ['error', 'welcome'], 'error is followed by a welcome to the same seat');
  assert.equal(res.out.filter(o => o.to && o.to !== seat).length, 0, 'nothing to the other seat');
  if (room) {
    assert.equal(res.room.v, room.v, 'v unchanged');
    assert.deepStrictEqual(res.room.m && res.room.m.s, room.m && room.m.s, 's unchanged');
  }
}

test('generated engine embeds game.js and decks.js verbatim, no eval', () => {
  assert.equal(GAME_SRC, read('game.js'));
  assert.equal(DECKS_SRC, read('app/core/decks.js'));
  const gen = read('server/src/gen/engine.js');
  assert.ok(gen.includes(read('game.js')) && gen.includes(read('app/core/decks.js')));
  assert.ok(!/\beval\s*\(|new\s+Function/.test(gen));
});

test('protocol version agrees with protocol.js', async () => {
  const {P} = await import('../src/protocol.js');
  assert.equal(R.P, P);
});

test('lobby: create, join, hello, ready; v and expiresAt rules', () => {
  const rnd = mulberry32(1), decks = plainDecks(SETTINGS);
  let {room} = R.createRoom({code: 'KXRT', settings: SETTINGS, hash: TOKENS.White, now: T0});
  assert.equal(room.state, 'waiting'); assert.equal(room.v, 0); assert.equal(room.expiresAt, T0 + 15 * MIN);
  assert.equal(R.isLive(room, T0), true);
  const j = R.join(room, {hash: TOKENS.Black, now: T0 + 1000});
  assert.equal(j.seat, 'Black'); assert.deepStrictEqual(j.settings, SETTINGS);
  room = j.room;
  assert.equal(room.state, 'ready'); assert.equal(room.seats.Black.helloBy, T0 + 1000 + 30000);
  assert.equal(R.join(room, {hash: 'someone', now: T0 + 2000}).error, 'not_found', 'the code admits nobody once taken');
  assert.equal(R.hello(room, {sid: 'x', hash: 'nope', now: T0, random: rnd}).error, 'bad_token');
  let r = R.hello(room, {sid: 'w', hash: TOKENS.White, now: T0 + 2000, random: rnd});
  assert.equal(r.seat, 'White');
  const w = msgsTo(r.out, 'White', 'welcome')[0];
  assert.equal(w.view, null); assert.equal(w.p, 1); assert.equal(w.code, 'KXRT'); assert.equal(w.seat, 'White');
  assert.equal(msgsTo(r.out, 'Black', 'lobby').length, 1);
  room = r.room;
  r = go(room, 'White', {t: 'ready', deck: decks.White.slice(1)}, T0 + 3000, rnd);
  expectError(r, 'White', 'bad_deck', room);
  r = go(room, 'White', {t: 'ready', deck: [...decks.White.slice(1), 'nope']}, T0 + 3000, rnd);
  expectError(r, 'White', 'bad_deck', room);
  room = go(room, 'White', {t: 'ready', deck: decks.White}, T0 + 3000, rnd).room;
  room = go(room, 'Black', {t: 'ready', deck: decks.Black}, T0 + 4000, rnd).room; // Black not connected yet
  assert.equal(room.state, 'ready'); assert.equal(room.v, 0); assert.equal(room.expiresAt, T0 + 4000 + 15 * MIN);
  room = R.dropped(room, {seat: 'White', now: T0 + 5000}).room;
  assert.equal(room.v, 0); assert.equal(room.seats.White.graceUntil, null, 'no grace in the lobby');
  room = R.hello(room, {sid: 'w2', hash: TOKENS.White, now: T0 + 6000, random: rnd}).room;
  r = R.hello(room, {sid: 'b', hash: TOKENS.Black, now: T0 + 7000, random: rnd});
  room = r.room;
  assert.equal(room.state, 'playing'); assert.equal(room.v, 1); assert.equal(room.expiresAt, null);
  const start = msgsTo(r.out, 'Black', 'update').at(-1);
  assert.deepStrictEqual(start.events, [{name: 'start', detail: {format: 'Rapid', preset: 'Standard', online: true}}]);
  assert.equal(start.v, 1); assert.equal(start.startsIn, 260); assert.equal(start.view.running, 'White');
  assert.equal(room.m.decks.White.length, 18);
  // lobby changes while playing leave v alone
  room = R.dropped(room, {seat: 'Black', now: T0 + 8000}).room;
  room = R.hello(room, {sid: 'b2', hash: TOKENS.Black, now: T0 + 9000, random: rnd}).room;
  assert.equal(room.v, 1); assert.equal(room.expiresAt, null);
});

test('join deadline frees an unused seat; a socket must say hello within 10 s', () => {
  let {room} = R.createRoom({code: 'KXRT', settings: SETTINGS, hash: TOKENS.White, now: T0});
  room = R.join(room, {hash: TOKENS.Black, now: T0}).room;
  room = R.opened(room, {sid: 's1', now: T0}).room;
  room = R.opened(room, {sid: 's2', now: T0}).room;
  assert.equal(R.nextAlarm(room), T0 + 10000);
  let r = R.hello(room, {sid: 's2', hash: TOKENS.White, now: T0 + 10500, random: Math.random}); // late hello still binds
  assert.equal(r.seat, 'White');
  assert.deepStrictEqual(r.out.filter(o => o.closeSid), [{closeSid: 's1', code: 4003, reason: 'hello'}]);
  room = r.room;
  assert.equal(R.nextAlarm(room), T0 + 30000);
  r = R.alarm(room, {now: T0 + 29999});
  assert.equal(r.room.seats.Black.hash, TOKENS.Black);
  r = R.alarm(room, {now: T0 + 30000});
  assert.equal(r.room.seats.Black.hash, null); assert.equal(r.room.state, 'waiting');
  assert.equal(msgsTo(r.out, 'White', 'lobby').length, 1);
  assert.equal(R.join(r.room, {hash: 'h2', now: T0 + 31000}).seat, 'Black', 'the code reopens');
  assert.equal(R.unopened(R.opened(room, {sid: 'z', now: T0}).room, {sid: 'z'}).room.sockets.z, undefined);
});

test('move rejections: stale, not_your_turn, illegal, bad promo, absent or unplayable card', () => {
  let {room} = start();
  const t = T0 + 1000;
  expectError(go(room, 'White', {...mv(room, 52, 36), v: room.v - 1}, t), 'White', 'stale', room);
  expectError(go(room, 'Black', mv(room, 12, 28), t), 'Black', 'not_your_turn', room);
  expectError(go(room, 'White', mv(room, 52, 28), t), 'White', 'illegal', room);
  expectError(go(room, 'White', mv(room, 12, 28), t), 'White', 'illegal', room); // enemy piece
  expectError(go(room, 'White', mv(room, 20, 28), t), 'White', 'illegal', room); // empty square
  expectError(go(room, 'White', mv(room, 52, 36, null, 'q'), t), 'White', 'illegal', room);
  expectError(go(room, 'White', mv(room, 52, 36, 'leap'), t), 'White', 'illegal', room); // not in hand
  room = json(room);
  room.m.hands.White = ['hill', 'echo'];
  expectError(go(room, 'White', mv(room, 52, 36, 'hill'), t), 'White', 'illegal', room); // world card while dormant
  expectError(go(room, 'White', mv(room, 62, 44), t), 'White', 'illegal', room);
  assert.deepStrictEqual(errorsIn(go(room, 'White', mv(room, 62, 44, 'echo'), t).out), [], 'echo makes it legal');
  expectError(go(room, 'White', {t: 'duel', v: room.v, pick: 0}, t), 'White', 'not_your_turn', room);
  expectError(go(room, 'White', {t: 'ready', deck: []}, t), 'White', 'bad_request', room);
  expectError(go(room, 'White', {t: 'nope'}, t), 'White', 'bad_request', room);
  // promotion: required for a pawn reaching the last rank, one of q r b n
  room.m.s.b = Array(64).fill(''); Object.assign(room.m.s.b, {4: 'k', 60: 'K', 9: 'P'}); room.m.s.rights = '';
  expectError(go(room, 'White', mv(room, 9, 1), t), 'White', 'illegal', room);
  expectError(go(room, 'White', mv(room, 9, 1, null, 'k'), t), 'White', 'illegal', room);
  const ok = go(room, 'White', mv(room, 9, 1, null, 'n'), t);
  assert.deepStrictEqual(errorsIn(ok.out), []);
  assert.equal(ok.room.m.s.b[1], 'N'); assert.equal(ok.room.v, room.v + 1);
});

test('clocks: charge at arrival, increment and watch bonus at commit, settle allowance', () => {
  let {room} = start(BLITZ);
  assert.equal(room.m.clocks.White, 180000); assert.equal(room.m.since, T0 + 260);
  let r = go(room, 'White', mv(room, 52, 36), T0 + 5000);
  room = r.room;
  assert.equal(room.m.clocks.White, 180000 - 4740 + 2000);
  assert.equal(room.m.running, 'Black'); assert.equal(room.m.since, T0 + 5000 + 260);
  const u = msgsTo(r.out, 'Black', 'update')[0];
  assert.equal(u.startsIn, 260); assert.equal(u.now, T0 + 5000);
  assert.deepStrictEqual(u.view.clocks, {White: 180000 - 4740 + 2000, Black: 180000});
  assert.deepStrictEqual(u.events.map(e => e.name), ['move', 'draw']);
  // an intent inside the allowance charges nothing
  r = go(room, 'White', mv(room, 51, 43), T0 + 5100);
  assert.equal(r.room.m.clocks.Black, 180000);
  room = go(room, 'Black', mv(room, 12, 28), T0 + 8260).room;
  assert.equal(room.m.clocks.Black, 180000 - 3000 + 2000);
  room = json(room);
  room.m.hands.White.push('watch');
  r = go(room, 'White', mv(room, 62, 45, 'watch'), T0 + 10000);
  room = r.room;
  assert.equal(room.m.clocks.White, 180000 - 4740 + 2000 - (10000 - 8520) + 2000 + 5000);
  assert.equal(room.m.since, T0 + 10000 + 480, 'a card adds the longer allowance');
  assert.equal(room.m.lastMove.bonusMs, 5000);
  assert.equal(msgsTo(r.out, 'White', 'update')[0].startsIn, 480);
});

function duelRoom(settings = SETTINGS) {
  let {room} = start(settings);
  room = go(room, 'White', mv(room, 52, 36), T0 + 1000).room;
  room = go(room, 'Black', mv(room, 11, 27), T0 + 2000).room;
  room = json(room); room.m.s.mode = 'duel'; room.m.s.awake = true;
  return room;
}

test('duel: sequencing, sealed picks, clocks per chooser with no allowance', () => {
  let room = duelRoom();
  const v0 = room.v, w0 = room.m.clocks.White;
  let r = go(room, 'White', mv(room, 36, 27), T0 + 3000);
  room = r.room;
  assert.equal(room.v, v0 + 1); assert.equal(room.m.phase, 'duel');
  assert.equal(room.m.running, 'White'); assert.equal(room.m.since, T0 + 3000);
  assert.deepStrictEqual(eventsOf(r.out).map(e => [e.name, e.detail.stage]), [['duel', 'choose']]);
  assert.equal(msgsTo(r.out, 'Black', 'update')[0].view.fight.sealed, false);
  expectError(go(room, 'Black', {t: 'duel', v: room.v, pick: 0}, T0 + 3100), 'Black', 'not_your_turn', room);
  expectError(go(room, 'White', mv(room, 51, 43), T0 + 3100), 'White', 'not_your_turn', room);
  expectError(go(room, 'White', {t: 'duel', v: room.v - 1, pick: 0}, T0 + 3100), 'White', 'stale', room);
  r = go(room, 'White', {t: 'duel', v: room.v, pick: 1}, T0 + 4000);
  room = r.room;
  assert.equal(room.m.running, 'Black'); assert.equal(room.m.since, T0 + 4000);
  assert.equal(room.m.clocks.White, w0 - (4000 - 2260));
  const seen = msgsTo(r.out, 'Black', 'update')[0];
  assert.equal(seen.view.fight.sealed, true); assert.equal('choices' in seen.view.fight, false);
  assert.ok(!JSON.stringify(r.out).includes('choices'));
  assert.equal(seen.startsIn, 0);
  r = go(room, 'Black', {t: 'duel', v: room.v, pick: 0}, T0 + 6000);
  room = r.room;
  assert.equal(eventsOf(r.out)[0].detail.stage, 'round');
  assert.equal(room.m.running, 'White'); assert.equal(room.m.fight.round, 2);
  room = go(room, 'White', {t: 'duel', v: room.v, pick: 1}, T0 + 7000).room;
  const b = room.m.clocks.Black;
  r = go(room, 'Black', {t: 'duel', v: room.v, pick: 0}, T0 + 9000);
  room = r.room;
  assert.deepStrictEqual(eventsOf(r.out).map(e => e.name), ['duel', 'move', 'draw']);
  assert.equal(eventsOf(r.out)[0].detail.outcome, 'capture won');
  assert.equal(room.m.clocks.Black, b - 2000, 'defender charged for its pick');
  assert.equal(room.m.phase, 'play'); assert.equal(room.m.running, 'Black'); assert.equal(room.m.since, T0 + 9000 + 260);
  assert.equal(room.m.s.b[27], 'P'); assert.equal(room.v, v0 + 5);
});

test('flag-fall in play: by alarm, and an intent after the flag gets only the result', () => {
  let {room} = start(BULLET);
  room = R.debugClocks(room, {clocks: {White: 1000, Black: 60000}, now: T0 + 500}).room;
  assert.equal(R.nextAlarm(room), T0 + 1500);
  assert.equal(R.alarm(room, {now: T0 + 1499}).room.state, 'playing');
  let r = R.alarm(room, {now: T0 + 1500});
  assert.equal(r.room.m.result, 'Black seat wins \u00b7 time');
  assert.equal(r.room.state, 'over'); assert.equal(r.room.v, room.v + 1);
  assert.equal(r.room.expiresAt, T0 + 1500 + 15 * MIN);
  assert.deepStrictEqual(eventsOf(r.out), [{name: 'over', detail: {result: 'Black seat wins \u00b7 time'}}]);
  assert.equal(R.alarm(r.room, {now: T0 + 1600}).out.length, 0, 'alarm is idempotent');
  r = go(room, 'White', mv(room, 52, 36), T0 + 2000);
  assert.deepStrictEqual(errorsIn(r.out), []);
  assert.equal(overOf(r.out).detail.result, 'Black seat wins \u00b7 time');
  assert.equal(r.room.m.s.b[52], 'P', 'the move was not applied');
});

test('flag-fall in a duel: the chooser\'s clock', () => {
  let room = duelRoom(BULLET);
  room = go(room, 'White', mv(room, 36, 27), T0 + 3000).room;
  room = go(room, 'White', {t: 'duel', v: room.v, pick: 0}, T0 + 3500).room;
  room = R.debugClocks(room, {clocks: {White: 30000, Black: 2000}, now: T0 + 4000}).room;
  assert.equal(R.nextAlarm(room), T0 + 6000);
  const r = R.alarm(room, {now: T0 + 6000});
  assert.equal(r.room.m.result, 'White seat wins \u00b7 time');
  assert.equal(r.room.m.fight, null);
});

test('resign by the waiting seat; leave in a live match is resignation', () => {
  let {room} = start();
  let r = go(room, 'Black', {t: 'resign'}, T0 + 1000);
  assert.equal(r.room.m.result, 'White seat wins \u00b7 resignation');
  assert.equal(r.room.v, room.v + 1);
  expectError(go(r.room, 'Black', {t: 'resign'}, T0 + 2000), 'Black', 'bad_request', r.room);
  r = go(room, 'White', {t: 'leave'}, T0 + 1000);
  assert.equal(r.room.m.result, 'Black seat wins \u00b7 resignation');
  const d = duelRoom();
  r = go(go(d, 'White', mv(d, 36, 27), T0 + 3000).room, 'Black', {t: 'resign'}, T0 + 3100);
  assert.equal(r.room.m.result, 'White seat wins \u00b7 resignation', 'resign works in a duel');
});

test('grace: starts on drop, clears on return, abandonment when it runs out', () => {
  let {room} = start();
  let r = R.dropped(room, {seat: 'Black', now: T0 + 1000});
  assert.equal(r.room.seats.Black.graceUntil, T0 + 121000); assert.equal(r.room.v, room.v);
  assert.equal(msgsTo(r.out, 'White', 'lobby')[0].lobby.seats.Black.graceUntil, T0 + 121000);
  const back = R.hello(r.room, {sid: 'b9', hash: TOKENS.Black, now: T0 + 60000, random: Math.random}).room;
  assert.equal(back.seats.Black.graceUntil, null);
  assert.equal(R.nextAlarm(r.room), T0 + 30000, 'liveness tick first');
  const tick = R.alarm(r.room, {now: T0 + 30000});
  assert.equal(tick.out.length, 0); assert.equal(tick.room.liveAt, T0 + 60000);
  r = R.alarm(r.room, {now: T0 + 121000});
  assert.equal(r.room.m.result, 'White seat wins \u00b7 abandoned');
  assert.equal(r.room.m.clocks.White, 600000 - (121000 - 260), 'clocks kept running');
  // when it expires later, closed says abandoned
  const gone = R.alarm(r.room, {now: T0 + 121000 + 15 * MIN});
  assert.equal(gone.room, null);
  assert.equal(msgsTo(gone.out, 'White', 'closed')[0].reason, 'abandoned');
});

test('both seats gone: grace pauses, the first back restarts the other\'s grace', () => {
  let {room} = start();
  room = R.dropped(room, {seat: 'Black', now: T0 + 1000}).room;
  room = R.dropped(room, {seat: 'White', now: T0 + 2000}).room;
  assert.equal(room.seats.Black.graceUntil, null); assert.equal(room.seats.White.graceUntil, null);
  let r = R.alarm(room, {now: T0 + 300000});
  assert.equal(r.room.state, 'playing');
  r = R.hello(r.room, {sid: 'w9', hash: TOKENS.White, now: T0 + 300000, random: Math.random});
  assert.equal(r.room.seats.Black.graceUntil, T0 + 420000);
  r = R.alarm(r.room, {now: T0 + 420000});
  assert.equal(r.room.m.result, 'White seat wins \u00b7 abandoned');
});

test('expiry: lobby idle, after over, 4 h cap only outside playing', () => {
  let {room} = R.createRoom({code: 'KXRT', settings: SETTINGS, hash: TOKENS.White, now: T0});
  assert.equal(R.nextAlarm(room), T0 + 15 * MIN);
  assert.ok(R.alarm(room, {now: T0 + 15 * MIN - 1}).room);
  let r = R.alarm(room, {now: T0 + 15 * MIN});
  assert.equal(r.room, null); assert.equal(R.isLive(room, T0 + 15 * MIN), false);
  assert.deepStrictEqual(r.out.map(o => o.msg ? o.msg : o), [{t: 'closed', reason: 'expired'}, {t: 'closed', reason: 'expired'},
    {close: '*', code: 4004, reason: 'expired'}]);
  assert.equal(R.join(room, {hash: 'x', now: T0 + 15 * MIN}).error, 'not_found');
  // a long match stays open past 15 min and past 4 h of room age
  ({room} = start());
  room = R.debugClocks(room, {clocks: {White: 20 * 3600000, Black: 20 * 3600000}, now: T0}).room;
  const late = T0 + 5 * 3600000;
  r = R.alarm(room, {now: late});
  assert.equal(r.room.state, 'playing');
  r = go(r.room, 'White', mv(r.room, 52, 36), late);
  assert.deepStrictEqual(errorsIn(r.out), []);
  r = go(r.room, 'Black', {t: 'resign'}, late + 1000);
  assert.equal(r.room.state, 'over');
  assert.equal(R.nextAlarm(r.room), T0 + 4 * 3600000, 'cap is due at once');
  assert.equal(R.alarm(r.room, {now: late + 2000}).room, null);
  // over: 15 minutes, not refreshed by lobby traffic
  ({room} = start());
  room = go(room, 'White', {t: 'resign'}, T0 + 1000).room;
  room = R.dropped(room, {seat: 'Black', now: T0 + 2000}).room;
  assert.equal(room.expiresAt, T0 + 1000 + 15 * MIN);
  assert.equal(R.alarm(room, {now: T0 + 1000 + 15 * MIN}).room, null);
});

test('rematch: both ready after over, colours swap, v continues', () => {
  const decks = plainDecks(SETTINGS);
  let {room} = start();
  room = go(room, 'Black', {t: 'resign'}, T0 + 1000).room;
  const v = room.v;
  expectError(go(room, 'White', {t: 'ready', deck: ['boots']}, T0 + 2000), 'White', 'bad_deck', room);
  let r = go(room, 'White', {t: 'ready', deck: decks.Black}, T0 + 2000);
  room = r.room;
  assert.equal(room.v, v); assert.deepStrictEqual(room.rematch, {White: true, Black: false});
  assert.equal(msgsTo(r.out, 'Black', 'lobby')[0].lobby.rematch.White, true);
  r = go(room, 'Black', {t: 'ready', deck: decks.White}, T0 + 3000, mulberry32(5));
  room = r.room;
  assert.equal(room.state, 'playing'); assert.equal(room.v, v + 1); assert.equal(room.matches, 2);
  assert.equal(R.seatOf(room, TOKENS.White), 'Black'); assert.equal(R.seatOf(room, TOKENS.Black), 'White');
  assert.equal(room.seats.Black.creator, true);
  assert.deepStrictEqual(room.rematch, {White: false, Black: false});
  assert.equal(eventsOf(r.out)[0].name, 'start');
  assert.equal(room.m.result, ''); assert.deepStrictEqual(room.m.scores, {White: 0, Black: 0});
  assert.equal(room.m.running, 'White');
});

test('leave in the lobby: joiner frees the seat, creator closes; after over anyone closes', () => {
  let {room} = R.createRoom({code: 'KXRT', settings: SETTINGS, hash: TOKENS.White, now: T0});
  room = R.join(room, {hash: TOKENS.Black, now: T0}).room;
  room = R.hello(room, {sid: 'b', hash: TOKENS.Black, now: T0, random: Math.random}).room;
  let r = go(room, 'Black', {t: 'leave'}, T0 + 1000);
  assert.equal(r.room.seats.Black.hash, null); assert.equal(r.room.state, 'waiting');
  assert.deepStrictEqual(r.out[0], {close: 'Black', code: 1000, reason: 'left'});
  assert.equal(R.join(r.room, {hash: 'h3', now: T0 + 2000}).seat, 'Black');
  r = go(room, 'White', {t: 'leave'}, T0 + 1000);
  assert.equal(r.room, null); assert.equal(msgsTo(r.out, 'Black', 'closed')[0].reason, 'left');
  ({room} = start());
  room = go(room, 'White', {t: 'resign'}, T0 + 1000).room;
  assert.equal(go(room, 'Black', {t: 'leave'}, T0 + 2000).room, null);
});

test('purity: inputs untouched, no Date.now or Math.random inside', () => {
  const now = Date.now, rnd = Math.random;
  Date.now = () => { throw new Error('Date.now called'); };
  Math.random = () => { throw new Error('Math.random called'); };
  try {
    const decks = {White: deckFor(SETTINGS, ['duel', 'watch', 'watch']), Black: deckFor(SETTINGS)};
    let {room} = startedRoom({decks, random: scripted(34, [die(6)])});
    const moves = [['White', 52, 36], ['Black', 11, 27], ['White', 36, 27, 'duel']];
    let t = T0;
    for (const [seat, from, to, card] of moves) {
      const before = json(room);
      deepFreeze(room);
      room = go(room, seat, mv(room, from, to, card || null), t += 1000, scripted(0, [die(6)])).room;
      assert.notDeepStrictEqual(room, before);
    }
    deepFreeze(room);
    for (const fn of [r => R.alarm(r, {now: t + 5 * MIN}), r => R.dropped(r, {seat: 'Black', now: t}),
      r => R.debugShift(r, 1000), r => R.opened(r, {sid: 'q', now: t})]) fn(room);
  } finally { Date.now = now; Math.random = rnd; }
});

test('debugShift backdates every stored time', () => {
  let {room} = start();
  room = R.dropped(room, {seat: 'Black', now: T0 + 1000}).room;
  const s = R.debugShift(room, 5000).room;
  assert.equal(s.created, room.created - 5000); assert.equal(s.liveAt, room.liveAt - 5000);
  assert.equal(s.m.since, room.m.since - 5000); assert.equal(s.seats.Black.graceUntil, room.seats.Black.graceUntil - 5000);
});

test('CPU: a mating commit with a full Rapid hand of 18 (Node)', () => {
  let {room} = start();
  let t = T0 + 1000;
  for (const [seat, from, to] of [['White', 53, 45], ['Black', 12, 28], ['White', 54, 38]]) {
    room = go(room, seat, mv(room, from, to), t += 1000).room;
  }
  room = json(room);
  // 18 distinct cards none of which rescues White, so ending() scans every card for every piece.
  let probe = json(room.m.s);
  probe = {...probe, b: probe.b.slice()}; probe.b[39] = 'q'; probe.b[3] = ''; probe.turn = 'White'; probe.ep = -1;
  const hand = Object.keys(cards).filter(id => !['boots', 'retreat', 'compass', 'mask', 'tower', 'orbit'].includes(id)).slice(0, 18);
  assert.equal(hand.length, 18);
  assert.equal(ending({...probe, awake: true}, hand), 'Black wins \u00b7 checkmate');
  room.m.hands.White = hand; room.m.s.awake = true;
  const times = [];
  for (let i = 0; i < 30; i++) {
    const t0 = performance.now();
    const r = go(room, 'Black', mv(room, 3, 39), t + 1000);
    times.push(performance.now() - t0);
    assert.equal(r.room.m.result, 'Black seat wins (Black army) \u00b7 checkmate');
  }
  const sorted = times.slice().sort((a, b) => a - b);
  const line = `move commit with legal+ending, 18-card hand at mate: first ${times[0].toFixed(2)} ms, ` +
    `median ${sorted[15].toFixed(2)} ms, max ${sorted.at(-1).toFixed(2)} ms`;
  console.log('CPU ' + line);
  assert.ok(sorted[15] < 50, line);
});
