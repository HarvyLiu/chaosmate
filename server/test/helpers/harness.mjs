// Shared test helpers: RNGs, deck building, a room driver over match.js and a session.js driver
// in node:vm. Test-only; no production code imports this.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import * as M from '../../src/match.js';
import {cards, legal, controller, side, makeDecks} from '../../src/gen/engine.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const read = rel => readFileSync(join(root, rel), 'utf8');
export const json = x => JSON.parse(JSON.stringify(x));
export const T0 = 1_700_000_000_000;
export const SETTINGS = {format: 'Rapid', preset: 'Standard'};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Identity shuffles (j = i) for the first `skip` calls, then `queue` in order (Chaos dice), then throws.
export const KEEP = 0.9999999;
export function scripted(skip, queue = []) {
  let n = 0, q = 0;
  return () => {
    if (n++ < skip) return KEEP;
    if (q < queue.length) return queue[q++];
    throw new Error('scripted RNG exhausted');
  };
}
export const die = k => (k - 1 + 0.5) / 6; // random() value that rolls k on the Chaos die

// A valid full deck whose draw order under identity shuffles starts with `top`.
// Padding avoids Chaos cards so it never consumes RNG.
export function deckFor(settings, top = []) {
  const d = makeDecks(settings);
  const list = top.slice();
  for (let pass = 0; pass < 2 && list.length < d.size(); pass++) {
    for (const id of Object.keys(cards)) {
      if (list.length >= d.size()) break;
      if (cards[id][0] === 5) continue;
      if (!d.reason(list, id)) list.push(id);
    }
  }
  if (list.length !== d.size() || !d.valid(list)) throw new Error('cannot build deck for ' + top.join(','));
  return list.reverse(); // draw() pops from the end
}

export const TOKENS = {White: 'hash-white', Black: 'hash-black'};

// Room through the public API: create, join, both hello, both ready. Returns {room, outs, now}.
export function startedRoom({settings = SETTINGS, decks, random, now = T0} = {}) {
  const outs = [];
  const step = r => { outs.push(...r.out); return r.room; };
  let room = step(M.createRoom({code: 'KXRT', settings, hash: TOKENS.White, now}));
  const j = M.join(room, {hash: TOKENS.Black, now});
  room = step(j);
  room = step(M.hello(room, {sid: 'w1', hash: TOKENS.White, now, random}));
  room = step(M.hello(room, {sid: 'b1', hash: TOKENS.Black, now, random}));
  room = step(M.intent(room, {seat: 'White', msg: {t: 'ready', deck: decks.White}, now, random}));
  room = step(M.intent(room, {seat: 'Black', msg: {t: 'ready', deck: decks.Black}, now, random}));
  return {room, outs, now};
}

// Runs alarms until no end check is pending (match.js "End check"): {room, out, alarms}.
export function drain(room, {now, random, chunk} = {}) {
  const out = [];
  let alarms = 0;
  while (room && room.pending) {
    if (++alarms > 64) throw new Error('end check never resolved');
    const r = M.alarm(room, {now, random, chunk});
    room = r.room;
    out.push(...r.out);
  }
  return {room, out, alarms};
}

export const errorsIn = out => out.filter(o => o.msg && o.msg.t === 'error').map(o => o.msg.code);
export const msgsTo = (out, seat, t) => out.filter(o => o.to === seat && o.msg && (!t || o.msg.t === t)).map(o => o.msg);

// The unredacted event list of one update round: draw ids come from the owner's copy.
export function eventsOf(out) {
  const w = msgsTo(out, 'White', 'update'), b = msgsTo(out, 'Black', 'update');
  const all = [];
  // A snare placement or a held snare (cards v2 stage 3) reaches one seat only, so the two lists are merged, not zipped.
  const secret = e => e.name === 'effect' && (e.detail.kind === 'trap' || e.detail.kind === 'spring' && e.detail.result === 'held');
  for (let k = 0; k < w.length; k++) {
    const we = w[k].events, be = b[k].events;
    for (let i = 0, j = 0; i < we.length || j < be.length;) {
      const e = we[i], f = be[j];
      if (e && f && !secret(e) && !secret(f)) {
        all.push((e.name === 'draw' || e.name === 'effect' && e.detail.kind === 'draw') && e.detail.seat === 'Black' ? f : e); i++; j++;
      } else if (e && secret(e)) { all.push(e); i++; } else { all.push(f); j++; }
    }
  }
  return all;
}

export function loadSession({settings = SETTINGS, decks}) {
  const events = [];
  const CM = {
    bus: {emit(name, detail) { events.push({name, detail: detail === undefined ? undefined : json(detail)}); }},
    settings: {...settings},
    decks: {ready: () => true, get: seat => decks[seat].slice()}
  };
  const ctx = vm.createContext({CM});
  vm.runInContext(read('game.js'), ctx, {filename: 'game.js'});
  vm.runInContext(read('app/core/session.js'), ctx, {filename: 'session.js'});
  CM.session.duelMode('picks'); // parity with the server: local duels as secret picks (section 6.4 live mode is client-only)
  return {CM, S: CM.session, match: CM.match, events};
}

// All moves for the side to move with each playable card of the active seat's hand.
export function moveList(s, hand, isPlayable) {
  const list = [];
  for (const card of [null, ...new Set(hand.filter(isPlayable))]) {
    for (let i = 0; i < 64; i++) {
      if (side(s.b[i]) !== s.turn) continue;
      for (const j of legal(s, i, card || undefined)) list.push({from: i, to: j, card});
    }
  }
  return list;
}
export const promoting = (s, from, to) => s.b[from].toLowerCase() === 'p' && (to < 8 || to > 55);
export {controller, cards};
