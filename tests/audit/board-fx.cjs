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
  ['shield', {42: 'N'}, 42, 27, 'tin', [], null, 492],
  ['taunt', {42: 'N'}, 42, 27, 'cloak', [], null, 512],
  ['charm', {43: 'Q'}, 43, 35, 'potion', [], null, 481],
  ['gun', {60: '', 45: 'K'}, 45, 37, 'blunder', [], null, 493],
  ['repel', {42: 'N', 27: 'b'}, 42, 27, null, [], null, 171]
];

async function run(width, height, black, reducedMotion) {
  const tag = width + (black ? '-black' : '-white') + (reducedMotion ? '-reduced' : '');
  await cdp.run(url, {width, height, mobile: width < 900, reducedMotion}, async page => {
    await page.waitFor('CM.shell.current() === "title"', 5000);
    await page.eval(() => {
      CM.fx.enable(true);
      CM.sound.set('off');
      CM.session.start();
      CM.session.settle = () => true;
      return CM.shell.go('table');
    });
    await page.waitFor('CM.shell.current() === "table" && !document.documentElement.classList.contains("is-transitioning")');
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
