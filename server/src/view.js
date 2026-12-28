// Seat and spectator views and event redaction (docs/design/online.md section 1). This module is the only
// way game state leaves the room: match.js builds every outgoing `update`/`welcome` through it.
//
// Exports
//   clockLeft(m, seat, now)  ms left for `seat` as of `now` (the running seat is charged up to now)
//   startsIn(m, now)         ms until the running clock starts counting (settle allowance), 0..480
//   view(room, seat, now, includeHistory)    redacted view, or null before a match. Pass seat=null
//     for a spectator projection, which omits both players' private card information.
//     {s, hand, handCount, deckCount, used, fresh, clocks, running, scores, result, lastMove, format,
//      names, preset, clock, moveSec, deckSize, world, phase, fight}  (clock 'move' = Standard, docs/design/time-control.md;
//      in Standard `clocks` are per-move budgets: the running seat's time left, the other seat's next budget)
//     - s: the recipient's board, with Sniper and Snare visibility applied; hand: only the recipient's ids.
//       Deck orders stay private; used: both seats' spent cards (public, design 3.5).
//     - fight: public fields and sealed-pick state, with concealed coordinates removed.
//     - history: included on welcome. Clients append each committed move from live updates.
//   redact(events, seat)     events for `seat`: concealed move, duel and effect coordinates removed;
//                            draw unchanged for its owner and with id: null for the other seat;
//                            effect (M3 stage 2) unchanged, except a draw effect for the other seat: a drawn
//                            card's id becomes null with hidden: true (an empty-deck draw stays id null, no flag);
//                            lastMove.effects in the view is redacted the same way;
//                            every other name (arm, select, promote, reveal, clock, handoff) dropped.
//   lobby(room)              the public lobby object of section 2.
// Pure functions: no I/O, no clock reads, inputs are never mutated.

import {publicMove, sniperView, sniperMoveView, sniperFightView, effectSquares} from './gen/engine.js';
export {publicMove};

const SEATS = ['White', 'Black'];
const PUBLIC = new Set(['start', 'move', 'world', 'duel', 'over', 'draw-offer']);
const copy = x => x == null ? x : JSON.parse(JSON.stringify(x));
// An effect result for `seat`: only the drawing seat learns which card an extra draw gave. `hidden` tells the
// other seat a card was drawn, so it is not mistaken for an empty deck (id null, no flag).
const hideEffect = (e, seat) => e && e.kind === 'draw' && e.seat !== seat ? (e.id == null ? {...e, id: null} : {...e, id: null, hidden: true}) : e;
// Snare (cards v2 2.5): a snare's square reaches only the seat that hid it. secret() is true for an effect the other seat
// must not get: the placement (seat = who hid it; raw engine effects carry no seat, so `mover` stands in) and a snare
// that held (by = the snare's seat). A sprung or cleared snare is public.
const secret = (e, seat, mover) => !!e && (e.kind === 'trap' && (seat === null || (e.seat || mover) !== seat) || e.kind === 'spring' && e.result === 'held' && (seat === null || e.by !== seat));
function stateFor(s, seat, privacy) {
  const out = copy(sniperView(s, seat));
  if (out.lastMove) out.lastMove = sniperMoveView(out.lastMove, seat, privacy);
  if (Array.isArray(out.status)) out.status = out.status.filter(x => x.kind !== 'trap' || (seat !== null && x.seat === seat));
  if (out.lastMove && Array.isArray(out.lastMove.effects)) out.lastMove.effects = out.lastMove.effects.filter(e => seat === null ? spectatorEffect(e) : !secret(e, seat, out.lastMove.mover));
  if (seat === null) delete out.woken;
  return out;
}
function lastMoveFor(lm, seat) {
  const out = copy(lm);
  if (out && Array.isArray(out.effects)) out.effects = out.effects.filter(e => !secret(e, seat)).map(e => hideEffect(e, seat));
  return out;
}

const spectatorEffect = e => !secret(e, null) && !['draw', 'discard', 'return'].includes(e.kind);

function spectatorLastMove(lm) {
  if (!lm) return null;
  const {gain, scorer, world, replaced, bonusMs, timeout, effects} = lm;
  return {...publicMove(lm), gain, scorer, world, replaced, bonusMs, timeout, effects: copy((effects || []).filter(spectatorEffect))};
}

export function clockLeft(m, seat, now) {
  const ms = m.clocks[seat];
  if (m.running !== seat) return ms;
  return Math.max(0, ms - Math.max(0, now - m.since));
}

export function startsIn(m, now) {
  if (!m || !m.running) return 0;
  return Math.max(0, m.since - now);
}

export function view(room, seat, now, includeHistory = false) {
  const m = room && room.m;
  if (!m) return null;
  let fight = null;
  if (m.fight) {
    const {choices, ...rest} = sniperFightView(m.fight, seat);
    if (seat === null) {
      const {attacker, defender, army, from, to, h, max, round, chooser, last, hit, end, hidden} = rest;
      fight = {...copy({attacker, defender, army, from, to, h, max, round, chooser, last, hit, end, hidden}), sealed: choices.length === 1};
    } else fight = {...copy(rest), sealed: choices.length === 1};
    if (seat !== null && fight.card === 'snare' && fight.attacker !== seat) fight.place = null; // a duel before the snare is hidden
  }
  return {
    s: stateFor(m.s, seat, m.lastMove?.privacy),
    ...(seat === null ? {} : {
      hand: m.hands[seat].slice(),
      handCount: {White: m.hands.White.length, Black: m.hands.Black.length},
      deckCount: {White: m.decks.White.length, Black: m.decks.Black.length},
      used: copy(m.used || {White: [], Black: []}),
      fresh: !!m.fresh[seat]
    }),
    clocks: {White: clockLeft(m, 'White', now), Black: clockLeft(m, 'Black', now)},
    running: m.running || null,
    drawOffer: seat !== null && m.drawOffer ? {...m.drawOffer} : null,
    scores: {...m.scores},
    result: m.result,
    lastMove: seat === null ? spectatorLastMove(sniperMoveView(m.lastMove, seat)) : lastMoveFor(sniperMoveView(m.lastMove, seat), seat),
    ...(includeHistory ? {history: copy((m.history || (m.lastMove ? [{...publicMove(m.lastMove, 1), privacy: m.lastMove.privacy}] : [])).map(move => sniperMoveView(move, seat)))} : {}),
    names: Object.fromEntries(SEATS.map(k => [k, room.seats[k].nickname || ''])),
    format: m.format,
    preset: m.preset,
    clock: m.clock || 'game',
    moveSec: m.moveSec || null,
    deckSize: m.deckSize || null,
    world: room.settings.world || null, // the room's choice ('random' or an id); the world in force is s.mode
    phase: m.phase,
    fight
  };
}

export function redact(events, seat, privacy) {
  const out = [];
  for (const e of events || []) {
    if (seat === null && (e.name === 'draw' || e.name === 'draw-offer' ||
      (e.name === 'effect' && !spectatorEffect(e.detail)))) continue;
    if (e.name === 'move') out.push({name: e.name, detail: copy(sniperMoveView(e.detail, seat, privacy))});
    else if (e.name === 'duel') out.push({name: e.name, detail: copy(sniperFightView(e.detail, seat))});
    else if (PUBLIC.has(e.name)) out.push({name: e.name, detail: copy(e.detail)});
    else if (e.name === 'draw') {
      const detail = copy(e.detail);
      if (detail.seat !== seat) detail.id = null;
      out.push({name: 'draw', detail});
    } else if (e.name === 'effect') { if (!secret(e.detail, seat) && !effectSquares(e.detail).some(at => privacy?.[seat]?.includes(at))) out.push({name: 'effect', detail: hideEffect(copy(e.detail), seat)}); }
  }
  return out;
}

export function lobby(room) {
  const seats = {};
  for (const seat of SEATS) {
    const r = room.seats[seat];
    seats[seat] = {taken: !!r.hash, connected: !!r.connected, ready: !!r.ready, graceUntil: r.graceUntil ?? null, nickname: r.nickname || ''};
  }
  return {state: room.state, seats, host: SEATS.find(seat => room.seats[seat].creator), watch: room.watch || 'off',
    randomOpponents: room.matches === 0 ? room.randomOpponents === true : null, expiresAt: room.expiresAt ?? null, rematch: {...room.rematch}};
}
