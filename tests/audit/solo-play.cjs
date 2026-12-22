'use strict';
// Solo Setup, fixed-seat table, private effects and live fight through the browser UI.
const assert = require('node:assert/strict');
const os = require('node:os'), path = require('node:path');
const {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const url = pathToFileURL(path.resolve(__dirname, '../../index.html')).href;
const shots = process.env.CM_SOLO_SHOTS || path.join(os.tmpdir(), 'opencode', 'v3');
const intro = '.mo-solo-intro .btn--primary';
const ready = 'CM.match.phase === "play"';
const duel = '.mo-duel';
const next = '.mo-view--result .btn--primary';
const at = name => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);
const move = (from, to, card = null, place = null) => ({t: 'move', from: at(from), to: at(to), card, place});
const snap = (page, name) => page.screenshot(path.join(shots, `solo-${name}.png`));
let passed = 0;
function check(value, note) { assert.ok(value, note); passed++; }

async function press(page, sel, touch = false) {
  await page.eval(s => document.querySelector(s)?.scrollIntoView({block: 'center'}), sel);
  await page.waitFor(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if (!el || el.disabled) return false;
    const r = el.getBoundingClientRect();
    return r.width && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })()`, 5000);
  const {x, y} = await page.center(sel);
  await (touch ? page.tap(x, y) : page.mouse(x, y));
}

async function trace(page) {
  await page.eval(() => {
    window.trace = {phases: [], effects: [], draws: [], ready: [], jobs: [], duels: []};
    for (const event of ['start', 'handoff', 'move', 'place', 'promote', 'over']) CM.bus.on(event, () => trace.phases.push(event));
    CM.bus.on('effect', e => trace.effects.push(e));
    CM.bus.on('draw', d => trace.draws.push(d));
    CM.bus.on('duel', d => trace.duels.push(d));
    CM.bus.on('solo-ready', ({seat}) => trace.ready.push(seat));
    const play = CM.solo.playTurn;
    CM.solo.playTurn = (...args) => {
      if (window.holdComputer) return;
      return play(...args).then(result => trace.jobs.push(result));
    };
  });
}

async function stage(page, config) {
  check(await page.eval(({seat, difficulty = 'normal', pieces, world, turn, swapped, hands, piles, status, woken, clock}) => {
    const {session: S, match: M, settings} = CM;
    settings.set({clock: clock || 'move', format: 'Bullet', preset: 'Standard', moveSec: 15});
    window.holdComputer = true;
    if (!S.startSolo({side: seat, difficulty, random: () => .63})) return false;
    M.s.b.fill('');
    M.s.rights = '';
    for (let i = 0; i < 64; i++) M.s.b[i] = pieces[square(i)] || '';
    Object.assign(M.s, {mode: world || null, swapped: !!swapped, turn: turn || 'White', status: status || [], woken: woken || []});
    if (hands) Object.assign(M.hands, hands);
    if (piles) Object.assign(M.decks, piles);
    // Repaint the staged opening before any clock or planner can start.
    CM.bus.emit('start', {preset: M.preset});
    for (const log of Object.values(trace)) log.length = 0;
    return true;
  }, config), 'stage a legal browser position');
}

async function enter(page, touch) {
  await press(page, intro, touch);
  await page.waitFor(ready, 5000);
}

async function action(page, intent, computer = true) {
  check(await page.eval((a, cpu) => cpu ? CM.session.submitComputer(CM.session.soloToken(), a) : CM.session.submit(a), intent, computer), 'typed intent accepted');
}

async function difficultySetup(page, touch, lang) {
  const group = '[data-solo-difficulty]';
  await press(page, '[data-go="setup"]', touch);
  await page.waitFor('document.querySelector("[data-solo-difficulty]")');
  check(await page.eval(selector => document.querySelector(selector).hidden, group), 'difficulty is hidden in Pass & Play');
  await press(page, '[data-mode="solo"]', touch);
  await page.eval(selector => document.querySelector(selector).scrollIntoView({block: 'nearest'}), group);
  const labels = lang === 'zh-TW' ? ['難度', '簡單', '普通'] : ['Difficulty', 'Easy', 'Normal'];
  check(await page.eval((selector, labels) => {
    const section = document.querySelector(selector), group = section.querySelector('[role="group"]');
    const label = document.getElementById(group.getAttribute('aria-labelledby'));
    const buttons = [...group.querySelectorAll('button')];
    const width = group.getBoundingClientRect().width;
    return !section.hidden && label?.textContent === labels[0] && buttons.length === 2 &&
      buttons.every((button, index) => {
        const r = button.getBoundingClientRect();
        return button.textContent.trim() === labels[index + 1] && button.ariaPressed === String(index === 0) &&
          r.left >= 0 && r.right <= innerWidth && r.height >= 36 && r.width >= width * .45 &&
          button.scrollWidth <= button.clientWidth;
      });
  }, group, labels), `${lang} ${touch ? '390 px' : 'desktop'} labels, selection and bounds`);
  await press(page, '[data-difficulty="normal"]', touch);
  check(await page.eval(() => document.querySelector('[data-difficulty="easy"]').ariaPressed === 'false' &&
    document.querySelector('[data-difficulty="normal"]').ariaPressed === 'true'), 'Normal can be selected');
  await press(page, '[data-difficulty="easy"]', touch);
  if (!touch) await page.eval(() => window.scrollTo(0, 0));
  await page.wait(350); // Let the existing selection glide and Setup transition finish before the screenshot.
  await snap(page, `difficulty-${touch ? '390' : 'desktop'}-${lang}`);
  check(page.clean(), JSON.stringify(page.errors()));
}

async function setup(page, touch) {
  const difficulty = touch ? 'easy' : 'normal';
  await trace(page);
  await press(page, '[data-go="setup"]', touch);
  await press(page, '[data-mode="solo"]', touch);
  check(await page.eval(() => document.querySelector('[data-side="White"]').ariaPressed === 'true' &&
    document.querySelector('.deck-slot[data-seat="Black"]').hidden &&
    document.querySelector('[data-edit="White"]').ariaLabel === CM.t('setup.solo.edit')), 'Solo defaults to White and shows one named draft');
  if (!touch) await press(page, '[data-difficulty="normal"]');
  if (touch) {
    await press(page, '[data-side="Black"]', true);
    await snap(page, 'setup-390-zh');
    await page.eval(() => document.querySelector('.deck-slot[data-seat="White"]').scrollIntoView({block: 'center'}));
    await snap(page, 'deck-390-zh');
    await press(page, '[data-edit="White"]', true);
    await page.waitFor('CM.shell.current() === "collection"');
    check(await page.eval(() => !document.querySelector('.cl-seats') && document.querySelector('.cl-deck__handle').ariaLabel.startsWith(CM.t('setup.deck.yours'))), 'fixed Solo draft and localized accessible label in Collection');
    await press(page, '.cl-back', true);
    await page.waitFor('CM.shell.current() === "setup"');
    check(await page.eval('document.querySelector("[data-side=Black]").ariaPressed === "true"'), 'Black survives editing the deck');
  }
  await press(page, '[data-start]', touch);
  await page.waitFor('document.querySelector("dialog.mo-solo-intro[open]")');
  const side = touch ? 'Black' : 'White';
  check(await page.eval((seat, difficulty) => CM.match.phase === 'opening' && CM.session.playerSeat() === seat &&
    CM.match.seat === null && CM.match.soloDifficulty === difficulty &&
    document.querySelector('#dialog-title').textContent === CM.t('solo.assigned', {assignedSeat: seat}), side, difficulty),
  'side and difficulty apply before running clocks and stay local');
  if (touch) {
    await page.waitFor('getComputedStyle(document.getElementById("dialog")).opacity === "1"');
    await snap(page, 'assigned-390-zh');
  }
  await enter(page, touch);
  if (!touch) {
    await press(page, '[data-sq="52"]');
    await press(page, '[data-sq="36"]');
  }
  await page.waitFor(`CM.match.history.length === ${touch ? 1 : 2} && CM.session.activeSeat() === CM.session.playerSeat() && ${ready}`, 4500);
  check(await page.eval(() => {
    const table = document.querySelector('[data-table]'), top = document.querySelector('[data-bar="top"]');
    const human = CM.session.playerSeat(), cpu = enemy(human), counts = top.querySelector('[data-stack="hand"]');
    return table.classList.contains('is-solo') && document.querySelector('[data-bar="bottom"]').dataset.seat === human &&
      document.querySelector('[data-board]').classList.contains('is-flipped') === (human === 'Black') &&
      top.querySelector('[data-name]').textContent === CM.t('solo.computer') &&
      counts.ariaLabel === CM.t('solo.counts', {n: CM.match.hands[cpu].length, deck: CM.match.decks[cpu].length}) &&
      !trace.phases.includes('handoff') && trace.jobs.some(x => x.committed && x.reason === 'worker-unavailable');
  }), 'fixed view, public counts, real file fallback and no curtain');
  if (touch) {
    await press(page, `[data-sq="${at('e7')}"]`, true);
    await press(page, `[data-sq="${at('e5')}"]`, true);
    await page.waitFor('CM.match.history.length === 3 && CM.session.activeSeat() === "Black" && CM.match.phase === "play"');
    check(await page.eval(() => document.querySelector('.hand__face [data-card]')?.dataset.card === CM.match.hands.Black[0]), 'a real touch move draws to the visible Black hand');
  }
}

async function privacyAndControllers(page) {
  const ownTrap = at('c6'), otherTrap = at('e4');
  await stage(page, {seat: 'Black', pieces: {a1: 'K', e1: 'R', e6: 'k', d2: 'P', c5: 'n'}, hands: {White: ['snare', 'post'], Black: ['boots']},
    piles: {White: ['watch', 'dragon'], Black: []}, status: [{kind: 'trap', at: ownTrap, owner: 'Black', seat: 'Black'}]});
  await enter(page);
  check(await page.eval(sq => document.querySelector(`[data-sq="${sq}"] .sq__snare:not([hidden])`) &&
    document.querySelector('[data-status]').textContent === CM.t('solo.thinking', {turnArmy: 'White'}) &&
    !document.querySelector('[data-sq].is-movable'), ownTrap), 'human Snare and localized thinking status are visible while computer input is locked');
  await action(page, move('d2', 'd3', 'snare', otherTrap));
  await page.waitFor(ready);
  check(await page.eval(sq => {
    const nodes = [...document.querySelectorAll('[data-sq]')];
    return !nodes[sq].querySelector('.sq__snare') && !nodes[sq].ariaLabel.includes(CM.t('table.st.snare')) &&
      document.querySelector('[data-played-face]').dataset.id === 'snare' &&
      document.querySelector('.hand__face [data-card="boots"]') &&
      !trace.effects.some(e => e.kind === 'trap' && e.seat === 'White') &&
      trace.draws.some(e => e.seat === 'White' && e.id === null) && !trace.phases.includes('place');
  }, otherTrap), 'public played Snare, hidden placement and draw, persistent human hand');
  await action(page, move('c5', 'e4'), false);
  await page.waitFor(ready);
  check(await page.eval(() => CM.match.lastMove.effects.some(e => e.kind === 'spring' && e.result === 'held') &&
    !trace.effects.some(e => e.kind === 'spring' && e.result === 'held')), 'held Snare report never reaches the table');
  await action(page, move('d3', 'd4', 'post'));
  await page.waitFor(ready);
  check(await page.eval(() => trace.effects.some(e => e.kind === 'draw' && e.seat === 'White' && e.id === null && e.hidden) &&
    !document.querySelector('.hand__face [data-card="dragon"], .hand__face [data-card="watch"]')), 'extra draw generated a card back without its identity');

  await stage(page, {seat: 'Black', pieces: {e1: 'K', e8: 'k', d2: 'P', d7: 'p', b1: 'N'}, hands: {White: ['borrow'], Black: ['boots']}, piles: {White: [], Black: []}});
  await enter(page);
  await action(page, move('d2', 'd3', 'borrow'));
  await page.waitFor(ready);
  check(await page.eval(() => trace.ready.join() === 'White,White' && CM.match.s.turn === 'Black' &&
    !document.querySelector('[data-board]').classList.contains('is-flipped') && document.querySelector('[data-bar="bottom"]').dataset.seat === 'Black'), 'loan reorients with consecutive computer plies');
  await action(page, move('d7', 'd6'));
  await page.waitFor(ready);
  await action(page, move('b1', 'c3'), false);
  await page.waitFor(ready);
  check(await page.eval(() => trace.ready.join() === 'White,White,Black,Black' && document.querySelector('[data-board]').classList.contains('is-flipped') &&
    document.querySelector('.hand__face [data-card="boots"]')), 'loan expiry reorients with consecutive human plies and retains the same hand');
}

async function fight(page, touch) {
  const seat = touch ? 'Black' : 'White', flipped = touch;
  await stage(page, {seat, difficulty: touch ? 'easy' : 'normal', swapped: flipped, world: 'duel',
    pieces: {e1: 'K', e8: 'k', e4: 'P', d5: 'p'}, piles: {White: [], Black: []}});
  await enter(page, touch);
  await page.eval(() => {
    const step = CM.fighter.step;
    window.fightInputs = [];
    CM.fighter.step = (s, input) => { fightInputs.push([s.t, ...input]); return step(s, input); };
  });
  if (touch) {
    await press(page, `[data-sq="${at('e4')}"]`, true);
    await press(page, `[data-sq="${at('d5')}"]`, true);
  } else {
    // The computer attacks with Black once the human ends the first ply.
    await action(page, move('e1', 'f1'), false);
    await page.waitFor(ready);
    await action(page, move('d5', 'e4'));
  }
  await page.waitFor('document.querySelector(".mo-duel[open] .mo-view--fight.is-active") || document.querySelector(".mo-duel[open] .mo-view--fight:not([hidden])")');
  check(await page.eval((human, isTouch) => {
    const body = document.querySelector('.mo-duel__content');
    const pads = body.querySelectorAll('.fl-pad'), keys = body.querySelectorAll('.fl-keys');
    return CM.match.fight[isTouch ? 'attacker' : 'defender'] === human && pads.length === 1 && keys.length === 1 &&
      pads[0].dataset.seat === human && pads[0].dataset.seatLabel === CM.seatName(human) &&
      getComputedStyle(pads[0]).display === (isTouch ? 'flex' : 'none') &&
      [...pads[0].querySelectorAll('.fl-btn')].every(b => b.ariaLabel);
  }, seat, touch), 'live fighter maps attacker and defender by seat with one localized control set');
  await page.waitFor('fightInputs.length > 30');
  if (touch) await snap(page, 'fighter-390-zh');
  const clocks = await page.eval('JSON.stringify(CM.match.clocks)');
  await press(page, '.fl-pause', touch);
  const frames = await page.eval('fightInputs.length');
  await page.wait(220);
  check(await page.eval(n => fightInputs.length === n && CM.match.phase === 'duel', frames), 'pause stops simulation ticks');
  await press(page, '.fl-pause', touch);
  check(await page.eval(() => {
    Object.defineProperty(document, 'hidden', {configurable: true, value: true});
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    return document.querySelector('.fl-pause').textContent === CM.t('moments.duel.resume');
  }), 'backgrounding pauses a live Solo fight and waits for Resume');
  await press(page, '.fl-pause', touch);
  if (touch) {
    const {x, y} = await page.center('.fl-pad [aria-label="' + await page.eval('CM.t("moments.pad.right")') + '"]');
    await page.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
    await page.wait(145);
    await page.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  } else {
    await page.send('Input.dispatchKeyEvent', {type: 'rawKeyDown', code: 'KeyD', key: 'd', windowsVirtualKeyCode: 68});
    await page.send('Input.dispatchKeyEvent', {type: 'rawKeyDown', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39});
    await page.wait(145);
    await page.send('Input.dispatchKeyEvent', {type: 'keyUp', code: 'KeyD', key: 'd', windowsVirtualKeyCode: 68});
    await page.send('Input.dispatchKeyEvent', {type: 'keyUp', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39});
  }
  check(await page.eval(isTouch => fightInputs.find(([, a, b]) => isTouch ? b : a)?.[0] === (isTouch ? 26 : 14) &&
    fightInputs.some(([, a, b]) => isTouch ? a & CM.fighter.KEY.R : b & CM.fighter.KEY.L), touch), 'CPU observes reaction delay and only the human fighter receives mapped input');
  check(await page.eval('JSON.stringify(CM.match.clocks)') === clocks, 'board clocks stay paused across fight and pause');
  await page.waitFor(`!!document.querySelector("${next}:not(:disabled)") && CM.match.phase === "resolving"`, 34000);
  const ply = await page.eval('CM.match.history.length');
  await page.wait(600);
  check(await page.eval(n => CM.match.phase === 'resolving' && CM.match.history.length === n, ply), 'Continue holds the result and next clock');
  await press(page, next, touch);
  await page.waitFor(ready, 4500);
  check(await page.eval(() => !document.querySelector('#dialog').open && !trace.phases.includes('handoff') &&
    ['capture won', 'defended'].includes(CM.match.history.at(-1).outcome)), 'duel authority resolves and Continue returns directly to Solo');
}

async function dismissWorld(page) {
  await page.waitFor('document.querySelector(".mo-banner")');
  const still = await page.eval('!!document.querySelector(".mo-banner.is-static")');
  await press(page, still ? '.mo-banner__close' : '.mo-banner', still);
}

async function worlds(page, touch) {
  await stage(page, {seat: 'White', world: 'chaos', pieces: {c3: 'K', h8: 'k', a2: 'P'},
    hands: {White: ['boots', 'hill'], Black: []}, piles: {White: [], Black: []}, woken: ['hill']});
  await press(page, intro, touch);
  await page.waitFor('document.querySelector(".mo-banner")');
  const clocks = await page.eval('JSON.stringify(CM.match.clocks)');
  await page.wait(200);
  check(await page.eval(() => CM.match.phase === 'opening' && !trace.ready.length &&
    document.querySelector('.mo-banner__name').textContent === CM.cardName('chaos')), 'Pandemonium entrance blocks initial play');
  check(await page.eval('JSON.stringify(CM.match.clocks)') === clocks, 'opening entrance keeps both clocks full');
  await dismissWorld(page);
  await page.waitFor(ready);
  await action(page, move('a2', 'a3', 'boots'), false);
  await page.waitFor(ready);
  check(await page.eval('CM.match.s.laws.includes("boots")'), 'Pandemonium changes the public laws');
  await action(page, move('h8', 'h7'));
  await page.waitFor(ready);
  await action(page, move('c3', 'd4', 'hill'), false);
  await page.waitFor('document.querySelector(".mo-banner")');
  const held = await page.eval('JSON.stringify(CM.match.clocks)');
  await page.wait(200);
  check(await page.eval(() => CM.match.phase === 'resolving' && !CM.match.result && !CM.match.s.laws?.length &&
    document.querySelector('.mo-banner__replaces').textContent === CM.t('moments.banner.replaces', {replacedCard: 'chaos'})), 'replacement waits, removes the old laws, and does not award the throne on landing');
  check(await page.eval('JSON.stringify(CM.match.clocks)') === held, 'replacement entrance keeps both clocks paused');
  await dismissWorld(page);
  await page.waitFor(ready);
  await action(page, move('h7', 'h8'));
  await page.waitFor('document.querySelector(".mo-over-dialog[open]")');
  check(await page.eval(() => /White seat wins.*Claim the Throne/.test(CM.match.result)), 'throne wins on the reply');

  await stage(page, {seat: 'Black', world: 'race', pieces: {g7: 'K', a1: 'k'}, piles: {White: [], Black: []}});
  await enter(page, touch);
  await action(page, move('g7', 'g8'));
  await page.waitFor('document.querySelector(".mo-over-dialog[open]")');
  check(await page.eval(() => /White seat wins.*Crown Run/.test(CM.match.result) &&
    document.querySelector('#dialog-title').textContent === CM.t('result.player.wins', {player: CM.t('solo.computer')})), 'computer wins Crown Run on arrival and is named in the result');
}

async function rematch(page, difficulty) {
  await page.eval(() => CM.shell.go('setup'));
  await press(page, '[data-side="Random"]');
  await press(page, `[data-difficulty="${difficulty}"]`);
  await page.eval(() => {
    window.sideCoin = .8;
    const startSolo = CM.session.startSolo;
    let seed = 734;
    CM.session.startSolo = options => {
      CM.session.startSolo = startSolo;
      return startSolo({...options, random: () => {
        if (sideCoin == null) return (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
        const value = sideCoin; sideCoin = null; return value;
      }});
    };
  });
  await press(page, '[data-start]');
  await enter(page);
  const first = await page.eval(() => ({seat: CM.match.humanSeat, difficulty: CM.match.soloDifficulty, human: CM.match.decks.Black.slice().sort(),
    computer: CM.match.decks.White.slice().sort(), token: CM.session.soloToken()}));
  check(first.seat === 'Black' && first.difficulty === difficulty, 'Random assigns the initial side and chosen difficulty before play');
  await press(page, '[data-menu]');
  await press(page, '.mo-menu__btn--danger');
  await press(page, '.cm-dialog__actions .btn--danger');
  await page.waitFor('document.querySelector(".mo-over-dialog[open]")');
  check(await page.eval(() => CM.match.result === 'White seat wins · resignation' && CM.match.history.length === 0),
    'resigning during the computer turn concedes the human seat');
  await page.eval('sideCoin = .2');
  await press(page, '.mo-over-dialog .btn--primary');
  await page.waitFor('document.querySelector(".mo-solo-intro[open]")');
  check(await page.eval(before => CM.match.humanSeat === 'White' && CM.match.soloDifficulty === before.difficulty &&
    JSON.stringify(CM.match.decks.White.slice().sort()) === JSON.stringify(before.human) &&
    JSON.stringify(CM.match.decks.Black.slice().sort()) !== JSON.stringify(before.computer) &&
    CM.decks.valid(CM.match.decks.Black) && !CM.session.readySolo(before.token), first), 'Random rerolls on rematch with the chosen difficulty and original human draft');
}

async function clockExpiry(page) {
  await stage(page, {seat: 'White', pieces: {e1: 'K', e8: 'k', d2: 'P'}, piles: {White: [], Black: []}, hands: {White: ['drummer'], Black: []}});
  await enter(page);
  check(await page.eval((from, to) => {
    const S = CM.session;
    if (!S.arm(0) || !S.select(from) || !S.select(to) || CM.match.phase !== 'place') return false;
    CM.match.clocks.White = 150;
    return !!document.querySelector('[data-ask]:not([hidden])');
  }, at('d2'), at('d3')), 'human enters a timed placement');
  await page.waitFor('CM.match.history.length === 1 && CM.match.phase === "play"');
  check(await page.eval(() => CM.match.lastMove.timeout && trace.effects.some(e => e.kind === 'place' && Number.isInteger(e.at)) &&
    document.querySelector('[data-ask]').hidden && !document.querySelector('.pc.is-ghost:not([hidden])')), 'Standard timeout auto-places through the clock loop and clears previews');

  await stage(page, {seat: 'White', clock: 'game', pieces: {e1: 'K', e8: 'k', d2: 'P', d7: 'p'}, piles: {White: [], Black: []}});
  await enter(page);
  check(await page.eval('CM.match.clocks.White === 60000 && CM.match.clocks.Black === 60000 && !CM.session.tick()'), 'Classic holds both clocks before the opening');
  await action(page, move('d2', 'd3'), false);
  await page.waitFor(ready);
  await page.eval('CM.match.clocks.Black = 80');
  await page.waitFor('document.querySelector(".mo-over-dialog[open]")');
  check(await page.eval(() => CM.match.result === 'White seat wins · time' && CM.match.history.length === 1 &&
    !CM.session.submitComputer(CM.session.soloToken(), {t: 'move', from: 11, to: 19})), 'Classic computer flag ends the match before a late move can commit');
}

async function cardFollowup(page, touch) {
  await stage(page, {seat: 'White', pieces: {f2: 'K', a8: 'k', d6: 'Q', g4: 'n', g3: 'd', e4: 'p'},
    hands: {White: [], Black: []}, piles: {White: [], Black: []},
    status: [{kind: 'charm', at: at('d6'), owner: 'White', plies: 4}]});
  await enter(page, touch);
  const square = name => `[data-sq="${at(name)}"]`;
  await press(page, square('d6'), touch);
  await press(page, square('f4'), touch);
  check(await page.eval(target => CM.match.phase === 'place' && CM.match.placing.squares.join() === String(target) &&
    document.querySelector('[data-ask]:not([hidden])'), at('g4')), 'Love Potion offers the conversion that saves the king');
  await press(page, square('g4'), touch);
  check(await page.eval((target, dragon) => CM.match.s.b[target] === 'N' && CM.match.s.b[dragon] === 'd', at('g4'), at('g3')),
    'the knight turns and the Dragon stays immune');

  await stage(page, {seat: 'White', pieces: {a1: 'K', a3: 'r', c2: 'b', c3: 'k'},
    hands: {White: ['blunder'], Black: []}, piles: {White: [], Black: []}});
  await enter(page, touch);
  check(await page.eval('CM.session.arm(0)'), 'Blunderbuss in hand can be armed under check');
  await press(page, square('a1'), touch);
  await press(page, square('a3'), touch);
  check(await page.eval((king, rook) => CM.match.s.b[king] === 'K' && !CM.match.s.b[rook] &&
    CM.match.s.status.some(x => x.kind === 'gun' && x.at === king) && CM.match.lastMove.effects.some(x => x.kind === 'shot'), at('a1'), at('a3')),
    'playing Blunderbuss shoots the checker and equips the stationary king');

  await stage(page, {seat: 'Black', pieces: {e1: 'K', e8: 'k', d2: 'P'}, hands: {White: ['post'], Black: []},
    piles: {White: ['dragon', 'watch'], Black: []}});
  await enter(page, touch);
  await page.eval('CM.fx.enable(true)');
  await action(page, move('d2', 'd3', 'post'));
  await page.waitFor('document.querySelector(".fx-played-card [data-card=post]")');
  check(await page.eval(reduced => {
    const card = document.querySelector('.fx-played-card'), anim = card.getAnimations()[0];
    const frames = anim.effect.getKeyframes();
    return getComputedStyle(card).pointerEvents === 'none' && !document.querySelector('.fx-played-card [data-card=dragon], .fx-played-card [data-card=watch]') &&
      frames.some(frame => frame.transform && frame.transform !== 'none') !== reduced;
  }, touch), 'opponent reveal shows the committed card only and uses a stationary fade under reduced motion');
  await page.eval(() => { const a = document.querySelector('.fx-played-card').getAnimations()[0]; a.pause(); a.currentTime = 400; });
  await page.waitFor('getComputedStyle(document.querySelector(".fx-played-card")).opacity === "1"');
  if (!touch) check(await page.eval('getComputedStyle(document.querySelector("[data-played-face]")).opacity === "0"'),
    'the rail card waits for the reveal to finish');
  await snap(page, touch ? 'opponent-card-390-zh' : 'opponent-card-desktop');
  await page.eval(() => document.querySelector('.fx-played-card').getAnimations()[0].play());
  await page.waitFor('!document.querySelector(".fx-played-card") && CM.match.phase === "play"');
  check(await page.eval(() => {
    const face = document.querySelector('[data-played-face]');
    return face.dataset.id === 'post' && getComputedStyle(face).opacity === '1';
  }), 'the revealed card remains in Last Played');
  await page.eval('CM.fx.enable(null)');
}

async function bomb(page, touch) {
  await stage(page, {seat: 'Black', pieces: {d4: 'K', b2: 'N', h8: 'k', e5: 'p'},
    hands: {White: ['bomb'], Black: []}, piles: {White: [], Black: []}});
  await enter(page, touch);
  await page.eval('CM.fx.enable(true)');
  await action(page, move('d4', 'c3', 'bomb'));
  await page.waitFor('document.querySelector(".fx-bomb")');
  await page.waitFor('CM.match.phase === "play" && CM.session.activeSeat() === "Black"');
  check(await page.eval(() => {
    const move = CM.match.history.at(-1);
    return move.seat === 'White' && move.wipe.pawns === 1 && !!document.querySelector('.fx-bomb') &&
      !document.querySelector('[data-bomb-outcome]').hidden;
  }), 'the computer cast shows the Starburst and result without holding the human turn');
  await action(page, move('h8', 'h7'), false);
  check(await page.eval(() => !document.querySelector('.fx-bomb') &&
    !document.querySelector('[data-bomb-outcome]').hidden), 'a following Solo ply replaces motion and keeps the outcome');
  await page.eval('CM.fx.enable(null)');
}

async function randomDeck(page, touch) {
  await page.eval(() => CM.shell.go('collection', {seat: 'White', back: 'title'}));
  if (touch) await press(page, '[data-handle]', true);
  const before = await page.eval(() => ({white: CM.decks.get('White'), black: CM.decks.get('Black')}));
  await press(page, '[data-random-deck]', touch);
  check(await page.eval(() => document.querySelector('#dialog-title').textContent === CM.t('collection.random')), 'random deck confirmation is localized');
  await press(page, '.cm-dialog__actions .btn--quiet', touch);
  await page.waitFor('!document.querySelector("#dialog[open]")');
  check(await page.eval(draft => JSON.stringify(CM.decks.get('White')) === JSON.stringify(draft), before.white), 'cancel preserves the saved draft');
  await press(page, '[data-random-deck]', touch);
  await press(page, '.cm-dialog__actions .btn--primary', touch);
  await page.waitFor('!document.querySelector("#dialog[open]")');
  check(await page.eval(drafts => {
    const white = CM.decks.get('White');
    CM.decks.reload();
    return white.length === CM.decks.size() && CM.decks.valid(white) &&
      JSON.stringify(white) === JSON.stringify(CM.decks.get('White')) && JSON.stringify(white) !== JSON.stringify(drafts.white) &&
      JSON.stringify(CM.decks.get('Black')) === JSON.stringify(drafts.black);
  }, before), 'random deck saves a full legal draft for the chosen seat');
}

async function fullMatch(preset, side, seed) {
  await cdp.run(url, {reducedMotion: true, fileAccess: false}, async page => {
    await page.eval(s => {
      const rng = seed => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
      const start = CM.session.startSolo, choose = CM.solo.playTurn;
      CM.session.startSolo = options => start({...options, random: rng(s)});
      CM.solo.playTurn = () => choose({seed: s + CM.match.history.length});
      const humanRandom = rng(s + 1);
      window.humanMove = () => {
        const M = CM.match, player = CM.session.playerSeat();
        const action = randomAction(M.s, humanRandom, M.hands[player].filter(id => CM.session.playable(id, player)));
        return CM.session.submit(action);
      };
    }, seed);
    await press(page, '[data-go="setup"]');
    await press(page, '[data-mode="solo"]');
    await press(page, '[data-difficulty="normal"]');
    await press(page, `[data-side="${side}"]`);
    await press(page, '[data-cards="6"]');
    await press(page, `[data-preset="${preset}"]`);
    if (preset === 'Chaos') await press(page, '[data-world="race"]');
    await press(page, '[data-start]');
    await enter(page);
    const nextHuman = 'CM.match.phase === "over" || CM.match.phase === "duel" || ' +
      '(CM.match.phase === "play" && CM.session.activeSeat() === CM.session.playerSeat())';
    await page.waitFor(nextHuman, 8500);
    for (let i = 0; i < 70; i++) {
      const phase = await page.eval('CM.match.phase');
      if (phase === 'over') break;
      if (phase === 'duel') {
        await page.waitFor(`!!document.querySelector("${next}:not(:disabled)")`, 34000);
        await press(page, next);
      } else {
        check(await page.eval('humanMove()'), `${preset} human move ${i + 1} is legal`);
      }
      await page.waitFor(nextHuman, 8500);
    }
    await page.waitFor('document.querySelector(".mo-over-dialog[open]")');
    const end = await page.eval(() => ({plies: CM.match.history.length, result: CM.match.result, laws: CM.match.s.laws || []}));
    check(end.plies > 3 && end.result && (preset !== 'Unhinged' || end.laws.length), JSON.stringify(end));
    console.log(`Full browser match, ${preset}: ${end.plies} plies, ${end.result}`);
  });
}

(async () => {
  if (process.argv.includes('--matches')) {
    for (const args of [['Standard', 'White', 2], ['Chaos', 'Black', 65], ['Unhinged', 'Black', 10]]) await fullMatch(...args);
    return;
  }
  for (const touch of [false, true]) {
    const options = touch ? {width: 390, height: 844, mobile: true, touch, reducedMotion: true} : {width: 1440, height: 900};
    for (const lang of ['en', 'zh-TW']) {
      await cdp.run(url, {...options, lang}, page => difficultySetup(page, touch, lang));
    }
    if (process.argv.includes('--setup')) continue;
    await cdp.run(url, {...options, fileAccess: false, lang: touch ? 'zh-TW' : 'en'}, async page => {
      await setup(page, touch);
      if (touch) await snap(page, 'table-390-zh');
      else await privacyAndControllers(page);
      await fight(page, touch);
      await worlds(page, touch);
      if (!touch) {
        await clockExpiry(page);
        for (const difficulty of ['easy', 'normal']) await rematch(page, difficulty);
      }
      await cardFollowup(page, touch);
      await bomb(page, touch);
      await randomDeck(page, touch);
      check(page.exceptions.length === 0 && page.console.length === 0, JSON.stringify(page.errors()));
    });
  }
  console.log(`Solo play audit: ${passed} checks passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
