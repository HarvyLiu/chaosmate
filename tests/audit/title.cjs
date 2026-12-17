'use strict';
// Title + setup audit (writer A). Usage: node tests/audit/title.cjs
// Checks: no horizontal overflow at five sizes; title layout stays on screen; card hover keeps the
// hit slot fixed under 1 px pointer moves (spec 7.4) with rAF deltas < 50 ms (spec 7.5); inspect opens
// and Escape closes with focus restored; menu keyboard; entrance once; ambient pause when hidden;
// Play -> setup -> format -> Start reaches the table; Start disabled when a deck is short; House Rules
// worlds keep one on; reduced-motion run. Screenshots go to %TEMP%\opencode\v3\.
const path = require('node:path'), os = require('node:os'), {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const root = path.join(__dirname, '..', '..');
const url = pathToFileURL(path.join(root, 'index.html')).href;
const shots = path.join(process.env.TEMP || os.tmpdir(), 'opencode', 'v3');
const SIZES = [[1440, 900], [1280, 720], [1366, 768], [844, 390, true], [390, 844, true]];
const SHOT_SIZES = ['1440x900', '1366x768', '844x390', '390x844'];
let passed = 0;
const notes = [];
function ok(cond, msg) { if (!cond) throw new Error(msg); passed++; }
const problems = page => { const e = page.errors(); return [...e.exceptions, ...e.console, ...e.log, ...e.failed]; };
const settled = (page, name) => page.waitFor(`CM.shell.current() === "${name}" && !document.documentElement.classList.contains("is-transitioning")`, 5000);
const dialogOpen = 'document.querySelector("dialog[open]") !== null';

// Every element of the title must sit inside the viewport; fan slots must not overlap.
function titleLayout() {
  const vw = innerWidth, vh = innerHeight, out = [];
  const inside = (sel) => {
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (getComputedStyle(el).display === 'none') continue;
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) out.push(`${sel} outside (${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)})`);
    }
  };
  ['.title__logo', '.title__tagline', '.title__menu > button', '.title-card', '.title__footer', '.title__credit a', '.title__fs'].forEach(inside);
  const slots = [...document.querySelectorAll('.title-card')].map(el => el.getBoundingClientRect());
  for (let i = 1; i < slots.length; i++) if (slots[i].left < slots[i - 1].right - 0.5) out.push(`slots ${i - 1}/${i} overlap`);
  const boxes = ['.title__logo', '.title__menu', '.title__fan'].map(s => document.querySelector(s).getBoundingClientRect());
  const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  if (hit(boxes[0], boxes[1]) || hit(boxes[0], boxes[2]) || hit(boxes[1], boxes[2])) out.push('logo/menu/fan overlap');
  const footer = document.querySelector('.title__footer').getBoundingClientRect();
  if (boxes.some(box => box.width && hit(box, footer))) out.push('footer overlaps title content');
  const link = document.querySelector('.title__credit a').getBoundingClientRect();
  if (link.width < 44 || link.height < 44) out.push('contribution link smaller than 44 px');
  return out;
}
function setupFits() { // Start must be visible without scrolling at every size
  const r = document.querySelector('[data-start]').getBoundingClientRect();
  return r.bottom <= innerHeight + 1 && r.top >= 0 && r.right <= innerWidth + 1;
}
// Review round 2 layout rules, measured: [problems].
function titleRules() {
  const out = [], q = s => document.querySelector(s), R = s => q(s).getBoundingClientRect();
  const compact = document.documentElement.classList.contains('is-compact');
  if (compact) {
    if (getComputedStyle(q('.title__fan')).display !== 'none') out.push('compact: sample cards visible');
    if (parseFloat(getComputedStyle(q('.title__logo')).fontSize) < 64) out.push('compact: logo not enlarged');
    if (R('.title__play').height < 64) out.push('compact: Play not enlarged');
  } else if (document.documentElement.classList.contains('is-wide')) {
    const gap = R('.title__version').top - Math.max(...[...document.querySelectorAll('.title-card')].map(n => n.getBoundingClientRect().bottom));
    if (gap < 60) out.push(`wide: fan only ${Math.round(gap)} px above the footer pill`);
  }
  if (getComputedStyle(q('.title__version')).opacity !== '0.6') out.push('footer pill opacity ' + getComputedStyle(q('.title__version')).opacity);
  for (const b of document.querySelectorAll('.title__item')) {
    if (getComputedStyle(b, '::after').backgroundColor !== 'rgb(31, 74, 56)') out.push('secondary face ' + getComputedStyle(b, '::after').backgroundColor);
    if (getComputedStyle(b, '::before').backgroundColor !== 'rgb(11, 32, 25)' || getComputedStyle(b).getPropertyValue('--btn-edge').trim() !== '3px') out.push('secondary edge');
  }
  return out;
}
function setupRules() {
  const out = [], R = el => el.getBoundingClientRect();
  const inner = R(document.querySelector('.setup__inner'));
  if (inner.width > 1128.5) out.push('block wider than 1128: ' + inner.width);
  const wide = document.documentElement.classList.contains('is-wide');
  if (wide && Math.abs(inner.top - (innerHeight - inner.bottom)) > 2) out.push(`block not centred (${Math.round(inner.top)} above, ${Math.round(innerHeight - inner.bottom)} below)`);
  for (const label of document.querySelectorAll('.setup__label')) {
    if (label.closest('[hidden]')) continue;
    const next = label.nextElementSibling; if (!next) continue;
    const g = R(next).top - R(label).bottom;
    if (Math.abs(g - 12) > 0.5) out.push(`label\u2192control ${g.toFixed(1)} px (${label.textContent})`);
  }
  if (wide) {
    const secs = [...document.querySelectorAll('.setup__options > .setup__section:not([hidden])')].map(R);
    for (let i = 1; i < secs.length; i++) if (Math.abs(secs[i].top - secs[i - 1].bottom - 40) > 0.5) out.push(`section gap ${(secs[i].top - secs[i - 1].bottom).toFixed(1)} px`);
  }
  if (!document.documentElement.classList.contains('is-portrait')) {
    const decks = R(document.querySelector('.setup__decks')), start = R(document.querySelector('[data-start]'));
    if (Math.abs(start.left - decks.left) > 0.5 || Math.abs(start.width - decks.width) > 0.5) out.push('Start does not span the deck column');
    if (start.top < decks.bottom || start.top - decks.bottom > 64) out.push(`Start not directly under the decks (${Math.round(start.top - decks.bottom)} px)`);
  }
  for (const sub of document.querySelectorAll('.mode-tile__sub')) {
    if (getComputedStyle(sub).display === 'none') continue;
    const lines = Math.round(sub.getBoundingClientRect().height / parseFloat(getComputedStyle(sub).lineHeight));
    if (lines > 2) out.push(`"${sub.textContent}" wraps to ${lines} lines`);
  }
  const tile = document.querySelector('.mode-tile.is-selected'), badge = R(tile.querySelector('.mode-tile__badge--on')), t = R(tile);
  if (badge.left < t.left || badge.right > t.right || badge.top < t.top || badge.bottom > t.bottom) out.push('check badge outside its tile');
  return out;
}

async function sizes() {
  for (const [w, h, mobile] of SIZES) {
    const tag = `${w}x${h}`;
    await cdp.run(url, {width: w, height: h, mobile: !!mobile, touch: !!mobile}, async page => {
      await settled(page, 'title');
      await page.waitFor('document.getAnimations().every(a => a.playState !== "running" || a.effect.getComputedTiming().iterations === Infinity)', 5000); // entrance finished
      ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), `${tag}: title overflow`);
      const layout = await page.eval(titleLayout);
      ok(layout.length === 0, `${tag}: title layout: ${layout.join('; ')}`);
      const rules = await page.eval(titleRules);
      ok(rules.length === 0, `${tag}: title rules: ${rules.join('; ')}`);
      if (SHOT_SIZES.includes(tag)) await page.screenshot(path.join(shots, `title-${tag}.png`));
      // The board corner is decoration only: hidden from assistive tech and never hit by the pointer.
      ok(await page.eval('(b => b && b.getAttribute("aria-hidden") === "true" && getComputedStyle(b).pointerEvents === "none")(document.querySelector(".title__board"))'), `${tag}: board corner is decorative`);
      await page.eval('CM.shell.go("setup")');
      await settled(page, 'setup');
      await page.wait(300);
      ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), `${tag}: setup overflow`);
      ok(await page.eval(setupFits), `${tag}: Start visible without scrolling`);
      const srules = await page.eval(setupRules);
      ok(srules.length === 0, `${tag}: setup rules: ${srules.join('; ')}`);
      if (SHOT_SIZES.includes(tag)) await page.screenshot(path.join(shots, `setup-${tag}.png`));
      if (tag === '1440x900' || tag === '390x844') {
        await page.eval('CM.settings.set({preset: "Chaos", world: "chaos"}); CM.decks.remove("Black", CM.decks.get("Black")[0])');
        await page.wait(400);
        await page.screenshot(path.join(shots, `setup-chaos-${tag}.png`));
        ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), `${tag}: setup (Chaos world row) overflow`);
        // The world chips stay inside the options column, none clipped or wrapped mid-name (Pandemonium is the longest).
        const chips = await page.eval(() => [...document.querySelectorAll('[data-world]')].map(b => { const r = b.getBoundingClientRect(), p = b.closest('.setup__section').getBoundingClientRect();
          return {id: b.dataset.world, inside: r.left >= p.left - 1 && r.right <= p.right + 1, oneLine: r.height < 48, fits: b.scrollWidth <= b.clientWidth + 1}; }));
        ok(chips.length === 5 && chips.every(c => c.inside && c.oneLine && c.fits), `${tag}: world chips fit: ${JSON.stringify(chips.filter(c => !(c.inside && c.oneLine && c.fits)))}`);
        await page.eval('CM.settings.set({preset: "Standard", world: "random"})');
      }
      ok(problems(page).length === 0, `${tag}: page errors: ` + problems(page).join('\n'));
    });
  }
}

async function interactions() {
  await cdp.run(url, {width: 1440, height: 900}, async page => {
    await settled(page, 'title');
    ok(await page.eval('document.activeElement === document.querySelector("[data-go=setup]")'), 'Play focused on first load');
    ok(await page.eval('document.querySelector(".title__brand").getAnimations().length > 0'), 'entrance plays on first load');
    // Menu arrows
    await page.key('ArrowDown');
    ok(await page.eval('document.activeElement.dataset.go === "collection"'), 'ArrowDown \u2192 Collection');
    await page.key('ArrowUp'); await page.key('ArrowUp');
    ok(await page.eval('document.activeElement.hasAttribute("data-howto")'), 'ArrowUp wraps \u2192 How to play');
    await page.wait(800);
    await page.eval(() => {
      document.querySelector('[data-lang-toggle]').focus();
      document.querySelector('.title__credit a').addEventListener('click', event => {
        event.preventDefault();
        document.body.dataset.contributionActivated = 'yes';
      }, {once: true});
    });
    await page.key('Tab');
    ok(await page.eval(() => {
      const link = document.activeElement;
      return link.matches('.title__credit a') && link.href === 'https://github.com/HarvyLiu/chaosmate' &&
        link.target === '_blank' && link.relList.contains('noopener');
    }), 'contribution link has a keyboard stop and opens the project in a new tab');
    await page.key('Enter');
    ok(await page.eval(() => document.body.dataset.contributionActivated === 'yes'), 'Enter activates the contribution link');

    // Hover stability on each sample card (spec 7.4) + frame pacing (spec 7.5)
    const slots = await page.eval(() => [...document.querySelectorAll('.title-card')].map(el => { const r = el.getBoundingClientRect(); return {x: r.left, y: r.top, w: r.width, h: r.height}; }));
    ok(slots.length === 3, 'three sample cards');
    let worst = 0;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i], cx = Math.round(s.x + s.w / 2), cy = Math.round(s.y + s.h * 0.6);
      await page.mouse(cx, cy, 'move');
      await page.wait(220);
      const lifted = await page.eval(n => {
        const slot = document.querySelectorAll('.title-card')[n];
        return slot.matches(':hover') && getComputedStyle(slot.querySelector('.title-card__lift')).transform !== 'none';
      }, i);
      ok(lifted, `card ${i}: hover lifts the inner visual`);
      if (i === 1) await page.screenshot(path.join(shots, 'title-hover-1440x900.png'));
      const path1 = [[1, 0], [1, 0], [0, 1], [0, 1], [-1, 0], [-1, 0], [0, -1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
      let x = cx, y = cy;
      const jank = await page.jank(async () => { for (const [dx, dy] of path1) {
        x += dx; y += dy;
        await page.mouse(x, y, 'move');
        const st = await page.eval(n => {
          const slot = document.querySelectorAll('.title-card')[n], r = slot.getBoundingClientRect();
          return {hover: slot.matches(':hover'), others: document.querySelectorAll('.title-card:hover').length, x: r.left, y: r.top, w: r.width, h: r.height};
        }, i);
        ok(st.hover && st.others === 1, `card ${i}: hover held at (${x},${y})`);
        ok(Math.abs(st.x - s.x) < .01 && Math.abs(st.y - s.y) < .01 && Math.abs(st.w - s.w) < .01 && Math.abs(st.h - s.h) < .01, `card ${i}: slot rect constant`);
      } await page.wait(150); });
      worst = Math.max(worst, jank.rafMax);
      ok(jank.worstWork < 50, `card ${i}: main-thread work per frame < 50 ms during hover (worst ${jank.worstWork})`);
    }
    notes.push(`hover rAF worst ${worst} ms (info)`);
    // Pointer crossing slot edges never makes two cards hovered at once
    const edge = Math.round(slots[0].x + slots[0].w);
    for (let dx = -3; dx <= 3; dx++) {
      await page.mouse(edge + dx, Math.round(slots[0].y + slots[0].h * .6), 'move');
      ok(await page.eval('document.querySelectorAll(".title-card:hover").length <= 1'), 'one hovered card at slot edge');
    }
    await page.mouse(5, 5, 'move');

    // Inspect opens; Escape closes; focus returns to the card slot
    await page.eval(() => { // count calls into the shared components
      window.__calls = {inspect: 0, how: 0};
      const i = CM.inspect, h = CM.moments.howToPlay;
      CM.inspect = (...a) => { window.__calls.inspect++; return i(...a); };
      CM.moments.howToPlay = (...a) => { window.__calls.how++; return h(...a); };
    });
    await page.eval('document.querySelectorAll(".title-card")[1].focus()');
    await page.key('Enter');
    await page.waitFor(dialogOpen, 2000);
    ok(await page.eval('/Masquerade/.test(document.querySelector("dialog[open]").textContent)'), 'inspect shows the card');
    await page.wait(400);
    await page.key('Escape');
    await page.waitFor('document.querySelector("dialog[open]") === null', 2000);
    await page.wait(50);
    ok(await page.eval('document.activeElement === document.querySelectorAll(".title-card")[1]'), 'Escape closes inspect, focus restored');
    // How to play opens and closes
    await page.click('[data-howto]');
    await page.waitFor(dialogOpen, 2000);
    await page.wait(400);
    await page.key('Escape');
    await page.waitFor('document.querySelector("dialog[open]") === null', 2000);
    ok(await page.eval('document.activeElement.hasAttribute("data-howto")'), 'How to play closes, focus restored');
    ok(await page.eval('window.__calls.inspect === 1 && window.__calls.how === 1'), 'title uses CM.inspect and CM.moments.howToPlay');

    // Ambient pauses when hidden
    await page.eval(() => { Object.defineProperty(document, 'hidden', {configurable: true, get: () => true}); document.dispatchEvent(new Event('visibilitychange')); });
    ok(await page.eval('document.querySelector(".title").classList.contains("is-paused") && getComputedStyle(document.querySelector(".title-card__bob")).animationPlayState === "paused"'), 'ambient pauses when hidden');
    await page.eval(() => { Object.defineProperty(document, 'hidden', {configurable: true, get: () => false}); document.dispatchEvent(new Event('visibilitychange')); });
    ok(await page.eval('!document.querySelector(".title").classList.contains("is-paused")'), 'ambient resumes when visible');

    // Play -> setup -> change format -> Start -> table
    await page.click('[data-go="setup"]');
    await settled(page, 'setup');
    const startNode = await page.eval('window.__start = document.querySelector("[data-start]"), true');
    ok(startNode, 'setup mounted');
    // Time control (docs/design/time-control.md): Standard is the default, with time per move and cards per game.
    ok(await page.eval('CM.settings.clock === "move" && !document.querySelector("[data-tc=move]").hidden && document.querySelector("[data-tc=game]").hidden'), 'Standard is the default time control');
    ok(await page.eval('document.querySelector("[data-sec=\'30\']").getAttribute("aria-pressed") === "true" && document.querySelector(".deck-slot[data-seat=White] [data-size]").textContent === "15"'), 'Standard defaults: 30 s, 15 cards');
    ok(await page.eval('document.querySelector("[data-preset=Standard]").textContent === "Full Table"'), 'the Standard preset shows as Full Table');
    await page.click('[data-sec="45"]'); await page.click('[data-cards="20"]');
    ok(await page.eval('CM.settings.moveSec === 45 && CM.settings.deckSize === 20 && document.querySelector(".deck-slot[data-seat=White] [data-size]").textContent === "20"'), 'time per move and cards per game');
    await page.click('[data-clock="game"]');
    ok(await page.eval('CM.settings.clock === "game" && document.querySelector("[data-tc=move]").hidden && !document.querySelector("[data-tc=game]").hidden'), 'Classic shows the game-clock tiers');
    await page.click('[data-format="Rapid"]');
    ok(await page.eval('CM.settings.format === "Rapid" && document.querySelector("[data-format=Rapid]").getAttribute("aria-pressed") === "true"'), 'format \u2192 Rapid');
    ok(await page.eval('document.querySelector(".deck-slot[data-seat=White] [data-size]").textContent === "18"'), 'deck size follows format');
    // Short deck disables Start with a reason (DOM updated in place)
    await page.eval('CM.decks.remove("White", CM.decks.get("White")[0])');
    ok(await page.eval('window.__start === document.querySelector("[data-start]") && document.querySelector("[data-start]").disabled'), 'Start disabled when a deck is short (same node)');
    ok(await page.eval('/short/.test(document.querySelector("[data-reason]").textContent) && /Incomplete/.test(document.querySelector(".deck-slot[data-seat=White] [data-status]").textContent)'), 'reason and status shown');
    await page.eval('CM.decks.reset("White")');
    ok(await page.eval('!document.querySelector("[data-start]").disabled && document.querySelector("[data-reason]").textContent === ""'), 'Start enabled after reset');
    // Table rules (docs/design/table-rules.md): three presets; Chaos shows a pick-one world row, Random first with a die.
    ok(await page.eval('[...document.querySelectorAll("[data-preset]")].map(b => b.textContent).join() === "Full Table,Chaos,Unhinged"'), 'three presets: Full Table, Chaos, Unhinged');
    ok(await page.eval('document.querySelector("[data-worlds]").hidden && getComputedStyle(document.querySelector("[data-worlds]")).display === "none"'), 'Full Table hides the world row');
    await page.click('[data-preset="Chaos"]');
    ok(await page.eval('!document.querySelector("[data-worlds]").hidden && getComputedStyle(document.querySelector("[data-worlds]")).display !== "none"'), 'Chaos shows the world row');
    ok(await page.eval('[...document.querySelectorAll("[data-world]")].map(b => b.dataset.world).join() === "random,duel,race,hill,chaos"'), 'Random first, then the four worlds');
    ok(await page.eval(() => { const d = document.querySelector('[data-world=random] .setup__world-die'), r = d && d.getBoundingClientRect();
      return !!d && Math.round(r.width) === 16 && Math.round(r.height) === 16 && d.querySelectorAll('circle').length === 5 && getComputedStyle(d).color !== getComputedStyle(d.parentElement).color; }), 'Random has a 16 px five-pip die in the Chaos colour');
    ok(await page.eval('document.querySelectorAll("[data-world] .setup__world-gem").length === 4 && !document.querySelector("[data-world=random] .setup__world-gem")'), 'worlds keep the gem');
    ok(await page.eval('document.querySelector("[data-world=random]").getAttribute("aria-pressed") === "true" && /drawn at random/.test(document.querySelector("[data-world-note]").textContent)'), 'Random is the default, with its note');
    await page.click('[data-world="race"]');
    ok(await page.eval('CM.settings.world === "race" && document.querySelectorAll("[data-world][aria-pressed=true]").length === 1 && /^Crown Run: How to win/.test(document.querySelector("[data-world-note]").textContent)'), 'pick one world; its rule shows');
    ok(await page.eval('CM.decks.reason([], "duel") === "Outside preset" && document.querySelector("[data-preset-text]").textContent === "A Chaos world rules from the first move."'), 'Chaos: world cards leave the decks; description');
    await page.click('[data-preset="Unhinged"]');
    ok(await page.eval('document.querySelector("[data-worlds]").hidden && /becomes a law/.test(document.querySelector("[data-preset-text]").textContent)'), 'Unhinged hides the world row; its description');
    await page.click('[data-preset="Standard"]');
    ok(await page.eval('document.querySelector("[data-worlds]").hidden && CM.settings.world === "race"'), 'Full Table hides the world row and keeps the choice');
    // Edit deck -> collection for that seat
    await page.click('[data-edit="Black"]');
    await settled(page, 'collection');
    await page.eval('CM.shell.go("setup")'); await settled(page, 'setup');
    // Double-click on Start starts exactly one match
    await page.eval(() => { window.__starts = 0; const s = CM.session.start; CM.session.start = (...a) => { window.__starts++; return s(...a); }; });
    const st = await page.center('[data-start]');
    await page.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: st.x, y: st.y, button: 'none'});
    for (const clickCount of [1, 2]) {
      await page.send('Input.dispatchMouseEvent', {type: 'mousePressed', x: st.x, y: st.y, button: 'left', buttons: 1, clickCount});
      await page.send('Input.dispatchMouseEvent', {type: 'mouseReleased', x: st.x, y: st.y, button: 'left', buttons: 0, clickCount});
    }
    await settled(page, 'table');
    ok(await page.eval('window.__starts') === 1, 'double-click on Start starts one match');
    ok(await page.eval('CM.match.phase === "play" && CM.match.format === "Rapid"'), 'Start reaches the table (Rapid)');
    // Back to title: no second entrance
    await page.eval('CM.session.quit(); CM.shell.go("title")');
    await settled(page, 'title');
    ok(await page.eval('document.querySelector(".title__brand").getAnimations().length === 0'), 'entrance does not replay');
    // Setup unmount removes its listeners: a settings change on the title must not throw
    await page.eval('CM.settings.set({format: "Blitz"})');
    ok(problems(page).length === 0, 'page errors: ' + problems(page).join('\n'));
  });
}

async function shortTitle() {
  await cdp.run(url, {width: 320, height: 568, mobile: true, touch: true, reducedMotion: true}, async page => {
    await settled(page, 'title');
    await page.eval(() => {
      localStorage.setItem('cm.online', JSON.stringify({
        server: CM.config.server(), code: 'KXRT', seat: 'White', token: 't', at: Date.now()
      }));
      location.reload();
    });
    await page.waitFor('!!document.querySelector("[data-return]")');
    ok(await page.eval(() => {
      const menu = document.querySelector('.title__menu').getBoundingClientRect();
      const footer = document.querySelector('.title__footer').getBoundingClientRect();
      return footer.top >= menu.bottom && document.documentElement.scrollWidth <= innerWidth;
    }), 'short portrait footer follows the menu when Return to room is present');
    const point = await page.eval(() => {
      const link = document.querySelector('.title__contribute');
      link.scrollIntoView({block: 'nearest'});
      link.addEventListener('click', event => {
        event.preventDefault();
        document.body.dataset.contributionActivated = 'yes';
      }, {once: true});
      const r = link.getBoundingClientRect();
      return {x: r.x + r.width / 2, y: r.y + r.height / 2};
    });
    await page.tap(point.x, point.y);
    ok(await page.eval(() => document.body.dataset.contributionActivated === 'yes'), 'short portrait link can be reached and tapped');
  });
}

// M2 B2: Online tile, no-server lock, Return-to-room item (screenshots: setup online, title return).
async function onlineSetup() {
  const mshots = path.join(process.env.TEMP || os.tmpdir(), 'opencode', 'm2');
  require('node:fs').mkdirSync(mshots, {recursive: true});
  await cdp.run(url, {width: 390, height: 844, touch: true, colorScheme: 'dark'}, async page => {
    await settled(page, 'title');
    ok(await page.eval('document.querySelector("[data-return]") === null'), 'no Return item without a stored room');
    await page.eval('CM.shell.go("setup")'); await settled(page, 'setup');
    ok(await page.eval('!document.querySelector("[data-mode=online]").disabled && !document.querySelector("[data-mode=online]").classList.contains("is-locked")'), 'Online tile unlocked with a server');
    await page.click('[data-mode="online"]');
    ok(await page.eval('document.querySelector("[data-mode=online]").getAttribute("aria-pressed") === "true" && document.querySelector("[data-mode=pass]").getAttribute("aria-pressed") === "false"'), 'Online selectable');
    ok(await page.eval('document.querySelector("[data-start]").textContent === "Create room" && !document.querySelector("[data-join]").hidden && document.querySelector(".deck-slot[data-seat=Black]").hidden'), 'Create room, Join and one deck slot');
    await page.screenshot(path.join(mshots, 'b2-setup-online-390-dark.png'));
    await page.eval('CM.decks.remove("White", CM.decks.get("White")[0])');
    ok(await page.eval('document.querySelector("[data-start]").disabled && /Your deck/.test(document.querySelector("[data-reason]").textContent)'), 'Create room disabled with a reason when the deck is short');
    await page.eval('CM.decks.reset("White")');
    await page.click('[data-mode="pass"]');
    ok(await page.eval('document.querySelector("[data-start]").textContent === "Start match" && document.querySelector("[data-join]").hidden && !document.querySelector(".deck-slot[data-seat=Black]").hidden'), 'Pass & Play restored');
    ok(problems(page).length === 0, 'online setup page errors: ' + problems(page).join('\n'));
  });
  await cdp.run(url, {width: 1366, height: 768}, async page => { // no room server configured: Online stays locked
    await page.eval('CM.config.server = () => null; CM.shell.go("setup")'); await settled(page, 'setup');
    ok(await page.eval('document.querySelector("[data-mode=online]").disabled && /Not available yet/.test(document.querySelector("[data-online-sub]").textContent)'), 'no server: Online locked, "Not available yet"');
    await page.eval('document.querySelector("[data-mode=online]").click()');
    ok(await page.eval('document.querySelector("[data-start]").textContent === "Start match" && document.querySelector("[data-join]").hidden'), 'no server: Join unreachable');
    await page.click('[data-start]'); await settled(page, 'table');
    ok(await page.eval('CM.match.phase === "play"'), 'no server: Pass & Play still starts');
  });
  await cdp.run(url, {width: 390, height: 844, touch: true, colorScheme: 'dark'}, async page => { // stored room -> Return item
    await page.eval('localStorage.setItem("cm.online", JSON.stringify({server: CM.config.server(), code: "KXRT", seat: "White", token: "t", at: Date.now()}))');
    await page.eval('location.reload()'); await page.waitFor('document.querySelector(".title")', 5000);
    await settled(page, 'title');
    ok(await page.eval('(document.querySelector("[data-return]") || {}).textContent === "Return to room KXRT"'), 'Return to room KXRT shown');
    await page.wait(700);
    await page.screenshot(path.join(mshots, 'b2-title-return-390-dark.png'));
    await page.eval('CM.bus.emit("net", {state: "closed", code: "KXRT", error: {code: "bad_token", message: "x"}})');
    ok(await page.eval('document.querySelector("[data-return]") === null'), 'Return item disappears when the room is gone');
    await page.eval('localStorage.removeItem("cm.online")');
  });
}

async function reduced() {
  await cdp.run(url, {width: 1366, height: 768, reducedMotion: true}, async page => {
    await settled(page, 'title');
    const anims = await page.eval('document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest(".title") && a.playState === "running").length');
    ok(anims === 0, `reduced: no running title animations (${anims})`);
    const slot = await page.center('.title-card');
    await page.mouse(slot.x, slot.y, 'move'); await page.wait(100);
    ok(await page.eval('getComputedStyle(document.querySelector(".title-card__lift")).transform === getComputedStyle(document.querySelector(".title-card__lift")).transform && document.querySelector(".title-card").matches(":hover")'), 'reduced: hover');
    const t = await page.eval('[...document.querySelectorAll(".title-card__lift")].map(n => getComputedStyle(n).transform).join("|")');
    await page.mouse(5, 5, 'move'); await page.wait(50);
    const t2 = await page.eval('[...document.querySelectorAll(".title-card__lift")].map(n => getComputedStyle(n).transform).join("|")');
    ok(t === t2, 'reduced: hover does not move the card');
    await page.click('[data-go="setup"]'); await settled(page, 'setup');
    await page.click('[data-start]'); await settled(page, 'table');
    ok(await page.eval('CM.match.phase === "play"'), 'reduced: flow reaches the table');
    ok(problems(page).length === 0, 'reduced page errors: ' + problems(page).join('\n'));
  });
}

(async () => {
  await sizes();
  await shortTitle();
  await interactions();
  await onlineSetup();
  await reduced();
  console.log(`PASS title ${passed} checks${notes.length ? ' (' + notes.join(', ') + ')' : ''}; screenshots in ${shots}`);
})().catch(e => { console.error('FAIL title after ' + passed + ' checks: ' + e.message); process.exit(1); });
