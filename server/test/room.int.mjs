// Room integration test (docs/design/online.md section 8 "Room integration"): `npm run test:int`.
// Starts `wrangler dev` (local, no account) with TEST_HOOKS=1 and ALLOW_FILE_ORIGIN=1 on port 8787,
// drives it with Node's global WebSocket and fetch, and always stops wrangler in a `finally`.
// Waits of 30 s / 120 s / 15 min / 4 h use `debug shift` (TEST_HOOKS only) instead of real time.
// Each scenario uses its own loopback address in CF-Connecting-IP (wrangler dev passes the header
// through), so the per-IP Gate limits do not interfere.
import {spawn, execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import net from 'node:net';
import http from 'node:http';
import assert from 'node:assert/strict';
import {makeDecks, cards, ENGINE_HASH, LAWFUL, legal, ending, resolveMove, castOutcomes} from '../src/gen/engine.js';
import {deckFor, mulberry32} from './helpers/harness.mjs';
import {CHUNK, LAW_CHUNK} from '../src/match.js';
import {validDeck} from '../src/protocol.js';
import {ALPHABET, CODE_COPY} from '../src/codes.js';

const SERVER = dirname(dirname(fileURLToPath(import.meta.url)));
const PORT = 8787;
const HTTP = `http://127.0.0.1:${PORT}`, WS = `ws://127.0.0.1:${PORT}`;
const ORIGIN = 'http://localhost:5500';
const LIVE_STALE_MS = 3000; // TEST_HOOKS-only override of the 45 s liveness threshold
const MIN = 60000;
const BLITZ = {format: 'Blitz', preset: 'Standard'};
const RAPID = {format: 'Rapid', preset: 'Standard'};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sq = name => 'abcdefgh'.indexOf(name[0]) + 8 * (8 - Number(name[1]));
const starter = settings => makeDecks(settings).starter();

let ipSeq = 1;
const nextIp = () => { ipSeq++; return `127.0.${ipSeq >> 8}.${ipSeq & 255}`; };

// ---- wrangler ----
const logs = [];
let child = null, persist = null;

function portBusy(port) {
  return new Promise(resolve => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });
}

// extra: more --var NAME:value pairs (the CPU baseline run adds END_CHUNK:0, TEST_HOOKS only).
async function startWrangler(extra = []) {
  if (await portBusy(PORT)) throw new Error(`port ${PORT} is busy: stop the other wrangler dev first`);
  persist = mkdtempSync(join(tmpdir(), 'cm-int-'));
  const mark = logs.length;
  const bin = join(SERVER, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  child = spawn(process.execPath, [bin, 'dev', '--port', String(PORT), '--ip', '127.0.0.1',
    '--var', 'TEST_HOOKS:1', '--var', 'ALLOW_FILE_ORIGIN:1', '--var', `LIVE_STALE_MS:${LIVE_STALE_MS}`, ...extra.flatMap(v => ['--var', v]),
    '--persist-to', persist, '--show-interactive-dev-session=false', '--log-level', 'log'],
  {cwd: SERVER, env: {...process.env, NO_COLOR: '1', CI: '1'}, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32'});
  let tail = '';
  const onData = d => {
    tail += d.toString();
    const lines = tail.split(/\r?\n/);
    tail = lines.pop();
    logs.push(...lines);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    if (child.exitCode != null) throw new Error('wrangler exited:\n' + logs.slice(-20).join('\n'));
    if (logs.slice(mark).some(l => l.includes('Ready on'))) return;
    await sleep(250);
  }
  throw new Error('wrangler did not start:\n' + logs.slice(-20).join('\n'));
}

async function stopWrangler() {
  if (child && child.exitCode == null) {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], {stdio: 'ignore'});
      else process.kill(-child.pid, 'SIGTERM');
    } catch {}
    for (let i = 0; i < 40 && child.exitCode == null; i++) await sleep(100);
  }
  if (persist) for (let i = 0; i < 10; i++) {
    try { rmSync(persist, {recursive: true, force: true}); break; } catch { await sleep(300); }
  }
}

// ---- HTTP ----
async function post(path, body, {ip = nextIp(), origin = ORIGIN, raw} = {}) {
  const headers = {'content-type': 'application/json', 'CF-Connecting-IP': ip};
  if (origin) headers.Origin = origin;
  const res = await fetch(HTTP + path, {method: 'POST', headers, body: raw !== undefined ? raw : JSON.stringify(body)});
  const data = await res.json().catch(() => null);
  return {status: res.status, body: data, acao: res.headers.get('access-control-allow-origin')};
}

// -> {status, protocol (answered Sec-WebSocket-Protocol or null), body (parsed JSON of a refusal or null)}
function upgradeInfo(path, headers = {}) {
  return new Promise(resolve => {
    const req = http.request({host: '127.0.0.1', port: PORT, path, headers: {
      Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': randomBytes(16).toString('base64'), ...headers}});
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve({status: res.statusCode, protocol: res.headers['sec-websocket-protocol'] || null, body: null}); });
    req.on('response', res => {
      let text = '';
      res.on('data', d => { text += d; });
      res.on('end', () => { let body = null; try { body = JSON.parse(text); } catch {} resolve({status: res.statusCode, protocol: null, body}); });
    });
    req.on('error', e => resolve({status: 'error ' + e.message, protocol: null, body: null}));
    req.end();
  });
}
const rawUpgrade = async (path, headers) => (await upgradeInfo(path, headers)).status;
const tokProto = token => ({'Sec-WebSocket-Protocol': 'cm1, tok.' + token});

// ---- socket client ----
// Like app/core/online.js, a client with a token offers subprotocols ['cm1', 'tok.<token>'].
class Client {
  constructor(code, {token = null, ip = '127.0.0.1', origin = 'null', ping = true, p = 1, engine = ENGINE_HASH, watch = false, publicWatch = false,
    protocols = token ? ['cm1', 'tok.' + token] : undefined} = {}) {
    this.code = code; this.token = token; this.queue = []; this.all = []; this.waiters = [];
    this.closed = new Promise(r => { this.onClosed = r; });
    this.closeInfo = null;
    const headers = {'CF-Connecting-IP': ip};
    if (origin) headers.Origin = origin;
    const endpoint = watch ? `watch?p=${p}&engine=${engine}` : `ws?p=${p}`;
    const path = publicWatch ? `/api/watch/${code}?p=${p}&engine=${engine}` : `/api/rooms/${code}/${endpoint}`;
    this.ws = new WebSocket(WS + path, protocols ? {headers, protocols} : {headers});
    this.ws.onmessage = e => {
      if (e.data === 'pong') { this.pongs = (this.pongs || 0) + 1; return; }
      const msg = JSON.parse(e.data);
      msg._at = performance.now();
      this.all.push(msg); this.queue.push(msg); this.wake();
    };
    this.ws.onclose = e => {
      this.closeInfo = {code: e.code, reason: e.reason}; clearInterval(this.pinger); this.onClosed(this.closeInfo); this.wake(); };
    this.opened = new Promise(resolve => {
      this.ws.onopen = () => {
        if (token) this.send(engine ? {t: 'hello', token, engine} : {t: 'hello', token});
        if (ping) this.pinger = setInterval(() => { try { this.ws.send('ping'); } catch {} }, 1000);
        resolve(true);
      };
      this.ws.onerror = () => resolve(false);
    });
  }
  wake() { const w = this.waiters; this.waiters = []; w.forEach(f => f()); }
  send(obj) { this.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); }
  // Next message matching pred; drops the queue up to and including it.
  async next(pred = () => true, ms = 5000, what = 'message') {
    const t0 = Date.now();
    for (;;) {
      const i = this.queue.findIndex(pred);
      if (i >= 0) { const m = this.queue[i]; this.queue.splice(0, i + 1); return m; }
      if (this.closeInfo) throw new Error(`${what}: socket closed ${JSON.stringify(this.closeInfo)}; queue ${JSON.stringify(this.queue).slice(0, 400)}`);
      const left = ms - (Date.now() - t0);
      if (left <= 0) throw new Error(`timeout waiting for ${what}; queue ${JSON.stringify(this.queue).slice(0, 400)}`);
      await new Promise(r => { this.waiters.push(r); setTimeout(r, left); });
    }
  }
  t(type, ms) { return this.next(m => m.t === type, ms, type); }
  over(ms) { return this.next(m => m.t === 'update' && m.events.some(e => e.name === 'over'), ms, 'update [over]'); }
  async closedWith(code, ms = 5000) {
    const info = await Promise.race([this.closed, sleep(ms).then(() => null)]);
    assert.ok(info, `socket not closed within ${ms} ms (wanted ${code})`);
    assert.equal(info.code, code, `close code ${JSON.stringify(info)}`);
    return info;
  }
  // A rejected intent: `error` with this code, and the very next message is a fresh `welcome`.
  async rejected(code) {
    const err = await this.t('error');
    assert.equal(err.code, code, `error code (${err.message})`);
    assert.equal(typeof err.message, 'string');
    const w = await this.next(() => true, 5000, 'welcome after error');
    assert.equal(w.t, 'welcome', 'a rejected intent is followed by welcome');
    return w;
  }
  async debug(fields) { this.send({t: 'debug', ...fields}); return this.t('debug'); }
  close() { clearInterval(this.pinger); try { this.ws.close(1000); } catch {} }
}

const clients = [];
function connect(code, opts) { const c = new Client(code, opts); clients.push(c); return c; }

async function createRoom(settings = BLITZ) {
  const ip = nextIp();
  const r = await post('/api/rooms', {p: 1, settings}, {ip});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {code: r.body.code, token: r.body.token, ip};
}

// Creator (White) and joiner (Black), both said hello. seed: TEST_HOOKS RNG seed set before start.
async function pair(settings = BLITZ, {seed, pingB = true} = {}) {
  const c = await createRoom(settings);
  const A = connect(c.code, {token: c.token, ip: c.ip});
  await A.t('welcome');
  if (seed != null) await A.debug({seed});
  // The joiner gets its own address too: back-to-back games (the CPU cases) would otherwise spend the
  // per-IP upgrade limit of 127.0.0.1.
  const ipB = nextIp();
  const j = await post(`/api/rooms/${c.code}/join`, {p: 1}, {ip: ipB});
  assert.equal(j.status, 200, JSON.stringify(j.body));
  const B = connect(c.code, {token: j.body.token, ping: pingB, ip: ipB});
  await B.t('welcome');
  return {code: c.code, A, B, tokA: c.token, tokB: j.body.token};
}

async function begin(room, deckA = starter(BLITZ), deckB = starter(BLITZ)) {
  room.A.send({t: 'ready', deck: deckA});
  room.B.send({t: 'ready', deck: deckB});
  const isStart = m => m.t === 'update' && m.events.some(e => e.name === 'start');
  const [a, b] = [await room.A.next(isStart, 5000, 'start'), await room.B.next(isStart, 5000, 'start')];
  return [a, b];
}

async function move(mover, other, v, from, to, card = null) {
  mover.send({t: 'move', v, from: sq(from), to: sq(to), card, promo: null});
  const a = await mover.t('update'), b = await other.t('update');
  assert.equal(a.v, v + 1); assert.equal(b.v, v + 1);
  return [a, b];
}

// Card ids may appear only in these fields of a message to a seat (draw ids only for its own draws).
const ALLOWED = [/^view\.hand\.\d+$/, /^events\.\d+\.name$/, /^view\.phase$/, /^view\.world$/, /^view\.s\.mode$/, /^view\.s\.laws\.\d+$/, /^view\.s\.lastMove\.law\.replaces$/,
  /^view\.lastMove\.(card|world)$/, /^view\.history\.\d+\.card$/, /^events\.\d+\.detail\.(card|id)$/, /^view\.used\.(White|Black)\.\d+$/,
  /^view\.s\.status\.\d+\.power$/, /^(view\.(s\.lastMove|lastMove|history\.\d+)|events\.\d+\.detail)\.bomb\.\d+\.power$/];
function audit(msg, seat) {
  const walk = (x, path) => {
    if (typeof x === 'string' && Object.hasOwn(cards, x)) assert.ok(ALLOWED.some(re => re.test(path)), `card id ${x} at ${path}`);
    if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) {
      assert.ok(!['hands', 'decks', 'deck', 'choices', 'hash', 'token'].includes(k), `field ${k} at ${path}`);
      walk(v, path ? path + '.' + k : k);
    }
  };
  walk(msg, '');
  for (const e of msg.events || []) if (e.name === 'draw' && e.detail.seat !== seat) assert.equal(e.detail.id, null, 'opponent draw redacted');
}

// ---- scenarios ----
const cases = [];
const it = (name, fn) => cases.push({name, fn});

it('origin, CORS and protocol checks', async () => {
  const settings = BLITZ;
  assert.equal((await post('/api/rooms', {p: 1, settings}, {origin: null})).status, 403, 'no Origin');
  assert.equal((await post('/api/rooms', {p: 1, settings}, {origin: 'http://evil.example'})).status, 403, 'foreign Origin');
  assert.equal((await post('/api/rooms', {p: 1, settings}, {origin: 'https://localhost:5500'})).status, 403, 'https localhost not listed');
  assert.equal((await post('/api/rooms', {p: 1, settings}, {origin: 'http://localhost.evil.com:80'})).status, 403, 'lookalike host');
  const file = await post('/api/rooms', {p: 1, settings}, {origin: 'null'});
  assert.equal(file.status, 201, 'Origin null allowed with ALLOW_FILE_ORIGIN=1');
  assert.equal(file.acao, 'null');
  const local = await post('/api/rooms', {p: 1, settings}, {origin: 'http://127.0.0.1:9'});
  assert.equal(local.status, 201); assert.equal(local.acao, 'http://127.0.0.1:9');
  const engine = await fetch(HTTP + '/api/engine');
  assert.deepEqual(await engine.json(), {engine:ENGINE_HASH});
  const pre = await fetch(HTTP + '/api/rooms', {method: 'OPTIONS', headers: {Origin: 'http://localhost:3000',
    'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'}});
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'http://localhost:3000');
  assert.match(pre.headers.get('access-control-allow-headers'), /content-type/);
  const preBad = await fetch(HTTP + '/api/rooms', {method: 'OPTIONS', headers: {Origin: 'http://evil.example'}});
  assert.equal(preBad.status, 403);
  const p2 = await post('/api/rooms', {p: 2, settings});
  assert.equal(p2.status, 426); assert.equal(p2.body.code, 'protocol');
  assert.equal((await post('/api/rooms', {settings})).status, 426, 'missing p');
  assert.equal((await post(`/api/rooms/${local.body.code}/join`, {p: 2})).status, 426, 'join with p 2');
  const bs = await post('/api/rooms', {p: 1, settings: {format: 'blitz', preset: 'Standard'}});
  assert.equal(bs.status, 400); assert.equal(bs.body.code, 'bad_settings');
  assert.equal((await post('/api/rooms', null, {raw: '{not json'})).status, 400);
  const big = await post('/api/rooms', null, {raw: JSON.stringify({p: 1, settings, pad: 'x'.repeat(5000)})});
  assert.equal(big.status, 413, 'body over 4 KB (Content-Length)'); assert.equal(big.body.code, 'bad_request');
  const chunks = [new TextEncoder().encode('{"p":1,"pad":"'), new Uint8Array(5000).fill(120), new TextEncoder().encode('"}')];
  const streamed = await fetch(HTTP + '/api/rooms', {method: 'POST', duplex: 'half', headers: {'content-type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': nextIp()},
    body: new ReadableStream({pull(c) { const x = chunks.shift(); if (x) c.enqueue(x); else c.close(); }})});
  assert.equal(streamed.status, 413, 'streamed body over 4 KB (no Content-Length)');
  for (const bad of ['KX1T', 'KXIT', 'KXR']) {
    const r = await post(`/api/rooms/${bad}/join`, {p: 1});
    assert.equal(r.status, 400, bad); assert.equal(r.body.code, 'bad_code'); assert.equal(r.body.message, CODE_COPY);
  }
  assert.equal((await post('/api/nothing', {p: 1})).status, 404);
  // socket path
  const wsP2 = connect(local.body.code, {p: 2});
  const e = await wsP2.t('error');
  assert.equal(e.code, 'protocol');
  await wsP2.closedWith(4001);
  assert.equal(await rawUpgrade(`/api/rooms/${local.body.code}/ws?p=1`, {Origin: 'http://evil.example'}), 403, 'upgrade with foreign Origin');
  assert.equal(await rawUpgrade(`/api/rooms/${local.body.code}/ws?p=1`, {}), 403, 'upgrade with no Origin');
  assert.equal(await rawUpgrade(`/api/rooms/${local.body.code}/ws?p=1`, {Origin: 'http://localhost:8080'}), 101, 'upgrade from localhost');
  const gone = connect('QQQQ', {token: 'A'.repeat(22)});
  await gone.closedWith(4004);
});

it('create, join (good, full), hello, bad token, first frame must be hello', async () => {
  const c = await createRoom();
  assert.match(c.code, new RegExp(`^[${ALPHABET}]{4}$`));
  assert.match(c.token, /^[A-Za-z0-9_-]{22}$/);
  const dashed = c.code.slice(0, 2).toLowerCase() + '-' + c.code.slice(2).toLowerCase();
  const j = await post(`/api/rooms/${dashed}/join`, {p: 1});
  assert.equal(j.status, 200);
  assert.deepEqual({code: j.body.code, seat: j.body.seat, settings: j.body.settings}, {code: c.code, seat: 'Black', settings: {clock: 'game', ...BLITZ}}); // a request without clock is Classic
  const full = await post(`/api/rooms/${c.code}/join`, {p: 1});
  assert.equal(full.status, 404); assert.equal(full.body.code, 'not_found');
  const A = connect(c.code, {token: c.token, ip: c.ip});
  const w = await A.t('welcome');
  assert.equal(w.seat, 'White'); assert.equal(w.p, 1); assert.equal(w.code, c.code); assert.equal(w.view, null);
  assert.equal(w.lobby.state, 'ready'); assert.equal(w.lobby.seats.White.connected, true);
  const bad = connect(c.code, {token: 'B'.repeat(22)});
  assert.equal((await bad.t('error')).code, 'bad_token');
  await bad.closedWith(4003);
  const rude = connect(c.code);
  await rude.opened;
  rude.send({t: 'resign'});
  await rude.closedWith(4003);
  // Engine skew (chaos-engine design 3.5): another or no engine hash gets `outdated` and close 4001 before
  // the hello is processed, so the seat's own socket is untouched.
  for (const engine of ['00000000', null]) {
    const stale = connect(c.code, {token: c.token, ip: c.ip, engine});
    const e = await stale.t('error');
    assert.equal(e.code, 'outdated'); assert.equal(e.message, 'A new version is out. Reload to play.');
    await stale.closedWith(4001);
  }
  await sleep(200);
  assert.equal(A.closeInfo, null, 'the seated socket stays open');
});

it('joined seat freed when no hello arrives in 30 s', async () => {
  const c = await createRoom();
  const A = connect(c.code, {token: c.token, ip: c.ip});
  await A.t('welcome');
  const j = await post(`/api/rooms/${c.code}/join`, {p: 1});
  assert.equal(j.status, 200);
  await A.next(m => m.t === 'lobby' && m.lobby.seats.Black.taken, 5000, 'lobby with Black taken');
  await A.debug({shift: 31000});
  await A.next(m => m.t === 'lobby' && !m.lobby.seats.Black.taken && m.lobby.state === 'waiting', 5000, 'lobby with Black freed');
  const old = connect(c.code, {token: j.body.token});
  assert.equal((await old.t('error')).code, 'bad_token');
  await old.closedWith(4003);
  const again = await post(`/api/rooms/${c.code}/join`, {p: 1});
  assert.equal(again.status, 200, 'the code admits a new joiner');
});

it('socket with no hello is closed 4003 after 10 s', async () => {
  const c = await createRoom();
  const A = connect(c.code, {token: c.token, ip: c.ip});
  await A.t('welcome');
  const silent = connect(c.code);
  await silent.opened;
  await sleep(200);
  await A.debug({shift: 11000});
  // Local quirk: the close frame arrives at once (readyState 2), but Node reports the close only when
  // wrangler's proxy drops the TCP connection, about 10 s later, for a socket that never got a frame.
  await silent.closedWith(4003, 15000);
  assert.equal(A.closeInfo, null);
});

it('lobby expiry closes the room and deletes its storage', async () => {
  const c = await createRoom();
  const A = connect(c.code, {token: c.token, ip: c.ip});
  await A.t('welcome');
  const mark = logs.length;
  await A.debug({shift: 15 * MIN + 1000});
  const closed = await A.t('closed');
  assert.equal(closed.reason, 'expired');
  await A.closedWith(4004);
  const j = await post(`/api/rooms/${c.code}/join`, {p: 1});
  assert.equal(j.status, 404, 'expired room is not open');
  await sleep(300);
  const line = logs.slice(mark).find(l => l.includes(`CMSTORE ${c.code} `));
  assert.ok(line, 'CMSTORE log line');
  assert.match(line, /keys=0 alarm=null/);
  const late = connect(c.code, {token: c.token});
  await late.closedWith(4004);
});

// Blitz White deck with no card that escapes fool's mate (the starter holds boots, compass, mask...).
const SAFE_BLITZ = ['watch', 'tiptoe', 'relay', 'slip', 'leap', 'feint', 'lance', 'vault', 'echo', 'anchor'];

it('seeded game: start, redaction, rejections each followed by welcome, mate', async () => {
  assert.ok(validDeck(SAFE_BLITZ, BLITZ));
  const deck = SAFE_BLITZ, deckB = starter(BLITZ);
  const r = await pair(BLITZ, {seed: 42});
  const {A, B} = r;
  A.send({t: 'ready', deck: deck.slice(0, 5)});
  await A.rejected('bad_deck');
  A.send({t: 'ready', deck: Array(10).fill('duel')});
  await A.rejected('bad_deck');
  const [sa, sb] = await begin(r, deck, deckB);
  assert.equal(sa.v, 1);
  assert.deepEqual(sa.events, [{name: 'start', detail: {format: 'Blitz', preset: 'Standard', online: true}}]);
  assert.equal(sa.view.running, null); assert.equal(sa.startsIn, 0);
  assert.equal(sa.view.phase, 'play'); assert.deepEqual(sa.view.hand, []);
  assert.equal(sb.view.deckCount.White, 10);
  // rejections
  B.send({t: 'move', v: 1, from: sq('e7'), to: sq('e5'), card: null, promo: null});
  await B.rejected('not_your_turn');
  A.send({t: 'move', v: 1, from: sq('e2'), to: sq('e5'), card: null, promo: null});
  await A.rejected('illegal');
  A.send({t: 'move', v: 1, from: sq('e2'), to: sq('e4'), card: 'watch', promo: null});
  await A.rejected('illegal');
  A.send({t: 'move', v: 1, from: sq('e2'), to: sq('e4'), card: null, promo: 'q'});
  await A.rejected('illegal');
  A.send('{"t":"move","v":"1","from":52,"to":36}');
  await A.rejected('bad_request');
  A.send({t: 'castle'});
  await A.rejected('bad_request');
  A.send({t: 'hello', token: r.tokA, engine: ENGINE_HASH});
  await A.rejected('bad_request');
  A.send({t: 'ready', deck});
  await A.rejected('bad_request');
  // 1. f3: White sees its drawn card, Black sees id null
  const [a1, b1] = await move(A, B, 1, 'f2', 'f3');
  assert.deepEqual(a1.events.map(e => e.name), ['move', 'draw']);
  const drawnA = a1.events[1].detail.id;
  assert.equal(typeof drawnA, 'string');
  assert.equal(b1.events[1].detail.id, null);
  assert.deepEqual(a1.view.hand, [drawnA]);
  assert.equal(b1.view.hand.length, 0); assert.equal(b1.view.handCount.White, 1);
  assert.equal(a1.view.running, 'Black'); assert.ok(a1.startsIn > 0);
  // stale replay
  A.send({t: 'move', v: 1, from: sq('f2'), to: sq('f3'), card: null, promo: null});
  await A.rejected('stale');
  await move(B, A, 2, 'e7', 'e5');
  await move(A, B, 3, 'g2', 'g4');
  B.send({t: 'move', v: 4, from: sq('d8'), to: sq('h4'), card: null, promo: null});
  const [ea, eb] = [await A.over(), await B.over()];
  for (const m of [ea, eb]) {
    assert.equal(m.view.result, 'Black seat wins (Black army) \u00b7 checkmate');
    assert.equal(m.view.phase, 'over');
    assert.deepEqual(m.events.map(e => e.name), ['move', 'draw', 'over']);
  }
  // privacy (design section 8): card ids only in allowed fields; no hands, decks or duel choices
  for (const [c, seat] of [[A, 'White'], [B, 'Black']]) for (const m of c.all) audit(m, seat);
  // same seed, same decks: White's first draw is the same card
  const r2 = await pair(BLITZ, {seed: 42});
  await begin(r2, deck, deckB);
  const [a2] = await move(r2.A, r2.B, 1, 'f2', 'f3');
  assert.equal(a2.events[1].detail.id, drawnA, 'seeded shuffle is reproducible');
});

it('reconnect gives a welcome snapshot; socket replaced; opponent drop does not make a move stale', async () => {
  const r = await pair();
  await begin(r);
  const [a1] = await move(r.A, r.B, 1, 'e2', 'e4');
  // White drops; Black moves with the v it had before the drop
  r.A.close();
  const lb = await r.B.next(m => m.t === 'lobby' && !m.lobby.seats.White.connected, 5000, 'lobby White gone');
  assert.ok(lb.lobby.seats.White.graceUntil > Date.now() - 5000, 'grace started');
  r.B.send({t: 'move', v: 2, from: sq('e7'), to: sq('e5'), card: null, promo: null});
  const ub = await r.B.t('update');
  assert.equal(ub.v, 3, 'opponent drop did not make the move stale');
  // White comes back: welcome is the full snapshot
  const A2 = connect(r.code, {token: r.tokA});
  const w = await A2.t('welcome');
  assert.equal(A2.ws.protocol, 'cm1', 'the 101 answers subprotocol cm1');
  assert.equal(w.seat, 'White'); assert.equal(w.v, 3);
  assert.deepEqual(w.view.s, ub.view.s);
  assert.deepEqual(w.view.hand, a1.view.hand);
  assert.equal(w.lobby.seats.White.connected, true);
  const lb2 = await r.B.next(m => m.t === 'lobby' && m.lobby.seats.White.connected, 5000, 'lobby White back');
  assert.equal(lb2.lobby.seats.White.graceUntil, null);
  // a second socket with the same token replaces the first
  const A3 = connect(r.code, {token: r.tokA});
  await A3.t('welcome');
  await A2.closedWith(4000);
  await move(A3, r.B, 3, 'g1', 'f3');
});

it('frame flood is closed 4008; an oversized frame 1009', async () => {
  const r = await pair();
  for (let i = 0; i < 40; i++) { try { r.A.send({t: 'resign'}); } catch {} }
  await r.A.closedWith(4008);
  r.B.send('x'.repeat(5000));
  await r.B.closedWith(1009);
});

it('debug frames are refused from a non-loopback address', async () => {
  const c = await createRoom();
  const A = connect(c.code, {token: c.token, ip: '203.0.113.9'});
  await A.t('welcome');
  A.send({t: 'debug', seed: 1});
  await A.rejected('bad_request');
});

it('a match past 15 min and past 4 h of room age stays open', async () => {
  const r = await pair();
  await begin(r);
  const [opening] = await move(r.A, r.B, 1, 'e2', 'e4');
  await r.A.debug({shift: 4 * 60 * MIN + 16 * MIN, clocks: {White: 170000, Black: 170000}});
  await sleep(500);
  assert.equal(r.A.closeInfo, null); assert.equal(r.B.closeInfo, null);
  assert.ok(!r.A.all.some(m => m.t === 'closed' || (m.t === 'update' && m.events.some(e => e.name === 'over'))));
  const [a] = await move(r.B, r.A, opening.v, 'd7', 'd5');
  assert.equal(a.view.phase, 'play');
  r.A.send({t: 'resign'});
  await r.A.over();
});

it('flag falls by alarm with no traffic', async () => {
  const r = await pair();
  await begin(r);
  await move(r.A, r.B, 1, 'e2', 'e4');
  await r.A.debug({clocks: {White: 182000, Black: 800}});
  const t0 = Date.now();
  const [a, b] = [await r.A.over(4000), await r.B.over(4000)];
  assert.ok(Date.now() - t0 >= 600, 'not before the flag');
  for (const m of [a, b]) {
    assert.equal(m.view.result, 'White seat wins \u00b7 time');
    assert.deepEqual(m.events.map(e => e.name), ['over']);
    assert.equal(m.view.clocks.Black, 0);
  }
});

// Time control (docs/design/time-control.md): a spent Standard budget plays a random move by alarm.
it('Standard: a spent move budget plays a random legal move by alarm with no traffic', async () => {
  const STD = {clock: 'move', moveSec: 15, deckSize: 6, preset: 'Standard'};
  const r = await pair(STD);
  await begin(r, starter(STD), starter(STD));
  await r.A.debug({clocks: {White: 800, Black: 15000}});
  const t0 = Date.now();
  const m = await r.B.next(x => x.t === 'update' && x.events.some(e => e.name === 'move'), 4000, 'timeout move');
  assert.ok(Date.now() - t0 >= 600, 'not before the flag');
  assert.deepEqual([m.view.clock, m.view.moveSec, m.view.deckSize], ['move', 15, 6]);
  assert.deepEqual([m.view.lastMove.seat, m.view.lastMove.timeout, m.view.lastMove.card, m.view.result, m.view.running],
    ['White', true, null, '', 'Black']);
  assert.equal(m.view.clocks.White, 15000, 'the mover has a fresh budget');
});

it('grace expiry ends the match by abandonment; expiry closes with reason abandoned', async () => {
  const r = await pair();
  await begin(r);
  r.B.close();
  await r.A.next(m => m.t === 'lobby' && m.lobby.seats.Black.graceUntil, 5000, 'grace');
  await r.A.debug({shift: 121000});
  const o = await r.A.over();
  assert.equal(o.view.result, 'White seat wins \u00b7 abandoned');
  await r.A.debug({shift: 15 * MIN + 1000});
  assert.equal((await r.A.t('closed')).reason, 'abandoned');
  await r.A.closedWith(4004);
});

it('liveness: a silent socket is closed by the alarm and grace starts', async () => {
  const r = await pair(BLITZ, {pingB: false});
  await begin(r);
  await sleep(LIVE_STALE_MS + 800);
  await r.A.debug({shift: 31000, clocks: {White: 170000, Black: 170000}});
  const info = await r.B.closedWith(1001, 5000);
  assert.equal(info.reason, 'timeout');
  const lb = await r.A.next(m => m.t === 'lobby' && !m.lobby.seats.Black.connected, 5000, 'lobby Black gone');
  assert.ok(lb.lobby.seats.Black.graceUntil, 'grace started');
  assert.equal(r.A.closeInfo, null, 'the pinging socket stays open');
  assert.ok(r.A.pongs > 0, 'auto-response pong');
});

it('resign by the waiting seat, then rematch swaps colours', async () => {
  const r = await pair();
  await begin(r);
  r.B.send({t: 'resign'});
  const o = await r.A.over();
  assert.equal(o.view.result, 'White seat wins \u00b7 resignation');
  await r.B.over();
  const [sa, sb] = await begin(r);
  assert.equal(sa.v, 3); assert.equal(sb.v, 3);
  r.A.send({t: 'move', v: 3, from: sq('e2'), to: sq('e4'), card: null, promo: null});
  const w = await r.A.rejected('not_your_turn');
  assert.equal(w.seat, 'Black', 'creator is Black in match 2');
  await move(r.B, r.A, 3, 'e2', 'e4');
  const again = connect(r.code, {token: r.tokB});
  assert.equal((await again.t('welcome')).seat, 'White');
});

it('leave: joiner frees the seat in the lobby; creator leaving closes the room', async () => {
  const r = await pair();
  r.B.send({t: 'leave'});
  await r.B.closedWith(1000);
  await r.A.next(m => m.t === 'lobby' && !m.lobby.seats.Black.taken, 5000, 'Black freed');
  r.A.send({t: 'leave'});
  assert.equal((await r.A.t('closed')).reason, 'left');
  await r.A.closedWith(4004);
});

// 18-card White deck valid for Rapid Standard; with fool's mate on board none of these cards gives
// White a move (boots, retreat, compass, mask, tower and orbit would), so ending() scans all of them.
const CPU_DECK = ['watch', 'watch', 'tiptoe', 'relay', 'slip', 'leap', 'feint', 'lance', 'vault', 'ram',
  'echo', 'anchor', 'escort', 'tunnel', 'ferryman', 'mirror', 'tin', 'borrow'];
let cpuNote = '', cpuChunked = null;

// CMTIME lines (room.js): `move <ms> rules <ms>` per message; `alarm <ms> rules <ms> chunk <n>` per
// alarm that checked a chunk of the pending end check (match.js "End check").
const MOVE_RE = /CMTIME move ([\d.]+) rules ([\d.]+)/;
const CHUNK_RE = /CMTIME alarm ([\d.]+) rules ([\d.]+) chunk (\d+)/;
// One game to fool's mate with White holding 18 cards. chunked: the server runs the chunked end check
// (the mate then arrives through alarms, with no client frame after the move); false: END_CHUNK:0.
// board: a debug position loaded before the mate ({b, turn, laws, from, to}), else fool's mate.
async function cpuGame(chunked = true, board = null, deck = CPU_DECK) {
  const r = await pair(RAPID);
  await begin(r, deck, starter(RAPID));
  let v = 1;
  const rtt = [];
  const ply = async (mover, other, from, to) => {
    const t0 = performance.now();
    const [a] = await move(mover, other, v, from, to);
    rtt.push(a._at - t0);
    v++;
    return a;
  };
  for (let i = 0; i < 8; i++) {
    await ply(r.A, r.B, 'b1', 'a3'); await ply(r.B, r.A, 'b8', 'a6');
    await ply(r.A, r.B, 'a3', 'b1'); await ply(r.B, r.A, 'a6', 'b8');
  }
  await ply(r.A, r.B, 'f2', 'f3'); await ply(r.B, r.A, 'e7', 'e5');
  const last = await ply(r.A, r.B, 'g2', 'g4');
  assert.equal(last.view.hand.length, 18, 'White holds 18 cards');
  if (board) { const d = await r.A.debug({board: {b: board.b, turn: board.turn, laws: board.laws}}); assert.equal(d.v, v, 'debug board keeps the version'); }
  const mark = logs.length;
  const t0 = performance.now();
  r.B.send({t: 'move', v, from: board ? board.from : sq('d8'), to: board ? board.to : sq('h4'), card: null, promo: null, place: null});
  const u = await r.A.t('update');
  if (chunked) {
    assert.equal(u.v, v + 1); assert.equal(u.view.result, '', 'the move update: end check still pending');
    assert.deepStrictEqual(u.events.map(e => e.name), ['move', 'draw']);
  }
  const o = chunked ? await r.A.over(5000) : u;
  const rttMate = o._at - t0;
  assert.equal(o.v, v + (chunked ? 2 : 1));
  assert.deepStrictEqual(o.events.map(e => e.name), chunked ? ['over'] : ['move', 'draw', 'over']);
  assert.equal(o.view.result, 'Black seat wins (Black army) \u00b7 checkmate');
  assert.equal(o.view.clocks.White, u.view.clocks.White, 'White not charged for the pending time');
  const ob = await r.B.over();
  assert.equal(ob.view.result, o.view.result);
  // Pandemonium checks no cards at commit, then LAW_CHUNK cards per alarm.
  const hand = [...new Set(last.view.hand)];
  const want = !chunked ? 0 : board ? Math.ceil(hand.length / Math.min(CHUNK, LAW_CHUNK)) : Math.ceil((hand.length - CHUNK) / CHUNK);
  let line = null, chunks = [];
  for (let i = 0; i < 30; i++) {
    line = logs.slice(mark).find(l => MOVE_RE.test(l));
    chunks = logs.slice(mark).filter(l => CHUNK_RE.test(l));
    if (line && chunks.length >= want) break;
    await sleep(100);
  }
  assert.ok(line, 'mating move timing logged');
  assert.equal(chunks.length, want, 'alarm chunks logged');
  assert.equal(logs.slice(mark).filter(l => /^CMTIME (?!alarm|close)/.test(l)).length, 1, 'no client frame after the move');
  const [, total, rules] = line.match(MOVE_RE).map(Number);
  const alarms = chunks.map(l => l.match(CHUNK_RE)).map(m => ({total: Number(m[1]), rules: Number(m[2]), cards: Number(m[3])}));
  r.A.close(); r.B.close();
  return {total, rules, alarms, hand, rttMate, rttQuiet: rtt.slice().sort((x, y) => x - y)[rtt.length >> 1]};
}

const ms = x => x.toFixed(0);
it('CPU: mating move with a full Rapid hand of 18 (wrangler dev), the mate arrives through alarm chunks', async () => {
  assert.ok(validDeck(CPU_DECK, RAPID), 'CPU deck is valid');
  const runs = [];
  for (let i = 0; i < 5; i++) runs.push(await cpuGame());
  cpuChunked = runs;
  const quiet = logs.filter(l => MOVE_RE.test(l)).map(l => Number(l.match(MOVE_RE)[2]));
  cpuNote = 'chunked, 5 games: mating move rules ms ' + runs.map(x => ms(x.rules)).join('/') +
    ' (handler incl. storage ' + runs.map(x => ms(x.total)).join('/') + ')' +
    '; alarm chunks rules ms ' + runs.map(x => x.alarms.map(a => ms(a.rules)).join('+')).join(' / ') +
    ' (handler ' + runs.map(x => x.alarms.map(a => ms(a.total)).join('+')).join(' / ') + ')' +
    '; move to over at the client ' + runs.map(x => ms(x.rttMate)).join('/') +
    ` ms; quiet moves: round trip median ${runs[0].rttQuiet.toFixed(1)} ms, rules median ${quiet.sort((x, y) => x - y)[quiet.length >> 1]} ms`;
  console.log('# CPU ' + cpuNote);
});

// Worst case under Pandemonium (M3 stage 2): every law-able card that is not in White's hand is a law
// (the hand's own cards add moves only when they are not laws already), White holds 18 cards and is mated.
// Found by a seeded search over random boards; in Node the unchunked check took about 7 ms.
const LAW_BOARD = (() => {
  const b = Array(64).fill('');
  for (const [i, p] of [[0, 'k'], [7, 'b'], [9, 'p'], [11, 'P'], [13, 'p'], [14, 'p'], [15, 'P'], [18, 'P'], [20, 'n'], [22, 'p'], [27, 'P'],
    [28, 'P'], [38, 'b'], [40, 'n'], [42, 'r'], [43, 'B'], [47, 'q'], [52, 'p'], [53, 'p'], [54, 'r'], [55, 'P'], [63, 'K']]) b[i] = p;
  return {b, turn: 'Black', laws: [...LAWFUL].filter(id => !CPU_DECK.includes(id)), from: 47, to: 55};
})();
it('CPU: Pandemonium worst case, laws in force and a full Rapid hand of 18, the mate arrives through one-card alarm chunks', async () => {
  const runs = [];
  for (let i = 0; i < 5; i++) runs.push(await cpuGame(true, LAW_BOARD));
  const worst = Math.max(...runs.flatMap(x => [x.rules, ...x.alarms.map(a => a.rules)]));
  const worstTotal = Math.max(...runs.flatMap(x => [x.total, ...x.alarms.map(a => a.total)]));
  console.log(`# CPU laws (${LAW_BOARD.laws.length} laws), 5 games: mating move rules ms ${runs.map(x => ms(x.rules)).join('/')}; alarm chunks rules max per game ${runs.map(x => ms(Math.max(...x.alarms.map(a => a.rules)))).join('/')}; worst invocation rules ${worst.toFixed(1)} ms, handler incl. storage ${worstTotal.toFixed(1)} ms; move to over at the client ${runs.map(x => ms(x.rttMate)).join('/')} ms`);
  assert.ok(worst < 10, 'every invocation stays under the 10 ms CPU limit');
});

it('Split Crown survives a socket reconnect with one committed outcome and clears its pair state on rematch', async () => {
  const white = deckFor(BLITZ, ['split']), black = deckFor(BLITZ, ['snare']);
  function firstDraw(deck, random) {
    const shuffled = deck.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.at(-1);
  }
  let seed = 0;
  for (; seed < 10000; seed++) {
    const random = mulberry32(seed);
    const draws = [firstDraw(white, random), firstDraw(black, random)];
    if (draws[0] === 'split' && draws[1] === 'snare') break;
  }
  assert.ok(seed < 10000);
  const r = await pair(BLITZ, {seed});
  await begin(r, white, black);
  const [a1] = await move(r.A, r.B, 1, 'e2', 'e4');
  assert.deepEqual(a1.view.hand, ['split']);
  const [b1] = await move(r.B, r.A, 2, 'e7', 'e5');
  assert.deepEqual(b1.view.hand, ['snare']);
  await move(r.A, r.B, 3, 'g1', 'f3');
  r.B.send({t: 'move', v: 4, from: sq('b8'), to: sq('c6'), card: 'snare', place: sq('h6')});
  const a2 = await r.A.t('update'), b2 = await r.B.t('update');
  assert.equal(a2.v, 5);
  assert.ok(!a2.view.s.status?.some(x => x.kind === 'trap'));
  assert.ok(b2.view.s.status.some(x => x.kind === 'trap' && x.at === sq('h6')));
  await r.A.debug({seed: 74});
  const choices = castOutcomes(a2.view.s, sq('d1'), sq('d3'));
  const expected = {id: 1, ...choices[Math.floor(mulberry32(74)() * choices.length)]};
  r.A.send({t: 'cast', v: 5, from: sq('d1'), to: sq('d3'), cast: {at: 0, first: 'q', second: 'k'}});
  const a3 = await r.A.t('update'), b3 = await r.B.t('update');
  assert.equal(a3.v, 6); assert.equal(b3.v, 6);
  assert.deepEqual(a3.view.lastMove.split, expected);
  assert.deepEqual(b3.view.lastMove.split, expected);
  assert.equal(a3.events.filter(e => e.name === 'move').length, 1);
  assert.equal(a3.view.hand.includes('split'), false);
  assert.ok(!a3.view.s.status.some(x => x.kind === 'trap'));
  audit(a3, 'White'); audit(b3, 'Black');

  r.A.close();
  await r.B.next(m => m.t === 'lobby' && !m.lobby.seats.White.connected, 5000, 'White disconnected');
  const A = connect(r.code, {token: r.tokA});
  const w = await A.t('welcome');
  assert.equal(w.v, 6);
  assert.deepEqual(w.view.s, a3.view.s);
  assert.deepEqual(w.view.history.at(-1), {
    seq: 5, from: sq('d1'), to: expected.at, piece: 'Q', captured: '', card: 'split',
    outcome: null, promo: null, army: 'White', seat: 'White', action: 'cast', split: expected
  });
  assert.deepEqual(w.view.lastMove.split, expected);
  assert.equal(w.view.history.length, 5);
  audit(w, 'White');
  await move(r.B, A, 6, 'a7', 'a6');
  A.send({t: 'merge', v: 7, from: expected.at, to: sq('d1')});
  const merged = await A.t('update');
  await r.B.t('update');
  assert.equal(merged.v, 8);
  assert.equal(merged.view.s.b[sq('d1')], 'Q');
  assert.equal(merged.view.s.b[expected.at], '');
  assert.deepEqual(merged.view.lastMove.split, {id: 1});
  assert.equal(merged.view.lastMove.action, 'merge');
  A.send({t: 'resign'});
  await A.over(); await r.B.over();
  const [a, b] = await begin({...r, A}, white, black);
  for (const state of [a, b]) assert.equal(state.view.s.splitId, undefined);
  const next = connect(r.code, {token: r.tokA});
  assert.deepEqual((await next.t('welcome')).view.history, []);
});

it('Oblivion refusal synchronizes the ply, clock budget, and reconnect history', async () => {
  const settings = {clock: 'move', moveSec: 15, deckSize: 6, preset: 'Chaos', world: 'oblivion'};
  const room = await pair(settings);
  const {A, B} = room;
  const deck = starter(settings);
  const [opening] = await begin(room, deck, deck);
  assert.equal(opening.view.s.mode, 'oblivion');
  await move(A, B, 1, 'g1', 'f3');
  await move(B, A, 2, 'h7', 'h6');
  await A.debug({seed: 7, clocks: {White: 9600, Black: 15000}});
  const refusal = await move(A, B, 3, 'f3', 'g5');
  for (const message of refusal) {
    const {view} = message;
    assert.equal(message.events[0].detail.outcome, 'refused');
    assert.equal(view.s.b[sq('f3')], 'N');
    assert.equal(view.s.b[sq('g5')], '');
    assert.equal(view.running, 'Black');
    assert.equal(view.clocks.White, 15000);
    assert.equal(view.handCount.White, 2);
  }
  A.close();
  const next = connect(room.code, {token: room.tokA});
  const {view} = await next.t('welcome');
  assert.equal(view.history.length, 3);
  assert.equal(view.history[2].outcome, 'refused');
  assert.deepEqual(view.s.b, refusal[0].view.s.b);
  next.send({t: 'resign'});
  await B.over();
});

it('Nuclear Bomb synchronizes the pawn wipe, permanent powers, and closed throne through reconnect', async () => {
  const settings = {clock: 'move', moveSec: 15, deckSize: 6, preset: 'Chaos', world: 'hill'};
  const white = deckFor(settings, ['bomb']), black = starter(settings);
  const seed = 13;
  // Fisher-Yates puts this slot at the top on the first swap.
  const top = Math.floor(mulberry32(seed)() * white.length), bomb = white.indexOf('bomb');
  [white[top], white[bomb]] = [white[bomb], white[top]];
  const room = await pair(settings, {seed});
  const {A, B} = room;
  await begin(room, white, black);
  const [draw] = await move(A, B, 1, 'e2', 'e4');
  assert.deepEqual(draw.view.hand, ['bomb']);
  await move(B, A, 2, 'e7', 'e5');
  const [a, b] = await move(A, B, 3, 'g1', 'f3', 'bomb');
  for (const [message, seat] of [[a, 'White'], [b, 'Black']]) {
    audit(message, seat);
    const {view} = message;
    assert.equal(view.s.sealedCenter, true);
    assert.equal(view.s.mode, null);
    assert.deepEqual(view.s.losses, {Black: 8, White: 8});
    assert.equal(view.s.status.filter(x => x.kind === 'power').length, 16);
    assert.equal(view.lastMove.bomb.length, 16);
    assert.deepEqual(view.lastMove.wipe, {pawns: 16, linked: 0});
    const wipe = message.events.find(e => e.name === 'effect' && e.detail.kind === 'pawn-wipe').detail;
    assert.equal(wipe.pawns.length, 16);
    assert.deepEqual(wipe.linked, []);
    assert.equal(view.clocks.White, 15000);
    assert.deepEqual(view.s.status, a.view.s.status);
    assert.deepEqual(view.lastMove.bomb, a.view.lastMove.bomb);
  }
  A.close();
  const next = connect(room.code, {token: room.tokA});
  const welcome = await next.t('welcome');
  audit(welcome, 'White');
  assert.deepEqual(welcome.view.history[2].bomb, a.view.lastMove.bomb);
  assert.deepEqual(welcome.view.history[2].wipe, a.view.lastMove.wipe);
  assert.deepEqual(welcome.view.s, a.view.s);
  next.send({t: 'resign'});
  await B.over();
});

it('CPU: isolated Split Crown alarm checks all 32 landing squares with seven queens and a full hand', async () => {
  const deck = ['split', ...CPU_DECK.slice(1)];
  assert.ok(validDeck(deck, RAPID));
  const b = Array(64).fill('');
  for (const [at, p] of [['h5', 'K'], ['f5', 'k'], ['h8', 'r'], ['h7', 'b'],
    ...['a8', 'b8', 'd8', 'a7', 'b7', 'c7', 'c6'].map(at => [at, 'Q'])]) b[sq(at)] = p;
  const board = {b, turn: 'Black', laws: [...LAWFUL].filter(id => !deck.includes(id)), from: sq('h7'), to: sq('g6')};
  const engine = {...board, rights: '', ep: -1, mode: 'chaos'};
  assert.ok(legal(engine, board.from).includes(board.to));
  const mate = resolveMove(engine, board.from, board.to);
  assert.equal(mate.b.slice(32).filter(x => !x).length, 32);
  assert.equal(mate.b.filter(x => x === 'Q').length, 7);
  assert.equal(castOutcomes(mate, sq('d8')).length, 0);
  assert.equal(ending(mate, deck), 'Black wins \u00b7 checkmate');
  const runs = [];
  for (let i = 0; i < 5; i++) runs.push(await cpuGame(true, board, deck));
  const cast = runs.map(run => run.alarms[run.hand.indexOf('split')]);
  assert.ok(cast.every(x => x.cards === 1), 'each Split Crown scan has one card in its alarm');
  const worst = Math.max(...cast.map(x => x.rules));
  console.log(`# CPU Split Crown (32 landing squares, 7 queens, ${board.laws.length} laws): rules ${cast.map(x => ms(x.rules)).join('/')} ms, handler incl. storage ${cast.map(x => ms(x.total)).join('/')} ms, client move to mate ${runs.map(x => ms(x.rttMate)).join('/')} ms`);
  assert.ok(worst < 10, 'every Split Crown rules scan stays under the 10 ms CPU limit in local workerd');
});

it('per-IP limits: join 10/min, create 10/h, upgrades 30/min', async () => {
  const ip = nextIp();
  for (let i = 0; i < 10; i++) assert.equal((await post('/api/rooms/ZZZZ/join', {p: 1}, {ip})).status, 404);
  const j = await post('/api/rooms/ZZZZ/join', {p: 1}, {ip});
  assert.equal(j.status, 429); assert.equal(j.body.code, 'rate_limited'); assert.ok(j.body.retryAfter > 0 && j.body.retryAfter <= 60);
  const ip2 = nextIp();
  for (let i = 0; i < 10; i++) assert.equal((await post('/api/rooms', {p: 1, settings: BLITZ}, {ip: ip2})).status, 201);
  const c = await post('/api/rooms', {p: 1, settings: BLITZ}, {ip: ip2});
  assert.equal(c.status, 429); assert.ok(c.body.retryAfter > 3000, 'create window is an hour');
  const ip3 = nextIp(), live = (await createRoom()).code; // a live code: upgrades to unknown codes spend the global budget
  for (let i = 0; i < 30; i++) assert.equal(await rawUpgrade(`/api/rooms/${live}/ws?p=1`, {Origin: ORIGIN, 'CF-Connecting-IP': ip3}), 101);
  assert.equal(await rawUpgrade(`/api/rooms/${live}/ws?p=1`, {Origin: ORIGIN, 'CF-Connecting-IP': ip3}), 429);
  assert.equal(await rawUpgrade(`/api/rooms/${live}/ws?p=1`, {Origin: ORIGIN, 'CF-Connecting-IP': nextIp()}), 101, 'other IPs unaffected');
  // IPv6 addresses in one /64 share a key
  const v6 = n => `2001:db8:1:2::${n}`;
  for (let i = 0; i < 10; i++) await post('/api/rooms/ZZZZ/join', {p: 1}, {ip: v6(i + 1)});
  assert.equal((await post('/api/rooms/ZZZZ/join', {p: 1}, {ip: v6(99)})).status, 429, 'same /64');
  assert.equal((await post('/api/rooms/ZZZZ/join', {p: 1}, {ip: '2001:db8:1:3::1'})).status, 404, 'other /64');
});

it('watch by code has a separate read-only connection and leaves player state intact', async () => {
  const off = await pair();
  await begin(off);
  const blocked = connect(off.code, {watch: true, ip: nextIp()});
  assert.equal((await blocked.t('error')).code, 'watch_unavailable');
  await blocked.closedWith(4004);
  off.A.send({t: 'resign'});
  await off.B.over();

  const {A, B, code} = await pair();
  B.send({t: 'watchVisibility', visibility: 'code'});
  assert.equal((await B.rejected('bad_request')).lobby.watch, 'off');
  A.send({t: 'watchVisibility', visibility: 'code'});
  await A.next(m => m.t === 'lobby' && m.lobby.watch === 'code');
  const early = connect(code, {watch: true, ip: nextIp()});
  assert.equal((await early.t('error')).code, 'watch_unavailable');
  await early.closedWith(4004);
  const [start] = await begin({A, B});

  const guest = connect(code, {watch: true, ip: nextIp()});
  const welcome = await guest.t('welcome');
  assert.equal(welcome.v, start.v);
  assert.deepEqual(welcome.view.s.b, start.view.s.b);
  assert.ok(!Object.hasOwn(welcome, 'seat') && !Object.hasOwn(welcome, 'code'));
  assert.ok(!Object.hasOwn(welcome.view, 'hand'));
  guest.send({t: 'resign'});
  await guest.closedWith(4003);

  const refreshed = connect(code, {watch: true, ip: nextIp()});
  assert.equal((await refreshed.t('welcome')).v, start.v);
  const [ply] = await move(A, B, start.v, 'e2', 'e4');
  const spectatorPly = await refreshed.t('update');
  assert.equal(spectatorPly.v, ply.v);
  assert.deepEqual(spectatorPly.view.s.b, ply.view.s.b);
  assert.deepEqual(spectatorPly.events.map(e => e.name), ['move']);
  refreshed.close();
  await refreshed.closedWith(1000);

  const recovered = connect(code, {watch: true, ip: nextIp()});
  assert.deepEqual((await recovered.t('welcome')).view.history.map(m => m.to), [sq('e4')]);
  await move(B, A, ply.v, 'e7', 'e5');
  const watchIp = nextIp(), nearby = [];
  for (let i = 0; i < 4; i++) {
    const viewer = connect(code, {watch:true, ip:watchIp});
    await viewer.t('welcome');
    nearby.push(viewer);
  }
  const limited = connect(code, {watch:true, ip:watchIp});
  assert.equal((await limited.t('error')).code, 'rate_limited');
  await limited.closedWith(4008);
  for (const viewer of nearby) viewer.close();

  A.send({t: 'resign'});
  assert.match((await recovered.over()).view.result, /resignation/);
  A.send({t: 'watchVisibility', visibility: 'off'});
  await A.next(m => m.t === 'lobby' && m.lobby.watch === 'off');
  assert.equal((await recovered.t('closed')).reason, 'gone');
  recovered.close(); // The browser also closes its socket on the room's closed message.
  const gone = connect(code, {watch: true, ip: nextIp()});
  assert.equal((await gone.t('error')).code, 'watch_unavailable');
  await gone.closedWith(4004);
  A.send({t: 'leave'});
});

it('random watch connects only to active Public rooms and uses a match-scoped watch ID', async () => {
  const randomWatch = (destination = 'random') => connect(destination, {publicWatch: true, ip: nextIp()});
  const visibility = async (room, value) => {
    room.A.send({t: 'watchVisibility', visibility: value});
    await room.A.next(m => m.t === 'lobby' && m.lobby.watch === value);
  };
  const unavailable = async (guest, code) => {
    assert.equal((await guest.t('error')).code, code);
    await guest.closedWith(4004);
  };
  const selected = async () => {
    for (let i = 0; i < 8; i++) {
      const guest = randomWatch(), reply = await guest.next();
      if (reply.t === 'welcome') return {guest, reply};
      assert.equal(reply.code, 'no_public_matches');
      await sleep(75); // the Room publishes after committing the start
    }
    assert.fail('the active Public match was not published');
  };

  const off = await pair();
  await visibility(off, 'public');
  await visibility(off, 'off');
  await begin(off);
  const byCode = await pair();
  await visibility(byCode, 'code');
  await begin(byCode);
  const publicRoom = await pair();
  await visibility(publicRoom, 'public');
  await unavailable(randomWatch(), 'no_public_matches');

  const [start] = await begin(publicRoom);
  const {guest, reply} = await selected();
  assert.match(reply.watchId, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(reply.v, start.v);
  for (const key of ['code', 'seat', 'token', 'lobby']) assert.ok(!Object.hasOwn(reply, key));
  assert.ok(!Object.hasOwn(reply.view, 'hand'));
  assert.deepEqual(reply.view.names, {});

  const codeGuest = connect(publicRoom.code, {watch: true, ip: nextIp()});
  assert.ok(!Object.hasOwn(await codeGuest.t('welcome'), 'watchId'), 'Public also allows code-based viewing');
  const [ply] = await move(publicRoom.A, publicRoom.B, start.v, 'e2', 'e4');
  const update = await guest.t('update');
  assert.equal(update.v, ply.v);
  assert.deepEqual(update.view.names, {});
  const recovered = randomWatch(reply.watchId);
  const refreshed = await recovered.t('welcome');
  assert.equal(refreshed.watchId, reply.watchId);
  assert.deepEqual(refreshed.view.history.map(m => m.to), [sq('e4')]);

  publicRoom.A.send({t: 'resign'});
  assert.match((await recovered.over()).view.result, /resignation/);
  await unavailable(randomWatch(), 'no_public_matches');
  await unavailable(randomWatch(reply.watchId), 'public_match_ended');

  await begin(publicRoom);
  assert.equal((await recovered.t('closed')).reason, 'gone');
  const rematch = await selected();
  assert.notEqual(rematch.reply.watchId, reply.watchId);
  await unavailable(randomWatch(reply.watchId), 'public_match_ended');

  publicRoom.A.close();
  await publicRoom.B.next(m => m.t === 'lobby' && Object.values(m.lobby.seats).filter(s => s.connected).length === 1);
  assert.equal((await randomWatch(rematch.reply.watchId).t('welcome')).watchId, rematch.reply.watchId);
  publicRoom.B.close();
  let hidden = false;
  for (let i = 0; i < 8 && !hidden; i++) {
    const guest = randomWatch(), reply = await guest.next();
    hidden = reply.t === 'error' && reply.code === 'no_public_matches';
    guest.close();
    if (!hidden) await sleep(75);
  }
  assert.ok(hidden, 'both players disconnected: the room is no longer discoverable');
  const resumed = connect(publicRoom.code, {token: publicRoom.tokA, ip: nextIp()});
  await resumed.t('welcome');
  assert.notEqual((await selected()).reply.watchId, rematch.reply.watchId);
});

it('failed joins are scoped to the requesting address', async () => {
  const ip = nextIp(), open = await createRoom();
  for (let i = 0; i < 10; i++) assert.equal((await post('/api/rooms/ZZZZ/join', {p: 1}, {ip})).status, 404);
  for (let i = 0; i < 20; i++) {
    assert.equal(await rawUpgrade('/api/rooms/ZZZZ/ws?p=1', {Origin: ORIGIN, 'CF-Connecting-IP': ip}), 101);
  }
  assert.equal(await rawUpgrade('/api/rooms/ZZZZ/ws?p=1', {Origin: ORIGIN, 'CF-Connecting-IP': ip}), 429);
  assert.equal((await post(`/api/rooms/${open.code}/join`, {p: 1})).status, 200, 'fresh address can still join');
});

const findRandom = (settings, overrides = {}, opts) =>
  post('/api/rooms/random/join', {p: 1, engine: ENGINE_HASH, settings, nickname: 'Guest', ...overrides}, opts);

async function setRandom(host, allow) {
  host.send({t: 'randomOpponents', allow});
  return (await host.next(m => m.t === 'lobby' && m.lobby.randomOpponents === allow)).lobby;
}

async function acceptRandom(settings) {
  for (let i = 0; i < 12; i++) {
    const result = await findRandom(settings);
    if (result.status === 200) return result.body;
    assert.equal(result.body?.code, 'no_waiting_rooms');
    await sleep(75);
  }
  assert.fail('expected an eligible room to publish its lease');
}

async function randomHost(settings, opts) {
  const room = await createRoom(settings);
  const host = connect(room.code, {token: room.token, ip: room.ip, ...opts});
  assert.equal((await host.t('welcome')).lobby.randomOpponents, false);
  return {...room, host};
}

async function assertNoRandom(settings) {
  const miss = await findRandom(settings);
  assert.equal(miss.status, 404);
  assert.equal(miss.body.code, 'no_waiting_rooms');
  assert.deepEqual(Object.keys(miss.body).sort(), ['code', 'message']);
}

it('random join requires host opt-in, live creator, compatible settings and client', async () => {
  const settings = {clock: 'move', moveSec: 15, deckSize: 6, preset: 'Chaos', world: 'random'};
  const {code, token, ip, host} = await randomHost(settings);
  await assertNoRandom(settings);
  assert.equal((await setRandom(host, true)).watch, 'off');
  for (const mismatch of [{moveSec: 30}, {deckSize: 10}, {world: 'hill'}, {preset: 'Standard'}]) {
    await assertNoRandom({...settings, ...mismatch});
  }
  assert.equal((await findRandom(settings, {p: 2})).status, 426);
  assert.equal((await findRandom(settings, {engine: '00000000'})).body.code, 'outdated');

  const first = await acceptRandom(settings);
  assert.equal(first.code, code);
  assert.equal(first.seat, 'Black');
  assert.deepEqual(first.settings, settings);
  const guest = connect(code, {token: first.token, ip: nextIp()});
  assert.equal((await guest.t('welcome')).lobby.seats.Black.nickname, 'Guest');
  guest.send({t: 'randomOpponents', allow: false});
  await guest.rejected('bad_request');
  assert.equal((await setRandom(host, false)).seats.Black.taken, true, 'opt-out preserves a reservation');
  guest.send({t: 'leave'});
  await host.next(m => m.t === 'lobby' && !m.lobby.seats.Black.taken);
  await assertNoRandom(settings);

  await setRandom(host, true);
  const witnessSeat = await acceptRandom(settings);
  const witness = connect(code, {token: witnessSeat.token, ip: nextIp()});
  await witness.t('welcome');
  host.close();
  await witness.next(m => m.t === 'lobby' && !m.lobby.seats.White.connected);
  witness.send({t: 'leave'});
  await witness.closedWith(1000);
  await assertNoRandom(settings);
  const resumed = connect(code, {token, ip});
  assert.equal((await resumed.t('welcome')).lobby.randomOpponents, true);
  const second = await acceptRandom(settings);
  assert.equal(second.code, code);
  assert.notEqual(second.token, first.token);

  await resumed.debug({shift: 31000});
  const released = await acceptRandom(settings);
  assert.equal(released.code, code, 'missed hello releases Black and publishes a fresh lease');
  await resumed.debug({shift: 4 * 60 * MIN + 1});
  await assertNoRandom(settings);
});

it('random and code searches race for the same seat with bounded fallback', async () => {
  const settings = {clock: 'game', format: 'Rapid', preset: 'Unhinged'};
  const reserveWithCode = code => post(`/api/rooms/${code}/join`, {p: 1});
  const {code, host} = await randomHost(settings);
  await setRandom(host, true);
  const contested = await Promise.all([findRandom(settings), findRandom(settings), reserveWithCode(code)]);
  assert.equal(contested.filter(r => r.status === 200).length, 1);
  assert.equal(contested.filter(r => r.status === 404).length, 2);
  await assertNoRandom(settings);

  const first = await randomHost(settings), second = await randomHost(settings);
  await Promise.all([setRandom(first.host, true), setRandom(second.host, true)]);
  // Publication crosses from each Room to the directory asynchronously.
  await sleep(200);
  const concurrent = await Promise.all([findRandom(settings), findRandom(settings)]);
  assert.deepEqual(concurrent.map(r => r.body.code).sort(), [first.code, second.code].sort());
  assert.ok(concurrent.every(r => r.status === 200 && r.body.seat === 'Black'));
});

it('random search refuses stale host sockets and uses a separate address limit', async () => {
  const settings = {clock: 'game', format: 'Bullet', preset: 'Standard'};
  const {host} = await randomHost(settings, {ping: false});
  await setRandom(host, true);
  await sleep(LIVE_STALE_MS + 200);
  assert.equal(host.ws.readyState, WebSocket.OPEN, 'admission rejects staleness before the alarm closes the socket');
  const ip = nextIp();
  for (let i = 0; i < 10; i++) assert.equal((await findRandom(settings, {}, {ip})).body.code, 'no_waiting_rooms');
  const limited = await findRandom(settings, {}, {ip});
  assert.equal(limited.status, 429);
  assert.ok(limited.body.retryAfter > 0);
  for (let i = 0; i < 20; i++) {
    assert.equal(await rawUpgrade('/api/rooms/ZZZZ/ws?p=1', {Origin: ORIGIN, 'CF-Connecting-IP': ip}), 101);
  }
  const open = await createRoom(settings);
  assert.equal((await post(`/api/rooms/${open.code}/join`, {p: 1}, {ip})).status, 200);
});

// ---- runner ----
let failed = 0;
try {
  await startWrangler();
  console.log('# wrangler dev ready on ' + HTTP);
  const only = process.env.CASES ? process.env.CASES.split(',').map(Number) : null;
  for (const [i, c] of cases.entries()) {
    if (only && !only.includes(i + 1)) continue;
    const t0 = Date.now();
    const mark = logs.length;
    try {
      await c.fn();
      console.log(`ok ${i + 1} - ${c.name} (${Date.now() - t0} ms)`);
    } catch (e) {
      failed++;
      console.log(`not ok ${i + 1} - ${c.name}\n  ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n  ')}`);
      console.log('  wrangler log:\n    ' + logs.slice(mark).filter(l => !/^\[wrangler:info\] (GET|POST|OPTIONS)/.test(l)).slice(-12).join('\n    '));
    } finally {
      while (clients.length) clients.pop().close();
    }
  }
  if (cpuChunked) { // same test run: a fresh wrangler with END_CHUNK:0 (unchunked), then a fresh one chunked
    await stopWrangler();
    await startWrangler(['END_CHUNK:0']);
    const base = [], fresh = [];
    try {
      for (let i = 0; i < 5; i++) base.push(await cpuGame(false));
      await stopWrangler();
      await startWrangler();
      for (let i = 0; i < 5; i++) fresh.push(await cpuGame());
    } catch (e) {
      failed++;
      console.log('not ok - CPU unchunked baseline\n  ' + String(e && e.stack || e).split('\n').slice(0, 6).join('\n  '));
    } finally { while (clients.length) clients.pop().close(); }
    if (base.length && fresh.length) {
      const max = a => Math.max(...a);
      const rows = [
        ['move message, chunked, fresh server', fresh.map(x => x.rules), fresh.map(x => x.total)],
        ['each alarm chunk, fresh server', fresh.flatMap(x => x.alarms.map(a => a.rules)), fresh.flatMap(x => x.alarms.map(a => a.total))],
        ['move message, unchunked, fresh server', base.map(x => x.rules), base.map(x => x.total)],
        ['move message, chunked, case 16 (after 15 cases)', cpuChunked.map(x => x.rules), cpuChunked.map(x => x.total)],
        ['each alarm chunk, case 16', cpuChunked.flatMap(x => x.alarms.map(a => a.rules)), cpuChunked.flatMap(x => x.alarms.map(a => a.total))]
      ];
      for (const [what, rules, total] of rows) console.log(`# CPU table: ${what}: rules ms ${rules.map(ms).join('/')} (max ${ms(max(rules))}); handler incl. storage ${total.map(ms).join('/')} (max ${ms(max(total))})`);
      const worst = max([...rows[0][1], ...rows[1][1]]), ref = max(rows[2][1]);
      console.log(`# CPU fresh servers: worst chunked invocation ${worst.toFixed(1)} ms vs unchunked worst ${ref.toFixed(1)} ms (rules): ${(worst / ref).toFixed(2)}`);
      // Gate (R1): at most half the unchunked worst case in the same run (measured about 0.27; half avoids flakes).
      if (worst <= 0.5 * ref) console.log('ok - CPU: worst chunked invocation <= 0.5 x unchunked');
      else { failed++; console.log(`not ok - CPU: worst chunked invocation ${worst} ms > 0.5 x unchunked ${ref} ms`); }
    }
  }
  const errors = logs.filter(l => /room message failed|worker failed|close failed|Uncaught|\bERROR\b/.test(l));
  if (errors.length) { failed++; console.log('not ok - server errors in the wrangler log:\n  ' + errors.slice(0, 10).join('\n  ')); }
  const t = logs.filter(l => l.startsWith('CMTIME ')).map(l => l.split(' '));
  const byKind = {};
  for (const [, kind, ms] of t) (byKind[kind] = byKind[kind] || []).push(Number(ms));
  console.log('# handler ms (max) ' + Object.entries(byKind).map(([k, a]) => `${k} ${Math.max(...a).toFixed(1)} (n=${a.length})`).join(', '));
} catch (e) {
  failed++;
  console.log('not ok - setup: ' + (e && e.stack || e));
} finally {
  for (const c of clients) c.close();
  await stopWrangler();
}
console.log(`# ${cases.length} cases, ${failed ? failed + ' failed' : 'all passed'}`);
process.exit(failed ? 1 : 0);
