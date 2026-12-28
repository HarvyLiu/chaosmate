'use strict';
// Two-browser online audit (docs/design/online.md section 8 "Two browsers"; tasks/m2/b5-e2e.md).
// Starts `wrangler dev` (local, no account; TEST_HOOKS and ALLOW_FILE_ORIGIN) on port 8787 and a static
// server for the repo on 8897 (Chrome sends Origin "file://" from file:// pages, which the Worker does not
// allow, so the app is served over http://127.0.0.1). Each scenario opens two Chrome pages (one per player)
// at index.html?server=ws://127.0.0.1:8787 and plays with real mouse input.
//   classic   : setup Online, create, code from the DOM, join, ready, 1.e4 e5, off-turn click ignored, a card
//               move (seeded: White's first draw is Rain Boots), privacy over every received WebSocket frame
//               and the DOM, reload of page 2 mid-match, resign by the waiting seat, rematch swaps colours
//   duel      : seeded Chaos draw (die 1, its world number, wakes it), Trial by Combat played, a duel with sealed picks
//   reduced   : the opening and a card move under prefers-reduced-motion
//   phone     : setup, create, join (with a bad code first) and the lobby at 390 px, no overflow
// Not exercised by this audit (out of scope): lobby error copy, the Leave confirm,
// New code, the Reconnecting dialog and 'by abandonment'.
// `debug` frames reach the server through the page's own socket (a WebSocket wrapper installed by this test,
// so no app hook exists). A second DevTools connection per page records Network.webSocketFrameReceived.
// Screenshots: %TEMP%\opencode\m2\b5-*.png. Usage: node tests/audit/online.cjs
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), net = require('node:net');
const {spawn, execFileSync} = require('node:child_process');
const cdp = require('./cdp.cjs');

const ROOT = path.join(__dirname, '..', '..');
const SERVER = path.join(ROOT, 'server');
const PORT = 8787, STATIC = 8897;
const URL_ = `http://127.0.0.1:${STATIC}/index.html?server=ws://127.0.0.1:${PORT}`;
const shots = path.join(process.env.TEMP || os.tmpdir(), 'opencode', 'm2');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0;
const notes = [];
function ok(cond, msg) { if (!cond) throw new Error(msg); passed++; }

// ---- seeded RNG (same stream as server/src/room.js mulberry; White shuffle, Black shuffle, then dice) ----
function mulberry(state) {
  let t = (state + 0x6d2b79f5) >>> 0;
  const next = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [next, ((t ^ (t >>> 14)) >>> 0) / 4294967296];
}
function simulate(seed, white, black) {
  let state = seed >>> 0;
  const rnd = () => { const [s, v] = mulberry(state); state = s; return v; };
  const shuffle = list => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const w = shuffle(white), b = shuffle(black);
  return {w, b, die: 1 + Math.floor(rnd() * 6)};
}
function findSeed(white, black, want) {
  for (let seed = 1; seed < 100000; seed++) if (want(simulate(seed, white, black))) return seed;
  throw new Error('no seed found');
}

// Decks with no card in common, so any card of the other deck seen by a page is a leak.
const DECKS = {
  classic: {
    settings: {preset: 'Standard'},
    White: ['boots', 'boots', 'watch', 'retreat', 'leap', 'lance', 'ram', 'compass', 'mask', 'echo'],
    Black: ['tiptoe', 'tiptoe', 'relay', 'slip', 'feint', 'vault', 'anchor', 'escort', 'ferryman', 'mirror']
  },
  // Phone scenario: a Chaos room with a Random world (no world cards in the decks).
  chaos: {
    settings: {preset: 'Chaos'},
    White: ['boots', 'boots', 'watch', 'retreat', 'leap', 'lance', 'ram', 'compass', 'mask', 'echo'],
    Black: ['tiptoe', 'tiptoe', 'relay', 'slip', 'feint', 'vault', 'anchor', 'escort', 'ferryman', 'mirror']
  },
  duel: {
    settings: {preset: 'Unhinged'}, // table-rules.md: world cards play as on the Full Table; move cards become slot laws
    White: ['boots', 'boots', 'watch', 'watch', 'retreat', 'leap', 'lance', 'compass', 'tunnel', 'duel'],
    Black: ['tiptoe', 'tiptoe', 'relay', 'slip', 'feint', 'vault', 'ram', 'anchor', 'escort', 'mirror']
  },
  // Second Post online: the opponent's extra draw is hidden, but it is still a draw (not an empty deck).
  post: {
    settings: {preset: 'Standard'},
    White: ['post', 'post', 'watch', 'retreat', 'leap', 'lance', 'ram', 'compass', 'mask', 'echo'],
    Black: ['tiptoe', 'tiptoe', 'relay', 'slip', 'feint', 'vault', 'anchor', 'escort', 'ferryman', 'mirror']
  },
  split: {
    settings: {preset: 'Standard'},
    White: ['boots', 'boots', 'watch', 'retreat', 'leap', 'lance', 'ram', 'compass', 'mask', 'split'],
    Black: ['tiptoe', 'tiptoe', 'relay', 'slip', 'feint', 'vault', 'anchor', 'escort', 'ferryman', 'mirror']
  },
  sniper: {
    settings: {preset: 'Standard'},
    White: ['boots', 'boots', 'watch', 'retreat', 'leap', 'lance', 'ram', 'compass', 'mask', 'sniper'],
    Black: ['tiptoe', 'tiptoe', 'relay', 'slip', 'feint', 'vault', 'anchor', 'escort', 'ferryman', 'mirror']
  },
  bomb: {
    settings: {preset: 'Standard'},
    White: ['boots', 'boots', 'watch', 'retreat', 'leap', 'lance', 'ram', 'compass', 'mask', 'bomb'],
    Black: ['tiptoe', 'tiptoe', 'relay', 'slip', 'feint', 'vault', 'anchor', 'escort', 'ferryman', 'mirror']
  },
  dragon: {
    settings: {preset: 'Standard'},
    White: ['boots', 'boots', 'watch', 'retreat', 'leap', 'lance', 'ram', 'compass', 'mask', 'dragon'],
    Black: ['tiptoe', 'tiptoe', 'relay', 'slip', 'feint', 'vault', 'anchor', 'escort', 'ferryman', 'mirror']
  }
};
const NAMES = {White: '<Jules>', Black: '\u68cb\u53cb'};
const SEEDS = {
  classic: findSeed(DECKS.classic.White, DECKS.classic.Black, r => r.w[r.w.length - 1] === 'boots'),
  // White's first draw is the Chaos card and the world die shows its number, 1 (docs/design/chaos-activation.md)
  duel: findSeed(DECKS.duel.White, DECKS.duel.Black, r => r.w[r.w.length - 1] === 'duel' && r.die === 1),
  post: findSeed(DECKS.post.White, DECKS.post.Black, r => r.w[r.w.length - 1] === 'post'),
  split: findSeed(DECKS.split.White, DECKS.split.Black, r => r.w[r.w.length - 1] === 'split'),
  dragon: findSeed(DECKS.dragon.White, DECKS.dragon.Black, r => r.w.at(-1) === 'dragon'),
  sniper: findSeed(DECKS.sniper.White, DECKS.sniper.Black, r => r.w.at(-1) === 'sniper'),
  bomb: findSeed(DECKS.bomb.White, DECKS.bomb.Black, r => r.w.at(-1) === 'bomb')
};
const sq = name => 'abcdefgh'.indexOf(name[0]) + 8 * (8 - Number(name[1]));

// ---- processes ----
const logs = [];
let wrangler = null, persist = null, statics = null;
const portBusy = port => new Promise(resolve => {
  const s = net.connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});
async function startWrangler() {
  for (const p of [PORT, STATIC]) if (await portBusy(p)) throw new Error(`port ${p} is busy: stop the other process first`);
  persist = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-e2e-'));
  const bin = path.join(SERVER, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  wrangler = spawn(process.execPath, [bin, 'dev', '--port', String(PORT), '--ip', '127.0.0.1',
    '--var', 'TEST_HOOKS:1', '--var', 'ALLOW_FILE_ORIGIN:1', '--persist-to', persist,
    '--show-interactive-dev-session=false', '--log-level', 'log'],
  {cwd: SERVER, env: {...process.env, NO_COLOR: '1', CI: '1'}, stdio: ['ignore', 'pipe', 'pipe']});
  let tail = '';
  const onData = d => { tail += d.toString(); const lines = tail.split(/\r?\n/); tail = lines.pop(); logs.push(...lines); };
  wrangler.stdout.on('data', onData); wrangler.stderr.on('data', onData);
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    if (wrangler.exitCode != null) throw new Error('wrangler exited:\n' + logs.slice(-20).join('\n'));
    if (logs.some(l => l.includes('Ready on'))) break;
    await sleep(250);
  }
  if (!logs.some(l => l.includes('Ready on'))) throw new Error('wrangler did not start:\n' + logs.slice(-20).join('\n'));
  const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2'};
  statics = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(ROOT) || file.startsWith(SERVER) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, {'Content-Type': MIME[path.extname(file)] || 'application/octet-stream'});
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => statics.listen(STATIC, '127.0.0.1', r));
}
async function stopAll() {
  if (statics) await new Promise(r => statics.close(r));
  if (wrangler && wrangler.exitCode == null) {
    try { execFileSync('taskkill', ['/T', '/F', '/PID', String(wrangler.pid)], {stdio: 'ignore'}); } catch { try { wrangler.kill(); } catch {} }
    for (let i = 0; i < 40 && wrangler.exitCode == null; i++) await sleep(100);
  }
  if (persist) for (let i = 0; i < 10; i++) { try { fs.rmSync(persist, {recursive: true, force: true}); break; } catch { await sleep(300); } }
}

// ---- page helpers ----
const problems = (page, allow = []) => {
  const e = page.errors();
  return [...e.exceptions, ...e.console, ...e.log, ...e.failed].filter(p => !allow.some(a => p.includes(a)));
};
async function openPlayer(name, options) {
  const page = await cdp.open(URL_, options);
  page.name = name;
  await page.waitFor('window.CM && CM.shell && CM.shell.current() === "title"', 8000);
  await installHooks(page);
  return page;
}
// A WebSocket wrapper (to send `debug` frames through the page's own authenticated socket) and a second
// DevTools connection that records every received frame via Network.webSocketFrameReceived.
async function installHooks(page) {
  await page.eval(() => {
    if (window.__socks) return;
    const Orig = window.WebSocket; window.__socks = [];
    window.WebSocket = class extends Orig { constructor(...a) { super(...a); window.__socks.push(this); } };
  });
  if (page.net) return;
  const port = Number(fs.readFileSync(path.join(page.profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find(t => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('tap connection failed')); });
  const tap = page.net = {frames: [], raw: 0, ws};
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.method !== 'Network.webSocketFrameReceived') return;
    const text = d.params.response.payloadData;
    tap.raw++;
    if (typeof text !== 'string' || text[0] !== '{') return; // 'pong' and friends are not JSON
    tap.frames.push(JSON.parse(text));
  };
  ws.send(JSON.stringify({id: 1, method: 'Network.enable'}));
  await sleep(150);
}
async function closePlayer(page) {
  if (!page) return;
  try { if (page.net) page.net.ws.close(); } catch {}
  try { await page.close(); } catch {}
}
async function waitFrame(page, pred, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const f = page.net.frames.find(pred); if (f) return f; await sleep(30); }
  throw new Error(`${page.name}: timed out waiting for a frame`);
}
const idle = page => page.waitFor('!document.documentElement.classList.contains("is-transitioning")', 5000);
// Click an element with the real mouse (or a tap on touch pages), on a point that really hits it.
async function press(page, selector, touch = false) {
  await page.waitFor(`!!document.querySelector(${JSON.stringify(selector)})`, 5000);
  await idle(page);
  const pt = await page.eval(s => {
    const el = document.querySelector(s); el.scrollIntoView({block: 'center'});
    const r = el.getBoundingClientRect();
    for (const [fx, fy] of [[.5, .5], [.3, .5], [.7, .5], [.5, .3], [.5, .7], [.2, .2], [.8, .8]]) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy, hit = document.elementFromPoint(x, y);
      if (hit && (el === hit || el.contains(hit))) return {x, y};
    }
    const c = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {bad: (c ? c.tagName + '.' + c.className : 'nothing') + ' rect ' + [r.left, r.top, r.width, r.height].map(Math.round)};
  }, selector);
  ok(pt && !pt.bad, `${page.name}: ${selector} is not clickable (covered by ${pt && pt.bad})`);
  if (touch) await page.tap(pt.x, pt.y); else await page.mouse(pt.x, pt.y, 'click');
}
// Click the visible button with this exact text inside the open dialog (or the scope).
async function pressText(page, scope, text) {
  const pt = await page.eval((scope, text) => {
    const b = [...document.querySelectorAll(scope + ' button')].find(x => x.textContent.trim() === text && !x.disabled && x.getClientRects().length);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return {x: r.left + r.width / 2, y: r.top + r.height / 2};
  }, scope, text);
  ok(pt, `${page.name}: no enabled "${text}" button in ${scope}`);
  await page.mouse(pt.x, pt.y, 'click');
}
async function waitText(page, scope, text, ms = 6000) {
  await page.waitFor(`[...document.querySelectorAll(${JSON.stringify(scope + ' button')})].some(x => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled)`, ms);
}
async function setDeck(page, seat, list) {
  const res = await page.eval((seat, list) => {
    for (const id of CM.decks.get(seat).slice()) CM.decks.remove(seat, id);
    return list.map(id => CM.decks.add(seat, id));
  }, seat, list);
  ok(res.every(Boolean), `${page.name}: deck for ${seat} rejected ${JSON.stringify(res)}`);
}
async function toSetupOnline(page, touch = false) {
  await press(page, '[data-go="setup"]', touch);
  await page.waitFor('CM.shell.current() === "setup"', 5000); await idle(page);
  await press(page, '[data-mode="online"]', touch);
  await page.waitFor('document.querySelector("[data-mode=online]").getAttribute("aria-pressed") === "true"', 3000);
}
async function createRoom(page, scenario, touch = false, short = false) {
  await toSetupOnline(page, touch);
  ok(await page.eval('document.querySelector("[data-start]").textContent.trim()') === 'Create room', `${page.name}: setup shows Create room when Online is chosen`);
  ok(await page.eval('getComputedStyle(document.querySelector(".deck-slot[data-seat=Black]")).display === "none" || document.querySelector(".deck-slot[data-seat=Black]").offsetParent === null'), 'the Black deck slot is hidden online');
  const d = DECKS[scenario];
  // These scenarios use 10-card decks: Classic Blitz (Standard, 15 cards, is the default since time-control.md).
  await press(page, '[data-clock="game"]', touch);
  await page.waitFor('CM.settings.clock === "game" && document.querySelector("[data-format=Blitz]").offsetParent !== null', 3000);
  await press(page, '[data-format="Blitz"]', touch);
  await page.waitFor('CM.settings.format === "Blitz"', 3000);
  if (d.settings.preset !== 'Standard') {
    await press(page, `[data-preset="${d.settings.preset}"]`, touch);
    await page.waitFor(`CM.settings.values().preset === "${d.settings.preset}"`, 3000);
  }
  await setDeck(page, 'White', short ? d.White.slice(0, -1) : d.White);
  await page.waitFor('!document.querySelector("[data-start]").disabled', 3000);
  await press(page, '[data-start]', touch);
  await page.waitFor('CM.shell.current() === "online"', 5000);
  if (scenario === 'classic') await page.eval(name => { document.querySelector('[data-nickname="create"]').value = '  ' + name + ' '; }, NAMES.White);
  await press(page, '[data-create]', touch);
  await page.waitFor('/^[A-HJ-NP-Z]{4,6}$/.test(document.querySelector("[data-share-code]").textContent.trim())', 8000);
  return page.eval('document.querySelector("[data-share-code]").textContent.trim()');
}
async function joinRoom(page, code, touch = false, nickname = '') {
  await toSetupOnline(page, touch);
  await press(page, '[data-join]', touch);
  await page.waitFor('CM.shell.current() === "online" && !document.querySelector("[data-panel=join]").hidden', 5000);
  await page.eval(() => document.querySelector('[data-code]').focus());
  await page.send('Input.insertText', {text: code});
  await page.eval(name => { document.querySelector('[data-nickname="join"]').value = name; }, nickname);
  await press(page, '.online [data-join]', touch);
  await page.waitFor('!document.querySelector("[data-panel=lobby]").hidden', 8000);
}
async function readyPlayer(page, touch = false) {
  await page.waitFor('!document.querySelector(".online [data-ready]").disabled', 5000);
  await press(page, '.online [data-ready]', touch);
}

// Page 1 creates, page 2 joins, and both submit their decks.
async function startMatch(p1, p2, scenario, seed, watch = false) {
  const code = await createRoom(p1, scenario);
  ok(/^[A-HJ-NP-Z]{4,6}$/.test(code), `room code read from the DOM: ${code}`);
  await p1.waitFor('CM.online.state().lobby !== null', 5000);
  if (seed != null) {
    await p1.eval(seed => window.__socks[window.__socks.length - 1].send(JSON.stringify({t: 'debug', seed})), seed);
    await waitFrame(p1, f => f.t === 'debug' && f.ok === true);
    passed++; // the debug frame was accepted (TEST_HOOKS, loopback)
  }
  if (watch) {
    await press(p1, '[data-watch-mode="code"]');
    await p1.waitFor('CM.online.state().lobby?.watch === "code"');
  }
  await readyPlayer(p1);
  await p1.waitFor('CM.online.state().lobby?.seats.White.ready');
  await joinRoom(p2, code, false, scenario === 'classic' ? NAMES.Black : '');
  if (scenario === 'classic') {
    for (const p of [p1, p2]) await p.waitFor(`document.querySelector('[data-players]').textContent.includes(${JSON.stringify(NAMES.Black)})`);
    ok(await p1.eval(names => [...document.querySelectorAll('[data-players] bdi')].map(n => n.textContent).join() === names.join(), Object.values(NAMES)), 'lobby renders both nicknames as plain text');
  }
  const d = DECKS[scenario];
  ok(await p2.eval('CM.settings.values().preset') === d.settings.preset, 'the joiner adopts the room settings');
  await setDeck(p2, 'Black', d.Black);
  await readyPlayer(p2);
  for (const p of [p1, p2]) await p.waitFor('CM.shell.current() === "table" && CM.match.phase === "play" && !!CM.match.s', 10000);
  for (const p of [p1, p2]) await idle(p);
  return code;
}
const state = page => page.eval(() => ({turn: CM.match.s.turn, b: CM.match.s.b.join(','), seat: CM.match.seat, phase: CM.match.phase, hands: CM.match.hands, result: CM.match.result, mode: CM.match.s.mode, woken: CM.match.s.woken}));
const boardFree = page => page.waitFor(`(() => { if (document.querySelector('.mo-banner')) return false; const b = document.querySelector('[data-board]').getBoundingClientRect();
  return [[.5, .5], [.06, .06], [.94, .94]].every(([x, y]) => { const e = document.elementFromPoint(b.left + b.width * x, b.top + b.height * y); return !!e && !!e.closest('[data-board]'); }); })()`, 6000);
// Real-mouse chess move for the seat on the page: wait for its turn, select, click the target.
async function play(page, from, to, opts = {}) {
  await page.waitFor(`CM.match.phase === "play" && CM.session.activeSeat() === CM.match.seat`, 10000);
  await boardFree(page);
  if (opts.card) await pressCard(page, opts.card);
  await page.click(`[data-sq="${sq(from)}"]`);
  ok(await page.eval(`CM.match.selected === ${sq(from)}`), `${page.name}: ${from} selected`);
  await page.click(`[data-sq="${sq(to)}"]`);
}
async function pressCard(page, id) {
  await page.waitFor(`CM.match.hands[CM.match.seat].includes(${JSON.stringify(id)})`, 5000);
  const pt = await page.eval(id => {
    const name = cards[id][1];
    const slot = [...document.querySelectorAll('.hand__slot')].find(s => s.textContent.includes(name));
    if (!slot) return null;
    const r = slot.getBoundingClientRect();
    for (let iy = 1; iy < 8; iy++) for (let ix = 1; ix < 8; ix++) {
      const x = r.left + r.width * ix / 8, y = r.top + r.height * iy / 8, hit = document.elementFromPoint(x, y);
      if (hit && hit.closest('.hand__slot') === slot) return {x, y};
    }
    return null;
  }, id);
  ok(pt, `${page.name}: hand card ${id} is not clickable`);
  await page.mouse(pt.x, pt.y, 'move');
  await sleep(120);
  await page.mouse(pt.x, pt.y, 'click');
  await page.waitFor(`CM.match.held >= 0 && CM.match.hands[CM.match.seat][CM.match.held] === ${JSON.stringify(id)}`, 3000);
}
// Both pages agree on the board and whose turn it is.
async function synced(p1, p2, tag) {
  await p1.waitFor('CM.match.phase === "play"', 8000); await p2.waitFor('CM.match.phase === "play"', 8000);
  const a = await state(p1), b = await state(p2);
  ok(a.b === b.b && a.turn === b.turn, `${tag}: pages agree (${a.turn} vs ${b.turn})`);
  return a;
}

// ---- privacy: every received frame, parsed as JSON ----
// view.used: both seats' spent cards, public since chaos-engine stage 1 (design 3.5).
const PUBLIC = ['view.s.woken[]', 'view.lastMove.roll.woke', 'events[].detail.roll.woke', 'view.lastMove.replaced', 'events[].detail.replaced', 'view.s.mode', 'view.s.lastMove.card', 'view.lastMove.card', 'view.lastMove.world', 'view.history[].card', 'view.world', 'view.fight.card', 'events[].detail.card',
  'view.used.White[]', 'view.used.Black[]'];
const NOT_CARD = ['events[].name', 't', 'view.phase'];
// Public world die fields (docs/design/chaos-activation.md): a woken id is no secret.
const WORLD_DIE = ['view.s.woken[]', 'view.lastMove.roll.woke', 'events[].detail.roll.woke'];
function walk(v, p, out) {
  if (typeof v === 'string') out.push([p, v]);
  else if (Array.isArray(v)) v.forEach(x => walk(x, p + '[]', out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push([p ? p + '.' + k + '#key' : k + '#key', null]); walk(x, p ? p + '.' + k : k, out); }
}
// own: ids this page may hold; hidden: ids the other seat holds and that never became public.
async function auditFrames(page, own, hidden, tag) {
  const cardIds = new Set(await page.eval('Object.keys(cards)'));
  let ids = 0;
  for (const f of page.net.frames) {
    const hits = [];
    walk(f, '', hits);
    for (const [p] of hits.filter(h => h[1] === null)) {
      ok(!/(^|\.)(choices|deck|decks)#key$/.test(p), `${tag}: ${page.name} received a forbidden field ${p} in ${f.t}`);
    }
    for (const [p, v] of hits) {
      if (v === null || !cardIds.has(v) || NOT_CARD.includes(p)) continue; // event, message and phase names (e.g. 'duel') are not card ids
      ids++;
      if (p === 'view.hand[]') ok(own.has(v), `${tag}: ${page.name} was sent card ${v} in view.hand that is not in its own deck`);
      else if (p === 'events[].detail.id') continue; // checked per event below
      else ok(PUBLIC.includes(p), `${tag}: ${page.name} received card id ${v} at ${p} (${f.t})`);
      ok(!hidden.has(v) || PUBLIC.includes(p), `${tag}: ${page.name} received the opponent's unplayed card ${v} at ${p}`);
    }
    for (const e of f.events || []) {
      if (e.name === 'world') ok(typeof e.detail.id === 'string', `${tag}: world event carries an id`);
      if (e.name === 'draw') {
        if (e.detail.seat === f.seat) ok(e.detail.id === null || own.has(e.detail.id), `${tag}: own draw ${e.detail.id} is in the own deck`);
        else ok(e.detail.id === null, `${tag}: ${page.name} received the opponent's draw id ${e.detail.id}`);
      }
    }
  }
  for (const id of hidden) {
    const leaked = page.net.frames.some(f => { const hits = []; walk(f, '', hits); return hits.some(([p, v]) => v === id && !PUBLIC.includes(p) && !NOT_CARD.includes(p)); });
    ok(!leaked, `${tag}: ${page.name} received hidden card ${id}`);
  }
  return ids;
}
// No node on the page shows a card the other seat holds (text, aria-label, title, or a card face).
async function domLeaks(page, hiddenIds) {
  return page.eval(hidden => {
    let text = '';
    for (const id of ['screen', 'overlay', 'dialog']) {
      const el = document.getElementById(id); if (!el) continue;
      text += ' ' + el.textContent;
      for (const n of el.querySelectorAll('[aria-label],[title]')) text += ' ' + (n.getAttribute('aria-label') || '') + ' ' + (n.getAttribute('title') || '');
    }
    const own = CM.match.hands[CM.match.seat];
    const faces = [...document.querySelectorAll('.cm-card:not(.cm-card--back), .cm-face, [data-card]')].filter(n => !n.closest('.hand-fly') && !n.closest('.hand__slot') && !n.closest('.tbl__played')).length;
    const names = hidden.map(id => cards[id][1]).filter(n => text.includes(n));
    const slots = document.querySelectorAll('.hand__slot').length;
    return {names, faces, slots, own: own.length};
  }, hiddenIds);
}

// ---- scenarios ----
async function openingAndCard(p1, p2, scenario) {
  // Real mouse: 1.e4 e5, then White plays Rain Boots (a card-only sidestep e4-d4).
  ok(await p1.eval('CM.match.seat') === 'White' && await p2.eval('CM.match.seat') === 'Black', 'creator is White, joiner is Black');
  ok(!(await p1.eval('document.querySelector("[data-board]").classList.contains("is-flipped")')), 'White sees the board unflipped');
  ok(await p2.eval('document.querySelector("[data-board]").classList.contains("is-flipped")'), 'Black sees the board flipped');
  // Off-turn: Black clicks its own pawn during White's turn; nothing gets selected.
  await boardFree(p2);
  await p2.click(`[data-sq="${sq('e7')}"]`);
  ok(await p2.eval('CM.match.selected === -1'), 'off-turn click selects nothing');
  await play(p1, 'e2', 'e4');
  await p2.waitFor('CM.match.s.b[' + sq('e4') + '] === "P" && CM.session.activeSeat() === "Black"', 8000);
  await p1.waitFor('CM.match.phase === "play" && CM.session.activeSeat() === "Black"', 8000);
  await p1.waitFor('document.querySelectorAll(".hand__slot").length === 1');
  await p1.click('.hand__slot');
  await p1.waitFor('document.querySelector("#dialog[open].cm-inspect")');
  ok(await p1.eval('document.querySelector("#dialog .btn--primary").disabled && CM.match.held === -1'), 'opponent turn allows inspection and disables Select');
  await play(p2, 'e7', 'e5');
  await p1.waitFor('CM.match.s.b[' + sq('e5') + '] === "p" && CM.session.activeSeat() === "White"', 8000);
  const a = await synced(p1, p2, '1.e4 e5');
  ok(await p1.eval('document.querySelector("#dialog[open].cm-inspect .btn--primary:not([disabled])")?.textContent === "Select" && CM.match.held === -1'), 'inspection stays open and Select is enabled when the turn arrives');
  await p1.click('#dialog .btn--quiet');
  await p1.waitFor('!document.querySelector("#dialog[open]")');
  ok(a.b.split(',')[sq('e4')] === 'P' && a.b.split(',')[sq('e5')] === 'p', '1.e4 e5 on both boards');
  ok(a.hands.White.length === 1 && a.hands.White[0] === 'boots', `seeded draw: White holds Rain Boots (got ${JSON.stringify(a.hands.White)})`);
  const handB = (await state(p2)).hands.Black;
  ok(handB.length === 1 && DECKS[scenario].Black.includes(handB[0]), 'Black holds one card from its own deck');
  await play(p1, 'e4', 'd4', {card: 'boots'});
  await p2.waitFor('CM.match.s.b[' + sq('d4') + '] === "P" && CM.session.activeSeat() === "Black"', 8000);
  await p1.waitFor('CM.match.s.b[' + sq('d4') + '] === "P"', 8000);
  const s = await synced(p1, p2, 'Rain Boots');
  const nextDraw = simulate(SEEDS[scenario], DECKS[scenario].White, DECKS[scenario].Black).w;
  ok(s.hands.White.length === 1 && s.hands.White[0] === nextDraw[nextDraw.length - 2], `White spent Rain Boots and drew the seeded next card (got ${JSON.stringify(s.hands.White)}, want ${nextDraw[nextDraw.length - 2]})`);
  ok(await p2.eval('CM.match.lastMove.card === "boots"'), 'Black saw the played card');
  return s;
}

async function classic() {
  let p1, p2;
  try {
    p1 = await openPlayer('p1', {width: 1280, height: 800});
    p2 = await openPlayer('p2', {width: 1280, height: 800});
    await startMatch(p1, p2, 'classic', SEEDS.classic);
    for (const p of [p1, p2]) ok(await p.eval('CM.match.clocks.White === 180000 && CM.match.clocks.Black === 180000 && !CM.session.tick() && !document.querySelector(".bar.is-running")'), `${p.name} has two stopped Classic opening clocks`);
    await openingAndCard(p1, p2, 'classic');

    // Privacy over every received frame and the DOM
    const whiteDeck = new Set(DECKS.classic.White), blackDeck = new Set(DECKS.classic.Black);
    const hands = (await state(p1)).hands, hb = (await state(p2)).hands;
    const hiddenBlack = new Set(hb.Black), hiddenWhite = new Set(hands.White);
    ok(hiddenBlack.size > 0 && hiddenWhite.size > 0, 'both seats hold unplayed cards');
    ok([...hiddenBlack].every(id => !hiddenWhite.has(id)), 'the hands share no card (disjoint decks)');
    const seen1 = await auditFrames(p1, whiteDeck, hiddenBlack, 'p1 frames');
    const seen2 = await auditFrames(p2, blackDeck, hiddenWhite, 'p2 frames');
    ok(seen1 > 0 && seen2 > 0, `card ids were found in the frames (${seen1}, ${seen2}) so the audit is not vacuous`);
    ok(p1.net.frames.some(f => f.t === 'update') && p2.net.frames.some(f => f.t === 'welcome'), 'update and welcome frames were recorded');
    const d1 = await domLeaks(p1, [...hiddenBlack]), d2 = await domLeaks(p2, [...hiddenWhite]);
    ok(d1.names.length === 0 && d2.names.length === 0, `no opponent card name in the DOM (${JSON.stringify([d1.names, d2.names])})`);
    ok(d1.faces === 0 && d2.faces === 0, `no stray card faces outside the own hand (${d1.faces}, ${d2.faces})`);
    ok(d1.slots <= d1.own && d2.slots <= d2.own, `hand slots never exceed own cards (${d1.slots}/${d1.own}, ${d2.slots}/${d2.own})`);
    // Online the hand shows the own seat even while the opponent thinks: the draw after the own move appears once the move settled.
    await p1.waitFor('document.querySelectorAll(".hand__slot").length === CM.match.hands.White.length', 6000);
    ok(true, 'while waiting for the opponent White\'s hand DOM shows every card it holds');

    // Reload page 2 mid-match (Black to move): Return to room, same position
    const before = await state(p2);
    const history = await p2.eval('CM.match.history');
    ok(history.length === 3 && history.at(-1).card === 'boots' && history.at(-1).seat === 'White', 'the card move includes its actual acting seat');
    ok(await p2.eval('document.querySelector("[data-played-label]").textContent.includes("<Jules>")'), 'the opponent’s recent card names the player');
    await boardFree(p2);
    await press(p2, `[data-sq="${sq('g8')}"]`);
    await press(p1, '[data-menu]');
    await press(p1, '[data-request-draw]');
    await p2.waitFor('CM.match.drawOffer?.from === "White" && document.getElementById("toast").textContent.includes("Respond in Menu")');
    ok(await p2.eval(i => CM.match.selected === i && CM.match.phase === 'play', sq('g8')), 'an offer preserves the receiver’s board selection');
    await p2.eval('window.__old = 1');
    await p2.send('Page.reload');
    await p2.waitFor('!window.__old && window.CM && CM.shell && CM.shell.current() === "title"', 10000);
    await installHooks(p2);
    await p2.waitFor('[...document.querySelectorAll(".title button")].some(b => /^Return to room/.test(b.textContent.trim()))', 5000);
    ok(true, 'title offers Return to room after a reload');
    const pt = await p2.eval(() => { const b = [...document.querySelectorAll('.title button')].find(x => /^Return to room/.test(x.textContent.trim())); const r = b.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; });
    await p2.mouse(pt.x, pt.y, 'click');
    await p2.waitFor('CM.shell.current() === "table" && CM.match.phase === "play" && !!CM.match.s', 10000);
    await idle(p2);
    const after = await state(p2);
    ok(after.b === before.b && after.turn === before.turn && after.seat === 'Black' && JSON.stringify(after.hands.Black) === JSON.stringify(before.hands.Black), 'the reloaded page returns to the same position, seat and hand');
    ok(await p2.eval('document.querySelector("[data-board]").classList.contains("is-flipped")'), 'Black still sees the flipped board after the reload');
    ok(JSON.stringify(await p2.eval('CM.match.history')) === JSON.stringify(history), 'reload restores the full public move history');
    ok(await p2.eval(names => document.querySelector('.bar--bottom [data-name]').textContent === names.Black, NAMES), 'reload keeps the player nickname');
    ok(await p2.eval('CM.match.drawOffer?.from === "White"'), 'reload restores the pending draw offer');
    await press(p2, '[data-menu]');
    await waitText(p2, 'dialog[open]', 'Respond to draw');
    await press(p2, '[data-request-draw]');
    await pressText(p2, '.mo-draw-dialog', 'Decline');
    for (const p of [p1, p2]) await p.waitFor('!CM.match.drawOffer && CM.match.phase === "play"');
    await play(p2, 'g8', 'f6'); // the reloaded page can still move
    await p1.waitFor('CM.match.s.b[' + sq('f6') + '] === "n" && CM.session.activeSeat() === "White"', 8000);
    await synced(p1, p2, 'after reload');
    await p1.waitFor('document.querySelectorAll(".hand__slot").length === CM.match.hands.White.length && CM.match.hands.White.length > 0', 5000);
    ok(true, 'on its own turn White\'s hand shows every card it holds');

    // Resign by the waiting seat (Black waits while White is to move)
    await boardFree(p2);
    await press(p2, '[data-menu]');
    await waitText(p2, 'dialog[open]', 'Resign');
    await pressText(p2, 'dialog[open]', 'Resign');
    await waitText(p2, 'dialog[open]', 'Keep playing');
    await pressText(p2, 'dialog[open]', 'Resign');
    for (const p of [p1, p2]) await p.waitFor('document.querySelector("dialog[open].mo-over-dialog") && CM.match.phase === "over"', 8000);
    ok(/^White seat wins/.test(await p1.eval('CM.match.result')) && /resignation/.test(await p2.eval('CM.match.result')), 'resign by the waiting seat: White wins by resignation on both pages');
    // The game-over dialog must not expose the other seat's cards either
    const dOver1 = await domLeaks(p1, [...hiddenBlack]), dOver2 = await domLeaks(p2, [...hiddenWhite]);
    ok(dOver1.names.length === 0 && dOver2.names.length === 0, `no opponent card name in the DOM after the match is over (${JSON.stringify([dOver1.names, dOver2.names])})`);
    ok(await p1.eval('document.querySelector(".mo-over-dialog .cm-dialog__title").textContent.trim()') === NAMES.White + ' wins', 'game-over headline names the winning player');

    // Rematch swaps colours
    for (const p of [p1, p2]) await waitText(p, '.mo-over-dialog', 'Rematch');
    await pressText(p1, '.mo-over-dialog', 'Rematch');
    await p1.waitFor('/Waiting for your friend/.test(document.querySelector(".mo-over__wait").textContent)', 3000);
    ok(true, 'rematch shows the waiting line for the first requester');
    await pressText(p2, '.mo-over-dialog', 'Rematch');
    for (const p of [p1, p2]) await p.waitFor('CM.match.phase === "play" && !document.querySelector("dialog[open].mo-over-dialog") && CM.match.s && CM.match.s.b[60] === "K"', 10000);
    ok(await p1.eval('CM.match.seat') === 'Black' && await p2.eval('CM.match.seat') === 'White', 'rematch swaps colours (creator now Black, joiner White)');
    for (const p of [p1, p2]) ok(await p.eval(names => CM.match.history.length === 0 && CM.match.names.White === names.Black && CM.match.names.Black === names.White, NAMES), 'rematch clears history and swaps the nicknames with their participants');
    await p1.waitFor('document.querySelector("[data-board]").classList.contains("is-flipped")', 3000);
    ok(!(await p2.eval('document.querySelector("[data-board]").classList.contains("is-flipped")')), 'boards re-orient after the swap');
    await play(p2, 'd2', 'd4'); // the new White (page 2) moves first
    await p1.waitFor('CM.match.s.b[' + sq('d4') + '] === "P"', 8000);
    ok(true, 'the new White moves first after the rematch');
    for (const p of [p1, p2]) await p.waitFor('CM.match.phase === "play"');
    await boardFree(p2);
    await press(p2, '[data-menu]');
    await press(p2, '[data-request-draw]');
    await p1.waitFor('CM.match.drawOffer?.from === "White"');
    await boardFree(p1);
    await press(p1, '[data-menu]');
    await press(p1, '[data-request-draw]');
    await pressText(p1, '.mo-draw-dialog', 'Accept draw');
    for (const p of [p1, p2]) {
      await p.waitFor('CM.match.result === "Draw · agreement" && document.querySelector(".mo-over__how")?.textContent === "By agreement"');
      ok(await p.eval('!CM.match.drawOffer'), `${p.name} ends by agreement and clears the offer`);
    }
    await p2.eval('CM.online.leave()');

    const bad1 = problems(p1), bad2 = problems(p2);
    ok(bad1.length === 0 && bad2.length === 0, `no page errors in classic: ${[...bad1, ...bad2].join(' | ')}`);
    await p1.screenshot(path.join(shots, 'b5-classic-table-1280.png')).catch(() => {});
  } finally { await closePlayer(p1); await closePlayer(p2); }
}

async function duel() {
  let p1, p2;
  try {
    p1 = await openPlayer('p1', {width: 1280, height: 800});
    p2 = await openPlayer('p2', {width: 1280, height: 800});
    await startMatch(p1, p2, 'duel', SEEDS.duel);
    await play(p1, 'e2', 'e4');
    await p1.waitFor('CM.session.activeSeat() === "Black"', 8000);
    ok(await p1.eval('CM.match.hands.White.join()') === 'duel', 'seeded draw: White drew Trial by Combat');
    ok(await p1.eval('JSON.stringify(CM.match.lastMove.roll)') === '{"die":1,"sides":6,"woke":"duel"}' && await p1.eval('CM.match.s.woken.join()') === 'duel', 'seeded world die is a 1: Trial by Combat wakes');
    await p2.waitFor('(CM.match.s.woken || []).includes("duel") && CM.session.activeSeat() === "Black"', 8000);
    ok(await p2.eval('CM.match.lastMove.roll && CM.match.lastMove.roll.woke') === 'duel', 'the opponent sees the die roll (public)');
    await p2.waitFor('/White rolled 1: Trial by Combat wakes for both players/.test(document.getElementById("toast").textContent)', 4000);
    ok(true, 'the opponent gets the roll as a toast');
    const hidden = await p2.net.frames.some(f => (f.events || []).some(e => e.name === 'draw' && e.detail.seat === 'White' && e.detail.id !== null));
    ok(!hidden, 'the Chaos card id is not in the draw event sent to the other seat');
    await play(p2, 'd7', 'd5');
    await p1.waitFor('CM.session.activeSeat() === "White" && CM.match.phase === "play"', 8000);
    await play(p1, 'g1', 'f3', {card: 'duel'});
    for (const p of [p1, p2]) await p.waitFor('CM.match.s.mode === "duel"', 8000);
    ok(true, 'playing the Chaos card sets the world on both pages');
    for (const p of [p1, p2]) {
      const update = await waitFrame(p, f => f.events?.some(e => e.name === 'world' && e.detail.id === 'duel'));
      ok(update.view.lastMove.roll === null && update.events.some(e => e.name === 'draw' && e.detail.roll === null), `${p.name}: the next ordinary draw after playing the only world carries no die`);
    }
    await p2.waitFor('!!document.querySelector(".mo-banner")', 3000).catch(() => {});
    for (const p of [p1, p2]) await p.waitFor('!document.querySelector(".mo-banner")', 6000);
    await play(p2, 'a7', 'a6');
    await p1.waitFor('CM.match.phase === "play" && CM.session.activeSeat() === CM.match.seat', 8000);
    await boardFree(p1);
    await p1.click(`[data-sq="${sq('e4')}"]`);
    ok(await p1.eval(e4 => CM.match.selected === e4, sq('e4')), 'the attacking pawn is selected');
    ok(await p1.eval(d5 => document.querySelector(`[data-sq="${d5}"]`).classList.contains('is-duel-target'), sq('d5')), 'the contested capture is marked before committing');
    await p1.click(`[data-sq="${sq('d5')}"]`);
    await p1.waitFor('!!document.querySelector("dialog[open].mo-duel")', 8000);
    await p2.waitFor('!!document.querySelector("dialog[open].mo-duel")', 8000);
    const vis = (p, v) => p.eval(v => { const e = document.querySelector('dialog[open].mo-duel .mo-view--' + v); return !!e && !e.hidden && e.getClientRects().length > 0; }, v);
    await p1.waitFor('document.querySelector("dialog[open].mo-duel .mo-view--choose") && !document.querySelector("dialog[open].mo-duel .mo-view--choose").hidden', 5000);
    ok(await vis(p1, 'choose'), 'attacker (White) gets the choose view');
    await p2.waitFor('document.querySelector("dialog[open].mo-duel .mo-view--pass") && !document.querySelector("dialog[open].mo-duel .mo-view--pass").hidden', 5000);
    ok(/Waiting for White/.test(await p2.eval('document.querySelector("dialog[open].mo-duel .mo-view--pass").textContent')), 'defender (Black) sees "Waiting for White"');
    ok(!(await vis(p2, 'choose')), 'the waiting seat has no gestures to press');
    // Privacy of the DOM during the duel: neither page names a card the other holds
    const hW = await p1.eval('CM.match.hands.White'), hB = await p2.eval('CM.match.hands.Black');
    const dd1 = await domLeaks(p1, hB), dd2 = await domLeaks(p2, hW);
    ok(dd1.names.length === 0 && dd2.names.length === 0, `no opponent card name in the DOM during the duel (${JSON.stringify([dd1.names, dd2.names])})`);
    // Play the duel out: whichever page shows gestures presses Strike, result pages press Round N / Continue.
    // Both Strike every round: each takes 2 (pawns have 7), so round 4 is a double knockout and the defender holds.
    let rounds = 0, sealedSeen = false;
    for (let i = 0; i < 120; i++) {
      const open = await Promise.all([p1, p2].map(p => p.eval('!!document.querySelector("dialog[open].mo-duel")')));
      if (!open[0] && !open[1]) break;
      for (const p of [p1, p2]) {
        const act = await p.eval(() => {
          const D = document.querySelector('dialog[open].mo-duel'); if (!D) return null;
          const shown = c => { const v = D.querySelector('.mo-view--' + c); return v && !v.hidden && v.getClientRects().length ? v : null; };
          const pt = el => { const r = el.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; };
          const choose = shown('choose'), result = shown('result'), pass = shown('pass');
          if (choose) { const b = choose.querySelector('.mo-gesture'); return {kind: 'pick', ...pt(b)}; }
          if (result) { const b = D.querySelector('.mo-view--result button:not([disabled])'); return b ? {kind: 'next', ...pt(b)} : null; }
          if (pass) return {kind: 'wait', text: pass.textContent};
          return null;
        });
        if (!act) continue;
        if (act.kind === 'wait') { if (/Choice sealed/.test(act.text)) sealedSeen = true; continue; }
        if (act.kind === 'pick') { await sleep(450); rounds++; } // the view locks briefly after it opens
        await p.mouse(act.x, act.y, 'click');
      }
      await sleep(150);
    }
    ok(sealedSeen, 'after picking, the chooser sees "Choice sealed" while the other seat picks');
    ok(rounds >= 2, `duel picks were made through the dialogs (${rounds} picks)`);
    for (const p of [p1, p2]) await p.waitFor('!document.querySelector("dialog[open].mo-duel")', 10000);
    ok(true, `the duel finished on both pages after ${rounds} picks`);
    await p1.waitFor('CM.match.phase === "play" || CM.match.phase === "over"', 8000);
    await sleep(300);
    const a = await state(p1), b = await state(p2);
    ok(a.b === b.b && a.turn === b.turn && a.phase === b.phase, 'both pages agree on the board after the duel');
    ok(a.turn === 'Black' || a.phase === 'over', 'the duel capture counts as White\'s move');
    for (const p of [p1, p2]) {
      const hand = await p.eval(() => ({faces: document.querySelectorAll('.hand__slot .cm-card:not(.cm-card--back)').length,
        count: CM.match.hands[CM.match.seat].length, history: CM.match.history.filter(row => row.outcome)}));
      ok(hand.count > 0 && hand.faces === hand.count, `${p.name}: every own hand face is available again after combat`);
      ok(hand.history.length === 1 && hand.history[0].outcome === 'defended', `${p.name}: defended duel commits exactly one history row`);
    }
    // The duel frames never carried the sealed picks.
    for (const p of [p1, p2]) {
      const fights = p.net.frames.filter(f => f.view && f.view.fight);
      ok(fights.length > 0 && fights.every(f => !('choices' in f.view.fight)), `${p.name}: fight views carry no choices`);
    }
    // Before the Chaos card was played, no frame to Black carried its id outside the room's world list.
    const played = p2.net.frames.findIndex(f => (f.events || []).some(e => e.name === 'world'));
    ok(played > 0, 'the world event reached Black');
    for (const f of p2.net.frames.slice(0, played)) {
      const hits = []; walk(f, '', hits);
      // The world die is public (docs/design/chaos-activation.md): a woken id may appear in s.woken and roll.woke.
      ok(hits.every(([p, v]) => v !== 'duel' || p === 'view.world' || NOT_CARD.includes(p) || WORLD_DIE.includes(p)), `Black was sent White's unplayed Chaos card (${f.t})`);
    }
    await auditFrames(p1, new Set(DECKS.duel.White), new Set(), 'duel p1 frames');
    await auditFrames(p2, new Set(DECKS.duel.Black), new Set(), 'duel p2 frames');
    const bad = [...problems(p1), ...problems(p2)];
    ok(bad.length === 0, `no page errors in duel: ${bad.join(' | ')}`);
    await p1.eval('CM.online.leave()'); await p2.eval('CM.online.leave()');
  } finally { await closePlayer(p1); await closePlayer(p2); }
}

// Second Post: White's extra draw reaches Black as a hidden draw. Black's page toasts that a card was drawn,
// never "No card left to draw", and no frame to Black names the drawn card.
async function post() {
  let p1, p2;
  try {
    p1 = await openPlayer('p1', {width: 1280, height: 800});
    p2 = await openPlayer('p2', {width: 1280, height: 800});
    await startMatch(p1, p2, 'post', SEEDS.post);
    await play(p1, 'e2', 'e4');
    await play(p2, 'e7', 'e5');
    await p1.waitFor('CM.session.activeSeat() === "White" && CM.match.phase === "play"', 8000);
    ok(await p1.eval('CM.match.hands.White.join()') === 'post', 'seeded draw: White holds Second Post');
    await p2.eval(() => { window.__toasts = []; const el = document.getElementById('toast');
      new MutationObserver(() => window.__toasts.push(el.textContent)).observe(el, {childList: true, characterData: true, subtree: true}); });
    await play(p1, 'g1', 'f3', {card: 'post'});
    await p1.waitFor('CM.session.activeSeat() === "Black" && CM.match.phase === "play"', 8000);
    await p2.waitFor('CM.session.activeSeat() === "Black" && CM.match.phase === "play"', 8000);
    const w = simulate(SEEDS.post, DECKS.post.White, DECKS.post.Black).w;
    ok(await p1.eval('CM.match.hands.White.join()') === [w[w.length - 2], w[w.length - 3]].join(), 'White drew the extra card and the turn card');
    await p2.waitFor('window.__toasts.some(t => /White: Drew an extra card/.test(t))', 4000);
    ok(true, 'the opponent is told White drew an extra card');
    const toasts = await p2.eval('window.__toasts');
    ok(!toasts.some(t => /No card left/.test(t)), `the opponent's page says no card was left: ${JSON.stringify(toasts)}`);
    const leaked = p2.net.frames.some(f => [...(f.events || []).map(e => e.detail), ...((f.view && f.view.lastMove && f.view.lastMove.effects) || [])]
      .some(d => d && d.seat === 'White' && d.kind === 'draw' && d.id != null));
    ok(!leaked, 'the extra card id is not in any frame sent to Black');
    await auditFrames(p2, new Set(DECKS.post.Black), new Set(DECKS.post.White.filter(id => id !== 'post')), 'post p2 frames');
    const bad = [...problems(p1), ...problems(p2)];
    ok(bad.length === 0, `no page errors in post: ${bad.join(' | ')}`);
    await p1.eval('CM.online.leave()'); await p2.eval('CM.online.leave()');
  } finally { await closePlayer(p1); await closePlayer(p2); }
}

async function reduced() {
  let p1, p2;
  try {
    p1 = await openPlayer('p1', {width: 1280, height: 800, reducedMotion: true});
    p2 = await openPlayer('p2', {width: 1280, height: 800, reducedMotion: true});
    for (const p of [p1, p2]) ok(await p.eval('matchMedia("(prefers-reduced-motion: reduce)").matches'), 'reduced motion is on');
    await startMatch(p1, p2, 'classic', SEEDS.classic);
    await openingAndCard(p1, p2, 'classic');
    const bad = [...problems(p1), ...problems(p2)];
    ok(bad.length === 0, `no page errors under reduced motion: ${bad.join(' | ')}`);
    await p1.eval('CM.online.leave()'); await p2.eval('CM.online.leave()');
  } finally { await closePlayer(p1); await closePlayer(p2); }
}

async function phone() {
  let p1, p2;
  const opt = {width: 390, height: 844, mobile: true, touch: true, deviceScaleFactor: 2};
  const overflow = page => page.eval(() => {
    const vw = document.documentElement.clientWidth, bad = [];
    if (document.documentElement.scrollWidth > vw + 1) bad.push('page scrollWidth ' + document.documentElement.scrollWidth);
    for (const el of document.querySelectorAll('#screen *')) {
      if (!el.getClientRects().length || el.closest('[hidden]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > vw + 1 || r.left < -1) && !el.closest('.visually-hidden')) bad.push((el.className || el.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    }
    return bad.slice(0, 5);
  });
  try {
    p1 = await openPlayer('p1', opt);
    p2 = await openPlayer('p2', opt);
    await toSetupOnline(p1, true);
    ok((await overflow(p1)).length === 0, `setup (Online) fits 390 px: ${JSON.stringify(await overflow(p1))}`);
    await p1.screenshot(path.join(shots, 'b5-setup-online-390.png'));
    await p1.eval('CM.shell.go("title")'); await idle(p1);
    await p1.waitFor('CM.shell.current() === "title"', 3000);
    const code = await createRoom(p1, 'chaos', true, true);
    await p1.waitFor('CM.online.state().state === "lobby"');
    ok(await p1.eval(() => {
      const ready = document.querySelector('[data-ready]');
      const bounds = ready.getBoundingClientRect();
      return !CM.online.state().lobby.seats.White.ready && bounds.width > 0 && bounds.bottom <= innerHeight &&
        ready.disabled && !document.querySelector('[data-edit]').disabled;
    }), 'the host can edit a short deck while the room code and disabled Ready fit on screen');
    ok(/Chaos \u00b7 Random world|Chaos.*Random world/.test(await p1.eval('[...document.querySelectorAll("[data-summary] *")].map(n => n.textContent).join(" \u00b7 ")')), 'lobby summary names Chaos and a Random world');
    ok((await overflow(p1)).length === 0, `create screen fits 390 px: ${JSON.stringify(await overflow(p1))}`);
    await p1.screenshot(path.join(shots, 'b5-online-create-390.png'));
    // Join with a bad code first (client-side check), then a wrong-but-valid code (404), then the real one.
    await toSetupOnline(p2, true);
    await press(p2, '[data-join]', true);
    await p2.waitFor('CM.shell.current() === "online" && !document.querySelector("[data-panel=join]").hidden', 5000);
    await p2.eval(() => document.querySelector('[data-code]').focus());
    await p2.send('Input.insertText', {text: 'ABIO'});
    await press(p2, '.online [data-join]', true);
    await p2.waitFor('/letters/.test(document.querySelector("[data-code-error]").textContent)', 3000);
    ok(true, 'a code with I or O is refused with a message');
    ok((await overflow(p2)).length === 0, `join error state fits 390 px: ${JSON.stringify(await overflow(p2))}`);
    await p2.screenshot(path.join(shots, 'b5-online-join-error-390.png'));
    await p2.eval(() => { const i = document.querySelector('[data-code]'); i.value = ''; i.focus(); });
    await p2.send('Input.insertText', {text: code});
    await press(p2, '.online [data-join]', true);
    await p2.waitFor('!document.querySelector("[data-panel=lobby]").hidden', 8000);
    await p1.waitFor('!document.querySelector("[data-panel=lobby]").hidden && document.querySelector("[data-panel=share]").hidden', 8000);
    for (const p of [p1, p2]) ok((await overflow(p)).length === 0, `${p.name} lobby fits 390 px: ${JSON.stringify(await overflow(p))}`);
    await p1.screenshot(path.join(shots, 'b5-online-lobby-creator-390.png'));
    await p2.screenshot(path.join(shots, 'b5-online-lobby-joiner-390.png'));
    await readyPlayer(p2, true);
    await p1.waitFor('CM.online.state().lobby.seats.Black.ready');
    ok(await p1.eval('CM.online.state().state === "lobby" && !CM.online.state().lobby.seats.White.ready'), 'the guest cannot start the match without the host');
    await press(p1, '.online [data-edit]', true);
    await p1.waitFor('CM.shell.current() === "collection"');
    await press(p1, '[data-add="echo"]', true);
    ok(await p1.eval('CM.decks.ready("White") && CM.decks.get("White").includes("echo")'), 'host can complete the deck in Collection');
    await press(p1, '.cl [data-back]', true);
    await p1.waitFor('CM.shell.current() === "online" && !document.querySelector("[data-ready]").disabled');
    ok(await p1.eval(c => CM.online.state().code === c && CM.online.state().lobby.seats.Black.ready, code), 'the edited deck returns to the same room');
    ok(await p1.eval(() => !document.querySelector('[data-slot] [data-status]').getClientRects().length), 'the completed deck has no redundant Ready status');
    await readyPlayer(p1, true);
    for (const p of [p1, p2]) await p.waitFor('CM.shell.current() === "table" && CM.match.phase === "play"', 10000);
    ok(true, 'the phone-width pages reach the table from the lobby');
    // table-rules.md: the server draws the world; both seats get it in force from move 1 and see the opening banner.
    const modes = []; for (const p of [p1, p2]) modes.push(await p.eval('CM.match.s.mode'));
    ok(modes[0] && modes[0] === modes[1] && ['duel', 'race', 'hill', 'chaos', 'oblivion'].includes(modes[0]), 'both seats share the drawn world: ' + modes);
    for (const p of [p1, p2]) ok(p.net.frames.some(f => (f.events || []).some(e => e.name === 'world' && e.detail.opening && e.detail.id === modes[0])), `${p.name}: the opening world event arrived`);
    const bad = [...problems(p1), ...problems(p2)];
    ok(bad.length === 0, `no page errors at 390 px: ${bad.join(' | ')}`);
    await p1.eval('CM.online.leave()'); await p2.eval('CM.online.leave()');
  } finally { await closePlayer(p1); await closePlayer(p2); }
}

async function splitCrown() {
  const p1 = await openPlayer('White'), p2 = await openPlayer('Black');
  try {
    await startMatch(p1, p2, 'split', SEEDS.split);
    const watchScenes = p => p.eval(() => {
      CM.fx.enable(true);
      window.__scenes = [];
      window.__reveals = [];
      new MutationObserver(records => {
        for (const r of records) for (const node of r.addedNodes) {
          if (node.classList?.contains('fx-board')) window.__scenes.push(node.classList[0]);
          if (node.classList?.contains('fx-played-card')) window.__reveals.push(node.querySelector('[data-card]')?.dataset.card);
        }
      }).observe(document.body, {childList: true, subtree: true});
      return true;
    });
    for (const p of [p1, p2]) await watchScenes(p);
    await play(p1, 'e2', 'e4');
    await play(p2, 'e7', 'e5');
    await synced(p1, p2, 'before Split Crown');
    await boardFree(p1);
    await pressCard(p1, 'split');
    const queen = `[data-sq="${sq('d1')}"].is-card`;
    const landing = `[data-sq="${sq('d3')}"].is-card.is-target`;
    await press(p1, queen);
    ok(await p1.eval(sel => CM.match.phase === 'play' && CM.match.history.length === 2 &&
      !!document.querySelector(sel), landing), 'the first Online click only offers legal landings');
    ok(await p2.eval('CM.match.history.length === 2 && !document.querySelector(".sq.is-card")'), 'the other seat sees no cast targets or history yet');
    await press(p1, `[data-sq="${sq('d6')}"]`);
    ok(await p1.eval(sel => CM.match.history.length === 2 && !!document.querySelector(sel), landing), 'a wrong-half landing leaves Online selection active');
    await p1.key('Escape');
    ok(await p1.eval('!CM.session.armed() && CM.match.selected === -1 && CM.match.hands.White.includes("split")'), 'Escape cancels Online selection without spending the card');
    await pressCard(p1, 'split');
    await press(p1, queen);
    await press(p1, landing);
    await p2.waitFor('CM.match.history.at(-1)?.action === "cast"', 6000);
    await synced(p1, p2, 'after Split Crown');
    ok(await p1.eval('window.__reveals.length === 0') && await p2.eval('window.__reveals.join() === "split"'),
      'Online reveals the committed card once on the opponent table');
    const cast = await p2.eval(() => CM.match.history.at(-1));
    ok(cast.from === sq('d1') && cast.to === sq('d3') && cast.to === cast.split.at && cast.card === 'split' &&
      cast.split.first !== cast.split.second, 'cast history stores the chosen landing and distinct rolled pieces');
    const checkPair = p => p.eval(id => {
      const marks = [...document.querySelectorAll('.pc .st-split')];
      return marks.length === 2 && marks.every(n => n.textContent === String(id)) &&
        document.querySelector('[data-effects]').textContent.includes(CM.t('effects.split.title', {n: id}));
    }, cast.split.id);
    for (const p of [p1, p2]) ok(await p.eval('window.__scenes.filter(x => x === "fx-split").length === 1'), p.name + ' plays one split');
    for (const p of [p1, p2]) ok(await checkPair(p), `${p.name} sees both matching marks and the public effect`);

    await p2.eval('window.__old = 1');
    await p2.send('Page.reload');
    await p2.waitFor('!window.__old && window.CM?.shell?.current() === "title"', 10000);
    await installHooks(p2);
    await watchScenes(p2);
    await press(p2, '.title [data-return]');
    await p2.waitFor('CM.shell.current() === "table" && CM.match.phase === "play"', 10000);
    await idle(p2);
    ok(await p2.eval('!window.__scenes.length'), 'rejoining restores marks without replaying the cast');
    ok(await checkPair(p2), 'reconnect restores matching board marks and the Active effects row');
    ok(JSON.stringify(await p2.eval(() => CM.match.history.at(-1))) === JSON.stringify(cast), 'reconnect restores the resolved cast history');

    await play(p2, 'g8', 'f6');
    await synced(p1, p2, 'before merge');
    await boardFree(p1);
    await press(p1, `[data-sq="${cast.to}"]`);
    await press(p1, `[data-sq="${cast.from}"].is-merge-target`);
    await p2.waitFor('CM.match.history.at(-1)?.action === "merge"', 6000);
    await synced(p1, p2, 'after merge');
    for (const p of [p1, p2]) ok(await p.eval('window.__scenes.filter(x => x === "fx-merge").length === 1'), p.name + ' plays one merge');
    for (const p of [p1, p2]) ok(await p.eval(({from, to}) => {
      const m = CM.match.history.at(-1);
      return m.from === to && m.to === from && CM.match.s.b[from] === 'Q' && !CM.match.s.b[to] &&
        !document.querySelector('.pc .st-split, [data-effects] .effect');
    }, cast), `${p.name} sees the ordered merge and cleared effects`);
    const hiddenWhite = DECKS.split.White.filter(id => id !== 'split');
    await auditFrames(p1, new Set(DECKS.split.White), new Set(DECKS.split.Black), 'Split Crown White');
    await auditFrames(p2, new Set(DECKS.split.Black), new Set(hiddenWhite), 'Split Crown Black');
    const bad = [...problems(p1), ...problems(p2)];
    ok(!bad.length, 'Split Crown pages have no errors: ' + bad.join(' | '));
    await p1.eval('CM.online.leave()'); await p2.eval('CM.online.leave()');
  } finally { await closePlayer(p1); await closePlayer(p2); }
}

async function sniper() {
  const white = await openPlayer('White'), black = await openPlayer('Black');
  const guest = await openPlayer('watch', {width: 390, height: 844, mobile: true, touch: true, lang: 'zh-TW'});
  const destination = sq('c4'), origin = sq('f1');
  try {
    const code = await startMatch(white, black, 'sniper', SEEDS.sniper, true);
    await toSetupOnline(guest, true);
    await press(guest, '[data-watch]', true);
    await guest.waitFor('CM.shell.current() === "online" && !document.querySelector("[data-panel=join]").hidden');
    await guest.send('Input.insertText', {text: code});
    await press(guest, '.online [data-join]', true);
    await guest.waitFor('CM.shell.current() === "table" && CM.match.spectator');
    await play(white, 'e2', 'e4');
    await play(black, 'd7', 'd5');
    await play(white, 'f1', 'c4', {card: 'sniper'});
    for (const p of [white, black, guest]) await p.waitFor('CM.match.history.length === 3 && CM.match.phase === "play"');
    ok(await white.eval(to => CM.match.s.b[to] === 'B' && CM.match.lastMove.to === to, destination), 'caster sees the bishop and move');
    for (const p of [black, guest]) {
      ok(await p.eval((from, to) => {
        const a = document.querySelector('[data-sq="' + from + '"]'), b = document.querySelector('[data-sq="' + to + '"]');
        return !CM.match.s.b[to] && !CM.match.s.status.some(x => x.at === to) &&
          CM.match.lastMove.from === null && CM.match.lastMove.to === null &&
          !a.classList.contains('is-last') && !b.classList.contains('is-last') &&
          b.getAttribute('aria-label') === CM.t('table.sq.empty', {sq: 'c4'}) && document.querySelector('.mv__t') &&
          [...document.querySelectorAll('.mv__t')].at(-1).textContent === '??';
      }, origin, destination), p.name + ' receives a redacted board, history and accessible grid');
    }
    await guest.screenshot(path.join(shots, 'sniper-watch-390-zh.png'));
    await black.send('Page.reload');
    await black.waitFor('window.CM?.shell?.current() === "title"', 10000);
    await installHooks(black);
    await press(black, '.title [data-return]');
    await black.waitFor('CM.shell.current() === "table" && CM.match.history.length === 3 && CM.match.phase === "play"', 10000);
    ok(await black.eval(to => !CM.match.s.b[to] && CM.match.history[2].hidden, destination), 'reconnect preserves concealment and history');
    await boardFree(black);
    await black.click('[data-sq="' + sq('d5') + '"]');
    ok(await black.eval(to => !CM.session.targets().all.includes(to), destination), 'the concealed target has no capture hint');
    await black.click('[data-sq="' + destination + '"]');
    await guest.waitFor('CM.match.history.length === 4 && CM.match.phase === "play"');
    ok(await guest.eval(to => CM.match.s.b[to] === 'p' && CM.match.history[2].hidden, destination), 'a guessed capture succeeds without upgrading history');
    ok([...problems(white), ...problems(black), ...problems(guest)].length === 0, 'Sniper pages have no errors');
    await white.eval('CM.online.leave()');
    await black.eval('CM.online.leave()');
  } finally { await closePlayer(white); await closePlayer(black); await closePlayer(guest); }
}

async function bomb() {
  const white = await openPlayer('White'), black = await openPlayer('Black', {reducedMotion: true});
  try {
    await startMatch(white, black, 'bomb', SEEDS.bomb);
    for (const p of [white, black]) await p.eval('CM.fx.enable(true)');
    await play(white, 'e2', 'e4');
    await play(black, 'e7', 'e5');
    await play(white, 'g1', 'f3', {card: 'bomb'});
    await Promise.all([
      white.waitFor('document.querySelectorAll(".fx-bomb__loss").length === 16'),
      black.waitFor('document.querySelector(".fx-bomb.is-still")')
    ]);
    await synced(white, black, 'after Nuclear Bomb');
    for (const p of [white, black]) {
      ok(await p.eval(() => CM.match.history.at(-1).wipe.pawns === 16 &&
        document.querySelector('[data-bomb-losses]').textContent.includes('16')), p.name + ' sees the resolved result');
    }
    await play(black, 'g8', 'f6');
    await synced(white, black, 'after the next move');
    await black.send('Page.reload');
    await black.waitFor('window.CM?.shell?.current() === "title"', 10000);
    await installHooks(black);
    await black.eval('CM.fx.enable(true)');
    await press(black, '.title [data-return]');
    await black.waitFor('CM.shell.current() === "table" && CM.match.history.length === 4', 10000);
    ok(await black.eval(() => !document.querySelector('.fx-bomb') &&
      document.querySelector('[data-bomb-losses]').textContent.includes('16')), 'reconnect restores the previous result silently');
    const bad = [...problems(white), ...problems(black)];
    ok(!bad.length, 'Nuclear Bomb pages have no errors: ' + bad.join(' | '));
    await white.eval('CM.online.leave()');
    await black.eval('CM.online.leave()');
  } finally { await closePlayer(white); await closePlayer(black); }
}

async function dragon() {
  const white = await openPlayer('White'), black = await openPlayer('Black');
  const target = `[data-sq="${sq('h3')}"]`;
  const rook = `[data-sq="${sq('h8')}"]`;
  try {
    await startMatch(white, black, 'dragon', SEEDS.dragon);
    await play(white, 'h2', 'h4');
    await play(black, 'a7', 'a6');
    await play(white, 'g1', 'h3', {card: 'dragon'});
    await white.waitFor('CM.match.phase === "place"');
    await white.click(`[data-sq="${sq('c1')}"].is-target`);
    await black.waitFor(`CM.match.phase === "play" && CM.match.s.b[${sq('h3')}] === "D"`);

    for (let n = 1; n <= 2; n++) {
      await black.waitFor('CM.match.phase === "play" && CM.session.activeSeat() === "Black"');
      await boardFree(black);
      const source = n === 1 ? 'a8' : 'h8';
      await black.click(`[data-sq="${sq(source)}"]`);
      ok(await black.eval(selector => document.querySelector(selector).classList.contains('is-target'), target), `Online marks fireball ${n} from ${source}`);
      await black.click(target);
      for (const page of [white, black]) {
        const shot = await waitFrame(page, f => f.events?.some(e => e.name === 'effect' && e.detail.kind === 'scorch' && e.detail.n === n));
        const b = shot.view.s.b;
        ok(b[sq(source)] === 'r' && b[sq('h7')] === 'p' && b[sq('h4')] === 'P' && b[sq('h3')] === 'D', `${page.name} sees shot ${n} with both pawns and both pieces still in place`);
      }
      if (n === 1) await play(white, 'a2', 'a3');
    }
    await play(white, 'h3', 'b7');
    for (const page of [white, black]) {
      const burn = await waitFrame(page, f => f.events?.some(e => e.name === 'effect' && e.detail.kind === 'burn' && e.detail.at === sq('b7')));
      ok(burn.view.s.b[sq('h3')] === 'D' && !burn.view.s.b[sq('b7')] && burn.view.lastMove.captured === 'p', `${page.name} sees the Dragon burn a distant enemy pawn and stay put`);
    }
    await black.waitFor('CM.match.phase === "play" && CM.session.activeSeat() === "Black"');
    await boardFree(black);
    await black.click(rook);
    ok(await black.eval(selector => !document.querySelector(selector).classList.contains('is-target'), target), 'Online stops fireballs at two marks while ordinary capture is blocked');
    for (const page of [white, black]) ok(!problems(page).length, `${page.name} has no page errors`);
  } finally { await closePlayer(white); await closePlayer(black); }
}

async function spectator() {
  let host, player, guest;
  const phone = {width: 390, height: 844, mobile: true, touch: true, deviceScaleFactor: 2, lang: 'zh-TW'};
  try {
    host = await openPlayer('host');
    player = await openPlayer('player');
    guest = await openPlayer('spectator', phone);
    const code = await createRoom(host, 'classic');
    await host.waitFor('CM.online.state().lobby?.watch === "off"');
    await host.eval(seed => window.__socks.at(-1).send(JSON.stringify({t: 'debug', seed})), SEEDS.classic);
    await waitFrame(host, f => f.t === 'debug' && f.ok);
    await press(host, '[data-watch-mode="code"]');
    await host.waitFor('document.querySelector("[data-watch-mode=code]").getAttribute("aria-pressed") === "true"');

    await toSetupOnline(guest, true);
    await press(guest, '[data-watch]', true);
    await guest.waitFor('CM.shell.current() === "online" && !document.querySelector("[data-panel=join]").hidden');
    await idle(guest);
    ok(await guest.eval(() => document.querySelector('[data-title]').textContent === CM.t('online.watch.title') &&
      document.querySelector('[data-nickname=join]').hidden && document.activeElement === document.querySelector('[data-code]')), 'localized watch form has focus and no nickname field');
    await guest.send('Input.insertText', {text: code});
    await guest.screenshot(path.join(shots, 'b5-watch-form-390.png'));
    await press(guest, '.online [data-join]', true);
    await guest.waitFor('document.querySelector("[data-code-error]").textContent === CM.t("online.watch.unavailable")');

    await joinRoom(player, code);
    ok(await player.eval(() => document.querySelector('[data-visibility]').hidden), 'the joining player has no visibility controls');
    await setDeck(player, 'Black', DECKS.classic.Black);
    await readyPlayer(host);
    await readyPlayer(player);
    for (const page of [host, player]) await page.waitFor('CM.shell.current() === "table" && CM.match.phase === "play"');
    await press(guest, '.online [data-join]', true);
    await guest.waitFor('CM.shell.current() === "table" && CM.match.spectator');
    await idle(guest);
    ok(await guest.eval(() => CM.match.seat === null && CM.online.stored() === null &&
      document.querySelector('[data-hand-open]').hidden &&
      document.querySelector('[data-format]').getClientRects().length > 0 &&
      document.querySelector('[data-format]').textContent === CM.t('online.watch.watching')), 'spectator has a public table and no seat or hand');
    await press(guest, `[data-sq="${sq('e2')}"]`, true);
    ok(await guest.eval(() => CM.match.selected === -1 && !CM.session.resign() && !CM.session.offerDraw()), 'spectator input and session actions are inert');

    await play(host, 'e2', 'e4');
    await guest.waitFor('CM.match.history.length === 1 && CM.match.phase === "play"');
    const clock = await guest.eval('CM.match.clocks.Black');
    await guest.waitFor(`CM.match.clocks.Black < ${clock}`);
    await play(player, 'e7', 'e5');
    await play(host, 'e4', 'd4', {card: 'boots'});
    await guest.waitFor('CM.match.history.length === 3 && CM.match.phase === "play"');
    ok(await guest.eval(() => CM.match.lastMove.card === 'boots' && CM.match.hands.White.length === 0 && CM.match.hands.Black.length === 0),
      'the publicly played card reaches the spectator without any hand cards');
    await guest.screenshot(path.join(shots, 'b5-watch-table-390.png'));

    const board = await guest.eval('CM.match.s.b.join(",")');
    await guest.eval(() => window.__socks.at(-1).dispatchEvent(new CloseEvent('close', {code: 1006})));
    await guest.waitFor('CM.online.state().state === "reconnecting"');
    await guest.waitFor('CM.online.state().state === "playing" && CM.match.history.length === 3');
    await guest.send('Page.reload');
    await guest.waitFor('window.CM?.shell?.current() === "table" && CM.match.spectator && CM.match.history.length === 3', 10000);
    await idle(guest);
    ok(await guest.eval(board => CM.match.s.b.join(',') === board && !document.querySelector('[data-board]').classList.contains('is-flipped'), board),
      'full refresh restores the public history and fixed board orientation');
    await press(guest, '[data-menu]', true);
    await guest.waitFor('document.querySelector("#dialog[open].mo-menu-dialog")');
    ok(await guest.eval(() => !document.querySelector('[data-request-draw]') &&
      !document.querySelector('.mo-menu__btn--danger')), 'watch menu has no player actions');
    await pressText(guest, '#dialog', await guest.eval('CM.t("online.watch.leave")'));
    await guest.waitFor('CM.shell.current() === "title" && CM.online.storedWatch() === null');
    await play(player, 'g8', 'f6');
    await host.waitFor('CM.match.history.length === 4');
    ok(await host.eval('CM.match.history.length === 4') && await player.eval('CM.match.history.length === 4'), 'both players continue after the spectator leaves');
    ok(problems(guest).length === 0, `spectator page errors: ${problems(guest).join(' | ')}`);
    await host.eval('CM.online.leave()');
    await player.eval('CM.online.leave()');
  } finally { await closePlayer(guest); await closePlayer(host); await closePlayer(player); }
}

async function randomSpectator() {
  let host, player, guest;
  const phone = {width: 390, height: 844, mobile: true, touch: true, deviceScaleFactor: 2, lang: 'zh-TW'};
  try {
    host = await openPlayer('host');
    player = await openPlayer('player');
    guest = await openPlayer('random spectator', phone);
    const code = await createRoom(host, 'classic');
    await host.waitFor('CM.online.state().lobby?.watch === "off"');
    await press(host, '[data-watch-mode="public"]');
    await host.waitFor('document.querySelector("[data-watch-mode=public]").getAttribute("aria-pressed") === "true"');

    await toSetupOnline(guest, true);
    await press(guest, '[data-watch-random]', true);
    await guest.waitFor('document.querySelector("[data-note-text]")?.textContent === CM.t("online.watch.none")');
    await idle(guest);
    ok(await guest.eval(() => document.activeElement === document.querySelector('[data-retry]') &&
      document.querySelector('[data-title]').textContent === CM.t('online.watch.random')), 'no active Public match shows a localized message and focuses Retry');
    await guest.screenshot(path.join(shots, 'b5-watch-random-empty-390.png'));

    await joinRoom(player, code);
    await setDeck(player, 'Black', DECKS.classic.Black);
    await readyPlayer(host);
    await readyPlayer(player);
    for (const p of [host, player]) await p.waitFor('CM.shell.current() === "table" && CM.match.phase === "play"');
    await press(guest, '[data-retry]', true);
    await guest.waitFor('CM.shell.current() === "table" && CM.match.spectator && CM.match.seat === null');
    await idle(guest);
    await play(host, 'e2', 'e4');
    await guest.waitFor('CM.match.history.length === 1 && CM.match.phase === "play"');
    const watch = await waitFrame(guest, f => f.t === 'welcome');
    ok(Object.keys(watch).every(k => !['code', 'lobby', 'seat', 'token'].includes(k)) && /^[A-Za-z0-9_-]{22}$/.test(watch.watchId) &&
      Object.keys(watch.view.names).length === 0 && await guest.eval(() => Object.keys(CM.match.names).length === 0),
      'random welcome and live updates omit the room code, player credentials, and nicknames');
    ok(await guest.eval(() => CM.online.state().code === null &&
      CM.online.storedWatch()?.mode === 'random' && CM.online.stored() === null &&
      window.__socks.every(ws => new URL(ws.url).pathname.startsWith('/api/watch/'))),
      'the random destination and transport contain no room-code route');

    await guest.send('Page.reload');
    await guest.waitFor('window.CM?.shell?.current() === "table" && CM.match.spectator && CM.match.history.length === 1', 10000);
    ok(await guest.eval(() => CM.match.s.b[36] === 'P' && CM.online.state().code === null), 'refresh restores the selected public match without a room code');
    await idle(guest);
    await guest.screenshot(path.join(shots, 'b5-watch-random-table-390.png'));
    await host.eval('CM.session.resign()');
    await guest.waitFor('CM.match.phase === "over"');
    ok(await guest.eval('CM.match.result.includes("resignation")'), 'the connected spectator receives the result');
    await guest.send('Page.reload');
    await guest.waitFor('window.CM?.shell?.current() === "online" && document.querySelector("[data-note-text]")?.textContent === CM.t("online.watch.ended")', 10000);
    ok(await guest.eval('CM.online.storedWatch() === null'), 'a finished match ID is removed from the tab after a failed refresh');
    await host.eval('CM.online.leave()');
    await player.eval('CM.online.leave()');
  } finally { await closePlayer(guest); await closePlayer(host); await closePlayer(player); }
}

async function randomJoin() {
  let host, guest;
  const opt = {width: 390, height: 844, mobile: true, touch: true, deviceScaleFactor: 2};
  const screenshot = async (page, name, selector) => {
    if (selector) await page.eval(s => document.querySelector(s).scrollIntoView({block: 'center'}), selector);
    await idle(page);
    ok(await page.eval(() => innerWidth === 390 && document.documentElement.scrollWidth <= innerWidth + 1), name + ' fits 390 px');
    await page.screenshot(path.join(shots, 'b5-random-join-' + name + '-390.png'));
  };
  try {
    host = await openPlayer('random host', opt);
    guest = await openPlayer('random guest', {...opt, lang: 'zh-TW'});
    const code = await createRoom(host, 'classic', true);
    await host.waitFor('CM.online.state().state === "lobby"');
    await screenshot(host, 'host-off-en', '[data-allow-random]');
    ok(await host.eval(() => document.querySelector('[data-allow-random]').getAttribute('aria-pressed') === 'false'), 'random admission starts off');

    await toSetupOnline(guest, true);
    await guest.eval(() => CM.settings.set({clock: 'game', format: 'Blitz', preset: 'Standard'}));
    const original = await guest.eval('CM.settings.values()');
    await setDeck(guest, 'Black', DECKS.classic.Black);
    await screenshot(guest, 'setup-zh', '[data-join-random]');
    await guest.eval(() => {
      const realFetch = window.fetch;
      window.fetch = (url, options) => {
        if (new URL(url, location.href).pathname !== '/api/rooms/random/join') return realFetch(url, options);
        // Return a late success even after AbortSignal fires.
        return new Promise(resolve => { window.finishRandomSearch = data => {
          window.fetch = realFetch;
          resolve(Response.json(data));
        }; });
      };
    });
    await press(guest, '[data-join-random]', true);
    await guest.waitFor('CM.shell.current() === "online" && !document.querySelector("[data-panel=join]").hidden');
    await press(guest, '.online [data-join]', true);
    await guest.waitFor('typeof window.finishRandomSearch === "function"');
    await press(guest, '[data-panel=join] [data-cancel]', true);
    await guest.waitFor('CM.shell.current() === "setup"');
    await guest.eval((roomCode, settings) => window.finishRandomSearch({code: roomCode, seat: 'Black', token: 'unused', settings}), code, original);
    await idle(guest);
    ok(await guest.eval(() => CM.shell.current() === 'setup' && CM.online.state().state === 'closed' &&
      CM.online.stored() === null && window.__socks.length === 0), 'Cancel keeps Setup open after a late successful search response');

    for (const first of [true, false]) {
      await press(guest, '[data-join-random]', true);
      await guest.waitFor('CM.shell.current() === "online" && !document.querySelector("[data-panel=join]").hidden');
      ok(await guest.eval(() => document.querySelector('[data-code]').hidden && !document.querySelector('#random-join-name-note').hidden),
        'random search asks for an optional nickname and shows its privacy note');
      await guest.eval(() => { document.querySelector('[data-nickname=join]').value = 'Guest'; });
      if (first) await screenshot(guest, 'nickname-zh');
      await press(guest, '.online [data-join]', true);
      await guest.waitFor('document.querySelector("[data-note-text]")?.textContent === CM.t("online.random-join.none")');
      ok(await guest.eval(() => document.activeElement === document.querySelector('[data-retry]') &&
        document.querySelector('[data-leave-note]').textContent === CM.t('online.random-join.back')), 'empty result focuses Retry and offers Back to Setup');
      if (first) {
        await screenshot(guest, 'empty-zh');
        await press(guest, '[data-leave-note]', true);
        await guest.waitFor('CM.shell.current() === "setup"');
        ok(await guest.eval(values => JSON.stringify(CM.settings.values()) === JSON.stringify(values), original), 'back from empty search preserves Setup');
      }
    }
    await press(host, '[data-allow-random]', true);
    await host.waitFor('document.querySelector("[data-allow-random]").getAttribute("aria-pressed") === "true"');
    await screenshot(host, 'host-on-en', '[data-allow-random]');
    await press(guest, '[data-retry]', true);
    await guest.waitFor('CM.online.state().state === "lobby" && CM.online.state().lobby?.seats.Black.connected');
    ok(await guest.eval(c => {
      const r = CM.online.state();
      return r.code === c && r.seat === 'Black' && r.lobby.seats.Black.nickname === 'Guest' &&
        !r.lobby.seats.Black.ready && document.querySelector('[data-random-opponents]').hidden &&
        document.querySelector('[data-slot] [data-count]').textContent === String(CM.decks.get('Black').length);
    }, code), 'retry uses the existing Black lobby, nickname and local draft');
    await screenshot(guest, 'lobby-zh');
    await press(guest, '.online [data-edit]', true);
    await guest.waitFor('CM.shell.current() === "collection"');
    await press(guest, '.cl [data-back]', true);
    await guest.waitFor('CM.shell.current() === "online" && !document.querySelector("[data-ready]").disabled');
    ok(await guest.eval(c => CM.online.state().code === c, code), 'editing the deck returns Black to the same room');
    await readyPlayer(guest, true);
    await host.waitFor('CM.online.state().lobby.seats.Black.ready');
    ok(await host.eval('CM.online.state().state === "lobby" && !CM.online.state().lobby.seats.White.ready'), 'Black Ready alone keeps both players in the lobby');
    await readyPlayer(host, true);
    for (const p of [host, guest]) await p.waitFor('CM.shell.current() === "table" && CM.match.phase === "play"');
    await play(host, 'e2', 'e4');
    await guest.waitFor('CM.match.history.length === 1');
    await guest.eval('CM.online.leave()');
    ok(await guest.eval(values => JSON.stringify(CM.settings.values()) === JSON.stringify(values), original), 'leaving restores the guest’s Setup settings');
    await host.eval('CM.online.leave()');
  } finally { await closePlayer(guest); await closePlayer(host); }
}

(async () => {
  fs.mkdirSync(shots, {recursive: true});
  try {
    await startWrangler();
    // Optional scenario names on the command line run only those (e.g. \`node tests/audit/online.cjs post\`).
    const only = process.argv.slice(2);
    for (const [name, fn] of [['classic', classic], ['duel', duel], ['post', post], ['reduced', reduced], ['phone', phone], ['split', splitCrown], ['dragon', dragon], ['bomb', bomb], ['sniper', sniper], ['spectator', spectator], ['random', randomSpectator], ['random-join', randomJoin]]) {
      if (only.length && !only.includes(name)) continue;
      try { await fn(); console.log(`ok   ${name} (passed so far ${passed})`); } catch (e) { console.error(`FAIL ${name}: ${e.message}`); throw e; }
    }
    for (const n of notes) console.log('note: ' + n);
    console.log(`PASS ${passed} checks`);
  } catch (e) {
    console.error(e.message);
    if (logs.length) console.error('wrangler tail:\n' + logs.slice(-8).join('\n'));
    process.exitCode = 1;
  } finally { await stopAll(); }
})();
