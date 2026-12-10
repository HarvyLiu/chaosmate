// Room codes and seat tokens (design section 3.2). Pure functions; randomness is injected.
import {blocked} from './blocklist.js';

export const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // 24 letters: A-Z without I and O.
export const LENGTH = 4; // Generated code length. Raise to 5 if guessing ever shows up.
export const MIN_INPUT = 4, MAX_INPUT = 6; // Accepted on entry, so a length change needs no client release.
export const CODE_COPY = 'Codes use the letters A to Z except I and O';
export const TOKEN_BYTES = 16; // 128 bits.
export const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/; // base64url of 16 bytes, no padding.

const LIMIT = 240; // 10 * 24: bytes at or above this are redrawn so every letter is equally likely.
const CODE_RE = /^[A-HJ-NP-Za-hj-np-z]+$/;
const STRIP_RE = /[\s\-\u2010-\u2015\u2212]/g; // spaces and dashes (incl. typographic ones phones insert).

export const cryptoBytes = n => crypto.getRandomValues(new Uint8Array(n));

// One unbiased letter stream from randomBytes(n) -> Uint8Array.
function letters(randomBytes, count) {
  let out = '';
  while (out.length < count) {
    for (const b of randomBytes(count * 2)) {
      if (b >= LIMIT) continue;
      out += ALPHABET[b % ALPHABET.length];
      if (out.length === count) break;
    }
  }
  return out;
}

export function newCode(randomBytes = cryptoBytes, length = LENGTH) {
  for (;;) {
    const code = letters(randomBytes, length);
    if (!blocked(code)) return code;
  }
}

// -> {ok: true, code} | {ok: false, code: 'bad_code', message: CODE_COPY, reason: 'chars'|'length'}
export function parseCode(input) {
  const fail = reason => ({ok: false, code: 'bad_code', message: CODE_COPY, reason});
  if (typeof input !== 'string' || input.length > 64) return fail('chars');
  const raw = input.replace(STRIP_RE, '');
  if (!CODE_RE.test(raw)) return fail('chars');
  if (raw.length < MIN_INPUT || raw.length > MAX_INPUT) return fail('length');
  return {ok: true, code: raw.toUpperCase()};
}

export function newToken(randomBytes = cryptoBytes) {
  const bytes = randomBytes(TOKEN_BYTES);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// SHA-256 hex of the token's UTF-8 bytes (crypto.subtle: Workers and Node 22+).
export async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token)));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
