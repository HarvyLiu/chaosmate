'use strict';
// Collection audit (writer E). Loads index.html from file://, opens the collection through CM.shell and
// drives it with real mouse, keyboard and touch input. Checks overflow at five sizes, add/remove, quota
// reasons, seat tabs, filters, tile identity, inspect + focus return, long-press, back to setup and a
// reduced-motion run. Screenshots go to %TEMP%\opencode\v3\. Usage: node tests/audit/collection.cjs
const path = require('node:path'), os = require('node:os'), {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const root = path.join(__dirname, '..', '..');
const URL = pathToFileURL(path.join(root, 'index.html')).href;
const SHOTS = path.join(process.env.TEMP || os.tmpdir(), 'opencode', 'v3');
let passed = 0, last = '';
function ok(cond, msg) { if (!cond) throw new Error(msg); passed++; last = msg; }
const problems = page => { const e = page.errors(); return [...e.exceptions, ...e.console, ...e.log, ...e.failed]; };
const anyDialogOpen = '!!document.querySelector("dialog[open]")';

async function openCollection(options, params) {
  const page = await cdp.open(URL, options);
  await page.waitFor('window.CM && CM.shell && CM.shell.current() && !document.documentElement.classList.contains("is-transitioning")', 5000);
  await page.eval(() => { localStorage.clear(); CM.decks.reload(); CM.settings.set({clock: 'game', format: 'Blitz', preset: 'Standard'}); });
  await page.eval(p => CM.shell.go('collection', p), params || {seat: 'White', back: 'setup'});
  await page.waitFor('CM.shell.current() === "collection" && !document.documentElement.classList.contains("is-transitioning")', 3000);
  await page.wait(150);
  return page;
}
function overflow() {
  const de = document.documentElement, w = innerWidth;
  const wide = [...document.querySelectorAll('#screen *')].filter(el => {
    const r = el.getBoundingClientRect();
    return r.width && (r.right > w + 1 || r.left < -1) && !el.closest('.cl-chips') && getComputedStyle(el).position !== 'fixed';
  }).length;
  return {scroll: de.scrollWidth > w || document.body.scrollWidth > w, wide};
}
const deckLen = seat => `CM.decks.get("${seat}").length`;
const visibleTiles = () => [...document.querySelectorAll('.cl-tile')].filter(t => !t.hidden && t.getBoundingClientRect().width).map(t => t.dataset.id);
const tileCenter = (page, id) => page.center(`.cl-tile[data-id="${id}"] .cl-tile__hit`);
async function scrollTileIntoView(page, id) {
  await page.eval(i => document.querySelector(`.cl-tile[data-id="${i}"]`).scrollIntoView({block: 'center'}), id);
  await page.wait(50);
}
async function clickTile(page, id) { await scrollTileIntoView(page, id); const {x, y} = await tileCenter(page, id); await page.mouse(x, y, 'click'); }

async function desktop() {
  const page = await openCollection({width: 1440, height: 900});
  try {
    ok(await page.eval('document.querySelectorAll(".cl-tile").length') === 45, '45 tiles');
    ok(await page.eval(() => {
      const treaty = document.querySelector('.cl-tile[data-id=swap]');
      return treaty.classList.contains('is-out') &&
        treaty.querySelector('.cl-tile__cap').textContent === CM.t('collection.why.disabled') &&
        CM.decks.pool().includes('tin');
    }), 'Treaty remains visible with its disable reason while Tin Soldier is available');
    ok(await page.eval(() => ['tin', 'phoenix'].map(id => document.querySelector(`.cl-tile[data-id="${id}"]`).dataset.rank).join() === '4,1'),
      'Tin Soldier is Legendary and Ashen Foal is Rare in Collection');
    const o = await page.eval(overflow);
    ok(!o.scroll && !o.wide, '1440x900 overflow ' + JSON.stringify(o));
    ok(await page.eval('document.querySelector(".cl-deck__name").textContent') === "White's deck", 'deck name');
    ok(await page.eval(`document.querySelector("[data-n]").textContent === String(${deckLen('White')})`), 'deck count shown');
    const cardW = await page.eval('document.querySelector(".cl-tile .cm-card").getBoundingClientRect().width');
    ok(cardW >= 150 && cardW <= 190, 'card ~170 px wide: ' + cardW);
    await page.screenshot(path.join(SHOTS, 'collection-1440x900.png'));
    // Tile anatomy: equal 32 px gaps, no ribbon, 28 px info button on the art's top-right, pill "Change".
    const anat = await page.eval(() => {
      const cardsEl = [...document.querySelectorAll('.cl-tile:not([hidden]) .cm-card')].map(c => c.getBoundingClientRect());
      const below = cardsEl.find(r => r.top > cardsEl[0].bottom);
      const info = document.querySelector('.cl-tile[data-id=boots] .cl-tile__info').getBoundingClientRect();
      const art = document.querySelector('.cl-tile[data-id=boots] .cm-card__art').getBoundingClientRect();
      const band = document.querySelector('.cl-tile[data-id=boots] .cm-card__band').getBoundingClientRect();
      const btn = document.querySelector('.cl-tile[data-id=boots] .cl-tile__info'), hitW = parseFloat(getComputedStyle(btn, '::before').width);
      const cx = art.left + art.width / 2, cy = art.top + art.height / 2, hitAtCentre = document.elementFromPoint(cx, cy);
      const change = document.querySelector('[data-setup]');
      return {col: Math.round(cardsEl[1].left - cardsEl[0].right), row: Math.round(below.top - cardsEl[0].bottom),
        flags: document.querySelectorAll('.cl-tile__flag').length, infoW: Math.round(info.width),
        infoInBand: info.left > band.left + band.width / 2 && info.right <= band.right + 1 && Math.abs((info.top + info.bottom) / 2 - (band.top + band.bottom) / 2) < 2,
        hitW, artCentreFree: !btn.contains(hitAtCentre), noHidden: getComputedStyle(document.querySelector('.cl-tile .cm-card__no')).visibility === 'hidden',
        change: change.classList.contains('btn') && getComputedStyle(change).textDecorationLine === 'none'};
    });
    ok(anat.col === 32 && anat.row === 32, 'equal 32 px gaps both ways ' + JSON.stringify(anat));
    ok(anat.flags === 0 && anat.infoW === 20 && anat.infoInBand && anat.noHidden, 'single count pill; 20 px info button in the rarity band replaces the number ' + JSON.stringify(anat));
    ok(anat.hitW === 44 && anat.artCentreFree, 'info hit area is 44 px and leaves the art centre to the card ' + JSON.stringify(anat));
    ok(anat.change, '"Change" is a quiet pill button');

    // Hover: hit slot keeps its box, caption appears, the visual lifts.
    const before = await page.eval('JSON.stringify(document.querySelector(".cl-tile[data-id=boots] .cl-tile__hit").getBoundingClientRect())');
    const c = await tileCenter(page, 'boots');
    await page.mouse(c.x, c.y, 'move'); await page.wait(250);
    await page.mouse(c.x + 1, c.y + 1, 'move'); await page.wait(50);
    const hover = await page.eval(() => {
      const t = document.querySelector('.cl-tile[data-id=boots]');
      return {box: JSON.stringify(t.querySelector('.cl-tile__hit').getBoundingClientRect()), cap: t.querySelector('.cl-tile__cap').textContent,
        op: getComputedStyle(t.querySelector('.cl-tile__cap')).opacity, tf: getComputedStyle(t.querySelector('.cl-tile__visual')).transform, hovered: t.querySelector('.cl-tile__hit').matches(':hover')};
    });
    ok(hover.hovered && hover.box === before, 'hover keeps hit slot box');
    ok(hover.op === '1' && hover.cap === 'Deck full', 'hover caption shows reason: ' + hover.cap);
    ok(/matrix\(1, 0, 0, 1, 0, -4\)/.test(hover.tf), 'visual lifts 4 px: ' + hover.tf);
    const jank = await page.jank(400);
    console.log(`  hover: worst main-thread work ${jank.worstWork} ms, rAF max ${jank.rafMax} ms (info)`);
    ok(jank.worstWork < 50, 'hover main-thread work per frame < 50 ms: ' + jank.worstWork);

    // Identity: tiles survive all adds/removes.
    await page.mutations.start(['.cl-tile', '.cl-tile__hit', '.cl-tile__visual', '.cl-chip', '.cl-deck']);
    // Remove via rows until the deck is empty.
    for (let i = 0; i < 12 && await page.eval(deckLen('White')); i++) { await page.click('.cl-row'); await page.wait(60); }
    ok(await page.eval(deckLen('White')) === 0, 'removed every card via rows');
    ok(await page.eval('!document.querySelector(".cl-rows__empty").hidden && document.querySelectorAll(".cl-row").length === 0'), 'empty deck message');
    ok(await page.eval('document.querySelector(".cl-status").textContent') === 'Add 10 more cards', 'status says how many are missing');
    // Add until copy limit, then until the Normal quota.
    await clickTile(page, 'boots');
    ok(await page.eval('!!document.querySelector(".cl-ghost")'), 'ghost flies to the deck');
    await page.wait(120);
    await clickTile(page, 'boots');
    await page.wait(400);
    ok(await page.eval('!document.querySelector(".cl-ghost")'), 'ghost removed after <= 350 ms');
    ok(await page.eval('CM.decks.get("White").filter(x => x === "boots").length') === 2, 'two copies added');
    ok(await page.eval('document.querySelector(".cl-row-slot[data-id=boots] .cl-row__count").textContent') === '\u00d72', 'row shows \u00d72');
    ok(await page.eval('document.querySelector(".cl-tile[data-id=boots]").classList.contains("is-in") && document.querySelector(".cl-tile[data-id=boots] .cl-tile__num").textContent === "2/2"'), 'tile counter 2/2 and In deck marker');
    await clickTile(page, 'boots');
    await page.wait(60);
    ok(await page.eval('document.querySelector(".cl-tile[data-id=boots] .cl-tile__cap").textContent') === 'Copy limit', 'copy limit reason in caption');
    ok(/Copy limit/.test(await page.eval('document.getElementById("toast").textContent')), 'copy limit reason in toast');
    ok(await page.eval(deckLen('White')) === 2, 'blocked add changes nothing');
    for (const id of ['watch', 'watch', 'tiptoe']) { await clickTile(page, id); await page.wait(80); }
    ok(await page.eval('document.querySelector("[data-quota=\'0\'] .cl-quota__num").textContent') === '5/5', 'Normal quota 5/5');
    await clickTile(page, 'relay'); await page.wait(60);
    ok(await page.eval('document.querySelector(".cl-tile[data-id=relay] .cl-tile__cap").textContent') === 'Normal limit', 'Normal limit reason shown');
    await clickTile(page, 'leap'); await page.wait(380);
    ok(await page.eval(deckLen('White')) === 6, 'rare added after normal quota');
    ok(await page.eval('[...document.querySelectorAll(".cl-row-slot")].map(r => r.dataset.id).join()') === 'watch,boots,tiptoe,leap', 'rows sorted by rarity then name');
    // Keyboard add: Enter on a focused tile.
    await page.eval('document.querySelector(".cl-tile[data-id=feint] .cl-tile__hit").focus()');
    await page.key('Enter'); await page.wait(380);
    ok(await page.eval(deckLen('White')) === 7, 'Enter on a tile adds');
    await page.eval('document.querySelector(".cl-grid").scrollTop = 0'); await page.mouse(5, 890, 'move'); await page.wait(200);
    await page.screenshot(path.join(SHOTS, 'collection-building-1440x900.png'));
    const m = await page.mutations.stop();
    ok(Object.values(m).every(n => n === 0), 'no tile/chip/panel nodes removed: ' + JSON.stringify(m));

    // Seat tabs.
    await page.click('[data-seat="Black"]'); await page.wait(250);
    ok(await page.eval('document.querySelector(".cl-deck__name").textContent') === "Black's deck", 'Black tab shows Black deck');
    ok(await page.eval(`document.querySelector("[data-n]").textContent === String(${deckLen('Black')}) && ${deckLen('Black')} === 10`), 'Black deck is the starter');
    ok(await page.eval('document.querySelectorAll(".cl-row-slot").length') === await page.eval('new Set(CM.decks.get("Black")).size'), 'Black rows');
    await page.click('[data-seat="White"]'); await page.wait(250);
    ok(await page.eval('document.querySelector("[data-n]").textContent') === '7', 'White tab back to 7');

    // Filters and search.
    await page.click('[data-filter="1"]'); await page.wait(50);
    const rare = await page.eval(visibleTiles);
    ok(rare.length === 10 && await page.eval(ids => ids.every(id => cards[id][0] === 1), rare), 'Rare chip narrows the grid: ' + rare.length);
    // Kind chips (cards-v2 section 3): All + six kinds with counts; rarity and kind combine; Movement opens the piece row.
    const kinds = await page.eval('[...document.querySelectorAll("[data-kind]")].map(b => b.textContent.trim())');
    ok(JSON.stringify(kinds) === JSON.stringify(['All', 'Movement 23', 'Status 7', 'Board 5', 'Hand 3', 'Tempo 3', 'Worlds 4']), 'Kind chips with counts: ' + kinds.join(', '));
    ok(await page.eval('!!document.querySelector(".cl-kinds .glide-thumb")'), 'Kind chips glide');
    await page.click('[data-kind="Hand"]'); await page.wait(400);
    ok(JSON.stringify(await page.eval(visibleTiles)) === '["found"]', 'Rare + Hand shows Lost and Found only');
    await page.click('[data-filter="2"]'); await page.wait(400);
    ok(JSON.stringify(await page.eval(visibleTiles)) === '["pickpocket"]', 'Epic + Hand shows Pickpocket only');
    await page.click('[data-filter="3"]'); await page.wait(400);
    ok(await page.eval('document.querySelector(".cl-empty").textContent === "No Mythic Hand cards." && !document.querySelector(".cl-empty").hidden'), 'empty text names both filters');
    await page.click('[data-filter="-1"]');
    ok(await page.eval('document.querySelector("[data-pieces]").hidden'), 'piece row hidden outside Movement');
    await page.click('[data-kind="Movement"]'); await page.wait(400);
    ok(await page.eval('!document.querySelector("[data-pieces]").hidden && document.querySelectorAll("[data-piece]").length === 8 && document.querySelectorAll("[data-piece] .chessman").length === 6'), 'Movement shows the piece row (All, six chessmen, Any)');
    await page.click('[data-piece="b"]'); await page.wait(400);
    ok(JSON.stringify((await page.eval(visibleTiles)).sort()) === '["anchor","mask","mirror","slip"]', 'Bishop narrows Movement to the four bishop cards');
    await page.click('[data-kind="Worlds"]'); await page.wait(400);
    ok((await page.eval(visibleTiles)).length === 4 && await page.eval('document.querySelector("[data-pieces]").hidden && document.querySelector("[data-piece=\'\']").getAttribute("aria-pressed") === "true"'), 'another kind clears the piece and hides its row');
    await page.click('[data-kind=""]'); await page.wait(400);
    ok((await page.eval(visibleTiles)).length === 45, 'Kind All shows every card');
    await page.eval('document.querySelector("[data-search]").focus()');
    for (const ch of 'boots') await page.key(ch);
    await page.wait(50);
    ok(JSON.stringify(await page.eval(visibleTiles)) === '["boots"]', 'search narrows to Rain Boots');
    await page.key('Escape'); await page.wait(50);
    ok((await page.eval(visibleTiles)).length === 45, 'Escape clears the search');
    // Jester (cards-v2): a seventh rank chip with the harlequin dot; it filters to Changeling, Here Be Dragons, Love Potion, Plague Rat and Split Crown.
    ok(await page.eval('document.querySelectorAll(".cl-chip[data-filter]").length') === 8 && await page.eval('document.querySelectorAll(".cl-quota__item").length') === 7, 'seven rarity chips (plus All) and seven quota items');
    await page.click('[data-filter="6"]'); await page.wait(400);
    ok(JSON.stringify((await page.eval(visibleTiles)).sort()) === '["changeling","dragon","plague","potion","split"]', 'Jester chip filters to the five Jester cards');
    ok(await page.eval(() => { const d = document.querySelector('[data-filter="6"] .cl-chip__dot'), band = document.querySelector('.cl-tile[data-id=changeling] .cm-card__band'); return getComputedStyle(d).backgroundImage.includes('conic-gradient') && getComputedStyle(band).backgroundImage.includes('conic-gradient'); }), 'Jester chip dot and card band use the harlequin');
    await page.click('[data-filter="-1"]'); await page.wait(300);

    // Inspect via the info button, Escape restores focus.
    await page.eval('document.querySelector("[data-info=mask]").scrollIntoView({block: "center"}); document.querySelector("[data-info=mask]").focus()');
    await page.key('Enter');
    await page.waitFor(anyDialogOpen, 2000);
    ok(await page.eval('!!document.querySelector("dialog[open] [data-card=mask]")'), 'inspect shows the card');
    ok(await page.eval('!!document.querySelector("dialog[open] .ch__stage .mb") && /copies in White/.test(document.querySelector("dialog[open] .inspect__extra").textContent)'), 'inspect shows How it plays and the copies in the deck');
    await page.wait(400);
    await page.screenshot(path.join(SHOTS, 'collection-inspect-1440x900.png'));
    await page.key('Escape');
    await page.waitFor('!' + anyDialogOpen, 2000);
    ok(await page.eval('document.activeElement === document.querySelector("[data-info=mask]")'), 'Escape restores focus to the info button');

    // Settings change: cards outside the preset move to the dimmed group without node churn.
    await page.mutations.start(['.cl-tile', '.cl-row-slot']);
    await page.eval('CM.settings.set({preset: "Chaos"})'); await page.wait(300);
    const out = await page.eval(() => {
      const outs = [...document.querySelectorAll('.cl-tile.is-out')], heading = document.querySelector('[data-group="out"]');
      const top = heading.getBoundingClientRect().top;
      return {n: outs.length, worlds: outs.filter(t => cards[t.dataset.id][0] === 5).length, below: outs.every(t => t.getBoundingClientRect().top > top), shown: !heading.hidden,
        summary: document.querySelector('.cl-summary__text').textContent, off: document.querySelectorAll('.cl-quota__item.is-off').length};
    });
    ok(out.n === 5 && out.worlds === 4 && out.below && out.shown, 'Chaos: four worlds and Treaty in the Unavailable group ' + JSON.stringify(out));
    ok(out.summary === 'Blitz \u00b7 Chaos \u00b7 10-card decks' && out.off === 1, 'summary and quotas follow settings');
    ok(await page.eval(() => { CM.decks.remove('White', 'changeling'); return CM.decks.add('White', 'changeling') && CM.decks.get('White').includes('changeling'); }), 'a Chaos-preset deck can hold the Jester card');
    await page.eval('CM.settings.set({preset: "Unhinged"})'); await page.wait(300);
    ok(await page.eval('[...document.querySelectorAll(".cl-tile.is-out")].map(t => t.dataset.id).sort().join() === "chaos,swap"'), 'Unhinged: Pandemonium and Treaty are unavailable');
    await page.eval('CM.settings.set({preset: "Chaos"})'); await page.wait(300);
    await page.eval('document.querySelector("[data-group=out]").scrollIntoView({block: "start"})'); await page.wait(100);
    await page.screenshot(path.join(SHOTS, 'collection-chaos-1440x900.png'));
    await page.eval('CM.settings.set({clock: "move", deckSize: 20, preset: "Standard"})'); await page.wait(300);
    ok(await page.eval('document.querySelector(".cl-summary__text").textContent') === 'Standard \u00b7 Full Table \u00b7 20-card decks', 'summary follows the Standard deck size');
    await page.eval('CM.settings.set({clock: "game", preset: "Standard"})'); await page.wait(300);
    const churn = await page.mutations.stop();
    ok(churn['.cl-tile'] === 0, 'settings change keeps tile nodes: ' + JSON.stringify(churn));
    ok(await page.eval('[...document.querySelectorAll(".cl-tile.is-out")].map(t => t.dataset.id).join() === "swap" && !document.querySelector("[data-group=out]").hidden'), 'Standard: only Treaty is unavailable');

    // Reset to starter (confirm) then back to setup with an updated status.
    await page.click('[data-reset]');
    await page.waitFor(anyDialogOpen, 2000); await page.wait(380);
    await page.click('dialog[open] .btn--danger');
    await page.waitFor('!' + anyDialogOpen, 2000);
    ok(await page.eval(deckLen('White')) === 10 && await page.eval('document.querySelector(".cl-status").textContent') === 'Ready', 'reset to starter -> Ready');
    await page.click('.cl-row'); await page.wait(300);
    ok(await page.eval(deckLen('White')) === 9, 'one card removed before going back');
    await page.click('[data-back]');
    await page.waitFor('CM.shell.current() === "setup" && !document.documentElement.classList.contains("is-transitioning")', 3000);
    const setupText = await page.eval('document.getElementById("screen").textContent.replace(/\\s+/g, " ")');
    ok(/9\s*\/\s*10/.test(setupText), 'setup shows the updated White deck (9/10): ' + setupText.slice(0, 160));
    ok(problems(page).length === 0, 'page errors: ' + problems(page).join('\n'));
  } finally { await page.close(); }
}

async function sizes() {
  const list = [
    {width: 1280, height: 720}, {width: 1366, height: 768, shot: true},
    {width: 844, height: 390, mobile: true, touch: true, shot: true}, {width: 390, height: 844, mobile: true, touch: true, shot: true}
  ];
  for (const s of list) {
    const page = await openCollection(s);
    try {
      const tag = `${s.width}x${s.height}`;
      const o = await page.eval(overflow);
      ok(!o.scroll && !o.wide, `${tag} overflow ${JSON.stringify(o)}`);
      const lay = await page.eval(() => {
        const g = document.querySelector('.cl-grid').getBoundingClientRect(), d = document.querySelector('.cl-deck').getBoundingClientRect();
        const xs = new Set([...document.querySelectorAll('.cl-tile')].slice(0, 6).map(t => Math.round(t.getBoundingClientRect().left)));
        return {deckVisible: d.top < innerHeight && d.height > 40, cols: xs.size, gridH: g.height, cardW: document.querySelector('.cl-tile .cm-card').getBoundingClientRect().width};
      });
      ok(lay.deckVisible && lay.gridH > 120, `${tag} deck panel and grid visible ${JSON.stringify(lay)}`);
      if (s.width === 390) ok(lay.cols === 2, '390 px shows 2 columns: ' + lay.cols);
      if (s.shot) await page.screenshot(path.join(SHOTS, `collection-${tag}.png`));
      if (s.width === 844) {
        const t = await page.eval(() => {
          const chips = document.querySelector('.cl-chips'), tog = document.querySelector('[data-search-toggle]').getBoundingClientRect();
          const last = document.querySelector('[data-filter="6"]').getBoundingClientRect();
          return {scrolls: chips.scrollWidth > chips.clientWidth || last.right <= chips.getBoundingClientRect().right - 20, clear: chips.getBoundingClientRect().right <= tog.left, toggle: tog.width >= 44,
            input: !!document.querySelector('[data-search]').getClientRects().length, sheet: document.querySelector('.cl-deck__body').inert,
            mask: getComputedStyle(chips).maskImage !== 'none'};
        });
        ok(t.scrolls && t.clear && t.toggle && !t.input && t.mask, '844: chips fit or scroll under a faded edge, clear of the search icon ' + JSON.stringify(t));
        ok(t.sheet, '844: deck is a collapsed sheet');
        // Last chip reachable by scrolling the chip row.
        await page.eval('document.querySelector("[data-filter=\'6\']").scrollIntoView({inline: "nearest", block: "nearest"})'); await page.wait(50);
        await page.tap(...Object.values(await page.center('[data-filter="6"]'))); await page.wait(80);
        ok(await page.eval('document.querySelector("[data-filter=\'6\']").getAttribute("aria-pressed")') === 'true', '844: Jester chip reachable and works');
        // Compact: Kind is one button opening a popover with the kind and piece rows.
        ok(await page.eval('getComputedStyle(document.querySelector("[data-kindbar]")).display === "none"'), '844: Kind rows folded away');
        await page.tap(...Object.values(await page.center('[data-filter="-1"]'))); await page.wait(80);
        await page.tap(...Object.values(await page.center('[data-kind-toggle]'))); await page.wait(120);
        ok(await page.eval('getComputedStyle(document.querySelector("[data-kindbar]")).display === "grid" && document.querySelector("[data-kind-toggle]").getAttribute("aria-expanded") === "true"'), '844: Kind button opens the popover');
        await page.tap(...Object.values(await page.center('[data-kind="Movement"]'))); await page.wait(400);
        await page.tap(...Object.values(await page.center('[data-piece="n"]'))); await page.wait(400);
        ok((await page.eval(visibleTiles)).length === 4 && await page.eval('document.querySelector("[data-kind-toggle]").textContent === "Kind: Movement"'), '844: Movement + Knight in the popover; the button names the kind');
        await page.screenshot(path.join(SHOTS, 'collection-kind-844x390.png'));
        const kb = await page.eval(() => { const r = document.querySelector('[data-kindbar]').getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight && r.left >= 0; });
        ok(kb, '844: popover inside the screen');
        await page.key('Escape'); await page.wait(80);
        ok(await page.eval('!document.querySelector(".cl").classList.contains("is-kind-open")'), '844: Escape closes the popover');
        await page.tap(...Object.values(await page.center('[data-kind-toggle]'))); await page.wait(120);
        await page.tap(...Object.values(await page.center('[data-kind=""]'))); await page.wait(400);
        ok(!(await page.eval('document.querySelector(".cl").classList.contains("is-kind-open")')) && (await page.eval(visibleTiles)).length === 45, '844: Kind All shows every card and closes the popover');
        await page.tap(...Object.values(await page.center('[data-filter="-1"]'))); await page.wait(80);
        await page.tap(...Object.values(await page.center('[data-search-toggle]'))); await page.wait(80);
        ok(await page.eval('document.activeElement === document.querySelector("[data-search]") && document.querySelector("[data-search-toggle]").getAttribute("aria-expanded") === "true"'), '844: search icon expands and focuses the field');
        for (const ch of 'moon') await page.key(ch);
        await page.wait(50);
        ok((await page.eval(visibleTiles)).length === 2, '844: search filters (Moon Courier, Moon Ferry)');
        await page.screenshot(path.join(SHOTS, 'collection-search-844x390.png'));
        await page.key('Escape'); await page.key('Escape'); await page.wait(80);
        ok(await page.eval('document.activeElement === document.querySelector("[data-search-toggle]") && !document.querySelector(".cl").classList.contains("is-search-open")'), '844: Escape clears then collapses search');
        await page.tap(...Object.values(await page.center('[data-handle]'))); await page.wait(450);
        ok(await page.eval('document.querySelector(".cl").classList.contains("is-sheet-open")'), '844: handle opens the deck sheet');
        const rows = await page.eval('[...document.querySelectorAll(".cl-row")].filter(r => { const b = r.getBoundingClientRect(), l = document.querySelector(".cl-rows").getBoundingClientRect(); return b.top >= l.top - 1 && b.bottom <= l.bottom + 1; }).length');
        ok(rows >= 5, '844: sheet shows at least 5 whole rows: ' + rows);
        await page.screenshot(path.join(SHOTS, 'collection-sheet-844x390.png'));
        await page.key('Escape'); await page.wait(450);
      }
      if (s.width === 390) {
        ok(/^Deck\s*10\/10/.test(await page.eval('document.querySelector("[data-handle]").textContent.trim()')), 'sheet handle shows Deck 10/10');
        ok(await page.eval('document.querySelector(".cl-deck__body").inert'), 'collapsed sheet body is inert');
        // Long-press inspects without adding.
        await page.eval('CM.decks.remove("White", CM.decks.get("White")[0])');
        await page.wait(300);
        await scrollTileIntoView(page, 'mask');
        const c = await tileCenter(page, 'mask');
        await page.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: c.x, y: c.y}]});
        await page.wait(650);
        await page.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
        await page.waitFor(anyDialogOpen, 2000);
        await page.wait(300);
        ok(await page.eval('!!document.querySelector("dialog[open] [data-card=mask]")') && await page.eval(deckLen('White')) === 9, 'long-press inspects and does not add');
        await page.screenshot(path.join(SHOTS, 'collection-longpress-390x844.png'));
        await page.key('Escape');
        await page.waitFor('!' + anyDialogOpen, 2000);
        // Tap adds.
        await page.tap(c.x, c.y); await page.wait(400);
        ok(await page.eval(deckLen('White')) === 10, 'tap adds on touch');
        await page.tap(...Object.values(await page.center('[data-handle]'))); await page.wait(450);
        ok(await page.eval('document.querySelector(".cl").classList.contains("is-sheet-open") && !document.querySelector(".cl-deck__body").inert'), 'handle opens the sheet');
        await page.screenshot(path.join(SHOTS, 'collection-sheet-390x844.png'));
        await page.key('Escape'); await page.wait(450);
        ok(await page.eval('!document.querySelector(".cl").classList.contains("is-sheet-open")'), 'Escape closes the sheet');
      }
      ok(problems(page).length === 0, `${tag} page errors: ` + problems(page).join('\n'));
    } finally { await page.close(); }
  }
}

async function reduced() {
  const page = await openCollection({width: 1440, height: 900, reducedMotion: true});
  try {
    await page.eval('window.__anims = []; const orig = Element.prototype.animate; Element.prototype.animate = function (k, o) { window.__anims.push(JSON.stringify(k).slice(0, 60)); return orig.call(this, k, o); }');
    await page.click('.cl-row'); await page.wait(50);
    await clickTile(page, 'boots'); await page.wait(50);
    await clickTile(page, 'boots'); await page.wait(50); // blocked: Deck full / copy limit
    ok(await page.eval(deckLen('White')) === 10, 'reduced motion: remove + add complete');
    ok(await page.eval('document.querySelector(".cl-tile[data-id=boots]").classList.contains("is-told") && getComputedStyle(document.querySelector(".cl-tile[data-id=boots] .cl-tile__hit")).outlineStyle === "solid"'), 'reduced motion: refusal shows an outline');
    const anims = await page.eval('window.__anims.filter(a => a.includes("transform"))');
    ok(anims.length === 0, 'reduced motion: no transform animations ' + anims.join(' | '));
    ok(await page.eval('!document.querySelector(".cl-ghost")'), 'reduced motion: no ghost');
    ok(problems(page).length === 0, 'reduced page errors: ' + problems(page).join('\n'));
  } finally { await page.close(); }
}

(async () => {
  await desktop();
  await sizes();
  await reduced();
  console.log(`PASS collection ${passed} checks; screenshots in ${SHOTS}`);
})().catch(e => { console.error(`FAIL collection after ${passed} checks (last passed: ${last}): ${e.message}`); process.exit(1); });
