'use strict';
// Usage: node tests/audit/deck-sharing.cjs [http://127.0.0.1:8000/]
const assert = require('node:assert/strict');
const os = require('node:os'), path = require('node:path');
const {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');

const file = pathToFileURL(path.resolve(__dirname, '../../index.html')).href;
const shots = process.env.CM_DECK_SHOTS || path.join(os.tmpdir(), 'opencode', 'v3');
const cancel = '#dialog .cm-dialog__actions button';
const feedback = '#dialog [role=status]';
const share = '[data-share-deck]';
let checks = 0;
function equal(actual, expected, note) { assert.deepEqual(actual, expected, note); checks++; }

async function exercise(url, mobile, sharedCode) {
  const prefix = mobile ? 'zh-TW-phone' : 'en-desktop';
  return cdp.run(url, mobile ? {width: 390, height: 844, mobile: true, touch: true, lang: 'zh-TW'}
    : {width: 1440, height: 900}, async page => {
    const wait = expr => page.waitFor(expr, 5000);
    const screen = name => wait(`window.CM?.shell?.current() === '${name}' && !document.documentElement.classList.contains('is-transitioning')`);
    const text = selector => page.eval(sel => document.querySelector(sel).textContent, selector);
    const message = (key, vars) => page.eval((k, v) => CM.t('collection.share.' + k, v), key, vars);
    const tell = async (key, vars) => equal(await text(feedback), await message(key, vars), key);
    const deck = (seat = 'White') => page.eval(s => CM.decks.get(s), seat);
    const raw = () => page.eval(() => localStorage.cmDecks);
    const prefs = () => page.eval(() => localStorage['cm.settings']);
    const closed = () => wait('!document.querySelector("dialog[open]")');
    async function press(selector) {
      await page.eval(sel => document.querySelector(sel).scrollIntoView({block: 'center'}), selector);
      await wait(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)}), r = el.getBoundingClientRect();
        return r.width && r.height && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      })()`);
      const {x, y} = await page.center(selector);
      await (mobile ? page.tap(x, y) : page.mouse(x, y, 'click'));
    }
    async function paste(code) {
      await page.eval(() => {
        const field = document.querySelector('#cl-import-code');
        field.focus();
        field.select();
      });
      await page.send('Input.insertText', {text: code});
    }
    async function preview(code) { await paste(code); await press('[data-preview-code]'); }
    async function openShare() {
      if (mobile) await press('[data-handle]');
      await press(share);
      await wait('document.querySelector("dialog[open].is-in")');
    }
    const exportValue = () => page.eval(() => document.querySelector('#cl-export-code').value);

    await screen('title');
    equal(await page.eval(() => {
      CM.settings.set({clock: 'game', format: 'Blitz', preset: 'Standard'});
      const white = CM.decks.key('White'), black = CM.decks.key('Black');
      localStorage.cmDecks = JSON.stringify({[white]: ['boots', 'swap', 'watch'], [black]: ['tin']});
      CM.decks.reload();
      return JSON.stringify([CM.decks.get('White'), CM.decks.get('Black')]);
    }), JSON.stringify([['boots', 'watch'], ['tin']]), 'saved draft keeps cards after Treaty and keeps Tin Soldier');
    await page.eval(() => {
      CM.settings.set({clock: 'game', format: 'Blitz', preset: 'Standard'});
      CM.decks.randomize('White', () => .27);
      CM.decks.randomize('Black', () => .73);
    });
    const original = await deck(), black = await deck('Black'), settings = await prefs();
    await press('[data-go="setup"]');
    await screen('setup');
    if (mobile) await press('[data-mode="solo"]');
    await press('[data-edit="White"]');
    await screen('collection');
    if (mobile) {
      equal(await page.eval(() => !document.querySelector('.cl-seats') &&
        document.querySelector('.cl-deck__name').textContent === CM.t('setup.deck.yours')), true, 'Solo names the sole destination Your deck');
      await openShare();
    } else {
      await page.eval(s => document.querySelector(s).focus(), share);
      await page.key('Enter');
    }
    equal(await text('#dialog-title'), await message('title'), 'localized dialog title');
    equal(await page.eval(() => [...document.querySelectorAll('#dialog button')]
      .filter(el => el.getBoundingClientRect().width).every(el => el.getBoundingClientRect().height >= 44)), true, 'dialog buttons have 44 px targets');
    const fullCode = await exportValue();
    equal(fullCode, 'CM1:' + original.join(','), 'full deck export order and copies');
    await page.eval(deny => {
      Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
        async writeText(text) {
          if (deny) throw new DOMException('denied', 'NotAllowedError');
          window.copiedDeck = text;
        }
      }});
    }, mobile);
    await press('[data-copy-code]');
    if (mobile) {
      await tell('manual');
      equal(await page.eval(() => {
        const field = document.activeElement;
        return field.value.slice(field.selectionStart, field.selectionEnd);
      }), fullCode, 'clipboard failure focuses and selects the complete code');
      await page.wait(400);
      await page.screenshot(path.join(shots, `deck-share-${prefix}-export.png`));
    } else {
      await tell('copied');
      equal(await page.eval(() => copiedDeck), fullCode, 'clipboard receives the complete code');
    }
    const canonical = sharedCode || 'CM1:boots,watch,boots';
    const incoming = mobile ? canonical.replace(/^CM1:/, 'cm1:') : canonical;
    const padded = '  ' + incoming + '\n';
    if (mobile) {
      await press('[data-import]');
      await preview(padded);
    } else {
      await page.eval(() => document.querySelector('[data-export]').focus());
      await page.key('Tab');
      await page.key('Enter');
      equal(await page.eval(() => document.activeElement.id), 'cl-import-code', 'keyboard Import focuses input');
      await paste(padded);
      await page.key('Tab');
      await page.key('Enter');
    }
    const destination = '[data-deck-preview] h3';
    equal(await text(destination), await message('destination', {deck: await text('.cl-deck__name')}), 'preview names the active draft');
    equal(await page.eval(() => document.activeElement.tagName), 'H3', 'preview receives focus');
    equal(await text('[data-deck-preview] li'), await page.eval(() => CM.t('collection.share.card', {name: CM.cardName('boots'), n: 2})), 'localized duplicate count');
    equal(await page.eval(() => document.querySelector('[data-deck-preview]').textContent.includes('3/10')), true, 'unfinished deck slot count');
    equal(await page.eval(() => {
      const dialog = document.querySelector('#dialog'), rect = dialog.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && dialog.scrollWidth <= dialog.clientWidth;
    }), true, 'dialog fits horizontally');
    await page.wait(400);
    equal(await page.eval(() => document.querySelector('[data-deck-preview]').textContent.includes('i18n-ok')), false, 'no markup comments in visible preview');
    await page.screenshot(path.join(shots, `deck-share-${prefix}-preview.png`));
    equal(await deck(), original, 'preview leaves draft intact');
    const beforeCancel = await raw();
    if (mobile) await press(cancel);
    else await page.key('Escape');
    await closed();
    equal(await page.eval(s => document.activeElement.matches(s), share), true, 'cancel returns focus to Share deck');
    equal(await raw(), beforeCancel, 'cancel leaves storage intact');

    await press(share);
    await press('[data-import]');
    await preview(incoming);
    await press('[data-replace-deck]');
    await closed();
    equal(await deck(), ['boots', 'watch', 'boots'], 'save preserves exact order and duplicate count');
    equal(await deck('Black'), black, 'save preserves other seat');
    equal(await prefs(), settings, 'save preserves match settings');
    if (mobile) await press('[data-handle]');
    await press('[data-back]');
    await screen('setup');
    equal(await page.eval(() => document.querySelector('[data-start]').disabled), true, 'unfinished draft disables Setup Start');
    await page.send('Page.reload');
    await screen('title');
    equal(await deck(), ['boots', 'watch', 'boots'], 'saved deck persists after reload');
    equal(await deck('Black'), black, 'other draft persists after reload');
    equal(await prefs(), settings, 'preferences persist after reload');
    if (mobile) return;

    await page.eval(() => CM.shell.go('collection', {seat: 'White', back: 'setup'}));
    await screen('collection');
    await openShare();
    const unfinishedExport = await exportValue();
    equal(unfinishedExport, incoming, 'exact unfinished round trip');
    await press('[data-import]');
    const invalid = [
      ['CM9:boots', 'version'],
      ['CM1:boots,,watch', 'syntax'],
      ['xx' + ' '.repeat(1023), 'length', {max: 1024}],
      ['CM1:bogus', 'unknown', {id: 'bogus'}],
      ['CM1:swap,boots', 'rule', {name: 'Treaty of Two Crowns', reason: 'Temporarily disabled'}],
      ['CM1:boots,boots,boots', 'rule', {name: 'Rain Boots', reason: 'Copy limit'}],
      ['CM1:boots,boots,watch,watch,tiptoe,relay', 'rule', {name: 'Moon Courier', reason: 'Normal limit'}],
      ['CM1:' + Array(11).fill('boots').join(','), 'size', {size: 10}]
    ];
    for (const [code, key, vars] of invalid) {
      await preview(code);
      await tell(key, vars);
      equal(await page.eval(() => document.querySelector('[data-deck-preview]').hidden), true, 'invalid draft cannot be confirmed');
    }
    equal(await deck(), ['boots', 'watch', 'boots'], 'invalid pastes preserve the draft');

    await preview('CM1:duel');
    await page.eval(() => CM.settings.set({preset: 'Chaos'}));
    await press('[data-replace-deck]');
    equal(await text(feedback), [await message('changed'), await message('rule', {name: 'Trial by Combat', reason: 'Outside preset'})].join(' '), 'changed preset rejects stale world');
    await page.eval(() => CM.settings.set({preset: 'Standard'}));
    await preview(fullCode);
    await page.eval(() => CM.decks.remove('White', 'watch'));
    await press('[data-replace-deck]');
    await tell('changed');
    equal(await deck(), ['boots', 'boots'], 'first click after a same-draft edit only refreshes preview');
    await page.eval(() => document.querySelector('[data-seat=Black]').click());
    await press('[data-replace-deck]');
    await tell('changed');
    equal(await text(destination), "Replace Black's deck?", 'seat change refreshes destination');
    equal(await deck('Black'), black, 'first click after seat change preserves destination');
    await page.eval(() => {
      const disk = JSON.parse(localStorage.cmDecks);
      disk[CM.decks.key('Black')] = ['watch'];
      localStorage.cmDecks = JSON.stringify(disk);
    });
    await press('[data-replace-deck]');
    await tell('changed');
    equal(await deck('Black'), ['watch'], 'disk changes refresh preview before writing');

    const beforeFailure = await raw();
    await page.eval(() => {
      window.storeDecks = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'cmDecks') throw new DOMException('full', 'QuotaExceededError');
        return window.storeDecks.call(this, key, value);
      };
    });
    await press('[data-replace-deck]');
    await tell('save');
    equal(await deck('Black'), ['watch'], 'write failure preserves in-memory draft');
    equal(await raw(), beforeFailure, 'write failure preserves saved draft');
    await page.eval(() => {
      Storage.prototype.setItem = window.storeDecks;
      const disk = JSON.parse(localStorage.cmDecks);
      disk[CM.decks.key('White')] = ['tiptoe'];
      localStorage.cmDecks = JSON.stringify(disk);
    });
    await press('[data-replace-deck]');
    await closed();
    equal(await deck('Black'), original, 'successful retry restores the complete deck in order');
    equal(await deck(), ['tiptoe'], 'retry keeps a newer draft saved for the other seat');
    await openShare();
    equal(await exportValue(), fullCode, 'exact full round trip');
    await press('[data-import]');
    await preview('CM1:');
    await press('[data-replace-deck]');
    await closed();
    await openShare();
    equal(await exportValue(), 'CM1:', 'exact empty round trip');
    equal(await deck('Black'), [], 'empty list is saved as a draft');
    equal(await deck(), ['tiptoe'], 'Black replacements leave the White draft alone');
    equal(page.exceptions, [], 'no page exceptions');
    return unfinishedExport;
  });
}

(async () => {
  const code = await exercise(file, false);
  await exercise(process.argv[2] || file, true, code);
  console.log(`Deck sharing audit passed ${checks} checks`);
})().catch(error => { console.error(error); process.exitCode = 1; });
