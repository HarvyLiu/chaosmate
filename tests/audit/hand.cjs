'use strict';
// Hand audit (writer C): loads index.html from file://, puts a scripted 7-card hand into the real table's hand
// slot (or a fixture host shaped like it when the table is absent) and checks layout, hover stability, sweep
// continuity, frame pacing (main-thread work per long animation frame), arming (mouse, keyboard, touch), the compact ladder and
// spread (inert table, focus trap, closes on over), handoff privacy, the cover-gated reveal flip, duel privacy,
// the played-card flight with no node churn, and a reduced-motion run.
// Screenshots go to %TEMP%\opencode\v3\. Usage: node tests/audit/hand.cjs
const path = require('node:path'), os = require('node:os'), {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const root = path.join(__dirname, '..', '..');
const url = pathToFileURL(path.join(root, 'index.html')).href;
const shots = path.join(process.env.TEMP || os.tmpdir(), 'opencode', 'v3');
let passed = 0;
function ok(cond, msg) { if (!cond) throw new Error(msg); passed++; }
const problems = page => { const e = page.errors(); return [...e.exceptions, ...e.console, ...e.log, ...e.failed]; };
const HAND = ['watch', 'mask', 'boots', 'duel', 'tower', 'echo', 'leap'];

async function fixture(hand) {
  const html = document.documentElement;
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const kind = html.classList.contains('is-compact') ? 'compact' : html.classList.contains('is-portrait') ? 'portrait' : 'wide';
  window.__covers = [];
  CM.bus.on('cover', d => window.__covers.push(d && d.covered));
  if (!CM.session.start({random})) return 'decks not ready';
  if (CM.table && CM.screens.table) { // the real table (writer B) hosts the hand
    await CM.shell.go('table');
    await new Promise(r => setTimeout(r, 450));
    window.__mode = 'table';
  } else {
    window.__mode = 'fixture';
    const name = CM.shell.current();
    if (name && CM.screens[name]) CM.screens[name].unmount();
    document.getElementById('screen').replaceChildren();
    const board = document.createElement('div'), host = document.createElement('div');
    const size = kind === 'compact' ? Math.min(innerHeight - 16, innerWidth - 400) : kind === 'portrait' ? innerWidth : Math.min(innerHeight - 260, 760);
    board.style.cssText = `position:fixed;left:${(innerWidth - size) / 2}px;top:8px;width:${size}px;height:${size}px;background:var(--board-dark)`;
    host.style.cssText = kind === 'compact' ? `position:fixed;right:12px;top:116px;bottom:8px;width:${(innerWidth - size) / 2 - 24}px;z-index:5` : 'position:fixed;left:0;right:0;bottom:0;height:120px;z-index:5';
    const control = document.createElement('button');
    control.dataset.handOpen = '';
    document.getElementById('screen').append(board, host, control);
    CM.table = {boardRect: () => board.getBoundingClientRect(), squareRect: () => null, handHost: () => host};
    window.__hand = CM.hand.mount(host, control);
  }
  CM.match.hands.White = hand.slice();
  CM.bus.emit('reveal', {seat: 'White', newest: hand[hand.length - 1]});
  return kind;
}
const slotRects = () => [...document.querySelectorAll('.hand__slot:not(.is-tucked)')].map(s => { const r = s.getBoundingClientRect(); return {l: r.left, t: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom}; });
const hovered = () => [...document.querySelectorAll('.hand__slot')].findIndex(s => s.classList.contains('is-hover'));
const layoutKind = () => document.querySelector('.hand').dataset.layout;

async function setup(page) {
  await page.waitFor('CM.shell.current() === "title" && !document.documentElement.classList.contains("is-transitioning")', 5000);
  const kind = await page.eval(fixture, HAND);
  ok(['wide', 'compact', 'portrait'].includes(kind), 'fixture mounted: ' + kind);
  await page.wait(1100); // rise-in + flip
  return kind;
}
const yIn = r => Math.min(r.b - 12, r.t + r.h * 0.6);
const xIn = r => r.l + r.w / 2;
const point = (r, ladder) => ladder ? [r.l + r.w / 2, r.t + Math.min(r.h / 2, 14)] : [xIn(r), yIn(r)];

async function layoutChecks(page, label) {
  const info = await page.eval(() => {
    const slots = [...document.querySelectorAll('.hand__slot:not(.is-tucked)')], b = CM.table.boardRect();
    const faces = slots.map(s => s.querySelector('.hand__face').getBoundingClientRect());
    return {n: slots.length, all: document.querySelectorAll('.hand__slot').length, layout: document.querySelector('.hand').dataset.layout,
      more: document.querySelector('[data-hand-open]').textContent,
      overflow: document.documentElement.scrollWidth - innerWidth, iw: innerWidth, ih: innerHeight, board: [b.left, b.right, b.width],
      rects: slots.map(s => { const r = s.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom]; }),
      faces: faces.map(r => [r.left, r.right, r.top, r.bottom]),
      span: slots.length ? slots[slots.length - 1].getBoundingClientRect().right - slots[0].getBoundingClientRect().left : 0,
      rots: slots.map(s => parseFloat(s.querySelector('.hand__lift').style.getPropertyValue('--rest-rot'))),
      names: slots.map(s => { const n = s.querySelector('.cm-card__name').getBoundingClientRect(); return [n.top, n.bottom, parseFloat(getComputedStyle(s.querySelector('.cm-card__name')).fontSize)]; }),
      rank: getComputedStyle(slots[0].querySelector('.cm-card__rank')).visibility};
  });
  ok(info.all === 7, `${label}: 7 cards in the hand (${info.all})`);
  ok(info.overflow <= 0, `${label}: no horizontal overflow (${info.overflow}px)`);
  ok(info.rects.every(([l, r, t, b]) => l >= 0 && r <= info.iw + 0.5 && t < info.ih && b <= info.ih + 0.5), `${label}: every slot inside the viewport`);
  if (info.layout === 'ladder') {
    ok(info.n === 4 && info.more === 'Hand (7)', `${label}: compact ladder shows 4 cards and a full count (${info.n}, ${info.more})`);
    for (let i = 1; i < info.rects.length; i++) ok(Math.abs(info.rects[i][2] - info.rects[i - 1][3]) < 0.6, `${label}: ladder slots ${i - 1}/${i} tile vertically`);
    ok(info.faces.every(([l, r]) => l >= info.board[1] + 12 && r <= info.iw - 8), `${label}: cards >= 12 px from the board and >= 8 px inside the edge (${JSON.stringify(info.faces.map(f => [Math.round(f[0]), Math.round(f[1])]))}, board right ${info.board[1]})`);
    ok(info.names.every(([t, b, f], i) => f >= 11 && (i === info.names.length - 1 || b <= info.faces[i + 1][2] + 1)), `${label}: every name row readable (>= 11 px, not covered) ${JSON.stringify(info.names)}`);
    ok(info.rank === 'hidden', `${label}: small cards show only the rarity gem`);
  } else {
    ok(info.n === 7, `${label}: 7 cards shown`);
    for (let i = 1; i < info.rects.length; i++) ok(Math.abs(info.rects[i][0] - info.rects[i - 1][1]) < 0.6, `${label}: slots ${i - 1}/${i} tile without gap or overlap`);
    ok(info.faces.every(([l, r, t]) => l >= -2 && r <= info.iw + 2 && t < info.ih - 20), `${label}: every card face visible`);
    ok(Math.abs(info.rots[0]) >= 11 && Math.abs(info.rots[6]) >= 11, `${label}: fan rotates about 4 deg per step (${info.rots})`);
    if (label !== '390') ok(info.span <= info.board[2] * 1.05, `${label}: fan span ${Math.round(info.span)} px ~ board ${Math.round(info.board[2])} px`);
  }
}

async function hoverChecks(page, label) {
  const ladder = await page.eval(layoutKind) === 'ladder';
  const rects = await page.eval(slotRects);
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i], [x, y] = point(r, ladder);
    await page.mouse(x, y, 'move');
    await page.wait(180);
    const during = await page.eval(slotRects);
    ok(await page.eval(hovered) === i, `${label}: card ${i} hovered`);
    ok(JSON.stringify(during[i]) === JSON.stringify(r), `${label}: slot ${i} rect unchanged on hover`);
    for (const [dx, dy] of [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [0, -1]]) {
      await page.mouse(x + dx, y + dy, 'move');
      ok(await page.eval(hovered) === i, `${label}: card ${i} stays hovered after a 1px move`);
    }
    if (label === '1440' || label === '1366') {
      const clock = await page.eval(() => {
        const c = document.querySelector('.bar--bottom .bar__clock'), f = document.querySelector('.hand__slot.is-hover .hand__face');
        if (!c || !f) return {missing: !c};
        const a = c.getBoundingClientRect(), b = f.getBoundingClientRect(), x = a.left + a.width / 2, y = a.top + a.height / 2;
        return {centre: x >= b.left && x <= b.right && y >= b.top && y <= b.bottom, overlap: a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top};
      });
      ok(!clock.missing && !clock.centre && !clock.overlap, `${label}: card ${i} lifted does not cover the own clock (${JSON.stringify(clock)})`);
    }
    if (i === 3 && !ladder) {
      const push = await page.eval(() => {
        const lifts = [...document.querySelectorAll('.hand__lift')].map(l => new DOMMatrix(getComputedStyle(l).transform).m41);
        return {left: lifts[2], right: lifts[4], cw: parseFloat(getComputedStyle(document.querySelector('.hand__fan')).getPropertyValue('--card-w'))};
      });
      ok(Math.abs(push.right - push.cw / 4) < 2 && Math.abs(push.left + push.cw / 4) < 2, `${label}: neighbours shift 1/4 card width (${JSON.stringify(push)})`);
    }
  }
  const lifted = await page.eval(() => {
    const s = document.querySelector('.hand__slot.is-hover'), face = s.querySelector('.hand__face').getBoundingClientRect();
    const rule = s.querySelector('.cm-card__rule'), rr = rule.getBoundingClientRect(), cw = parseFloat(getComputedStyle(document.querySelector('.hand__fan')).getPropertyValue('--card-w'));
    return {short: innerHeight < 800, top: face.top, bottom: face.bottom, ih: innerHeight, scale: face.width / cw, ruleBottom: rr.bottom, rulePx: parseFloat(getComputedStyle(rule).fontSize) * face.width / cw,
      cut: rule.scrollHeight > rule.clientHeight + 1};
  });
  ok(lifted.top >= 0 && lifted.bottom <= lifted.ih + 1 && lifted.bottom >= lifted.ih - 40, `${label}: lifted card in view, bottom near the viewport bottom (${lifted.top.toFixed(0)}..${lifted.bottom.toFixed(0)})`);
  ok(lifted.scale >= (lifted.short ? 1.29 : 1.49) && (!lifted.short || lifted.scale <= 1.36 || ladder), `${label}: hover scale >= 1.5 (${lifted.scale.toFixed(2)})`);
  ok(lifted.rulePx >= 12.9 && !lifted.cut && lifted.ruleBottom <= lifted.ih, `${label}: rule text >= 13 px and uncut on the lifted card (${lifted.rulePx.toFixed(1)} px)`);
  // Sweep across the fan (down the ladder): never "no card hovered" between adjacent cards; frames measured in page.
  let prev = -1, gaps = 0, backwards = 0;
  const first = rects[0], last = rects[rects.length - 1];
  const jank = await page.jank(async () => { if (ladder) for (let y = first.t + 2; y < last.b - 2; y += 4) {
    await page.mouse(xIn(first), y, 'move');
    const h = await page.eval(hovered); if (h < 0) gaps++; if (h < prev) backwards++; prev = h;
  } else for (let x = first.l + 2; x < last.r - 2; x += 5) {
    await page.mouse(x, Math.min(yIn(first), yIn(last)), 'move');
    const h = await page.eval(hovered); if (h < 0) gaps++; if (h < prev) backwards++; prev = h;
  } });
  ok(gaps === 0, `${label}: sweep never leaves the fan unhovered (${gaps} gaps)`);
  ok(backwards === 0 && prev === rects.length - 1, `${label}: sweep hovers cards in order to the last`);
  console.log(`  ${label}: sweep worst main-thread work ${jank.worstWork} ms, rAF max ${jank.rafMax} ms (info)`);
  ok(jank.worstWork < 50, `${label}: main-thread work per frame < 50 ms during the sweep (worst ${jank.worstWork}; ${JSON.stringify(jank.entries)})`);
  return rects;
}

async function wideRun() {
  await cdp.run(url, {width: 1440, height: 900}, async page => {
    await setup(page);
    await layoutChecks(page, '1440');
    await page.screenshot(path.join(shots, 'hand-1440-rest.png'));
    const rects = await hoverChecks(page, '1440');
    const r3 = rects[3];
    await page.mouse(xIn(rects[2]), yIn(rects[2]), 'move');
    await page.wait(250);
    await page.screenshot(path.join(shots, 'hand-1440-hover.png'));
    await page.mouse(xIn(rects[1]), yIn(rects[1]), 'click');
    ok(await page.eval('CM.match.held === 1 && document.querySelectorAll(".hand__slot")[1].classList.contains("is-armed")'), 'click arms card 1');
    await page.mouse(xIn(rects[1]), yIn(rects[1]), 'click');
    ok(await page.eval('CM.match.held === -1'), 'second click disarms');
    await page.mouse(xIn(r3), yIn(r3), 'click');
    await page.waitFor('document.getElementById("dialog").open && document.getElementById("dialog").classList.contains("cm-inspect")');
    await page.wait(400);
    const insp = await page.eval(() => ({held: CM.match.held, text: document.getElementById('dialog').textContent, lifted: document.querySelectorAll('.hand__slot.is-hover').length,
      title: getComputedStyle(document.getElementById('dialog-title')).clipPath, chip: !!document.querySelector('#dialog .inspect__rarity')}));
    ok(insp.held === -1 && insp.text.includes('Dormant') && insp.text.includes('its number, 1,'), 'locked card opens inspect with its reason and world number');
    const seal = await page.eval(() => { const s = document.querySelector('.hand__slot [data-card="duel"]').closest('.hand__slot'); return {text: s.querySelector('.hand__seal').textContent, die: !!s.querySelector('.hand__seal .cm-die'), band: s.querySelector('.cm-card__die') && s.querySelector('.cm-card__die').getAttribute('aria-label')}; });
    ok(seal.text === 'Dormant' && seal.die && seal.band === 'World number 1', 'dormant world card: seal with its die face, number on the band ' + JSON.stringify(seal));
    ok(insp.lifted === 0, 'the card goes back down while inspect is open');
    ok(insp.title.includes('inset') && insp.chip, 'inspect: dialog title visually hidden; name, rarity and rule beside the card');
    ok(await page.eval('!!document.querySelector("#dialog .ch__stage .mb") && /Worlds/.test(document.querySelector("#dialog .ch__kind").textContent) && document.querySelectorAll("#dialog .ch__fine li").length >= 4'),
      'inspect shows How it plays: kind, mini board and fine print');
    await page.screenshot(path.join(shots, 'hand-1440-inspect.png'));
    await page.key('Escape');
    await page.waitFor('!document.getElementById("dialog").open', 2000);
    ok(await page.eval('document.activeElement === document.querySelectorAll(".hand__slot")[3]'), 'inspect returns focus to the card');
    // Control-card lock (chaos-engine 3.2): Banners waits while a loan runs; its seal reads Waiting, not Dormant.
    const lock = await page.eval(async () => {
      const M = CM.match, seat = CM.session.activeSeat();
      M.hands[seat] = [...M.hands[seat], 'borrow']; M.s = {...M.s, loanMask: 2}; CM.bus.emit('select', {}); // bit 1: a loan runs, this ply keeps its seat
      await new Promise(r => setTimeout(r, 400));
      const slot = [...document.querySelectorAll('.hand__slot')].pop();
      return {id: slot.querySelector('[data-card]') && slot.querySelector('[data-card]').dataset.card, locked: slot.classList.contains('is-locked'),
        seal: slot.querySelector('.hand__seal').textContent, label: slot.getAttribute('aria-label')};
    });
    ok(lock.locked && lock.seal === 'Waiting' && /, waiting$/.test(lock.label), 'Banners during a loan: locked, seal Waiting ' + JSON.stringify(lock));
    await page.eval(() => [...document.querySelectorAll('.hand__slot')].pop().click());
    await page.waitFor('document.getElementById("dialog").open', 2000);
    ok(await page.eval('document.getElementById("dialog").textContent.includes("A loan is already running.")'), 'inspect gives the loan reason');
    await page.key('Escape');
    await page.waitFor('!document.getElementById("dialog").open', 2000);
    await page.eval(async () => {
      const M = CM.match, seat = CM.session.activeSeat();
      M.hands[seat] = M.hands[seat].slice(0, -1); M.s = {...M.s, loanMask: 0}; CM.bus.emit('select', {});
      await new Promise(r => setTimeout(r, 400));
      document.querySelectorAll('.hand__slot')[3].focus();
    });
    await page.mouse(5, 5, 'move');
    await page.key('ArrowLeft'); await page.key('ArrowLeft');
    await page.key('Enter');
    ok(await page.eval('CM.match.held === 1 && document.activeElement === document.querySelectorAll(".hand__slot")[1]'), 'keyboard Enter arms the focused card');
    await page.wait(200);
    // Play the keyboard-armed card with e2-e4: only the played slot leaves, the rest keep identity,
    // and focus moves to the board before the slot goes.
    await page.eval(() => {
      window.__slots = [...document.querySelectorAll('.hand__slot')];
      const st = window.__churn = {removed: 0, frozen: null, seen: null};
      const count = recs => { for (const r of recs) for (const n of r.removedNodes) if (n.nodeType === 1) st.removed += (n.matches('.hand__slot') ? 1 : 0) + n.querySelectorAll('.hand__slot').length; };
      const mo = new MutationObserver(count);
      mo.observe(document.documentElement, {childList: true, subtree: true});
      const off = CM.bus.on('handoff', () => {
        count(mo.takeRecords()); mo.disconnect(); off();
        st.frozen = st.removed;
        st.seen = document.querySelectorAll('.hand .cm-card:not(.cm-card--back), .hand [data-card], #dialog .inspect [data-card]').length;
        st.phase = CM.match.phase;
      });
    });
    let move, mid, reflowed, tiled;
    const fly = await page.jank(async () => {
    move = await page.eval(() => {
      CM.session.select(52); CM.session.select(36);
      const flying = document.querySelector('.hand-fly .cm-card'), a = document.activeElement;
      return {phase: CM.match.phase, fly: !!flying && flying.dataset.card === CM.match.lastMove.card && CM.match.lastMove.card === 'mask',
        slots: document.querySelectorAll('.hand__slot').length, focus: a && a.dataset ? a.dataset.sq : null};
    });
    await page.wait(200);
    mid = await page.eval(() => {
      const f = document.querySelector('.hand-fly'), b = CM.table.boardRect();
      if (!f) return null;
      const r = f.getBoundingClientRect();
      return {dx: r.left + r.width / 2 - (b.left + b.width / 2), dy: r.top + r.height / 2 - (b.top + b.height / 2)};
    });
    reflowed = await page.eval(() => ({phase: CM.match.phase, kept: window.__slots.filter(s => s.isConnected).length,
      same: [...document.querySelectorAll('.hand__slot')].every((s, i) => s === window.__slots.filter(x => x.isConnected)[i])}));
    tiled = await page.eval(slotRects);
    await page.wait(220);
    });
    ok(move.phase === 'resolving' && move.fly && move.slots === 6, `played card flies and leaves the hand (${JSON.stringify(move)})`);
    ok(move.focus === '36', `focus moved to the destination square (${move.focus})`);
    ok(mid && Math.abs(mid.dx) < 40 && Math.abs(mid.dy) < 40, `played card reaches the board centre (${JSON.stringify(mid)})`);
    ok(reflowed.phase === 'resolving' && reflowed.kept === 6 && reflowed.same, `the other six slots kept identity (${JSON.stringify(reflowed)})`);
    ok(tiled.length === 6 && tiled.every((r, i) => i === 0 || Math.abs(r.l - tiled[i - 1].r) < 0.6), 'remaining cards reflowed into a tiled fan');
    console.log(`  card flight: worst main-thread work ${fly.worstWork} ms, rAF max ${fly.rafMax} ms (info)`);
    ok(fly.worstWork < 50, `main-thread work per frame < 50 ms during the card flight (worst ${fly.worstWork}; ${JSON.stringify(fly.entries)})`);
    const drop = await page.jank(async () => {
      await page.eval('CM.match.phase === "resolving" && window.__mode === "fixture" && CM.session.settle()');
      await page.wait(1000);
    });
    ok(await page.eval('CM.match.phase') === 'handoff', 'table settled into the handoff');
    const churn = await page.eval('window.__churn');
    ok(churn.frozen === 1, `only the played slot was removed before the handoff (${JSON.stringify(churn)})`);
    ok(churn.phase === 'handoff' && churn.seen === 0, `handoff leaves zero hand faces synchronously (${JSON.stringify(churn)})`);
    console.log(`  first drop: worst main-thread work ${drop.worstWork} ms, rAF max ${drop.rafMax} ms (info)`);
    ok(drop.worstWork < 50, `main-thread work per frame < 50 ms during the first drop (worst ${drop.worstWork}; ${JSON.stringify(drop.entries)})`);
    ok(await page.eval('document.querySelectorAll(".hand__slot").length') === 0, 'hand empties after the drop');
    // Reveal for Black: rise-in and newest flip wait for the cover to clear when a cover is up.
    await page.wait(600);
    const rev = await page.eval(() => {
      CM.match.hands.Black = ['tiptoe', 'relay', 'orbit']; CM.match.fresh.Black = true;
      const coveredNow = window.__covers.length > 0 && window.__covers[window.__covers.length - 1] === true;
      CM.session.reveal();
      const slots = [...document.querySelectorAll('.hand__slot')], last = slots[slots.length - 1];
      return {coveredNow, waiting: document.querySelector('.hand').classList.contains('is-waiting'), n: slots.length,
        back: !!last.querySelector('.hand__back .cm-card--back'), anims: slots.reduce((n, s) => n + s.querySelector('.hand__anim').getAnimations().length, 0),
        cards: document.querySelectorAll('.hand .cm-card').length};
    });
    console.log(`  cover events seen: [${await page.eval('window.__covers')}]`);
    ok(rev.n === 3 && (rev.back || rev.waiting) && rev.cards === 3, `reveal rebuilds Black's hand, hidden or newest face down (${JSON.stringify(rev)})`);
    if (rev.coveredNow) ok(rev.waiting && rev.anims === 0, `rise-in waits while the table is covered (${JSON.stringify(rev)})`);
    else ok(!rev.waiting && rev.anims === 3, `rise-in starts at once when nothing covers (${JSON.stringify(rev)})`);
    await page.waitFor('!document.querySelector(".hand").classList.contains("is-waiting")', 3500);
    const started = await page.eval(() => ({covers: window.__covers.slice(), flip: [...document.querySelectorAll('.hand__flip')].some(f => f.getAnimations().some(a => JSON.stringify(a.effect.getKeyframes()).includes('rotateY')))}));
    ok(started.flip, `newest card flips after the cover clears (${JSON.stringify(started)})`);
    await page.wait(1000);
    ok(await page.eval('!document.querySelector(".hand__back") && document.querySelectorAll(".hand__face .cm-card:not(.cm-card--back)").length === 3'), 'newest card ends face-up');
    // Second handoff (Black plays e7-e5): the drop again stays within the frame budget.
    const drop2 = await page.jank(async () => { await page.eval('CM.session.select(12); CM.session.select(28)'); await page.wait(1000); });
    console.log(`  second drop: worst main-thread work ${drop2.worstWork} ms, rAF max ${drop2.rafMax} ms (info)`);
    ok(drop2.worstWork < 50, `main-thread work per frame < 50 ms during the second drop (worst ${drop2.worstWork}; ${JSON.stringify(drop2.entries)})`);
    await page.eval('CM.session.start()');
    await page.wait(50);
    ok(await page.eval('document.querySelectorAll(".hand__slot").length === CM.match.hands.White.length'), 'start resets the hand');
    ok(problems(page).length === 0, 'page errors: ' + problems(page).join('\n'));
  });
}

async function duelPrivacy(page, label) {
  // A real Trial by Combat: e2 takes a black pawn on d3; once Black chooses, White's faces turn to backs.
  const r = await page.eval(() => {
    const M = CM.match;
    M.s.mode = 'duel'; M.s.b[43] = 'p';
    CM.session.duelMode('picks'); // picks mode is the one with a hidden chooser (a live fight has no picks)
    CM.session.select(52); CM.session.select(43);
    const atChoose = {phase: M.phase, faces: document.querySelectorAll('.hand .cm-card:not(.cm-card--back)').length};
    CM.session.duelChoose(0, 'White');
    CM.session.duelMode('live');
    return {atChoose, chooser: M.fight && M.fight.chooser, faces: document.querySelectorAll('.hand .cm-card:not(.cm-card--back), .hand [data-card]').length,
      backs: document.querySelectorAll('.hand .cm-card--back').length};
  });
  ok(r.atChoose.phase === 'duel' && r.atChoose.faces > 0, `${label}: own faces stay while this seat chooses (${JSON.stringify(r.atChoose)})`);
  ok(r.chooser === 'Black' && r.faces === 0 && r.backs > 0, `${label}: faces become backs while the other seat chooses (${JSON.stringify(r)})`);
}

async function sizedRun(width, height, label, options) {
  await cdp.run(url, {width, height, ...options}, async page => {
    const kind = await setup(page);
    ok(kind === (height > width ? 'portrait' : height >= 600 ? 'wide' : 'compact'), `${label}: viewport ${kind}`);
    await layoutChecks(page, label);
    await page.screenshot(path.join(shots, `hand-${label}-rest.png`));
    const ladder = await page.eval(layoutKind) === 'ladder';
    const rects = await page.eval(slotRects);
    if (!options.touch) {
      await hoverChecks(page, label);
      const r = rects[ladder ? 1 : 4], [x, y] = point(r, ladder);
      await page.mouse(x, y, 'move');
      await page.wait(250);
      await page.screenshot(path.join(shots, `hand-${label}-hover.png`));
      if (label === '1366') await duelPrivacy(page, label);
    } else {
      const handButton = await page.center('[data-hand-open]');
      ok(handButton.y < height && await page.eval('document.querySelector("[data-hand-open]").textContent === "Hand (7)"'), `${label}: visible full hand count`);
      await page.tap(handButton.x, handButton.y);
      await page.waitFor('document.querySelector(".hand").classList.contains("is-spread")');
      const sp = await page.eval(() => {
        const fan = document.querySelector('.hand__fan'), slots = [...fan.querySelectorAll('.hand__slot')];
        slots.at(-1).focus();
        const card = slots.at(-1).getBoundingClientRect(), area = fan.getBoundingClientRect();
        const lastVisible = card.top >= area.top && card.bottom <= area.bottom + 1;
        slots[0].focus();
        return {n: slots.length, lastVisible, inert: !!document.querySelector('[data-sq]').closest('[inert]'),
          focus: document.activeElement === slots[0]};
      });
      ok(sp.n === 7 && sp.lastVisible, `${label}: every card is reachable through the scrollable spread (${JSON.stringify(sp)})`);
      ok(sp.inert && sp.focus, `${label}: the table is inert and focus is in the spread`);
      for (let i = 0; i < 9; i++) await page.key('Tab');
      ok(await page.eval('!!document.activeElement.closest(".hand__spread")'), `${label}: Tab stays inside the spread`);
      await page.eval('document.querySelector(".hand__fan").scrollTop = 0');
      await page.wait(380); // capture the settled spread after FLIP
      await page.screenshot(path.join(shots, `hand-${label}-spread.png`));
      const spread = await page.eval(slotRects);
      const openCard = () => page.tap(xIn(spread[1]), spread[1].t + spread[1].h / 2);
      await openCard();
      await page.waitFor('document.querySelector("#dialog[open].cm-inspect")');
      ok(await page.eval('CM.match.held === -1'), `${label}: inspecting leaves the hand unarmed`);
      await page.click('#dialog .btn--quiet');
      await page.waitFor('!document.querySelector("#dialog[open]")');
      ok(await page.eval('document.activeElement === document.querySelectorAll(".hand__slot")[1]'), `${label}: Back returns to the same card`);
      await openCard();
      await page.waitFor('document.querySelector("#dialog[open].cm-inspect")');
      await page.wait(420);
      const fits = await page.eval(() => {
        const dl = document.getElementById('dialog'), d = dl.getBoundingClientRect();
        const big = dl.querySelector('.inspect__card .cm-card').getBoundingClientRect();
        const rule = dl.querySelector('.inspect__rule'), a = dl.querySelector('.cm-dialog__actions').getBoundingClientRect();
        const aligned = innerWidth > innerHeight ? rule.getBoundingClientRect().left > big.right : rule.getBoundingClientRect().top > big.bottom;
        const printedName = parseFloat(getComputedStyle(dl.querySelector('.inspect__card .cm-card__name')).fontSize);
        const body = dl.querySelector('.cm-dialog__body').getBoundingClientRect();
        return {d: [d.top, d.bottom, d.left, d.right], c: Math.round(big.width), aligned, printedName, cardFits: big.bottom <= body.bottom + 1,
          ih: innerHeight, iw: innerWidth,
          board: !!dl.querySelector('.ch__stage .mb'), rulePx: parseFloat(getComputedStyle(rule).fontSize),
          act: a.bottom <= d.bottom + .5 && a.height > 0, lifted: document.querySelectorAll('.hand__slot.is-hover').length};
      });
      ok(fits.d[0] >= 0 && fits.d[1] <= fits.ih && fits.d[2] >= 0 && fits.d[3] <= fits.iw && fits.board && fits.rulePx >= 16 && fits.act &&
        fits.aligned && fits.c >= 150 && fits.printedName >= 14 && fits.cardFits, `${label}: enlarged card, 16 px rule, example, and actions fit (${JSON.stringify(fits)})`);
      ok(fits.lifted === 0, `${label}: no card stays lifted under inspect`);
      if (kind === 'compact') {
        const side = await page.eval(() => { const d = document.getElementById('dialog'), c = d.querySelector('.inspect__card .cm-card').getBoundingClientRect(), n = d.querySelector('.inspect__name').getBoundingClientRect(),
          rule = d.querySelector('.inspect__rule'), a = d.querySelector('.cm-dialog__actions').getBoundingClientRect(), w = d.getBoundingClientRect().width;
          return {w: Math.round(w), card: Math.round(c.width), nameRight: n.left > c.right, nameTop: Math.round(n.top - c.top), rulePx: parseFloat(getComputedStyle(rule).fontSize), gap: Math.round(a.top - rule.getBoundingClientRect().bottom)}; });
        ok(side.nameRight && side.nameTop < 40 && side.rulePx >= 16 && side.w <= 880, `${label}: inspect puts name, rarity and the 16 px rule beside the card (${JSON.stringify(side)})`);
      }
      await page.screenshot(path.join(shots, `hand-${label}-inspect.png`));
      await page.screenshot(path.join(shots, `hand-${label}-hover.png`));
      const sel = await page.center('#dialog .btn--primary');
      ok(await page.eval('document.querySelector("#dialog .btn--primary").textContent') === 'Select', `${label}: inspect offers Select`);
      await page.tap(sel.x, sel.y);
      await page.waitFor('!document.getElementById("dialog").open', 2000);
      ok(await page.eval('CM.match.held === 1 && document.querySelectorAll(".hand__slot")[1].classList.contains("is-armed")'), `${label}: Select arms the card`);
      ok(await page.eval('!document.querySelector(".hand").classList.contains("is-spread") && !document.querySelector("[inert]")'), `${label}: spread collapsed, table live again`);
      await page.tap(handButton.x, handButton.y);
      await page.waitFor('document.querySelector(".hand").classList.contains("is-spread")');
      await page.tap(2, 20);
      await page.waitFor('!document.querySelector(".hand").classList.contains("is-spread")');
      ok(true, `${label}: tap outside collapses the spread`);
      await page.eval(() => {
        CM.match.hands.White = Object.keys(cards).filter(id => id !== 'duel').slice(0, 24).concat('duel');
        CM.bus.emit('reveal', {seat: 'White', newest: null});
      });
      ok(await page.eval('document.querySelector("[data-hand-open]").textContent === "Hand (25)"'), `${label}: a full 25-card hand shows its actual count`);
      await page.tap(handButton.x, handButton.y);
      await page.waitFor('document.querySelector(".hand").classList.contains("is-spread")');
      await page.wait(380);
      await page.eval('document.querySelector(".hand__slot:last-child").scrollIntoView({block:"nearest"})');
      const fanScroll = await page.eval('document.querySelector(".hand__fan").scrollTop');
      await page.click('.hand__slot:last-child');
      await page.waitFor('document.querySelector("#dialog[open].cm-inspect")');
      const readable = await page.eval(() => {
        const body = document.querySelector('#dialog .cm-dialog__body');
        const actions = document.querySelector('#dialog .cm-dialog__actions');
        body.scrollTop = body.scrollHeight;
        return body.scrollTop > 0 && actions.getBoundingClientRect().bottom <= innerHeight &&
          document.querySelector('#dialog-title').textContent === 'Trial by Combat';
      });
      ok(readable && fanScroll > 0, `${label}: long rules scroll and both actions stay visible`);
      await page.click('#dialog .btn--quiet');
      await page.waitFor('!document.querySelector("#dialog[open]")');
      ok(await page.eval(y => document.querySelector('.hand__fan').scrollTop === y && document.activeElement === document.querySelector('.hand__slot:last-child'), fanScroll),
        `${label}: Back preserves scroll and focus in a full hand`);
      await page.eval('CM.session.resign()');
      ok(await page.eval('!document.querySelector(".hand").classList.contains("is-spread") && !document.querySelector("[inert]:not(#dialog *)")'), `${label}: game over closes the spread`);
    }
    ok(problems(page).length === 0, `${label} page errors: ` + problems(page).join('\n'));
  });
}

async function reducedRun() {
  await cdp.run(url, {width: 1440, height: 900, reducedMotion: true}, async page => {
    await setup(page);
    const moving = () => document.getAnimations().filter(a => a.playState === 'running' && JSON.stringify(a.effect.getKeyframes()).includes('transform')).length;
    const rects = await page.eval(slotRects);
    await page.mouse(xIn(rects[2]), yIn(rects[2]), 'move');
    const pose = await page.eval(() => { const s = document.querySelector('.hand__slot.is-hover'); return s && getComputedStyle(s.querySelector('.hand__lift')).transform; });
    ok(pose && !/matrix\(1\.[1-9]/.test(pose), `reduced: hover does not scale or lift (${pose})`);
    await page.mouse(xIn(rects[0]), yIn(rects[0]), 'click');
    ok(await page.eval('CM.match.held === 0'), 'reduced: click arms');
    await page.mouse(5, 5, 'move');
    const flow = await page.eval(() => {
      CM.session.select(52); CM.session.select(36);
      if (CM.match.phase === 'resolving') CM.session.settle();
      return {fly: !!document.querySelector('.hand-fly .cm-card'), phase: CM.match.phase};
    });
    ok(flow.phase === 'handoff' && flow.fly, `reduced: move -> handoff, the public played card is still fading (${JSON.stringify(flow)})`);
    ok(await page.eval(moving) === 0, 'reduced: no transform animations after the move');
    await page.wait(250);
    ok(await page.eval('!document.querySelector(".hand-fly")'), 'reduced: played card gone after its fade');
    await page.eval('CM.match.hands.Black = ["tiptoe", "relay"]; CM.match.fresh.Black = true; CM.session.reveal()');
    ok(await page.eval(moving) === 0, 'reduced: no transform animations on reveal');
    await page.waitFor('!document.querySelector(".hand").classList.contains("is-waiting")', 3500);
    await page.wait(400);
    ok(await page.eval('document.querySelectorAll(".hand__face .cm-card:not(.cm-card--back)").length === 2 && !document.querySelector(".hand__back")'), 'reduced: reveal completes face-up');
    ok(problems(page).length === 0, 'reduced page errors: ' + problems(page).join('\n'));
  });
}

const only = process.env.HAND_ONLY || '';
const want = name => !only || only.split(',').includes(name);
(async () => {
  if (want('1440')) await wideRun();
  if (want('1366')) await sizedRun(1366, 768, '1366', {});
  if (want('844')) await sizedRun(844, 390, '844', {});
  if (want('844-touch')) await sizedRun(844, 390, '844-touch', {mobile: true, touch: true});
  if (want('390')) await sizedRun(390, 844, '390', {mobile: true, touch: true});
  if (want('reduced')) await reducedRun();
  console.log(`PASS hand ${passed} checks | screenshots in ${shots}`);
})().catch(e => { console.error('FAIL hand after ' + passed + ' checks: ' + e.message); process.exit(1); });
