'use strict';
// FX audit (M3 stage 3, docs/review/fx-plan.md). FX are off under automation, so this audit turns them on
// with CM.fx.enable(true) and checks: each kind of event spawns its effect and the layer empties again;
// a Legendary capture and a world played stay under 50 ms of main-thread work per frame (page.jank);
// an extra draw flies as a card back only; the curtain's cover clears the layer; reduced motion runs no
// transform keyframes on fx elements or the board; the sound level persists, an Off level makes no
// AudioContext, and the match menu and title speaker set it. Fails on any page error.
// Screenshots: %TEMP%\opencode\v3\fx-*.png. Usage: node tests/audit/fx.cjs
const path = require('node:path'), os = require('node:os'), {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const url = pathToFileURL(path.join(__dirname, '..', '..', 'index.html')).href;
const shots = path.join(process.env.TEMP || os.tmpdir(), 'opencode', 'v3');
let passed = 0;
function ok(cond, msg) { if (!cond) throw new Error(msg); passed++; }
const clean = (page, tag) => { const e = page.errors(), p = [...e.exceptions, ...e.console, ...e.log, ...e.failed]; ok(p.length === 0, `${tag}: page errors: ${p.join(' | ')}`); };

async function toTable(page) {
  await page.waitFor('CM.shell.current() === "title"', 5000);
  await page.eval(() => {
    window.__cover = undefined;
    CM.bus.on('cover', d => { window.__cover = !!(d && d.covered); });
    // Every fx element added, with what it showed (class names of any card inside).
    window.__fx = [];
    const seen = node => { if (node.nodeType !== 1) return; const cards = [...node.querySelectorAll('.cm-card')].map(c => c.className); window.__fx.push({cls: node.className, cards}); };
    new MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) seen(n); })
      .observe(document.body, {childList: true, subtree: true});
    window.__fxOnly = () => window.__fx.filter(f => typeof f.cls === 'string' && /^fx-/.test(f.cls));
    CM.fx.enable(true);
    CM.session.start(); return CM.shell.go('table');
  });
  await page.waitFor('CM.shell.current() === "table" && !document.documentElement.classList.contains("is-transitioning") && CM.match.phase === "play"', 5000);
  await page.wait(300);
}
async function passTurn(page) {
  await page.waitFor('CM.match.phase === "handoff"', 3000);
  await page.waitFor('window.__cover === true', 3000);
  await page.eval(() => CM.session.reveal());
  await page.waitFor('CM.match.phase === "play"', 2000);
  await page.wait(400);
}
const kinds = page => page.eval('[...new Set(window.__fxOnly().map(f => f.cls.split(" ")[0]))].sort().join(",")');
const reset = page => page.eval(() => { window.__fx.length = 0; return true; });
// White to move: a knight on c3 and a black pawn on d5, so Nc3xd5 is a capture whose knight leaves the back rank.
const knightCapture = page => page.eval(() => {
  const s = CM.match.s, b = s.b.slice();
  b[57] = ''; b[42] = 'N'; b[27] = 'p';
  CM.match.s = {...s, b};
  CM.bus.emit('reveal', {seat: 'White', newest: null});
  return true;
});

async function main() {
  await cdp.run(url, {width: 1366, height: 768}, async page => {
    await page.waitFor('CM.shell.current() === "title"', 5000);
    ok(await page.eval('navigator.webdriver === true && CM.fx.enabled() === false'), 'fx are off under automation by default');
    // Sound starts Off for this run: clicks must not create an AudioContext.
    await page.eval(() => { localStorage.removeItem('cm.sound'); CM.sound.set('off'); return true; });
    await toTable(page);

    // 1. A Normal cast (Pocket Watch): ring, diamond and the +5 s float; no trail (Normal has none).
    await page.eval(() => { CM.match.hands.White = ['watch', 'post', 'phoenix']; CM.bus.emit('reveal', {seat: 'White', newest: null}); return true; });
    await page.wait(500);
    await page.eval(() => CM.session.arm(0));
    await page.click('[data-sq="52"]');
    await page.click('[data-sq="36"]');
    await page.wait(320);
    let k = await kinds(page);
    ok(/fx-ring/.test(k) && /fx-diamond/.test(k) && /fx-float/.test(k) && !/fx-trail/.test(k), `Normal cast: ring, diamond, +5 s, no trail (${k})`);
    ok(await page.eval('CM.fx.played().includes("cast:0") && CM.fx.played().includes("watch")'), 'Normal cast logged');
    ok(await page.eval('CM.sound.level() === "off" && CM.sound.started() === false'), 'sound Off: no AudioContext after clicks');
    await page.waitFor('CM.fx.count() === 0', 2000);
    ok(true, 'the fx layer empties after the cast');
    await passTurn(page);
    ok(await page.eval('CM.fx.count() === 0 && !document.querySelector(".fx > *, .fx-table > *")'), 'cover leaves the layer empty');

    // Black: a plain move (no visual), then White's Legendary capture.
    await page.eval(() => { CM.session.select(12); CM.session.select(28); return true; });
    await passTurn(page);
    await knightCapture(page);
    await page.eval(() => { CM.sound.set('medium'); return true; });
    await reset(page);
    await page.eval(() => CM.session.arm(CM.match.hands.White.indexOf('phoenix')));
    await page.eval(() => CM.session.select(42));
    const jank = await page.jank(async () => { await page.eval(() => CM.session.select(27)); await page.wait(900); });
    console.log(`  Legendary capture: worst main-thread work ${jank.worstWork} ms, rAF max ${jank.rafMax} ms (info) over ${jank.frames} frames`);
    ok(jank.worstWork < 50, `Legendary capture: main-thread work per frame < 50 ms (worst ${jank.worstWork}; ${JSON.stringify(jank.entries)})`);
    k = await kinds(page);
    for (const c of ['fx-ring', 'fx-trail', 'fx-comet', 'fx-glow', 'fx-wave', 'fx-shard', 'fx-puff']) ok(k.includes(c), `Legendary capture shows ${c} (${k})`);
    ok(await page.eval('CM.fx.played().includes("ash") && CM.fx.played().includes("capture")'), 'Ashen Foal: capture and ash logged');
    ok(await page.eval('CM.sound.started() === true'), 'sound Medium: an AudioContext after a gesture');
    await passTurn(page);

    // Black: a plain move; then White plays Second Post: the extra draw flies as a card back.
    await page.eval(() => { CM.session.select(11); CM.session.select(19); return true; });
    await passTurn(page);
    await reset(page);
    await page.eval(() => CM.session.arm(CM.match.hands.White.indexOf('post')));
    await page.eval(() => { CM.session.select(48); CM.session.select(40); return true; });
    await page.wait(500);
    const flies = await page.eval('window.__fxOnly().filter(f => /fx-fly/.test(f.cls))');
    ok(flies.length > 0 && flies.every(f => f.cards.length > 0 && f.cards.every(c => /cm-card--back/.test(c) && !/rarity-/.test(c))), `extra draw flies as a card back only: ${JSON.stringify(flies)}`);
    await passTurn(page);

    // Black plays a world (woken): VFX v2 Crown Run entrance (shade, finish lines, kings, sparks) under the name plate,
    // objective glow; no shared red sweep and no jolt (only Trial by Combat strikes); under 50 ms per frame.
    await page.eval(() => { CM.match.s = {...CM.match.s, woken: ['race']}; CM.match.hands.Black = ['race']; CM.bus.emit('reveal', {seat: 'Black', newest: null}); return true; });
    await page.wait(500);
    await reset(page);
    await page.eval(() => {
      window.__jolt = 0;
      const b = document.querySelector('[data-board]'), orig = b.animate;
      b.animate = function (kf, o) { if (o && o.id === 'cm-fx-jolt') window.__jolt++; return orig.call(this, kf, o); };
      return CM.session.arm(0);
    });
    await page.eval(() => CM.session.select(6));
    const wj = await page.jank(async () => { await page.eval(() => CM.session.select(21)); await page.wait(1200); });
    console.log(`  world played: worst main-thread work ${wj.worstWork} ms, rAF max ${wj.rafMax} ms (info) over ${wj.frames} frames`);
    ok(wj.worstWork < 50, `world played: main-thread work per frame < 50 ms (worst ${wj.worstWork}; ${JSON.stringify(wj.entries)})`);
    k = await kinds(page);
    for (const c of ['fx-shade', 'fx-finish', 'fx-art', 'fx-line', 'fx-spark', 'fx-objglow']) ok(k.includes(c), `Crown Run entrance shows ${c} (${k})`);
    ok(!/fx-vignette|fx-sweep|fx-glow/.test(k), `the shared red world sweep is gone (${k})`);
    ok(await page.eval('window.__jolt') === 0 && await page.eval('CM.fx.played().includes("world") && CM.fx.played().includes("world:race")'), 'Crown Run entrance: noted, no board jolt');
    await page.screenshot(path.join(shots, 'fx-world-1366x768.png'));
    await page.waitFor('!document.querySelector("#overlay .mo-banner")', 3000);
    await reset(page);
    await page.eval(() => { window.__jolt = 0; CM.bus.emit('world', {id: 'duel', replaced: 'race'}); return true; });
    await page.waitFor('document.querySelector("#overlay .mo-banner .fx-art")', 2000);
    await page.wait(500);
    k = await kinds(page);
    ok(['fx-shade', 'fx-art', 'fx-spark'].every(c => k.includes(c)) && await page.eval('document.querySelectorAll("#overlay .mo-banner .fx-art").length === 4'), `Trial by Combat entrance: guard, two blades, flash (${k})`);
    ok(await page.eval('document.querySelector(".mo-banner__replaces").textContent === "Replaces Crown Run" && /Trial by Combat/.test(document.querySelector(".mo-banner__name").textContent)'), 'plate: Replaces kicker and the world name');
    ok(await page.eval('window.__jolt') === 1, 'Trial by Combat: the blades strike the board once');
    // The handoff curtain (a modal dialog) is already up in this run, so the tap is dispatched on the stage itself.
    await page.eval(() => { document.querySelector('#overlay .mo-banner').click(); return true; });
    ok(await page.eval('!document.querySelector("#overlay .mo-banner") && !document.querySelector(".fx-v2")'), 'a tap skips the entrance and removes its art');
    ok(await page.eval('CM.fx.count()') < 48, 'skipped entrance leaves no live elements behind');

    // Sound row in the match menu: four levels; Low is stored and pressed.
    await page.waitFor('CM.match.phase === "handoff" || CM.match.phase === "play"', 3000);
    await page.eval(() => CM.moments.pause());
    await page.waitFor('document.querySelectorAll(".mo-menu__sound [data-sound]").length === 4', 2000);
    await page.click('.mo-menu__sound [data-sound="low"]');
    ok(await page.eval('CM.sound.level() === "low" && JSON.parse(localStorage.getItem("cm.sound")).level === "low" && document.querySelector(".mo-menu__sound [data-sound=low]").getAttribute("aria-pressed") === "true"'), 'menu Sound row sets and stores Low');
    clean(page, 'main run');
  });
  // A live Pass & Play fight (docs/design/chaos-engine.md 6.4): the attacker walks in and lands Specials until
  // the knockout. Sparks, numbers, shake and the K.O. call stay under 50 ms of main-thread work per frame.
  await cdp.run(url, {width: 1366, height: 768}, async page => {
    await toTable(page);
    await page.eval(() => { const s = CM.match.s; s.mode = 'duel'; s.b[43] = 'p'; CM.session.select(52); CM.session.select(43); return true; });
    await page.waitFor('document.querySelector("dialog[open].mo-duel .is-live")', 3000);
    await page.wait(1700); // Ready, Fight!
    const key = (code, type) => page.eval((c, t) => { dispatchEvent(new KeyboardEvent(t, {code: c, key: c})); return true; }, code, type);
    const fj = await page.jank(async () => {
      await key('KeyD', 'keydown'); await page.wait(700); await key('KeyD', 'keyup');
      for (let i = 0; i < 6 && await page.eval('CM.match.phase === "duel"'); i++) { await key('KeyG', 'keydown'); await page.wait(60); await key('KeyG', 'keyup'); await page.wait(900); }
      await page.wait(600);
    });
    console.log(`  live fight to K.O.: worst main-thread work ${fj.worstWork} ms, rAF max ${fj.rafMax} ms (info) over ${fj.frames} frames`);
    ok(fj.worstWork < 50, `live fight: main-thread work per frame < 50 ms (worst ${fj.worstWork}; ${JSON.stringify(fj.entries)})`);
    const played = await page.eval('CM.fx.played()');
    ok(played.includes('fight-special') && played.includes('fight-ko') && await page.eval('CM.match.phase !== "duel" && /takes/.test(document.querySelector(".mo-result__line").textContent)'), 'Specials land, the K.O. sounds and the attacker takes the square: ' + played.join());
    await page.screenshot(path.join(shots, 'fx-fight-ko-1366x768.png'));
    // Continue: the capture plays on the board (held while the fight covered it), then the curtain rises.
    await page.waitFor('CM.match.phase === "handoff" && !document.querySelector(".mo-view--result .btn--primary").disabled', 3000);
    const n0 = await page.eval('CM.fx.played().length');
    await page.wait(320);
    await page.click('.mo-view--result .btn--primary');
    await page.waitFor('!document.querySelector("dialog[open].mo-duel")', 1500);
    await page.wait(350);
    const beat = await page.eval(n => ({played: CM.fx.played().slice(n), curtain: !!document.querySelector('dialog[open].mo-curtain'), shards: window.__fxOnly().length}), n0);
    ok(beat.played.includes('capture') && !beat.curtain, 'after the fight the capture plays on the board before the curtain: ' + JSON.stringify(beat));
    await page.screenshot(path.join(shots, 'fx-fight-result-1366x768.png'));
    await page.waitFor('!!document.querySelector("dialog[open].mo-curtain")', 3000);
    clean(page, 'live fight');
  });
}

// Cards v2 stage 3: spring, die, convert, defect and grow ring their squares; a snare being hidden and a held snare
// stay silent (in Pass & Play they would show the mover a hidden snare).
async function statusRun() {
  await cdp.run(url, {width: 1366, height: 768}, async page => {
    await toTable(page);
    // Emits an effect and returns how many elements of each v2 kind it drew (the first class name).
    const drawn = async (e, wait) => {
      await reset(page);
      await page.eval(ev => { CM.bus.emit('effect', ev); return true; }, e);
      await page.wait(wait || 350);
      return page.eval('window.__fxOnly().reduce((o, f) => { const c = f.cls.split(" ")[0]; o[c] = (o[c] || 0) + 1; return o; }, {})');
    };
    let d = await drawn({kind: 'spring', seat: 'White', at: 40, piece: 'n', result: 'sprung', by: 'Black'});
    ok(d['fx-snare'] === 1 && d['fx-loop'] === 1 && d['fx-ghost'] === 1 && await page.eval('CM.fx.played().includes("spring")'), `a sprung snare: snare square, closing loop, the knight's ghost (${JSON.stringify(d)})`);
    d = await drawn({kind: 'die', seat: 'White', at: 27, piece: 'p'});
    ok(d['fx-spirit'] === 1 && d['fx-ghost'] === 1 && d['fx-smoke'] === 1 && await page.eval('CM.fx.played().includes("die")'), `a plague death: ghost, smoke, rising spirit (${JSON.stringify(d)})`);
    d = await drawn({kind: 'convert', seat: 'White', at: 28, piece: 'N'});
    ok(d['fx-seal'] === 1 && d['fx-spark'] === 5 && await page.eval('CM.fx.played().includes("convert")'), `Love Potion: a heart seals the won piece (${JSON.stringify(d)})`);
    d = await drawn({kind: 'defect', seat: 'White', at: [3, 11, 19]});
    ok(d['fx-seal'] === 3 && d['fx-line'] === 2 && await page.eval('CM.fx.played().includes("defect")'), `a defecting queen leads two followers, a heart on each (${JSON.stringify(d)})`);
    d = await drawn({kind: 'grow', seat: 'White', at: 18, piece: 'R'});
    ok(d['fx-line'] === 1 && d['fx-spark'] === 8 && d['fx-halo'] === 1 && await page.eval('CM.fx.played().includes("grow")'), `Ugly Duckling grows: bar, rising sparks, halo (${JSON.stringify(d)})`);
    d = await drawn({kind: 'fuse', seat: 'White', at: 42, lost: [57, 58]});
    ok(d['fx-ghost'] === 2 && d['fx-line'] === 2 && d['fx-halo'] === 3 && d['fx-spark'] === 14 && await page.eval('CM.fx.played().includes("fuse")'), `Here Be Dragons: the knight and bishop fly into the Dragon (${JSON.stringify(d)})`);
    // Without a move first, a ranged effect has no from square: only the impact.
    d = await drawn({kind: 'shot', seat: 'White', at: 36, piece: 'n'});
    ok(d['fx-sight'] === 1 && d['fx-halo'] === 1 && !d['fx-pellet'] && await page.eval('CM.fx.played().includes("shot")'), `a Blunderbuss shot without a move: sight and impact only (${JSON.stringify(d)})`);
    d = await drawn({kind: 'scorch', seat: 'Black', at: 28, n: 2});
    ok(d['fx-halo'] === 1 && !d['fx-orb'] && await page.eval('CM.fx.played().includes("scorch")'), `a scorch without a move: impact only (${JSON.stringify(d)})`);
    // Real ranged moves: the mover stays; a projectile flies from it.
    const setBoard = b => page.eval(sqs => { const s = CM.match.s, b = s.b.slice(); for (const [i, p] of Object.entries(sqs)) b[i] = p; CM.match.s = {...s, b}; CM.bus.emit('reveal', {seat: 'White', newest: null}); return true; }, b);
    await setBoard({36: 'D', 19: 'p'});
    await page.wait(300);
    await reset(page);
    await page.eval(() => { CM.session.select(36); CM.session.select(19); return true; });
    await page.wait(300);
    d = await page.eval('window.__fxOnly().reduce((o, f) => { const c = f.cls.split(" ")[0]; o[c] = (o[c] || 0) + 1; return o; }, {})');
    ok(d['fx-orb'] === 5 && d['fx-ghost'] === 1 && !d['fx-shard'] && await page.eval('CM.match.s.b[36] === "D" && CM.match.s.b[19] === ""'), `burn: five embers fly from the Dragon, which stays; the pawn's ghost; no capture shards (${JSON.stringify(d)})`);
    await passTurn(page);
    await page.eval(() => { const s = CM.match.s, b = s.b.slice(); b[24] = 'r'; b[25] = 'p'; b[29] = 'D'; CM.match.s = {...s, b}; CM.bus.emit('reveal', {seat: 'Black', newest: null}); return true; });
    await page.wait(300);
    await reset(page);
    await page.eval(() => { CM.session.select(24); CM.session.select(29); return true; });
    await page.wait(300);
    d = await page.eval('window.__fxOnly().reduce((o, f) => { const c = f.cls.split(" ")[0]; o[c] = (o[c] || 0) + 1; return o; }, {})');
    ok(d['fx-orb'] === 1 && d['fx-line'] === 1 && await page.eval('CM.match.s.b[24] === "r" && CM.match.s.b[29] === "D" && CM.fx.played().includes("scorch")'), `fireball: one orb along the rank through the pawn, rook and Dragon stay (${JSON.stringify(d)})`);
    await passTurn(page);
    // A status card lands: Tin Soldier on the moved knight.
    await page.eval(() => { CM.match.hands.White = ['tin']; CM.bus.emit('reveal', {seat: 'White', newest: null}); return true; });
    await page.wait(400);
    await reset(page);
    await page.eval(() => { CM.session.arm(0); CM.session.select(62); CM.session.select(45); return true; });
    await page.wait(700);
    d = await page.eval('window.__fxOnly().reduce((o, f) => { const c = f.cls.split(" ")[0]; o[c] = (o[c] || 0) + 1; return o; }, {})');
    ok(d['fx-seal'] === 1 && await page.eval('CM.fx.played().includes("status:shield")'), `Tin Soldier: a shield seal lands on the knight (${JSON.stringify(d)})`);
    const rings = async (e, wait) => {
      await reset(page);
      await page.eval(ev => { CM.bus.emit('effect', ev); return true; }, e);
      await page.wait(wait || 350);
      return page.eval('window.__fxOnly().filter(f => /^fx-/.test(f.cls)).length');
    };
    await page.eval(() => { CM.fx.clear(); return true; });
    const before = await page.eval('CM.fx.played().length');
    ok(await rings({kind: 'trap', seat: 'White', at: 40}) === 0 && await rings({kind: 'spring', seat: 'White', at: 40, piece: 'n', result: 'held', by: 'White'}) === 0, 'a hidden or held snare shows nothing on the board');
    ok(await page.eval('CM.fx.played().length') === before, 'a hidden or held snare is not even noted');
    clean(page, 'status fx');
  });
}

async function titleRun() {
  await cdp.run(url, {width: 390, height: 844, mobile: true}, async page => {
    await page.waitFor('CM.shell.current() === "title"', 5000);
    await page.eval(() => { localStorage.removeItem('cm.sound'); location.reload(); return true; }).catch(() => {});
    await page.wait(300);
    await page.waitFor('!!window.CM && !!CM.shell && CM.shell.current() === "title" && !!document.querySelector("[data-sound-toggle]")', 5000);
    ok(await page.eval('CM.sound.level() === "medium"'), 'sound defaults to Medium');
    await page.click('[data-sound-toggle]');
    ok(await page.eval('CM.sound.level() === "off" && document.querySelector("[data-sound-toggle]").getAttribute("aria-pressed") === "false"'), 'title speaker mutes');
    await page.click('[data-sound-toggle]');
    ok(await page.eval('CM.sound.level() === "medium" && document.querySelector("[data-sound-toggle]").getAttribute("aria-pressed") === "true"'), 'title speaker restores Medium');
    ok(await page.eval(`(() => { const a = document.querySelector('[data-sound-toggle]').getBoundingClientRect(), b = document.querySelector('[data-fullscreen]').getBoundingClientRect();
      return a.width >= 44 && a.height >= 44 && (b.width === 0 || a.right <= b.left || a.left >= b.right); })()`), 'speaker is a 44 px target clear of Fullscreen');
    await page.screenshot(path.join(shots, 'fx-title-390x844.png'));
    // Phone width, mid-effect: a Mythic cast held at its peak for the screenshot.
    await toTable(page);
    await page.eval(() => { CM.match.hands.White = ['orbit']; CM.bus.emit('reveal', {seat: 'White', newest: null}); return true; });
    await page.wait(500);
    await page.eval(() => {
      CM.session.settle = () => true; // hold the board for the picture
      const s = CM.match.s, b = s.b.slice(); b[51] = ''; CM.match.s = {...s, b};
      CM.session.arm(0); CM.session.select(59); CM.session.select(42);
      return true;
    });
    await page.wait(450);
    await page.eval(() => { for (const a of document.getAnimations()) if (a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.fx, .fx-table')) a.pause(); return true; });
    ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), '390 px: no overflow during an effect');
    await page.screenshot(path.join(shots, 'fx-mythic-390x844.png'));
    clean(page, 'title run');
  });
}

async function reducedRun() {
  await cdp.run(url, {width: 1366, height: 768, reducedMotion: true}, async page => {
    await page.waitFor('CM.shell.current() === "title"', 5000);
    await page.eval(() => {
      window.__transformAnims = [];
      const orig = Element.prototype.animate;
      Element.prototype.animate = function (kf, o) {
        const list = Array.isArray(kf) ? kf : [kf];
        // Movement = a transform that changes between keyframes (a fixed rotate or offset is not movement).
        const moving = new Set(list.map(f => (f && f.transform) || 'none')).size > 1;
        if (moving && this.closest && (this.closest('.fx, .fx-table, .mo-banner') || this.matches('[data-board]'))) window.__transformAnims.push(this.className + ' ' + JSON.stringify(list.map(f => f.transform)));
        return orig.call(this, kf, o);
      };
      return true;
    });
    await toTable(page);
    await knightCapture(page);
    await page.eval(() => { CM.match.hands.White = ['phoenix']; CM.bus.emit('reveal', {seat: 'White', newest: null}); return true; });
    await page.wait(300);
    await page.eval(() => CM.session.arm(0));
    await page.eval(() => { CM.session.select(42); CM.session.select(27); return true; });
    await page.wait(400);
    const k = await kinds(page);
    ok(/fx-ring/.test(k) && /fx-veil/.test(k) && !/fx-wave|fx-glow|fx-shard|fx-comet/.test(k), `reduced motion: fades only, no wave, glow, shards or comet (${k})`);
    await page.eval(() => { CM.bus.emit('effect', {kind: 'die', seat: 'White', at: 27, piece: 'p'}); CM.bus.emit('world', {id: 'chaos'}); return true; });
    await page.waitFor('document.querySelector("#overlay .mo-banner.is-static .fx-cardback")', 2000);
    ok(await page.eval('!!document.querySelector(".fx-spirit") && !!document.querySelector(".mo-banner__close")'), 'reduced motion: the plague spirit and the Pandemonium art still show; the plate is still with Dismiss');
    await page.click('.mo-banner__close');
    const moving = await page.eval('window.__transformAnims');
    ok(moving.length === 0, `reduced motion: no transform keyframes on fx or the board: ${JSON.stringify(moving)}`);
    clean(page, 'reduced');
  });
}

(async () => {
  await main();
  await statusRun();
  await titleRun();
  await reducedRun();
  console.log(`PASS fx ${passed} checks`);
})().catch(e => { console.error('FAIL fx after ' + passed + ' checks: ' + e.message); process.exit(1); });
