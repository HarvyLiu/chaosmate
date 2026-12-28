import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  P, ERR, CLOSE, MAX_FRAME_BYTES, MAX_DECK, FORMATS, PRESETS, CHAOS,
  parseFrame, parseNickname, validSettings, settingsKey, validDeck, takeFrame, SUBPROTOCOL, offeredProtocols, protocolHeaders
} from '../src/protocol.js';
import {cards, makeDecks} from '../src/gen/engine.js';

const root = new URL('../../', import.meta.url);
const TOKEN = 'AbCdEfGhIjKlMnOpQrSt_-';
const frame = obj => parseFrame(JSON.stringify(obj));
const okMove = {t: 'move', v: 3, from: 52, to: 36, card: null, promo: null, place: null};

test('nicknames: optional, trimmed, and limited by Unicode code point', () => {
  assert.equal(parseNickname(), '');
  assert.equal(parseNickname('   '), '');
  assert.equal(parseNickname(' \u68cb\u53cb '), '\u68cb\u53cb');
  const emoji = '\u{1f409}';
  assert.equal(parseNickname(emoji.repeat(16)), emoji.repeat(16));
  assert.equal(parseNickname(emoji.repeat(17)), null);
  assert.equal(parseNickname('Name\u202e'), null);
  assert.equal(parseNickname('Family\u200dName'), 'Family\u200dName');
  assert.equal(parseNickname('line\nbreak'), null);
  assert.equal(parseNickname({name: 'White'}), null);
});

test('constants: p, error codes, close codes (design section 2)', () => {
  assert.equal(P, 1);
  assert.deepEqual(Object.keys(ERR).sort(), ['bad_request', 'protocol', 'bad_settings', 'bad_code', 'bad_nickname', 'not_found',
    'rate_limited', 'bad_token', 'not_your_turn', 'illegal', 'stale', 'bad_deck', 'server', 'outdated'].sort());
  for (const [k, v] of Object.entries(ERR)) assert.equal(k, v);
  assert.deepEqual({...CLOSE}, {replaced: 4000, protocol: 4001, hello: 4003, gone: 4004, rate_limited: 4008, too_big: 1009});
  assert.equal(MAX_FRAME_BYTES, 4096);
});

test('formats and presets match app/core/settings.js', () => {
  const src = readFileSync(new URL('app/core/settings.js', root), 'utf8');
  const list = name => JSON.parse(src.match(new RegExp(`const ${name} = (\\[[^\\]]*\\])`))[1].replace(/'/g, '"'));
  assert.deepEqual([...FORMATS], list('FORMATS'));
  assert.deepEqual([...PRESETS], list('PRESETS'));
  assert.deepEqual([...CHAOS], ['duel', 'race', 'hill', 'chaos', 'oblivion']);
});

test('parseFrame: each message type, unknown fields dropped', () => {
  assert.deepEqual(frame({t: 'hello', token: TOKEN, extra: 1}), {ok: true, msg: {t: 'hello', token: TOKEN}});
  assert.deepEqual(frame({t: 'hello', token: TOKEN, engine: '0a1b2c3d'}), {ok: true, msg: {t: 'hello', token: TOKEN, engine: '0a1b2c3d'}});
  for (const engine of [null, 7, 'ABCDEF12', '0a1b2c3', '0a1b2c3d4']) assert.equal(frame({t: 'hello', token: TOKEN, engine}).ok, false, String(engine));
  assert.deepEqual(frame({t: 'ready', deck: ['boots', 'duel'], seat: 'White'}), {ok: true, msg: {t: 'ready', deck: ['boots', 'duel']}});
  assert.deepEqual(frame({...okMove, x: 1}), {ok: true, msg: okMove});
  assert.deepEqual(frame({t: 'move', v: 0, from: 0, to: 63, card: 'swap', promo: 'n'}),
    {ok: true, msg: {t: 'move', v: 0, from: 0, to: 63, card: 'swap', promo: 'n', place: null}});
  assert.deepEqual(frame({t: 'move', v: 1, from: 12, to: 28}), {ok: true, msg: {t: 'move', v: 1, from: 12, to: 28, card: null, promo: null, place: null}});
  assert.deepEqual(frame({t: 'move', v: 1, from: 12, to: 28, card: 'drummer', place: 50}).msg.place, 50);
  for (const place of [-1, 64, 1.5, '50', {}]) assert.equal(frame({t: 'move', v: 1, from: 12, to: 28, place}).ok, false, String(place));
  for (const pick of [0, 1, 2]) assert.deepEqual(frame({t: 'duel', v: 9, pick}), {ok: true, msg: {t: 'duel', v: 9, pick}});
  assert.deepEqual(frame({t: 'offerDraw', v: 9, from: 'Black'}), {ok: true, msg: {t: 'offerDraw', v: 9}});
  for (const accept of [true, false]) {
    assert.deepEqual(frame({t: 'respondDraw', id: 2, accept, from: 'Black'}), {ok: true, msg: {t: 'respondDraw', id: 2, accept}});
  }
  for (const id of [0, '2', -1, 2.5, 2 ** 53, undefined]) assert.equal(frame({t: 'respondDraw', id, accept: true}).ok, false);
  for (const accept of ['false', 1, null, undefined]) assert.equal(frame({t: 'respondDraw', id: 2, accept}).ok, false);
  assert.deepEqual(frame({t: 'resign', why: 'x'}), {ok: true, msg: {t: 'resign'}});
  assert.deepEqual(frame({t: 'leave'}), {ok: true, msg: {t: 'leave'}});
  assert.deepEqual(frame({t: 'debug'}), {ok: true, msg: {t: 'debug'}});
  assert.deepEqual(frame({t: 'debug', seed: 7, clocks: {White: 1000, Black: 0, Red: 3}, shift: 60000, other: 1}),
    {ok: true, msg: {t: 'debug', seed: 7, clocks: {White: 1000, Black: 0}, shift: 60000}});
  const r = frame({t: 'move', v: 1, from: 1, to: 2, __proto__x: 1, constructor: 'x'});
  assert.deepEqual(Object.keys(r.msg), ['t', 'v', 'from', 'to', 'card', 'promo', 'place']);
});

test('parseFrame: malformed frames and unknown t are bad_request', () => {
  const bad = ['', 'ping', 'null', '1', '"move"', '[]', '[{"t":"leave"}]', '{', '{"t":"leave"', '{}',
    '{"t":1}', '{"t":null}', '{"t":"LEAVE"}', '{"t":"pong"}', '{"t":"welcome"}', '{"t":"__proto__"}',
    '{"t":"constructor"}', '{"t":"toString"}', '{"t":"hasOwnProperty"}', '{"__proto__":{"t":"leave"}}'];
  for (const text of bad) assert.deepEqual(parseFrame(text), {ok: false, code: 'bad_request'}, text);
  for (const x of [null, undefined, 5, {t: 'leave'}, new ArrayBuffer(8), new Uint8Array(4)]) {
    assert.deepEqual(parseFrame(x), {ok: false, code: 'bad_request'});
  }
});

test('parseFrame: frames over 4 KB are rejected with close 1009', () => {
  const pad = n => JSON.stringify({t: 'leave', pad: 'x'.repeat(n)});
  const base = pad(0).length;
  assert.equal(parseFrame(pad(MAX_FRAME_BYTES - base)).ok, true);
  assert.deepEqual(parseFrame(pad(MAX_FRAME_BYTES - base + 1)), {ok: false, code: 'bad_request', close: 1009});
  // Counted in UTF-8 bytes: 1400 euro signs are 1400 chars but 4200 bytes.
  assert.deepEqual(parseFrame(JSON.stringify({t: 'leave', pad: '\u20ac'.repeat(1400)})), {ok: false, code: 'bad_request', close: 1009});
  assert.equal(parseFrame(JSON.stringify({t: 'leave', pad: '\u20ac'.repeat(1300)})).ok, true);
});

const badInts = ['1', '0', 1.5, -1, -0.5, 1e300, null, true, false, [], [1], {}, {valueOf: 1}, 'NaN', 'Infinity'];

test('parseFrame: from, to, pick, v reject strings, floats, negatives, out of range, objects', () => {
  for (const key of ['from', 'to']) {
    for (const x of [...badInts, 64, 65, 100, 2 ** 53]) assert.equal(frame({...okMove, [key]: x}).ok, false, `${key}=${JSON.stringify(x)}`);
    const {[key]: _, ...missing} = okMove;
    assert.equal(frame(missing).ok, false, `${key} missing`);
    for (const x of [0, 7, 63]) assert.equal(frame({...okMove, [key]: x}).ok, true);
  }
  for (const x of [...badInts, 3, 4, 2 ** 31]) assert.equal(frame({t: 'duel', v: 1, pick: x}).ok, false, `pick=${JSON.stringify(x)}`);
  assert.equal(frame({t: 'duel', v: 1}).ok, false);
  for (const x of [...badInts, 2 ** 31, 2 ** 53, Number.MAX_VALUE]) {
    assert.equal(frame({...okMove, v: x}).ok, false, `move v=${JSON.stringify(x)}`);
    assert.equal(frame({t: 'duel', pick: 0, v: x}).ok, false, `duel v=${JSON.stringify(x)}`);
  }
  assert.equal(frame({t: 'move', from: 1, to: 2}).ok, false);
  // 1.0 and -0 parse to integers in JSON; both are fine values.
  assert.equal(parseFrame('{"t":"move","v":1.0,"from":-0,"to":8}').ok, true);
  assert.equal(parseFrame('{"t":"move","v":1,"from":1e1,"to":8}').ok, true);
  assert.equal(parseFrame('{"t":"move","v":1,"from":"10","to":8}').ok, false);
});

test('parseFrame: card is null or an own key of cards', () => {
  const bad = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'BOOTS', 'Boots', ' boots',
    '', 'nope', 0, 5, true, [], ['boots'], {}, {boots: 1}];
  for (const card of bad) assert.equal(frame({...okMove, card}).ok, false, JSON.stringify(card));
  assert.equal(parseFrame('{"t":"move","v":1,"from":1,"to":2,"card":"__proto__"}').ok, false);
  for (const card of Object.keys(cards)) assert.equal(frame({...okMove, card}).msg.card, card);
});

test('parseFrame: Split Crown intents carry only squares and version', () => {
  const cast = {t: 'cast', v: 4, from: 59, to: 35};
  const merge = {t: 'merge', v: 5, from: 59, to: 35};
  assert.deepEqual(frame({...cast, cast: {at: 30, first: 'q', second: 'k'}}).msg, cast);
  assert.deepEqual(frame({...merge, card: 'split', place: 12}).msg, merge);
  for (const action of [cast, merge]) {
    assert.equal(frame({...action, to: 64}).ok, false);
    for (const key of ['v', 'from', 'to']) {
      for (const bad of [...badInts, 2 ** 32, undefined]) assert.equal(frame({...action, [key]: bad}).ok, false);
    }
  }
  assert.deepEqual(frame({t: 'ready', deck: ['split']}).msg.deck, ['split']);
});

test('parseFrame: promo is null or one of q r b n', () => {
  for (const promo of ['Q', 'R', 'k', 'p', 'queen', '', 'qq', 0, 1, true, [], {}, '__proto__']) {
    assert.equal(frame({...okMove, promo}).ok, false, JSON.stringify(promo));
  }
  for (const promo of ['q', 'r', 'b', 'n', null]) assert.equal(frame({...okMove, promo}).msg.promo, promo);
});

test('parseFrame: deck is an array of card ids with a sane max length', () => {
  assert.equal(frame({t: 'ready', deck: []}).ok, true);
  assert.equal(frame({t: 'ready', deck: new Array(MAX_DECK).fill('boots')}).ok, true);
  for (const deck of [new Array(MAX_DECK + 1).fill('boots'), ['boots', '__proto__'], ['constructor'], ['boots', null],
    ['boots', 1], [['boots']], 'boots', {0: 'boots', length: 1}, null, undefined]) {
    assert.equal(frame({t: 'ready', deck}).ok, false, JSON.stringify(deck));
  }
});

test('parseFrame: hello token shape', () => {
  for (const token of ['', 'short', TOKEN + 'A', TOKEN.slice(1), TOKEN.slice(1) + '=', TOKEN.slice(1) + '+',
    TOKEN.slice(1) + '/', 'A'.repeat(21) + ' ', null, 12, ['x'], undefined]) {
    assert.equal(frame({t: 'hello', token}).ok, false, JSON.stringify(token));
  }
});

test('parseFrame: debug fields are optional but typed', () => {
  for (const extra of [{seed: -1}, {seed: 1.5}, {seed: '1'}, {seed: 2 ** 32}, {shift: -1}, {shift: '5'},
    {shift: 31 * 24 * 3600 * 1000}, {clocks: {White: 1}}, {clocks: {White: -1, Black: 1}}, {clocks: [1, 2]},
    {clocks: {White: '1', Black: 1}}, {clocks: null}, {seed: null}]) {
    assert.equal(frame({t: 'debug', ...extra}).ok, false, JSON.stringify(extra));
  }
});

test('validSettings: normalises like settings.js clean() but rejects bad values', () => {
  for (const format of FORMATS) for (const preset of PRESETS) {
    const want = preset === 'Chaos' ? {clock: 'game', format, preset, world: 'hill'} : {clock: 'game', format, preset};
    assert.deepEqual(validSettings({format, preset, world: 'hill', worlds: ['duel'], extra: 1}), want, preset);
  }
  // Table rules (docs/design/table-rules.md): Chaos needs a world, Random included; other presets drop it.
  for (const world of ['random', 'duel', 'race', 'hill', 'chaos', 'oblivion']) assert.deepEqual(validSettings({format: 'Blitz', preset: 'Chaos', world}), {clock: 'game', format: 'Blitz', preset: 'Chaos', world});
  assert.deepEqual(validSettings({format: 'Blitz', preset: 'Unhinged'}), {clock: 'game', format: 'Blitz', preset: 'Unhinged'});
  const good = {format: 'Blitz', preset: 'Standard'}, chaos = {format: 'Blitz', preset: 'Chaos', world: 'random'};
  const bad = [null, undefined, 'Blitz', [], [good], {}, {...good, format: 'blitz'}, {...good, format: 'Classical'},
    {...good, format: '__proto__'}, {...good, format: 'toString'}, {...good, format: ['Blitz']}, {...good, format: undefined},
    {...good, preset: 'standard'}, {...good, preset: 'Quiet Table'}, {...good, preset: 'House Rules'}, {...good, preset: null},
    {...chaos, world: undefined}, {...chaos, world: 'Random'}, {...chaos, world: 'boots'}, {...chaos, world: 'tower'},
    {...chaos, world: '__proto__'}, {...chaos, world: null}, {...chaos, world: ['duel']}, {...chaos, world: 1}];
  for (const x of bad) assert.equal(validSettings(x), null, JSON.stringify(x));
});

// Time control (docs/design/time-control.md): Standard needs a budget and a deck size from the engine lists.
test('random room search uses the same canonical settings as create', () => {
  for (const format of ['Bullet', 'Blitz', 'Rapid']) {
    const classic = {clock: 'game', format, preset: 'Chaos', world: 'random'};
    assert.equal(settingsKey(classic), settingsKey({world: 'random', preset: 'Chaos', format, moveSec: 15}));
    for (const mismatch of [{format: format === 'Rapid' ? 'Blitz' : 'Rapid'}, {world: 'hill'}, {preset: 'Standard'}]) {
      assert.notEqual(settingsKey(classic), settingsKey({...classic, ...mismatch}));
    }
  }
  const standard = {clock: 'move', moveSec: 15, deckSize: 6, preset: 'Standard'};
  assert.equal(settingsKey(standard), settingsKey({...standard, format: 'Rapid', world: 'random'}));
  assert.notEqual(settingsKey(standard), settingsKey({...standard, moveSec: 30}));
  assert.notEqual(settingsKey(standard), settingsKey({...standard, deckSize: 10}));
  for (const allow of [true, false]) assert.deepEqual(parseFrame(JSON.stringify({t: 'randomOpponents', allow})),
    {ok: true, msg: {t: 'randomOpponents', allow}});
  for (const allow of [null, 1, 'true', undefined]) assert.equal(parseFrame(JSON.stringify({t: 'randomOpponents', allow})).ok, false);
});

test('validSettings: Standard and Classic time control', () => {
  for (const moveSec of [15, 30, 45, 60, 90]) for (const deckSize of [6, 10, 15, 20, 25]) {
    assert.deepEqual(validSettings({clock: 'move', moveSec, deckSize, format: 'Rapid', preset: 'Standard'}),
      {clock: 'move', moveSec, deckSize, preset: 'Standard'}, 'Standard drops format');
  }
  assert.deepEqual(validSettings({clock: 'game', format: 'Bullet', moveSec: 30, deckSize: 15, preset: 'Standard'}),
    {clock: 'game', format: 'Bullet', preset: 'Standard'}, 'Classic drops the Standard fields');
  const std = {clock: 'move', moveSec: 30, deckSize: 15, preset: 'Standard'};
  for (const x of [{...std, clock: 'Move'}, {...std, clock: null}, {...std, moveSec: 31}, {...std, moveSec: '30'}, {...std, moveSec: undefined},
    {...std, deckSize: 18}, {...std, deckSize: 15.5}, {...std, deckSize: undefined}, {...std, clock: 'game'}, {...std, preset: 'Chaos'}, {...std, preset: 'Chaos', world: 'nope'}]) {
    assert.equal(validSettings(x), null, JSON.stringify(x));
  }
});

test('validDeck: Standard decks are exactly the chosen size for every preset', () => {
  for (const deckSize of [6, 10, 15, 20, 25]) for (const preset of PRESETS) {
    const s = {clock: 'move', moveSec: 30, deckSize, preset, world: 'random'}, starter = makeDecks(s).starter();
    assert.equal(starter.length, deckSize);
    assert.equal(validDeck(starter, s), true, `${preset} / ${deckSize}`);
    assert.equal(validDeck(starter.slice(0, -1), s), false, 'short');
  }
});

const settingsList = () => FORMATS.flatMap(format => PRESETS.map(preset => ({format, preset, world: 'random'})));

test('validDeck: the starter deck is valid for every format and preset', () => {
  for (const s of settingsList()) {
    const starter = makeDecks(s).starter();
    assert.equal(validDeck(starter, s), true, `${s.preset} / ${s.format}`);
    assert.equal(validDeck(starter.slice(0, -1), s), false, 'short');
    assert.equal(validDeck([...starter, starter[0]], s), false, 'long');
    assert.equal(validDeck([], s), false, 'empty');
  }
});

test('validDeck: bad ids, outside preset, over quota, copy limit, bad settings', () => {
  const bullet = {format: 'Bullet', preset: 'Standard'};
  const starter = makeDecks(bullet).starter();
  for (const id of ['__proto__', 'constructor', 'nope', null, 3]) {
    assert.equal(validDeck([...starter.slice(0, -1), id], bullet), false, String(id));
  }
  assert.equal(validDeck('boots', bullet), false);
  assert.equal(validDeck(null, bullet), false);
  // Over quota: Bullet allows 3 Normal cards; six Normal cards at two copies each.
  assert.equal(validDeck(['boots', 'boots', 'watch', 'watch', 'retreat', 'retreat'], bullet), false);
  // Chaos: no world cards (docs/design/table-rules.md), whatever the chosen world.
  const chaos = {...bullet, preset: 'Chaos', world: 'duel'};
  const cs = makeDecks(chaos).starter();
  assert.equal(validDeck(cs, chaos), true);
  assert.ok(!cs.some(id => cards[id][0] === 5));
  assert.equal(validDeck([...cs.slice(0, -1), 'duel'], chaos), false);
  // Unhinged: Pandemonium leaves the pool; the other worlds stay.
  const unh = {format: 'Blitz', preset: 'Unhinged'};
  const us = makeDecks(unh).starter();
  assert.equal(validDeck(us, unh), true);
  assert.ok(!us.includes('chaos'));
  const world = us.findIndex(id => cards[id][0] === 5);
  assert.ok(world >= 0);
  assert.equal(validDeck(us.map((id, i) => i === world ? 'chaos' : id), unh), false);
  assert.equal(validDeck(us.map((id, i) => i === world ? 'chaos' : id), {...unh, preset: 'Standard'}), true);
  // Copy limit: three copies of a Normal card, rank count unchanged.
  const rapid = {format: 'Rapid', preset: 'Standard'};
  const deck = makeDecks(rapid).starter();
  const normals = deck.map((id, i) => [id, i]).filter(([id]) => cards[id][0] === 0 && id !== 'boots');
  let boots = deck.filter(id => id === 'boots').length;
  for (const [, i] of normals) if (boots < 3) { deck[i] = 'boots'; boots++; }
  assert.equal(boots, 3);
  assert.equal(validDeck(deck, rapid), false);
  // Legendary cap is one copy.
  assert.equal(makeDecks(rapid).cap('tower'), 1);
  assert.equal(makeDecks(rapid).cap('tin'), 1);
  assert.equal(makeDecks(rapid).cap('phoenix'), 2);
  // Settings are validated, never defaulted.
  assert.equal(validDeck(starter, null), false);
  assert.equal(validDeck(starter, {format: 'Bullet', preset: 'Chaos'}), false, 'Chaos without a world');
  assert.equal(validDeck(starter, {...bullet, format: 'Classical'}), false);
});

test('takeFrame: 30 frames per 10 s token bucket, pure', () => {
  let state = null, t = 1000;
  for (let i = 0; i < 30; i++) {
    const r = takeFrame(state, t);
    assert.equal(r.ok, true, `frame ${i + 1}`);
    state = r.state;
  }
  const frozen = JSON.stringify(state);
  const over = takeFrame(state, t);
  assert.equal(over.ok, false);
  assert.equal(JSON.stringify(state), frozen, 'input state not mutated');
  // Refill: 3 tokens per second.
  assert.equal(takeFrame(over.state, t + 300).ok, false);
  assert.equal(takeFrame(over.state, t + 334).ok, true);
  // A clock going backwards grants nothing.
  assert.equal(takeFrame(over.state, t - 5000).ok, false);
  // Full again after 10 s, capped at 30.
  state = takeFrame(over.state, t + 60000).state;
  let n = 1;
  while (takeFrame(state, t + 60000).ok) { state = takeFrame(state, t + 60000).state; n++; }
  assert.equal(n, 30);
  // Steady 3 frames per second never trips.
  state = null;
  for (let ms = 0; ms < 60000; ms += 334) {
    const r = takeFrame(state, ms);
    assert.equal(r.ok, true, `steady at ${ms}`);
    state = r.state;
  }
  // 31 frames in 0.1 s trips.
  state = null;
  let tripped = false;
  for (let i = 0; i < 31; i++) {
    const r = takeFrame(state, 5000 + i * 3);
    tripped ||= !r.ok;
    state = r.state;
  }
  assert.equal(tripped, true);
});

test('offeredProtocols: cm1 and a well-formed tok. entry; protocolHeaders answers cm1 only', () => {
  assert.equal(SUBPROTOCOL, 'cm1');
  assert.deepEqual(offeredProtocols('cm1, tok.' + TOKEN), {cm1: true, token: TOKEN});
  assert.deepEqual(offeredProtocols('tok.' + TOKEN + ',cm1'), {cm1: true, token: TOKEN});
  assert.deepEqual(offeredProtocols('cm1'), {cm1: true, token: null});
  assert.deepEqual(offeredProtocols(null), {cm1: false, token: null});
  assert.deepEqual(offeredProtocols('cm1, tok.short'), {cm1: true, token: null});
  assert.deepEqual(offeredProtocols('cm1, tok.' + TOKEN + 'x'), {cm1: true, token: null});
  assert.deepEqual(offeredProtocols('cm2, tok.' + TOKEN), {cm1: false, token: TOKEN});
  assert.deepEqual(protocolHeaders('cm1, tok.' + TOKEN), {'Sec-WebSocket-Protocol': 'cm1'});
  assert.deepEqual(protocolHeaders('chat'), {});
  assert.deepEqual(protocolHeaders(null), {});
});

test('server/wrangler.jsonc does not mention TEST_HOOKS', t => {
  const file = fileURLToPath(new URL('server/wrangler.jsonc', root));
  if (!existsSync(file)) return t.skip('server/wrangler.jsonc not written yet');
  assert.equal(readFileSync(file, 'utf8').includes('TEST_HOOKS'), false);
});
