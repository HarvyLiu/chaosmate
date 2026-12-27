'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');

const url = pathToFileURL(path.join(__dirname, '..', '..', 'index.html')).href;
const shots = process.env.CM_SNIPER_SHOTS || path.join(os.tmpdir(), 'opencode', 'v3');
const sq = name => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);

async function pass(page) {
  await page.waitFor('CM.match.phase === "handoff" && !!document.querySelector(".mo-curtain.is-ready .mo-curtain__go")');
  await page.click('.mo-curtain__go');
  await page.waitFor('CM.match.phase === "play" && !document.getElementById("dialog").open');
}
async function audit(lang) {
  const chinese = lang === 'zh-TW';
  await cdp.run(url, {width: 390, height: 844, mobile: true, touch: chinese, reducedMotion: chinese, lang}, async page => {
    await page.waitFor('window.CM?.shell?.current() === "title"');
    await page.eval(() => {
      CM.settings.set({clock: 'game', format: 'Blitz', preset: 'Standard'});
      CM.session.start();
      const m = CM.match;
      m.hands.White = ['sniper'];
      m.hands.Black = ['watch'];
      m.decks.White.length = m.decks.Black.length = 0;
      m.s.b.fill('');
      m.s.rights = '';
      Object.assign(m.s.b, {0:'k', 6:'r', 23:'p', 58:'B', 63:'K'});
      CM.shell.go('table');
    });
    await page.waitFor('CM.shell.current() === "table" && !document.documentElement.classList.contains("is-transitioning")');
    assert.ok(await page.eval((from, to) => CM.session.submit({t:'move',from,to,card:'sniper'}), sq('c1'), sq('g5')));
    assert.equal(await page.eval(() => CM.session.boardView().b[30]), 'B');
    await page.waitFor('document.querySelector(".mo-curtain.is-ready")?.textContent.includes(CM.t("table.sniper.played"))');
    await page.wait(300);
    await page.screenshot(path.join(shots, 'sniper-handoff-390-' + lang + '.png'));
    await pass(page);
    await page.eval((from) => { CM.session.arm(0); CM.session.select(from); }, sq('g8'));
    assert.ok(await page.eval((from, to) => {
      const a = document.querySelector('[data-sq="' + from + '"]'), b = document.querySelector('[data-sq="' + to + '"]');
      return CM.session.boardView().b[to] === '' && !document.querySelector('[data-pieces] [data-p="B"]') &&
        !a.classList.contains('is-last') && !b.classList.contains('is-last') &&
        b.getAttribute('aria-label').startsWith(CM.t('table.sq.empty', {sq:'g5'})) &&
        [...document.querySelectorAll('.mv__t')].some(row => row.textContent === '??');
    }, sq('c1'), sq('g5')), 'incoming seat sees an empty square and redacted history');
    assert.ok(await page.eval(to => CM.session.targets().all.includes(to), sq('g3')), 'the rook hint crosses the unseen bishop');
    const clock = await page.eval(() => CM.match.clocks.Black);
    await page.click('[data-sq="' + sq('g3') + '"]');
    await page.waitFor('document.getElementById("toast").textContent.includes(CM.t("online.err.illegal"))');
    assert.ok(await page.eval(clock => CM.match.history.length === 1 && CM.match.hands.Black[0] === 'watch' &&
      CM.match.phase === 'play' && CM.match.clocks.Black < clock, clock), 'a rejected attempt keeps the clock and card');
    await page.screenshot(path.join(shots, 'sniper-table-390-' + lang + '.png'));
    await page.eval(() => CM.session.arm(-1));
    await page.click('[data-sq="' + sq('h6') + '"]');
    assert.equal(await page.eval(to => CM.session.targets().all.includes(to), sq('g5')), false);
    await page.click('[data-sq="' + sq('g5') + '"]');
    await page.waitFor('CM.match.history.length === 2');
    await pass(page);
    assert.equal(await page.eval(to => CM.match.s.b[to], sq('g5')), 'p');

    await page.eval(() => { CM.session.quit(); CM.shell.go('collection', {seat:'White', back:'setup'}); });
    await page.waitFor('CM.shell.current() === "collection" && !document.documentElement.classList.contains("is-transitioning")');
    await page.eval(() => document.querySelector('.cl-tile[data-id="sniper"]').scrollIntoView({block:'center'}));
    await page.click('.cl-tile[data-id="sniper"] .cl-tile__info');
    await page.waitFor('document.querySelector("#dialog[open] .ch__why")?.textContent === CM.t("help.sniper.why")');
    assert.ok(await page.eval(() => {
      const snapshots = CM.cardHelp.simulate('sniper').events.filter(e => e.t === 'snapshot');
      return !snapshots[0].board.includes('B') && snapshots[2].board.includes('B') && !snapshots[3].board.includes('B');
    }), 'the demo shows disappearance, check reveal and renewed concealment');
    await page.waitFor('Number(getComputedStyle(document.querySelector("#dialog[open]")).opacity) === 1');
    await page.wait(450);
    await page.eval(() => document.querySelector('#dialog .ch__why').scrollIntoView({block:'center'}));
    await page.screenshot(path.join(shots, 'sniper-help-390-' + lang + '.png'));
    assert.ok(page.clean(), JSON.stringify(page.errors()));
    console.log(lang + ' passed Sniper table and Collection at 390 px');
  });
}

(async () => {
  fs.mkdirSync(shots, {recursive:true});
  for (const lang of ['en', 'zh-TW']) await audit(lang);
})().catch(error => { console.error(error); process.exitCode = 1; });
