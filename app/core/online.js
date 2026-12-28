'use strict';
// CM.online: room codes over the network (docs/design/online.md sections 2, 4, 6). No DOM.
// create(settings, nickname) and join(code) return a Promise of {ok, code, seat, error}; they never reject.
// ready(deck), resume(), leave() return booleans; state() -> {state, code, seat, lobby, error, rtt};
// stored() -> the fresh localStorage['cm.online'] entry {server, code, seat, at} or null.
// Bus event 'net' {state: 'connecting'|'lobby'|'playing'|'reconnecting'|'closed', code, seat, lobby,
// error: {code, message} | null, reason (on 'closed': expired, abandoned, left, friend_left, gone or null)}.
// Error codes are the server's (section 2) plus 'replaced' (close 4000: another tab took the seat);
// a network failure is 'server'. User-facing wording belongs to the screens.
// Settings (D9): joining saves the user's CM.settings and adopts the room's; they come back when the
// room closes or on leave(), not after each match (a rematch needs the room's settings for its deck).
// Rematch (D10): seats swap. A 'seat' field on 'update'/'lobby'/'welcome' wins; without one, the
// first 'start' after an 'over' swaps the seat unless a 'welcome' already changed it.
window.CM = window.CM || {};
(function () {
  const WATCH_KEY = 'cm.online.watch';
  const CODE = /^[A-HJ-NP-Z]{4,6}$/;
  const PUBLIC_WATCH_ID = /^[A-Za-z0-9_-]{22}$/;
  const KEY = 'cm.online', MAX_AGE = 4 * 3600 * 1000, P = 1;
  const IO_TIMEOUT = 10000, ENGINE_TIMEOUT = 8000;
  const PING_MS = 20000, PONG_MS = 10000, BACKOFF = [500, 1000, 2000, 4000, 8000];
  const SEATS = ['White', 'Black'];
  const STATUS = {400: 'bad_request', 404: 'not_found', 426: 'protocol', 429: 'rate_limited'};
  const CODES = ['bad_request', 'protocol', 'bad_settings', 'bad_nickname', 'bad_code', 'not_found', 'rate_limited', 'bad_token',
    'not_your_turn', 'illegal', 'stale', 'bad_deck', 'server', 'outdated', 'watch_unavailable', 'no_public_matches', 'public_match_ended', 'no_waiting_rooms'];
  const st = {state: 'closed', code: null, seat: null, lobby: null, error: null, reason: null, spectator: false};
  let sock = null, token = null, server = null, retry = 0, retryTimer = null, pingTimer = null, pongTimer = null;
  let pingAt = 0, rtt = null, own = null, roomSettings = null, welcomed = false;
  let seatAtOver = null, watchTimer = null, watched = false, watchDestination = null, connectionGeneration = 0;
  // Engine version (chaos-engine design 3.5): FNV-1a 32 over the game.js and decks.js this page loaded, \r
  // removed, the same as server/scripts/gen-engine.mjs engineHash(). Sent in `hello`; a server with other
  // rules answers `error outdated`. undefined while loading, null when the files cannot be read.
  let engine, pendingRequest = null, lastWrite = 0;
  function engineHash(gameText, decksText) {
    const text = gameText.replace(/\r/g, '') + '\0' + decksText.replace(/\r/g, '');
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }
  const scriptUrl = tail => { const el = [...document.scripts].find(s => s.src && new URL(s.src).pathname.endsWith(tail)); return el ? el.src : null; };
  const engineReady = (async () => {
    try {
      const urls = [scriptUrl('/game.js'), scriptUrl('/app/core/decks.js')];
      if (urls.some(u => !u)) return (engine = null);
      const [g, d] = await Promise.all(urls.map(u => fetch(u, {signal: AbortSignal.timeout(ENGINE_TIMEOUT)}).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })));
      return (engine = engineHash(g, d));
    } catch { return (engine = null); }
  })();
  function hello(ws) {
    const go = () => { if (ws === sock) send(engine ? {t: 'hello', token, engine} : {t: 'hello', token}); };
    if (engine === undefined) engineReady.then(go); else go();
  }

  const emitNet = () => CM.bus.emit('net', {state: st.state, code: st.code, seat: st.seat, lobby: st.lobby,
    error: st.error, reason: st.reason, spectator: st.spectator});
  function set(patch) { Object.assign(st, patch); emitNet(); }
  const failure = (code, message) => ({code: CODES.includes(code) || code === 'replaced' ? code : 'server', message: message || ''});

  // ---- storage: {server, code, seat, token, at, settings, own}
  function read() {
    try {
      const e = JSON.parse(localStorage.getItem(KEY) || 'null');
      return e && typeof e === 'object' && typeof e.code === 'string' && typeof e.token === 'string'
        && SEATS.includes(e.seat) && Number.isFinite(e.at) ? e : null;
    } catch { return null; }
  }
  function write() {
    try {
      lastWrite = Date.now();
      localStorage.setItem(KEY, JSON.stringify({server, code: st.code, seat: st.seat, token, at: lastWrite,
        settings: roomSettings, own}));
    } catch {}
  }
  function clear() { try { localStorage.removeItem(KEY); } catch {} }
  function stored() {
    const e = read();
    if (!e || Date.now() - e.at > MAX_AGE || e.server !== CM.config.server()) return null;
    return {server: e.server, code: e.code, seat: e.seat, at: e.at};
  }

  // ---- settings adoption (D9, Q5)
  const KEYS = ['clock', 'moveSec', 'deckSize', 'format', 'preset', 'world'];
  function adopt(settings) {
    if (!settings || typeof settings !== 'object') return;
    // A room without `clock` was made before the time-control change: it plays Classic.
    if (settings.clock === undefined && settings.format !== undefined) settings = {...settings, clock: 'game'};
    settings = Object.fromEntries(KEYS.filter(k => settings[k] !== undefined).map(k => [k, settings[k]]));
    if (!own) own = CM.settings.values();
    const now = CM.settings.values();
    const next = {...now, ...settings};
    if (JSON.stringify(KEYS.map(k => next[k])) !== JSON.stringify(KEYS.map(k => now[k]))) CM.settings.set(settings);
    roomSettings = CM.settings.values();
  }
  function restore() {
    if (own) CM.settings.set(own);
    own = null; roomSettings = null;
  }

  // ---- HTTP
  async function request(path, body, attempt) {
    const base = CM.config.http();
    if (!base) return {error: failure('server', 'No server configured')};
    const timeout = setTimeout(() => attempt.abort(), IO_TIMEOUT);
    let res, data = null;
    try {
      res = await fetch(base + path, {method: 'POST', headers: {'content-type': 'application/json'},
        body: JSON.stringify({p: P, ...body}), signal: attempt.signal});
      data = await res.json();
    } catch {}
    finally { clearTimeout(timeout); }
    if (!res || attempt.signal.aborted) return {error: failure('server', 'Server unreachable')};
    if (res.ok && data && typeof data === 'object') return {data};
    const d = data && typeof data === 'object' ? data : {};
    const named = typeof d.code === 'string' ? d.code : typeof d.error === 'string' ? d.error
      : d.error && typeof d.error.code === 'string' ? d.error.code : null;
    const error = failure(named || STATUS[res.status] || 'server', typeof d.message === 'string' ? d.message : '');
    if (Number.isFinite(d.retryAfter)) error.retryAfter = d.retryAfter;
    return {error};
  }
  const busy = () => st.state !== 'closed';

  async function create(settings, nickname) {
    if (busy()) return {ok: false, error: failure('bad_request', 'Already in a room')};
    settings = settings && typeof settings === 'object' ? settings : CM.settings.values();
    const attempt = pendingRequest = new AbortController();
    server = CM.config.server();
    set({state: 'connecting', code: null, seat: null, lobby: null, error: null, reason: null});
    const {data, error} = await request('/api/rooms', {settings, nickname}, attempt);
    // Cancellation wins even if fetch already resolved or ignores abort.
    if (pendingRequest !== attempt) return {ok: false, error: {code: 'cancelled'}};
    pendingRequest = null;
    if (error) { set({state: 'closed', error}); return {ok: false, error}; }
    if (typeof data.code !== 'string' || typeof data.token !== 'string') return fail(failure('server', 'Bad reply'));
    adopt(settings);
    token = data.token; st.code = data.code; st.seat = SEATS.includes(data.seat) ? data.seat : 'White';
    write();
    open();
    return {ok: true, code: st.code, seat: st.seat, error: null};
  }
  async function join(input, nickname) {
    if (busy()) return {ok: false, error: failure('bad_request', 'Already in a room')};
    const code = String(input == null ? '' : input).toUpperCase().replace(/[\s-]+/g, '');
    if (!CODE.test(code)) {
      const error = failure('bad_code', 'Codes use the letters A to Z except I and O');
      set({state: 'closed', error});
      return {ok: false, error};
    }
    return joinGuest(code, nickname);
  }

  function joinRandom(settings, nickname) {
    return joinGuest(null, nickname, settings || CM.settings.values());
  }

  async function joinGuest(code, nickname, settings) {
    if (busy()) return {ok: false, error: failure('bad_request', 'Already in a room')};
    const attempt = pendingRequest = new AbortController();
    server = CM.config.server();
    set({state: 'connecting', code, seat: null, lobby: null, error: null, reason: null});
    let result;
    if (settings) {
      const hash = await engineReady;
      if (pendingRequest !== attempt) return {ok: false, error: {code: 'cancelled'}};
      result = hash ? await request('/api/rooms/random/join', {engine: hash, settings, nickname}, attempt)
        : {error: failure('server', 'Cannot read engine version')};
    } else {
      result = await request(`/api/rooms/${code}/join`, {nickname}, attempt);
    }
    const {data, error} = result;
    if (pendingRequest !== attempt) return {ok: false, error: {code: 'cancelled'}};
    pendingRequest = null;
    if (error) { set({state: 'closed', error}); return {ok: false, error}; }
    if (typeof data.token !== 'string' || !SEATS.includes(data.seat) ||
      (settings && (data.seat !== 'Black' || !CODE.test(data.code || '') || !data.settings))) return fail(failure('server', 'Bad reply'));
    adopt(data.settings);
    token = data.token; st.code = typeof data.code === 'string' ? data.code : code; st.seat = data.seat;
    write();
    open();
    return {ok: true, code: st.code, seat: st.seat, settings: CM.settings.values(), error: null};
  }
  function watch(input, resume = false) {
    const code = String(input ?? '').toUpperCase().replace(/[\s-]+/g, '');
    return CODE.test(code) && startWatch(code, null, resume);
  }

  function watchRandom(id = null) {
    return (id == null || PUBLIC_WATCH_ID.test(id)) && startWatch(null, id || 'random', id != null);
  }

  function startWatch(code, destination, resume) {
    if (busy()) return false;
    server = CM.config.server();
    if (!server) return false;
    retry = 0;
    watchDestination = destination;
    watched = resume;
    set({state: 'connecting', code, seat: null, lobby: null, error: null, reason: null, spectator: true});
    open();
    return true;
  }

  function storedWatch() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(WATCH_KEY));
      if (!saved || saved.server !== CM.config.server()) return null;
      if (typeof saved.watchId === 'string' && PUBLIC_WATCH_ID.test(saved.watchId)) return {mode: 'random', watchId: saved.watchId};
      return typeof saved.code === 'string' && CODE.test(saved.code) ? {mode: 'watch', code: saved.code} : null;
    } catch { return null; }
  }

  function fail(error) { set({state: 'closed', code: null, seat: null, error}); return {ok: false, error}; }

  // ---- socket
  function send(obj) {
    if (!sock || sock.readyState !== 1) return false;
    try { sock.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); return true; } catch { return false; }
  }
  function stopTimers() {
    clearTimeout(retryTimer); clearInterval(pingTimer); clearTimeout(pongTimer); clearTimeout(watchTimer);
    retryTimer = pingTimer = pongTimer = watchTimer = null;
  }
  function drop() { // forget the current socket without reacting to its close
    connectionGeneration++;
    const old = sock;
    sock = null;
    if (old) { old.onopen = old.onmessage = old.onclose = old.onerror = null; try { old.close(1000); } catch {} }
  }
  function open() {
    stopTimers(); drop();
    welcomed = false;
    if (st.spectator) {
      const path = watchDestination ? `/api/watch/${watchDestination}` : `/api/rooms/${st.code}/watch`;
      const generation = connectionGeneration;
      engineReady.then(hash => {
        if (generation !== connectionGeneration) return;
        if (!hash) { end(null, failure('outdated')); return; }
        connect(`${server}${path}?p=${P}&engine=${hash}`, ['cm1']);
        if (sock) watchTimer = setTimeout(() => end(null, failure('server')), 10000);
      });
      return;
    }
    if (!server || !st.code || !token) return fail(failure('server', 'No server configured'));
    // The seat token also rides as a subprotocol so a reconnect gets past the server's global
    // failed-join budget (design 3.3); `hello` stays the authentication. The server answers 'cm1'.
    const protocols = /^[A-Za-z0-9_-]+$/.test(token) ? ['cm1', 'tok.' + token] : ['cm1'];
    const generation = connectionGeneration;
    const openPlayer = hash => {
      if (generation !== connectionGeneration) return;
      if (!hash) { end(null, failure('outdated'), {keep: true}); return; }
      connect(`${server}/api/rooms/${encodeURIComponent(st.code)}/ws?p=${P}`, protocols);
      if (sock) watchTimer = setTimeout(lost, IO_TIMEOUT);
    };
    if (engine === undefined) engineReady.then(openPlayer);
    else openPlayer(engine);
  }
  function connect(url, protocols) {
    let ws;
    try { ws = new WebSocket(url, protocols); }
    catch { return lost(); }
    sock = ws;
    ws.onopen = () => {
      if (ws !== sock) return;
      if (!st.spectator) hello(ws);
      pingTimer = setInterval(ping, PING_MS);
    };
    ws.onmessage = e => { if (ws === sock) message(e.data); };
    ws.onclose = e => { if (ws === sock) closed(e.code, e.reason); };
    ws.onerror = () => {};
  }
  function ping() {
    if (!send('ping')) return;
    pingAt = performance.now();
    clearTimeout(pongTimer);
    pongTimer = setTimeout(lost, PONG_MS);
  }
  function lost() { // socket closed or silent: back off and try again until the room closes
    stopTimers(); drop();
    if (st.spectator && !watched) { end(null, failure('server')); return; }
    if (!token && !st.spectator) return;
    const delay = BACKOFF[Math.min(retry, BACKOFF.length - 1)] * (0.8 + 0.4 * Math.random());
    retry++;
    set({state: 'reconnecting'});
    retryTimer = setTimeout(open, delay);
  }
  function closed(code, reason) {
    if (code === 4004) return end('gone', st.spectator ? failure('watch_unavailable') : null);
    if (code === 4008 && st.spectator) return end(null, failure('rate_limited'));
    if (code === 4001) return end(null, failure('protocol', 'Out of date'));
    if (code === 4003 && reason === 'hello') return lost();
    if (code === 4003) return end(null, failure('bad_token', 'Seat not recognised'));
    if (code === 4000) return end(null, failure('replaced', 'This seat was opened somewhere else'), {keep: true});
    lost();
  }
  // The room is over for this page: stop, forget the seat, give the user's settings back.
  function end(reason, error, o) {
    const opts = o || {};
    stopTimers(); drop();
    const attempt = pendingRequest;
    pendingRequest = null;
    if (attempt) attempt.abort();
    token = null; welcomed = false; seatAtOver = null;
    if (st.spectator) {
      if (!opts.keep) { try { sessionStorage.removeItem(WATCH_KEY); } catch {} }
      watched = false;
      watchDestination = null;
      st.spectator = false;
      st.code = null;
    } else {
      if (!opts.keep) clear();
      restore();
    }
    if (opts.quit && !attempt) CM.session.quit(); else CM.session.detach();
    set({state: 'closed', lobby: null, error: error || null, reason: reason || null});
  }

  function stateOf(lobby) { return lobby && lobby.state === 'playing' ? 'playing' : 'lobby'; }
  function attachSession(seat) {
    CM.session.attach({seat, send: obj => send(obj)});
  }
  const attached = () => CM.match.seat != null;
  function nextSeat() { // the seat for the next match: swapped after an 'over' (D10)
    return seatAtOver && st.seat === seatAtOver ? (st.seat === 'White' ? 'Black' : 'White') : st.seat;
  }
  function message(data) {
    if (data === 'pong') {
      clearTimeout(pongTimer); pongTimer = null;
      rtt = Math.round(performance.now() - pingAt);
      if (welcomed && !st.spectator && token && Date.now() - lastWrite >= 60000 && read()?.token === token) write();
      return;
    }
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.view != null && CM.session.acceptsView && !CM.session.acceptsView(msg.view)) {
      lost();
      return;
    }
    if (st.spectator) { spectatorMessage(msg); return; }
    if (SEATS.includes(msg.seat) && msg.t !== 'welcome' && msg.seat !== st.seat) { st.seat = msg.seat; seatAtOver = null; write(); }
    if (msg.t === 'welcome') {
      clearTimeout(watchTimer); watchTimer = null;
      welcomed = true; retry = 0;
      if (SEATS.includes(msg.seat) && msg.seat !== st.seat) { st.seat = msg.seat; seatAtOver = null; }
      if (typeof msg.code === 'string') st.code = msg.code;
      const v = msg.view;
      if (v && typeof v === 'object' && v.phase === 'over') seatAtOver = st.seat; // reload during over: rematch swaps
      if (v && typeof v === 'object') {
        adopt({clock: v.clock, moveSec: v.moveSec, deckSize: v.deckSize, format: v.format, preset: v.preset, world: v.world});
        attachSession(st.seat);
        CM.session.receive(msg);
      }
      write();
      Object.assign(st, {lobby: msg.lobby || st.lobby, error: null});
      set({state: stateOf(st.lobby)});
    } else if (msg.t === 'lobby') {
      st.lobby = msg.lobby || null;
      set({state: stateOf(st.lobby)});
    } else if (msg.t === 'update') {
      const events = Array.isArray(msg.events) ? msg.events : [];
      if (events.some(e => e && e.name === 'start')) {
        st.seat = SEATS.includes(msg.seat) ? msg.seat : nextSeat();
        seatAtOver = null;
        attachSession(st.seat);
        write();
        if (st.lobby) {
          const names = msg.view && msg.view.names;
          const seats = {...st.lobby.seats};
          if (names) for (const seat of SEATS) seats[seat] = {...seats[seat], nickname: names[seat]};
          st.lobby = {...st.lobby, seats, host: msg.host || st.lobby.host, state: 'playing'};
        }
        st.state = 'playing';
      }
      if (attached()) CM.session.receive(msg);
      if (events.some(e => e && e.name === 'over') || msg.view && msg.view.phase === 'over') {
        seatAtOver = st.seat;
        if (st.lobby) st.lobby = {...st.lobby, state: 'over'};
        st.state = 'lobby';
      }
      emitNet();
    } else if (msg.t === 'error') {
      if (attached()) CM.session.receive(msg);
      const error = failure(msg.code, msg.message);
      if (error.code === 'bad_token') return end(null, error);
      if (error.code === 'protocol') return end(null, error);
      // Rules differ from the server's: stop, but keep the stored room so the reloaded page can return to it.
      if (error.code === 'outdated') return end(null, error, {keep: true});
      set({error});
    } else if (msg.t === 'closed') {
      end(typeof msg.reason === 'string' ? msg.reason : null, null);
    }
  }

  function spectatorMessage(msg) {
    if (msg.t === 'welcome' && msg.view) {
      if (watchDestination) {
        if (!PUBLIC_WATCH_ID.test(msg.watchId || '') || (watchDestination !== 'random' && watchDestination !== msg.watchId)) {
          end(null, failure('watch_unavailable'));
          return;
        }
        watchDestination = msg.watchId;
      }
      clearTimeout(watchTimer);
      watched = true; welcomed = true; retry = 0;
      const destination = watchDestination ? {watchId: watchDestination} : {code: st.code};
      try { sessionStorage.setItem(WATCH_KEY, JSON.stringify({server, ...destination})); } catch {}
      CM.session.attach({spectator: true});
      CM.session.receive(msg);
      set({state: 'playing', error: null});
    } else if (msg.t === 'update' && welcomed) {
      CM.session.receive(msg);
    } else if (msg.t === 'closed') {
      end('gone', null);
    } else if (msg.t === 'error') {
      end(null, failure(msg.code, msg.message), {keep: msg.code === 'outdated'});
    }
  }

  function setWatchVisibility(visibility) {
    return st.seat != null && welcomed && send({t: 'watchVisibility', visibility});
  }

  function setRandomOpponents(allow) {
    return st.seat != null && welcomed && send({t: 'randomOpponents', allow});
  }

  function ready(deck) {
    if (!st.code || !token || !welcomed) return false;
    const list = Array.isArray(deck) ? deck.slice() : CM.decks.get(nextSeat());
    return send({t: 'ready', deck: list});
  }
  function resume() {
    if (busy()) return false;
    const e = read();
    if (!e || Date.now() - e.at > MAX_AGE || e.server !== CM.config.server()) return false;
    server = e.server; token = e.token; own = e.own || null;
    Object.assign(st, {code: e.code, seat: e.seat, lobby: null, error: null, reason: null});
    if (e.settings) adopt(e.settings);
    retry = 0;
    set({state: 'connecting'});
    open();
    return true;
  }
  function leave() {
    if (!busy() && !token) { clear(); restore(); return false; }
    if (!st.spectator) send({t: 'leave'}); // queued before the close frame
    end('left', null, {quit: true});
    return true;
  }
  function state() { return {state: st.state, code: st.code, seat: st.seat, lobby: st.lobby, error: st.error, rtt, spectator: st.spectator}; }

  // An entry older than 4 h is dead: give its owner their own settings back.
  (function sweep() {
    const e = read();
    if (!e) { try { if (localStorage.getItem(KEY) != null) clear(); } catch {} return; }
    if (Date.now() - e.at > MAX_AGE) { clear(); if (e.own) CM.settings.set(e.own); }
  })();
  addEventListener('online', () => { if (st.state === 'reconnecting') { retry = 0; open(); } });

  CM.online = {create, join, joinRandom, watch, watchRandom, storedWatch, setWatchVisibility, setRandomOpponents, ready, resume, leave, state, stored, engineHash, engine: () => engine, engineReady: () => engineReady};
})();
