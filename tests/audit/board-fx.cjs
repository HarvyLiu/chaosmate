'use strict';
// Exercise the production session, board reconciliation and effects with legal actions.
// Seek the actual Web Animations for reproducible midpoints. fx.cjs covers real-time handoff.
const assert = require('node:assert/strict');
const path = require('node:path'), os = require('node:os');
const {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const url = pathToFileURL(path.resolve(__dirname, '../../index.html')).href;
const shots = path.join(os.tmpdir(), 'opencode', 'v3');
const link = (...squares) => squares.map(at => ({kind: 'split-link', at, id: 12}));
const mark = (kind, at, n = 1) => ({kind, at, owner: 'White', n, plies: 3});
// Name, pieces, from, to, card, public statuses, selection, sample time (ms).
const cases = [
  ['move', {42: 'N'}, 42, 27, null, [], null, 112],
  ['capture', {42: 'N', 27: 'p'}, 42, 27, null, [], null, 279],
  ['ash', {42: 'N', 27: 'p'}, 42, 27, 'phoenix', [], null, 457],
  ['split', {35: 'Q'}, 35, 45, 'split', [], null, 465],
  ['merge', {35: 'R', 45: 'N'}, 45, 35, null, link(35, 45), null, 235],
  ['linked-loss', {42: 'N', 27: 'r', 45: 'b'}, 42, 27, null, link(27, 45), null, 185],
  ['scorch', {32: 'R', 35: 'p', 38: 'd'}, 32, 38, null, [], null, 185],
  ['second', {51: 'R', 35: 'p', 11: 'd'}, 51, 11, null, [mark('scorch', 11)], null, 368],
  ['tunnel', {32: 'N'}, 32, 39, 'tunnel', [], null, 125],
  ['understudy', {35: 'N', 36: 'B'}, 35, 36, 'understudy', [], null, 447],
  ['fuse', {42: 'N', 34: 'N', 36: 'B'}, 42, 27, 'dragon', [], null, 449],
  ['die', {42: 'N', 35: 'p'}, 42, 27, null, [{...mark('sick', 35), plies: 1}], null, 171],
  ['grow', {36: 'P', 27: 'p'}, 36, 27, null, [mark('cygnet', 36)], null, 348],
  ['convert', {43: 'Q', 27: 'p'}, 43, 35, null, [mark('charm', 43)], 27, 142],
  ['defect', {43: 'Q', 34: 'N', 38: 'R', 60: '', 56: 'K'}, 43, 36, null, [mark('charm', 43), mark('follower', 34), mark('follower', 38)], null, 310],
  ['shield', {50: 'P'}, 50, 42, 'tin', [], null, 492],
  ['taunt', {42: 'N'}, 42, 27, 'cloak', [], null, 512],
  ['charm', {43: 'Q'}, 43, 35, 'potion', [], null, 481],
  ['gun', {60: '', 45: 'K'}, 45, 37, 'blunder', [], null, 493],
  ['repel', {42: 'N', 27: 'b'}, 42, 27, null, [], null, 171]
];

async function stationaryPlacement(page, enabled, shot) {
  return page.eval((enabled, shot) => {
    CM.fx.enable(enabled);
    CM.session.start({random: () => .42});
    const {match: m, session: s} = CM;
    const b = Array(64).fill('');
    const to = shot ? 34 : 11, piece = shot ? 'K' : 'D';
    b[4] = 'k'; b[36] = piece; b[to] = 'p';
    if (!shot) b[60] = 'K';
    const status = shot ? [{kind: 'gun', at: 36, owner: 'White', plies: 5}] : [];
    m.s = {...m.s, b, rights: '', status};
    m.hands.White = ['drummer'];
    CM.bus.emit('reveal', {seat: 'White', newest: null});
    const mover = document.querySelector(`.pc[data-p="${piece}"]`);
    const pawn = document.querySelector('.pc[data-p="p"]');
    const home = mover.style.gridArea;
    s.arm(0); s.select(36); s.select(to);
    if (m.phase !== 'place') return 'ranged action never entered placement';
    const stayedInPreview = mover.style.gridArea === home && !pawn.classList.contains('is-previewed');
    if (!s.place(m.placing.squares[0])) return 'placement was refused';
    const stayedInResult = mover.style.gridArea === home && m.s.b[36] === piece && m.s.b[to] === '';
    CM.fx.clear();
    CM.fx.enable(true);
    return [stayedInPreview, stayedInResult];
  }, enabled, shot);
}

async function stationaryTouchDrop(page) {
  await page.eval(() => {
    CM.session.start({random: () => .42});
    const b = Array(64).fill('');
    b[4] = 'k'; b[60] = 'K'; b[36] = 'D'; b[11] = 'p';
    CM.match.s = {...CM.match.s, b, rights: ''};
    CM.match.hands.White = [];
    CM.bus.emit('reveal', {seat: 'White', newest: null});
  });
  const home = await page.eval('document.querySelector(`.pc[data-p="D"]`).style.gridArea');
  const from = await page.center('[data-sq="36"]'), to = await page.center('[data-sq="11"]');
  await page.eval(() => {
    window.dragEvents = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) {
      window.addEventListener(type, e => dragEvents.push([e.type, e.clientX, e.clientY, CM.match.selected]), {capture: true});
    }
  });
  await page.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [from]});
  await page.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: (from.x + to.x) / 2, y: (from.y + to.y) / 2}]});
  await page.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [to]});
  await page.waitFor(`dragEvents.some(([type, x, y]) => type === "pointermove" && Math.abs(x - ${to.x}) < 2 && Math.abs(y - ${to.y}) < 2)`);
  assert.equal(await page.eval('document.querySelector(`.pc[data-p="D"]`).style.transform'), '', 'Dragon stays home while aiming');
  await page.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  try { await page.waitFor('CM.match.lastMove?.effects.some(effect => effect.kind === "burn")'); }
  catch (error) { throw new Error(error.message + ' ' + JSON.stringify(await page.eval('dragEvents'))); }
  assert.equal(await page.eval('document.querySelector(`.pc[data-p="D"]`).style.gridArea'), home, 'Dragon stays home after touch drop');
  await page.screenshot(path.join(shots, 'board-390-white-burn-touch.png'));
  await page.eval('CM.fx.clear()');
}

async function run(width, height, black, reducedMotion) {
  const tag = width + (black ? '-black' : '-white') + (reducedMotion ? '-reduced' : '');
  await cdp.run(url, {width, height, mobile: width < 900, touch: width < 900, reducedMotion}, async page => {
    await page.waitFor('CM.shell.current() === "title"', 5000);
    await page.eval(() => {
      CM.fx.enable(true);
      CM.sound.set('off');
      CM.session.start();
      CM.session.settle = () => true;
      return CM.shell.go('table');
    });
    await page.waitFor('CM.shell.current() === "table" && !document.documentElement.classList.contains("is-transitioning")');
    if (!black) {
      for (const enabled of [true, false]) {
        assert.deepEqual(await stationaryPlacement(page, enabled, false), [true, true], tag + ' burn stays during placement and commit');
        assert.deepEqual(await stationaryPlacement(page, enabled, true), [true, true], tag + ' shot stays during placement and commit');
      }
      if (width === 390) await stationaryTouchDrop(page);
    }
    for (const entry of cases) {
      const [name] = entry;
      const result = await page.eval(async ([name, pieces, from, to, card, status, place, ms], black, reduced) => {
        const sq = i => i == null || !black ? i : 63 - i;
        const army = black ? 'Black' : 'White';
        CM.session.start({random: () => .42});
        const m = CM.match, b = Array(64).fill('');
        for (const [i, p] of Object.entries({4: 'k', 60: 'K', ...pieces})) {
          b[sq(+i)] = !black ? p : p === p.toUpperCase() ? p.toLowerCase() : p.toUpperCase();
        }
        m.s = {...m.s, b, turn: army, rights: '', status: status.map(x => ({...x, at: sq(x.at), owner: army}))};
        m.hands[army] = card ? [card] : [];
        CM.bus.emit('reveal', {seat: army, newest: null});
        if (name === 'repel') {
          // The live fight audit covers the duel layer. Here replay its defended public result.
          const s = resolveMove(m.s, sq(from), sq(to), undefined, undefined, 'defended');
          const d = actionRecord(m.s, s, {t: 'move', from: sq(from), to: sq(to)}, 'defended');
          m.s = s; m.lastMove = {...d, effects: []};
          CM.bus.emit('move', d);
        } else {
          const t = name === 'split' ? 'cast' : name === 'merge' ? 'merge' : 'move';
          if (!CM.session.submit({t, from: sq(from), to: sq(to), card, place: sq(place)})) return 'illegal fixture';
        }
        await Promise.resolve();
        const kind = name === 'second' ? 'scorch' : name;
        const root = document.querySelector('.fx-board.fx-' + kind);
        if (!root) return {missing: kind, last: m.lastMove, scenes: [...document.querySelectorAll('.fx-board')].map(n => n.className)};
        const board = document.querySelector('[data-board]');
        if (board.classList.contains('is-flipped') !== black) return 'orientation';
        if (root.closest('.fx')?.getAttribute('aria-hidden') !== 'true' || getComputedStyle(root).pointerEvents !== 'none') return 'interactive';
        if (kind === 'fuse') {
          const shake = board.getAnimations().find(a => a.id === 'cm-board-fuse');
          if (reduced && shake) return 'board shake in reduced motion';
          if (!reduced) {
            const fusion = root.getAnimations().find(a => a.id === 'cm-board-fuse').effect.getTiming();
            const recoil = shake?.effect.getTiming();
            if (!recoil || recoil.delay !== fusion.delay + fusion.duration / 2 ||
                recoil.delay + recoil.duration > fusion.delay + fusion.duration ||
                !shake.effect.getKeyframes().some(frame => frame.transform === 'translate(-3px, 7px)')) return 'missing fusion recoil';
          }
        }
        for (const a of document.getAnimations()) {
          if (!a.id.startsWith('cm-board-') && !a.effect.target.closest('.hand-fly,.fx')) continue;
          if (reduced && a.id.startsWith('cm-board-') && a.effect.getKeyframes().some(k => k.transform || k.clipPath)) return 'movement';
          a.pause(); a.currentTime = reduced ? 80 : ms;
        }
        if (reduced && root.querySelector('canvas')) return 'moving ash';
        if (!reduced && kind === 'ash' && !root.querySelector('canvas')) return 'missing ash';
        if (!reduced && kind === 'scorch' && root.querySelectorAll('[data-track]').length !== (name === 'second' ? 34 : 30)) return 'fireball path count';
        const marks = [...document.querySelectorAll('.st-split')];
        if (kind === 'split' && (m.lastMove.to !== sq(to) || marks.length !== 2 || !marks.every(n => n.textContent === String(m.lastMove.split.id)))) return 'wrong split landing or pair ID';
        if (kind === 'merge' && (m.s.b[sq(to)] !== (black ? 'q' : 'Q') || document.querySelector('.st-split'))) return 'merge destination';
        if (kind === 'linked-loss' && (m.s.b[sq(45)] || document.querySelector('.st-split'))) return 'surviving partner';
        if (kind === 'scorch' && document.querySelector('.st-fire')?.textContent !== (name === 'second' ? '2/2' : '1/2')) return 'wrong count';
        if (document.documentElement.scrollWidth > innerWidth) return 'overflow';
        return 'ok';
      }, entry, black, reducedMotion);
      assert.equal(result, 'ok', tag + ' ' + name + ' ' + JSON.stringify(result) + JSON.stringify(page.errors()));
      if (!reducedMotion || ['split', 'ash', 'second'].includes(name)) {
        await page.screenshot(path.join(shots, 'board-' + tag + '-' + name + '.png'));
      }
      assert.ok(await page.eval(() => {
        CM.fx.clear();
        return CM.fx.count() === 0 && !document.querySelector('.fx-board') &&
          !document.getAnimations().some(a => a.id.startsWith('cm-board-')) &&
          [...document.querySelectorAll('.pc:not(.is-ghost,.is-gone)')].every(n => getComputedStyle(n).opacity === '1');
      }), tag + ' clear ' + name);
    }
    assert.ok(page.clean(), JSON.stringify(page.errors()));
    console.log('PASS ' + tag + ' ' + cases.length + ' scenes and cleanup');
  });
}
(async () => {
  await run(390, 844, false, false);
  await run(1366, 768, true, false);
  await run(844, 390, false, true);
  await run(390, 844, true, true);
})().catch(e => { console.error(e); process.exitCode = 1; });
