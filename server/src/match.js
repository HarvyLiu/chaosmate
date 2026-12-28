// Room rules: a pure JSON-state reducer over the generated engine (docs/design/online.md D2,
// sections 1-5). No I/O, no module-level mutable state, no Date.now() or Math.random(): time
// (`now`, epoch ms) and `random` (() => [0, 1)) are arguments. Inputs are never mutated; every
// entry point works on a JSON copy and returns {room, out} (some add `error` or `seat`).
// `room === null` in a result means: the room is gone, call ctx.storage.deleteAll().
// Commit logic mirrors app/core/session.js line for line; server/test/parity.test.mjs guards it.
//
// ---- API for the Room Durable Object (F2) ----
// createRoom({code, settings, hash, now})        -> {room, out: []}
//     settings must already be normalised by protocol.validSettings; hash = SHA-256 hex of White's
//     token (opaque string here). The creator holds White in match 1 (D10).
// isLive(room, now)                               -> bool (claim answers `taken` while true)
// join(room, {hash, now})                         -> {room, out, seat, settings} | {room, out: [], error: 'not_found'}
//     Only while the second seat is free and no match has started. The joined seat must send
//     `hello` within 30 s (alarm frees it otherwise).
// opened(room, {sid, now})                        -> {room, out: []}  a socket was accepted; it must say
//     `hello` within 10 s. `sid` is any string the DO keeps in the socket attachment.
// hello(room, {sid, hash, now, random})           -> {room, out, seat} | {room, out, error: 'bad_token'}
//     | {room: null, out, error: 'not_found'} when due-time processing closed the room.
//     Binds the seat whose token hash matches. The DO closes older sockets of that seat (4000)
//     and, on error, closes this one (4003). `out` holds the `welcome` and may start a match.
// unopened(room, {sid})                           -> {room, out: []}  a socket closed before `hello`
// dropped(room, {seat, now})                      -> {room, out}  the seat's LAST socket closed (or the
//     DO's liveness check closed it). Starts grace in a live match; pauses grace while both are gone.
// intent(room, {seat, msg, now, random, chunk})   -> {room, out}  msg already validated by
//     protocol.parseFrame validates move, draw, duel and lobby intents before they reach the reducer.
//     `hello` and `debug` frames are the DO's: debug seed = the DO's own seeded `random`, debug
//     shift/clocks = debugShift/debugClocks below. `chunk` (default CHUNK; TEST_HOOKS may override,
//     Infinity = one unchunked end check) sizes the chunked end check below.
// alarm(room, {now, random, chunk})               -> {room, out}  idempotent; recomputes from stored
//     times (flag-fall, grace expiry, hello deadlines, expiry, liveness tick). Every other entry
//     point runs the same due-time processing first, so a late alarm never changes an outcome.
//     While an end check is pending it first checks the next CHUNK cards (see "End check").
// nextAlarm(room)                                 -> epoch ms | null  set the DO alarm to this after
//     every change: earliest of flag time, graceUntil, expiresAt / 4 h cap (outside playing),
//     hello deadlines, the 30 s liveness tick (`room.liveAt`) while playing, and `pending.at`
//     (already past, so the alarm fires at once) while an end check is pending. When the alarm
//     fires the DO runs its socket liveness check (auto-response timestamps > 45 s -> close socket,
//     then dropped()) before calling alarm().
//
// End check (design R1: every invocation stays under the Workers Free CPU limit). ending(s, hand)
// is '' iff no world win fired and some card in {null} + hand has a legal action; otherwise it returns
// the same string whatever the hand. So commit calls ending(s, first CHUNK distinct playable cards of
// the next seat); a world win or '' is final at once. A mate/stalemate with cards left is stored as
// room.pending = {cards, result, repeated, next, at, clocks, deferred} and each alarm checks the next CHUNK
// cards: an escape permits repetition to take effect, and all non-empty verdicts give the stored result,
// clocks as of commit, as an `update [over]` with v+1. While pending, only a move that would be
// accepted acts at once (it proves an escape); every other intent waits in `deferred` ({seat, msg, at};
// 8 per seat, more get bad_request at once) and is replayed in order once the check resolves (see
// resolve()); flag-fall and grace expiry wait too. game.js stays the only judge.
// seatOf(room, hash)                              -> 'White' | 'Black' | null. Seats SWAP on rematch
//     (D10), so keep the token hash (not the seat) in the socket attachment and map it here.
// welcome(room, seat, now)                        -> the `welcome` message object
// debugShift(room, ms) / debugClocks(room, {clocks, now})  -> {room, out: []}  TEST_HOOKS only:
//     backdate every stored time by ms; set both clocks (ms left as of now).
//
// `out` entries, in send order:
//   {to: 'White'|'Black', msg}           send JSON msg to that seat's socket (skip if none)
//   {close: 'White'|'Black'|'*', code, reason}   close that seat's / every socket
//   {closeSid: sid, code: 4003, reason}  close a socket that never said hello
// Messages: `update` {t, seat, v, events, view, now, startsIn}, `lobby` {t, lobby}, `error` {t, code,
// message, v} (always followed by a fresh `welcome` to the same seat), `closed` {t, reason}.
// `v` (room.v) goes +1 only on a match start, an accepted move, a duel pick or a result.
// Lobby changes (join, connect, drop, ready, grace) never change it.
//
// Room shape (stored as one JSON value):
//   {code, created, settings: {clock, format | moveSec + deckSize, preset, world (Chaos only)}, v, state: 'waiting'|'ready'|'playing'|'over',
//    expiresAt, liveAt, matches, rematch: {White, Black}, sockets: {sid: helloDeadline},
//    seats: {White: Seat, Black: Seat}, m: Match | null}
//   (plus `pending` only while an end check is pending; see "End check")
//   Seat = {hash, creator, connected, ready, deck, graceUntil, helloBy}
//   Match = {s, hands, decks, scores, result, lastMove, fresh, fight, format, preset,
//            phase: 'play'|'duel'|'over', clocks, running: seat|null, since}
//   state: waiting = a seat is free; ready = both seats taken, before the first match.
//   clocks[seat] = ms left at `since` for the running seat (left = clocks - max(0, now - since);
//   `since` may be in the future during the settle allowance), exact for the other seat.
// `fresh`: set as session.js commit does; the update after a move still shows the next seat's
// pre-reveal value (the client builds reveal.newest from it), then the server clears it, which
// is session.js reveal() with no curtain.
// Leaving: in a live match = resignation; in the lobby before the first match the joiner's seat
// is freed (the code admits a new joiner) and the creator closes the room; after `over` either
// seat leaving closes the room. Closed reasons: 'left' (to the seat that left; 'friend_left' to the other), 'expired', or 'abandoned' when a room
// whose last match ended by abandonment expires.
// An intent that arrives after the running flag fell is answered only by the `update [over]`.
//
// Time control (docs/design/time-control.md): room.settings.clock 'game' (Classic, also every room stored
// before the change) is the game clock above. 'move' (Standard): m.clocks[seat] is a per-ply budget. Commit sets
// the mover's next budget to moveSec (+5 s Pocket Watch) instead of adding increment; a duel pick gets a fresh
// moveSec (the defender's own next budget is kept in fight.keep and restored at commit). When a Standard flag
// falls, due-time processing plays for the running seat at the flag time: a random legal action
// (lastMove.timeout true) or a random duel pick. Only entry points that receive `random` do this
// (hello, intent, alarm); join and dropped leave a fallen Standard flag to the alarm, which fires at once.

import {cards, formats, enemy, start as newGame, controller, ending, draw, rollWorlds, makeDecks,
  duelOpens, duelRound, duelStart, applyEffects, cardReady, randomAction, actionLegal, resolveAction,
  actionRecord, actionScore, oblivionOutcome, inBoard, SPLIT_CROWN, countPosition, REPETITION_DRAW, AGREEMENT_DRAW} from './gen/engine.js';
import {sniperSecrets} from './gen/engine.js';
import {view, redact, lobby as lobbyOf, startsIn, clockLeft, publicMove} from './view.js';

import {WATCH_VISIBILITIES} from './protocol.js';

export const P = 1;
export const TIMES = Object.freeze({
  hello: 10000, joinHello: 30000, grace: 120000, lobby: 15 * 60000, over: 15 * 60000,
  cap: 4 * 3600000, live: 30000, settle: 260, settleCard: 480
});
export const SEATS = Object.freeze(['White', 'Black']);
// Cards per end-check invocation (commit or alarm); each scans the null card plus at most CHUNK cards.
// wrangler dev, 18-card mate, worst invocation vs unchunked in the same run: CHUNK 4 = 4 vs 11 ms
// (0.36), CHUNK 3 = 3 vs 11 ms (0.27, two runs). See docs/status.md "R1".
export const CHUNK = 3;
// Standard timeouts handled in one due-time call at most (each is a full move; the rest wait for the next alarm).
const AUTO_MAX = 8;
const DEFER_MAX = 8; // intents kept per seat while an end check is pending; more are refused at once
// Under Pandemonium every scan is dearer (laws are move sources for both sides): the commit runs only the
// no-card scan and each alarm chunk holds at most LAW_CHUNK cards (M3 stage 2 CPU check, docs/status.md).
// Alarm chunks skip the no-card scan: the commit already found it empty.
export const LAW_CHUNK = 1;
// A usable chunk size: a positive integer (fractions round down) or Infinity; anything else is CHUNK.
const chunkOf = c => c === Infinity ? c : Math.max(1, Math.floor(c)) || CHUNK;
const chunkIn = (s, chunk) => s && s.mode === 'chaos' ? Math.min(chunk, LAW_CHUNK) : chunk;
// Keep a Split Crown scan in its own alarm, separate from the no-card scan and other cards.
function endBatch(hand, max, commit = false) {
  if (max === Infinity) return max;
  const split = hand.indexOf(SPLIT_CROWN);
  if (split === 0) return commit ? 0 : 1;
  return split > 0 ? Math.min(max, split) : max;
}
export const pendingBatch = (room, size) => endBatch(room.pending.cards, chunkIn(room.m.s, chunkOf(size)));
const MATE = /\u00b7 (checkmate|stalemate)$/;
const PLAY_ACTIONS = new Set(['move', 'cast', 'merge']);
const MESSAGES = {
  bad_request: 'That is not possible right now.',
  not_your_turn: 'It is not your turn.',
  illegal: 'That move is not allowed.',
  stale: 'The game moved on before that arrived.',
  bad_deck: 'That deck does not fit the room settings.',
  bad_token: 'That seat token is not valid.',
  not_found: 'That room is not open.'
};

const clone = x => JSON.parse(JSON.stringify(x));
const blankSeat = () => ({hash: null, creator: false, connected: false, ready: false, deck: null, graceUntil: null, helloBy: null});
// Public used-card pile per seat (design 3.5). Rooms stored before stage 1 have none.
const usedOf = m => m.used || (m.used = {White: [], Black: []});
// session.js playable(): engine cardReady with the seat's used pile (Lost and Found needs one card).
const playable = (id, m, seat) => cardReady(m.s, id, usedOf(m)[seat]);
const activeSeat = m => controller(m.s, m.s.turn);
const classicOpening = m => m.clock !== 'move' && !m.history?.length && !m.lastMove && !m.s.lastMove;

// ---- messages ----
export function welcome(room, seat, now) {
  return {t: 'welcome', p: P, code: room.code, seat, v: room.v, lobby: lobbyOf(room), view: view(room, seat, now, true),
    now, startsIn: startsIn(room.m, now)};
}
// `seat` = the recipient's seat, so a client that reloaded during `over` still learns its swapped
// seat (D10) from the rematch `start` update.
const updates = (room, events, now) => {
  const host = SEATS.find(seat => room.seats[seat].creator);
  const out = SEATS.map(seat => ({to: seat, msg: {t: 'update', seat, host, v: room.v,
    events: redact(events, seat, room.m?.lastMove?.privacy), view: view(room, seat, now), now, startsIn: startsIn(room.m, now)}}));
  if (room.watch === 'code' || room.watch === 'public') {
    const publicEvents = redact(events, null, room.m?.lastMove?.privacy);
    if (publicEvents.length) out.push({spectators: true, msg: {t: 'update', v: room.v, events: publicEvents,
      view: view(room, null, now), now, startsIn: startsIn(room.m, now)}});
  }
  return out;
};

export function publicWatchActive(room) {
  return room?.watch === 'public' && room.state === 'playing' && SEATS.some(seat => room.seats[seat].connected);
}

export function randomWatchMessage(msg) {
  return {...msg, view: {...msg.view, names: {}}};
}

export function watchWelcome(room, now, watchId = null) {
  if (!isLive(room, now) || !room.m || (room.watch !== 'code' && room.watch !== 'public')) return null;
  if (watchId && (!publicWatchActive(room) || room.watchId !== watchId)) return null;
  const msg = {t: 'welcome', p: P, v: room.v, view: view(room, null, now, true), now, startsIn: startsIn(room.m, now)};
  return watchId ? randomWatchMessage({...msg, watchId}) : room.watch === 'public' ? randomWatchMessage(msg) : msg;
}
const lobbyOut = room => SEATS.map(seat => ({to: seat, msg: {t: 'lobby', lobby: lobbyOf(room)}}));
const fail = (room, seat, code, now) => ({room, out: [
  {to: seat, msg: {t: 'error', code, message: MESSAGES[code] || code, v: room.v}},
  {to: seat, msg: welcome(room, seat, now)}
]});
// leaver: the seat that left gets 'left', the other seat 'friend_left' (added after playtest 2).
const closeRoom = (reason, leaver) => ({room: null, out: [
  ...SEATS.map(seat => ({to: seat, msg: {t: 'closed', reason: leaver && seat !== leaver ? 'friend_left' : reason}})),
  {close: '*', code: 4004, reason}
]});

// ---- queries ----
export function seatOf(room, hash) {
  if (!room || typeof hash !== 'string') return null;
  return SEATS.find(seat => room.seats[seat].hash === hash) || null;
}
// Preserve the untimed Classic first move, but expire a room that never completes an opening ply.
const roomCapApplies = room => room.state !== 'playing' || !room.m.running && classicOpening(room.m);
const expired = (room, now) => roomCapApplies(room) &&
  ((room.expiresAt != null && now >= room.expiresAt) || now >= room.created + TIMES.cap);
export const isLive = (room, now) => !!room && !expired(room, now);
const flagAt = m => m && m.phase !== 'over' && m.running ? m.since + m.clocks[m.running] : null;

export function nextAlarm(room) {
  if (!room) return null;
  const times = Object.values(room.sockets || {});
  for (const seat of SEATS) {
    const r = room.seats[seat];
    if (r.helloBy != null) times.push(r.helloBy);
    if (room.state === 'playing' && r.graceUntil != null) times.push(r.graceUntil);
  }
  if (room.state === 'playing') {
    const f = flagAt(room.m);
    if (f != null) times.push(f);
    if (room.liveAt != null) times.push(room.liveAt);
    if (room.pending) times.push(room.pending.at);
    if (roomCapApplies(room)) times.push(room.created + TIMES.cap);
  } else {
    if (room.expiresAt != null) times.push(room.expiresAt);
    times.push(room.created + TIMES.cap);
  }
  return times.length ? Math.min(...times) : null;
}

// ---- lobby ----
export function createRoom({code, settings, hash, now, nickname = ''}) {
  const room = {
    code, created: now, settings: clone(settings), v: 0, state: 'waiting', expiresAt: now + TIMES.lobby,
    liveAt: null, matches: 0, rematch: {White: false, Black: false}, sockets: {},
    seats: {White: {...blankSeat(), hash, creator: true, nickname}, Black: blankSeat()}, m: null
  };
  return {room, out: []};
}

const touch = (room, now) => { if (room.state === 'waiting' || room.state === 'ready') room.expiresAt = now + TIMES.lobby; };

export function join(input, {hash, now, nickname = ''}) {
  if (!input) return {room: input, out: [], error: 'not_found'};
  const pre = due(input, now);
  let room = pre.room;
  const seat = room && room.state === 'waiting' && room.matches === 0 ? SEATS.find(k => !room.seats[k].hash) : null;
  if (!seat || typeof hash !== 'string' || seatOf(room, hash)) return {room, out: pre.out, error: 'not_found'};
  room.seats[seat] = {...blankSeat(), hash, nickname, helloBy: now + TIMES.joinHello};
  room.state = 'ready';
  touch(room, now);
  return {room, out: [...pre.out, ...lobbyOut(room)], seat, settings: clone(room.settings)};
}

export function opened(input, {sid, now}) {
  const room = clone(input);
  room.sockets[sid] = now + TIMES.hello;
  return {room, out: []};
}

export function unopened(input, {sid}) {
  const room = clone(input);
  delete room.sockets[sid];
  return {room, out: []};
}

export function hello(input, {sid, hash, now, random}) {
  // A hello that arrives wins over its own (not yet processed) 10 s deadline.
  const pre = due(sid != null && input ? unopened(input, {sid}).room : input, now, random);
  const room = pre.room;
  if (!room) return {room, out: pre.out, error: 'not_found'};
  const seat = seatOf(room, hash);
  if (!seat) return {room, out: pre.out, error: 'bad_token'};
  const r = room.seats[seat], other = room.seats[enemy(seat)];
  r.connected = true; r.helloBy = null; r.graceUntil = null;
  if (room.state === 'playing' && other.hash && !other.connected && other.graceUntil == null) other.graceUntil = now + TIMES.grace;
  touch(room, now);
  const out = [...pre.out, {to: seat, msg: welcome(room, seat, now)}, ...lobbyOut(room)];
  const started = tryStart(room, now, random);
  return {room, out: [...out, ...started], seat};
}

export function dropped(input, {seat, now}) {
  const pre = due(input, now);
  const room = pre.room;
  if (!room || !SEATS.includes(seat)) return pre;
  const r = room.seats[seat], other = room.seats[enemy(seat)];
  if (!r.connected) return pre;
  r.connected = false;
  if (room.state === 'playing') {
    if (other.connected) r.graceUntil = now + TIMES.grace;
    else { r.graceUntil = null; other.graceUntil = null; } // both gone: grace pauses
  }
  touch(room, now);
  return {room, out: [...pre.out, ...lobbyOut(room)]};
}

// ---- match start ----
function shuffled(list, random) { // session.js shuffled(): same Fisher-Yates, injectable RNG
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function tryStart(room, now, random) {
  const both = f => SEATS.every(seat => f(room.seats[seat], seat));
  if (!both(r => r.hash && r.connected)) return [];
  if (room.state === 'ready' && both(r => r.ready && r.deck)) return startMatch(room, now, random);
  if (room.state === 'over' && both((r, seat) => room.rematch[seat] && r.deck)) {
    [room.seats.White, room.seats.Black] = [room.seats.Black, room.seats.White]; // D10: colours swap
    return startMatch(room, now, random);
  }
  return [];
}

// Table rules (docs/design/table-rules.md): a Chaos room starts with its world in force (Random is drawn here, before
// the shuffles, as session.js begin() does) and announces it with a 'world' {id, opening: true} event; Unhinged starts
// the engine's slot laws. A room stored before the change with an old preset plays as Standard.
const WORLD_IDS = Object.keys(cards).filter(id => cards[id][0] === 5);
function openingWorld(settings, random) {
  if (settings.preset !== 'Chaos') return null;
  return WORLD_IDS.includes(settings.world) ? settings.world : WORLD_IDS[Math.floor(random() * WORLD_IDS.length)];
}

function startMatch(room, now, random) {
  const {format} = room.settings, std = room.settings.clock === 'move';
  const preset = ['Standard', 'Chaos', 'Unhinged'].includes(room.settings.preset) ? room.settings.preset : 'Standard';
  const opening = openingWorld({...room.settings, preset}, random);
  const m = {
    s: newGame({mode: opening, table: preset === 'Unhinged' ? 'unhinged' : null}), hands: {White: [], Black: []}, decks: {White: [], Black: []},
    clocks: {White: 0, Black: 0}, scores: {White: 0, Black: 0}, result: '', lastMove: null, history: [],
    used: {White: [], Black: []}, playedOnly: true, fresh: {White: false, Black: false}, fight: null, drawOffer: null, positions: {},
    format, preset, phase: 'play', running: null, since: now,
    clock: std ? 'move' : 'game', moveSec: std ? room.settings.moveSec : null, deckSize: std ? room.settings.deckSize : null
  };
  for (const seat of SEATS) { // White shuffle, then Black shuffle: session.js begin() order
    m.decks[seat] = shuffled(room.seats[seat].deck, random);
    m.clocks[seat] = std ? m.moveSec * 1000 : formats[format][0] * 1000;
  }
  countPosition(m.positions, m);
  m.running = std ? activeSeat(m) : null;
  if (std) m.since = now + TIMES.settle;
  room.m = m;
  room.state = 'playing'; room.expiresAt = null; room.liveAt = now + TIMES.live;
  room.v++; room.matches++;
  room.rematch = {White: false, Black: false};
  for (const seat of SEATS) Object.assign(room.seats[seat], {ready: false, deck: null, graceUntil: null});
  const events = [{name: 'start', detail: {format, preset, online: true}}];
  if (opening) events.push({name: 'world', detail: {id: opening, opening: true}});
  return updates(room, events, now);
}

// ---- clocks and results ----
// Charge elapsed time to the running seat. Returns true if its flag fell.
function charge(m, now) {
  if (!m || m.phase === 'over' || !m.running) return false;
  const r = m.running;
  m.clocks[r] = Math.max(0, m.clocks[r] - Math.max(0, now - m.since));
  m.since = Math.max(m.since, now);
  return m.clocks[r] <= 0;
}

function finish(room, result, now) {
  const m = room.m;
  m.result = result; m.phase = 'over'; m.fight = null; m.drawOffer = null; m.running = null; m.since = now;
  room.state = 'over'; room.expiresAt = now + TIMES.over; room.liveAt = null;
  for (const seat of SEATS) Object.assign(room.seats[seat], {graceUntil: null, ready: false});
  room.rematch = {White: false, Black: false};
  return {name: 'over', detail: {result}};
}

// Older rooms mixed Pickpocket discards into the played pile. The move log records the play
// but cannot identify every discarded copy or each earlier return. Clear only affected piles.
function migrateUsed(room) {
  const m = room.m;
  if (!m || m.playedOnly) return;
  m.playedOnly = true;
  const used = usedOf(m);
  const affected = SEATS.filter(seat => used[seat].length &&
    (!m.history || m.history.some(move => move.card === 'pickpocket' && move.seat !== seat)));
  if (!affected.length) return;
  for (const seat of affected) used[seat] = [];
  m.positions = {};
  countPosition(m.positions, m);
  if (room.pending) {
    room.pending.repeated = false;
    if (affected.includes(room.pending.next)) room.pending.cards = room.pending.cards.filter(card => card !== 'found');
  }
}

// Time-driven changes, in the order they fell due. Returns {room, out}; room may be null.
function due(input, now, random) {
  if (!input) return {room: input, out: []};
  const room = clone(input);
  const out = [];
  migrateUsed(room);
  if (room.state !== 'playing' && SEATS.some(seat => room.seats[seat].deck)) {
    const decks = makeDecks(room.settings);
    let changed = false;
    for (const seat of SEATS) {
      const player = room.seats[seat];
      if (!player.deck || (player.deck.length === decks.size() && decks.valid(player.deck))) continue;
      player.deck = null;
      player.ready = false;
      room.rematch[seat] = false;
      changed = true;
    }
    if (changed) out.push(...lobbyOut(room));
  }
  if (room.state === 'playing' && !room.m.positions) {
    const m = room.m;
    // Older rooms have no private snapshots for past plies. Seed from the current board.
    m.positions = {};
    countPosition(m.positions, m);
    if (classicOpening(m)) {
      m.running = null;
      for (const seat of SEATS) m.clocks[seat] = formats[m.format][0] * 1000;
    }
  }
  for (const [sid, t] of Object.entries(room.sockets)) {
    if (now >= t) { delete room.sockets[sid]; out.push({closeSid: sid, code: 4003, reason: 'hello'}); }
  }
  for (const seat of SEATS) {
    const r = room.seats[seat];
    if (r.helloBy != null && now >= r.helloBy && !r.connected) { // joiner never said hello: free the seat
      room.seats[seat] = blankSeat();
      if (room.state === 'ready') room.state = 'waiting';
      touch(room, now);
      out.push(...lobbyOut(room));
    }
  }
  // Standard timeouts play on at each flag time, so several can fall due in one call (both seats away).
  for (let n = 0; n < AUTO_MAX && room.state === 'playing' && !room.pending; n++) { // a pending end check resolves first
    const m = room.m, f = flagAt(m);
    const graced = SEATS.filter(seat => room.seats[seat].graceUntil != null && !room.seats[seat].connected)
      .sort((a, b) => room.seats[a].graceUntil - room.seats[b].graceUntil)[0];
    const g = graced ? room.seats[graced].graceUntil : null;
    const flag = f != null && now >= f && (g == null || f <= g);
    if (flag && m.clock === 'move') {
      if (typeof random !== 'function') break; // left to the alarm (nextAlarm is already past)
      const before = room.v;
      out.push(...autoPlay(room, f, random));
      if (room.v !== before) continue;
    }
    if (flag) {
      const loser = m.running;
      charge(m, now);
      room.v++;
      out.push(...updates(room, [finish(room, `${enemy(loser)} seat wins \u00b7 time`, now)], now));
    } else if (g != null && now >= g) {
      charge(m, now);
      room.v++;
      out.push(...updates(room, [finish(room, `${enemy(graced)} seat wins \u00b7 abandoned`, now)], now));
    } else if (room.liveAt != null && now >= room.liveAt) room.liveAt = now + TIMES.live;
    break;
  }
  if (expired(room, now)) {
    const c = closeRoom(room.m && room.m.result.endsWith('\u00b7 abandoned') ? 'abandoned' : 'expired');
    return {room: null, out: [...out, ...c.out]};
  }
  return {room, out};
}

// Standard: the running seat's budget ran out at `at`; play for it (see "Time control" above).
// Returns the updates; room.v is unchanged only if nothing could be played (then the caller ends on time).
function autoPlay(room, at, random) {
  const m = room.m;
  charge(m, at);
  if (m.phase === 'duel' && m.fight) {
    return pick(room, m.fight.chooser, {t: 'duel', v: room.v, pick: Math.floor(random() * 3)}, at, random, CHUNK).out;
  }
  const seat = activeSeat(m);
  const action = randomAction(m.s, random, m.hands[seat].filter(id => playable(id, m, seat)));
  if (!action) return [];
  m.auto = true;
  const r = play(room, seat, {...action, v: room.v}, at, random, CHUNK);
  delete m.auto;
  return r.out;
}

export function alarm(input, {now, random, chunk: size = CHUNK}) {
  if (!input || !input.pending) return due(input, now, random);
  const room = clone(input);
  migrateUsed(room);
  const p = room.pending, chunk = chunkOf(size), n = pendingBatch(room, chunk);
  const verdict = ending(room.m.s, p.cards.slice(0, n), false);
  p.cards = p.cards.slice(n);
  let r = {room, out: []};
  if (!verdict) r = resolve(room, true, now, random, chunk);
  else if (!p.cards.length) r = resolve(room, false, now, random, chunk);
  else p.at = now;
  const after = due(r.room, now, random);
  return {room: after.room, out: [...r.out, ...after.out]};
}

// Ends a pending end check. An escape lets a third occurrence end the match. With no escape the
// stored verdict applies. Any result uses the clocks as of commit. Deferred intents then run in order, each
// at its own arrival time when the game went on (so a resign before a flag still beats it), at
// `now` after a result (which unchunked fell at commit, before all of them). A refusal is answered as of now.
function resolve(input, escaped, now, random, chunk) {
  let room = input;
  const p = room.pending, m = room.m;
  delete room.pending;
  const out = [];
  let result = p.result;
  if (escaped) result = p.repeated ? REPETITION_DRAW : '';
  if (result) {
    m.clocks = p.clocks;
    room.v++;
    out.push(...updates(room, [finish(room, result, now)], now));
  } else m.fresh[p.next] = false; // session.js reveal(), with no curtain online
  let at = result ? now : -Infinity;
  const match = room.matches;
  for (const d of p.deferred) {
    // The queue belongs to the old match. A rematch can change who owns each seat.
    if (!room || room.matches !== match) break;
    at = Math.max(at, d.at);
    const r = intent(room, {seat: d.seat, msg: d.msg, now: at, random, chunk});
    room = r.room;
    for (const o of r.out) out.push(room && o.msg && o.msg.t === 'welcome' ? {to: o.to, msg: welcome(room, o.to, now)} : o);
  }
  return {room, out};
}

// ---- intents ----
export function intent(input, {seat, msg, now, random, chunk: size = CHUNK}) {
  const chunk = chunkOf(size);
  const pre = due(input, now, random);
  const room = pre.room;
  if (!room) return pre;
  const wasPlaying = input.state === 'playing';
  if (wasPlaying && room.state !== 'playing') return pre; // the flag fell (or grace ran out) first
  if (!SEATS.includes(seat) || !msg || typeof msg !== 'object') return {room, out: pre.out};
  if (room.pending) {
    // An accepted action proves an escape. Other intents wait behind the end check.
    if (!PLAY_ACTIONS.has(msg.t) || actionError(room, seat, msg)) {
      if (room.pending.deferred.filter(d => d.seat === seat).length >= DEFER_MAX) {
        const f = fail(room, seat, 'bad_request', now);
        return {room: f.room, out: [...pre.out, ...f.out]};
      }
      room.pending.deferred.push({seat, msg: clone(msg), at: now});
      return {room, out: pre.out};
    }
    const r = resolve(room, true, now, random, chunk);
    if (!r.room) return {room: r.room, out: [...pre.out, ...r.out]};
    const again = intent(r.room, {seat, msg, now, random, chunk});
    return {room: again.room, out: [...pre.out, ...r.out, ...again.out]};
  }
  if (room.state === 'playing') charge(room.m, now);
  const res = handle(room, seat, msg, now, random, chunk);
  return {room: res.room, out: [...pre.out, ...res.out]};
}

function handle(room, seat, msg, now, random, chunk) {
  switch (msg.t) {
    case 'randomOpponents': {
      if (room.matches !== 0 || !room.seats[seat].creator || typeof msg.allow !== 'boolean') return fail(room, seat, 'bad_request', now);
      room.randomOpponents = msg.allow;
      return {room, out: lobbyOut(room)};
    }
    case 'watchVisibility': {
      if (room.state === 'playing' || !room.seats[seat].creator || !WATCH_VISIBILITIES.includes(msg.visibility)) return fail(room, seat, 'bad_request', now);
      const changed = room.watch !== msg.visibility;
      room.watch = msg.visibility;
      return {room, out: [...lobbyOut(room), ...(changed ? [{closeWatchers:true}] : [])]};
    }
    case 'ready': return ready(room, seat, msg.deck, now, random);
    case 'move': case 'cast': case 'merge': return play(room, seat, msg, now, random, chunk);
    case 'duel': return pick(room, seat, msg, now, random, chunk);
    case 'offerDraw': case 'respondDraw': return drawIntent(room, seat, msg, now);
    case 'resign': return resign(room, seat, now);
    case 'leave': return leave(room, seat, now);
    default: return fail(room, seat, 'bad_request', now);
  }
}

function ready(room, seat, deck, now, random) {
  if (room.state === 'playing' || room.state === 'waiting' && !room.seats[seat].hash) return fail(room, seat, 'bad_request', now);
  const d = makeDecks(room.settings);
  if (!Array.isArray(deck) || deck.length !== d.size() || !deck.every(id => typeof id === 'string' && Object.hasOwn(cards, id)) || !d.valid(deck)) {
    return fail(room, seat, 'bad_deck', now);
  }
  room.seats[seat].deck = deck.slice();
  if (room.state === 'over') room.rematch[seat] = true;
  else room.seats[seat].ready = true;
  touch(room, now);
  return {room, out: [...lobbyOut(room), ...tryStart(room, now, random)]};
}

// The rejection code for an action intent, or null when it would be accepted.
function actionError(room, seat, msg) {
  if (room.state !== 'playing') return 'bad_request';
  if (msg.v !== room.v) return 'stale';
  const m = room.m, s = m.s;
  if (m.phase !== 'play' || seat !== activeSeat(m)) return 'not_your_turn';
  if (!inBoard(msg.from) || !inBoard(msg.to)) return 'bad_request';
  return actionLegal(s, msg, m.hands[seat], usedOf(m)[seat]) ? null : 'illegal';
}

function play(room, seat, msg, now, random, chunk) {
  const err = actionError(room, seat, msg);
  if (err) return fail(room, seat, err, now);
  const m = room.m, s = m.s;
  const {from, to} = msg, card = msg.card == null ? null : msg.card, promo = msg.promo == null ? null : msg.promo;
  const at = msg.place == null ? null : msg.place;
  room.v++;
  const outcome = oblivionOutcome(s, msg, random);
  // session.js attempt(): a capture opens a duel when duelOpens (D6); the attacker's clock keeps running.
  if (!outcome && msg.t === 'move' && duelOpens(s, from, to, card || undefined, at == null ? undefined : at)) {
    const army = s.turn;
    m.phase = 'duel';
    const privacy = sniperSecrets(s, s, msg, []);
    m.fight = {
      from, to, promo, place: at, card, army, attacker: seat,
      ...(privacy && {privacy}),
      defender: controller(s, enemy(army)), chooser: seat, round: 1,
      ...duelStart(s, from, to), choices: [], last: null, hit: null, end: null
    };
    if (m.clock === 'move') { m.clocks[seat] = m.moveSec * 1000; m.since = now; } // Standard: a fresh budget for the pick
    return {room, out: updates(room, [{name: 'duel', detail: duelDetail(m.fight, 'choose')}], now)};
  }
  return {room, out: commit(room, msg, outcome, now, random, [], chunk)};
}

function duelDetail(f, stage, extra) {
  return {stage, seat: f.chooser, attacker: f.attacker, defender: f.defender, army: f.army,
    from: f.from, to: f.to, ...(f.privacy && {privacy: f.privacy}), h: f.h.slice(), max: (f.max || f.h).slice(), round: f.round, last: f.last && f.last.slice(),
    hit: f.hit ? f.hit.slice() : null, end: f.end || null, ...extra};
}

// Standard: each duel pick gets a fresh budget; the defender's own next budget waits in fight.keep.
function budget(m, f) {
  if (m.clock !== 'move') return;
  if (f.chooser === f.defender && f.keep == null) f.keep = m.clocks[f.defender];
  m.clocks[f.chooser] = m.moveSec * 1000;
}

// session.js duelChoose(). Picks get no settle allowance: the next chooser's clock starts now.
function pick(room, seat, msg, now, random, chunk) {
  if (room.state !== 'playing') return fail(room, seat, 'bad_request', now);
  if (msg.v !== room.v) return fail(room, seat, 'stale', now);
  const m = room.m, f = m.fight, n = msg.pick;
  if (m.phase !== 'duel' || !f || seat !== f.chooser) return fail(room, seat, 'not_your_turn', now);
  if (![0, 1, 2].includes(n)) return fail(room, seat, 'bad_request', now);
  room.v++;
  f.choices.push(n);
  if (f.choices.length === 1) {
    f.chooser = f.defender;
    budget(m, f);
    m.running = classicOpening(m) ? null : f.chooser; m.since = now;
    return {room, out: updates(room, [{name: 'duel', detail: duelDetail(f, 'sealed')}], now)};
  }
  const [a, b] = f.choices, round = duelRound(f, a, b);
  f.h = round.h; f.choices = []; f.last = [a, b]; f.hit = round.hit; f.end = round.end;
  if (round.outcome) {
    const outcome = round.outcome;
    const event = {name: 'duel', detail: duelDetail(f, 'done', {outcome, seat: null})};
    m.fight = null;
    if (f.keep != null) m.clocks[f.defender] = f.keep; // Standard: the defender's own next budget
    return {room, out: commit(room, {...f, t: 'move'}, outcome, now, random, [event], chunk)};
  }
  f.round++; f.chooser = f.attacker;
  budget(m, f);
  m.running = classicOpening(m) ? null : f.chooser; m.since = now;
  return {room, out: updates(room, [{name: 'duel', detail: duelDetail(f, 'round')}], now)};
}

// session.js commit() + settle(). room.v is already bumped.
function commit(room, action, outcome, now, random, lead = [], chunk = CHUNK) {
  const m = room.m;
  const s0 = m.s, s = resolveAction(s0, action, {outcome, random});
  const record = actionRecord(s0, s, action, outcome), {army, seat, card} = record;
  m.s = s;
  const {gain, scorer} = actionScore(s0, s, action, outcome);
  if (scorer) m.scores[scorer] += gain;
  if (card) { m.hands[seat].splice(m.hands[seat].indexOf(card), 1); usedOf(m)[seat].push(card); }
  const effects = applyEffects(m, seat, s.lastMove.effects, random);
  // Standard refills the mover's next budget (plus a banked Pocket Watch); Classic adds increment and the bonus.
  m.clocks[seat] = m.clock === 'move' ? m.moveSec * 1000 + s.lastMove.clockBonusMs
    : m.clocks[seat] + formats[m.format][1] * 1000 + s.lastMove.clockBonusMs;
  const timeout = !!m.auto;
  delete m.auto;
  const dealt = m.decks[seat].length > 0;
  const drawn = draw(m.decks[seat], m.hands[seat]);
  // docs/design/chaos-activation.md: one world die per turn, after the draw, rolled here (public).
  const roll = rollWorlds(s, m.hands[seat], random);
  m.fresh[seat] = dealt;
  if (m.drawOffer && m.drawOffer.from !== seat) m.drawOffer = null;
  const repeated = countPosition(m.positions, m) >= 3;
  const next = activeSeat(m);
  // End check, chunked (see "End check" above): the first CHUNK distinct playable cards now.
  const hand = [...new Set(m.hands[next].filter(id => playable(id, m, next)))];
  const n = s.mode === 'chaos' ? 0 : endBatch(hand, chunk, true);
  const verdict = ending(s, hand.slice(0, n));
  const left = MATE.test(verdict) ? hand.slice(n) : [];
  // Name the winning seat; a Treaty on the mating ply credits the seat that moved.
  const named = verdict.replace(/^(White|Black) wins/, (_, w) => `${w === army ? seat : enemy(seat)} seat wins (${w} army)`);
  m.result = left.length ? '' : named || (repeated ? REPETITION_DRAW : '');
  m.fight = null;
  const world = card && cards[card][0] === 5 ? card : null, replaced = world ? s0.mode || null : null;
  // A room from before history has only its previous committed move available.
  const history = m.history || (m.history = m.lastMove ? [publicMove(m.lastMove, 1)] : []);
  const privacy = sniperSecrets(s0, s, s.lastMove.outcome === 'refused' ? {...action, card: null} : action, effects);
  m.lastMove = {...record, gain, scorer, ...(privacy && {privacy}),
    world, replaced, dealt, roll, bonusMs: s.lastMove.clockBonusMs, effects, timeout};
  const move = publicMove(m.lastMove, history.length + 1);
  history.push(move.bomb && privacy ? {...move, privacy} : move);
  const events = [...lead, {name: 'move', detail: {...move, gain}}, ...effects.map(detail => ({name: 'effect', detail}))];
  if (world) events.push({name: 'world', detail: {id: world, replaced}});
  if (dealt || roll) events.push({name: 'draw', detail: {seat, id: drawn, roll}});
  if (m.result) {
    events.push(finish(room, m.result, now));
    return updates(room, events, now);
  }
  m.phase = 'play';
  m.running = next;
  m.since = now + (card ? TIMES.settleCard : TIMES.settle);
  if (left.length) room.pending = {cards: left, result: named, repeated, next, at: now, clocks: clone(m.clocks), deferred: []};
  const out = updates(room, events, now);
  // session.js reveal(), with no curtain online; a pending check clears it only if the game goes on.
  if (!room.pending) m.fresh[next] = false;
  return out;
}

function drawIntent(room, seat, msg, now) {
  const m = room.m;
  if (room.state !== 'playing' || m.phase !== 'play') return {room, out: []};
  if (msg.t === 'offerDraw') {
    if (m.drawOffer || msg.v !== room.v) return {room, out: []};
    room.drawSequence = (room.drawSequence || 0) + 1;
    m.drawOffer = {from: seat, id: room.drawSequence};
  } else {
    if (!m.drawOffer || m.drawOffer.id !== msg.id || m.drawOffer.from === seat || typeof msg.accept !== 'boolean') return {room, out: []};
    m.drawOffer = null;
    if (msg.accept) {
      room.v++;
      return {room, out: updates(room, [finish(room, AGREEMENT_DRAW, now)], now)};
    }
  }
  return {room, out: updates(room, [{name: 'draw-offer', detail: m.drawOffer}], now)};
}

function resign(room, seat, now) {
  if (room.state !== 'playing') return fail(room, seat, 'bad_request', now);
  room.v++;
  return {room, out: updates(room, [finish(room, `${enemy(seat)} seat wins \u00b7 resignation`, now)], now)};
}

function leave(room, seat, now) {
  if (room.state === 'playing') return resign(room, seat, now);
  if (room.state === 'over' || room.seats[seat].creator) return closeRoom('left', seat);
  room.seats[seat] = blankSeat();
  room.state = 'waiting';
  touch(room, now);
  return {room, out: [{close: seat, code: 1000, reason: 'left'}, ...lobbyOut(room)]};
}

// ---- test hooks (TEST_HOOKS=1 only; the DO gates them) ----
export function debugShift(input, ms) {
  const room = clone(input);
  const back = t => t == null ? t : t - ms;
  room.created = back(room.created); room.expiresAt = back(room.expiresAt); room.liveAt = back(room.liveAt);
  for (const sid of Object.keys(room.sockets)) room.sockets[sid] = back(room.sockets[sid]);
  for (const seat of SEATS) {
    const r = room.seats[seat];
    r.graceUntil = back(r.graceUntil); r.helloBy = back(r.helloBy);
  }
  if (room.m) room.m.since = back(room.m.since);
  if (room.pending) room.pending.at = back(room.pending.at);
  return {room, out: []};
}

export function debugClocks(input, {clocks, now}) {
  const room = clone(input);
  const m = room.m;
  if (m) {
    m.clocks = {White: clocks.White, Black: clocks.Black};
    if (m.running) m.since = now;
  }
  return {room, out: []};
}

// Loads a board and Pandemonium laws into a live match (CPU measurement of the worst case under laws).
// board = {b: 64 piece letters or '', turn, laws}; the seat to move then plays on from there.
export function debugBoard(input, {board, now}) {
  const room = clone(input), m = room.m;
  if (m && m.phase === 'play') {
    m.s = {...m.s, b: board.b.slice(), turn: board.turn, rights: '', ep: -1, mode: 'chaos', laws: board.laws.slice(), woken: [], loanMask: 0, swapped: false, status: undefined, splitId: undefined};
    m.positions = {};
    countPosition(m.positions, m);
    m.running = controller(m.s, m.s.turn); m.since = now;
  }
  return {room, out: []};
}

export {clockLeft};
