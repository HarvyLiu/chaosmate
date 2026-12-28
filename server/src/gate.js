// Rate limits (docs/design/online.md section 3.3): one Gate Durable Object per address key, called by the
// Worker before any Room is touched. Per-IP keys are HMAC-SHA-256(GATE_KEY, ip) with IPv6 cut to its
// /64, so no raw IP is stored. Sliding windows live in memory with a storage copy per key.
//
// Worker side:  key = await ipKey(request.headers.get('CF-Connecting-IP'), env.GATE_KEY)
//               gate = gateStub(env, key)
//               await gate.check(key, 'join' | 'create' | 'upgrade') -> {ok: true} | {ok: false, retryAfter[, budget]}
//               await gate.failedJoin()   after a join or an upgrade answered 404 (per-address budget,
//                                         checked for both joins and upgrades; `budget: true` marks an
//                                         upgrade refused only by it, see check())
// No IP header -> one shared key (`wrangler dev` sets the header locally: see docs/status.md).
import {DurableObject} from 'cloudflare:workers';

const MIN = 60000, HOUR = 3600000;
export const LIMITS = Object.freeze({
  join: [[10, MIN], [60, HOUR]],
  create: [[10, HOUR]],
  upgrade: [[30, MIN]],
  publicWatch: [[30, MIN]],
  randomJoin: [[10, MIN], [60, HOUR]]
});
export const FAILED = Object.freeze([30, 10 * MIN]); // failed joins per address per 10 min
const KEEP = HOUR; // longest window
const SWEEP = HOUR;
const FAIL_KEY = 'fail';
export const SHARED = 'shared';

export const gateStub = (env, key) => env.GATE.get(env.GATE.idFromName('rate:' + key));
export const publicWatchStub = env => env.GATE.get(env.GATE.idFromName('public-watch'));
export const randomRoomStub = (env, key) => env.GATE.get(env.GATE.idFromName('random-room:' + key));
export const WATCH_LEASE = 2 * MIN;
const WATCH_PREFIX = 'watch:';

// ---- IP keys ----
function v6Groups(ip) {
  let s = ip.toLowerCase().split('%')[0];
  if (s.includes('.')) { // dotted IPv4 tail (e.g. ::ffff:1.2.3.4) -> two hex groups
    const at = s.lastIndexOf(':');
    const p = s.slice(at + 1).split('.');
    if (p.length !== 4 || !p.every(n => /^\d{1,3}$/.test(n) && Number(n) <= 255)) return null;
    s = s.slice(0, at + 1) + (Number(p[0]) << 8 | Number(p[1])).toString(16) + ':' + (Number(p[2]) << 8 | Number(p[3])).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 2 && head.length + rest.length > 7) return null;
  const groups = halves.length === 2 ? [...head, ...Array(8 - head.length - rest.length).fill('0'), ...rest] : head;
  if (groups.length !== 8 || !groups.every(g => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map(g => parseInt(g, 16));
}

// Normalised address the key is made from: IPv4 as is, IPv4-mapped IPv6 as IPv4, other IPv6 cut to /64.
export function ipSubject(ip) {
  if (typeof ip !== 'string' || !ip.trim()) return null;
  const s = ip.trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return s.split('.').every(n => Number(n) <= 255) ? s : null;
  if (!s.includes(':')) return null;
  const g = v6Groups(s);
  if (!g) return null;
  if (g.slice(0, 5).every(n => n === 0) && g[5] === 0xffff) return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.');
  return g.slice(0, 4).map(n => n.toString(16)).join(':') + '::/64';
}

export async function ipKey(ip, secret) {
  const subject = ipSubject(ip);
  if (!subject) return SHARED;
  if (typeof secret !== 'string' || !secret) throw new Error('GATE_KEY is not set');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(subject)));
  return 'ip:' + Array.from(mac.subarray(0, 16), b => b.toString(16).padStart(2, '0')).join('');
}

export function isLoopback(ip) {
  const s = ipSubject(ip);
  if (!s) return false;
  if (/^127\./.test(s)) return true;
  const g = v6Groups(ip.trim());
  return !!g && g.every((n, i) => n === (i === 7 ? 1 : 0)); // ::1
}

// ---- windows ----
// Over a limit: retryAfter (s) = when the oldest stamp inside the tightest exceeded window leaves it.
function over(stamps, limits, now) {
  let wait = 0;
  for (const [n, win] of limits) {
    const inside = stamps.filter(t => t > now - win);
    if (inside.length >= n) wait = Math.max(wait, inside[inside.length - n] + win - now);
  }
  return wait > 0 ? Math.ceil(wait / 1000) : 0;
}

export class Gate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.w = new Map();
    this.publicMatches = new Map();
    ctx.blockConcurrencyWhile(async () => {
      for (const [k, v] of await ctx.storage.list()) {
        if (Array.isArray(v)) this.w.set(k, v);
        else if (k.startsWith(WATCH_PREFIX)) this.publicMatches.set(k.slice(WATCH_PREFIX.length), v);
      }
    });
  }

  stamps(key, now) {
    const list = (this.w.get(key) || []).filter(t => t > now - KEEP);
    return list;
  }

  async save(key, list) {
    if (list.length) { this.w.set(key, list); await this.ctx.storage.put(key, list); }
    else { this.w.delete(key); await this.ctx.storage.delete(key); }
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + SWEEP);
  }

  // kind: 'join' | 'create' | 'upgrade'. Only requests within their per-IP window are recorded.
  // Past this address's failed-join budget a join is refused outright. An upgrade (which to an unknown code
  // also answers "is it live") is first counted in its per-IP window, then answered
  // {ok: false, retryAfter, budget: true}: the Worker lets it through only when the Room confirms the
  // seat token offered as a subprotocol, so a seated player can still reconnect.
  async check(key, kind) {
    const now = Date.now();
    const limits = LIMITS[kind];
    if (!limits || typeof key !== 'string') return {ok: false, retryAfter: 60};
    const failWait = kind === 'join' || kind === 'upgrade' ? over(this.stamps(FAIL_KEY, now), [FAILED], now) : 0;
    if (failWait && kind === 'join') return {ok: false, retryAfter: failWait};
    const id = kind + '|' + key;
    const list = this.stamps(id, now);
    const wait = over(list, limits, now);
    if (wait) return {ok: false, retryAfter: wait};
    list.push(now);
    await this.save(id, list);
    if (failWait) return {ok: false, retryAfter: failWait, budget: true};
    return {ok: true};
  }

  async failedJoin() {
    const now = Date.now();
    const list = this.stamps(FAIL_KEY, now).filter(t => t > now - FAILED[1]);
    list.push(now);
    await this.save(FAIL_KEY, list);
    return {ok: true};
  }

  async saveLease(id, entry) {
    this.publicMatches.set(id, entry);
    await this.ctx.storage.put(WATCH_PREFIX + id, entry);
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm == null || alarm > entry.until) await this.ctx.storage.setAlarm(entry.until);
  }

  async publishLease(id, room, until) {
    const current = this.publicMatches.get(id);
    if (until <= Date.now() || current?.retired || current?.until >= until) return;
    await this.saveLease(id, {room, until});
  }

  async retireLease(id) {
    // A tombstone outlives any outstanding renewal of this match's lease.
    if (!this.publicMatches.get(id)?.retired) await this.saveLease(id, {retired: true, until: Date.now() + WATCH_LEASE});
  }

  publicWatchRoom(id) {
    const entry = this.publicMatches.get(id);
    return entry?.until > Date.now() && !entry.retired ? entry.room : null;
  }

  sampleLeases(limit) {
    const now = Date.now(), candidates = [];
    for (const [id, entry] of this.publicMatches) {
      if (!entry.retired && entry.until > now) candidates.push({id, room: entry.room});
    }
    const count = Math.min(limit, candidates.length);
    for (let i = 0; i < count; i++) {
      const j = i + Math.floor(Math.random() * (candidates.length - i));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    return {candidates: candidates.slice(0, count), more: candidates.length > count};
  }

  async alarm() {
    const now = Date.now();
    for (const key of [...this.w.keys()]) {
      const list = this.stamps(key, now);
      if (list.length) this.w.set(key, list);
      else { this.w.delete(key); await this.ctx.storage.delete(key); }
    }
    let next = this.w.size ? now + SWEEP : Infinity;
    const expired = [];
    for (const [id, entry] of this.publicMatches) {
      if (entry.until > now) next = Math.min(next, entry.until);
      else { this.publicMatches.delete(id); expired.push(WATCH_PREFIX + id); }
    }
    if (expired.length) await this.ctx.storage.delete(expired);
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
  }
}
