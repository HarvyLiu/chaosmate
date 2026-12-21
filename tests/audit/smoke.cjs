'use strict';
// Smoke audit: loads index.html from file://, plays 1.e4 e5 through the UI with real mouse
// input, checks handoff privacy and dialog keyboard behaviour, then runs tests/flow.html and tests/online-flow.html.
// Fails on any runtime exception. Usage: node tests/audit/smoke.cjs [--reduced]
const path = require('node:path'), {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const root = path.join(__dirname, '..', '..');
const reducedMotion = process.argv.includes('--reduced');
let passed = 0;
function ok(cond, msg) { if (!cond) throw new Error(msg); passed++; }
// Same rule as tests/flow.html: during a handoff no card face, and no name of a card held in either
// hand, may appear in #screen, #overlay or #dialog (text, aria-label, title). The card just played is
// public, as is the world card just awakened by the public die roll.
function privacyLeaks() {
  const M = CM.match;
  let text = '';
  for (const id of ['screen', 'overlay', 'dialog']) {
    const el = document.getElementById(id); if (!el) continue;
    text += ' ' + el.textContent;
    for (const n of el.querySelectorAll('[aria-label],[title]')) text += ' ' + (n.getAttribute('aria-label') || '') + ' ' + (n.getAttribute('title') || '');
  }
  for (const id of [M.lastMove?.card, M.lastMove?.roll?.woke]) if (id) text = text.split(cards[id][1]).join(' ');
  // The played card (still finishing its fade in .hand-fly) is public, like its name.
  const faces = [...document.querySelectorAll('.cm-card:not(.cm-card--back), .cm-face, [data-card]')].filter(n => !n.closest('.hand-fly')).length;
  const names = [...new Set([...M.hands.White, ...M.hands.Black])].map(id => cards[id][1]).filter(n => text.includes(n));
  return faces ? [faces + ' card faces', ...names] : names;
}
const problems = page => { const e = page.errors(); return [...e.exceptions, ...e.console, ...e.log, ...e.failed]; };

async function playOpening() {
  const page = await cdp.open(pathToFileURL(path.join(root, 'index.html')).href, {width: 1280, height: 800, reducedMotion});
  try {
    const settled = name => page.waitFor(`CM.shell.current() === "${name}" && !document.documentElement.classList.contains("is-transitioning")`);
    await settled('title');
    await page.click('[data-go="setup"]');
    await settled('setup');
    await page.click('[data-start]');
    await settled('table');
    ok(await page.eval('CM.match.phase === "play"'), 'match started');
    ok(await page.eval('document.querySelectorAll("#screen [data-sq]").length') === 64, '64 squares');
    await page.eval('window.__e2 = document.querySelector("[data-sq=\'52\']")');
    for (const [from, to] of [[52, 36], [12, 28]]) {
      await page.click(`[data-sq="${from}"]`);
      ok(await page.eval('CM.match.selected') === from, `selected ${from}`);
      await page.click(`[data-sq="${to}"]`);
      await page.waitFor('CM.match.phase === "handoff" && document.getElementById("dialog").open');
      const leaks = await page.eval(privacyLeaks);
      ok(leaks.length === 0, 'handoff privacy: ' + leaks.join(', '));
      await page.wait(400);
      await page.key('Escape'); // non-dismissible: must stay open, even after a second Escape
      await page.wait(100);
      await page.key('Escape');
      await page.wait(200);
      ok(await page.eval('document.getElementById("dialog").open && CM.match.phase === "handoff"'), 'double Escape does not dismiss the handoff');
      await page.click('#dialog .btn--primary');
      await page.waitFor('CM.match.phase === "play" && !document.getElementById("dialog").open');
    }
    ok(await page.eval('CM.match.s.b[36] === "P" && CM.match.s.b[28] === "p" && CM.match.s.turn === "White"'), 'e4 e5 on the board');
    ok(await page.eval('window.__e2 === document.querySelector("[data-sq=\'52\']")'), 'square nodes keep identity');
    ok(await page.eval('document.querySelectorAll("#screen .hand .cm-card:not(.cm-card--back)").length === CM.match.hands.White.length'), 'White hand shown after reveal');
    // Dismissible dialog: Escape closes it and focus returns to the opener.
    await page.eval('document.querySelector("[data-resign]").focus()');
    await page.key('Enter');
    await page.waitFor('document.getElementById("dialog").open');
    await page.wait(400);
    await page.key('Escape');
    await page.waitFor('!document.getElementById("dialog").open', 2000);
    ok(await page.eval('document.activeElement === document.querySelector("[data-resign]") && CM.match.phase === "play"'), 'Escape closes, focus returns');
    const frames = await page.frames(500);
    ok(frames.length > 5, 'frames recorded');
    ok(problems(page).length === 0, 'page errors (exceptions, console, log, failed loads): ' + problems(page).join('\n'));
  } finally { await page.close(); }
}

async function flow(file = 'flow.html') {
  const page = await cdp.open(pathToFileURL(path.join(root, 'tests', file)).href, {reducedMotion});
  try {
    await page.waitFor('document.documentElement.dataset.done === "1"', 20000);
    const log = await page.eval('document.getElementById("log").textContent');
    console.log(file + ': ' + log);
    ok(log.startsWith('PASS'), file + ' passes');
    ok(problems(page).length === 0, file + ' page errors: ' + problems(page).join('\n'));
  } finally { await page.close(); }
}

(async () => {
  await playOpening();
  await flow();
  await flow('online-flow.html');
  console.log(`PASS smoke ${passed} checks${reducedMotion ? ' (reduced motion)' : ''}`);
})().catch(e => { console.error('FAIL smoke after ' + passed + ' checks: ' + e.message); process.exit(1); });
