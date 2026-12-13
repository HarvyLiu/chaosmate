'use strict';
// Split Crown through the hand, board buttons and Effects at phone sizes.
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const url = pathToFileURL(path.join(__dirname, '..', '..', 'index.html')).href;
const shots = process.argv[2] || path.join(os.tmpdir(), 'opencode', 'v3');
const sq = name => `[data-sq="${'abcdefgh'.indexOf(name[0]) + 8 * (8 - Number(name[1]))}"]`;

async function tap(page, selector) {
  const point = await page.center(selector);
  assert.ok(await page.eval((s, {x, y}) => document.elementFromPoint(x, y)?.closest(s) === document.querySelector(s), selector, point), `${selector} is reachable`);
  await page.tap(point.x, point.y);
}

async function setBoard(page, {army = 'White', pieces, statuses = [], laws = [], hand = []}) {
  await page.eval(({army, pieces, statuses, laws, hand}) => {
    const at = name => 'abcdefgh'.indexOf(name[0]) + 8 * (8 - Number(name[1]));
    CM.fx.enable(false);
    CM.session.start({random: () => 0, now: () => 0});
    const M = CM.match;
    M.hands[army] = hand;
    M.s = {...start({table: 'unhinged'}), b: Array(64).fill(''), turn: army, rights: '', laws,
      status: statuses.map(([name, id]) => ({kind: 'split-link', at: at(name), id}))};
    for (const [name, piece] of Object.entries(pieces)) M.s.b[at(name)] = piece;
    CM.bus.emit('start', {format: M.format, preset: M.preset, clock: M.clock});
  }, {army, pieces, statuses, laws, hand});
  await page.waitFor('!document.querySelector("dialog[open]") && CM.match.phase === "play"', 4000);
}

async function check(size, lang) {
  await cdp.run(url, {...size, mobile: true, touch: true, lang}, async page => {
    await page.waitFor('CM.shell.current() === "title"', 5000);
    await page.eval(() => CM.shell.go('table'));
    await page.waitFor('CM.shell.current() === "table" && !document.documentElement.classList.contains("is-transitioning")', 5000);
    const prefix = `${lang}-${size.width}x${size.height}`;
    await setBoard(page, {pieces: {a1: 'K', d1: 'Q', e8: 'k', e4: 'q'}, hand: ['split']});
    await tap(page, '[data-hand-open]');
    await page.waitFor('document.querySelector(".hand__slot")?.getBoundingClientRect().width > 0', 2000);
    await page.wait(350);
    await tap(page, '.hand__slot');
    await page.waitFor('!!document.querySelector(".cm-inspect[open]")', 2000);
    assert.ok(await page.eval(() => {
      const d = document.querySelector('.cm-inspect');
      const bounds = d.getBoundingClientRect();
      const fine = [...d.querySelectorAll('.ch__fine li')].map(x => x.textContent).join(' ');
      return d.querySelector('.inspect__name').textContent === CM.cardName('split') &&
        d.querySelector('.ch__kind').textContent === CM.t('kind.Board') &&
        d.textContent.includes(CM.cardText('split')) &&
        fine.includes(CM.t('help.split.fine.1.text')) && fine.includes(CM.t('help.split.fine.3.text')) &&
        bounds.left >= -1 && bounds.right <= innerWidth + 1 && bounds.bottom <= innerHeight + 1 &&
        [...d.querySelectorAll('.cm-dialog__actions button')].every(b => b.getBoundingClientRect().height >= 40);
    }), 'Split Crown inspector fits with its localized rule and actions');
    await page.wait(400);
    await page.screenshot(path.join(shots, `split-inspect-${prefix}.png`));
    if (size.width === 390) {
      await page.eval(() => document.querySelector('.cm-inspect .ch__stage').scrollIntoView({block: 'center'}));
      await page.waitFor('document.querySelectorAll(".cm-inspect .mb__mark").length > 1', 5000);
      assert.equal(await page.eval('document.querySelector(".cm-inspect [data-say]").textContent'),
        await page.eval('CM.t("help.split.say.1")'), 'the animated demo shows the localized landing step and multiple targets');
      await page.screenshot(path.join(shots, `split-demo-${prefix}.png`));
    }
    await tap(page, '.cm-inspect .btn--primary');
    await page.waitFor('!document.querySelector("dialog[open]") && document.querySelector("[data-rule-details]").dataset.ruleId === "split"', 2000);
    assert.ok(await page.eval(() => {
      const [target] = document.querySelectorAll('.sq.is-card');
      return document.querySelectorAll('.sq.is-card').length === 1 && target.getAttribute('aria-label').includes(CM.t('table.split.cast')) &&
        document.querySelector('[data-obj-text]').textContent === CM.t('table.split.choose');
    }), 'only the legal queen is marked and named');
    await page.wait(400);
    await page.screenshot(path.join(shots, `split-target-${prefix}.png`));
    await tap(page, sq('e4'));
    assert.equal(await page.eval('CM.match.history.length'), 0, 'the opposing queen cannot be cast on');
    await tap(page, sq('d1'));
    assert.ok(await page.eval((queen, landing) => {
      const q = document.querySelector(queen), l = document.querySelector(landing);
      const targets = [...document.querySelectorAll('.sq.is-card.is-target')];
      return CM.match.phase === 'play' && CM.match.history.length === 0 && CM.session.armed() === 'split' &&
        !document.querySelector('[data-board]').classList.contains('is-flipped') &&
        q.classList.contains('is-sel') && q.getAttribute('aria-pressed') === 'true' && l.matches('.is-card.is-target') &&
        l.getAttribute('aria-label').includes(CM.t('table.split.landing')) &&
        targets.length === 29 && targets.every(n => Number(n.dataset.sq) >= 32 && !CM.match.s.b[n.dataset.sq]) &&
        document.querySelector('[data-obj-text]').textContent === CM.t('table.split.choose-landing') &&
        document.querySelector('[data-status]').textContent === CM.t('table.split.choose-landing');
    }, sq('d1'), sq('c2')), 'the first tap leaves the queen in place and marks only legal home-half landings');
    await page.screenshot(path.join(shots, `split-landing-${prefix}.png`));
    for (const name of ['a1', 'c5']) await tap(page, sq(name));
    assert.ok(await page.eval(sel => document.querySelector(sel).matches('.is-sel') && CM.match.history.length === 0, sq('d1')), 'an occupied or out-of-half square cannot cast');
    await tap(page, sq('d1'));
    assert.ok(await page.eval(sel => document.querySelector(sel).matches('.is-card.is-target:not(.is-sel)') &&
      document.querySelectorAll('.sq.is-card').length === 1, sq('d1')), 'tapping the selected queen returns to queen choice');
    await tap(page, sq('d1'));
    await tap(page, '[data-rule-details]');
    assert.ok(await page.eval(() => !CM.session.armed() && CM.match.selected === -1 &&
      CM.match.hands.White.includes('split') && !document.querySelector('.sq.is-card, .sq.is-sel')), 'Back cancels the cast and keeps the card');
    await tap(page, '[data-hand-open]');
    await page.waitFor('!!document.querySelector(".hand__slot")', 2000);
    await page.wait(350);
    await tap(page, '.hand__slot');
    await page.waitFor('!!document.querySelector(".cm-inspect[open]")', 2000);
    await page.wait(350);
    await tap(page, '.cm-inspect .btn--primary');
    await page.waitFor('!document.querySelector("dialog[open]")', 2000);
    await tap(page, sq('d1'));
    await tap(page, sq('c2'));
    await page.waitFor('CM.match.phase === "handoff" && document.querySelectorAll(".pc .st-split").length === 2', 3000);
    assert.ok(await page.eval(() => {
      const m = CM.match.history.at(-1);
      return square(m.from) === 'd1' && square(m.to) === 'c2' && m.split.at === m.to &&
        m.split.first !== m.split.second && CM.match.s.b[m.from] === m.split.first.toUpperCase() &&
        CM.match.s.b[m.to] === m.split.second.toUpperCase();
    }), 'the authority puts the two distinct rolled pieces on the ordered squares');
    await page.eval(() => CM.session.reveal());
    await page.waitFor('!document.querySelector("dialog[open]")', 3000);
    const effects = size.width > size.height ? '.tbl-control--landscape[data-effects-open]' : '.tbl-control--portrait[data-effects-open]';
    await tap(page, effects);
    assert.equal(await page.eval('document.querySelector("dialog .effect__title").textContent'), await page.eval(() => CM.t('effects.split.title', {n: 1})), 'other seat can inspect the public pair');
    await page.wait(400);
    await page.screenshot(path.join(shots, `split-effects-${prefix}.png`));
    await page.key('Escape');
    await page.waitFor('!document.querySelector("dialog[open]")', 3000);
    const moves = size.width > size.height ? '.tbl-control--landscape[data-moves-open]' : '.tbl-control--portrait[data-moves-open]';
    await tap(page, moves);
    assert.ok(await page.eval(() => {
      const m = CM.match.history.at(-1);
      return document.querySelector('dialog .mv__t').textContent === CM.t('table.split.history.cast',
        {from: square(m.from), to: square(m.to), firstPiece: m.split.first, secondPiece: m.split.second});
    }), 'Moves names both cast results in their actual squares');
    await page.key('Escape');
    await page.waitFor('!document.querySelector("dialog[open]")', 3000);

    await setBoard(page, {army: 'Black', pieces: {h8: 'k', d8: 'q', a1: 'K'}, hand: ['split']});
    await page.eval(sel => { CM.session.arm(0); document.querySelector(sel).focus(); }, sq('d8'));
    await page.key('Enter');
    await page.key('ArrowUp');
    assert.ok(await page.eval(sel => document.querySelector('[data-board]').classList.contains('is-flipped') &&
      document.activeElement.matches(sel + '.is-card.is-target') && CM.match.history.length === 0, sq('d7')),
    'arrow navigation reaches a legal landing in the flipped army home half');
    if (size.width === 390) await page.screenshot(path.join(shots, `split-black-landing-${prefix}.png`));
    await page.key('Escape');
    assert.ok(await page.eval(() => !CM.session.armed() && CM.match.selected === -1 &&
      CM.match.hands.Black.includes('split') && !document.querySelector('.sq.is-card')), 'Escape cancels the landing choice');
    await page.eval(sel => { CM.session.arm(0); document.querySelector(sel).focus(); }, sq('d8'));
    await page.key('Enter');
    await page.key('ArrowUp');
    await page.key('Space');
    assert.ok(await page.eval(() => {
      const m = CM.match.history.at(-1);
      return m?.action === 'cast' && m.army === 'Black' && square(m.to) === 'd7';
    }), 'Black casts from the keyboard');
    await page.waitFor('CM.match.phase === "handoff" && document.querySelector("dialog[open]")', 4000);
    await page.eval(() => CM.session.reveal());
    await page.waitFor('!document.querySelector("dialog[open]")', 3000);

    await setBoard(page, {pieces: {h2: 'K', d8: 'Q', b7: 'k', d7: 'p', a1: 'r', a2: 'r', a3: 'r'}, hand: ['split']});
    await page.eval('CM.session.arm(0)');
    await tap(page, sq('d8'));
    await tap(page, sq('b3'));
    assert.ok(await page.eval((unsafe, safe) => CM.match.history.length === 0 &&
      !document.querySelector(unsafe).matches('.is-card, .is-target') &&
      document.querySelector(safe).matches('.is-card.is-target') &&
      document.querySelectorAll('.sq.is-card').length === 6, sq('b3'), sq('b2')), 'only landings that block check are marked and accepted');

    const amb = {pieces: {a1: 'K', h8: 'k', b2: 'R', c2: 'N'}, statuses: [['b2', 3], ['c2', 3]], laws: ['understudy']};
    for (const choice of ['swap', 'merge']) {
      await setBoard(page, amb);
      await page.eval(sel => document.querySelector(sel).focus(), sq('b2'));
      await page.key('Enter');
      await page.key('ArrowRight');
      assert.ok(await page.eval(sel => document.activeElement.matches(sel + '.is-merge-target') &&
        document.activeElement.getAttribute('aria-label').includes(CM.t('table.split.either')), sq('c2')), 'arrow key reaches the ambiguous partner');
      await page.key('Enter');
      const actions = '#dialog .cm-dialog__actions';
      assert.ok(await page.eval(s => [...document.querySelectorAll(s + ' button')].slice(0, 2).map(b => b.textContent).join('|') ===
        ['merge', 'swap'].map(id => CM.t('table.split.' + id + '-button')).join('|'), actions), 'Merge and Swap have explicit localized actions');
      if (choice === 'merge') {
        await page.wait(400);
        await page.screenshot(path.join(shots, `split-choice-${prefix}.png`));
      }
      await tap(page, `${actions} button:nth-child(${choice === 'merge' ? 1 : 2})`);
      assert.ok(await page.eval(choice => choice === 'merge' ? CM.match.history.at(-1)?.action === 'merge' && CM.match.s.b[50] === 'Q' && !CM.match.s.b[49] :
        CM.match.s.b[50] === 'R' && CM.match.s.b[49] === 'N' && CM.match.s.status.filter(x => x.kind === 'split-link').length === 2, choice), `${choice} commits the intended action`);
      await page.waitFor('CM.match.phase === "handoff" && document.querySelector("dialog[open]")', 4000);
      await page.eval(() => CM.session.reveal());
      await page.waitFor('!document.querySelector("dialog[open]")', 3000);
      if (choice === 'merge') {
        await tap(page, moves);
        assert.equal(await page.eval('document.querySelector("dialog .mv__t").textContent'),
          await page.eval(() => CM.t('table.split.history.merge', {from: 'b2', to: 'c2', queenPiece: 'q'})), 'Moves shows both merge inputs and the queen destination');
        await page.key('Escape');
        await page.waitFor('!document.querySelector("dialog[open]")', 3000);
      }
    }

    await setBoard(page, {...amb, pieces: {...amb.pieces, c2: 'n'}});
    await tap(page, sq('b2'));
    assert.ok(await page.eval(sel => document.querySelector(sel).matches('.is-split-partner:not(.is-merge-target)') &&
      document.querySelector('[data-effects]').textContent.includes(CM.t('effects.split.mixed', {first: CM.t('effects.split.member', {sq: 'b2', ownerArmy: 'White', kindPiece: 'r'}),
        second: CM.t('effects.split.member', {sq: 'c2', ownerArmy: 'Black', kindPiece: 'n'})})), sq('c2')), 'mixed-army pair stays public and cannot merge');
    assert.ok(page.clean(), JSON.stringify(page.errors()));
    console.log(`PASS Split Crown ${prefix}`);
  });
}

(async () => {
  for (const lang of ['en', 'zh-TW']) {
    for (const size of [{width: 390, height: 844}, {width: 844, height: 390}]) await check(size, lang);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
