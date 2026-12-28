'use strict';
// Focused check: cancelling an online create/join (CM.online.leave() while the HTTP request is
// still in flight) must not let the late reply resurrect the room. Run: node tests/online-cancel.cjs
// The fake fetch deliberately ignores AbortSignal and resolves late, so this proves the guard
// holds even when aborting the request does not stop the reply arriving.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'app', 'core', 'online.js'), 'utf8');
const tick = () => new Promise(r => setImmediate(r));

// Fresh CM.online per scenario, with deferred fetch replies the test resolves by hand.
function harness(engineFiles = Promise.resolve()) {
  const store = new Map();
  const calls = []; // {url, init, resolve}
  const h = {store, calls, sockets: [], quits: 0, detaches: 0, settingsSet: []};
  const CM = {
    bus: {emit() {}},
    config: {server: () => 'wss://example.test', http: () => 'https://example.test'},
    settings: {
      values: () => ({clock: 'game', format: 'Blitz', preset: 'Standard', world: 'random'}),
      set: v => h.settingsSet.push(v)
    },
    session: {quit: () => h.quits++, detach: () => h.detaches++, attach() {}, receive() {}},
    match: {seat: null},
    decks: {get: () => []}
  };
  const sandbox = {
    console, setTimeout: (fn, ms) => setTimeout(fn, ms).unref(), clearTimeout,
    setInterval, clearInterval, AbortController, AbortSignal, URL,
    document: {scripts: [{src:'https://example.test/game.js'}, {src:'https://example.test/app/core/decks.js'}]},
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    },
    sessionStorage: {getItem: () => null, setItem() {}, removeItem() {}},
    addEventListener() {},
    fetch: (url, init) => init.method === 'POST' ? new Promise(resolve => calls.push({url, init, resolve})) :
      engineFiles.then(() => ({ok: true, text: async () => ''})),
    WebSocket: class { constructor(url) { this.url = url; this.readyState = 0; h.sockets.push(this); } send() {} close() {} }
  };
  sandbox.window = sandbox;
  sandbox.CM = CM;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  h.online = CM.online;
  h.reply = (i, data) => calls[i].resolve({ok: true, status: 200, json: async () => data});
  return h;
}
const created = code => ({code, token: 'tok-' + code, seat: 'White'});
const joined = code => ({code, token: 'tok-' + code, seat: 'Black', settings: {clock: 'game', format: 'Blitz', preset: 'Standard', world: 'random'}});

async function main() {
  let n = 0;
  const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

  // The server hello deadline starts at socket connection, after the engine files are available.
  {
    let filesReady;
    const h = harness(new Promise(resolve => { filesReady = resolve; }));
    const pending = h.online.join('KXRT', 'Harvy');
    h.reply(0, joined('KXRT'));
    ok((await pending).ok && h.sockets.length === 0, 'the socket waits for the local engine hash');
    filesReady();
    await tick();
    ok(h.sockets.length === 1, 'the socket starts once the engine hash is ready');
    h.sockets[0].onclose({code: 4003, reason: 'hello'});
    ok(h.online.state().state === 'reconnecting', 'a missed hello retries the connection');
    ok(h.online.stored()?.code === 'KXRT', 'a missed hello keeps the seat token');
    h.online.leave();
  }

  // 1. Create cancelled via leave(), then the HTTP reply arrives late.
  {
    const h = harness();
    const p = h.online.create({clock: 'game'}, 'Harvy');
    await tick();
    ok(h.calls.length === 1, 'create sent one HTTP request');
    ok(h.online.leave() === true, 'leave during pending create returns true');
    ok(h.calls[0].init.signal && h.calls[0].init.signal.aborted, 'leave aborts the in-flight request');
    h.reply(0, created('ABCD')); // abort ignored by the fake: reply still lands
    const res = await p;
    ok(res.ok === false && res.error.code === 'cancelled', `cancelled create returns not-ok/cancelled, got ${JSON.stringify(res)}`);
    ok(h.sockets.length === 0, 'cancelled create opens no WebSocket');
    ok(!h.store.has('cm.online'), 'cancelled create writes no cm.online');
    ok(h.quits === 0, 'cancelling a pending create does not quit the (possibly new local/solo) session');
    ok(h.online.state().state === 'closed' && h.online.state().code === null, 'state stays closed after late create reply');
  }

  // 2. Join cancelled via leave(), then the HTTP reply arrives late.
  {
    const h = harness();
    const p = h.online.join('KXRT', 'Harvy');
    await tick();
    ok(h.online.leave() === true, 'leave during pending join returns true');
    ok(h.calls[0].init.signal && h.calls[0].init.signal.aborted, 'leave aborts the in-flight join');
    h.reply(0, joined('KXRT'));
    const res = await p;
    ok(res.ok === false && res.error.code === 'cancelled', `cancelled join returns not-ok/cancelled, got ${JSON.stringify(res)}`);
    ok(h.sockets.length === 0, 'cancelled join opens no WebSocket');
    ok(!h.store.has('cm.online'), 'cancelled join writes no cm.online');
    ok(h.quits === 0, 'cancelling a pending join does not quit the session');
    ok(h.online.state().state === 'closed', 'state stays closed after late join reply'); // st.code keeps the attempted code, as after any leave()
  }

  // Random search waits for the engine and uses the same attempt guard as code join.
  {
    let filesReady;
    const h = harness(new Promise(resolve => { filesReady = resolve; }));
    const pending = h.online.joinRandom(undefined, 'Harvy');
    h.online.leave();
    filesReady();
    ok((await pending).error.code === 'cancelled' && h.calls.length === 0, 'cancel during engine read sends no search');

    const retry = h.online.joinRandom(undefined, 'Harvy');
    await tick();
    const call = h.calls[0], body = JSON.parse(call.init.body);
    ok(call.url.endsWith('/api/rooms/random/join') && body.engine === h.online.engine(), 'random request includes the local engine');
    ok(body.settings.format === 'Blitz' && body.nickname === 'Harvy', 'random request carries settings and nickname');
    h.online.leave();
    ok(call.init.signal.aborted, 'cancel aborts an in-flight search');
    h.reply(0, joined('KXRT'));
    ok((await retry).error.code === 'cancelled', 'late random reservation reply is ignored');
    ok(!h.store.has('cm.online') && h.sockets.length === 0, 'late random reply neither opens a socket nor stores a room');
  }

  // 3. Normal create and join still succeed (and a real leave still quits).
  {
    const h = harness();
    const p = h.online.create({clock: 'game'}, 'Harvy');
    await tick();
    h.reply(0, created('ABCD'));
    const res = await p;
    ok(res.ok === true && res.code === 'ABCD' && res.seat === 'White', 'normal create succeeds');
    ok(h.sockets.length === 1, 'normal create opens the WebSocket');
    ok(h.online.ready([]) === false, 'ready before welcome is refused, not queued (explicit Ready)');
    ok(JSON.parse(h.store.get('cm.online')).code === 'ABCD', 'normal create writes cm.online');
    ok(h.online.leave() === true && h.quits === 1, 'leaving a live room still quits the session');

    const h2 = harness();
    const p2 = h2.online.join('KXRT', 'Harvy');
    await tick();
    h2.reply(0, joined('KXRT'));
    const res2 = await p2;
    ok(res2.ok === true && res2.code === 'KXRT' && res2.seat === 'Black', 'normal join succeeds');
    ok(h2.sockets.length === 1, 'normal join opens the WebSocket');
    ok(JSON.parse(h2.store.get('cm.online')).code === 'KXRT', 'normal join writes cm.online');
  }

  // 4a. Older attempt resolves after a newer attempt started: it must not clobber the newer one.
  {
    const h = harness();
    const oldP = h.online.create({clock: 'game'}, 'Harvy');
    await tick();
    h.online.leave();
    const newP = h.online.create({clock: 'game'}, 'Harvy');
    await tick();
    ok(h.calls.length === 2, 'newer create sent its own request');
    h.reply(0, created('ABDX')); // stale reply lands while the newer attempt is in flight
    const oldRes = await oldP;
    ok(oldRes.ok === false && oldRes.error.code === 'cancelled', 'older attempt returns cancelled');
    ok(h.online.state().state === 'connecting', 'newer attempt is still connecting, not closed/clobbered');
    ok(h.sockets.length === 0 && !h.store.has('cm.online'), 'older reply opened no socket and wrote no storage');
    h.reply(1, created('NEWX'));
    const newRes = await newP;
    ok(newRes.ok === true && newRes.code === 'NEWX', 'newer create succeeds');
    ok(h.sockets.length === 1 && JSON.parse(h.store.get('cm.online')).code === 'NEWX', 'newer room owns socket and storage');
  }

  // 4b. Older attempt resolves after the newer attempt already succeeded.
  {
    const h = harness();
    const oldP = h.online.join('ABDX', 'Harvy');
    await tick();
    h.online.leave();
    const newP = h.online.join('NEWX', 'Harvy');
    await tick();
    h.reply(1, joined('NEWX'));
    ok((await newP).ok === true, 'newer join succeeds first');
    h.reply(0, joined('ABDX'));
    const oldRes = await oldP;
    ok(oldRes.ok === false && oldRes.error.code === 'cancelled', 'late older join returns cancelled');
    ok(h.online.state().code === 'NEWX' && h.sockets.length === 1, 'live newer room untouched by older reply');
    ok(JSON.parse(h.store.get('cm.online')).code === 'NEWX' && h.quits === 0, 'storage untouched, session not quit');
  }

  // 5. Resume after cancelling: the stale reply must not disturb the resumed room.
  {
    const h = harness();
    const p = h.online.create({clock: 'game'}, 'Harvy');
    await tick();
    h.online.leave();
    h.store.set('cm.online', JSON.stringify({server: 'wss://example.test', code: 'KXRT', seat: 'White', token: 'tok-resume', at: Date.now(), settings: null, own: null}));
    ok(h.online.resume() === true, 'resume starts after cancel');
    await tick();
    ok(h.sockets.length === 1, 'resume opens its WebSocket');
    h.reply(0, created('ABCD'));
    ok((await p).error.code === 'cancelled', 'stale create returns cancelled after resume');
    ok(h.online.state().code === 'KXRT' && h.sockets.length === 1, 'resumed room untouched by stale reply');
    ok(JSON.parse(h.store.get('cm.online')).token === 'tok-resume', 'resumed storage untouched');
  }

  console.log(`PASS ${n} checks`);
}
main().catch(e => { console.error('FAIL', e.stack); process.exit(1); });
