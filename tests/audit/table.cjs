'use strict';
// Table audit (writer B). Layout at five sizes, board centring, clock visibility, side-column
// alignment, node churn during select / move / capture, hover on movable vs non-movable pieces,
// keyboard move e2\u2192e4, Escape (deselect, cancel drag), drag move, rAF pacing during a move,
// orientation flip only while the moments layer reports `cover {covered:true}` (or, if it never
// does, on reveal while the curtain is still open), reduced motion. Fails on any page error.
// Screenshots: %TEMP%\opencode\v3\table-*.png. Usage: node tests/audit/table.cjs
const path = require('node:path'), os = require('node:os'), {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const url = pathToFileURL(path.join(__dirname, '..', '..', 'index.html')).href;
const shots = process.env.CHAOSMATE_TABLE_SHOTS || path.join(process.env.TEMP || os.tmpdir(), 'opencode', 'v3');
let passed = 0;
const notes = [];
function ok(cond, msg) { if (!cond) throw new Error(msg); passed++; }
const problems = page => { const e = page.errors(); return [...e.exceptions, ...e.console, ...e.log, ...e.failed]; };
const clean = (page, tag) => { const p = problems(page); ok(p.length === 0, `${tag}: page errors: ${p.join(' | ')}`); };

async function toTable(page) {
  await page.waitFor('CM.shell.current() === "title"', 5000);
  await page.eval(() => {
    // Record cover events and the cover state at the moment the board flips.
    window.__cover = undefined; window.__flips = [];
    CM.bus.on('cover', d => { window.__cover = !!(d && d.covered); });
    for (const n of ['start', 'handoff', 'reveal']) CM.bus.on(n, () => { window.__last = n; });
    CM.session.start(); return CM.shell.go('table');
  });
  await page.waitFor('CM.shell.current() === "table" && !document.documentElement.classList.contains("is-transitioning") && CM.match.phase === "play"', 5000);
  await page.eval(() => {
    const board = document.querySelector('[data-board]');
    let was = board.classList.contains('is-flipped');
    new MutationObserver(() => {
      const now = board.classList.contains('is-flipped');
      if (now === was) return;
      was = now;
      if (window.__last !== 'start') window.__flips.push({cover: window.__cover, dialog: document.getElementById('dialog').open, phase: CM.match.phase, after: window.__last});
    }).observe(board, {attributes: true, attributeFilter: ['class']});
  });
  await page.wait(250);
}
// Every flip during a match happened while covered: after `cover {covered:true}`, or, if the moments
// layer never sent a cover event, while the curtain dialog was still open.
async function flipsCovered(page, tag) {
  const all = await page.eval('window.__flips'), flips = all;
  const bad = all.filter(f => !(f.cover === true || (f.cover === undefined && f.dialog)));
  ok(bad.length === 0, `${tag}: board flipped while uncovered ${JSON.stringify(bad)}`);
  return flips;
}
// Wait until nothing covers the board (the moments layer may still be leaving after reveal).
async function boardFree(page) {
  await page.waitFor(`(() => { const b = document.querySelector('[data-board]').getBoundingClientRect();
    return [[.5, .5], [.06, .06], [.94, .06], [.06, .94], [.94, .94]].every(([x, y]) => { const e = document.elementFromPoint(b.left + b.width * x, b.top + b.height * y); return !!e && !!e.closest('[data-board]'); }); })()`, 3000);
}
async function passTurn(page) {
  await page.waitFor('CM.match.phase === "handoff"', 3000);
  await page.waitFor('document.getElementById("dialog").open', 3000);
  await page.waitFor('window.__cover === true', 2500).catch(() => notes.push('no cover {covered:true} within 2.5 s of the handoff'));
  await page.eval(() => CM.session.reveal());
  await page.waitFor('CM.match.phase === "play"', 2000);
  await boardFree(page);
}
async function move(page, from, to) {
  await page.click(`[data-sq="${from}"]`);
  ok(await page.eval(`CM.match.selected === ${from}`), `selected ${from}`);
  await page.click(`[data-sq="${to}"]`);
}

async function layout(w, h, mobile, shot) {
  await cdp.run(url, {width: w, height: h, mobile, touch: mobile}, async page => {
    await toTable(page);
    const m = await page.eval(() => {
      const R = s => { const e = document.querySelector(s); return e && getComputedStyle(e).display !== 'none' ? e.getBoundingClientRect() : null; };
      const r = R('[data-board]');
      const inView = b => b.left >= -0.5 && b.top >= -0.5 && b.right <= innerWidth + 0.5 && b.bottom <= innerHeight + 0.5 && b.width > 0;
      const clocks = [...document.querySelectorAll('.bar__clock')].map(c => {
        const b = c.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return {inView: inView(b), onTop: !!hit && (c.contains(hit) || hit === c)};
      });
      const top = R('.bar--top'), bottom = R('.bar--bottom'), left = R('.tbl__left'), right = R('.tbl__right');
      const hand = R('[data-hand-slot]'), moves = R('.tbl__moves'), obj = R('.tbl__obj');
      const inBar = (s, b) => { const e = document.querySelector(s); return !!e && !!e.closest(b) && getComputedStyle(e).display !== 'none'; };
      const dashed = [...document.querySelectorAll('.tbl, .tbl *')].some(e => getComputedStyle(e).borderStyle.includes('dashed') ||
        getComputedStyle(e, '::before').borderStyle.includes('dashed') || getComputedStyle(e, '::after').borderStyle.includes('dashed'));
      return {
        kind: CM.shell.viewport(), sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight,
        board: {w: r.width, h: r.height, cx: r.left + r.width / 2, left: r.left, right: r.right, inView: inView(r)}, cx: innerWidth / 2,
        clocks, squares: document.querySelectorAll('#screen [data-sq]').length, dashed,
        resign: !!document.querySelector('.tbl__resign'),
        playedShown: getComputedStyle(document.querySelector('.tbl__played')).visibility === 'visible',
        cols: left && right && getComputedStyle(document.querySelector('.tbl__left')).display !== 'contents' ? {
          lw: left.width, rw: right.width, lt: left.top, rt: right.top, lb: left.bottom, rb: right.bottom,
          barTop: top.top, barBottom: bottom.bottom, movesH: moves.height, objMid: obj.top + obj.height / 2, boardMid: r.top + r.height / 2,
          handInTop: inBar('[data-stack="hand"]', '.bar--top'), deckInBottom: inBar('[data-stack="deck"]', '.bar--bottom')
        } : null,
        hand: hand && {gapBoard: hand.left - r.right, gapEdge: innerWidth - hand.right, h: hand.height, top: hand.top},
        bottomBar: bottom && bottom.bottom
      };
    });
    const tag = `${w}\u00d7${h}`;
    ok(m.squares === 64, `${tag}: 64 squares`);
    ok(m.sw <= w, `${tag}: no horizontal overflow (${m.sw})`);
    ok(m.sh <= h, `${tag}: no vertical scroll (${m.sh})`);
    ok(Math.abs(m.board.w - m.board.h) < 1 && m.board.w >= 280, `${tag}: board square (${m.board.w}\u00d7${m.board.h})`);
    ok(m.board.inView, `${tag}: board fully visible`);
    if (m.kind !== 'portrait') ok(Math.abs(m.board.cx - m.cx) <= 8, `${tag}: board centred (${(m.board.cx - m.cx).toFixed(1)} px)`);
    ok(m.clocks.length === 2 && m.clocks.every(c => c.inView), `${tag}: both clocks in view`);
    ok(m.clocks.every(c => c.onTop), `${tag}: no clock covered by another element`);
    ok(!m.dashed, `${tag}: no dashed borders`);
    ok(!m.resign, `${tag}: no table Resign button`);
    ok(!m.playedShown, `${tag}: "Last played" hidden before any card is played`);
    if (m.cols) {
      const c = m.cols;
      ok(Math.abs(c.lw - 240) < 1 && Math.abs(c.rw - 240) < 1, `${tag}: both side columns 240 px (${c.lw}/${c.rw})`);
      ok(Math.abs(c.lt - c.barTop) < 1.5 && Math.abs(c.rt - c.barTop) < 1.5, `${tag}: columns top-aligned with the opponent bar`);
      ok(Math.abs(c.lb - c.barBottom) < 1.5 && Math.abs(c.rb - c.barBottom) < 1.5, `${tag}: columns bottom-aligned with your bar`);
      ok(c.handInTop && c.deckInBottom, `${tag}: opponent card backs in the opponent bar, deck pile in your bar`);
      ok(c.movesH < 110, `${tag}: Moves panel sized to its content (${c.movesH} px)`);
      ok(Math.abs(c.objMid - c.boardMid) < 4, `${tag}: objective card centred on the board`);
    }
    if (m.kind === 'compact') ok(m.hand.gapBoard >= 12 && m.hand.gapEdge >= 8, `${tag}: hand slot 12 px from the board, 8 px from the edge (${m.hand.gapBoard}/${m.hand.gapEdge})`);
    if (m.kind === 'portrait') ok(m.hand.h >= 110 && m.hand.top >= m.bottomBar - 0.5, `${tag}: hand slot below your bar is >= 110 px (${m.hand.h})`);
    if (shot) await page.screenshot(path.join(shots, `table-${w}x${h}.png`));
    clean(page, tag);
    console.log(`ok ${tag} (${m.kind}) board ${Math.round(m.board.w)} px`);
  });
}

// Borrowed Banners and Treaty: the curtain says who moves which army and when the swap ends; the bar tag names the card;
// the board aura breathes while a loan runs, glows steady under a Treaty, and is held until reveal (never changes under the curtain).
async function swapRun() {
  await cdp.run(url, {width: 1280, height: 800}, async page => {
    await toTable(page);
    const ply = async (f, t) => {
      await page.eval((f, t) => { CM.session.select(f); CM.session.select(t); return true; }, f, t);
      await page.waitFor('CM.match.phase === "handoff" && document.getElementById("dialog").open', 3000);
      const up = await page.eval(() => { const sub = document.querySelector('.mo-curtain__sub'), b = document.querySelector('[data-board]').classList;
        return {sub: sub ? sub.textContent : '', aura: b.contains('is-loan') ? 'loan' : b.contains('is-treaty') ? 'treaty' : ''}; });
      await page.eval(() => CM.session.reveal()); await page.waitFor('CM.match.phase === "play"', 2000); await boardFree(page);
      const after = await page.eval(() => { const b = document.querySelector('[data-board]').classList;
        return {aura: b.contains('is-loan') ? 'loan' : b.contains('is-treaty') ? 'treaty' : '', tags: [...document.querySelectorAll('.bar')].map(x => (x.querySelector('[class*=army]') || {}).textContent || '').join('|')}; });
      return {...up, after};
    };
    for (const card of ['borrow', 'swap']) {
      await page.eval(c => { CM.session.start(); CM.match.hands.White = [c, 'watch']; CM.match.hands.Black = ['mask', 'slip']; CM.bus.emit('reveal', {seat: 'White', newest: null}); return true; }, card);
      await page.wait(300); await page.eval(() => CM.session.arm(0));
      const p0 = await ply(52, 36), p1 = await ply(12, 28), p2 = await ply(51, 35);
      if (card === 'borrow') {
        ok(p0.sub === 'Your move again: Borrowed Banners swapped the armies. You move the Black army for this one move; it is at the bottom of the board.', 'Banners: the curtain says the same seat moves again with the Black army');
        ok(p0.aura === '' && p0.after.aura === 'loan', 'Banners: the aura comes on at reveal, not under the curtain');
        ok(/plays Black army \u00b7 Banners/.test(p0.after.tags) && /plays White army \u00b7 Banners/.test(p0.after.tags), 'Banners: both bar tags name the army and the card');
        ok(p1.sub.startsWith('Borrowed Banners swapped the armies. You move the White army'), 'Banners: the other seat gets the White army ' + JSON.stringify([p0, p1, p2]));
        ok(p2.sub === 'Your move again: the swap is over. You move your own Black army again.' && p2.aura === 'loan' && p2.after.aura === '', 'Banners: the curtain says the swap is over; the aura fades on reveal');
        ok(p2.after.tags === '|', 'Banners: no bar tags after the loan');
      } else {
        ok(p0.sub.startsWith('Your move again: the Treaty swapped the armies. You move the Black army from now on') && p0.after.aura === 'treaty', 'Treaty: the curtain and a steady aura');
        ok(p1.sub === 'You command the White army (Treaty).' && p2.sub === 'You command the Black army (Treaty).' && p2.after.aura === 'treaty', 'Treaty: a short reminder each handoff, the aura stays');
      }
    }
    // Trial by Combat: the Dragon art faces right, so its fighter is not mirrored; both fighters face each other.
    await page.eval(() => { CM.session.start(); const M = CM.match, b = Array(64).fill(''); b[63] = 'K'; b[0] = 'k'; b[35] = 'N'; b[29] = 'd';
      M.s = {...M.s, b, turn: 'White', ep: -1, rights: '', mode: 'duel'}; M.phase = 'play'; M.held = M.selected = -1; CM.bus.emit('reveal', {seat: 'White', newest: null}); return true; });
    await page.wait(300); await page.eval(() => { CM.session.select(35); CM.session.select(29); return true; });
    await page.waitFor('document.querySelectorAll(".fl-f .chessman").length === 2', 4000);
    const face = await page.eval(() => [...document.querySelectorAll('.fl-f')].map(f => { const flip = el => getComputedStyle(el).transform.startsWith('matrix(-1'); // art faces left unless is-faces-right
      return (f.querySelector('.is-faces-right') ? 1 : 0) ^ flip(f) ^ flip(f.querySelector('.chessman')) ? 'right' : 'left'; }));
    ok(face.join() === 'right,left', 'duel: knight and Dragon face each other ' + face.join());
    await page.eval(() => { CM.session.start(); return true; });
    ok(!(await page.errors()).exceptions.length, 'swap cues: no exceptions');
  });
}
async function interaction() {
  await cdp.run(url, {width: 1440, height: 900}, async page => {
    await toTable(page);
    // Hover: movable piece lifts, non-movable does not; the square's box never changes.
    const hov = async sq => {
      const c = await page.center(`[data-sq="${sq}"]`);
      const before = await page.eval(s => JSON.stringify(document.querySelector(`[data-sq="${s}"]`).getBoundingClientRect()), sq);
      await page.mouse(c.x, c.y, 'move'); await page.mouse(c.x + 1, c.y, 'move'); await page.wait(200);
      return page.eval((s, b0) => {
        const sqEl = document.querySelector(`[data-sq="${s}"]`);
        return {lifted: document.querySelectorAll('.pc.is-hover').length, cursor: getComputedStyle(sqEl).cursor, same: JSON.stringify(sqEl.getBoundingClientRect()) === b0};
      }, sq, before);
    };
    const mv = await hov(51), still = await hov(0);
    ok(mv.lifted === 1 && mv.cursor === 'pointer' && mv.same, 'hover on movable d2 lifts the piece, pointer cursor');
    ok(still.lifted === 0 && still.cursor === 'default' && still.same, 'hover on non-movable a8: no lift, default cursor');
    await page.screenshot(path.join(shots, 'table-hover-1440x900.png'));

    // Escape deselects.
    await page.click('[data-sq="51"]');
    ok(await page.eval('CM.match.selected === 51'), 'click selects d2');
    await page.key('Escape');
    ok(await page.eval('CM.match.selected === -1'), 'Escape deselects');

    // Select + non-capture move: no square or piece nodes removed; frames stay under 50 ms.
    await page.eval('window.__sq52 = document.querySelector("[data-sq=\'52\']")');
    await page.mutations.start(['.sq', '.pc']);
    await page.click('[data-sq="52"]');
    await page.wait(200);
    await page.screenshot(path.join(shots, 'table-selected-1440x900.png'));
    const jank = await page.jank(async () => { await page.click('[data-sq="36"]'); await page.wait(600); });
    console.log(`  move: worst main-thread work ${jank.worstWork} ms, rAF max ${jank.rafMax} ms (info) over ${jank.frames} frames`);
    const counts = await page.mutations.stop();
    ok(counts['.sq'] === 0 && counts['.pc'] === 0, `select + move removed no nodes (${JSON.stringify(counts)})`);
    ok(jank.worstWork < 50, `main-thread work per frame < 50 ms during the move (worst ${jank.worstWork}; ${JSON.stringify(jank.entries)})`);
    ok(await page.eval('document.querySelectorAll(".pc").length === 32'), '32 pieces after the move');
    await page.waitFor('CM.match.phase === "handoff"', 1000);
    await page.waitFor('window.__cover === true', 2500).catch(() => notes.push('moments sent no cover {covered:true}; flip falls back to reveal'));
    await page.eval(() => CM.session.reveal());
    await page.waitFor('CM.match.phase === "play"', 2000);
    const flip = await page.eval(() => {
      const b = document.querySelector('[data-board]').getBoundingClientRect(), e2 = document.querySelector('[data-sq="52"]').getBoundingClientRect();
      return {flipped: document.querySelector('[data-board]').classList.contains('is-flipped'), e2Top: e2.top < b.top + b.height / 2, same: window.__sq52 === document.querySelector('[data-sq="52"]')};
    });
    ok(flip.flipped && flip.e2Top && flip.same, 'board flipped for Black, squares kept identity');
    ok((await flipsCovered(page, 'first handoff')).length === 1, 'exactly one flip, while covered');
    await boardFree(page);
    await page.wait(500);
    await page.screenshot(path.join(shots, 'table-black-1440x900.png'));
    // 1\u2026d5 then 2.exd5: one piece removed.
    await move(page, 11, 27); await passTurn(page);
    await page.mutations.start(['.sq', '.pc']);
    await move(page, 36, 27);
    await page.wait(500);
    const cap = await page.mutations.stop();
    ok(cap['.pc'] === 1 && cap['.sq'] === 0, `capture removed exactly one piece (${JSON.stringify(cap)})`);
    ok(await page.eval('document.querySelectorAll(".pc").length === 31'), '31 pieces after exd5');
    ok(await page.eval('[...document.querySelectorAll("[data-pts]")].some(e => e.textContent === "+1")'), 'capture points shown');
    await passTurn(page);
    await page.wait(1200); // let the hand rise-in and flips finish before the screenshot
    ok(await page.eval('document.getAnimations().filter(a => a.playState === "running" && a.effect && a.effect.getComputedTiming().iterations !== Infinity).length === 0'), 'midgame: all animations settled');
    await page.screenshot(path.join(shots, 'table-midgame-1440x900.png'));
    await flipsCovered(page, 'midgame');

    // Drag then Escape cancels it: piece back home, nothing moved.
    const a0 = await page.center('[data-sq="12"]');
    await page.mouse(a0.x, a0.y, 'move'); await page.mouse(a0.x, a0.y, 'down');
    await page.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: a0.x + 20, y: a0.y + 30, button: 'left', buttons: 1});
    ok(await page.eval('!!document.querySelector(".pc.is-drag")'), 'drag started');
    await page.key('Escape');
    await page.mouse(a0.x + 20, a0.y + 30, 'up');
    await page.wait(200);
    ok(await page.eval('!document.querySelector(".pc.is-drag") && CM.match.phase === "play" && CM.match.s.b[12] === "p" && !document.querySelector(".pc[style*=translate]")'), 'Escape cancels the drag');

    // Keyboard: rematch, then a1 \u2192 e2 by arrows, Enter, Up Up, Enter.
    await page.eval(() => CM.session.start());
    await page.wait(200);
    ok(await page.eval('document.querySelectorAll(".pc").length === 32 && !document.querySelector("[data-board]").classList.contains("is-flipped")'), 'rematch resets the board');
    ok(await page.eval('getComputedStyle(document.querySelector(".tbl__played")).visibility === "hidden"'), 'rematch hides Last played');
    await page.eval('document.querySelector(".sq[tabindex=\'0\']").focus()');
    ok(await page.eval('document.activeElement.dataset.sq') === '56', 'roving focus starts on a1');
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowUp']) await page.key(k);
    ok(await page.eval('document.activeElement.dataset.sq') === '52', 'arrows reach e2');
    await page.key('Enter');
    ok(await page.eval('CM.match.selected === 52'), 'Enter selects e2');
    ok((await page.eval('document.querySelector("[data-sq=\'36\']").getAttribute("aria-label")')) === 'e4, empty, legal destination', 'aria-label on a target square');
    await page.key('ArrowUp'); await page.key('ArrowUp'); await page.key('Enter');
    ok(await page.eval('CM.match.s.b[36] === "P"'), 'keyboard move e2\u2192e4');
    await passTurn(page);
    // Drag: 1\u2026e5 by dragging the pawn.
    const a = await page.center('[data-sq="12"]'), b = await page.center('[data-sq="28"]');
    await page.mouse(a.x, a.y, 'move'); await page.mouse(a.x, a.y, 'down');
    for (let i = 1; i <= 6; i++) {
      await page.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: a.x + (b.x - a.x) * i / 6, y: a.y + (b.y - a.y) * i / 6, button: 'left', buttons: 1});
      if (i === 3) ok(await page.eval('!!document.querySelector(".pc.is-drag") && CM.match.selected === 12'), 'drag lifts the piece and selects it');
    }
    await page.mouse(b.x, b.y, 'up');
    await page.wait(50);
    ok(await page.eval('CM.match.s.b[28] === "p"'), 'drag move e7\u2192e5');
    ok(await page.eval('typeof CM.table.boardRect().width === "number" && CM.table.squareRect(28).width > 0 && CM.table.handHost() instanceof Element'), 'CM.table hooks');
    await flipsCovered(page, 'whole run');
    clean(page, 'interaction');
  });
}

async function cardRun() {
  // A card move: Last played appears for the next seat after reveal; result wording on game over.
  await cdp.run(url, {width: 1366, height: 768}, async page => {
    await toTable(page);
    await page.eval(() => { CM.match.hands.White = ['watch', 'mask']; CM.bus.emit('reveal', {seat: 'White', newest: null}); });
    await page.wait(600);
    ok(await page.eval('CM.session.arm(0)'), 'arm Pocket Watch');
    await page.eval(() => { CM.session.select(52); CM.session.select(36); });
    await passTurn(page);
    await page.wait(1000);
    ok(await page.eval('getComputedStyle(document.querySelector(".tbl__played")).visibility === "visible" && !!document.querySelector(".tbl__played .cm-card")'), 'Last played shows the played card');
    ok(await page.eval(() => {
      const rail = document.querySelector('.tbl__right');
      return rail.scrollWidth === rail.clientWidth && getComputedStyle(rail).overflowX === 'hidden';
    }), 'Last played fits the right rail without horizontal scroll');
    await page.screenshot(path.join(shots, 'table-card-1366x768.png'));
    await page.click('.tbl__moves [data-moves-open]');
    await page.waitFor('document.querySelector(".details-dialog[open]")');
    ok(await page.eval('document.querySelector(".details__moves li .detail-card").textContent === "Pocket Watch" && !document.querySelector(".details__moves").hasAttribute("data-empty")'), 'a populated history shows the played card and no empty message');
    await page.click('.details__moves .detail-card');
    await page.waitFor('document.querySelector(".cm-inspect[open]")');
    ok(await page.eval('document.querySelector("#dialog-title").textContent === "Pocket Watch"'), 'played card opens its inspector');
    await page.click('#dialog .btn--primary');
    await page.waitFor('document.querySelector(".details-dialog[open]")');
    ok(await page.eval('document.activeElement === document.querySelector(".details__moves .detail-card")'), 'Back restores the history row');
    await page.click('#dialog .btn--primary');
    await page.waitFor('!document.querySelector("#dialog[open]")');
    // Pocket Watch: Standard shows the banked 5 s as a pill for White's next turn (White's clock reads the usual
    // budget meanwhile); Classic adds it to the game clock at once, so no pill.
    const bank = await page.eval(() => ({clock: CM.match.clock, sec: CM.match.moveSec, notes: [...document.querySelectorAll('[data-bank]')].map(b => b.textContent).filter(Boolean),
      white: [...document.querySelectorAll('.bar')].find(b => b.querySelector('[data-bank]').textContent) ? [...document.querySelectorAll('.bar')].find(b => b.querySelector('[data-bank]').textContent).querySelector('[data-time]').textContent : null}));
    ok(bank.clock === 'move' ? bank.notes.join() === '+5 s next turn' && bank.white === `${Math.floor(bank.sec / 60)}:${String(bank.sec % 60).padStart(2, "0")}` : bank.notes.length === 0, 'Pocket Watch bank shown for the next turn: ' + JSON.stringify(bank));
    await page.eval(() => CM.session.resign());
    await page.wait(800);
    const txt = await page.eval('document.querySelector("[data-obj]").textContent');
    ok(/White wins/.test(txt) && !/seat wins|army\)/.test(txt), 'result wording: ' + txt.trim());
    await page.screenshot(path.join(shots, 'table-over-1366x768.png'));
    await flipsCovered(page, 'card run');
    clean(page, 'card run');
  });
}

async function reducedRun() {
  await cdp.run(url, {width: 1366, height: 768, reducedMotion: true}, async page => {
    await toTable(page);
    await page.eval(() => {
      window.__transformAnims = 0;
      const orig = Element.prototype.animate;
      Element.prototype.animate = function (k, o) {
        const list = Array.isArray(k) ? k : [k];
        if (list.some(f => f && f.transform && f.transform !== 'none') && this.closest && this.closest('.tbl')) window.__transformAnims++;
        return orig.call(this, k, o);
      };
    });
    await page.click('[data-sq="52"]');
    await page.click('[data-sq="36"]');
    ok(await page.eval('CM.match.phase === "resolving"'), 'reduced motion: still resolving right after the move');
    await page.waitFor('CM.match.phase === "handoff"', 600);
    await passTurn(page);
    ok(await page.eval('document.querySelector("[data-board]").classList.contains("is-flipped")'), 'reduced motion: flipped');
    const running = await page.eval('document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest(".tbl") && a.effect.getKeyframes().some(k => k.transform && k.transform !== "none")).length');
    ok(running === 0 && await page.eval('window.__transformAnims') === 0, 'reduced motion: no transform animations on the table');
    await page.screenshot(path.join(shots, 'table-reduced-1366x768.png'));
    await flipsCovered(page, 'reduced');
    clean(page, 'reduced');
  });
}

// Table rules (docs/design/table-rules.md): Chaos shows its world from move 1 and announces it; Unhinged keeps one
// law per piece in the law strip (wide) or pill (portrait), and the curtain names a replaced law.
async function tableRules(w, h) {
  const tag = `${w}x${h}`;
  await cdp.run(url, {width: w, height: h, mobile: w < 600}, async page => {
    await page.waitFor('CM.shell.current() === "title"', 5000);
    await page.eval(() => { localStorage.removeItem('cmDecks'); CM.decks.reload(); CM.settings.set({preset: 'Chaos', world: 'race'}); return true; });
    await toTable(page);
    await page.waitFor('document.querySelector("#overlay .mo-banner")', 3000);
    const banner = await page.eval('document.querySelector(".mo-banner").textContent');
    ok(/This game's world/.test(banner) && /Crown Run/.test(banner), `${tag}: the opening world is announced: ${banner}`);
    if (w > 600) await page.screenshot(path.join(shots, `table-chaos-banner-${tag}.png`));
    await page.waitFor('!document.querySelector("#overlay .mo-banner")', 3000);
    const obj = await page.eval('[document.querySelector("[data-obj]").textContent, document.querySelector("[data-obj]").classList.contains("is-world")]');
    ok(/World in play/.test(obj[0]) && /Crown Run/.test(obj[0]) && obj[1], `${tag}: objective shows the world from move 1: ${obj[0].trim()}`);
    ok(await page.eval('document.querySelector("[data-laws]").hidden && document.querySelector("[data-laws-pill]").hidden'), `${tag}: no law strip under Crown Run`);
    await page.eval(() => { CM.session.quit(); CM.settings.set({preset: 'Unhinged'}); return CM.shell.go('title'); });
    await toTable(page);
    const lawsUi = () => page.eval(() => { const wide = !!document.querySelector('[data-laws]').offsetParent;
      return {wide, pill: !document.querySelector('[data-laws-pill]').hidden, rows: [...document.querySelectorAll('[data-llist] .tbl__law-name')].map(n => n.textContent), pillN: document.querySelector('[data-laws-pill-n]').textContent}; });
    let ui = await lawsUi();
    ok(ui.pill && ui.rows.length === 0, `${tag}: Unhinged shows the laws, none yet: ${JSON.stringify(ui)}`);
    await page.eval(() => { CM.match.hands.White = ['mask']; return CM.session.arm(0); });
    await page.eval(() => { CM.session.select(52); CM.session.select(36); });
    await passTurn(page);
    ui = await lawsUi();
    ok(ui.rows.join() === 'Masquerade' && ui.pillN === '1 law', `${tag}: Masquerade is a law: ${JSON.stringify(ui)}`);
    await page.eval(() => { CM.match.hands.Black = ['slip']; return CM.session.arm(0); });
    await page.eval(() => { CM.session.select(12); CM.session.select(28); });
    await passTurn(page);
    ok((await lawsUi()).rows.join() === 'Masquerade', `${tag}: Silk Slippers under Masquerade plays once`);
    await page.eval(() => { CM.match.hands.White = ['mirror']; return CM.session.arm(0); });
    await page.eval(() => { CM.session.select(51); CM.session.select(35); });
    await page.waitFor('CM.match.phase === "handoff" && document.getElementById("dialog").open', 3000);
    const slip = await page.eval('document.querySelector("#dialog .mo-slip").textContent');
    ok(/Looking Glass is now a law, replacing Masquerade/.test(slip), `${tag}: curtain names the replaced law: ${slip}`);
    await page.eval(() => CM.session.reveal());
    await page.waitFor('CM.match.phase === "play"', 2000);
    ui = await lawsUi();
    ok(ui.rows.join() === 'Looking Glass' && ui.pillN === '1 law', `${tag}: Looking Glass replaced Masquerade: ${JSON.stringify(ui)}`);
    await page.screenshot(path.join(shots, `table-unhinged-${tag}.png`));
    ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), `${tag}: no overflow`);
    clean(page, `table rules ${tag}`);
  });
}

// Cards v2 stage 3: status badges, the snare's privacy in Pass & Play and the pick-phase prompts.
// Squares are engine indexes (a8 = 0, a1 = 56). White never flips here, so a piece sits at grid row/column of its index.
async function statusRun(w, h, mobile) {
  const tag = `status ${w}x${h}`;
  await cdp.run(url, {width: w, height: h, mobile, touch: mobile}, async page => {
    await toTable(page);
    const seed = () => page.eval(() => {
      const s = CM.match.s;
      CM.match.s = {...s, status: [
        {kind: 'shield', at: 52, owner: 'White', plies: 4},                     // e2: 2 turns
        {kind: 'shield', at: 51, owner: 'White', plies: 3}, {kind: 'sick', at: 51, owner: 'White', plies: 5}, // d2: two statuses
        {kind: 'sick', at: 50, owner: 'White', plies: 2},                       // c2: last turn
        {kind: 'taunt', at: 49, owner: 'White'},                                // b2: no number
        {kind: 'cygnet', at: 48, owner: 'White', n: 1},                         // a2: 1/2
        {kind: 'gun', at: 60, owner: 'White', plies: 7},                        // e1 king: 4
        {kind: 'charm', at: 59, owner: 'White', plies: 3},                      // d1 queen: 2
        {kind: 'follower', at: 57, owner: 'White'},                             // b1: ring only
        {kind: 'trap', at: 40, seat: 'White'}, {kind: 'trap', at: 16, seat: 'Black'}
      ]};
      CM.bus.emit('reveal', {seat: 'White', newest: null});
      return true;
    });
    await seed();
    await page.wait(150);
    const info = () => page.eval(() => {
      const at = i => [...document.querySelectorAll('.pc:not(.is-ghost)')].find(n => n.style.gridArea === `${(i >> 3) + 1} / ${(i % 8) + 1}`);
      const o = {};
      for (const i of [52, 51, 50, 49, 48, 60, 59, 57, 53]) {
        const n = at(i);
        o[i] = n && {chips: [...n.querySelectorAll('.st-chip')].map(c => c.textContent.trim() + (c.classList.contains('is-dying') ? '!' : '') + (c.classList.contains('l') ? 'l' : c.classList.contains('r') ? 'r' : '')),
          kinds: [...n.querySelectorAll('.st-chip')].map(c => c.dataset.st), rings: [...n.querySelectorAll('.st-ring')].map(r => r.className.replace('st-ring', '').trim() + ':' + r.dataset.st)};
      }
      const snare = i => { const m = document.querySelector(`[data-sq="${i}"] .sq__snare`); return !!m && !m.hidden && getComputedStyle(m).display !== 'none'; };
      const label = i => document.querySelector(`[data-sq="${i}"]`).getAttribute('aria-label');
      return {o, snare40: snare(40), snare16: snare(16), l52: label(52), l51: label(51), l50: label(50), l40: label(40), l16: label(16), phase: CM.match.phase};
    });
    let m = await info();
    ok(m.o[52].chips.join() === '2' && m.o[52].kinds[0] === 'shield' && m.o[52].rings.join() === ':shield', `${tag}: shield chip shows 2 turns: ${JSON.stringify(m.o[52])}`);
    ok(m.o[51].chips.length === 2 && m.o[51].rings.length === 2 && m.o[51].chips.join() === '2l,3r' && m.o[51].rings[1].startsWith('r2'), `${tag}: two statuses on one piece: two rings, two chips: ${JSON.stringify(m.o[51])}`);
    ok(m.o[50].chips.join() === '1!l'.replace('l', '') && m.o[50].rings[0].includes('is-dying'), `${tag}: plague on its last turn is urgent: ${JSON.stringify(m.o[50])}`);
    ok(m.o[49].chips.join() === '' && m.o[49].kinds.join() === 'cloak', `${tag}: Red Cloak has a chip with no number: ${JSON.stringify(m.o[49])}`);
    ok(await page.eval(() => getComputedStyle(document.querySelector('.st-chip[data-st="cloak"]')).backgroundColor === 'rgb(239, 116, 103)'), `${tag}: Red Cloak badge is red`);
    ok(m.o[48].chips.join() === '1/2', `${tag}: Ugly Duckling shows captures of 2: ${JSON.stringify(m.o[48])}`);
    ok(m.o[60].chips.join() === '4' && m.o[59].chips.join() === '2', `${tag}: Blunderbuss and charm show turns left: ${JSON.stringify([m.o[60], m.o[59]])}`);
    ok(m.o[57].chips.length === 0 && m.o[57].rings.join() === 'is-follow:follower', `${tag}: a follower is a dashed ring with no chip: ${JSON.stringify(m.o[57])}`);
    ok(m.o[53].rings.length === 0, `${tag}: an unmarked piece has no badge`);
    ok(/shielded, 2 turns/.test(m.l52) && /shielded, 2 turns/.test(m.l51) && /plague, dies in 3 turns/.test(m.l51) && /plague, dies in 1 turn$/.test(m.l50), `${tag}: the square names its statuses: ${m.l52} | ${m.l51} | ${m.l50}`);
    ok(m.snare40 && !m.snare16 && /snare/.test(m.l40) && !/snare/.test(m.l16), `${tag}: Pass & Play shows only White's snare while White's hand is up`);
    // Black's hand up: only Black's snare. The handoff (nobody's hand up) hides both.
    await page.eval(() => { CM.match.s = {...CM.match.s, turn: 'Black'}; CM.bus.emit('reveal', {seat: 'Black', newest: null}); return true; });
    await page.wait(200);
    m = await info();
    ok(!m.snare40 && m.snare16 && /snare/.test(m.l16) && !/snare/.test(m.l40), `${tag}: with Black's hand up only Black's snare shows`);
    await page.eval(() => { CM.match.phase = 'handoff'; CM.bus.emit('handoff', {}); return true; });
    await page.wait(100);
    m = await info();
    ok(!m.snare40 && !m.snare16 && !/snare/.test(m.l40 + m.l16), `${tag}: during the handoff no snare shows`);
    await page.eval(() => { CM.match.phase = 'play'; CM.match.s = {...CM.match.s, turn: 'White'}; CM.bus.emit('reveal', {seat: 'White', newest: null}); return true; });
    await page.wait(300);
    ok((await info()).snare40, `${tag}: the snare is back when White's hand is up`);
    // Statuses rebuild without churning the squares or pieces.
    await page.mutations.start(['.sq', '.pc']);
    await page.eval(() => { CM.match.s = {...CM.match.s, status: CM.match.s.status.map(t => t.kind === 'shield' && t.at === 52 ? {...t, plies: 2} : t)}; CM.bus.emit('reveal', {seat: 'White', newest: null}); return true; });
    await page.wait(150);
    const churn = await page.mutations.stop();
    ok(churn['.sq'] === 0 && churn['.pc'] === 0 && (await info()).o[52].chips.join() === '1', `${tag}: a changed count updates the chip in place ${JSON.stringify(churn)}`);
    ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), `${tag}: no overflow`);
    const shotFile = path.join(shots, `table-badges-${w}x${h}.png`);
    if (mobile) { // half scale, as the brief asks for phone shots
      const {data} = await page.send('Page.captureScreenshot', {format: 'png', clip: {x: 0, y: 0, width: w, height: h, scale: .5}});
      require('node:fs').mkdirSync(shots, {recursive: true}); require('node:fs').writeFileSync(shotFile, Buffer.from(data, 'base64'));
    } else await page.screenshot(shotFile);
    clean(page, tag);
    console.log(`ok ${tag}`);
  });
}

// The three pick phases: Drummer Boy (pawn), Snare (hidden marker) and Love Potion (occupied squares, no ghost).
async function pickKinds() {
  await cdp.run(url, {width: 1280, height: 800}, async page => {
    await toTable(page);
    const run = async (kind, squares, title, text, ghost) => {
      await page.eval((k, sq) => {
        CM.match.phase = 'place'; CM.match.placing = {from: 52, to: 36, promo: null, squares: sq, kind: k};
        CM.bus.emit('place', {from: 52, to: 36, squares: sq.slice(), kind: k}); return true;
      }, kind, squares);
      await page.wait(250);
      const c = await page.center(`[data-sq="${squares[0]}"]`);
      await page.mouse(c.x, c.y, 'move'); await page.mouse(c.x + 1, c.y, 'move'); await page.wait(100);
      const r = await page.eval(sq => ({ask: document.querySelector('[data-ask]').hidden ? '' : document.querySelector('[data-ask]').textContent.replace(/\s+/g, ' ').trim(),
        diamonds: sq.every(i => document.querySelector(`[data-sq="${i}"]`).classList.contains('is-card')),
        occupied: sq.map(i => document.querySelector(`[data-sq="${i}"]`).classList.contains('is-cap')),
        ghost: (() => { const g = document.querySelector('.pc.is-ghost'); return !g || g.hidden ? 'none' : g.querySelector('.st-snare') ? 'snare' : g.querySelector('.chessman') ? 'pawn' : 'other'; })(),
        label: document.querySelector(`[data-sq="${sq[0]}"]`).getAttribute('aria-label')}), squares);
      ok(r.ask.includes(title) && r.ask.includes(text) && /Back/.test(r.ask), `${kind}: prompt "${title}: ${text}": ${r.ask}`);
      ok(r.diamonds && r.ghost === ghost, `${kind}: gold diamonds on every pick, ghost is ${ghost} (${r.ghost})`);
      await page.screenshot(path.join(shots, `table-pick-${kind}.png`));
      await page.click('[data-ask-back]');
      ok(await page.eval('CM.match.phase === "play" && document.querySelector("[data-ask]").hidden'), `${kind}: Back returns to the board`);
      return r;
    };
    await run('place', [48, 49], 'Drummer Boy', 'Place a pawn on your second rank', 'pawn');
    const sn = await run('snare', [40, 41], 'Snare', 'Hide your snare in your half', 'snare');
    ok(/hide the snare here/.test(sn.label), 'snare: the square label says where it goes: ' + sn.label);
    const lp = await run('convert', [11, 12], 'Love Potion', 'Pick a piece to win', 'none');
    ok(lp.occupied.every(Boolean) && /win this piece/.test(lp.label), 'convert: the diamonds sit on the enemy pieces: ' + lp.label);
    const fu = await run('fuse', [58, 61], 'Here Be Dragons', 'Pick the bishop to lose', 'none');
    ok(fu.occupied.every(Boolean) && /lose this bishop/.test(fu.label), 'fuse: the diamonds sit on the bishops to lose: ' + fu.label);
    clean(page, 'pick kinds');
  });
}

async function touchPlacement(width, height, card, pick) {
  await cdp.run(url, {width, height, mobile: true, touch: true}, async page => {
    await toTable(page);
    await page.eval(card => {
      CM.fx.enable(true);
      CM.session.settle = () => true;
      const b = Array(64).fill('');
      b[4] = 'k'; b[60] = 'K'; b[52] = 'P';
      CM.match.s = {...CM.match.s, b, rights: ''};
      CM.match.hands.White = [card];
      CM.bus.emit('reveal', {seat: 'White', newest: null});
      window.movingPawn = document.querySelector('.pc[data-p="P"]');
      CM.bus.on('move', () => queueMicrotask(() => {
        window.cardCoversBoard = document.querySelector('.hand-fly')?.getAnimations()
          .some(a => a.effect.getKeyframes().some(k => k.transform));
      }));
      CM.session.arm(0);
    }, card);
    async function tapSquare(i) {
      const {x, y} = await page.center(`[data-sq="${i}"]`);
      await page.tap(x, y);
    }
    await tapSquare(52);
    await tapSquare(36);
    await page.waitFor('CM.match.phase === "place"');
    const budget = await page.eval(() => CM.match.clocks.White);
    await page.waitFor(`CM.match.phase === "place" && CM.match.clocks.White < ${budget}`);
    ok(true, card + ': the Pass & Play clock runs while choosing a square');
    await page.wait(220);
    ok(await page.eval(() => !document.querySelector('[data-ask]').hidden && CM.match.placing.squares.every(i => {
      const square = document.querySelector(`[data-sq="${i}"]`);
      const r = square.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('[data-sq]') === square;
    })), `${card}: the touch prompt leaves all choices reachable`);
    const origin = await page.eval(() => {
      const square = document.querySelector('[data-sq="52"]');
      return square.classList.contains('is-card') && !square.classList.contains('is-cap') && /empty/.test(square.getAttribute('aria-label'));
    });
    ok(origin, `${card}: the vacated origin has an empty-square pick marker and label`);
    await page.screenshot(path.join(shots, `table-touch-${card}-${width}.png`));
    await tapSquare(pick);
    await page.waitFor(`CM.match.lastMove?.effects.some(e => e.at === ${pick} && e.kind === ${JSON.stringify(card === 'drummer' ? 'place' : 'trap')})`);
    ok(await page.eval('cardCoversBoard === false'), `${card}: the played card fades at the hand while the board effect resolves`);
    if (card === 'drummer') {
      await page.waitFor(`[...document.querySelectorAll('.pc[data-p="P"]')].some(n => n.style.gridArea === '7 / 5' && n.querySelector('.chessman') && getComputedStyle(n).opacity === '1')`);
      ok(await page.eval('movingPawn.style.gridArea === "5 / 5" && CM.match.s.b[52] === "P"'), 'drummer: the original pawn stays on e4 while the new pawn appears on e2');
      await page.screenshot(path.join(shots, `table-touch-${card}-${width}-placed.png`));
    }
    clean(page, `${card} touch`);
  });
}

// Cards v2 stage 4: a Dragon with one and two scorch marks (ember, then crimson) on the real table, both armies, phone width.
async function dragonRun(w, h, mobile) {
  const tag = `dragon ${w}x${h}`;
  await cdp.run(url, {width: w, height: h, mobile, touch: mobile}, async page => {
    await toTable(page);
    await page.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: 'dark'}]});
    await page.eval(() => {
      const s = CM.match.s, b = s.b.slice();
      b[52] = 'D'; b[11] = 'd'; // e2 (White Dragon, 1 mark), d7 (Black Dragon, 2 marks)
      CM.match.s = {...s, b, status: [{kind: 'scorch', at: 52, owner: 'Black', n: 1}, {kind: 'scorch', at: 11, owner: 'White', n: 2}]};
      CM.bus.emit('reveal', {seat: 'White', newest: null});
      return true;
    });
    await page.wait(200);
    const m = await page.eval(() => {
      const at = i => [...document.querySelectorAll('.pc:not(.is-ghost)')].find(n => n.style.gridArea === `${(i >> 3) + 1} / ${(i % 8) + 1}`);
      const o = {};
      for (const i of [52, 11]) {
        const n = at(i), chip = n && n.querySelector('.st-chip'), embers = n && n.querySelector('.st-embers');
        o[i] = n && {man: !!n.querySelector('.chessman'), chip: chip && chip.textContent.trim(), kind: chip && chip.dataset.st, hot: !!chip && chip.classList.contains('is-hot'), coals: embers?.querySelectorAll('g > g').length,
          bg: chip && getComputedStyle(chip).backgroundColor, flame: !!(chip && chip.querySelector('svg'))};
      }
      return {o, l52: document.querySelector('[data-sq="52"]').getAttribute('aria-label'), l11: document.querySelector('[data-sq="11"]').getAttribute('aria-label')};
    });
    ok(m.o[52].man && m.o[52].chip === '1/2' && m.o[52].kind === 'scorch' && !m.o[52].hot && m.o[52].coals === 1 && m.o[52].flame, `${tag}: a Dragon with one mark has one ember and a 1/2 chip: ${JSON.stringify(m.o[52])}`);
    ok(m.o[11].man && m.o[11].chip === '2/2' && m.o[11].hot && m.o[11].coals === 2 && m.o[11].bg !== m.o[52].bg, `${tag}: with two marks two embers and a crimson chip appear: ${JSON.stringify(m.o[11])}`);
    ok(/white dragon.*scorched, 1 of 2 marks/i.test(m.l52) && /black dragon.*scorched, 2 of 2 marks, any piece can capture it/i.test(m.l11), `${tag}: the squares name the Dragons and their marks: ${m.l52} | ${m.l11}`);
    ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), `${tag}: no overflow`);
    const shotFile = path.join(shots, `table-dragon-${w}x${h}.png`);
    if (mobile) {
      const {data} = await page.send('Page.captureScreenshot', {format: 'png', clip: {x: 0, y: 0, width: w, height: h, scale: .5}});
      require('node:fs').mkdirSync(shots, {recursive: true}); require('node:fs').writeFileSync(shotFile, Buffer.from(data, 'base64'));
    } else await page.screenshot(shotFile);
    if (mobile) {
      await page.click('.tbl__controls [data-effects-open]');
      await page.waitFor('document.querySelector(".details-dialog[open]")');
      ok(await page.eval('document.querySelectorAll("#dialog .effect").length === 2 && !document.querySelector("#dialog .effects__list").hasAttribute("data-empty")'), 'both dragons appear without an empty-state message');
      ok(await page.eval('(() => { const text = document.querySelector("#dialog .effects__list").textContent; return /One more hit/.test(text) && /Any piece/.test(text); })()'), 'one and two marks show the corresponding legal counters');
      for (let i = 0; i < 6 && !await page.eval('document.activeElement.matches(".effect__scorch")'); i++) await page.key('Tab');
      await page.waitFor('document.querySelector("#dialog .effect__tip:popover-open")');
      ok(await page.eval('document.querySelector(".effect__tip:popover-open").textContent.includes("rook stays put")'), 'keyboard focus opens the rook fireball tip');
      await page.key('Escape');
      ok(await page.eval('!document.querySelector(".effect__tip:popover-open") && !!document.querySelector(".details-dialog[open]")'), 'Escape closes the tip while Effects stays open');
      await page.eval(() => {
        CM.match.s.status = [];
        CM.match.s.b[11] = '';
        CM.bus.emit('reveal', {seat: 'White', newest: null});
      });
      ok(await page.eval('/Two hits/.test(document.querySelector("#dialog .effect__rule").textContent) && document.querySelectorAll("#dialog .effect").length === 1'), 'a live effects sheet updates to zero marks and removes the captured Dragon');
      await page.eval(() => { CM.match.s.b[52] = ''; CM.bus.emit('reveal', {seat: 'White', newest: null}); });
      ok(await page.eval('!document.querySelector("#dialog .effect") && document.querySelector("#dialog .effects__list").hasAttribute("data-empty")'), 'removing the last Dragon clears Active effects');
      await page.click('#dialog .btn--primary');
    }
    clean(page, tag);
    console.log(`ok ${tag}`);
  });
}

async function oblivionRun(lang, touch) {
  await cdp.run(url, {width: 390, height: 844, mobile: touch, touch, lang, reducedMotion: true}, async page => {
    await toTable(page);
    await page.eval(() => {
      CM.session.start({random: () => 0});
      const {s} = CM.match;
      s.mode = 'oblivion'; s.losses = {White: 3}; s.rights = '';
      s.b.fill(''); Object.assign(s.b, {4: 'k', 23: 'p', 45: 'N', 62: 'K'});
      CM.bus.emit('reveal', {seat: 'White', newest: null});
    });
    const square = i => `[data-sq="${i}"]`;
    const tap = async i => { const {x,y} = await page.center(square(i)); await page.tap(x,y); };
    const enter = async i => { await page.eval(sel => document.querySelector(sel).focus(), square(i)); await page.key('Enter'); };
    const select = touch ? tap : enter;
    await select(45);
    ok(await page.eval(sel => /75%/.test(document.querySelector(sel).ariaLabel), square(30)), `${lang}: risky destination has an accessible 75%`);
    ok(await page.eval(sel => /100%/.test(document.querySelector(sel).ariaLabel), square(35)), `${lang}: safe destination has an accessible 100%`);
    await select(35);
    ok(await page.eval(() => CM.match.history.length === 0 && /100%/.test(document.querySelector('[data-obj-text]').textContent)), `${lang}: safe move preview leaves the board unchanged`);
    await select(30);
    ok(await page.eval(() => CM.match.history.length === 0 && /75%/.test(document.querySelector('[data-obj-text]').textContent)), `${lang}: risky move preview leaves the board unchanged`);
    const fits = await page.eval(() => {
      const el = document.querySelector('[data-obj-text]'), r = el.getBoundingClientRect();
      return innerWidth === 390 && r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && el.scrollHeight <= el.clientHeight + 1;
    });
    ok(fits, `${lang}: full odds and confirmation prompt fit at 390px`);
    await page.screenshot(path.join(shots, `table-oblivion-${lang}-390x844.png`));
    await select(30);
    ok(await page.eval(() => CM.match.history[0]?.outcome === 'refused' && CM.match.s.b[45] === 'N' && !CM.match.s.b[30]), `${lang}: second activation records a refusal at the origin`);
    await page.eval(() => {
      CM.session.start({random: () => 0});
      const {s, hands} = CM.match;
      s.mode = 'oblivion'; s.losses = {White: 3}; s.rights = '';
      s.b.fill(''); Object.assign(s.b, {7: 'k', 23: 'p', 45: 'N', 62: 'K'});
      hands.White = ['bomb'];
      CM.bus.emit('reveal', {seat: 'White', newest: null});
      CM.fx.enable(true);
      CM.session.arm(0);
    });
    await select(45);
    await select(30);
    await select(30);
    await page.waitFor('CM.match.history[0]?.outcome === "refused"');
    ok(await page.eval(() => !CM.match.history[0].wipe && !document.querySelector('.fx-bomb') &&
      document.querySelector('[data-bomb-outcome]').hidden && CM.match.hands.White.includes('bomb')), `${lang}: refusal keeps the cast private and leaves no Starburst result`);
    clean(page, `${lang} Oblivion`);
  });
}

async function bombRun(lang, touch, reducedMotion) {
  await cdp.run(url, {width: 390, height: 844, mobile: true, touch, lang, reducedMotion}, async page => {
    if (!touch) await page.send('Emulation.setEmulatedMedia', {features: [
      {name: 'prefers-color-scheme', value: 'dark'},
      {name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference'}]});
    await toTable(page);
    await page.eval(() => {
      CM.fx.enable(true);
      CM.session.start({random: () => 0});
      const {s, hands} = CM.match;
      s.mode = 'hill'; s.rights = ''; s.b.fill('');
      Object.assign(s.b, {0: 'r', 7: 'k', 28: 'p', 35: 'K', 49: 'N'});
      s.status = [{kind: 'split-link', at: 0, id: 3}, {kind: 'split-link', at: 28, id: 3}];
      hands.White = ['bomb']; hands.Black = ['bomb'];
      CM.bus.emit('reveal', {seat: 'White', newest: null});
      CM.session.arm(0);
    });
    const select = async i => {
      const selector = `[data-sq="${i}"]`;
      if (touch) { const {x, y} = await page.center(selector); await page.tap(x, y); }
      else { await page.eval(sel => document.querySelector(sel).focus(), selector); await page.key('Enter'); }
    };
    ok(await page.eval(() => document.querySelector('[data-obj-text]').textContent === CM.t('table.bomb.preview')), `${lang}: armed prompt`);
    await select(35);
    ok(await page.eval(() => document.querySelector('[data-sq="42"]').classList.contains('is-target')), `${lang}: cast destination is offered`);
    await select(42);
    await page.waitFor('document.querySelector(".fx-bomb")');
    ok(await page.eval(red => {
      const stage = document.querySelector('.fx-bomb');
      return red ? stage.classList.contains('is-still') && !stage.querySelector('.fx-bomb__wave') &&
        stage.getAnimations({subtree: true}).every(anim => anim.effect.getKeyframes().every(frame => !frame.transform)) :
        !!stage.querySelector('.fx-bomb__wave') && stage.querySelectorAll('.fx-bomb__loss').length === 2 &&
        stage.querySelectorAll('.fx-bomb__seal').length === 4;
    }, reducedMotion), `${lang}: resolved pawn and linked losses drive the selected motion mode`);
    if (!reducedMotion) {
      const freeze = ms => page.eval(time => {
        const stage = document.querySelector('.fx-bomb');
        const badges = document.querySelector('[data-board]').getAnimations({subtree: true})
          .filter(a => a.animationName === 'bomb-badges');
        for (const a of [...stage.getAnimations({subtree: true}), ...badges]) {
          a.pause();
          a.currentTime = time;
        }
      }, ms);
      for (const [beat, time] of [['mark', 200], ['blast', 640], ['powers', 1400]]) {
        await freeze(time);
        await page.screenshot(path.join(shots, `table-bomb-${beat}-${lang}-390x844.png`));
      }
      await page.eval(() => document.querySelector('[data-board]').getAnimations({subtree: true})
        .filter(a => a.playState === 'paused').forEach(a => a.play()));
    }
    await passTurn(page);
    ok(await page.eval(() => CM.match.s.mode === null && CM.match.history[0]?.card === 'bomb'), `${lang}: cast ends the throne before handoff`);
    ok(await page.eval(() => [...document.querySelectorAll('.sq.is-sealed')].length === 4 &&
      document.querySelector('[data-sq="28"]').ariaLabel === CM.t('table.sq.sealed', {sq: 'e5'})), `${lang}: four sealed squares are visible and named`);
    ok(await page.eval(() => document.querySelectorAll('.st-power').length === 3 &&
      document.querySelector('[data-sq="49"]').ariaLabel.includes(CM.cardHelp.powerLabel('relay'))), `${lang}: permanent powers are visible and named`);
    ok(await page.eval(() => {
      const summary = document.querySelector('[data-bomb-outcome]');
      const bounds = summary.getBoundingClientRect();
      return bounds.width > 0 && bounds.bottom < innerHeight && summary.scrollWidth <= summary.clientWidth &&
        summary.querySelector('[data-bomb-losses]').textContent === CM.t('table.bomb.result.linked', {
          pawns: CM.t('table.bomb.loss.pawn', {n: 1}), linked: CM.t('table.bomb.loss.linked', {n: 1})
        });
    }), `${lang}: persistent localized result fits at 390px after handoff`);
    await page.screenshot(path.join(shots, `table-bomb-${lang}-${reducedMotion ? 'reduced' : 'normal'}-390x844.png`));
    await page.click('[data-bomb-outcome]');
    await page.waitFor('document.querySelector("#dialog .effect")');
    ok(await page.eval(() => {
      const text = document.querySelector('#dialog .effect').textContent;
      return text.includes('b2') && text.includes(CM.cardName('relay')) && text.includes('h8') && text.includes(CM.cardName('holiday')) &&
        text.includes(CM.t('table.st.taunt')) && text.includes(CM.t('table.st.gun', {n: 4}));
    }), `${lang}: Effects lists both armies’ powers and their squares`);
    await page.eval(() => document.querySelector('#dialog .cm-dialog__actions .btn').click());
    await boardFree(page);
    await page.eval(() => CM.session.arm(0));
    await select(7);
    await select(15);
    await page.waitFor('document.querySelector(".fx-bomb")');
    ok(await page.eval(() => {
      const move = CM.match.history.at(-1), stage = document.querySelector('.fx-bomb');
      return move.seat === 'Black' && move.wipe?.pawns === 0 && move.wipe.linked === 0 &&
        !stage.querySelector('.fx-bomb__loss, .fx-bomb__seal') && CM.match.s.sealedCenter;
    }), `${lang}: Black can cast again without replaying prior losses or opening the seal`);
    await passTurn(page);
    if (!reducedMotion) await page.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
    await page.eval(() => CM.shell.go('collection'));
    await page.waitFor('CM.shell.current() === "collection" && !document.documentElement.classList.contains("is-transitioning")');
    await page.eval(() => {
      const info = document.querySelector('[data-info=bomb]');
      info.scrollIntoView({block: 'center'});
      info.click();
    });
    await page.waitFor('document.querySelectorAll("#dialog .mb--still .is-sealed").length === 4');
    ok(await page.eval(() => document.querySelectorAll('#dialog .mb--still .st-power').length === 3 &&
      [...document.querySelectorAll('#dialog .mb--still .is-sealed')].every(x => getComputedStyle(x).backgroundImage.includes('repeating-linear-gradient'))),
    `${lang}: the Collection demo shows the settled powers and all four sealed squares`);
    await page.wait(300);
    await page.screenshot(path.join(shots, `collection-bomb-${lang}-390x844.png`));
    await page.eval(() => document.querySelector('#dialog .mb--still .is-sealed').closest('.mb').scrollIntoView({block: 'center'}));
    await page.wait(200);
    await page.screenshot(path.join(shots, `help-bomb-${lang}-390x844.png`));
    clean(page, `${lang} Nuclear Bomb`);
  });
}

(async () => {
  await bombRun('en', true, false);
  await bombRun('zh-TW', false, true);
  if (process.argv.includes('--bomb')) {
    await bombRun('en', true, true);
    await bombRun('zh-TW', false, false);
    console.log(`PASS table ${passed} checks`);
    return;
  }
  await oblivionRun('en', true);
  await oblivionRun('zh-TW', false);
  await statusRun(1280, 800, false);
  await statusRun(390, 844, true);
  await pickKinds();
  await touchPlacement(390, 844, 'drummer', 52);
  await touchPlacement(740, 390, 'snare', 59);
  await dragonRun(390, 844, true);
  await dragonRun(1280, 800, false);
  await layout(1440, 900, false, true);
  await layout(1280, 720, false, false);
  await layout(1366, 768, false, true);
  await layout(844, 390, true, true);
  await layout(390, 844, true, true);
  await interaction();
  await swapRun();
  await cardRun();
  await reducedRun();
  await tableRules(1440, 900);
  await tableRules(390, 844);
  for (const n of notes) console.log('note: ' + n);
  console.log(`PASS table ${passed} checks`);
})().catch(e => { for (const n of notes) console.log('note: ' + n); console.error('FAIL table after ' + passed + ' checks: ' + e.message); process.exit(1); });
