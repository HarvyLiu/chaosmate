// Worker entry (docs/design/online.md sections 2, 3.3, 3.4): routing, Origin, protocol version and
// Gate checks, then the Room Durable Object. Endpoints:
//   POST /api/rooms                 {p, settings, nickname?} -> 201 {code, seat: 'White', token}
//   POST /api/rooms/:code/join      {p, nickname?} -> 200 {code, seat, token, settings}
//   POST /api/rooms/random/join    {p, engine, settings, nickname?} -> 200 {code, seat, token, settings}
//   GET  /api/rooms/:code/ws?p=1    Upgrade       -> 101 (then `hello` within 10 s); subprotocols
//                                   ['cm1', 'tok.<token>'] offered, 'cm1' answered (protocol.js)
//   GET  /api/rooms/:code/watch?p=1&engine=<hash>  Upgrade as a read-only spectator (no seat token).
//   GET  /api/watch/{random|id}?p=1&engine=<hash>  Discover or reconnect to an active public match.
// HTTP errors are JSON {code, message[, retryAfter]}. On the socket path a wrong `p` and an unknown
// or closed room are answered by a socket that sends `error` and closes 4001 / 4004, because a
// browser cannot read the status of a refused upgrade.
import {P, CLOSE, validSettings, parseNickname, offeredProtocols, protocolHeaders, settingsKey} from './protocol.js';
import {newCode, newToken, hashToken, parseCode, TOKEN_RE} from './codes.js';
import {gateStub, ipKey, publicWatchStub, randomRoomStub} from './gate.js';
import {ENGINE_HASH} from './gen/engine.js';

export {Room} from './room.js';
export {Gate} from './gate.js';

const CODE_TRIES = 8;
const DISCOVERY_TRIES = 8;
const MAX_BODY = 4096;
const TOO_BIG = Symbol('too big');
const COPY = {
  bad_request: 'That request is not valid.',
  protocol: 'This page is out of date - reload',
  bad_settings: 'Those room settings are not valid.',
  bad_nickname: 'Use up to 16 characters in a nickname.',
  not_found: 'That room is not open.',
  rate_limited: 'Too many tries - wait a moment.',
  no_code: 'No free room code - try again.',
  server: 'Server error',
  outdated: 'A new version is out. Reload to watch.',
  watch_unavailable: 'This match is unavailable to watch.',
  no_waiting_rooms: 'No waiting rooms match your settings.',
  no_public_matches: 'No public matches are active right now.',
  public_match_ended: 'This public match is no longer available.',
  origin: 'This page may not use the server.'
};

// ---- Origin ----
export function originAllowed(origin, env) {
  if (!origin) return false;
  if (origin === 'null') return env.ALLOW_FILE_ORIGIN === '1';
  for (const raw of String(env.ALLOWED_ORIGINS || '').split(',')) {
    const rule = raw.trim();
    if (!rule) continue;
    if (rule === origin) return true;
    if (rule.endsWith(':*')) {
      const base = rule.slice(0, -2);
      if (origin === base || (origin.startsWith(base + ':') && /^\d{1,5}$/.test(origin.slice(base.length + 1)))) return true;
    }
  }
  return false;
}

function cors(origin) {
  return {'Access-Control-Allow-Origin': origin, 'Vary': 'Origin'};
}

function json(status, body, origin) {
  return new Response(JSON.stringify(body), {status, headers: {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(origin ? cors(origin) : {})}});
}

const fail = (status, code, origin, extra) => json(status, {code, message: COPY[code] || code, ...extra}, origin);

// A socket that says why and closes at once (browsers see only close codes, not HTTP statuses).
function refuseSocket(request, closeCode, code, reason) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  if (code) server.send(JSON.stringify({t: 'error', code, message: COPY[code] || code, v: 0}));
  server.close(closeCode, reason);
  return new Response(null, {status: 101, webSocket: client, headers: protocolHeaders(request.headers.get('Sec-WebSocket-Protocol'))});
}

// Reads at most MAX_BODY bytes: a declared or streamed larger body is refused without buffering it.
async function readBody(request) {
  const declared = request.headers.get('Content-Length');
  if (declared != null && !(Number(declared) <= MAX_BODY)) return TOO_BIG;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) { reader.cancel().catch(() => {}); return TOO_BIG; }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { bytes.set(p, at); at += p.byteLength; }
  const text = new TextDecoder().decode(bytes);
  try {
    const body = JSON.parse(text);
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch { return null; }
}

const roomStub = (env, code) => env.ROOM.get(env.ROOM.idFromName(code));

async function limited(env, key, kind, origin) {
  const verdict = await gateStub(env, key).check(key, kind);
  return verdict.ok ? null : fail(429, 'rate_limited', origin, {retryAfter: verdict.retryAfter});
}

// ---- handlers ----
async function create(request, env, origin, key) {
  const stop = await limited(env, key, 'create', origin);
  if (stop) return stop;
  const body = await readBody(request);
  if (body === TOO_BIG) return fail(413, 'bad_request', origin);
  if (!body) return fail(400, 'bad_request', origin);
  if (body.p !== P) return fail(426, 'protocol', origin);
  const settings = validSettings(body.settings);
  if (!settings) return fail(400, 'bad_settings', origin);
  const nickname = parseNickname(body.nickname);
  if (nickname === null) return fail(400, 'bad_nickname', origin);
  for (let i = 0; i < CODE_TRIES; i++) {
    const code = newCode(), token = newToken();
    const r = await roomStub(env, code).claim({code, settings, hash: await hashToken(token), nickname});
    if (r.ok) return json(201, {code, seat: 'White', token}, origin);
  }
  return fail(503, 'no_code', origin);
}

async function join(request, env, origin, key, rawCode) {
  const stop = await limited(env, key, 'join', origin);
  if (stop) return stop;
  const body = await readBody(request);
  if (body === TOO_BIG) return fail(413, 'bad_request', origin);
  if (!body) return fail(400, 'bad_request', origin);
  if (body.p !== P) return fail(426, 'protocol', origin);
  const parsed = parseCode(rawCode);
  if (!parsed.ok) return json(400, {code: 'bad_code', message: parsed.message}, origin);
  const nickname = parseNickname(body.nickname);
  if (nickname === null) return fail(400, 'bad_nickname', origin);
  const token = newToken();
  const r = await roomStub(env, parsed.code).join({hash: await hashToken(token), nickname});
  if (!r.ok) {
    await gateStub(env, key).failedJoin();
    return fail(404, 'not_found', origin);
  }
  return json(200, {code: parsed.code, seat: r.seat, token, settings: r.settings}, origin);
}

async function joinRandom(request, env, origin, key) {
  const stop = await limited(env, key, 'randomJoin', origin);
  if (stop) return stop;
  const body = await readBody(request);
  if (body === TOO_BIG) return fail(413, 'bad_request', origin);
  if (!body) return fail(400, 'bad_request', origin);
  if (body.p !== P) return fail(426, 'protocol', origin);
  if (body.engine !== ENGINE_HASH) return fail(409, 'outdated', origin, {message: 'A new version is out. Reload to play.'});
  const settings = validSettings(body.settings);
  if (!settings) return fail(400, 'bad_settings', origin);
  const nickname = parseNickname(body.nickname);
  if (nickname === null) return fail(400, 'bad_nickname', origin);

  const matchKey = settingsKey(settings);
  const {candidates} = await randomRoomStub(env, matchKey).sampleLeases(DISCOVERY_TRIES);
  if (candidates.length) {
    const token = newToken(), hash = await hashToken(token);
    for (const {id, room} of candidates) {
      const r = await env.ROOM.get(env.ROOM.idFromString(room)).join({hash, nickname, random: {id, matchKey}});
      if (r.ok) return json(200, {code: r.code, seat: r.seat, token, settings: r.settings}, origin);
    }
  }
  return fail(404, 'no_waiting_rooms', origin);
}

async function upgrade(request, env, origin, key, rawCode, url) {
  if (request.headers.get('Upgrade') !== 'websocket') return fail(426, 'bad_request', null);
  const parsed = parseCode(rawCode);
  if (!parsed.ok) return json(400, {code: 'bad_code', message: parsed.message});
  if (url.searchParams.get('p') !== String(P)) return refuseSocket(request, CLOSE.protocol, 'protocol', 'protocol');
  const watching = /\/watch\/?$/.test(url.pathname);
  if (watching && url.searchParams.get('engine') !== ENGINE_HASH) return refuseSocket(request, CLOSE.protocol, 'outdated', 'outdated');
  const room = roomStub(env, parsed.code);
  const verdict = await gateStub(env, key).check(key, 'upgrade');
  if (!verdict.ok) {
    // Past this address's failed-join budget only a seated player's reconnect gets through: its seat token
    // rides in the subprotocol list and the Room checks the hash. An unknown code and a live code
    // without a valid token get the same 429, so there is still no oracle for live codes.
    const token = !watching && verdict.budget ? offeredProtocols(request.headers.get('Sec-WebSocket-Protocol')).token : null;
    const seated = token ? await room.seated({hash: await hashToken(token)}) : false;
    if (!seated) return watching ? refuseSocket(request, CLOSE.rate_limited, 'rate_limited', 'rate_limited') :
      fail(429, 'rate_limited', null, {retryAfter: verdict.retryAfter});
  }
  const res = await room.fetch(watching ? watchRequest(url, request, key) : request);
  if (!watching && res.status === 429) return fail(429, 'rate_limited', null, {retryAfter: 10});
  if (watching && res.status === 429) return refuseSocket(request, CLOSE.rate_limited, 'rate_limited', 'rate_limited');
  if (res.status === 404) { // counts like a failed join, so /ws cannot list live codes past the budget
    await gateStub(env, key).failedJoin();
    return refuseSocket(request, CLOSE.gone, watching ? 'watch_unavailable' : null, 'gone');
  }
  return res;
}

function watchRequest(url, request, key) {
  const copy = new Request(url, request);
  copy.headers.set('X-Chaosmate-Watch-Key', key);
  return copy;
}

async function upgradePublicWatch(request, env, key, destination, url) {
  if (request.headers.get('Upgrade') !== 'websocket') return fail(426, 'bad_request', null);
  if (url.searchParams.get('p') !== String(P)) return refuseSocket(request, CLOSE.protocol, 'protocol', 'protocol');
  if (url.searchParams.get('engine') !== ENGINE_HASH) return refuseSocket(request, CLOSE.protocol, 'outdated', 'outdated');
  if (!(await gateStub(env, key).check(key, 'publicWatch')).ok) {
    return refuseSocket(request, CLOSE.rate_limited, 'rate_limited', 'rate_limited');
  }
  const directory = publicWatchStub(env), random = destination === 'random';
  let candidates, more = false;
  if (random) ({candidates, more} = await directory.sampleLeases(DISCOVERY_TRIES));
  else {
    const room = await directory.publicWatchRoom(destination);
    candidates = room ? [{id: destination, room}] : [];
  }
  let full = false;
  for (const {id, room} of candidates) {
    url.pathname = `/api/watch/${id}`;
    const result = await env.ROOM.get(env.ROOM.idFromString(room)).fetch(watchRequest(url, request, key));
    if (result.status === 101) return result;
    if (result.status === 404) await directory.retireLease(id);
    else if (result.status === 429) full = true;
    else throw new Error('Unexpected public watch upgrade response');
  }
  if (full || more) return refuseSocket(request, CLOSE.rate_limited, 'rate_limited', 'rate_limited');
  const error = random ? 'no_public_matches' : 'public_match_ended';
  return refuseSocket(request, CLOSE.gone, error, 'gone');
}

async function route(request, env) {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/api/engine') {
    return Response.json({engine: ENGINE_HASH}, {headers: {'Cache-Control': 'no-store'}});
  }
  const m = url.pathname.match(/^\/api\/rooms(?:\/([^/]{1,64})\/(join|ws|watch))?\/?$/);
  const publicWatch = url.pathname.match(/^\/api\/watch\/([A-Za-z0-9_-]{1,22})\/?$/)?.[1];
  if (!m && publicWatch !== 'random' && !TOKEN_RE.test(publicWatch || '')) return fail(404, 'not_found', null);
  const [, rawCode, action] = m || [];
  const origin = request.headers.get('Origin');
  const ok = originAllowed(origin, env);
  const isWs = !!publicWatch || action === 'ws' || action === 'watch';
  if (request.method === 'OPTIONS' && !isWs) {
    if (!ok) return new Response(null, {status: 403});
    return new Response(null, {status: 204, headers: {...cors(origin), 'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '600'}});
  }
  if (!ok) return json(403, {code: 'bad_request', message: COPY.origin});
  const key = await ipKey(request.headers.get('CF-Connecting-IP'), env.GATE_KEY);
  if (isWs) {
    if (request.method !== 'GET') return fail(405, 'bad_request', null);
    return publicWatch ? upgradePublicWatch(request, env, key, publicWatch, url) : upgrade(request, env, origin, key, rawCode, url);
  }
  if (request.method !== 'POST') return fail(405, 'bad_request', origin);
  if (action === 'join' && rawCode === 'random') return joinRandom(request, env, origin, key);
  return action === 'join' ? join(request, env, origin, key, rawCode) : create(request, env, origin, key);
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (e) {
      console.error('worker failed', e && e.stack || e);
      const origin = request.headers.get('Origin');
      return fail(500, 'server', originAllowed(origin, env) ? origin : null);
    }
  }
};
