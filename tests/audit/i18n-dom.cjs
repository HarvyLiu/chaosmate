'use strict';
// Browser coverage for docs/design/i18n.md section 6.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');

const url = pathToFileURL(path.join(__dirname, '..', '..', 'index.html')).href;
const sizes = [
  {width: 390, height: 844, mobile: true, touch: true},
  {width: 1440, height: 900},
  // Check the scrollable hand spread at the compact landscape breakpoint.
  {width: 844, height: 390, mobile: true, touch: true, spread: true},
];
const shots = process.env.CM_I18N_SHOTS;
const roomCode = 'BDFG';
const screensOnly = process.argv.includes('--screens-only');
const failures = new Set();
let checks = 0;

function scan(selector, chinese, fixtureCode) {
  const root = document.querySelector(selector);
  if (!root) throw new Error('Missing audit scope: ' + selector);
  const allow = /\b(?:Chaosmate|EN)\b/g;
  const languageLabels = new Set([CM.t('lang.toggle'), CM.t('lang.name.en')]);
  const overflowTargets = '.cm-card__name, .cm-card__rule, .inspect__name, .inspect__rule, .ch__say, .ch__steps li, .ch__why, .ch__fine li, button, .title__credit a, .bar__name, .bar__army, .cm-dialog__title, .cl-deck__name, .cl-row__name, .deck-slot__seat, .mo-banner__band, .mo-gesture__face, .online__title, .online__code, .online__error';
  const problems = new Set();
  const visit = el => {
    const css = getComputedStyle(el);
    if (css.display === 'none' || css.visibility === 'hidden' || el.matches('script, style, template, svg')) return;
    const label = el.className.split(/\s+/)[0] || el.tagName.toLowerCase();
    function checkText(str) {
      let text = el.matches('[data-title], [data-share-code]') && el.closest('.online')
        ? str.replace(fixtureCode, '') : str;
      if (el.closest('.title__credit')) text = text.replace(/\b(?:HarvyLiu|GitHub)\b/g, '');
      if (chinese && !languageLabels.has(str.trim()) && /[A-Za-z]{3,}/.test(text.replace(allow, ''))) {
        problems.add(label + ' English: ' + str.trim());
      }
    }
    for (const node of el.childNodes) {
      // The title wordmark splits Chaosmate across decorative letter spans.
      if (node.nodeType === Node.TEXT_NODE && !el.closest('.title__logo')) checkText(node.textContent);
    }
    for (const key of ['aria-label', 'title', 'placeholder']) checkText(el.getAttribute(key) || '');
    for (const pseudo of ['::before', '::after']) {
      const content = getComputedStyle(el, pseudo).content;
      if (content.startsWith('"')) checkText(content);
    }
    // Composite hitboxes contain animated art and extended touch targets.
    // Measure the text inside them separately.
    const decorativeBox = el.matches('.visually-hidden, .cm-inspect .cm-dialog__title, .title-card, .hand__slot, .cl-tile__hit, .cl-tile__info, .mo-gesture');
    if (!decorativeBox && el.matches(overflowTargets) && el.clientWidth && el.clientHeight) {
      const x = el.scrollWidth - el.clientWidth;
      const y = el.scrollHeight - el.clientHeight;
      const scrolls = value => /^(auto|scroll)$/.test(value);
      const edge = el.matches('.btn') ? Number.parseFloat(css.getPropertyValue('--btn-edge')) || 0 : 0;
      // Ellipsis is intentional for tight English deck names. The Chinese
      // draft is short enough to show the actual names in those same rows.
      const ellipsis = !chinese && css.textOverflow === 'ellipsis';
      if ((x > 1 && !scrolls(css.overflowX) && !ellipsis) || (y > Math.max(1, edge) && !scrolls(css.overflowY))) {
        problems.add(label + ' overflow ' + x + ',' + y + ': ' + el.textContent.trim().slice(0, 70));
      }
    }
    for (const child of el.children) visit(child);
  };
  visit(root);
  return [...problems];
}

async function run(size, lang) {
  const chinese = lang === 'zh-TW';
  const tag = lang + ' ' + size.width + 'x' + size.height;
  await cdp.run(url, {...size, lang}, async page => {
    const ready = ' && !document.documentElement.classList.contains("is-transitioning")';
    const go = async (name, params) => {
      await page.eval((n, p) => CM.shell.go(n, p), name, params ?? null);
      await page.waitFor('CM.shell.current() === ' + JSON.stringify(name) + ready);
    };
    const click = selector => page.eval(s => document.querySelector(s).click(), selector);
    const check = async (name, selector = '#screen', shot = false) => {
      await page.waitFor('document.querySelector(' + JSON.stringify(selector) + ')');
      for (const problem of await page.eval(scan, selector, chinese, roomCode)) failures.add(tag + ' ' + name + ' ' + problem);
      if (shots && size.mobile && shot && (chinese || name === 'menu' || name.startsWith('draw-') || name.startsWith('random-room-'))) {
        await page.wait(420);
        await page.screenshot(path.join(shots, size.width + '-' + (chinese ? '' : 'en-') + name + '.png'));
      }
      checks++;
    };
    const close = async () => {
      await page.key('Escape');
      await page.waitFor('!document.querySelector("#dialog[open]")');
    };
    const dialog = '#dialog[open]';
    await page.waitFor('window.CM?.shell?.current() === "title"' + ready);
    assert.deepEqual(await page.eval('[innerWidth, innerHeight, CM.i18n.lang()]'), [size.width, size.height, lang]);
    await check('title', '#screen', true);
    assert.deepEqual(await page.eval(() => [...document.querySelector('.title__credit').children].map(el => el.textContent)),
      chinese ? ['由 HarvyLiu 製作', '到 GitHub 參與專案'] : ['Made by HarvyLiu', 'Contribute on GitHub']);
    await go('setup');
    await check('setup', '#screen', true);
    await go('collection');
    await check('collection', '#screen', true);
    if (size.mobile && !size.spread) {
      await click('.cl-deck__handle');
      await page.waitFor('document.querySelector(".cl.is-sheet-open")');
      await check('deck', '.cl-deck', true);
    }

    if (!size.spread && screensOnly) {
      await page.eval('CM.inspect("chaos"); true');
      await check('chaos-inspect', dialog, true);
      await close();
    } else if (!size.spread) {
      // Run the real demo sequence with shorter holds and animations. Capture
      // each caption when the running player marks its corresponding dot.
      await page.eval(() => {
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (...args) {
          const animation = animate.apply(this, args);
          if (this.closest('.ch__stage')) animation.playbackRate = 20;
          return animation;
        };
        const timeout = window.setTimeout;
        window.setTimeout = (fn, delay, ...args) => timeout(fn, delay === 40 && document.querySelector('#dialog[open] .ch__stage') ? 1 : delay, ...args);
      });
      for (const id of await page.eval('Object.keys(cards)')) {
        await page.eval(id => CM.inspect(id) && true, id);
        await check(id + '-inspect', dialog, id === 'dragon');
        const captions = await page.eval(() => new Promise((resolve, reject) => {
          const stage = document.querySelector('#dialog .ch__stage');
          const read = stage.querySelector('[data-say]');
          const dots = stage.querySelector('[data-dots]');
          const result = new Map();
          const timer = setTimeout(() => {
            observer.disconnect();
            reject(new Error('Demo did not finish'));
          }, 8000);
          function capture() {
            const i = [...dots.children].findIndex(dot => dot.classList.contains('is-on'));
            if (i >= 0) {
              result.set(i, {text: read.textContent, x: read.scrollWidth - read.clientWidth, y: read.scrollHeight - read.clientHeight});
            } else if (result.size && result.size === dots.children.length) {
              // The player clears the dots only after the full demo and
              // its final hold finish and playback loops.
              clearTimeout(timer);
              observer.disconnect();
              resolve([...result.values()]);
            }
          }
          const observer = new MutationObserver(capture);
          observer.observe(stage, {subtree: true, childList: true, attributes: true, attributeFilter: ['class']});
          capture();
        }));
        for (const {text, x, y} of captions) {
          if (x > 1 || y > 1 || (chinese && /[A-Za-z]{3,}/.test(text))) failures.add(tag + ' ' + id + ' caption ' + JSON.stringify({text, x, y}));
        }
        await close();
      }
    }

    await page.eval(() => {
      CM.settings.set({preset: 'Unhinged'});
      if (!CM.session.start()) throw new Error('Could not start local match');
      CM.match.hands.White = ['watch', 'mask', 'boots', 'duel', 'tower', 'echo', 'leap'];
    });
    await go('table');
    await page.waitFor('document.querySelector(".hand__slot .cm-card__name")');
    await check('table', '#screen', true);
    if (size.spread) {
      await click('[data-hand-open]');
      await check('spread', '.hand.is-spread', true);
      await page.key('Escape');
      await page.waitFor('!document.querySelector(".hand.is-spread")');
      await click('[data-menu]');
      await check('menu', dialog, true);
      assert.ok(await page.eval(() => {
        const b = document.querySelector('[data-request-draw]');
        const offer = b.getBoundingClientRect(), resign = b.previousElementSibling.getBoundingClientRect();
        const menu = b.closest('dialog');
        return offer.top >= resign.bottom && offer.left === resign.left && menu.scrollHeight <= menu.clientHeight + 1;
      }), 'Request draw sits below Resign in landscape');
      return;
    }
    await click('[data-laws-pill]');
    await check('laws', dialog, true);
    await close();
    await click('[data-menu]');
    await check('menu', dialog, true);
    assert.deepEqual(await page.eval(() => {
      const b = document.querySelector('[data-request-draw]');
      const r = b.getBoundingClientRect();
      const resign = b.previousElementSibling;
      return [resign.textContent, b.textContent, b.disabled, r.left >= 0 && r.right <= innerWidth && r.top >= resign.getBoundingClientRect().bottom];
    }), chinese ? ['認輸', '提議和棋', false, true] : ['Resign', 'Request draw', false, true]);
    if (chinese) {
      const {before, after} = await page.eval(() => {
        // The clock runs while the Menu is open. Take both readings in
        // one turn so a normal tick cannot land between snapshots.
        const state = () => ({
          board: CM.match.s.b.slice(),
          clocks: {...CM.match.clocks},
          bar: document.querySelector('.bar__name').textContent,
          hand: document.querySelector('.hand__slot .cm-card__name').textContent,
          menu: document.querySelector('.mo-menu__note').textContent,
        });
        const before = state();
        document.querySelector('.mo-menu__lang [data-lang="en"]').click();
        return {before, after: state()};
      });
      await page.waitFor('CM.i18n.lang() === "en" && document.querySelector("#dialog[open].mo-menu-dialog")');
      for (const key of ['board', 'clocks']) assert.deepEqual(after[key], before[key], key + ' unchanged by language switch');
      for (const key of ['bar', 'hand', 'menu']) assert.notEqual(after[key], before[key], key + ' switches language');
      await click('.mo-menu__lang [data-lang="zh-TW"]');
    }
    await click('[data-request-draw]');
    await check('draw-confirm', '#dialog[open].mo-draw-dialog', true);
    assert.equal(await page.eval('document.querySelector("#dialog-title").textContent'), chinese ? '黑方，接受和棋嗎？' : 'Black, accept a draw?');
    await click('.mo-draw-dialog .btn--quiet');
    await page.waitFor('!document.querySelector("#dialog[open]") && !CM.match.drawOffer');
    await page.eval('CM.session.select(52); CM.session.select(36); true');
    await page.waitFor('document.querySelector("#dialog[open].mo-curtain.is-ready")');
    await check('curtain', '#dialog[open].mo-curtain', true);
    await page.click('.mo-curtain__go');
    await page.waitFor('CM.match.phase === "play" && !document.querySelector("#dialog[open]")');
    await page.eval('CM.bus.emit("world", {id: "race", replaced: "duel"}); true');
    await check('world', '.mo-banner', true);
    await page.waitFor('!document.querySelector(".mo-banner")');
    await page.eval(() => {
      CM.session.start();
      CM.session.duelMode('picks');
      CM.match.s.mode = 'duel';
      CM.match.s.b[35] = 'P';
      CM.match.s.b[12] = '';
      CM.match.s.b[28] = 'p';
      CM.match.hands.White = ['boots'];
      CM.match.hands.Black = ['watch'];
      CM.session.select(35);
      CM.session.select(28);
    });
    await check('duel', '#dialog[open].mo-duel', true);
    await page.eval('CM.session.quit(); true');
    await page.waitFor('!document.querySelector("#dialog[open]")');
    await go('setup');
    await page.eval(() => {
      CM.session.start();
      CM.match.s.b[14] = 'P';
      CM.match.s.b[6] = '';
    });
    await go('table');
    await page.eval('CM.session.select(14); CM.session.select(6); true');
    await check('promotion', '.mo-promo', true);
    await page.key('Escape');
    await page.eval('CM.session.resign(); true');
    await check('game-over', '#dialog[open].mo-over-dialog', true);
    await check('winning-bar', '.bar.is-winner');
    await click('#dialog.mo-over-dialog .btn--quiet');
    await page.waitFor('CM.shell.current() === "title" && !document.querySelector("#dialog[open]")' + ready);

    await go('setup');
    await page.eval('CM.settings.set({clock:"game", format:"Bullet"}); CM.session.start(); true');
    await go('table');
    await click('[data-menu]');
    assert.equal(await page.eval('document.querySelector(".mo-menu__note").textContent'),
      chinese ? '白方走完第一步後開始計時。' : "Clocks start after White's first move.");
    assert.equal(await page.eval('document.querySelectorAll(".bar.is-running").length'), 0);
    await click('[data-request-draw]');
    await click('.mo-draw-dialog .btn--primary');
    await check('draw-result', '#dialog[open].mo-over-dialog', true);
    assert.equal(await page.eval('document.querySelector(".mo-over__how").textContent'), chinese ? '雙方同意和棋' : 'By agreement');
    assert.equal(await page.eval('CM.moments.describe(REPETITION_DRAW).lead'), chinese ? '三次重複局面' : 'By threefold repetition');
    await click('#dialog.mo-over-dialog .btn--quiet');
    await page.waitFor('CM.shell.current() === "title" && !document.querySelector("#dialog[open]")' + ready);

    // Online layout uses the real screens with controlled transport responses.
    await page.eval(() => {
      CM.online.state = () => ({state: 'closed'});
      CM.online.create = () => new Promise(resolve => { window.finishCreate = resolve; });
      CM.online.join = async () => ({ok: false, error: {code: 'gone'}});
      CM.online.joinRandom = async () => ({ok: false, error: {code: 'no_waiting_rooms'}});
    });
    await go('online', {mode: 'create'});
    await check('create', '#screen', true);
    await click('[data-create]');
    await page.eval(code => {
      window.room = {state: 'lobby', code, seat: 'White', lobby: {host: 'White', randomOpponents: false, seats: {White: {taken: true}}}};
      CM.online.state = () => window.room;
      window.finishCreate({ok: true});
    }, roomCode);
    await page.waitFor('document.querySelector("[data-share-code]").textContent === ' + JSON.stringify(roomCode));
    await check('share-code', '#screen', true);
    await page.eval(() => document.querySelector('[data-allow-random]').scrollIntoView({block: 'center'}));
    await check('random-room-opt-in', '[data-random-opponents]', true);
    await page.eval(() => {
      window.room.lobby.seats.Black = {taken: true, ready: true};
      CM.bus.emit('net', {state: 'lobby'});
    });
    await check('lobby', '#screen', true);
    await go('title');
    await page.eval(() => { CM.online.state = () => ({state: 'closed'}); });
    await go('online', {mode: 'join'});
    await check('join', '#screen', true);
    await page.eval(code => {
      document.querySelector('[data-code]').value = code;
      document.querySelector('[data-form]').requestSubmit();
    }, roomCode);
    await page.waitFor('document.querySelector("[data-code-error]").textContent.length > 0');
    await check('join-error', '#screen', true);
    await go('online', {mode: 'random-join'});
    await check('random-room-nickname', '#screen', true);
    await click('.online [data-join]');
    await page.waitFor('document.querySelector("[data-note-text]").textContent === CM.t("online.random-join.none")');
    await check('random-room-empty', '#screen', true);
    assert.deepEqual(page.errors().exceptions, []);
  });
  console.log(tag + ' scanned');
}

(async () => {
  if (shots) fs.mkdirSync(shots, {recursive: true});
  for (const size of sizes) {
    const results = await Promise.allSettled(['zh-TW', 'en'].map(lang => run(size, lang)));
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }
  assert.equal(failures.size, 0, 'Layout findings (listed above)');
  console.log('PASS i18n DOM: ' + checks + (screensOnly ? ' screen checks' : ' screen and card checks'));
})().catch(err => {
  for (const failure of failures) console.error(failure);
  console.error(err);
  process.exitCode = 1;
});
