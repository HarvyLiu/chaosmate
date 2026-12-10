import test from 'node:test';
import assert from 'node:assert/strict';
import {ALPHABET, LENGTH, CODE_COPY, TOKEN_RE, newCode, parseCode, newToken, hashToken} from '../src/codes.js';
import {BLOCKED, blocked} from '../src/blocklist.js';

// Deterministic byte source (mulberry32) so the uniformity bound is reproducible.
function seededBytes(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) & 0xff;
  };
  return n => Uint8Array.from({length: n}, next);
}
// Byte source that replays a fixed queue.
const queue = list => {
  const q = list.slice();
  return n => {
    if (q.length < n) throw new Error('queue exhausted');
    return Uint8Array.from(q.splice(0, n));
  };
};
const idx = word => [...word].map(c => ALPHABET.indexOf(c));
const chiSquare = counts => {
  const total = counts.reduce((a, b) => a + b, 0), e = total / counts.length;
  return counts.reduce((sum, c) => sum + (c - e) ** 2 / e, 0);
};
const CHI_23_P001 = 49.728; // chi-square critical value, 23 degrees of freedom, p = 0.001

test('alphabet is A-Z without I and O; length is 4', () => {
  assert.equal(ALPHABET.length, 24);
  assert.equal(new Set(ALPHABET).size, 24);
  assert.equal(ALPHABET, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.replace(/[IO]/g, ''));
  assert.equal(LENGTH, 4);
});

test('newCode with the real crypto source: right length and letters', () => {
  for (let i = 0; i < 2000; i++) {
    const code = newCode();
    assert.match(code, /^[A-HJ-NP-Z]{4}$/);
    assert.equal(blocked(code), false);
  }
  assert.match(newCode(undefined, 5), /^[A-HJ-NP-Z]{5}$/);
});

test('rejection sampling: bytes >= 240 are redrawn, 0-239 map by mod 24', () => {
  assert.equal(newCode(queue([240, 241, 255, 0, 1, 2, 3, 9, 9, 9, 9, 9])), 'ABCD');
  assert.equal(newCode(queue([239, 24, 47, 48, 0, 0, 0, 0])), 'ZAZA');
});

test('uniformity: 240k letters pass chi-square (df 23, p 0.001); naive mod 24 would fail', () => {
  const counts = new Array(24).fill(0);
  const source = seededBytes(12345);
  for (let i = 0; i < 60000; i++) for (const c of newCode(source)) counts[ALPHABET.indexOf(c)]++;
  assert.equal(counts.reduce((a, b) => a + b, 0), 240000);
  const chi = chiSquare(counts);
  assert.ok(chi < CHI_23_P001, `chi-square ${chi.toFixed(2)} over bound`);
  const max = Math.max(...counts.map(c => Math.abs(c - 10000)));
  assert.ok(max < 450, `max deviation ${max}`); // ~4.5 sigma for a binomial with p = 1/24
  // The test has power: the same stream without rejection is far outside the bound.
  const naive = new Array(24).fill(0), raw = seededBytes(12345);
  for (const b of raw(240000)) naive[b % 24]++;
  assert.ok(chiSquare(naive) > 5 * CHI_23_P001);
});

test('blocklist: 4-6 letters from the alphabet; codes containing one are redrawn', () => {
  assert.ok(BLOCKED.length >= 10);
  for (const word of BLOCKED) {
    assert.match(word, /^[A-HJ-NP-Z]{4,6}$/, word.length + '-letter entry');
    assert.equal(blocked(word), true);
    assert.equal(blocked(word.toLowerCase()), true);
  }
  for (const word of BLOCKED.filter(w => w.length === 4)) {
    assert.equal(newCode(queue([...idx(word), 0, 0, 0, 0, ...idx('KXRT'), 0, 0, 0, 0])), 'KXRT');
  }
  assert.equal(blocked('KXRT'), false);
  assert.equal(blocked('A' + BLOCKED[0]), true); // substring, for longer codes
});

test('parseCode: 4-6 letters, case-insensitive, spaces and dashes stripped', () => {
  const ok = {
    KXRT: 'KXRT', kxrt: 'KXRT', ' kx-rt ': 'KXRT', 'K X R T': 'KXRT', 'kx\u2013rt': 'KXRT',
    '\tKxRt\n': 'KXRT', abcde: 'ABCDE', 'ABC-DEF': 'ABCDEF', zzzz: 'ZZZZ'
  };
  for (const [input, code] of Object.entries(ok)) assert.deepEqual(parseCode(input), {ok: true, code}, input);
});

test('parseCode: anything else carries the exact copy', () => {
  const bad = ['ABIO', 'kxio', 'AB0D', 'AB1D', 'ABC', 'ABCDEFG', '', '   ', '----', 'AB_D', 'AB.D',
    '\u00c0BCD', '\u0131bcd', 'abc\u0307d', 'A'.repeat(65), null, undefined, 1234, ['KXRT'], {code: 'KXRT'}];
  for (const input of bad) {
    const r = parseCode(input);
    assert.equal(r.ok, false, String(input));
    assert.equal(r.code, 'bad_code');
    assert.equal(r.message, 'Codes use the letters A to Z except I and O');
  }
  assert.equal(CODE_COPY, 'Codes use the letters A to Z except I and O');
  assert.equal(parseCode('ABC').reason, 'length');
  assert.equal(parseCode('ABIO').reason, 'chars');
});

test('newToken: 128-bit base64url, no padding', () => {
  assert.equal(newToken(() => new Uint8Array(16)), 'A'.repeat(22));
  assert.equal(newToken(() => new Uint8Array(16).fill(255)), '_'.repeat(21) + 'w');
  assert.equal(newToken(() => Uint8Array.from([0xfb, 0xff, ...new Array(14).fill(0)])), '-_8' + 'A'.repeat(19));
  const seen = new Set();
  for (let i = 0; i < 1000; i++) {
    const t = newToken();
    assert.match(t, TOKEN_RE);
    seen.add(t);
  }
  assert.equal(seen.size, 1000);
});

test('hashToken: SHA-256 hex', async () => {
  assert.equal(await hashToken('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const t = newToken();
  assert.match(await hashToken(t), /^[0-9a-f]{64}$/);
  assert.equal(await hashToken(t), await hashToken(t));
  assert.notEqual(await hashToken(t), await hashToken(newToken()));
});
