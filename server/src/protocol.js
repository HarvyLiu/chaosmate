// Message protocol v1 (design section 2): constants, strict frame schema, settings and deck checks,
// and the per-socket frame token bucket. Pure module: no mutable module-level state.
import {cards, formats, makeDecks, CLOCKS, MOVE_SECS, DECK_SIZES} from './gen/engine.js';
import {TOKEN_RE} from './codes.js';

export const P = 1;

export const ERR = Object.freeze({
  bad_request: 'bad_request', protocol: 'protocol', bad_settings: 'bad_settings', bad_code: 'bad_code', bad_nickname: 'bad_nickname',
  not_found: 'not_found', rate_limited: 'rate_limited', bad_token: 'bad_token',
  not_your_turn: 'not_your_turn', illegal: 'illegal', stale: 'stale', bad_deck: 'bad_deck', server: 'server',
  outdated: 'outdated'
});

export const CLOSE = Object.freeze({
  replaced: 4000, protocol: 4001, hello: 4003, gone: 4004, rate_limited: 4008, too_big: 1009
});

export const CLOSED_REASONS = Object.freeze(['expired', 'abandoned', 'left', 'friend_left']);

// WebSocket subprotocols (design sections 2 and 3.3): the client offers ['cm1', 'tok.<seat token>'] and
// every 101 answers 'cm1' (browsers fail a handshake that offered protocols and got none back). The
// token copy is read only for an upgrade past the global failed-join budget; `hello` stays the
// authentication. Never log the header or echo the token.
export const SUBPROTOCOL = 'cm1';
export function offeredProtocols(header) {
  const list = typeof header === 'string' ? header.split(',').map(s => s.trim()).filter(Boolean) : [];
  const tok = list.find(s => s.startsWith('tok.'));
  const token = tok && TOKEN_RE.test(tok.slice(4)) ? tok.slice(4) : null;
  return {cm1: list.includes(SUBPROTOCOL), token};
}
export const protocolHeaders = header => offeredProtocols(header).cm1 ? {'Sec-WebSocket-Protocol': SUBPROTOCOL} : {};

export const MAX_FRAME_BYTES = 4096;
export const MAX_DECK = 32; // Largest deck is 25 (Standard); validDeck enforces the exact size.
export const MAX_V = 2 ** 31 - 1;
export const MAX_CLOCK_MS = 24 * 3600 * 1000;
export const MAX_SHIFT_MS = 30 * 24 * 3600 * 1000;
export const BUCKET = Object.freeze({capacity: 30, windowMs: 10000});

export const FORMATS = Object.freeze(Object.keys(formats)); // Bullet, Blitz, Rapid (settings.js order)
export const PRESETS = Object.freeze(['Standard', 'Chaos', 'Unhinged']); // docs/design/table-rules.md
export const CHAOS = Object.freeze(Object.keys(cards).filter(id => cards[id][0] === 5));
export const WORLDS = Object.freeze(['random', ...CHAOS]); // a Chaos room's world: drawn by the server at each start
export const SEATS = Object.freeze(['White', 'Black']);
export const WATCH_VISIBILITIES = Object.freeze(['off', 'code', 'public']);

const PROMOS = ['q', 'r', 'b', 'n'];
const BAD = Object.freeze({ok: false, code: ERR.bad_request});
const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
export const isCard = id => typeof id === 'string' && Object.hasOwn(cards, id);
export function parseNickname(value) {
  if (value == null) return '';
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.isWellFormed() && [...name].length <= 16 && !/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name) ? name : null;
}

// Each field reader returns [ok, value]. Missing nullable fields read as null.
const field = {
  v: x => [int(x, 0, MAX_V), x],
  square: x => [int(x, 0, 63), x],
  pick: x => [int(x, 0, 2), x],
  card: x => (x === undefined || x === null ? [true, null] : [isCard(x), x]),
  promo: x => (x === undefined || x === null ? [true, null] : [PROMOS.includes(x), x]),
  // Drummer Boy's square (M3 stage 2); missing reads as null, the room checks it against placements().
  place: x => (x === undefined || x === null ? [true, null] : [int(x, 0, 63), x]),
  token: x => [typeof x === 'string' && TOKEN_RE.test(x), x],
  // Engine hash (chaos-engine design 3.5); optional in the schema, the room answers `outdated` unless it matches.
  engine: x => (x === undefined ? [true, undefined] : [typeof x === 'string' && /^[0-9a-f]{8}$/.test(x), x]),
  deck: x => [Array.isArray(x) && x.length <= MAX_DECK && x.every(isCard), Array.isArray(x) ? x.slice() : x]
};

const optional = read => x => (x === undefined ? [true, undefined] : read(x));
const debugField = {
  seed: optional(x => [int(x, 0, 2 ** 32 - 1), x]),
  clocks: optional(x => [isObj(x) && SEATS.every(k => int(x[k], 0, MAX_CLOCK_MS)), isObj(x) ? {White: x.White, Black: x.Black} : x]),
  shift: optional(x => [int(x, 0, MAX_SHIFT_MS), x]),
  // A board plus Pandemonium laws for the CPU worst case (M3 stage 2).
  board: optional(x => [isObj(x) && Array.isArray(x.b) && x.b.length === 64 && x.b.every(p => typeof p === 'string' && /^[pnbrqkdPNBRQKD]?$/.test(p)) &&
    SEATS.includes(x.turn) && Array.isArray(x.laws) && x.laws.length <= 64 && x.laws.every(isCard), isObj(x) ? {b: x.b, turn: x.turn, laws: x.laws} : x])
};

// Client -> server schema: t -> {field name: reader}.
const SCHEMA = {
  hello: {token: field.token, engine: field.engine},
  ready: {deck: field.deck},
  move: {v: field.v, from: field.square, to: field.square, card: field.card, promo: field.promo, place: field.place},
  cast: {v: field.v, from: field.square, to: field.square},
  merge: {v: field.v, from: field.square, to: field.square},
  duel: {v: field.v, pick: field.pick},
  offerDraw: {v: field.v},
  respondDraw: {id: x => [Number.isSafeInteger(x) && x > 0, x], accept: x => [typeof x === 'boolean', x]},
  resign: {},
  leave: {},
  randomOpponents: {allow: x => [typeof x === 'boolean', x]},
  watchVisibility: {visibility: x => [WATCH_VISIBILITIES.includes(x), x]},
  debug: debugField // Accepted by schema only; the room rejects it unless TEST_HOOKS and loopback.
};

export function frameBytes(text) {
  return text.length * 3 <= MAX_FRAME_BYTES ? text.length : new TextEncoder().encode(text).length;
}

// -> {ok: true, msg} | {ok: false, code: 'bad_request'} (plus close: 1009 when over 4 KB).
export function parseFrame(text) {
  if (typeof text !== 'string') return BAD;
  if (text.length > MAX_FRAME_BYTES || frameBytes(text) > MAX_FRAME_BYTES) {
    return {ok: false, code: ERR.bad_request, close: CLOSE.too_big};
  }
  let raw;
  try { raw = JSON.parse(text); } catch { return BAD; }
  if (!isObj(raw) || typeof raw.t !== 'string' || !Object.hasOwn(SCHEMA, raw.t)) return BAD;
  const shape = SCHEMA[raw.t], msg = {t: raw.t};
  for (const name of Object.keys(shape)) {
    const [ok, value] = shape[name](Object.hasOwn(raw, name) ? raw[name] : undefined);
    if (!ok) return BAD;
    if (value !== undefined) msg[name] = value;
  }
  return {ok: true, msg};
}

// Settings from create: normalised like settings.js clean(), but bad values are rejected, not defaulted.
// Time control (docs/design/time-control.md): clock 'move' (Standard) needs moveSec and deckSize from the engine's
// lists and drops format; clock 'game' (Classic) needs format. A missing clock means Classic (a client from before
// the change; its hello then gets error outdated).
// Table rules: preset Standard | Chaos | Unhinged; Chaos needs world ('random' or a world id), other presets drop it.
// -> {clock: 'move', moveSec, deckSize, preset[, world]} | {clock: 'game', format, preset[, world]} | null
export function validSettings(x) {
  if (!isObj(x)) return null;
  const {format, preset, world, moveSec, deckSize} = x, clock = x.clock === undefined ? 'game' : x.clock;
  if (!CLOCKS.includes(clock)) return null;
  const time = clock === 'move' ? {clock, moveSec, deckSize} : {clock, format};
  if (clock === 'move' && !(MOVE_SECS.includes(moveSec) && DECK_SIZES.includes(deckSize))) return null;
  if (clock === 'game' && (typeof format !== 'string' || !FORMATS.includes(format))) return null;
  if (typeof preset !== 'string' || !PRESETS.includes(preset)) return null;
  if (preset !== 'Chaos') return {...time, preset};
  if (typeof world !== 'string' || !WORLDS.includes(world)) return null;
  return {...time, preset, world};
}

// Use only validated, canonical settings for a matchmaking directory name.
export const settingsKey = settings => JSON.stringify(validSettings(settings));

// A ready deck: exactly the format's size and valid under the room's settings (decks.js rules).
export function validDeck(deck, settings) {
  const s = validSettings(settings);
  if (!s || !Array.isArray(deck) || !deck.every(isCard)) return false;
  const decks = makeDecks(s);
  return deck.length === decks.size() && decks.valid(deck);
}

// Token bucket: 30 frames per 10 s. state is {tokens, at} or null (new socket: full bucket).
// -> {ok, state}; store state and close 4008 when ok is false.
export function takeFrame(state, now, {capacity, windowMs} = BUCKET) {
  const at = state && Number.isFinite(state.at) ? state.at : now;
  const prev = state && Number.isFinite(state.tokens) ? state.tokens : capacity;
  const tokens = Math.min(capacity, prev + Math.max(0, now - at) * capacity / windowMs);
  if (tokens < 1) return {ok: false, state: {tokens, at: Math.max(at, now)}};
  return {ok: true, state: {tokens: tokens - 1, at: Math.max(at, now)}};
}
