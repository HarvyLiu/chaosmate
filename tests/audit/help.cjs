'use strict';
// "How it plays" audit (docs/design/cards-v2.md section 4.4). Rules part (Node, no browser): every card in game.js has
// help, its kind is one of the six, every demo move is legal on the real engine (CM.cardHelp.simulate), captions are
// at most 90 characters, and no file holds U+FFFD. Browser part: every card's panel opens in the inspect dialog at
// 390x844, 844x390 and 1440x900 (and under reduced motion at 390 and 1440) with nothing overflowing; the player
// animates, pauses and stops when the dialog closes; reduced motion shows still boards and a step list.
// Usage: node tests/audit/help.cjs [--rules]   Screenshots go to %TEMP%\opencode\v3\.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), vm = require('node:vm'), {pathToFileURL} = require('node:url');
const root = path.join(__dirname, '..', '..');
const URL = pathToFileURL(path.join(root, 'index.html')).href;
const SHOTS = path.join(process.env.TEMP || os.tmpdir(), 'opencode', 'v3');
let passed = 0, last = '';
function ok(cond, msg) { if (!cond) throw new Error(msg); passed++; last = msg; }

function rules() {
  const ctx = vm.createContext({console});
  for (const f of ['game.js', 'app/i18n/i18n.js', 'app/i18n/en.js', 'app/ui/card-help.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, {filename: f});
  const r = vm.runInContext(`(() => {
    const H = CM.cardHelp, ids = Object.keys(cards), out = {ids, kinds: H.KINDS, missing: [], badKind: [], errors: [], count: {}, empty: [], icons: []};
    for (const id of ids) {
      const d = H.data[id];
      if (!d) { out.missing.push(id); continue; }
      if (!H.KINDS.includes(d.kind)) out.badKind.push(id + ':' + d.kind);
      out.count[d.kind] = (out.count[d.kind] || 0) + 1;
      if (!d.why || !d.fine.length || !d.demo) out.empty.push(id);
      for (const [ic, lab, t] of H.fineRows(id)) if (!ic || !lab || !t) out.icons.push(id);
      out.errors.push(...H.simulate(id).errors);
    }
    out.extra = Object.keys(H.data).filter(k => !cards[k]);
    return JSON.parse(JSON.stringify(out));
  })()`, ctx);
  ok(r.ids.length === 45, `45 cards in game.js (${r.ids.length})`);
  ok(r.missing.length === 0, 'every card has help: missing ' + r.missing.join(', '));
  ok(r.extra.length === 0, 'no help for cards that do not exist: ' + r.extra.join(', '));
  ok(JSON.stringify(r.kinds) === JSON.stringify(['Movement', 'Status', 'Board', 'Hand', 'Tempo', 'Worlds']), 'six kinds');
  ok(r.badKind.length === 0, 'every kind is one of the six: ' + r.badKind.join(', '));
  ok(r.empty.length === 0, 'every card has why, fine print and a demo: ' + r.empty.join(', '));
  ok(r.icons.length === 0, 'every fine-print row has an icon, label and text: ' + r.icons.join(', '));
  // Section 3 of the design: the 45 cards by kind.
  const want = {Movement: 23, Status: 7, Board: 5, Hand: 3, Tempo: 3, Worlds: 4};
  ok(Object.entries(want).every(([k, n]) => r.count[k] === n) && Object.keys(r.count).length === 6, 'kind counts match the design: ' + JSON.stringify(r.count));
  ok(r.errors.length === 0, 'every demo is legal on the engine, kings safe, captions <= 90:\n  ' + r.errors.join('\n  '));
  // Every status demo adds its own badge: the engine status kind shows in the snapshot after one of its moves.
  const BADGE = {tin: 'shield', cloak: 'taunt', duckling: 'cygnet', blunder: 'gun', snare: 'trap', potion: 'charm', plague: 'sick'};
  const seen = vm.runInContext(`(() => { const o = {}; for (const id of ${JSON.stringify(Object.keys(BADGE))}) o[id] = [...new Set(CM.cardHelp.simulate(id).events.filter(e => e.t === 'move').flatMap(e => e.status.map(x => x.kind)))]; return JSON.parse(JSON.stringify(o)); })()`, ctx);
  ok(Object.entries(BADGE).every(([id, k]) => seen[id].includes(k)), 'each status demo shows its badge kind on the board: ' + JSON.stringify(seen));
  // Here Be Dragons demo (stage 4): the knights fuse, the Dragon burns a pawn, two fireballs scorch it (through a pawn),
  // then a bishop takes it; a burn and a fireball leave the mover where it was.
  const dr = vm.runInContext(`(() => { const s = CM.cardHelp.simulate('dragon'), mv = s.events.filter(e => e.t === 'move');
    return JSON.parse(JSON.stringify({errors: s.errors, kinds: mv.map(e => e.effects.map(x => x.kind)), stay: mv.map(e => !!e.stay), n: mv.map(e => e.status.filter(x => x.kind === 'scorch').map(x => x.n)),
      fused: mv[0].after.filter(p => p === 'D').length, lost: mv[0].effects[0].lost, final: s.final.filter(p => p === 'd' || p === 'D').length})); })()`, ctx);
  ok(dr.errors.length === 0, 'dragon demo has no errors: ' + dr.errors.join(' | '));
  ok(JSON.stringify(dr.kinds) === '[["fuse"],["scorch"],["burn"],["scorch"],[],[]]', 'dragon demo: fuse, fireball, burn, fireball, king step, capture: ' + JSON.stringify(dr.kinds));
  ok(JSON.stringify(dr.stay) === '[false,true,true,true,false,false]', 'burn and fireball leave the mover in place: ' + JSON.stringify(dr.stay));
  ok(JSON.stringify(dr.n) === '[[],[1],[1],[2],[2],[]]' && dr.fused === 1 && dr.lost.length === 2 && dr.final === 0, 'dragon demo: scorch marks 1 then 2, the bishop takes the Dragon: ' + JSON.stringify(dr));
  const bad = ['app/ui/card-help.js', 'app/styles/card-help.css', 'app/screens/collection.js', 'app/ui/hand.js']
    .filter(f => fs.readFileSync(path.join(root, f), 'utf8').includes('�'));
  ok(bad.length === 0, 'no U+FFFD in ' + bad.join(', '));
  return r.ids;
}

// Every element inside the dialog stays inside it horizontally, and the dialog inside the viewport.
function fits() {
  const d = document.getElementById('dialog'), r = d.getBoundingClientRect(), body = d.querySelector('.cm-dialog__body');
  const out = [...d.querySelectorAll('*')].filter(el => {
    if (el.closest('.mb__pcs, .mb__fly, .mb__marks') || el.closest('.cm-dialog__title')) return false;
    const b = el.getBoundingClientRect();
    return b.width && (b.right > r.right + 1 || b.left < r.left - 1);
  }).map(el => el.className.baseVal != null ? el.className.baseVal : el.className).slice(0, 5);
  return {inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5, out,
    hscroll: body.scrollWidth > body.clientWidth + 1, actions: d.querySelector('.cm-dialog__actions').getBoundingClientRect().bottom <= r.bottom + 0.5};
}

async function browser(ids) {
  const cdp = require('./cdp.cjs');
  const sizes = [
    {tag: '390x844', width: 390, height: 844, mobile: true, touch: true},
    {tag: '844x390', width: 844, height: 390, mobile: true, touch: true},
    {tag: '1440x900', width: 1440, height: 900},
    {tag: '390x844-reduced', width: 390, height: 844, mobile: true, touch: true, reducedMotion: true},
    {tag: '1440x900-reduced', width: 1440, height: 900, reducedMotion: true}];
  for (const size of sizes) {
    const page = await cdp.open(URL, size);
    try {
      await page.waitFor('window.CM && CM.shell && CM.shell.current() && CM.cardHelp && !document.documentElement.classList.contains("is-transitioning")', 5000);
      const reduced = !!size.reducedMotion;
      if (reduced) await page.eval('window.__anims = 0; const o = Element.prototype.animate; Element.prototype.animate = function (k, p) { if (this.closest && this.closest("#dialog") && JSON.stringify(k).includes("transform")) window.__anims++; return o.call(this, k, p); }');
      for (const id of ids) {
        await page.eval(i => { CM.inspect(i); }, id);
        await page.waitFor('document.getElementById("dialog").open && document.querySelector("#dialog .ch__stage .mb")', 2000);
        await page.wait(40);
        const f = await page.eval(fits);
        ok(f.inside && !f.out.length && !f.hscroll && f.actions, `${size.tag} ${id}: panel fits (${JSON.stringify(f)})`);
        if (reduced) {
          const st = await page.eval(i => ({stills: document.querySelectorAll('#dialog .ch__stills .mb--still').length, steps: document.querySelectorAll('#dialog .ch__steps li').length,
            want: CM.cardHelp.simulate(i).captions.length, ctrl: !!document.querySelector('#dialog [data-pause]')}), id);
          ok(st.stills === 2 && st.steps === st.want && !st.ctrl, `${size.tag} ${id}: before/after stills and ${st.want} steps, no player controls (${JSON.stringify(st)})`);
        }
        await page.eval('document.querySelector("#dialog .cm-dialog__actions .btn").click()');
        await page.waitFor('!document.getElementById("dialog").open', 2000);
      }
      if (reduced) ok(await page.eval('window.__anims') === 0, `${size.tag}: no transform animations under reduced motion`);
      else {
        // The player: diamonds and moves appear, captions advance, pause holds, closing stops it.
        await page.eval('CM.inspect("mask")');
        await page.waitFor('document.querySelector("#dialog .mb__mark")', 6000);
        ok(true, `${size.tag}: the player shows the card's targets`);
        await page.waitFor('[...document.querySelectorAll("#dialog .ch__dots i")].pop().classList.contains("is-on")', 9000);
        ok(await page.eval('/takes the knight/.test(document.querySelector("#dialog [data-say]").textContent)'), `${size.tag}: captions reach the last step`);
        await page.screenshot(path.join(SHOTS, `help-${size.tag}-mask.png`));
        await page.eval('document.querySelector("#dialog [data-pause]").click()');
        const a = await page.eval('document.querySelector("#dialog [data-say]").textContent + document.querySelector("#dialog .mb__pcs").innerHTML');
        await page.wait(2600);
        ok(await page.eval('document.querySelector("#dialog [data-say]").textContent + document.querySelector("#dialog .mb__pcs").innerHTML') === a &&
          await page.eval('document.querySelector("#dialog [data-pause]").getAttribute("aria-label")') === 'Play', `${size.tag}: pause holds the board and caption`);
        await page.eval('document.querySelector("#dialog [data-pause]").click()');
        await page.eval('document.querySelector("#dialog .cm-dialog__actions .btn").click()');
        await page.waitFor('!document.getElementById("dialog").open', 2000);
        await page.eval('window.__after = 0; const o = Element.prototype.animate; Element.prototype.animate = function (k, p) { if (this.closest && this.closest(".mb, .mb-wrap")) window.__after++; return o.call(this, k, p); }');
        await page.wait(1500);
        ok(await page.eval('window.__after === 0 && !document.querySelector(".mb")'), `${size.tag}: closing the dialog stops the player`);
        // Status demos: the badge (ring and chip, or the snare square) shows on the mini board as the demo plays.
        if (size.tag === '1440x900') for (const id of ['tin', 'cloak', 'duckling', 'blunder', 'snare', 'potion', 'plague', 'dragon']) {
          await page.eval(i => { CM.inspect(i); }, id);
          await page.waitFor('document.querySelector("#dialog .mb__stt .mbs-chip, #dialog .mb__stb .mbs-snare")', 16000);
          ok(await page.eval('!!document.querySelector("#dialog .mb__stb .mbs-ring, #dialog .mb__stb .mbs-snare")'), `${size.tag} ${id}: the mini board shows its status badge`);
          if (id === 'cloak') ok(await page.eval(() => getComputedStyle(document.querySelector('#dialog .mbs-chip[data-st="cloak"]')).backgroundColor === 'rgb(239, 116, 103)'), 'the Red Cloak demo uses the same red badge as the board');
          if (id === 'dragon') {
            await page.waitFor('document.querySelector("#dialog .mb__stt .mbs-chip.is-hot")', 24000);
            ok(await page.eval('!!document.querySelector("#dialog .mb__stb .mbs-ring.is-hot") && !!document.querySelector("#dialog .mb__pcs .chessman")'), `${size.tag} dragon: the second scorch mark turns the badge crimson`);
          }
          await page.eval('document.querySelector("#dialog .cm-dialog__actions .btn").click()');
          await page.waitFor('!document.getElementById("dialog").open', 2000);
        }
        // Hand cards show their strip; Pocket Watch its clock.
        await page.eval('CM.inspect("post")');
        await page.waitFor('document.querySelectorAll("#dialog .mb-hand__group").length === 2', 2000);
        await page.waitFor('document.querySelectorAll("#dialog [data-g=mine] .mb-hand__card").length === 3', 12000);
        ok(true, `${size.tag}: Second Post draws a card into the hand strip`);
        await page.eval('document.querySelector("#dialog .cm-dialog__actions .btn").click()');
        await page.waitFor('!document.getElementById("dialog").open', 2000);
      }
      if (size.tag === '390x844' || size.tag === '1440x900-reduced') {
        await page.eval('CM.inspect("drummer")');
        await page.waitFor('document.querySelector("#dialog .ch__stage .mb")', 2000);
        await page.wait(300);
        await page.screenshot(path.join(SHOTS, `help-${size.tag}-drummer.png`));
        await page.eval('document.querySelector("#dialog .cm-dialog__actions .btn").click()');
      }
      const e = page.errors(), probs = [...e.exceptions, ...e.console, ...e.log, ...e.failed];
      ok(probs.length === 0, `${size.tag}: page errors ` + probs.join('\n'));
    } finally { await page.close(); }
  }
}

(async () => {
  const ids = rules();
  console.log(`rules: ${passed} checks`);
  if (!process.argv.includes('--rules')) await browser(ids);
  console.log(`PASS help ${passed} checks; screenshots in ${SHOTS}`);
})().catch(e => { console.error(`FAIL help after ${passed} checks (last passed: ${last}): ${e.message}`); process.exit(1); });
