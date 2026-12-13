'use strict';
// Bench the shipped worker and yielding fallback through the playable Solo table.
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const {createReadStream} = require('node:fs');
const {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const root = path.join(__dirname, '..', '..');
const contentTypes = {'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript'};
const fixtures = ['opening', 'full-hand', 'dense-laws'];

async function prepare(page) {
  await page.eval(async () => {
    let record;
    CM.bus.on('solo-ready', () => { if (record && record.start == null) record.start = performance.now(); });
    await CM.shell.go('table');
    const play = CM.solo.playTurn;
    CM.solo.playTurn = () => {
      record.position = CM.session.computerPosition();
      const {options} = record;
      const createWorker = options.loadError ? () => new Worker('/broken-worker.js') :
        options.yielding ? () => { throw new DOMException('Worker disabled', 'SecurityError'); } : undefined;
      record.job = play({seed: 84, createWorker});
      record.resolve();
      return record.job;
    };
    window.runSoloFixture = async (fixture, options = {}) => {
      const {session: S, match: M, settings, decks, bus} = CM;
      settings.set({clock: 'move', preset: 'Standard', deckSize: 25, moveSec: 15});
      const launched = new Promise(resolve => { record = {options, resolve}; });
      S.startSolo({side: 'Black', difficulty: options.difficulty || 'normal', random: () => .517});
      const at = name => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);
      if (fixture === 'tactic') {
        const pieces = {a1: 'K', c2: 'q', c3: 'k', b8: 'R', a8: 'b'};
        M.s.b.fill('');
        M.s.rights = '';
        for (const [name, piece] of Object.entries(pieces)) M.s.b[at(name)] = piece;
      }
      if (fixture === 'full-hand' || fixture === 'dense-laws') {
        const pool = ['drummer', 'snare', 'split', 'changeling', 'duckling', 'dragon', 'post', 'watch', 'pickpocket', ...decks.pool()];
        for (let i = 0; i < 2; i++) for (const id of pool) {
          if (!decks.reason(M.hands.White, id)) M.hands.White.push(id);
        }
        if (M.hands.White.length !== 25) throw new Error('Expected a full hand');
        M.decks.White.length = M.decks.Black.length = 0;
        M.s.woken = ['duel', 'hill', 'race', 'chaos'];
      }
      if (fixture === 'dense-laws') {
        const pieces = {b1: '', g8: '', d2: '', e7: '', d4: 'P', e5: 'p', a3: 'Q', h6: 'q', b3: 'N', g6: 'n'};
        for (const [name, piece] of Object.entries(pieces)) M.s.b[at(name)] = piece;
        M.s.mode = 'chaos';
        M.s.laws = ['boots', 'feint', 'orbit', 'slip', 'tower', 'escort', 'relay'];
        M.s.status = [
          {kind: 'trap', at: at('e3'), owner: 'White', seat: 'White'},
          {kind: 'trap', at: at('d6'), owner: 'Black', seat: 'Black'},
          {kind: 'shield', at: at('b3'), owner: 'White', plies: 3},
          {kind: 'cygnet', at: at('d4'), owner: 'White', n: 1},
          {kind: 'sick', at: at('g6'), owner: 'Black', plies: 3}
        ];
      }
      const painted = new Promise((resolve, reject) => {
        const off = bus.on('move', d => {
          off();
          requestAnimationFrame(() => {
            const cell = document.querySelector(`[data-sq="${d.to}"]`);
            if (!cell?.classList.contains('is-last') || cell.getBoundingClientRect().width < 1) { reject(new Error('Move is missing from the board')); return; }
            resolve(performance.now());
          });
        });
      });
      // Reset the mounted table from the staged position while opening clocks are still stopped.
      bus.emit('start', {preset: M.preset});
      await new Promise(resolve => setTimeout(resolve, 0));
      document.querySelector('.mo-solo-intro .btn--primary').click();
      await launched;
      const {snapshot} = record.position;
      const {hand, used, state} = snapshot;
      const result = await record.job;
      const shown = await painted;
      return {...result, fixture, difficulty: snapshot.difficulty, responseMs: shown - record.start, count: options.count ? [...legalActions(state, hand, used.White)].length : null,
        legal: !!result.action && actionLegal(state, result.action, hand, used.White), history: M.history.length};
    };
  });
}

function verify(result) {
  assert.ok(result.committed && result.legal && result.history === 1, JSON.stringify(result));
  assert.ok(result.responseMs < (result.fixture === 'opening' ? 650 : 1000), JSON.stringify(result));
  assert.ok(result.worstSlice < 50, JSON.stringify(result));
}

const median = (values, p = .5) => values.sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
const ms = value => value.toFixed(1);

async function bench(page, method, fixture) {
  await prepare(page);
  await page.wait(650); // Finish the screen transition before measuring planner and table frame work.
  const results = [];
  const frames = await page.jank(async () => {
    for (let i = 0; i < (fixture === 'opening' ? 10 : 6); i++) {
      const result = await page.eval((f, yielding) => runSoloFixture(f, {yielding}), fixture, method !== 'worker');
      verify(result);
      assert.ok(method === 'worker' ? result.source === 'worker' : ['fallback', 'local'].includes(result.source), JSON.stringify(result));
      if (method === 'yielding') assert.equal(result.reason, 'worker-unavailable');
      results.push(result);
    }
  });
  assert.ok(frames.worstWork < 50, JSON.stringify(frames));
  const {count} = await page.eval((f, yielding) => runSoloFixture(f, {yielding, count: true}), fixture, method !== 'worker');
  const [cold, ...warm] = results, times = warm.map(r => r.responseMs);
  const search = results.map(r => r.searchMs).filter(Number.isFinite);
  console.log(`${method} ${fixture} (${count} actions, n=${results.length}): cold ${ms(cold.responseMs)} ms, warm median ${ms(median(times))}, ` +
    `p95 ${ms(median(times, .95))}, decision ready cold ${ms(cold.readyMs)}, warm p95 ${ms(median(warm.map(r => r.readyMs), .95))}, ` +
    `max slice ${ms(Math.max(...results.map(r => r.worstSlice)))}, long-frame work ${ms(frames.worstWork)}, ` +
    `fallback ${results.filter(r => r.source === 'fallback').length}, limited ${results.filter(r => r.limited).length}` +
    (search.length ? `, worker search cold ${ms(search[0])}, max ${ms(Math.max(...search))} ms` : ''));
  assert.ok(page.clean(), JSON.stringify(page.errors()));
}

async function difficultyDecisions(page, source, yielding = false) {
  await prepare(page);
  const actions = [];
  for (const [difficulty, destination] of [['easy', 0], ['normal', 2]]) {
    const result = await page.eval((difficulty, yielding) => runSoloFixture('tactic', {difficulty, yielding}), difficulty, yielding);
    verify(result);
    assert.equal(result.difficulty, difficulty);
    assert.equal(result.source, source, JSON.stringify(result));
    assert.deepEqual(result.action, {t: 'move', from: 1, to: destination, card: null, promo: null, place: null});
    actions.push(result.action);
    console.log(`${source} ${difficulty} tactical decision in ${ms(result.responseMs)} ms`);
  }
  return actions;
}

(async () => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/broken-worker.js') {
      res.writeHead(200, {'Content-Type': 'text/javascript'}).end('throw new Error("Injected worker startup failure");');
      return;
    }
    const file = path.join(root, decodeURIComponent(url.pathname));
    if (path.relative(root, file).startsWith('..')) { res.writeHead(404).end(); return; }
    const stream = createReadStream(file);
    stream.on('error', () => res.writeHead(404).end());
    stream.on('open', () => {
      res.writeHead(200, {'Content-Type': contentTypes[path.extname(file)] || 'application/octet-stream'});
      stream.pipe(res);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  const fileURL = pathToFileURL(path.join(root, 'index.html')).href;
  try {
    const worker = await cdp.run(url, {}, page => difficultyDecisions(page, 'worker'));
    const yielding = await cdp.run(url, {width: 390, height: 844, mobile: true, touch: true},
      page => difficultyDecisions(page, 'local', true));
    const file = await cdp.run(fileURL, {fileAccess: false}, page => difficultyDecisions(page, 'local'));
    assert.deepEqual(yielding, worker);
    assert.deepEqual(file, worker);
    for (const fixture of fixtures) await cdp.run(url, {}, page => bench(page, 'worker', fixture));
    for (const fixture of fixtures) {
      await cdp.run(url, {width: 390, height: 844, mobile: true, touch: true}, page => bench(page, 'yielding', fixture));
    }
    await cdp.run(url, {}, async page => {
      await prepare(page);
      const error = await page.eval(() => runSoloFixture('opening', {loadError: true}));
      verify(error);
      assert.equal(error.source, 'local');
      assert.equal(error.reason, 'worker-error');
      console.log(`HTTP worker startup error: ${error.source} in ${ms(error.responseMs)} ms`);
    });
    await cdp.run(fileURL, {fileAccess: false}, async page => {
      await prepare(page);
      for (const difficulty of ['easy', 'normal']) for (const fixture of ['opening', 'dense-laws']) {
        const result = await page.eval((fixture, difficulty) => runSoloFixture(fixture, {difficulty}), fixture, difficulty);
        verify(result);
        assert.ok(['local', 'fallback'].includes(result.source), JSON.stringify(result));
        assert.equal(result.reason, 'worker-unavailable');
        console.log(`file launch ${difficulty} ${fixture}: ${result.source} in ${ms(result.responseMs)} ms, max slice ${ms(result.worstSlice)} ms`);
      }
    });
  } finally { await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
