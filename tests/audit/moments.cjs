'use strict';
// Moments audit (writer D): handoff curtain (privacy, paused clocks, keyboard reveal, main-thread frame budget via page.jank),
// seeded Chaos die, duel secrecy, promotion strip, world banner, game over, pause menu, how to play.
// Runs at 1440×900, 844×390 (touch) and a reduced-motion pass. Screenshots go to %TEMP%\opencode\v3\.
// Usage: node tests/audit/moments.cjs
const path = require('node:path'), os = require('node:os'), {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const root = path.join(__dirname, '..', '..');
const SHOTS = path.join(process.env.TEMP || os.tmpdir(), 'opencode', 'v3');
const URL_ = pathToFileURL(path.join(root, 'index.html')).href;
let passed = 0;
const notes = [];
function ok(cond, msg) { if (!cond) throw new Error(msg); passed++; }

// Same rule as tests/flow.html and smoke.cjs.
function privacyLeaks() {
  const M = CM.match, played = M.lastMove && M.lastMove.card ? cards[M.lastMove.card][1] : null;
  let text = '';
  for (const id of ['screen', 'overlay', 'dialog']) {
    const el = document.getElementById(id); if (!el) continue;
    const copy = el.cloneNode(true);
    // The public board panels can name a world or a previously played copy of a card still in a hand.
    copy.querySelectorAll('.tbl__moves, .tbl__effects, .tbl__played, [data-obj], [data-laws]').forEach(n => n.remove());
    text += ' ' + copy.textContent;
    for (const n of copy.querySelectorAll('[aria-label],[title]')) text += ' ' + (n.getAttribute('aria-label') || '') + ' ' + (n.getAttribute('title') || '');
  }
  if (played) text = text.split(played).join(' ');
  // A woken world card is public too: the world die names it (docs/design/chaos-activation.md).
  const woke = M.lastMove && M.lastMove.roll && M.lastMove.roll.woke ? cards[M.lastMove.roll.woke][1] : null;
  if (woke) text = text.split(woke).join(' ');
  const faces = document.querySelectorAll('.cm-card:not(.cm-card--back), .cm-face, [data-card]').length;
  const names = [...new Set([...M.hands.White, ...M.hands.Black])].map(id => cards[id][1]).filter(n => text.includes(n));
  return faces ? [faces + ' card faces', ...names] : names;
}
function transformAnimations() {
  return document.getAnimations().filter(a => a.playState === 'running').map(a => {
    if (a.transitionProperty) return /transform|translate|rotate|scale/.test(a.transitionProperty) ? 'transition ' + a.transitionProperty : '';
    const kf = a.effect && a.effect.getKeyframes ? a.effect.getKeyframes() : [];
    return kf.some(k => k.transform && k.transform !== 'none') ? 'waapi transform on ' + (a.effect.target && a.effect.target.className) : '';
  }).filter(Boolean);
}
const curtainOpen = 'document.getElementById("dialog").open && document.getElementById("dialog").classList.contains("mo-curtain")';
const dialogOpen = cls => `document.getElementById("dialog").open && document.getElementById("dialog").classList.contains("${cls}")`;

// Each frame while recording: a hand card face drawn in #screen while no opaque moments layer
// (opacity 1, in place) covers the viewport counts as exposed.
const exposeStart = () => {
  window.__expo = {frames: 0, exposed: 0, on: true, first: ''};
  const step = () => {
    const d = document.getElementById('dialog'), cs = getComputedStyle(d), m = new DOMMatrix(cs.transform);
    const covered = d.open && /mo-duel|mo-curtain/.test(d.className) && cs.opacity === '1' && Math.abs(m.m42) < 1;
    const faces = [...document.querySelectorAll('#screen .cm-card:not(.cm-card--back)')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 2 && r.bottom > 0 && r.top < innerHeight; });
    __expo.frames++;
    if (faces.length && !covered) { __expo.exposed++; if (!__expo.first) __expo.first = CM.match.phase + ' ' + d.className + ' op ' + cs.opacity; }
    if (__expo.on) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return true;
};
const exposeStop = () => { window.__expo.on = false; const {frames, exposed, first} = window.__expo; return {frames, exposed, first}; };
const tap = async (page, sel) => { await page.wait(320); await page.click(sel); };
// 1.e4 e5 through real handoffs (each seat draws a card), then a contested d4xe5 under Trial by Combat.
async function duelSetup(page, seed, mode = 'picks') {
  await page.eval(m => CM.session.duelMode(m), mode);
  await restart(page, seed);
  await play(page, 52, 36); await reveal(page);
  await play(page, 12, 28); await reveal(page);
  await page.eval('(() => { const s = CM.match.s; s.mode = "duel"; s.b[35] = "P"; return true; })()');
  ok(await page.eval('CM.match.hands.White.length > 0 && CM.match.hands.Black.length > 0'), 'both hands hold cards before the duel');
}
async function toTable(page, seed) {
  await page.waitFor('window.CM && CM.shell && CM.shell.current() === "title"', 8000);
  const started = await page.eval(r => { const o = r == null ? undefined : {random: () => r}; const okStart = CM.session.start(o); if (CM.shell.current() !== 'table') CM.shell.go('table'); return okStart; }, seed);
  ok(started, 'session started (decks ready)');
  await page.eval('window.__covers = []; CM.bus.on("cover", d => window.__covers.push(d.kind + ":" + d.covered)); true');
  await page.waitFor('CM.shell.current() === "table" && !document.documentElement.classList.contains("is-transitioning") && CM.match.phase === "play"');
}
async function restart(page, seed, setup) {
  await page.eval((r, code) => { CM.session.start(r == null ? undefined : {random: () => r}); if (code) (new Function(code))(); return true; }, seed, setup || '');
  await page.wait(120);
}
async function play(page, from, to) { await page.eval((a, b) => { CM.session.select(a); CM.session.select(b); return true; }, from, to); }
async function reveal(page, how = 'click') {
  await page.waitFor(curtainOpen, 4000);
  await page.waitFor('document.getElementById("dialog").classList.contains("is-ready")', 3000);
  if (how === 'key') { await page.eval('document.querySelector(".mo-curtain__go").focus()'); await page.key('Enter'); }
  else await page.click('.mo-curtain__go');
  await page.waitFor('CM.match.phase === "play" && !document.getElementById("dialog").open', 3000);
}

async function suite(page, tag, o) {
  const shot = name => page.screenshot(path.join(SHOTS, `moments-${name}-${tag}.png`));
  await toTable(page);

  // ---- handoff curtain: rise, privacy, clocks, Escape, keyboard reveal, fall
  const clocksBefore = await page.eval(() => { const c = {...CM.match.clocks}; CM.session.select(52); CM.session.select(36); return c; });
  await page.waitFor('CM.match.phase === "handoff"', 3000);
  const atHandoff = await page.eval('JSON.stringify(CM.match.clocks)');
  // Frame budget from the handoff through the curtain's build and rise: main-thread work per frame.
  let risingTy = 0;
  const rise = await page.jank(async () => {
    await page.eval('new Promise(r => { const t = setInterval(() => { if (document.getElementById("dialog").open) { clearInterval(t); r(true); } }, 4); })');
    risingTy = await page.eval('new DOMMatrix(getComputedStyle(document.getElementById("dialog")).transform).m42');
    for (let i = 0; i < 6; i++) {
      const leaks = await page.eval(privacyLeaks);
      ok(leaks.length === 0, `privacy during curtain (sample ${i}): ${leaks.join(', ')}`);
      await page.wait(90);
    }
  });
  if (!o.reduced) ok(risingTy > 1, `curtain starts below and rises (ty ${risingTy})`);
  const budget = (label, j) => {
    console.log(`  ${tag} ${label}: worst main-thread work ${j.worstWork} ms, rAF max ${j.rafMax} ms (info) over ${j.frames} frames`);
    ok(j.worstWork < 50, `${label}: main-thread work per frame < 50 ms (worst ${j.worstWork}; ${JSON.stringify(j.entries)})`);
  };
  budget('curtain rise', rise);
  const text = await page.eval('document.getElementById("dialog").textContent');
  ok(/Clocks paused/.test(text) && /Pass to Black/.test(text) && /White played e2 → e4/.test(text), 'curtain copy: ' + text.slice(0, 120));
  ok(/I'm Black — reveal/.test(text), 'reveal button names the seat');
  ok(await page.eval('document.activeElement && document.activeElement.classList.contains("mo-curtain__go")'), 'reveal button focused');
  await page.key('Escape'); await page.wait(80); await page.key('Escape'); await page.wait(250);
  ok(await page.eval(curtainOpen + ' && CM.match.phase === "handoff"'), 'Escape does nothing');
  const ring = await page.eval(() => { const b = document.querySelector('.mo-curtain__go'), cs = getComputedStyle(b); return {fv: b.matches(':focus-visible'), style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, offset: cs.outlineOffset, shadow: cs.boxShadow}; });
  ok(ring.fv && ring.style === 'solid' && ring.width === '3px' && ring.color === 'rgb(244, 193, 79)' && ring.offset === '3px' && ring.shadow === 'none', 'reveal button: one 3px gold focus ring at 3px offset: ' + JSON.stringify(ring));
  await page.wait(500);
  ok(await page.eval('JSON.stringify(CM.match.clocks)') === atHandoff, 'clocks unchanged while the curtain is up');
  ok(await page.eval(b => CM.match.clocks.Black === b.Black, clocksBefore), 'Black clock untouched');
  ok(await page.eval('new DOMMatrix(getComputedStyle(document.getElementById("dialog")).transform).m42') === 0, 'curtain settled');
  await shot('curtain');
  budget('curtain fall', await page.jank(async () => {
    await page.key('Enter');
    await page.waitFor('CM.match.phase === "play"', 2000);
    await page.wait(500);
  }));
  ok(await page.eval('!document.getElementById("dialog").open'), 'curtain removed after the fall');
  ok((await page.eval('window.__covers.join()')) === 'curtain:true,curtain:false', 'curtain cover events: ' + await page.eval('window.__covers.join()'));
  const boardHit = () => page.eval(() => {
    const sq = document.querySelector('#screen [data-sq="12"]'), r = sq.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && sq.contains(hit);
  });
  ok(await boardHit(), 'board receives input once the curtain is gone (closed dialog is not displayed)');

  // ---- seeded world die (docs/design/chaos-activation.md): a 1 wakes Trial by Combat (world number 1)
  await restart(page, 0, 'CM.match.decks.White.push("duel")');
  budget('curtain with card draw and die', await page.jank(async () => {
    await play(page, 52, 36);
    await page.eval('new Promise(r => { const t = setInterval(() => { if (document.getElementById("dialog").open) { clearInterval(t); r(true); } }, 4); })');
    await page.wait(o.reduced ? 300 : 1900);
  }));
  const die = await page.eval(() => { const d = document.querySelector('#dialog .mo-die'); return d && {v: d.dataset.value, text: document.querySelector('#dialog .mo-roll').textContent, six: document.querySelector('#dialog .mo-roll').classList.contains('is-woke'), backs: document.querySelectorAll('#dialog .cm-card--back').length}; });
  ok(die && die.v === '1' && die.six && /Chaos die: 1/.test(die.text) && /Trial by Combat wakes for both players/.test(die.text), 'die shows the seeded 1 and wakes Trial by Combat: ' + JSON.stringify(die));
  ok(die.backs === 3, 'drawn card shown face-down (deck + drawn back)');
  ok((await page.eval(privacyLeaks)).length === 0, 'privacy with a Chaos card in hand');
  await shot('die');
  budget('die curtain fall', await page.jank(async () => { await reveal(page); await page.wait(450); }));
  await restart(page, .5, 'CM.match.decks.White.push("race")');
  await play(page, 52, 36);
  await page.waitFor(curtainOpen, 3000);
  ok(await page.eval('document.querySelector("#dialog .mo-die").dataset.value === "4" && /No match/.test(document.querySelector("#dialog .mo-roll").textContent) && !document.querySelector("#dialog .mo-roll").classList.contains("is-woke")'), 'seeded four misses Crown Run (2): it stays dormant');
  await reveal(page);

  // ---- world banner: play an awake Chaos card; the curtain waits for the sweep
  await restart(page, 0, 'CM.match.decks.White.push("duel")');
  await play(page, 52, 36); await reveal(page);
  await play(page, 12, 28); await reveal(page);
  ok(await page.eval(() => CM.session.arm(CM.match.hands.White.indexOf('duel'))), 'awake Chaos card armed');
  await play(page, 51, 35);
  await page.waitFor('document.querySelector("#overlay .mo-banner")', 2000);
  ok(await page.eval('/Trial by Combat/.test(document.querySelector(".mo-banner").textContent) && /How to win/.test(document.querySelector(".mo-banner").textContent)'), 'banner names the card and the new win condition');
  ok(await page.eval('!document.querySelector(".mo-banner__replaces")'), 'no world was replaced: no Replaces line');
  // VFX v2: the entrance stage covers the board exactly and its name plate lies inside it.
  ok(await page.eval(() => {
    const s = document.querySelector('#overlay .mo-banner').getBoundingClientRect(), b = CM.table.boardRect(), p = document.querySelector('.mo-banner__band').getBoundingClientRect();
    return Math.abs(s.left - b.left) < 1 && Math.abs(s.top - b.top) < 1 && Math.abs(s.width - b.width) < 1 && p.left >= s.left && p.right <= s.right && p.bottom <= s.bottom;
  }), 'world entrance: stage over the board, plate inside it');
  ok(await page.eval('document.querySelector(".mo-banner__kicker").textContent === CM.t("moments.banner.changes")'), 'plate kicker: the world changes');
  if (!o.reduced) {
    await page.wait(500);
    await shot('banner');
    ok(await page.eval('!document.getElementById("dialog").open'), 'curtain waits for the banner sweep');
    await page.waitFor('!document.querySelector("#overlay .mo-banner")', 2500);
  } else {
    ok(await page.eval('!!document.querySelector(".mo-banner__close")'), 'reduced motion: static banner with a dismiss button');
    await page.click('.mo-banner__close');
    ok(await page.eval('!document.querySelector("#overlay .mo-banner")'), 'banner dismissed');
  }
  await page.waitFor(curtainOpen, 2000);
  ok(await page.eval('/Trial by Combat/.test(document.querySelector("#dialog .mo-slip").textContent)'), 'curtain repeats the world change');
  ok(await page.eval('CM.match.lastMove.roll === null && !document.querySelector("#dialog .mo-die")'), 'playing the only held world leaves no roll on the curtain');
  await reveal(page);
  // A world that replaces another names it on the banner (docs/design/chaos-activation.md).
  await page.eval(() => { CM.bus.emit('world', {id: 'race', replaced: 'duel'}); return true; });
  await page.waitFor('document.querySelector("#overlay .mo-banner__replaces")', 2000);
  ok(await page.eval('/Crown Run/.test(document.querySelector(".mo-banner").textContent) && document.querySelector(".mo-banner__replaces").textContent === "Replaces Trial by Combat"'), 'banner: Replaces Trial by Combat');
  if (o.reduced) await page.click('.mo-banner__close'); else await page.waitFor('!document.querySelector("#overlay .mo-banner")', 3000);
  await play(page, 8, 16); await reveal(page);
  await page.eval(() => { CM.match.decks.White.push('race'); return true; });
  await play(page, 62, 45);
  await page.waitFor(curtainOpen, 3000);
  ok(await page.eval('CM.match.hands.White.includes("race") && CM.match.lastMove.roll?.woke === null && !!document.querySelector("#dialog .mo-die")'), 'drawing the next dormant world resumes the die, even on a miss');
  await reveal(page);

  // ---- duel: both hands hold cards; the first pick never reaches the second chooser; no hand face is
  // ever visible while the duel or the duel -> curtain swap is up; cover events in order.
  await duelSetup(page);
  await play(page, 35, 28);
  await page.waitFor(dialogOpen('mo-duel'), 2000);
  await page.waitFor('window.__covers.includes("duel:true")', 2000);
  await page.eval(exposeStart);
  const chooseView = () => page.eval('document.querySelector(".mo-gestures").outerHTML');
  const before = await chooseView();
  ok(await page.eval('!document.querySelector(".mo-view--choose").hidden && /White, choose/.test(document.querySelector(".mo-view--choose").textContent)'), 'White chooses first');
  if (!o.reduced) await shot('duel');
  await tap(page, '.mo-gesture[data-g="0"]');
  ok(await page.eval('CM.match.fight.chooser === "Black" && !document.querySelector(".mo-view--pass").hidden && document.querySelector(".mo-view--choose").hidden'), 'sealed: pass screen shown');
  await page.click('.mo-view--pass .btn--primary'); // same-spot double tap within 300 ms
  ok(await page.eval('!document.querySelector(".mo-view--pass").hidden'), 'tap within 300 ms of a view change is ignored');
  const sealed = await page.eval(() => ({picks: [...document.querySelectorAll('.mo-pick')].map(p => p.textContent).join(''), pressed: document.querySelectorAll('#dialog [aria-pressed="true"], #dialog .is-picked').length, focusG: !!document.activeElement.closest('.mo-gesture'), text: document.querySelector('.mo-view--pass').textContent + document.querySelector('.fl-stage').textContent}));
  ok(sealed.picks === '' && sealed.pressed === 0 && !sealed.focusG && !/Strike/.test(sealed.text), 'sealed screen exposes nothing: ' + JSON.stringify(sealed));
  ok(await chooseView() === before, 'choice view carries no trace of the first pick');
  ok(/Choice sealed/.test(sealed.text) && /Pass to Black/.test(sealed.text), 'sealed copy');
  if (!o.reduced) await shot('duel-pass');
  await page.wait(320);
  await page.eval('document.querySelector(".mo-view--pass .btn--primary").focus()');
  await page.key('Enter');
  await page.wait(330);
  await page.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', autoRepeat: true});
  await page.send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
  ok(await page.eval('CM.match.fight && CM.match.fight.chooser === "Black" && !document.querySelector(".mo-view--choose").hidden'), 'held Enter (repeat) does not pick for the defender');
  ok(await page.eval('/Black, choose/.test(document.querySelector(".mo-view--choose").textContent)') && await chooseView() === before, 'Black chooses on a clean view');
  await page.click('.mo-gesture[data-g="2"]');
  await page.waitFor('!document.querySelector(".mo-view--result").hidden', 4000);
  const round = await page.eval(() => ({picks: [...document.querySelectorAll('.mo-pick')].map(p => p.textContent), hp: [...document.querySelectorAll('.mo-hp__num')].map(n => n.textContent), line: document.querySelector('.mo-result__line').textContent}));
  ok(round.picks.join() === 'Strike,Special' && round.hp.join() === '3 / 7,5 / 7' && /Special beats Strike/.test(round.line), 'round acted out, bars from the event: ' + JSON.stringify(round));
  await shot('duel-round');
  await tap(page, '.mo-view--result .btn--primary');
  await tap(page, '.mo-gesture[data-g="0"]');
  await tap(page, '.mo-view--pass .btn--primary');
  await tap(page, '.mo-gesture[data-g="2"]');
  await page.waitFor('!document.querySelector(".mo-view--result").hidden && /holds/.test(document.querySelector(".mo-result__line").textContent)', 4000);
  ok(true, 'duel result shown');
  const early = await page.eval('({phase: CM.match.phase, disabled: document.querySelector(".mo-view--result .btn--primary").disabled, text: document.querySelector(".mo-view--result .btn--primary").textContent})');
  if (early.phase === 'resolving') {
    ok(early.disabled && early.text === 'Resolving\u2026', 'Continue disabled while the move settles: ' + JSON.stringify(early));
    await page.click('.mo-view--result .btn--primary');
    ok(await page.eval(dialogOpen('mo-duel')), 'duel layer stays up while resolving');
  } else notes.push('handoff arrived before the result was read (' + early.phase + ')');
  await page.waitFor('CM.match.phase === "handoff" && !document.querySelector(".mo-view--result .btn--primary").disabled', 3000);
  ok(await page.eval(dialogOpen('mo-duel')), 'duel still up after handoff until Continue');
  await page.wait(330);
  const flipBefore = await page.eval('document.querySelector(".board").classList.contains("is-flipped")');
  await page.click('.mo-view--result .btn--primary'); // fast Continue
  await page.waitFor('!document.querySelector("dialog[open].mo-duel")', 1500);
  const beat = await page.eval(() => ({curtain: !!document.querySelector('dialog[open].mo-curtain'), flipped: document.querySelector('.board').classList.contains('is-flipped'), phase: CM.match.phase}));
  ok(!beat.curtain && beat.flipped === flipBefore && beat.phase === 'handoff', 'after Continue the board shows the result in the mover\'s view before the curtain: ' + JSON.stringify(beat));
  await page.waitFor(curtainOpen, 3000);
  await page.wait(800);
  const expo = await page.eval(exposeStop);
  ok(expo.frames > 10 && expo.exposed === 0, 'no visible hand face during duel, the result beat and the curtain: ' + JSON.stringify(expo));
  const leaks = await page.eval(privacyLeaks);
  ok(leaks.length === 0, 'privacy on the curtain after a duel: ' + leaks.join(', '));
  await reveal(page);
  await page.wait(500);
  const covers = await page.eval('window.__covers.slice(window.__covers.lastIndexOf("duel:true"))');
  ok(covers.join() === 'duel:true,duel:false,curtain:true,curtain:false', 'cover events in order: ' + covers.join());
  ok(await page.eval('CM.match.scores.Black === 1'), 'defended duel credited');
  ok(await boardHit(), 'board receives input after the duel');

  // ---- live fight (Pass & Play, section 6.4): hints for both seats, keys move the attacker, Escape pauses in the layer,
  // the end goes through duelEnd and Continue swaps to the curtain.
  await duelSetup(page, undefined, 'live');
  await play(page, 35, 28);
  await page.waitFor(dialogOpen('mo-duel'), 2000);
  const lv = await page.eval(() => ({live: !!document.querySelector('.mo-duel__content.is-live'), keys: [...document.querySelectorAll('.fl-keys')].map(k => k.textContent), badge: document.querySelector('.mo-hud__badge').textContent, gestures: !document.querySelector('.mo-view--choose') || document.querySelector('.mo-view--choose').hidden}));
  ok(lv.live && lv.keys.length === 2 && /strike/.test(lv.keys[0]) && /special/.test(lv.keys[1]) && lv.badge === '30sec' && lv.gestures, 'live fight: both key legends, 30 s badge, no pick buttons: ' + JSON.stringify(lv));
  await page.wait(o.reduced ? 1400 : 1600);
  const x0 = await page.eval('document.querySelector(".fl-f--a").style.transform');
  await page.eval('dispatchEvent(new KeyboardEvent("keydown", {code: "KeyD", key: "d"})); true');
  await page.wait(400);
  await page.eval('dispatchEvent(new KeyboardEvent("keyup", {code: "KeyD", key: "d"})); true');
  const x1 = await page.eval('document.querySelector(".fl-f--a").style.transform');
  ok(x0 !== x1 && /scaleX\(1\)/.test(x1), 'D walks the attacker and it faces the defender: ' + x0 + ' -> ' + x1);
  await page.key('Escape');
  const paused = await page.eval('({btn: document.querySelector(".fl-pause").textContent, open: document.getElementById("dialog").classList.contains("mo-duel"), call: document.querySelector(".fl-call").textContent})');
  ok(paused.btn === 'Resume' && paused.open && paused.call === 'Paused', 'Escape pauses inside the fight: ' + JSON.stringify(paused));
  const held = await page.eval('document.querySelector(".fl-f--a").style.transform');
  await page.eval('dispatchEvent(new KeyboardEvent("keydown", {code: "KeyD", key: "d"})); true'); await page.wait(300);
  await page.eval('dispatchEvent(new KeyboardEvent("keyup", {code: "KeyD", key: "d"})); true');
  ok(await page.eval('document.querySelector(".fl-f--a").style.transform') === held, 'paused: keys do nothing');
  await page.key('Escape');
  ok(await page.eval('document.querySelector(".fl-pause").textContent === "Pause"'), 'Escape resumes');
  ok(await page.eval(() => CM.session.duelEnd('capture won', [7, 0], 'ko')), 'fight screen end reported through duelEnd');
  await page.waitFor('!document.querySelector(".mo-view--result").hidden && /takes/.test(document.querySelector(".mo-result__line").textContent)', 2000);
  await page.waitFor('CM.match.phase === "handoff" && !document.querySelector(".mo-view--result .btn--primary").disabled', 3000);
  await tap(page, '.mo-view--result .btn--primary');
  await page.waitFor(curtainOpen, 3500);
  ok(await page.eval('CM.match.scores.White === 1 && !document.querySelector(".fl-stage")'), 'live duel credited; fight layer gone');
  await reveal(page);
  await page.eval(() => CM.session.duelMode('live'));
  // Black attacks: White still fights on the left with the left keys (user, 2026-12-12), Black on the right.
  await restart(page);
  await play(page, 52, 36); await reveal(page);
  await page.eval('(() => { const s = CM.match.s; s.mode = "duel"; s.b[19] = "P"; CM.session.select(10); CM.session.select(19); return true; })()');
  await page.waitFor(dialogOpen('mo-duel'), 2000);
  await page.wait(o.reduced ? 1400 : 1600);
  const sides = await page.eval(() => ({hud: [...document.querySelectorAll('.mo-hp__name')].map(n => n.textContent.split(' ')[0]), x: [...document.querySelectorAll('.fl-f')].map(f => new DOMMatrix(f.style.transform).m41)}));
  ok(sides.hud.join() === 'White,Black' && sides.x[0] > sides.x[1], 'Black attacks: White bar and fighter on the left, Black on the right: ' + JSON.stringify(sides));
  await page.eval('dispatchEvent(new KeyboardEvent("keydown", {code: "KeyD", key: "d"})); true'); await page.wait(400);
  await page.eval('dispatchEvent(new KeyboardEvent("keyup", {code: "KeyD", key: "d"})); true');
  const wx = await page.eval('new DOMMatrix(document.querySelectorAll(".fl-f")[1].style.transform).m41');
  ok(wx > sides.x[1], 'the left keys walk White (the defender) to the right: ' + sides.x[1] + ' -> ' + wx);
  ok(await page.eval(() => CM.session.duelEnd('defended', [7, 7], 'time')), 'mirrored fight ends through duelEnd');
  await page.waitFor('CM.match.phase === "handoff" && !document.querySelector(".mo-view--result .btn--primary").disabled', 3000);
  await tap(page, '.mo-view--result .btn--primary');
  await page.waitFor(curtainOpen, 3500);
  await reveal(page);

  // ---- promotion strip
  await restart(page, null, 'const s = CM.match.s; s.b[14] = "P"; s.b[6] = "";');
  await play(page, 14, 6);
  await page.waitFor('document.querySelector("#overlay .mo-promo")', 2000);
  await page.wait(200);
  const promo = await page.eval(() => {
    const s = document.querySelector('.mo-promo__strip').getBoundingClientRect();
    const t = window.CM.table;
    const board = t && t.boardRect ? t.boardRect() : null, sq = t && t.squareRect ? t.squareRect(6) : null;
    return {s: {l: s.left, r: s.right, t: s.top, b: s.bottom}, board: board && {l: board.left, r: board.right, t: board.top, b: board.bottom}, sq: sq && {l: sq.left, t: sq.top, w: sq.width}, vw: innerWidth, focus: document.activeElement.dataset.piece};
  });
  if (promo.board && promo.sq) {
    const b = promo.board, s = promo.s;
    ok(s.l >= b.l - 1 && s.r <= b.r + 1 && s.t >= b.t - 1 && s.b <= b.b + 1, 'promotion strip inside the board: ' + JSON.stringify(promo));
    ok(Math.abs(s.l - promo.sq.l) < 1.5, 'strip anchored to the promotion square');
  } else {
    ok(Math.abs((promo.s.l + promo.s.r) / 2 - promo.vw / 2) < 2, 'no CM.table: strip centred');
    if (!notes.includes('CM.table missing')) notes.push('CM.table missing');
  }
  ok(promo.focus === 'q', 'queen focused first');
  ok(await page.eval('getComputedStyle(document.querySelector(".mo-promo__scrim")).backgroundColor') === 'rgba(11, 32, 25, 0.55)', 'promotion scrim is the felt veil');
  await page.key('ArrowDown');
  ok(await page.eval('document.activeElement.dataset.piece') === 'n', 'arrow keys move between pieces');
  await shot('promotion');
  await page.key('Escape');
  await page.wait(80);
  ok(await page.eval('CM.match.phase === "play" && CM.match.selected === 14 && !document.querySelector(".mo-promo")'), 'Escape cancels and keeps the selection');
  await page.eval('CM.session.select(6)');
  await page.waitFor('document.querySelector(".mo-promo")', 2000);
  await page.key('ArrowDown'); await page.key('Enter');
  await page.waitFor('CM.match.s.b[6] === "N"', 2000);
  ok(await page.eval('!document.querySelector(".mo-promo")'), 'underpromotion by keyboard closes the strip');
  await reveal(page, 'key');

  // ---- pause menu → resign (confirm) → game over → rematch; then game over → title
  await page.eval('CM.moments.pause(); true');
  await page.waitFor(dialogOpen('mo-menu-dialog'), 2000);
  await page.wait(400);
  ok(await page.eval('document.activeElement.textContent === "Resume"'), 'menu focuses Resume');
  ok(await page.eval('(() => { const b = [...document.querySelectorAll("#dialog button")].find(x => x.textContent === "Resign"); return b.classList.contains("btn--quiet") && !b.classList.contains("btn--danger") && getComputedStyle(b).color === "rgb(224, 90, 74)"; })()'), 'Resign is a quiet button with coral text');
  ok(await page.eval('(() => { const r = document.getElementById("dialog").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && document.getElementById("dialog").scrollHeight <= document.getElementById("dialog").clientHeight + 1; })()'), 'menu fits without scrolling');
  await shot('menu');
  await page.eval('[...document.querySelectorAll("#dialog button")].find(b => b.textContent === "Resign").click()');
  await page.waitFor('document.getElementById("dialog").open && /Resign this game/.test(document.getElementById("dialog").textContent)', 2000);
  ok(await page.eval('CM.match.phase === "play"'), 'resign needs confirmation');
  await page.wait(300);
  await page.click('#dialog .btn--danger');
  await page.waitFor(dialogOpen('mo-over-dialog') + ' && document.getElementById("dialog").classList.contains("is-in")', 3000);
  await page.wait(450);
  const over = await page.eval('document.getElementById("dialog").textContent');
  ok(/White wins/.test(over) && /By resignation/.test(over) && /Black/.test(over), 'game over headline: ' + over.slice(0, 80));
  ok(await page.eval('document.querySelectorAll("#dialog .mo-score").length === 2'), 'both scores shown');
  ok(await page.eval('getComputedStyle(document.getElementById("dialog"), "::backdrop").backgroundColor') === 'rgba(11, 32, 25, 0.55)', 'game over uses the light felt backdrop');
  ok(await page.eval('(() => { const d = document.getElementById("dialog"), r = d.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && d.scrollHeight <= d.clientHeight + 1; })()'), 'game over fits without scrolling');
  ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), 'no horizontal overflow');
  await shot('over');
  await page.key('Escape'); await page.wait(200);
  ok(await page.eval(dialogOpen('mo-over-dialog')), 'game over is not dismissible');
  await page.click('#dialog .btn--primary');
  await page.waitFor('CM.match.phase === "play" && !document.getElementById("dialog").open', 3000);
  ok(await page.eval('CM.match.s.b[52] === "P" && CM.shell.current() === "table"'), 'rematch resets the board');
  await page.eval('CM.session.resign(); true');
  await page.waitFor(dialogOpen('mo-over-dialog'), 3000);
  await page.wait(400);
  await page.eval('[...document.querySelectorAll("#dialog button")].find(b => b.textContent === "Title").click()');
  await page.waitFor('CM.shell.current() === "title" && CM.match.phase === "idle"', 3000);
  ok(true, 'game over → Title');

  // ---- how to play
  await page.waitFor('!document.getElementById("dialog").open', 2000);
  await page.eval('CM.moments.howToPlay(); true');
  await page.waitFor(dialogOpen('mo-howto-dialog'), 2000);
  ok(await page.eval('document.querySelectorAll("#dialog .mo-howto__step").length === 4'), 'how to play has four sections (Trial by Combat added)');
  await page.wait(400);
  if (tag === '1440x900' || tag === '390x844') await shot('howto');
  await page.key('Escape');
  await page.waitFor('!document.getElementById("dialog").open', 2000);
  ok(true, 'how to play closes with Escape');

  const errs = page.errors(), all = [...errs.exceptions, ...errs.console, ...errs.log, ...errs.failed];
  ok(all.length === 0, 'page errors: ' + all.join('\n'));
}

// Cards v2 stage 3 copy: every new effect line, and the privacy of a hidden snare in Pass & Play.
async function statusCopy() {
  await cdp.run(URL_, {width: 1280, height: 800}, async page => {
    await toTable(page);
    const T = e => page.eval(ev => CM.moments.effectText(ev), e);
    const eq = async (e, want, msg) => { const got = await T(e); ok(got === want, `${msg}: "${got}"`); };
    await eq({kind: 'spring', seat: 'White', at: 40, piece: 'n', result: 'sprung', by: 'Black'}, 'Snare on a3: the knight is gone', 'sprung snare line');
    await eq({kind: 'spring', seat: 'White', at: 40, piece: 'K', result: 'cleared', by: 'Black'}, 'The king cleared a snare on a3', 'cleared snare line');
    await eq({kind: 'spring', seat: 'White', at: 40, piece: 'R', result: 'held', by: 'Black'}, 'Your snare on a3 held', 'held snare line');
    await eq({kind: 'die', seat: 'White', at: 35, piece: 'p'}, 'Plague: the pawn on d4 died', 'plague death line');
    await eq({kind: 'convert', seat: 'White', at: 28, piece: 'N'}, 'Love Potion: the knight on e5 joins White', 'Love Potion convert line');
    await eq({kind: 'convert', seat: 'Black', at: 28, piece: 'n'}, 'Love Potion: the knight on e5 joins Black', 'Love Potion convert line, Black');
    await eq({kind: 'defect', seat: 'White', at: [3, 11, 19]}, 'Love Potion: the queen defects with 2 followers', 'defect line');
    await eq({kind: 'defect', seat: 'White', at: [3, 11]}, 'Love Potion: the queen defects with 1 follower', 'defect line, one follower');
    await eq({kind: 'grow', seat: 'White', at: 18, piece: 'R'}, 'Ugly Duckling: the pawn on c6 grew into a rook', 'grow line');
    await eq({kind: 'fuse', seat: 'White', at: 45, lost: [57, 58]}, 'Here Be Dragons: the knight on f3 becomes a Dragon; the knight on b1 and the bishop on c1 leave', 'fuse line');
    await eq({kind: 'burn', seat: 'White', at: 20, piece: 'p'}, 'The Dragon burns the pawn on e6', 'burn line');
    await eq({kind: 'shot', seat: 'White', at: 36, piece: 'n'}, 'Blunderbuss: the king shoots the knight on e4', 'Blunderbuss shot line');
    await eq({kind: 'scorch', seat: 'Black', at: 28, n: 1}, 'Fireball: the Dragon on e5 is scorched (1 of 2)', 'scorch line, one mark');
    await eq({kind: 'scorch', seat: 'Black', at: 28, n: 2}, 'Fireball: the Dragon on e5 is scorched (2 of 2): any piece can capture it now', 'scorch line, two marks');
    await eq({kind: 'trade', a: 12, b: 55}, 'Changeling: e7 and h2 traded places', 'Changeling line unchanged');
    await eq({kind: 'trap', seat: 'White', at: 40}, '', 'Pass & Play: the snare line is empty (the other seat reads the curtain)');
    ok(await page.eval(() => { CM.match.seat = 'White'; const t = CM.moments.effectText({kind: 'trap', seat: 'White', at: 40}); CM.match.seat = null; return t === 'Snare: hidden on a3'; }), 'online, the owner is told "Snare: hidden on a3"');
    // A real Snare in Pass & Play: the curtain for the other seat never names the square.
    await page.eval(() => { CM.match.hands.White = ['snare']; CM.bus.emit('reveal', {seat: 'White', newest: null}); return CM.session.arm(0); });
    await play(page, 52, 36);
    await page.waitFor('CM.match.phase === "place" && CM.match.placing.kind === "snare" && CM.match.placing.squares.includes(40)', 2000);
    await page.eval(() => CM.session.place(40));
    await page.waitFor(curtainOpen, 4000);
    ok(await page.eval('CM.match.s.status.some(t => t.kind === "trap" && t.at === 40 && t.seat === "White")'), 'the snare was hidden on a3 (engine)');
    const txt = await page.eval('document.getElementById("dialog").textContent');
    ok(!/a3/.test(txt) && !/snare/i.test(txt.replace(/with Snare/, '')), 'the other seat\'s curtain never names the snare square: ' + txt.replace(/\s+/g, ' ').trim());
    await reveal(page);
    const errs = page.errors(), all = [...errs.exceptions, ...errs.console, ...errs.log, ...errs.failed];
    ok(all.length === 0, 'status copy page errors: ' + all.join('\n'));
  });
}

async function reducedRun() {
  await cdp.run(URL_, {width: 1280, height: 800, reducedMotion: true}, async page => {
    await toTable(page);
    await play(page, 52, 36);
    await page.waitFor(curtainOpen, 3000);
    const seen = new Set();
    for (let i = 0; i < 6; i++) { (await page.eval(transformAnimations)).forEach(a => seen.add(a)); await page.wait(60); }
    ok(seen.size === 0, 'reduced motion: no transform animations during the curtain: ' + [...seen].join(', '));
    ok((await page.eval(privacyLeaks)).length === 0, 'reduced motion: privacy');
    await reveal(page, 'key');
    await restart(page, 0, 'CM.match.decks.White.push("duel")');
    await play(page, 12 + 40, 36);
    await page.waitFor(curtainOpen, 3000);
    (await page.eval(transformAnimations)).forEach(a => seen.add(a));
    ok(seen.size === 0 && await page.eval('document.querySelector("#dialog .mo-die").dataset.value === "1"'), 'reduced motion: static die, no tumble: ' + [...seen].join(', '));
    await reveal(page);
    await duelSetup(page);
    await play(page, 35, 28);
    await page.waitFor(dialogOpen('mo-duel'), 2000);
    await page.waitFor('window.__covers.includes("duel:true")', 2000);
    await page.eval(exposeStart);
    for (let r = 0; r < 2; r++) {
      if (r) await tap(page, '.mo-view--result .btn--primary');
      await tap(page, '.mo-gesture[data-g="2"]'); await tap(page, '.mo-view--pass .btn--primary'); await tap(page, '.mo-gesture[data-g="2"]');
      (await page.eval(transformAnimations)).forEach(a => seen.add(a));
    }
    ok(seen.size === 0, 'reduced motion: duel without transform animations: ' + [...seen].join(', '));
    await page.waitFor('!document.querySelector(".mo-view--result .btn--primary").disabled', 3000);
    await tap(page, '.mo-view--result .btn--primary');
    await page.waitFor(curtainOpen, 3500);
    const expo = await page.eval(exposeStop);
    ok(expo.exposed === 0, 'reduced motion: no visible hand face across the duel: ' + JSON.stringify(expo));
    await reveal(page);
    ok(await page.eval('CM.match.s.turn === "Black"'), 'reduced motion: duel flow completes');
    // reduced-motion world banner: static, clicks pass outside its button, closes on handoff
    await restart(page, 0, 'CM.match.decks.White.push("duel")');
    await play(page, 52, 36); await reveal(page);
    await play(page, 12, 28); await reveal(page);
    ok(await page.eval(() => CM.session.arm(CM.match.hands.White.indexOf('duel'))), 'reduced motion: awake Chaos card armed');
    await page.eval('window.__bannerSeen = false; const mo = new MutationObserver(() => { if (document.querySelector(".mo-banner.is-static")) { window.__bannerSeen = true; const band = document.querySelector(".mo-banner__band").getBoundingClientRect(), btn = document.querySelector(".mo-banner__close").getBoundingClientRect(); const a = document.elementFromPoint(band.left + 30, band.top + band.height / 2), b = document.elementFromPoint(btn.left + btn.width / 2, btn.top + btn.height / 2); window.__bannerHits = {through: !!a && !a.closest(".mo-banner"), button: !!b && !!b.closest(".mo-banner__close")}; mo.disconnect(); } }); mo.observe(document.getElementById("overlay"), {childList: true, subtree: true}); true');
    await play(page, 51, 35);
    await page.waitFor('window.__bannerSeen', 2000);
    const hits = await page.eval('window.__bannerHits');
    ok(hits.through && hits.button, 'reduced motion: banner lets clicks through outside its Dismiss button: ' + JSON.stringify(hits));
    await page.waitFor(curtainOpen, 3000);
    ok(await page.eval('!document.querySelector("#overlay .mo-banner")'), 'reduced motion: static banner closes on handoff');
    await reveal(page);
    const errs = page.errors(), all = [...errs.exceptions, ...errs.console, ...errs.log, ...errs.failed];
    ok(all.length === 0, 'reduced page errors: ' + all.join('\n'));
  });
}

(async () => {
  await cdp.run(URL_, {width: 1440, height: 900}, page => suite(page, '1440x900', {}));
  await cdp.run(URL_, {width: 844, height: 390, mobile: true, touch: true}, page => suite(page, '844x390', {}));
  await cdp.run(URL_, {width: 1366, height: 768}, page => suite(page, '1366x768', {}));
  await cdp.run(URL_, {width: 390, height: 844, mobile: true, touch: true}, page => suite(page, '390x844', {}));
  await statusCopy();
  await reducedRun();
  console.log(`PASS moments ${passed} checks${notes.length ? ' (notes: ' + notes.join('; ') + ')' : ''}. Screenshots: ${SHOTS}`);
})().catch(e => { console.error('FAIL moments after ' + passed + ' checks: ' + e.message); process.exit(1); });
