'use strict';
// Tiny Chrome DevTools Protocol harness. No npm deps (Node ≥ 22: global WebSocket and fetch).
// const cdp = require('./cdp.cjs'); const page = await cdp.open(url, {width, height, mobile, touch, reducedMotion, lang});
// lang (default 'en'): every new document starts with localStorage['cm.lang'] set to it unless one is saved, so
// the audits pass on a Chinese-language machine (docs/design/i18n.md section 2). lang: null leaves it unset.
// page.eval(exprOrFn, ...args) · page.mouse(x, y, 'move'|'down'|'up'|'click') · page.tap(x, y) · page.key('Tab')
// page.screenshot(path) · page.frames(ms) → rAF deltas · page.mutations.start(selectors) / .stop() → counts
// page.jank(fnOrMs) → {worstWork, entries, rafMax, frames}: main-thread work per long animation frame (assert on worstWork)
// page.center(selector) → {x, y} · page.click(selector) · page.wait(ms) · page.waitFor(expr, ms)
// page.exceptions · page.console (console errors) · page.log (Log domain errors) · page.failed (failed/4xx loads)
// page.errors() → all four · page.clean() → true when all are empty · page.send(method, params) · page.close()
// cdp.run(url, options, async page => …) always closes Chrome and deletes the temp profile, even on failure.
// Every DevTools command and the page load time out after TIMEOUT (15 s); a failed open() cleans up too.
const {spawn} = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const windowsDirs = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
const installed = process.platform === 'win32'
  ? windowsDirs.map(dir => path.join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'))
  : process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
    : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'];
const CHROME = process.env.CHROME || installed.find(file => fs.existsSync(file)) ||
  (process.platform === 'win32' ? 'chrome.exe' : 'google-chrome');
const TIMEOUT = 15000; // every DevTools command, the connection and the page load
const sleep = ms => new Promise(r => setTimeout(r, ms));
function withTimeout(promise, what, ms = TIMEOUT) {
  let timer;
  return Promise.race([promise, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`Timed out after ${ms} ms: ${what}`)), ms); })])
    .finally(() => clearTimeout(timer));
}
const KEYS = {
  Tab: [9, 'Tab'], Enter: [13, 'Enter', '\r'], Escape: [27, 'Escape'], ' ': [32, 'Space', ' '], Space: [32, 'Space', ' '],
  ArrowLeft: [37, 'ArrowLeft'], ArrowUp: [38, 'ArrowUp'], ArrowRight: [39, 'ArrowRight'], ArrowDown: [40, 'ArrowDown'],
  Home: [36, 'Home'], End: [35, 'End'], Backspace: [8, 'Backspace']
};

async function open(url, options) {
  const o = {width: 1280, height: 800, mobile: false, touch: false, reducedMotion: false, deviceScaleFactor: 1, lang: 'en',
    fileAccess: true, ...(options || {})};
  const base = path.join(process.env.TEMP || os.tmpdir(), 'opencode');
  fs.mkdirSync(base, {recursive: true});
  const profile = fs.mkdtempSync(path.join(base, 'cdp-'));
  const args = ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars',
    `--window-size=${o.width},${o.height}`];
  if (o.fileAccess) args.push('--allow-file-access-from-files');
  if (o.reducedMotion) args.push('--force-prefers-reduced-motion');
  args.push('about:blank');
  const proc = spawn(CHROME, args, {stdio: 'ignore'});
  let ws = null, launchError = null;
  proc.once('error', error => { launchError = error; });
  async function cleanup() {
    try { if (ws) ws.close(); } catch {}
    if (proc.pid && proc.exitCode == null) {
      try { proc.kill(); } catch {}
      await Promise.race([new Promise(r => proc.once('exit', r)), sleep(3000)]);
    }
    for (let i = 0; i < 10; i++) {
      try { fs.rmSync(profile, {recursive: true, force: true}); break; } catch { await sleep(200); }
    }
  }
  // page.errors() → {exceptions, console, log, failed}: everything that went wrong in the page.
  const page = {exceptions: [], console: [], log: [], failed: [], proc, profile};
  page.errors = () => ({exceptions: page.exceptions.slice(), console: page.console.slice(), log: page.log.slice(), failed: page.failed.slice()});
  page.clean = () => !page.exceptions.length && !page.console.length && !page.log.length && !page.failed.length;
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    let port = 0;
    for (let i = 0; i < 300 && !port; i++) {
      await sleep(50);
      if (launchError) throw new Error(`Could not launch Chrome at "${CHROME}". Set CHROME to your browser executable.`, {cause: launchError});
      if (proc.exitCode != null) throw new Error(`Chrome exited before exposing DevTools (exit ${proc.exitCode}).`);
      try { port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]); } catch {}
    }
    if (!port) throw new Error('Chrome did not expose a DevTools port');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, {signal: AbortSignal.timeout(TIMEOUT)})).json();
    const target = targets.find(t => t.type === 'page');
    if (!target) throw new Error('No page target');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await withTimeout(new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('WebSocket failed')); }), 'WebSocket open');

    let id = 0;
    const pending = new Map(), waiters = [], requests = new Map();
    ws.onmessage = msg => {
      const m = JSON.parse(msg.data);
      if (m.id && pending.has(m.id)) {
        const {resolve, reject} = pending.get(m.id); pending.delete(m.id);
        m.error ? reject(new Error(m.error.message)) : resolve(m.result);
        return;
      }
      if (!m.method) return;
      const p = m.params;
      if (m.method === 'Runtime.exceptionThrown') page.exceptions.push((p.exceptionDetails.exception && p.exceptionDetails.exception.description) || p.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) page.console.push(p.args.map(a => a.value ?? a.description).join(' '));
      if (m.method === 'Log.entryAdded' && p.entry.level === 'error') page.log.push(`${p.entry.source}: ${p.entry.text}${p.entry.url ? ' ' + p.entry.url : ''}`);
      if (m.method === 'Network.requestWillBeSent') requests.set(p.requestId, p.request.url);
      if (m.method === 'Network.loadingFailed' && !p.canceled) page.failed.push(`${requests.get(p.requestId) || p.requestId}: ${p.errorText}`);
      if (m.method === 'Network.responseReceived' && p.response.status >= 400) page.failed.push(`${p.response.url}: HTTP ${p.response.status}`);
      for (const w of waiters.slice()) if (w.method === m.method) { waiters.splice(waiters.indexOf(w), 1); w.resolve(p); }
    };
    ws.onclose = () => { for (const {reject} of pending.values()) reject(new Error('DevTools connection closed')); pending.clear(); };
    const send = (method, params) => withTimeout(new Promise((resolve, reject) => {
      const n = ++id; pending.set(n, {resolve, reject});
      ws.send(JSON.stringify({id: n, method, params: params || {}}));
    }), method);
    const once = method => new Promise(resolve => waiters.push({method, resolve}));
    page.send = send;

    await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
    await send('Emulation.setDeviceMetricsOverride', {width: o.width, height: o.height, deviceScaleFactor: o.deviceScaleFactor, mobile: !!o.mobile});
    if (o.touch) await send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 5});
    if (o.reducedMotion) await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
    if (o.lang) await send('Page.addScriptToEvaluateOnNewDocument', {source: `try { if (!localStorage.getItem('cm.lang')) localStorage.setItem('cm.lang', ${JSON.stringify(o.lang)}); } catch (e) {}`});
    const loaded = once('Page.loadEventFired');
    const nav = await send('Page.navigate', {url});
    if (nav.errorText) throw new Error(`Navigation failed: ${nav.errorText}`);
    await withTimeout(loaded, 'page load');
  } catch (e) {
    await cleanup();
    throw e;
  }
  const send = page.send;

  page.eval = async (code, ...args) => {
    const expression = typeof code === 'function' ? `(${code})(...${JSON.stringify(args)})` : code;
    const r = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true, userGesture: true});
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
    return r.result.value;
  };
  page.wait = sleep;
  page.waitFor = async (expr, ms = 3000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await page.eval(expr)) return true; await sleep(30); }
    throw new Error('Timed out waiting for ' + expr);
  };
  page.mouse = async (x, y, type = 'click') => {
    const ev = (t, extra) => send('Input.dispatchMouseEvent', {type: t, x, y, button: 'left', buttons: t === 'mousePressed' ? 1 : 0, clickCount: 1, pointerType: 'mouse', ...extra});
    if (type === 'move') return ev('mouseMoved', {button: 'none', buttons: 0});
    if (type === 'down') return ev('mousePressed');
    if (type === 'up') return ev('mouseReleased');
    await ev('mouseMoved', {button: 'none', buttons: 0}); await ev('mousePressed'); await ev('mouseReleased');
  };
  page.tap = async (x, y) => {
    await send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
    await send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  };
  page.key = async name => {
    const [code, keyCode, text] = KEYS[name] || [name.toUpperCase().charCodeAt(0), 'Key' + name.toUpperCase(), name];
    const common = {key: name === 'Space' ? ' ' : name, code: keyCode, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code};
    await send('Input.dispatchKeyEvent', {type: text ? 'keyDown' : 'rawKeyDown', ...common, ...(text ? {text, unmodifiedText: text} : {})});
    await send('Input.dispatchKeyEvent', {type: 'keyUp', ...common});
  };
  page.center = async selector => {
    const r = await page.eval(s => { const el = document.querySelector(s); if (!el) return null; const b = el.getBoundingClientRect(); return {x: b.left + b.width / 2, y: b.top + b.height / 2}; }, selector);
    if (!r) throw new Error('No element ' + selector);
    return r;
  };
  page.click = async selector => { const {x, y} = await page.center(selector); await page.mouse(x, y, 'click'); };
  page.screenshot = async file => {
    const {data} = await send('Page.captureScreenshot', {format: 'png'});
    fs.mkdirSync(path.dirname(path.resolve(file)), {recursive: true});
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
  };
  page.frames = ms => page.eval(dur => new Promise(resolve => {
    const deltas = []; let prev = 0; const end = performance.now() + dur;
    const step = t => { if (prev) deltas.push(+(t - prev).toFixed(2)); prev = t; if (t < end) requestAnimationFrame(step); else resolve(deltas); };
    requestAnimationFrame(step);
  }), ms);
  // page.jank(fnOrMs) → {worstWork, entries, rafMax, frames}. Records Long Animation Frame entries
  // (PerformanceObserver 'long-animation-frame', buffered: false) while `fn` (an async Node-side
  // function) runs, or for `ms` milliseconds. Per entry, work = Σ script durations + (end − styleAndLayoutStart)
  // when style/layout ran: main-thread script, style, layout and paint time, leaving out time the frame
  // spent idle (e.g. waiting on a blocked GPU Present, as in headless Windows Chrome). Only frames
  // longer than 50 ms produce entries, so no entries means worstWork 0. rAF deltas are recorded alongside
  // as information only (rafMax); they include presentation stalls the page does not control.
  page.jank = async what => {
    await page.eval(() => {
      if (!PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) throw new Error('long-animation-frame entries are not supported');
      const J = window.__cdpJank = {list: [], deltas: [], on: true};
      J.obs = new PerformanceObserver(l => J.list.push(...l.getEntries()));
      J.obs.observe({type: 'long-animation-frame', buffered: false});
      let prev = 0;
      const step = t => { if (prev) J.deltas.push(t - prev); prev = t; if (J.on) requestAnimationFrame(step); };
      requestAnimationFrame(step);
      return true;
    });
    if (typeof what === 'function') await what(); else await sleep(what || 0);
    return page.eval(() => new Promise(resolve => {
      // Let the last frame of the window finish and report before reading the records.
      requestAnimationFrame(() => setTimeout(() => {
        const J = window.__cdpJank; window.__cdpJank = null;
        J.on = false;
        J.list.push(...J.obs.takeRecords()); J.obs.disconnect();
        const r = v => Math.round(v * 10) / 10;
        const entries = J.list.map(e => {
          const end = e.startTime + e.duration;
          const script = e.scripts.reduce((s, x) => s + x.duration, 0);
          const render = e.styleAndLayoutStart > 0 ? end - e.styleAndLayoutStart : 0;
          return {start: r(e.startTime), duration: r(e.duration), blocking: r(e.blockingDuration), script: r(script), render: r(render), work: r(script + render),
            invokers: e.scripts.slice(0, 3).map(s => s.invoker)};
        });
        const d = J.deltas.slice(1);
        resolve({worstWork: Math.max(0, ...entries.map(e => e.work)), entries, rafMax: r(Math.max(0, ...d)), frames: d.length});
      }, 0));
    }));
  };
  page.mutations = {
    // Counts removed element nodes that match (or contain matches for) each selector.
    start: (selectors = ['*']) => page.eval(list => {
      const counts = Object.fromEntries(list.map(s => [s, 0]));
      const mo = new MutationObserver(records => {
        for (const r of records) for (const n of r.removedNodes) {
          if (n.nodeType !== 1) continue;
          for (const s of list) counts[s] += (n.matches(s) ? 1 : 0) + n.querySelectorAll(s).length;
        }
      });
      mo.observe(document.documentElement, {childList: true, subtree: true});
      window.__cdpMutations = {mo, counts};
      return true;
    }, [].concat(selectors)),
    stop: () => page.eval(() => {
      const m = window.__cdpMutations; if (!m) return null;
      m.mo.takeRecords(); m.mo.disconnect(); window.__cdpMutations = null;
      return m.counts;
    })
  };
  page.close = async () => {
    try { await Promise.race([send('Browser.close'), sleep(1500)]); } catch {}
    await Promise.race([new Promise(r => proc.once('exit', r)), sleep(2000)]);
    await cleanup();
  };
  return page;
}

// run(url, options, async page => {...}): opens a page and always closes Chrome and removes the profile.
async function run(url, options, fn) {
  const page = await open(url, options);
  try { return await fn(page); } finally { await page.close(); }
}

module.exports = {open, run, CHROME, TIMEOUT};
