// Room Durable Object (docs/design/online.md sections 1-5): one object per room code, the only
// authority for that room. Rules live in match.js (pure reducer); this file is I/O only:
// - Hibernation WebSocket API only (ctx.acceptWebSocket, webSocketMessage/Close/Error); no timers.
// - The whole room is one JSON value at storage key 'room', reloaded in the constructor after
//   hibernation, written before any reply goes out. Seeded RNG state (TEST_HOOKS only) at 'rng'.
// - One alarm = match.nextAlarm(room), reset after every change. alarm() first runs the socket
//   liveness check (auto-response timestamp older than 45 s -> close, then dropped()), then match.alarm().
// - Socket attachment: {sid, hash, debug, bucket, seen}. The token HASH (not the seat) is kept,
//   because seats swap on rematch (D10); the seat is always match.seatOf(room, hash).
// - `debug` frames only when env.TEST_HOOKS === '1' (passed with --var, never in wrangler.jsonc)
//   and the upgrade came from a loopback address.
// - Every message handler is timed with performance.now() and logged as `CMTIME <t> <ms>`.
//
// RPC for the Worker: claim({code, settings, hash, nickname}) -> {ok}; join({hash, nickname}) -> {ok, seat, settings} |
// {ok: false, error: 'not_found'}; seated({hash}) -> bool (a live room has a seat with this token hash;
// asked only for an upgrade past an address's failed-join budget); fetch(upgrade request) -> 101 (answering
// subprotocol 'cm1' when offered), or 404 when there is no live room.
import {DurableObject} from 'cloudflare:workers';
import * as M from './match.js';
import {parseFrame, takeFrame, CLOSE, protocolHeaders, parseNickname, offeredProtocols, settingsKey} from './protocol.js';
import {hashToken, newToken, TOKEN_RE} from './codes.js';
import {isLoopback, publicWatchStub, randomRoomStub, WATCH_LEASE} from './gate.js';
import {ENGINE_HASH} from './gen/engine.js';

const STALE_MS = 45000; // liveness: last auto-response (or frame) older than this closes the socket
const RANDOM_SWEEP = 30000;
const OPEN = 1;
const MAX_SPECTATORS = 16;
const WATCH_TAG = 'spectator';
const MAX_WATCH_PER_ADDRESS = 4, MAX_PENDING_HELLOS = 8;
const MESSAGES = {
  bad_request: 'That is not possible right now.',
  bad_token: 'That seat token is not valid.',
  not_found: 'That room is not open.',
  outdated: 'A new version is out. Reload to play.'
};

const attOf = ws => { try { return ws.deserializeAttachment() || {}; } catch { return {}; } };
const startUpdate = o => o.msg && o.msg.t === 'update' && Array.isArray(o.msg.events) && o.msg.events.some(e => e.name === 'start');

// mulberry32: TEST_HOOKS seeded stream; state is a uint32 kept in storage so it survives hibernation.
function mulberry(state) {
  let t = (state + 0x6d2b79f5) >>> 0;
  const next = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [next, ((t ^ (t >>> 14)) >>> 0) / 4294967296];
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.rng = null;
    this.alarmAt = null;
    this.publicLease = null;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      const got = await ctx.storage.get(['room', 'rng']);
      this.room = got.get('room') || null;
      this.rng = got.has('rng') ? got.get('rng') : null;
      this.alarmAt = await ctx.storage.getAlarm();
    });
  }

  get hooks() { return this.env.TEST_HOOKS === '1'; }
  // End-check chunk size: match.CHUNK, or END_CHUNK (TEST_HOOKS only; 0 = unchunked) for measurements.
  get chunk() {
    const c = Number(this.env.END_CHUNK);
    if (!this.hooks || this.env.END_CHUNK == null || !Number.isInteger(c) || c < 0) return M.CHUNK;
    return c === 0 ? Infinity : c;
  }

  random() {
    if (this.rng == null) return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
    const [state, value] = mulberry(this.rng);
    this.rng = state;
    return value;
  }

  // ---- persistence and output ----
  // r = {room, out}. Persists (or deletes) before anything is sent. `prev` is the room before the change.
  async apply(r, prev = this.room) {
    const room = r.room, previousId = prev?.watchId, previousLease = prev?.randomLease;
    const now = Date.now();
    const randomWaiting = this.randomWaiting(room, now);
    if (randomWaiting && this.liveHost(room, now)) {
      if (!previousLease || previousLease.until <= now) room.randomLease = {id: newToken(), until: now + WATCH_LEASE};
      else if (previousLease.until - now <= WATCH_LEASE / 2) room.randomLease = {...previousLease, until: now + WATCH_LEASE};
    } else if (room?.randomLease) delete room.randomLease;
    const lease = room?.randomLease;
    if (M.publicWatchActive(room)) {
      if (!room.watchId || room.matches !== prev?.matches) room.watchId = newToken();
    } else if (room?.watchId) delete room.watchId;
    this.room = room || null;
    if (room) {
      await this.ctx.storage.put(this.rng == null ? {room} : {room, rng: this.rng});
      const deadline = M.nextAlarm(room);
      const at = randomWaiting ? Math.min(deadline, now + RANDOM_SWEEP, (lease?.until ?? Infinity) - WATCH_LEASE / 2) : deadline;
      if (at !== this.alarmAt) {
        if (at == null) await this.ctx.storage.deleteAlarm();
        else await this.ctx.storage.setAlarm(at);
        this.alarmAt = at;
      }
    } else if (prev) {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.alarmAt = null; this.rng = null;
      if (this.hooks) console.log(`CMSTORE ${prev.code} deleted keys=${(await this.ctx.storage.list()).size} alarm=${await this.ctx.storage.getAlarm()}`);
    }
    this.dispatch(r.out || [], prev, this.room);
    this.syncPublicWatch(previousId, room?.watchId);
    if (previousLease || lease) {
      const directory = randomRoomStub(this.env, settingsKey((room || prev).settings));
      if (previousLease && previousLease.id !== lease?.id) {
        this.ctx.waitUntil(directory.retireLease(previousLease.id).catch(() => console.warn('random room retirement failed')));
      }
      if (lease && lease !== previousLease && lease.until !== previousLease?.until) {
        this.ctx.waitUntil(directory.publishLease(lease.id, this.ctx.id.toString(), lease.until).catch(() => console.warn('random room publication failed')));
      }
    }
  }

  syncPublicWatch(previousId, id) {
    if (!previousId && !id) return;
    const directory = publicWatchStub(this.env);
    if (previousId && previousId !== id) {
      this.ctx.waitUntil(directory.retireLease(previousId).catch(() => console.warn('public watch retirement failed')));
    }
    if (!id) { this.publicLease = null; return; }
    const now = Date.now();
    if (this.publicLease?.id === id && this.publicLease.until - now > WATCH_LEASE / 2) return;
    const lease = this.publicLease = {id, until: now + WATCH_LEASE};
    this.ctx.waitUntil(directory.publishLease(id, this.ctx.id.toString(), lease.until).catch(() => {
      if (this.publicLease === lease) this.publicLease = null;
      console.warn('public watch publication failed');
    }));
  }

  randomWaiting(room, now) {
    return M.isLive(room, now) && room.randomOpponents === true && room.matches === 0 &&
      room.state === 'waiting' && room.seats.White.creator && room.seats.White.connected && !room.seats.Black.hash;
  }

  get staleMs() {
    return this.hooks && Number(this.env.LIVE_STALE_MS) > 0 ? Number(this.env.LIVE_STALE_MS) : STALE_MS;
  }

  socketStale(ws, att, now) {
    const ts = this.ctx.getWebSocketAutoResponseTimestamp(ws);
    return now - Math.max(ts ? ts.getTime() : 0, att.seen || 0) > this.staleMs;
  }

  liveHost(room, now) {
    return this.sockets().some(ws => {
      const att = attOf(ws);
      return att.hash === room.seats.White.hash && !this.socketStale(ws, att, now);
    });
  }

  sockets() { return this.ctx.getWebSockets().filter(ws => ws.readyState === OPEN); }

  // `to`/`close` name a seat. Entries before a match start in this batch were produced against the
  // old seat mapping, entries from the start on against the new one (seats swap on rematch).
  dispatch(out, prev, next) {
    let after = false;
    const hashOf = seat => {
      const [a, b] = after ? [next, prev] : [prev, next];
      return (a && a.seats[seat] && a.seats[seat].hash) || (b && b.seats[seat] && b.seats[seat].hash) || null;
    };
    for (const o of out) {
      if (startUpdate(o)) after = true;
      if (o.spectators) {
        let byCodeText, randomText;
        for (const ws of this.ctx.getWebSockets(WATCH_TAG)) {
          const watcher = attOf(ws);
          if (ws.readyState !== OPEN || watcher.revoked) continue;
          const id = watcher.watchId;
          if (startUpdate(o) && id && id !== next?.watchId) {
            this.reply(ws, {t: 'closed', reason: 'gone'});
            this.close(ws, CLOSE.gone, 'gone');
          } else if (id) {
            randomText ??= JSON.stringify(M.randomWatchMessage(o.msg));
            this.send(ws, randomText);
          } else {
            byCodeText ??= JSON.stringify(next?.watch === 'public' ? M.randomWatchMessage(o.msg) : o.msg);
            this.send(ws, byCodeText);
          }
        }
      } else if (o.to) {
        const hash = hashOf(o.to);
        if (!hash) continue;
        const text = JSON.stringify(o.msg);
        for (const ws of this.sockets()) if (attOf(ws).hash === hash) this.send(ws, text);
      } else if (o.close) {
        const list = o.close === '*' ? this.sockets() : this.sockets().filter(ws => attOf(ws).hash && attOf(ws).hash === hashOf(o.close));
        if (o.close === '*') {
          // Send the closure before the close frame, as for the seated clients.
          for (const ws of this.ctx.getWebSockets(WATCH_TAG)) {
            if (ws.readyState !== OPEN) continue;
            this.reply(ws, {t: 'closed', reason: 'gone'});
            this.close(ws, o.code, o.reason);
          }
        }
        for (const ws of list) if (!attOf(ws).spectator) this.close(ws, o.code, o.reason);
      } else if (o.closeWatchers) {
        for (const ws of this.ctx.getWebSockets(WATCH_TAG)) {
          if (ws.readyState !== OPEN) continue;
          ws.serializeAttachment({...attOf(ws), revoked:true});
          this.reply(ws, {t: 'closed', reason: 'gone'});
          this.close(ws, CLOSE.gone, 'gone');
        }
      } else if (o.closeSid) {
        for (const ws of this.sockets()) if (attOf(ws).sid === o.closeSid) this.close(ws, o.code, o.reason);
      }
    }
  }

  send(ws, text) { try { ws.send(text); } catch (e) { console.warn('send failed', e && e.message); } }
  close(ws, code, reason) { try { ws.close(code, String(reason || '').slice(0, 100)); } catch {} }
  reply(ws, msg) { this.send(ws, JSON.stringify(msg)); }
  error(ws, code, seat, now) {
    this.reply(ws, {t: 'error', code, message: MESSAGES[code] || code, v: this.room ? this.room.v : 0});
    if (seat && this.room) this.reply(ws, M.welcome(this.room, seat, now));
  }

  // A socket is gone (closed by either side or by us). Drops the seat if it has no other open socket.
  async lost(ws) {
    if (!this.room) return;
    const att = attOf(ws), now = Date.now();
    if (att.spectator) return;
    if (!att.hash) {
      if (att.sid && this.room.sockets && this.room.sockets[att.sid] != null) await this.apply(M.unopened(this.room, {sid: att.sid}));
      return;
    }
    const seat = M.seatOf(this.room, att.hash);
    if (!seat) return;
    if (this.sockets().some(w => w !== ws && attOf(w).hash === att.hash)) return;
    await this.apply(M.dropped(this.room, {seat, now}));
  }

  // ---- RPC from the Worker ----
  async claim({code, settings, hash, nickname}) {
    const name = parseNickname(nickname);
    if (name === null) return {ok: false, error: 'bad_nickname'};
    const now = Date.now();
    if (this.room && M.isLive(this.room, now)) return {ok: false};
    if (this.room) await this.apply(M.alarm(this.room, {now})); // stale room past its time: close it
    if (this.room) return {ok: false};
    await this.apply(M.createRoom({code, settings, hash, now, nickname: name}));
    return {ok: true};
  }

  async join({hash, nickname, random}) {
    const name = parseNickname(nickname);
    if (name === null) return {ok: false, error: 'bad_nickname'};
    const now = Date.now();
    if (!this.room) return {ok: false, error: 'not_found'};
    const room = this.room;
    if (random && (!this.randomWaiting(room, now) || !room.randomLease || room.randomLease.until <= now ||
      room.randomLease.id !== random.id || settingsKey(room.settings) !== random.matchKey || !this.liveHost(room, now))) {
      return {ok: false, error: 'not_found'};
    }
    const r = M.join(room, {hash, now, nickname: name});
    await this.apply(r);
    return r.error ? {ok: false, error: r.error} : {ok: true, code: room.code, seat: r.seat, settings: r.settings};
  }

  async seated({hash}) {
    const now = Date.now();
    if (this.room && !M.isLive(this.room, now)) await this.apply(M.alarm(this.room, {now}));
    return !!this.room && typeof hash === 'string' && M.seatOf(this.room, hash) != null;
  }

  // WebSocket upgrade, forwarded by the Worker after its Origin, protocol and Gate checks.
  async fetch(request) {
    const now = Date.now();
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', {status: 400});
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/watch/')) {
      const id = path.slice('/api/watch/'.length);
      return TOKEN_RE.test(id) ? this.watch(request, now, id) : new Response(null, {status: 404});
    }
    if (/\/watch\/?$/.test(path)) return this.watch(request, now);
    if (this.room && !M.isLive(this.room, now)) await this.apply(M.alarm(this.room, {now}));
    if (!this.room) return new Response('room gone', {status: 404});
    const pending = () => Object.values(this.room?.sockets || {}).filter(deadline => deadline > now).length;
    if (pending() >= MAX_PENDING_HELLOS) {
      const token = offeredProtocols(request.headers.get('Sec-WebSocket-Protocol')).token;
      const hash = token ? await hashToken(token) : null;
      if (!hash || !M.seatOf(this.room, hash) || pending() >= MAX_PENDING_HELLOS + 2) return new Response(null, {status: 429});
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const sid = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
    const debug = this.hooks && isLoopback(request.headers.get('CF-Connecting-IP'));
    server.serializeAttachment({sid, hash: null, debug, bucket: null, seen: now});
    await this.apply(M.opened(this.room, {sid, now}));
    return new Response(null, {status: 101, webSocket: client, headers: protocolHeaders(request.headers.get('Sec-WebSocket-Protocol'))});
  }

  watch(request, now, watchId = null) {
    const welcome = M.watchWelcome(this.room, now, watchId);
    if (!welcome) return new Response(null, {status: 404});
    const key = request.headers.get('X-Chaosmate-Watch-Key');
    let active = 0, sameAddress = 0;
    for (const ws of this.ctx.getWebSockets(WATCH_TAG)) {
      if (ws.readyState !== OPEN) continue;
      const watcher = attOf(ws);
      if (watcher.revoked) continue;
      const last = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() || watcher.seen;
      if (now - last > STALE_MS) this.close(ws, 1001, 'timeout');
      else {
        active++;
        if (watcher.key === key) sameAddress++;
      }
    }
    if (active >= MAX_SPECTATORS || sameAddress >= MAX_WATCH_PER_ADDRESS) return new Response(null, {status: 429});
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [WATCH_TAG]);
    server.serializeAttachment({spectator: true, watchId, key, seen: now});
    this.reply(server, welcome);
    return new Response(null, {status: 101, webSocket: client, headers: protocolHeaders(request.headers.get('Sec-WebSocket-Protocol'))});
  }

  // ---- hibernation handlers ----
  async webSocketMessage(ws, data) {
    const t0 = performance.now();
    const now = Date.now();
    const att = attOf(ws);
    if (att.spectator) { this.close(ws, CLOSE.hello, 'read_only'); return; } // The runtime answers ping.
    let kind = 'frame', rules = null;
    try {
      const b = takeFrame(att.bucket, now);
      att.bucket = b.state; att.seen = now;
      ws.serializeAttachment(att);
      if (!b.ok) { kind = 'flood'; this.close(ws, CLOSE.rate_limited, 'rate_limited'); await this.lost(ws); return; }
      if (!this.room) { kind = 'gone'; this.close(ws, CLOSE.gone, 'gone'); return; }
      const f = typeof data === 'string' ? parseFrame(data) : {ok: false, code: 'bad_request'};
      if (!f.ok && f.close) { kind = 'too_big'; this.close(ws, f.close, 'too_big'); await this.lost(ws); return; }
      if (!att.hash) { // the first frame must be a good hello
        kind = 'hello';
        // Engine skew (design 3.5): a client whose rules differ from ours never joins the match.
        if (f.ok && f.msg.t === 'hello' && f.msg.engine !== ENGINE_HASH) {
          kind = 'outdated';
          this.error(ws, 'outdated', null, now);
          this.close(ws, CLOSE.protocol, 'outdated');
          await this.lost(ws);
          return;
        }
        if (f.ok && f.msg.t === 'hello') return await this.hello(ws, att, f.msg.token, now);
        this.error(ws, 'bad_request', null, now);
        this.close(ws, CLOSE.hello, 'hello');
        await this.lost(ws);
        return;
      }
      const seat = M.seatOf(this.room, att.hash);
      if (!seat) { kind = 'voided'; this.error(ws, 'bad_token', null, now); this.close(ws, CLOSE.hello, 'bad_token'); return; }
      if (!f.ok) { kind = 'bad'; this.error(ws, 'bad_request', seat, now); return; }
      kind = f.msg.t;
      if (kind === 'hello') { this.error(ws, 'bad_request', seat, now); return; }
      if (kind === 'debug') return await this.debug(ws, att, seat, f.msg, now);
      const t1 = performance.now();
      const r = M.intent(this.room, {seat, msg: f.msg, now, random: () => this.random(), chunk: this.chunk});
      rules = performance.now() - t1;
      await this.apply(r);
    } catch (e) {
      console.error('room message failed', e && e.stack || e);
      this.reply(ws, {t: 'error', code: 'server', message: 'Server error', v: this.room ? this.room.v : 0});
    } finally {
      console.log(`CMTIME ${kind} ${(performance.now() - t0).toFixed(3)}` + (rules == null ? '' : ` rules ${rules.toFixed(3)}`));
    }
  }

  async hello(ws, att, token, now) {
    const hash = await hashToken(token);
    if (!this.room) { this.close(ws, CLOSE.gone, 'gone'); return; }
    const r = M.hello(this.room, {sid: att.sid, hash, now: Date.now(), random: () => this.random()});
    if (r.error) {
      await this.apply({room: r.room, out: r.out});
      this.reply(ws, {t: 'error', code: r.error, message: MESSAGES[r.error] || r.error, v: this.room ? this.room.v : 0});
      this.close(ws, r.error === 'not_found' ? CLOSE.gone : CLOSE.hello, r.error);
      return;
    }
    att.hash = hash; att.seen = now;
    ws.serializeAttachment(att);
    for (const w of this.sockets()) if (w !== ws && attOf(w).hash === hash) this.close(w, CLOSE.replaced, 'replaced');
    await this.apply(r);
  }

  async debug(ws, att, seat, msg, now) {
    if (!att.debug || !this.hooks) { this.error(ws, 'bad_request', seat, now); return; }
    let room = this.room;
    if (msg.seed !== undefined) this.rng = msg.seed >>> 0;
    if (msg.shift !== undefined) room = M.debugShift(room, msg.shift).room;
    if (msg.clocks !== undefined) room = M.debugClocks(room, {clocks: msg.clocks, now}).room;
    if (msg.board !== undefined) room = M.debugBoard(room, {board: msg.board, now}).room;
    await this.apply({room, out: []});
    this.reply(ws, {t: 'debug', ok: true, now, v: this.room ? this.room.v : 0});
  }

  async webSocketClose(ws, code, reason) {
    const t0 = performance.now();
    if (attOf(ws).spectator) { this.close(ws, code, reason); return; }
    try { await this.lost(ws); } catch (e) { console.error('close failed', e && e.stack || e); }
    console.log(`CMTIME close ${(performance.now() - t0).toFixed(3)}`);
  }

  async webSocketError(ws) {
    try { await this.lost(ws); } catch (e) { console.error('error handler failed', e && e.stack || e); }
  }

  async alarm() {
    const t0 = performance.now();
    const now = Date.now();
    this.alarmAt = null; // the alarm that fired is gone; apply() sets the next one
    let rules = null, chunked = '';
    try {
      if (!this.room) { await this.ctx.storage.deleteAll(); return; }
      const playing = this.room.state === 'playing';
      if (playing || this.randomWaiting(this.room, now)) {
        for (const ws of this.sockets()) {
          const att = attOf(ws);
          if (playing ? !att.hash && !att.spectator : att.hash !== this.room.seats.White.hash) continue;
          if (this.socketStale(ws, att, now)) {
            this.close(ws, 1001, 'timeout');
            await this.lost(ws);
            if (!this.room) return;
          }
        }
      }
      // A pending end check (match.js "End check"): this alarm checks the next chunk of cards.
      if (this.room.pending) chunked = ` chunk ${Math.min(M.pendingBatch(this.room, this.chunk), this.room.pending.cards.length)}`;
      const t1 = performance.now();
      const r = M.alarm(this.room, {now, random: () => this.random(), chunk: this.chunk});
      rules = performance.now() - t1;
      await this.apply(r);
    } finally {
      console.log(`CMTIME alarm ${(performance.now() - t0).toFixed(3)}` + (rules == null ? '' : ` rules ${rules.toFixed(3)}`) + chunked);
    }
  }
}

