// Reducer unit tests (design section 8 "Server unit"): generated engine, lobby and v rules,
// every intent's rejections, duel sequencing and clocks, increment and watch bonus, flag-fall in
// play and in duel, resign by the waiting seat, grace and abandonment, both-gone pause, hello
// and join deadlines, expiry and the 4 h cap, rematch with colour swap, nextAlarm, purity, CPU.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import * as R from '../src/match.js';
import {GAME_SRC, DECKS_SRC, ENGINE_HASH, cards, controller, ending, legal, side, makeDecks, picks, countPosition} from '../src/gen/engine.js';
import {read, json, mulberry32, scripted, die, deckFor, startedRoom, errorsIn, msgsTo, eventsOf, drain, moveList,
  promoting, TOKENS, SETTINGS, T0} from './helpers/harness.mjs';

const MIN = 60000;
const BLITZ = {format: 'Blitz', preset: 'Standard'};
const BULLET = {format: 'Bullet', preset: 'Standard'};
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

test('ENGINE_HASH: the generator, the current files and the client agree (design 3.5)', async () => {
  const {engineHash} = await import('../scripts/gen-engine.mjs');
  assert.match(ENGINE_HASH, /^[0-9a-f]{8}$/);
  assert.equal(ENGINE_HASH, engineHash(read('game.js'), read('app/core/decks.js')));
  assert.equal(engineHash('a\r\nb', 'c'), engineHash('a\nb', 'c'), 'CR is ignored (CRLF checkout vs LF on Vercel)');
  assert.notEqual(engineHash(read('game.js') + ' ', read('app/core/decks.js')), ENGINE_HASH);
  // app/core/online.js computes it in the page; load it with no scripts on the page and call its function.
  const ctx = vm.createContext({window: {}, document: {scripts: []}, URL, localStorage: null, addEventListener() {}});
  ctx.window.CM = ctx.CM = {bus: {emit() {}, on() {}}};
  vm.runInContext('var CM = window.CM;' + read('app/core/online.js'), ctx);
  assert.equal(ctx.window.CM.online.engineHash(read('game.js'), read('app/core/decks.js')), ENGINE_HASH);
  assert.equal(await ctx.window.CM.online.engineReady(), null, 'no script tags: no hash, so hello carries none');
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
  const legacyDeck = [...decks.White.slice(1), 'swap'];
  expectError(go(room, 'White', {t: 'ready', deck: legacyDeck}, T0 + 3000, rnd), 'White', 'bad_deck', room);
  const old = json(room);
  Object.assign(old.seats.White, {ready: true, deck: legacyDeck});
  const checked = R.alarm(old, {now: T0 + 3000, random: rnd});
  assert.equal(checked.room.seats.White.deck, null);
  assert.equal(msgsTo(checked.out, 'White', 'lobby')[0].lobby.seats.White.ready, false);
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
  assert.equal(start.v, 1); assert.equal(start.startsIn, 0); assert.equal(start.view.running, null);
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
  assert.equal(room.m.clocks.White, 180000); assert.equal(room.m.running, null);
  let r = go(room, 'White', mv(room, 52, 36), T0 + 5000);
  room = r.room;
  assert.equal(room.m.clocks.White, 182000);
  assert.equal(room.m.running, 'Black'); assert.equal(room.m.since, T0 + 5000 + 260);
  const u = msgsTo(r.out, 'Black', 'update')[0];
  assert.equal(u.startsIn, 260); assert.equal(u.now, T0 + 5000);
  assert.deepStrictEqual(u.view.clocks, {White: 182000, Black: 180000});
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
  assert.equal(room.m.clocks.White, 182000 - (10000 - 8520) + 2000 + 5000);
  assert.equal(room.m.since, T0 + 10000 + 480, 'a card adds the longer allowance');
  assert.equal(room.m.lastMove.bonusMs, 5000);
  assert.equal(msgsTo(r.out, 'White', 'update')[0].startsIn, 480);
});

test('public history restores committed card moves with the acting seat, without hidden placement or draws', () => {
  let {room} = start();
  room.m.hands.White = ['borrow', 'snare'];
  room = go(room, 'White', mv(room, 52, 36, 'borrow'), T0 + 1000).room;
  const r = go(room, 'White', {...mv(room, 12, 28, 'snare'), place: 16}, T0 + 2000);
  assert.deepEqual(errorsIn(r.out), []);
  room = json(r.room);
  const rows = R.welcome(room, 'Black', T0 + 2100).view.history;
  assert.deepEqual(rows, [
    {seq: 1, from: 52, to: 36, piece: 'P', captured: '', card: 'borrow', outcome: null, promo: null, army: 'White', seat: 'White'},
    {seq: 2, from: 12, to: 28, piece: 'p', captured: '', card: 'snare', outcome: null, promo: null, army: 'Black', seat: 'White'}
  ]);
  assert.deepEqual(R.welcome(room, 'White', T0 + 2100).view.history, rows);
  delete room.m.history;
  assert.deepEqual(R.welcome(room, 'Black', T0 + 2100).view.history, [{...rows[1], seq: 1}], 'older rooms restore their stored last move');
});

function duelRoom(settings = SETTINGS) {
  let {room} = start(settings);
  room = go(room, 'White', mv(room, 52, 36), T0 + 1000).room;
  room = go(room, 'Black', mv(room, 11, 27), T0 + 2000).room;
  room = json(room); room.m.s.mode = 'duel'; room.m.s.woken = ['duel', 'race', 'hill', 'chaos'];
  return room;
}

test('duel: sequencing, sealed picks, clocks per chooser with no allowance', () => {
  let room = duelRoom();
  const v0 = room.v, w0 = room.m.clocks.White;
  let r = go(room, 'White', mv(room, 36, 27), T0 + 3000);
  room = r.room;
  assert.equal(room.v, v0 + 1); assert.equal(room.m.phase, 'duel');
  assert.equal(room.m.history.length, 2, 'no committed row until combat resolves');
  assert.equal(room.m.running, 'White'); assert.equal(room.m.since, T0 + 3000);
  assert.deepStrictEqual(eventsOf(r.out).map(e => [e.name, e.detail.stage]), [['duel', 'choose']]);
  assert.equal(msgsTo(r.out, 'Black', 'update')[0].view.fight.sealed, false);
  expectError(go(room, 'Black', {t: 'duel', v: room.v, pick: 0}, T0 + 3100), 'Black', 'not_your_turn', room);
  expectError(go(room, 'White', mv(room, 51, 43), T0 + 3100), 'White', 'not_your_turn', room);
  expectError(go(room, 'White', {t: 'duel', v: room.v - 1, pick: 0}, T0 + 3100), 'White', 'stale', room);
  r = go(room, 'White', {t: 'duel', v: room.v, pick: 2}, T0 + 4000); // Special into Strike: 2 to the attacker, 4 to the defender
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
  assert.deepStrictEqual([eventsOf(r.out)[0].detail.h, eventsOf(r.out)[0].detail.max, eventsOf(r.out)[0].detail.hit], [[5, 3], [7, 7], [2, 4]]);
  assert.equal(room.m.running, 'White'); assert.equal(room.m.fight.round, 2);
  room = go(room, 'White', {t: 'duel', v: room.v, pick: 2}, T0 + 7000).room;
  const b = room.m.clocks.Black;
  r = go(room, 'Black', {t: 'duel', v: room.v, pick: 0}, T0 + 9000);
  room = r.room;
  assert.deepStrictEqual(eventsOf(r.out).map(e => e.name), ['duel', 'move', 'draw']);
  assert.equal(eventsOf(r.out)[0].detail.outcome, 'capture won'); assert.equal(eventsOf(r.out)[0].detail.end, 'ko');
  assert.equal(room.m.clocks.Black, b - 2000, 'defender charged for its pick');
  assert.equal(room.m.phase, 'play'); assert.equal(room.m.running, 'Black'); assert.equal(room.m.since, T0 + 9000 + 260);
  assert.equal(room.m.s.b[27], 'P'); assert.equal(room.v, v0 + 5);
});

test('flag-fall in play: by alarm, and an intent after the flag gets only the result', () => {
  let {room} = start(BULLET);
  const resumed = R.hello(room, {sid: 'before-first-move', hash: TOKENS.White, now: T0 + 62000});
  assert.deepStrictEqual(msgsTo(resumed.out, 'White', 'welcome')[0].view.clocks, {White: 60000, Black: 60000});
  assert.equal(resumed.room.m.running, null);
  room = go(resumed.room, 'White', mv(resumed.room, 52, 36), T0 + 64000).room;
  room = R.debugClocks(room, {clocks: {White: 60000, Black: 1000}, now: T0 + 64500}).room;
  assert.equal(R.nextAlarm(room), T0 + 65500);
  assert.equal(R.alarm(room, {now: T0 + 65499}).room.state, 'playing');
  let r = R.alarm(room, {now: T0 + 65500});
  assert.equal(r.room.m.result, 'White seat wins \u00b7 time');
  assert.equal(r.room.state, 'over'); assert.equal(r.room.v, room.v + 1);
  assert.equal(r.room.expiresAt, T0 + 65500 + 15 * MIN);
  assert.deepStrictEqual(eventsOf(r.out), [{name: 'over', detail: {result: 'White seat wins \u00b7 time'}}]);
  assert.equal(R.alarm(r.room, {now: T0 + 65600}).out.length, 0, 'alarm is idempotent');
  r = go(room, 'Black', mv(room, 12, 28), T0 + 66000);
  assert.deepStrictEqual(errorsIn(r.out), []);
  assert.equal(overOf(r.out).detail.result, 'White seat wins \u00b7 time');
  assert.equal(r.room.m.s.b[12], 'p', 'the move was not applied');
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

test('draw offers persist through reconnect and expire on the responding seat’s committed move', () => {
  let {room} = start(BULLET);
  let r = go(room, 'White', {t: 'offerDraw', v: room.v}, T0 + 5000);
  const first = r.room.m.drawOffer;
  assert.equal(r.room.v, room.v);
  assert.deepEqual(eventsOf(r.out), [{name: 'draw-offer', detail: first}]);
  assert.deepEqual(msgsTo(r.out, 'Black', 'update')[0].view.drawOffer, first);
  room = R.dropped(r.room, {seat: 'Black', now: T0 + 5500}).room;
  r = R.hello(json(room), {sid: 'draw-reconnect', hash: TOKENS.Black, now: T0 + 6000});
  assert.deepEqual(msgsTo(r.out, 'Black', 'welcome')[0].view.drawOffer, first);
  assert.equal(Object.hasOwn(msgsTo(r.out, 'Black', 'welcome')[0].view, 'positions'), false);
  const response = {t: 'respondDraw', id: first.id, accept: true};
  assert.equal(go(r.room, 'White', response, T0 + 6100).room.state, 'playing', 'offering seat cannot accept');
  room = go(r.room, 'Black', {...response, accept: false}, T0 + 6200).room;
  assert.equal(room.m.drawOffer, null);
  room = go(room, 'White', {t: 'offerDraw', v: room.v}, T0 + 6300).room;
  const second = room.m.drawOffer;
  assert.notEqual(second.id, first.id);
  assert.deepEqual(go(room, 'Black', response, T0 + 6400).room.m.drawOffer, second, 'stale acceptance cannot apply to the new offer');
  room = go(room, 'White', mv(room, 52, 36), T0 + 6500).room;
  assert.deepEqual(room.m.drawOffer, second);
  room = go(room, 'Black', mv(room, 12, 28), T0 + 6900).room;
  assert.equal(room.m.drawOffer, null);
  room = go(room, 'Black', {t: 'offerDraw', v: room.v}, T0 + 7000).room;
  r = go(room, 'White', {t: 'respondDraw', id: room.m.drawOffer.id, accept: true}, T0 + 7350);
  assert.equal(r.room.m.result, 'Draw · agreement');
  assert.equal(r.room.m.clocks.White, 59810);
  assert.equal(r.room.m.drawOffer, null);
});

test('a draw response respects the flag and cannot interrupt a fight', () => {
  let {room} = start(BULLET);
  room = go(room, 'White', mv(room, 52, 36), T0 + 1000).room;
  room = go(room, 'White', {t: 'offerDraw', v: room.v}, T0 + 1200).room;
  const response = {t: 'respondDraw', id: room.m.drawOffer.id, accept: true};
  assert.equal(go(room, 'Black', response, T0 + 61259).room.m.result, 'Draw · agreement');
  assert.equal(go(room, 'Black', response, T0 + 61260).room.m.result, 'White seat wins · time');

  room = duelRoom(BULLET);
  room = go(room, 'White', {t: 'offerDraw', v: room.v}, T0 + 2900).room;
  room = go(room, 'White', mv(room, 36, 27), T0 + 3000).room;
  const during = go(room, 'Black', {t: 'respondDraw', id: room.m.drawOffer.id, accept: true}, T0 + 3010);
  assert.equal(during.room.m.phase, 'duel');
  assert.deepEqual(during.room.m.fight, room.m.fight);
  assert.deepEqual(during.room.m.drawOffer, room.m.drawOffer);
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
  assert.deepEqual(r.room.m.clocks, {White: 600000, Black: 600000}, 'abandonment can happen before the Classic clock starts');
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

test('expiry: idle lobby, unfinished Classic opening, and completed match', () => {
  let {room} = R.createRoom({code: 'KXRT', settings: SETTINGS, hash: TOKENS.White, now: T0});
  assert.equal(R.nextAlarm(room), T0 + 15 * MIN);
  assert.ok(R.alarm(room, {now: T0 + 15 * MIN - 1}).room);
  let r = R.alarm(room, {now: T0 + 15 * MIN});
  assert.equal(r.room, null); assert.equal(R.isLive(room, T0 + 15 * MIN), false);
  assert.deepStrictEqual(r.out.map(o => o.msg ? o.msg : o), [{t: 'closed', reason: 'expired'}, {t: 'closed', reason: 'expired'},
    {close: '*', code: 4004, reason: 'expired'}]);
  assert.equal(R.join(room, {hash: 'x', now: T0 + 15 * MIN}).error, 'not_found');
  // A Classic match awaiting its first completed ply expires at the room cap.
  ({room} = start());
  assert.ok(R.isLive(room, T0 + R.TIMES.cap - 1));
  assert.equal(R.alarm(room, {now:T0 + R.TIMES.cap}).room, null);
  // An active long match stays open beyond the room cap.
  ({room} = start());
  room = go(room, 'White', mv(room, 52, 36), T0 + 1000).room;
  room = R.debugClocks(room, {clocks: {White: 20 * 3600000, Black: 20 * 3600000}, now: T0}).room;
  const late = T0 + 5 * 3600000;
  r = R.alarm(room, {now: late});
  assert.equal(r.room.state, 'playing');
  r = go(r.room, 'Black', mv(r.room, 12, 28), late);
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

test('hosts can turn watching off between matches', () => {
  let {room} = start();
  room.watch = 'code';
  const ended = go(room, 'Black', {t:'resign'}, T0 + 1000).room;
  assert.deepEqual(errorsIn(go(ended, 'Black', {t:'watchVisibility', visibility:'off'}, T0 + 1001).out), ['bad_request']);
  const changed = go(ended, 'White', {t:'watchVisibility', visibility:'off'}, T0 + 1002);
  assert.equal(changed.room.watch, 'off');
  assert.ok(changed.out.some(o => o.closeWatchers));
  assert.equal(R.watchWelcome(changed.room, T0 + 1003), null);
});

test('rematch: both ready after over, colours swap, public history resets, v continues', () => {
  const decks = plainDecks(SETTINGS);
  let {room} = start();
  room = go(room, 'White', mv(room, 52, 36), T0 + 500).room;
  room = go(room, 'Black', {t: 'resign'}, T0 + 1000).room;
  assert.equal(room.m.history.length, 1);
  room.seats.White.nickname = 'Jules';
  room.seats.Black.nickname = 'River';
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
  assert.deepStrictEqual(room.m.history, []);
  assert.deepStrictEqual(R.welcome(room, 'Black', T0 + 3000).view.names, {White: 'River', Black: 'Jules'});
  assert.deepStrictEqual(room.rematch, {White: false, Black: false});
  assert.equal(eventsOf(r.out)[0].name, 'start');
  assert.equal(room.m.result, ''); assert.deepStrictEqual(room.m.scores, {White: 0, Black: 0});
  assert.equal(room.m.running, null);
  assert.deepEqual(room.m.clocks, {White: 600000, Black: 600000});
  assert.deepEqual(Object.values(room.m.positions), [1]);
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
  assert.equal(r.room, null); assert.equal(msgsTo(r.out, 'Black', 'closed')[0].reason, 'friend_left'); assert.equal(msgsTo(r.out, 'White', 'closed')[0].reason, 'left');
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

// ---- chunked end check (match.js "End check", design R1) ----
// 17 distinct cards plus a copy, none of which gives White a move once Black plays Qh4 mate.
const NO_ESCAPE = ['watch', 'watch', 'tiptoe', 'relay', 'slip', 'leap', 'feint', 'lance', 'vault', 'ram',
  'echo', 'anchor', 'escort', 'tunnel', 'ferryman', 'mirror', 'phoenix', 'borrow'];
const DISTINCT = [...new Set(NO_ESCAPE)];
const LAST_ESCAPES = [...DISTINCT, 'compass']; // compass (f3-f2 blocks) is the only escape, in the last chunk
const MATED = 'Black seat wins (Black army) \u00b7 checkmate';
const playableIn = s => id => !!cards[id] && (cards[id][0] !== 5 || ((s.woken || []).includes(id) && s.mode !== id));
const unname = result => result.replace(/^(White|Black) seat wins \((White|Black) army\)/, '$2 wins');

// Fool's mate one ply before 2...Qh4#, White holding `hand`.
function beforeMate(hand) {
  let {room} = start();
  let t = T0 + 1000;
  for (const [seat, from, to] of [['White', 53, 45], ['Black', 12, 28], ['White', 54, 38]]) room = go(room, seat, mv(room, from, to), t += 1000).room;
  room = json(room);
  room.m.hands.White = hand.slice(); room.m.s.woken = ['duel', 'race', 'hill', 'chaos'];
  return {room, t: t + 1000};
}
const mate = (b, chunk) => R.intent(b.room, {seat: 'Black', msg: mv(b.room, 3, 39), now: b.t, random: mulberry32(2), chunk});
const alarmAt = (room, now) => R.alarm(room, {now, random: mulberry32(3)});

test('a third occurrence and a draw acceptance wait for the complete Online end check', () => {
  for (const hand of [NO_ESCAPE, LAST_ESCAPES]) {
    const b = beforeMate(hand);
    const target = mate(b, Infinity).room.m;
    countPosition(b.room.m.positions, target);
    countPosition(b.room.m.positions, target);
    b.room = go(b.room, 'Black', {t: 'offerDraw', v: b.room.v}, b.t - 10).room;
    const r = mate(b);
    assert.ok(r.room.pending.repeated);
    const accept = {t: 'respondDraw', id: r.room.m.drawOffer.id, accept: true};
    const deferred = go(r.room, 'White', accept, b.t + 10);
    assert.deepEqual(deferred.out, []);
    const d = drain(deferred.room, {now: b.t + 30, random: mulberry32(3)});
    assert.equal(d.room.m.result, hand === NO_ESCAPE ? MATED : 'Draw · threefold repetition');
    assert.deepEqual(eventsOf(d.out).map(e => e.name), ['over']);
    if (hand === LAST_ESCAPES) {
      const escape = go(r.room, 'White', mv(r.room, 45, 53, 'compass'), b.t + 15);
      assert.equal(escape.room.m.result, 'Draw · threefold repetition');
      assert.equal(escape.room.m.history.length, r.room.m.history.length);
    }
  }
});

test('an older Online position seeds its tally once and never appears in a seat view', () => {
  let {room} = start(BULLET);
  room = go(room, 'White', mv(room, 62, 45), T0 + 1000).room;
  delete room.m.positions;
  room.m.s.status = [{kind: 'trap', owner: 'White', seat: 'White', at: 44}];
  const back = R.hello(room, {sid: 'legacy', hash: TOKENS.Black, now: T0 + 2000});
  assert.deepEqual(Object.values(back.room.m.positions), [1]);
  const {view} = msgsTo(back.out, 'Black', 'welcome')[0];
  assert.equal(Object.hasOwn(view, 'positions'), false);
  assert.equal(view.s.status?.length || 0, 0);
  room = alarmAt(back.room, T0 + 2100).room;
  assert.deepEqual(Object.values(room.m.positions), [1]);
  room = go(room, 'Black', mv(room, 6, 21), T0 + 2500).room;
  assert.deepEqual(Object.values(room.m.positions), [1, 1]);
});

test('end check: a mate with a full hand goes pending, then ends through alarms (v, events, clocks)', () => {
  const b = beforeMate(NO_ESCAPE);
  const full = mate(b, Infinity); // the unchunked reference: one ending() over every card
  assert.equal(full.room.m.result, MATED); assert.equal(full.room.pending, undefined);
  const r = mate(b);
  let room = r.room;
  assert.equal(room.state, 'playing'); assert.equal(room.m.result, ''); assert.equal(room.v, b.room.v + 1);
  assert.deepStrictEqual(room.pending.cards, DISTINCT.slice(R.CHUNK));
  assert.deepStrictEqual(eventsOf(r.out).map(e => e.name), ['move', 'draw']);
  assert.equal(msgsTo(r.out, 'White', 'update')[0].view.result, '');
  assert.ok(R.nextAlarm(room) <= b.t, 'the alarm is due at once');
  let now = b.t + 3000, alarms = 0, last;
  while (room.pending) { // alarms 3 s late: White's clock is not charged for the pending time
    const a = alarmAt(room, now += 10);
    alarms++; room = a.room; last = a.out;
    if (room.pending) assert.deepStrictEqual(a.out, [], 'a chunk with no verdict sends nothing');
  }
  assert.equal(alarms, Math.ceil((DISTINCT.length - R.CHUNK) / R.CHUNK));
  assert.equal(room.state, 'over'); assert.equal(room.v, b.room.v + 2, 'the result is its own v');
  assert.deepStrictEqual(eventsOf(last), [{name: 'over', detail: {result: MATED}}]);
  for (const k of ['s', 'hands', 'decks', 'scores', 'result', 'lastMove', 'fresh', 'phase', 'running', 'fight', 'clocks']) {
    assert.deepStrictEqual(room.m[k], full.room.m[k], k + ' as an unchunked commit leaves it');
  }
  const u = msgsTo(last, 'White', 'update')[0];
  assert.equal(u.v, room.v); assert.equal(u.view.phase, 'over'); assert.deepStrictEqual(u.view.clocks, full.room.m.clocks);
  assert.equal(room.expiresAt, now + 15 * MIN);
});

test('end check: the result equals ending(s, full hand) for every chunk size (escape last, first, none; copies; empty)', () => {
  const hands = [NO_ESCAPE, LAST_ESCAPES, ['compass', ...DISTINCT], [...DISTINCT.slice(0, 8), 'boots', ...DISTINCT.slice(8)], [],
    ['watch', 'watch', 'tiptoe', 'tiptoe', 'relay', 'relay', 'slip', 'slip', 'leap']];
  for (const hand of hands) {
    const b = beforeMate(hand);
    for (const chunk of [1, 2, 3, R.CHUNK, 5, 17, Infinity]) {
      const label = `${hand.length} cards, chunk ${chunk}`;
      const r = mate(b, chunk);
      const s = r.room.m.s, list = [...new Set(r.room.m.hands.White.filter(playableIn(s)))];
      const want = ending(s, r.room.m.hands.White.filter(playableIn(s)));
      assert.equal(!!r.room.pending, list.length > chunk && ending(s, list.slice(0, chunk)) !== '', label + ': pending');
      const d = drain(r.room, {now: b.t + 1, random: mulberry32(3), chunk});
      assert.equal(unname(d.room.m.result), want, label);
      assert.equal(d.room.state, want ? 'over' : 'playing', label);
      if (!want) assert.equal(d.room.m.fresh.White, false, label + ': reveal after the check');
    }
  }
  const s = mate(beforeMate([]), Infinity).room.m.s;
  assert.equal(ending(s, ['compass']), '', 'compass escapes');
  assert.equal(ending(s, ['boots']), '', 'boots escapes');
  assert.equal(ending(s, DISTINCT), 'Black wins \u00b7 checkmate', 'no other card escapes');
});

function placed(board, hands, extra = {}) {
  let {room} = start();
  room = json(room);
  room.m.s = {...room.m.s, rights: '', ep: -1, b: Array(64).fill(''), ...extra};
  Object.assign(room.m.s.b, board);
  room.m.hands = hands;
  return room;
}

test('end check: stalemate with a hand goes pending; a world win is final at once whatever the hand', () => {
  let room = placed({0: 'k', 18: 'K', 25: 'Q'}, {White: [], Black: DISTINCT.slice(0, 8)});
  let r = go(room, 'White', mv(room, 25, 17), T0 + 1000);
  assert.deepStrictEqual(r.room.pending.cards, DISTINCT.slice(R.CHUNK, 8));
  let d = drain(r.room, {now: T0 + 1001, random: mulberry32(3)});
  assert.equal(d.room.m.result, 'Draw \u00b7 stalemate');
  assert.deepStrictEqual(eventsOf(d.out), [{name: 'over', detail: {result: 'Draw \u00b7 stalemate'}}]);
  room = placed({0: 'k', 12: 'K', 55: 'p'}, {White: ['race'], Black: NO_ESCAPE.slice()}, {woken: ['duel', 'race', 'hill', 'chaos']});
  r = go(room, 'White', mv(room, 12, 4, 'race'), T0 + 1000);
  assert.equal(r.room.pending, undefined);
  assert.equal(r.room.m.result, 'White seat wins (White army) \u00b7 Crown Run');
  assert.deepStrictEqual(eventsOf(r.out).map(e => e.name), ['move', 'world', 'draw', 'over']);
});

test('pending: a move the next seat may make proves an escape and is handled at once', () => {
  const b = beforeMate(LAST_ESCAPES);
  let room = mate(b).room;
  assert.ok(room.pending);
  // a rejected move waits like any other intent, then gets its usual answer
  let r = go(room, 'White', mv(room, 52, 44), b.t + 300);
  assert.deepStrictEqual(r.out, []); assert.equal(r.room.pending.deferred.length, 1);
  assert.ok(legal(r.room.m.s, 45, 'compass').includes(53));
  r = go(r.room, 'White', mv(r.room, 45, 53, 'compass'), b.t + 500);
  assert.equal(r.room.pending, undefined);
  assert.deepStrictEqual(errorsIn(r.out), ['illegal'], 'the deferred move is answered first');
  assert.deepStrictEqual(msgsTo(r.out, 'White').map(m => m.t), ['error', 'welcome', 'update']);
  assert.equal(r.room.m.s.b[53], 'P'); assert.equal(r.room.v, b.room.v + 2);
  assert.equal(r.room.m.clocks.White, room.m.clocks.White - (500 - 260) + 5000, 'charged from the settle start, as usual');
  assert.ok(!r.room.m.hands.White.includes('compass'));
});

test('pending: resign and leave wait; the mate still wins; with an escape the resignation stands', () => {
  let b = beforeMate(NO_ESCAPE);
  let room = mate(b).room;
  let r = go(room, 'White', {t: 'resign'}, b.t + 50);
  assert.deepStrictEqual(r.out, []); assert.equal(r.room.state, 'playing'); assert.equal(r.room.v, room.v);
  r = go(r.room, 'Black', {t: 'duel', v: r.room.v, pick: 1}, b.t + 60);
  let d = drain(r.room, {now: b.t + 100, random: mulberry32(3)});
  assert.equal(d.room.m.result, MATED, 'a resign can never beat the mate');
  assert.deepStrictEqual(errorsIn(d.out), ['bad_request', 'bad_request'], 'replayed after over, answered as after any result');
  assert.equal(d.room.v, room.v + 1);
  // leave while pending: the mate ends the match, then the leave closes the room (leave after over)
  r = go(room, 'White', {t: 'leave'}, b.t + 50);
  d = drain(r.room, {now: b.t + 100, random: mulberry32(3)});
  assert.equal(d.room, null);
  assert.equal(eventsOf(d.out)[0].detail.result, MATED);
  assert.deepStrictEqual(d.out.filter(o => o.msg && o.msg.t === 'closed').map(o => o.msg.reason), ['left', 'friend_left']);
  // an escape exists: the deferred resignation applies once the check clears
  b = beforeMate(LAST_ESCAPES);
  room = mate(b).room;
  r = go(room, 'White', {t: 'resign'}, b.t + 50);
  d = drain(r.room, {now: b.t + 100, random: mulberry32(3)});
  assert.equal(d.room.m.result, 'Black seat wins \u00b7 resignation');
  assert.deepStrictEqual(eventsOf(d.out).map(e => e.name), ['over']);
});

test('pending: a rematch discards remaining requests from the finished match', () => {
  const b = beforeMate(NO_ESCAPE), deck = deckFor(SETTINGS);
  let room = mate(b).room;
  for (const seat of ['White', 'Black', 'White']) {
    room = go(room, seat, {t:'ready', deck}, b.t + 30).room;
  }
  const done = drain(room, {now:b.t + 100, random:mulberry32(3)});
  assert.equal(done.room.matches, 2);
  assert.equal(done.room.state, 'playing');
  assert.deepEqual(errorsIn(done.out), [], 'the extra old Ready never reaches the new match');
  assert.equal(done.room.seats.Black.hash, TOKENS.White);
});

test('pending: flag time passed never pre-empts the end check', () => {
  for (const [hand, result] of [[NO_ESCAPE, MATED], [LAST_ESCAPES, 'Black seat wins \u00b7 time']]) {
    const b = beforeMate(hand);
    b.room = R.debugClocks(b.room, {clocks: {White: 1000, Black: 60000}, now: b.t - 10}).room;
    const room = mate(b).room;
    assert.ok(room.pending);
    assert.equal(R.nextAlarm(room), b.t, 'pending.at, not the flag time ' + (b.t + 1260));
    // an intent past White's flag waits too
    let r = go(room, 'Black', {t: 'resign'}, b.t + 5000);
    assert.deepStrictEqual(r.out, []);
    const d = drain(r.room, {now: b.t + 5000, random: mulberry32(3)});
    assert.equal(d.room.m.result, result);
    if (result === MATED) assert.equal(d.room.m.clocks.White, 1000, 'clocks as of commit');
  }
});

// White's flag falls at b.t + 1260 (1000 ms left, 260 ms settle); the escape is found later.
function flagging(hand) {
  const b = beforeMate(hand);
  b.room = R.debugClocks(b.room, {clocks: {White: 1000, Black: 60000}, now: b.t - 10}).room;
  return {b, room: mate(b).room};
}

test('pending: deferred intents replay at their own time against the flag', () => {
  // Black resigns before White's flag: unchunked the resignation stands, so it must here too.
  let {b, room} = flagging(LAST_ESCAPES);
  let r = go(room, 'Black', {t: 'resign'}, b.t + 500);
  let d = drain(r.room, {now: b.t + 5000, random: mulberry32(3)});
  assert.equal(d.room.m.result, 'White seat wins \u00b7 resignation');
  // White resigns after its own flag: time came first
  r = go(room, 'White', {t: 'resign'}, b.t + 2000);
  d = drain(r.room, {now: b.t + 5000, random: mulberry32(3)});
  assert.equal(d.room.m.result, 'Black seat wins \u00b7 time');
  // a refused intent replayed after the result is answered as of now
  ({b, room} = flagging(NO_ESCAPE));
  r = go(room, 'White', {t: 'resign'}, b.t + 500);
  d = drain(r.room, {now: b.t + 5000, random: mulberry32(3)});
  assert.equal(d.room.m.result, MATED);
  const w = msgsTo(d.out, 'White', 'welcome')[0];
  assert.equal(w.now, b.t + 5000); assert.equal(w.view.phase, 'over');
});

test('pending: an accepted move after the flag time gets only the result', () => {
  const {b, room} = flagging(LAST_ESCAPES);
  const r = go(room, 'White', mv(room, 45, 53, 'compass'), b.t + 5000);
  assert.deepStrictEqual(errorsIn(r.out), []);
  assert.equal(r.room.m.result, 'Black seat wins \u00b7 time');
  assert.equal(r.room.m.s.b[45], 'P', 'the move was not applied');
});

test('pending: a legal move that is stale or from the wrong seat waits, then gets its usual answer', () => {
  const b = beforeMate(LAST_ESCAPES);
  const room = mate(b).room;
  let r = go(room, 'White', {...mv(room, 45, 53, 'compass'), v: room.v - 1}, b.t + 300);
  assert.deepStrictEqual(r.out, []); assert.ok(r.room.pending, 'stale: no proof');
  r = go(r.room, 'Black', mv(room, 45, 53, 'compass'), b.t + 310);
  assert.deepStrictEqual(r.out, []); assert.ok(r.room.pending, 'wrong seat: no proof');
  const d = drain(r.room, {now: b.t + 400, random: mulberry32(3)});
  assert.deepStrictEqual(errorsIn(d.out), ['stale', 'not_your_turn']);
  assert.equal(d.room.state, 'playing'); assert.equal(d.room.v, room.v);
});

test('pending: more than DEFER_MAX (8) intents from one seat are refused at once; the other seat is unaffected', () => {
  const b = beforeMate(NO_ESCAPE);
  let room = mate(b).room;
  for (let i = 0; i < 8; i++) {
    const r = go(room, 'White', {t: 'resign'}, b.t + 10 + i);
    assert.deepStrictEqual(r.out, []);
    room = r.room;
  }
  const r = go(room, 'White', {t: 'resign'}, b.t + 50);
  expectError(r, 'White', 'bad_request', room);
  assert.equal(r.room.pending.deferred.length, 8);
  const k = go(r.room, 'Black', {t: 'resign'}, b.t + 60);
  assert.deepStrictEqual(k.out, []); assert.equal(k.room.pending.deferred.length, 9);
  const d = drain(k.room, {now: b.t + 100, random: mulberry32(3)});
  assert.equal(d.room.m.result, MATED);
  assert.equal(errorsIn(d.out).length, 9);
});

test('pending: grace expiry never pre-empts the end check', () => {
  for (const [hand, result] of [[NO_ESCAPE, MATED], [LAST_ESCAPES, 'Black seat wins \u00b7 abandoned']]) {
    const b = beforeMate(hand);
    const room = R.dropped(mate(b).room, {seat: 'White', now: b.t + 100}).room;
    assert.equal(room.seats.White.graceUntil, b.t + 100 + 120000);
    const late = b.t + 130000; // past grace (White's 10 min clock has not run out)
    assert.equal(R.alarm(room, {now: late, random: mulberry32(3), chunk: 1}).room.state, 'playing', 'first chunk: still pending');
    const d = drain(room, {now: late, random: mulberry32(3)});
    assert.equal(d.room.m.result, result);
  }
});

test('chunk sizes: fractions round down, nonsense falls back to CHUNK, Infinity is one check', () => {
  const b = beforeMate(NO_ESCAPE);
  assert.equal(mate(b, 0.5).room.pending.cards.length, DISTINCT.length - 1);
  assert.equal(mate(b, 2.7).room.pending.cards.length, DISTINCT.length - 2);
  assert.equal(mate(b, 'x').room.pending.cards.length, DISTINCT.length - R.CHUNK);
  assert.equal(mate(b, -3).room.pending.cards.length, DISTINCT.length - 1);
  assert.equal(mate(b, Infinity).room.pending, undefined);
  const room = mate(b).room;
  assert.equal(R.alarm(room, {now: b.t + 1, random: mulberry32(3), chunk: 0.5}).room.pending.cards.length, room.pending.cards.length - 1);
});

test('pending survives a hibernation reload: stored JSON, alarm recomputed, same result', () => {
  const b = beforeMate(NO_ESCAPE);
  let room = alarmAt(mate(b).room, b.t + 5).room;
  assert.ok(room.pending);
  const stored = JSON.parse(JSON.stringify(room));
  assert.deepStrictEqual(stored, room);
  assert.equal(R.nextAlarm(stored), b.t + 5, 'already due: the alarm fires as soon as it is set');
  assert.equal(R.debugShift(stored, 1000).room.pending.at, b.t + 5 - 1000);
  const d = drain(stored, {now: b.t + 60000, random: mulberry32(3)});
  assert.equal(d.room.m.result, MATED); assert.equal(d.room.v, b.room.v + 2);
  assert.equal(R.nextAlarm(d.room), d.room.expiresAt);
});

// Seeded random games, then seeded sparse endings (White K+Q+R, maybe pawns, against a lone king with a
// random hand; every White move is tried): after every commit the drained result equals ending(s,
// the next seat's full playable hand), both ways ('' means the game goes on).
test('end check equals ending() with the full hand on every position of seeded games', () => {
  const seen = {commits: 0, pending: 0, decided: 0};
  for (const chunk of [1, 2, R.CHUNK]) {
    for (const [settings, seeds] of [[SETTINGS, 6], [{format: 'Blitz', preset: 'Unhinged'}, 4]]) {
      const list = makeDecks(settings).starter();
      for (let seed = 1; seed <= seeds; seed++) {
        const random = mulberry32(seed), choose = mulberry32(seed + 104729);
        let {room} = startedRoom({settings, decks: {White: list, Black: list.slice().reverse()}, random});
        let now = T0 + 1000;
        for (let ply = 0; room.state === 'playing' && ply < 160; ply++) {
          const m = room.m;
          let seat, msg;
          if (m.phase === 'duel') { seat = m.fight.chooser; msg = {t: 'duel', v: room.v, pick: Math.floor(choose() * 3)}; }
          else {
            seat = controller(m.s, m.s.turn);
            const moves = moveList(m.s, m.hands[seat], playableIn(m.s));
            const a = moves[Math.floor(choose() * moves.length)];
            msg = {t: 'move', v: room.v, from: a.from, to: a.to, card: a.card, promo: promoting(m.s, a.from, a.to) ? 'qrbn'[Math.floor(choose() * 4)] : null};
            const pl = picks(m.s, a.from, a.to, msg.promo || undefined, a.card || undefined); // a pick phase (cards v2 stage 3)
            msg.place = pl.length ? pl[Math.floor(choose() * pl.length)] : null;
          }
          const r = R.intent(room, {seat, msg, now: now += 10, random, chunk});
          assert.deepStrictEqual(errorsIn(r.out), []);
          if (r.room.m.phase === 'duel') { room = r.room; continue; }
          const s = r.room.m.s, next = controller(s, s.turn);
          const want = ending(s, r.room.m.hands[next].filter(playableIn(s)));
          if (r.room.pending) seen.pending++;
          const d = drain(r.room, {now: now += 1, random, chunk});
          room = d.room;
          seen.commits++; if (want) seen.decided++;
          assert.equal(unname(room.m.result), want, `chunk ${chunk} seed ${seed} ply ${ply}`);
          assert.equal(room.state, want ? 'over' : 'playing');
        }
      }
    }
  }
  const pool = Object.keys(cards).filter(id => cards[id][0] < 5);
  const rnd = mulberry32(99);
  const sq = () => Math.floor(rnd() * 64);
  for (let n = 0; n < 300; n++) {
    const board = {}, free = i => !board[i];
    const put = (p, ok = () => true) => { for (;;) { const i = sq(); if (free(i) && ok(i)) { board[i] = p; return i; } } };
    const k = put('k'), dist = (a, b) => Math.max(Math.abs(a % 8 - b % 8), Math.abs((a >> 3) - (b >> 3)));
    put('K', i => dist(i, k) > 1); put('Q'); put('R');
    const pawnOk = i => i >= 8 && i < 56;
    if (rnd() < 0.5) put('p', pawnOk);
    if (rnd() < 0.3) put('P', pawnOk);
    const hand = Array.from({length: Math.floor(rnd() * 13)}, () => pool[Math.floor(rnd() * pool.length)]);
    const base = placed(board, {White: [], Black: hand});
    const chunk = [1, 2, R.CHUNK][n % 3];
    for (const a of moveList(base.m.s, [], () => false)) {
      const r = R.intent(base, {seat: 'White', msg: mv(base, a.from, a.to, null, promoting(base.m.s, a.from, a.to) ? 'q' : null), now: T0 + 1000, random: mulberry32(n), chunk});
      assert.deepStrictEqual(errorsIn(r.out), []);
      const s = r.room.m.s, want = ending(s, r.room.m.hands.Black.filter(playableIn(s)));
      if (r.room.pending) seen.pending++;
      const d = drain(r.room, {now: T0 + 1001, random: mulberry32(n), chunk});
      seen.commits++; if (want) seen.decided++;
      if (want && /stalemate/.test(want)) seen.stalemates = (seen.stalemates || 0) + 1;
      if (r.room.pending && !want) seen.escapedLate = (seen.escapedLate || 0) + 1;
      assert.equal(unname(d.room.m.result), want, `ending ${n} chunk ${chunk} ${JSON.stringify(board)} ${hand} ${a.from}-${a.to}`);
      assert.equal(d.room.state, want ? 'over' : 'playing');
    }
  }
  console.log('end check coverage', JSON.stringify(seen));
  assert.ok(seen.pending > 0 && seen.decided > 0 && seen.stalemates > 0 && seen.escapedLate > 0, JSON.stringify(seen));
});

test('CPU: a mating commit with a full Rapid hand of 18 (Node), chunked vs unchunked', () => {
  const b = beforeMate(NO_ESCAPE);
  const runs = {move: [], alarm: [], unchunked: []};
  for (let i = 0; i < 30; i++) {
    let t0 = performance.now();
    const full = mate(b, Infinity);
    runs.unchunked.push(performance.now() - t0);
    assert.equal(full.room.m.result, MATED);
    t0 = performance.now();
    let room = mate(b).room;
    runs.move.push(performance.now() - t0);
    while (room.pending) {
      t0 = performance.now();
      room = alarmAt(room, b.t + 1).room;
      runs.alarm.push(performance.now() - t0);
    }
    assert.equal(room.m.result, MATED);
  }
  const stat = a => { const s = a.slice().sort((x, y) => x - y); return `first ${a[0].toFixed(2)}, median ${s[s.length >> 1].toFixed(2)}, max ${s.at(-1).toFixed(2)} ms`; };
  console.log(`CPU (Node, CHUNK ${R.CHUNK}) mating move: ${stat(runs.move)}; each alarm chunk: ${stat(runs.alarm)}; unchunked move: ${stat(runs.unchunked)}`);
  const median = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
  assert.ok(median(runs.move) < median(runs.unchunked), 'the chunked mating move is cheaper');
});

// ---- M3 stage 2: Cards A ----
const CARDS_A = {format: 'Rapid', preset: 'Standard'};
// A started Rapid room, White to move, with the given hands and used piles.
function cardsA(hands, used = {White: [], Black: []}) {
  const room = json(start(CARDS_A).room);
  room.m.hands = json(hands); room.m.used = json(used);
  return room;
}
const mvA = (room, from, to, card = null, place = null) => ({t: 'move', v: room.v, from, to, card, promo: null, place});

test('Cards A: Drummer Boy placement rides in the move; a missing, wrong or stray place is refused', () => {
  const room = cardsA({White: ['drummer', 'boots'], Black: []});
  expectError(go(room, 'White', mvA(room, 52, 36, 'drummer'), T0 + 1000), 'White', 'illegal', room);
  expectError(go(room, 'White', mvA(room, 52, 36, 'drummer', 44), T0 + 1000), 'White', 'illegal', room);
  expectError(go(room, 'White', mvA(room, 52, 36, 'boots', 52), T0 + 1000), 'White', 'illegal', room);
  expectError(go(room, 'White', mvA(room, 52, 36, null, 52), T0 + 1000), 'White', 'illegal', room);
  const r = go(room, 'White', mvA(room, 52, 36, 'drummer', 52), T0 + 1000);
  assert.deepStrictEqual(errorsIn(r.out), []);
  assert.equal(r.room.m.s.b[52], 'P'); assert.equal(r.room.m.s.b[36], 'P');
  assert.deepStrictEqual(eventsOf(r.out).find(e => e.name === 'effect').detail, {kind: 'place', seat: 'White', at: 52});
  assert.deepStrictEqual(r.room.m.used.White, ['drummer']);
});

test('Cards A: Pickpocket reveals the discard without making Lost and Found playable', () => {
  const room = cardsA({White: ['pickpocket'], Black: ['found', 'tiptoe']});
  const r = go(room, 'White', mvA(room, 52, 36, 'pickpocket'), T0 + 1000, () => 0.9);
  assert.deepStrictEqual(r.room.m.hands.Black, ['found']); assert.deepStrictEqual(r.room.m.used.Black, []);
  for (const seat of ['White', 'Black']) {
    const u = msgsTo(r.out, seat, 'update')[0];
    assert.deepStrictEqual(u.events.find(e => e.name === 'effect').detail, {kind: 'discard', seat: 'Black', id: 'tiptoe'}, seat);
    assert.deepStrictEqual(u.view.used.Black, []);
  }
  const msg = mvA(r.room, 12, 28, 'found');
  expectError(go(r.room, 'Black', msg, T0 + 2000), 'Black', 'illegal', r.room);
  const old = json(r.room);
  delete old.m.playedOnly;
  old.m.used.Black.push('tiptoe');
  const migrated = go(old, 'Black', msg, T0 + 2000);
  expectError(migrated, 'Black', 'illegal', old);
  assert.deepStrictEqual(migrated.room.m.used, {White: ['pickpocket'], Black: []});
});

test('Cards A: Second Post draws an extra card that only its owner can see', () => {
  const room = cardsA({White: ['post'], Black: []});
  const top = room.m.decks.White[room.m.decks.White.length - 1];
  const r = go(room, 'White', mvA(room, 52, 36, 'post'), T0 + 1000);
  assert.equal(r.room.m.hands.White.length, 2, 'the extra card plus the turn draw');
  assert.equal(r.room.m.hands.White[0], top);
  const w = msgsTo(r.out, 'White', 'update')[0], b = msgsTo(r.out, 'Black', 'update')[0];
  assert.equal(w.events.find(e => e.name === 'effect').detail.id, top);
  assert.equal(b.events.find(e => e.name === 'effect').detail.id, null);
  assert.equal(w.view.lastMove.effects[0].id, top); assert.equal(b.view.lastMove.effects[0].id, null);
  assert.equal(r.room.m.lastMove.effects[0].id, top, 'room state not redacted');
  assert.equal(b.view.deckCount.White, room.m.decks.White.length - 2);
});

test('Cards A: Lost and Found is refused with an empty used pile; otherwise a used card goes back in the deck', () => {
  let room = cardsA({White: ['found'], Black: []});
  expectError(go(room, 'White', mvA(room, 52, 36, 'found'), T0 + 1000), 'White', 'illegal', room);
  room = cardsA({White: ['found'], Black: []}, {White: ['boots'], Black: []});
  const n = room.m.decks.White.length;
  const r = go(room, 'White', mvA(room, 52, 36, 'found'), T0 + 1000);
  assert.deepStrictEqual(r.room.m.used.White, ['found']);
  assert.equal(r.room.m.decks.White.length, n - 1 + 1, 'one back in, one drawn');
  assert.ok(r.room.m.decks.White.includes('boots') || r.room.m.hands.White.includes('boots'));
  assert.deepStrictEqual(eventsOf(r.out).find(e => e.name === 'effect').detail, {kind: 'return', seat: 'White', id: 'boots'});
});

test('Cards A: Pandemonium makes later move cards laws for both seats; the server refuses a law move only if illegal', () => {
  let room = cardsA({White: ['chaos', 'boots'], Black: ['tiptoe']});
  room.m.s.woken = ['duel', 'race', 'hill', 'chaos'];
  let r = go(room, 'White', mvA(room, 52, 36, 'chaos'), T0 + 1000);
  assert.equal(r.room.m.s.mode, 'chaos'); assert.deepStrictEqual(r.room.m.s.laws, []);
  room = r.room;
  room = go(room, 'Black', mvA(room, 12, 28), T0 + 2000).room;
  room = go(room, 'White', mvA(room, 36, 35, 'boots'), T0 + 3000).room;
  assert.deepStrictEqual(room.m.s.laws, ['boots']);
  r = go(room, 'Black', mvA(room, 28, 27), T0 + 4000);
  assert.deepStrictEqual(errorsIn(r.out), [], 'Black steps sideways with no card: the law');
  assert.equal(r.room.m.s.b[27], 'p');
});

// ---- Standard time control (docs/design/time-control.md) ----
const STD = {clock: 'move', moveSec: 30, deckSize: 15, preset: 'Standard'};
const SEC = 1000;
const flagOf = room => room.m.since + room.m.clocks[room.m.running]; // match.js flagAt (nextAlarm may be the liveness tick)

test('Standard: per-move budgets, no increment, Pocket Watch adds to the next budget only', () => {
  let {room} = start(STD);
  assert.deepStrictEqual([room.m.clock, room.m.moveSec, room.m.deckSize, room.m.clocks], ['move', 30, 15, {White: 30 * SEC, Black: 30 * SEC}]);
  assert.equal(room.m.decks.White.length + room.m.hands.White.length, 15, 'fifteen-card decks');
  assert.equal(flagOf(room), T0 + 260 + 30 * SEC);
  let r = go(room, 'White', mv(room, 52, 36), T0 + 5000);
  room = r.room;
  assert.deepStrictEqual(room.m.clocks, {White: 30 * SEC, Black: 30 * SEC}, 'the mover gets a fresh budget');
  assert.equal(room.m.lastMove.timeout, false);
  const v = msgsTo(r.out, 'Black', 'update')[0].view;
  assert.deepStrictEqual([v.clock, v.moveSec, v.deckSize], ['move', 30, 15]);
  room = json(room); room.m.hands.Black.push('watch');
  room = go(room, 'Black', mv(room, 12, 28, 'watch'), T0 + 9000).room;
  assert.equal(room.m.clocks.Black, 35 * SEC, 'Pocket Watch banks five seconds on the next budget');
  room = go(room, 'White', mv(room, 51, 35), T0 + 12000).room;
  assert.equal(flagOf(room), T0 + 12000 + 260 + 35 * SEC, 'the banked budget runs on the next turn');
  room = go(room, 'Black', mv(room, 11, 19), T0 + 14000).room;
  assert.equal(room.m.clocks.Black, 30 * SEC, 'then plain again');
});

test('Standard: a spent budget plays a random legal move by alarm; late alarms give the same game', () => {
  const {room} = start(STD);
  const flag = T0 + 260 + 30 * SEC;
  assert.equal(R.alarm(room, {now: flag - 1, random: mulberry32(5)}).room.v, room.v, 'nothing before the flag');
  const r = R.alarm(room, {now: flag, random: mulberry32(5)});
  const m = r.room.m;
  assert.equal(r.room.v, room.v + 1); assert.equal(r.room.state, 'playing');
  assert.deepStrictEqual(eventsOf(r.out).map(e => e.name).filter(n => n !== 'draw'), ['move']);
  assert.deepStrictEqual([m.lastMove.seat, m.lastMove.card, m.lastMove.timeout, m.s.turn, m.running], ['White', null, true, 'Black', 'Black']);
  assert.ok(legal(room.m.s, m.lastMove.from).includes(m.lastMove.to), 'a legal move');
  assert.equal(m.since, flag + 260, 'the next budget starts from the flag time');
  assert.equal(m.clocks.White, 30 * SEC);
  const late = R.alarm(room, {now: flag + 700, random: mulberry32(5)});
  assert.deepStrictEqual(late.room.m.s, m.s, 'a late alarm plays the same move'); assert.equal(late.room.m.since, m.since);
  // An intent after the flag finds the move already made.
  const g = go(room, 'White', mv(room, 52, 36), flag + 50, mulberry32(5));
  assert.deepStrictEqual(errorsIn(g.out), ['stale']); assert.equal(g.room.m.lastMove.timeout, true);
  // Both seats away: each flag plays on in turn, at its own time.
  const far = R.alarm(room, {now: flag + 2 * (30 * SEC + 260) + 10, random: mulberry32(5)});
  assert.equal(far.room.v, room.v + 3); assert.equal(far.room.m.s.turn, 'Black');
  // Entry points without a random leave the flag to the alarm, which is already due.
  const d = R.dropped(room, {seat: 'Black', now: flag + 10});
  assert.equal(d.room.v, room.v); assert.ok(R.nextAlarm(d.room) <= flag + 10);
});

test('Standard: duel picks get fresh budgets, a pick timeout picks at random, the defender keeps its next budget', () => {
  let room = duelRoom(STD);
  room = json(room); room.m.clocks.Black = 33 * SEC; // as if Black had banked a Pocket Watch
  room = go(room, 'White', mv(room, 36, 27), T0 + 3000).room;
  assert.deepStrictEqual([room.m.phase, room.m.running, room.m.clocks.White, room.m.since], ['duel', 'White', 30 * SEC, T0 + 3000]);
  room = go(room, 'White', {t: 'duel', v: room.v, pick: 1}, T0 + 4000).room;
  assert.deepStrictEqual([room.m.running, room.m.clocks.Black, room.m.fight.keep], ['Black', 30 * SEC, 33 * SEC]);
  assert.equal(flagOf(room), T0 + 4000 + 30 * SEC);
  const r = R.alarm(room, {now: T0 + 4000 + 30 * SEC, random: mulberry32(9)});
  assert.equal(r.room.v, room.v + 1, 'a random pick'); assert.equal(eventsOf(r.out)[0].name, 'duel');
  room = r.room;
  let t = T0 + 40000;
  while (room.m.phase === 'duel') { t += 100; room = go(room, room.m.fight.chooser, {t: 'duel', v: room.v, pick: 0}, t).room; }
  assert.equal(room.m.running, 'Black');
  assert.equal(room.m.clocks.Black, 33 * SEC, "the defender's own next budget is back");
  assert.equal(room.m.clocks.White, 30 * SEC);
});

test('Standard rooms keep Classic rooms unchanged: no clock means Classic', () => {
  const {room} = start(BLITZ);
  assert.equal(room.m.clock, 'game'); assert.equal(room.m.clocks.White, 180000);
});

// ---- Table rules (docs/design/table-rules.md) ----
test('table rules: a Chaos room opens with its world for both seats', () => {
  const chaos = {format: 'Blitz', preset: 'Chaos', world: 'hill'};
  const {room, outs} = start(chaos);
  assert.equal(room.m.s.mode, 'hill'); assert.equal(room.m.preset, 'Chaos');
  for (const seat of ['White', 'Black']) {
    const u = msgsTo(outs, seat, 'update').at(-1);
    assert.deepStrictEqual(u.events.map(e => e.name), ['start', 'world'], seat);
    assert.deepStrictEqual(u.events[1].detail, {id: 'hill', opening: true});
    assert.equal(u.view.world, 'hill'); assert.equal(u.view.s.mode, 'hill');
  }
  assert.ok(![...room.m.decks.White, ...room.m.decks.Black].some(id => cards[id][0] === 5), 'no world cards in Chaos decks');
});

test('table rules: Random is drawn by the server at each match start, rematches included', () => {
  const chaos = {format: 'Blitz', preset: 'Chaos', world: 'random'}, decks = plainDecks(chaos), seen = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const {room, outs} = startedRoom({settings: chaos, decks, random: mulberry32(seed)});
    seen.add(room.m.s.mode);
    assert.equal(room.settings.world, 'random');
    const u = msgsTo(outs, 'Black', 'update').at(-1);
    assert.equal(u.view.world, 'random'); assert.deepStrictEqual(u.events[1], {name: 'world', detail: {id: room.m.s.mode, opening: true}});
  }
  assert.ok(seen.size >= 3 && [...seen].every(id => cards[id][0] === 5), [...seen].join());
  let {room} = startedRoom({settings: chaos, decks, random: mulberry32(1)});
  const draws = new Set([room.m.s.mode]);
  for (let k = 0; k < 6; k++) {
    room = go(room, 'Black', {t: 'resign'}, T0 + 1000 + k * 10).room;
    room = go(room, 'White', {t: 'ready', deck: decks.White}, T0 + 1001 + k * 10).room;
    const r = go(room, 'Black', {t: 'ready', deck: decks.Black}, T0 + 1002 + k * 10, mulberry32(100 + k));
    room = r.room;
    assert.equal(room.state, 'playing');
    assert.deepStrictEqual(eventsOf(r.out).map(e => e.name), ['start', 'world']);
    draws.add(room.m.s.mode);
  }
  assert.ok(draws.size >= 2, 'a rematch draws again: ' + [...draws]);
});

test('table rules: an Unhinged room starts the slot laws; a stored old preset plays as Full Table', () => {
  const unh = {format: 'Blitz', preset: 'Unhinged'};
  const {room, outs} = start(unh);
  assert.equal(room.m.s.table, 'unhinged'); assert.deepStrictEqual(room.m.s.laws, []); assert.equal(room.m.s.mode, null);
  assert.deepStrictEqual(eventsOf(outs.slice(-2)).map(e => e.name), ['start']);
  let r = go(room, 'White', mv(room, 52, 36), T0 + 1000);
  assert.deepStrictEqual(r.room.m.s.laws, []);
  // A room saved before the deploy keeps its old preset and worlds; its matches play as Full Table.
  const old = {format: 'Blitz', preset: 'House Rules', worlds: ['duel']};
  const o = startedRoom({settings: old, decks: plainDecks(BLITZ), random: mulberry32(1)});
  assert.equal(o.room.state, 'playing'); assert.equal(o.room.m.preset, 'Standard');
  assert.equal(o.room.m.s.mode, null); assert.equal(o.room.m.s.table, undefined);
});


test('Split Crown room authority validates phase, army control, card and version and applies Classic clocks once', () => {
  const deck = makeDecks(BLITZ);
  assert.ok(deck.valid(['split']));
  assert.equal(deck.valid([['split']]), false);
  assert.deepEqual(deck.trim(['watch', ['split']]), ['watch']);
  const {room} = start(BLITZ);
  room.m.s.swapped = true;
  room.m.running = 'Black';
  room.m.since = T0;
  const cast = {t: 'cast', from: 59, to: 43, v: room.v};
  expectError(go(room, 'White', cast, T0 + 500), 'White', 'not_your_turn', room);
  expectError(go(room, 'Black', cast, T0 + 500), 'Black', 'illegal', room);
  room.m.hands.Black = ['split'];
  expectError(go(room, 'Black', {t: 'cast', from: 59, v: room.v}, T0 + 500), 'Black', 'bad_request', room);
  expectError(go(room, 'Black', {...cast, from: 3}, T0 + 500), 'Black', 'illegal', room);
  expectError(go(room, 'Black', {...cast, to: 27}, T0 + 500), 'Black', 'illegal', room);
  expectError(go(room, 'Black', {...cast, to: 51}, T0 + 500), 'Black', 'illegal', room);
  expectError(go(room, 'Black', mv(room, 52, 36, 'split'), T0 + 500), 'Black', 'illegal', room);
  const fight = json(room);
  fight.m.phase = 'duel';
  expectError(go(fight, 'Black', cast, T0 + 500), 'Black', 'not_your_turn', fight);
  const r = go(room, 'Black', cast, T0 + 1000, scripted(0, [0]));
  const m = r.room.m;
  assert.deepEqual(m.lastMove.split, {id: 1, at: 43, first: 'r', second: 'b'});
  assert.deepEqual([m.lastMove.seat, m.lastMove.army], ['Black', 'White']);
  assert.equal(m.clocks.Black, 181000); assert.equal(m.clocks.White, 180000);
  assert.deepEqual(m.used.Black, ['split']);
  assert.deepEqual(m.hands.Black, [room.m.decks.Black.at(-1)]);
  expectError(go(r.room, 'Black', cast, T0 + 1100), 'Black', 'stale', r.room);
  const late = go(room, 'Black', cast, T0 + 180000, () => { throw new Error('Classic must not roll a cast'); });
  assert.equal(late.room.m.result, 'White seat wins \u00b7 time');
  assert.deepEqual(late.room.m.hands.Black, ['split']);
  assert.deepEqual(late.room.m.history, []);
});

test('Split Crown cast-only check escapes work through the alarm or a valid intent during a pending end check', () => {
  const settings = {clock: 'move', moveSec: 15, deckSize: 6, preset: 'Standard'};
  const {room} = start(settings);
  room.m.s.b.fill(''); room.m.s.rights = ''; room.m.s.turn = 'Black'; room.m.running = 'Black';
  Object.assign(room.m.s.b, {3: 'Q', 9: 'k', 11: 'p', 40: 'r', 49: 'r', 55: 'K', 56: 'r'});
  room.m.hands.White = ['split']; room.m.decks.White = [];
  const at = T0 + 1000;
  const checked = go(room, 'Black', mv(room, 49, 48), at).room;
  assert.equal(ending(checked.m.s), 'Black wins \u00b7 checkmate');
  assert.deepEqual(checked.pending.cards, ['split']);
  const escaped = R.alarm(checked, {now: at + 1}).room;
  assert.equal(escaped.pending, undefined);
  assert.equal(escaped.m.result, '');
  const msg = {t: 'cast', v: checked.v, from: 3, to: 52};
  expectError(go(escaped, 'White', {...msg, to: 42}, at + 500), 'White', 'illegal', escaped);
  const manual = go(checked, 'White', msg, at + 500, scripted(0, [0]));
  assert.equal(manual.room.pending, undefined);
  assert.equal(manual.room.m.lastMove.timeout, false);
  const late = go(checked, 'White', msg, checked.m.since + checked.m.clocks.White, scripted(0, [0, 0.5, 0]));
  assert.deepEqual(errorsIn(late.out), ['stale']);
  assert.equal(late.room.m.lastMove.timeout, true);
  assert.equal(late.room.m.clocks.White, 15000);
  assert.deepEqual(late.room.m.s, manual.room.m.s);
  assert.deepEqual(late.room.m.history, manual.room.m.history);
  assert.equal(late.room.m.history.length, 2);
});

test('Split Crown merge-only checks stay live, and a Standard flag beats a late merge', () => {
  const settings = {clock: 'move', moveSec: 15, deckSize: 6, preset: 'Standard'};
  const {room} = start(settings);
  room.m.s.b.fill(''); room.m.s.rights = ''; room.m.s.turn = 'Black'; room.m.running = 'Black';
  Object.assign(room.m.s.b, {0: 'B', 3: 'k', 9: 'b', 28: 'n', 40: 'r', 48: 'r', 54: 'N', 55: 'K', 56: 'r'});
  room.m.s.splitId = 1;
  room.m.s.status = [{kind: 'split-link', id: 1, at: 0}, {kind: 'split-link', id: 1, at: 54},
    {kind: 'sick', at: 28, owner: 'Black', plies: 2}, {kind: 'shield', at: 9, owner: 'Black', plies: 4}];
  room.m.hands.White = ['split']; room.m.decks.White = [];
  const opening = go(room, 'Black', mv(room, 28, 45), T0 + 1000);
  assert.deepEqual(errorsIn(opening.out), []);
  const checked = opening.room;
  assert.equal(checked.pending, undefined);
  assert.equal(checked.m.result, '');
  const merge = {t: 'merge', v: checked.v, from: 0, to: 54};
  expectError(go(checked, 'White', {...merge, from: 54, to: 0}, T0 + 1400), 'White', 'illegal', checked);
  const manual = go(checked, 'White', merge, T0 + 1500);
  const late = go(checked, 'White', merge, checked.m.since + checked.m.clocks.White, scripted(0, [0]));
  assert.deepEqual(errorsIn(late.out), ['stale']);
  assert.equal(late.room.m.lastMove.timeout, true);
  assert.deepEqual(late.room.m.s, manual.room.m.s);
  assert.deepEqual(late.room.m.hands.White, ['split']);
  assert.equal(late.room.m.clocks.White, 15000);
  assert.equal(late.room.m.s.b[54], 'Q');
  assert.equal(late.room.m.history.length, 2);
});

test('Sniper rejects a hidden obstruction and protects live views and late history', () => {
  let {room} = start(BULLET);
  const at = sq => (8 - Number(sq[1])) * 8 + 'abcdefgh'.indexOf(sq[0]);
  const s = room.m.s;
  s.b.fill('');
  s.rights = '';
  for (const [sq, p] of Object.entries({h1:'K', a8:'k', c1:'B', g8:'r', h6:'p'})) s.b[at(sq)] = p;
  room.m.hands.White = ['sniper'];
  room.watch = 'code';
  const cast = go(room, 'White', mv(room, at('c1'), at('g5'), 'sniper'), T0 + 1000);
  room = cast.room;
  const white = msgsTo(cast.out, 'White', 'update').at(-1), black = msgsTo(cast.out, 'Black', 'update').at(-1);
  assert.equal(white.view.s.b[at('g5')], 'B');
  assert.equal(white.events.find(e => e.name === 'move').detail.from, at('c1'));
  for (const state of [black.view, R.watchWelcome(room, T0 + 1500).view]) {
    assert.equal(state.s.b[at('g5')], '');
    assert.equal(state.s.status.length, 0);
    assert.deepEqual([state.lastMove.from, state.lastMove.to, state.lastMove.card], [null, null, 'sniper']);
    assert.equal('privacy' in state.lastMove, false);
  }
  assert.equal(black.events.find(e => e.name === 'move').detail.to, null);
  const before = json(room);
  const rejected = go(room, 'Black', mv(room, at('g8'), at('g3')), T0 + 2000);
  assert.deepEqual(errorsIn(rejected.out), ['illegal']);
  assert.deepEqual(rejected.room.m.s, before.m.s);
  assert.deepEqual(rejected.room.m.hands, before.m.hands);
  assert.deepEqual(rejected.room.m.history, before.m.history);
  assert.equal(rejected.room.v, before.v);
  assert.equal(rejected.room.m.running, 'Black');
  const capture = go(rejected.room, 'Black', mv(room, at('h6'), at('g5')), T0 + 2500);
  assert.equal(capture.room.m.s.b[at('g5')], 'p');
  const watch = R.watchWelcome(capture.room, T0 + 3000);
  assert.equal(watch.view.history[0].to, null);
  assert.equal(watch.view.history[1].captured, 'B');
});

test('Sniper in Trial by Combat masks the pending fight and all duel events', () => {
  let {room} = start(BULLET);
  Object.assign(room.m.s, {rights: '', mode: 'duel'});
  room.m.s.b.fill('');
  Object.assign(room.m.s.b, {0:'k', 30:'p', 58:'B', 63:'K'});
  room.m.hands.White = ['sniper'];
  room.watch = 'code';
  const opened = go(room, 'White', mv(room, 58, 30, 'sniper'), T0 + 1000);
  assert.equal(opened.room.m.phase, 'duel');
  const publicFight = R.watchWelcome(opened.room, T0 + 1100).view.fight;
  assert.deepEqual([publicFight.from, publicFight.to, publicFight.hidden], [null, null, true]);
  assert.equal(msgsTo(opened.out, 'White', 'update').at(-1).view.fight.from, 58);
  const black = msgsTo(opened.out, 'Black', 'update').at(-1);
  assert.equal(black.view.fight.to, null);
  assert.equal(black.events[0].detail.from, null);
  const sealed = go(opened.room, 'White', {t:'duel', v: opened.room.v, pick:0}, T0 + 1200);
  const round = go(sealed.room, 'Black', {t:'duel', v: sealed.room.v, pick:1}, T0 + 1300);
  assert.equal(msgsTo(round.out, 'Black', 'update').at(-1).events[0].detail.to, null);
});
