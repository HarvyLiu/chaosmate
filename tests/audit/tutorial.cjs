'use strict';
// Play from the real title on file:// and, with --url, a local HTTP entry.
const assert = require('node:assert/strict');
const os = require('node:os'), path = require('node:path');
const {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');

const file = pathToFileURL(path.resolve(__dirname, '../../index.html')).href;
const urlIndex = process.argv.indexOf('--url');
const served = urlIndex < 0 ? file : process.argv[urlIndex + 1];
const shots = process.env.CM_TUTORIAL_SHOTS || path.join(os.tmpdir(), 'opencode', 'v3');
const at = sq => (8 - Number(sq[1])) * 8 + 'abcdefgh'.indexOf(sq[0]);
const squareButton = sq => `[data-sq="${at(sq)}"]`;
const card = '.hand__slot';
const selectCard = '#dialog .cm-dialog__actions .btn--primary';
const exit = '[data-lesson-exit]';
const closed = '!document.querySelector("dialog[open]")';
let passed = 0;
function check(value, note) { assert.ok(value, note); passed++; }

async function play(page, {name, url: entry, touch, landing, reply, lifecycle}) {
  const wait = expr => page.waitFor(expr, 5000);
  const snap = stage => page.screenshot(path.join(shots, `tutorial-${name}-${stage}.png`));
  async function press(selector) {
    await page.eval(s => document.querySelector(s)?.scrollIntoView({block: 'nearest'}), selector);
    await wait(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el || el.disabled) return false;
      const r = el.getBoundingClientRect();
      return r.width && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })()`);
    const {x, y} = await page.center(selector);
    await (touch ? page.tap(x, y) : page.mouse(x, y));
  }
  const sq = name => press(squareButton(name));
  const ply = (n, phase = 'play') => wait(`CM.match.history.length === ${n} && CM.match.phase === '${phase}'`);
  const focus = () => page.eval(() => document.activeElement?.id);

  const storage = await page.eval(() => {
    window.events = {moves: [], draws: [], skipped: []};
    CM.bus.on('move', move => events.moves.push([square(move.from), square(move.to), move.card || null]));
    CM.bus.on('draw', draw => events.draws.push(draw.id));
    for (const event of ['handoff', 'over', 'world', 'place', 'duel', 'solo-ready', 'net']) CM.bus.on(event, () => events.skipped.push(event));
    CM.settings.set({clock: 'game', format: 'Rapid', preset: 'Chaos', world: 'duel'});
    CM.decks.randomize('White', () => .27);
    CM.decks.randomize('Black', () => .73);
    localStorage.setItem('cm.online', JSON.stringify({server: CM.config.server(), code: 'ABCDEF',
      seat: 'Black', token: 'test-room-resume', at: Date.now()}));
    return Object.fromEntries(Object.entries(localStorage));
  });
  async function unchanged() {
    assert.deepEqual(await page.eval(() => Object.fromEntries(Object.entries(localStorage))), {...storage, 'cm.tutorial.seen': '1'});
    passed++;
  }
  async function launch(fromKeyboard = false) {
    await press('[data-howto]');
    check(await page.eval(() => {
      const guide = document.querySelector('.mo-howto'), first = guide.firstElementChild, dialog = guide.closest('dialog');
      const target = first.getBoundingClientRect(), box = dialog.getBoundingClientRect();
      return first.textContent === CM.t('tutorial.start') && first === document.activeElement &&
        guide.querySelectorAll('section').length === 4 && target.top >= box.top && target.bottom <= box.bottom;
    }), 'the guide offers focused Start tutorial above all four reference sections');
    await wait('getComputedStyle(document.querySelector("#dialog")).opacity === "1"');
    await snap('guide');
    if (fromKeyboard) await page.key('Enter');
    else await press('.mo-howto__start');
    await wait('CM.shell.current() === "table"');
    await ply(0);
    check(await page.eval(() => {
      const M = CM.match, expected = {e1: 'K', c2: 'P', e2: 'P', e8: 'k', e7: 'p', f8: 'b'};
      return M.mode === 'tutorial' && Object.values(M.clocks).every(ms => ms === 0) && !CM.session.tick() &&
        !M.s.rights && M.s.ep === -1 && !M.s.mode && !M.s.table && M.s.b.every((piece, at) => piece === (expected[square(at)] || '')) &&
        M.s.turn === 'White' && !M.seat && !M.hands.White.length && !M.hands.Black.length &&
        M.decks.White.join() === 'boots' && !M.decks.Black.length;
    }), 'the untimed position and one-card deck are independent of saved Chaos settings and decks');
    check(await focus() === 'lesson-title', 'focus lands on the instruction heading');
  }

  async function layout(stage) {
    await wait('!document.documentElement.classList.contains("is-transitioning")');
    await page.wait(220); // Capture the settled board markers and hand pose.
    const result = await page.eval(() => {
      const q = sel => document.querySelector(sel);
      const panel = q('[data-lesson]').getBoundingClientRect(), board = q('[data-board]').getBoundingClientRect();
      const bounds = r => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const buttons = [...q('[data-lesson]').querySelectorAll('button')].filter(b => b.getClientRects().length);
      const card = q('.hand__slot')?.getBoundingClientRect();
      return {panel: panel.toJSON(), board: board.toJSON(), card: card?.toJSON(),
        clear: bounds(panel) && bounds(board) && !overlap(panel, board) &&
          (!card || bounds(card) && !overlap(card, panel) && !overlap(card, board)) &&
          buttons.every(b => bounds(b.getBoundingClientRect()) && b.offsetHeight >= 44 && b.scrollWidth <= b.clientWidth),
        text: q('#lesson-prompt').textContent, progress: q('[data-lesson-progress]').textContent,
        live: q('.lesson__instructions').getAttribute('role') === 'status', flipped: q('[data-board]').classList.contains('is-flipped')};
    });
    check(result.clear && result.live && !result.flipped, `${name} ${stage} layout: ${JSON.stringify(result)}`);
    await snap(stage);
  }

  check(await page.eval(() => document.querySelector('[data-howto]').classList.contains('is-first-visit')), 'How to Play is emphasized on the first visit');
  await launch(!touch);
  check(await page.eval(s => document.querySelector(s).matches('.is-lesson-cue[tabindex="0"]'), squareButton('e2')), 'source cue is the board tab stop');
  await layout('opening');
  // A normal legal chess move outside the lesson stays rejected, through either entry point.
  await sq('c2'); await sq('c4'); await sq('e2'); await sq('e3');
  check(await page.eval((c2, c4) => !CM.match.history.length && CM.match.s.b[c2] === 'P' &&
    !CM.session.submit({t: 'move', from: c2, to: c4}), at('c2'), at('c4')), 'wrong opening attempts cannot commit');
  await sq('e2');
  check(await page.eval(s => document.querySelector(s).matches('.is-lesson-cue.is-target'), squareButton('e4')), 'e4 gets the cue and the standard move marker');
  if (touch) await sq('e4');
  else {
    await page.key('Escape');
    await page.key('Enter');
    await page.key('ArrowUp'); await page.key('ArrowUp');
    await page.key('Space');
  }
  await ply(2);
  assert.deepEqual(await page.eval(() => [events.moves, events.draws]), [[['e2', 'e4', null], ['e7', 'e5', null]], ['boots']]);
  passed++;
  await sq('e4'); await sq(landing);
  check(await page.eval(() => CM.match.history.length === 2 && CM.match.hands.White[0] === 'boots' && CM.match.held === -1 &&
    document.querySelector('#lesson-prompt').textContent.includes(CM.cardName('boots')) &&
    document.querySelector('.is-lesson-card .hand__slot')), 'unarmed side step stays put and the card cue uses the local name');
  await layout('draw');

  async function toggleCard() {
    await press(card);
    if (touch) {
      await wait('document.querySelector("dialog[open].cm-inspect")');
      await press(selectCard);
      await wait(closed);
    }
  }
  if (touch) await press(card);
  else {
    await page.eval(s => document.querySelector(s).focus(), card);
    await page.send('Input.dispatchKeyEvent', {type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8});
    await page.send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8});
  }
  await wait('document.querySelector("dialog[open].cm-inspect")');
  await snap('details');
  if (touch) await press('#dialog .cm-dialog__actions .btn--quiet');
  else await page.key('Escape');
  await wait(closed);
  check(await page.eval(() => CM.match.held < 0 && document.activeElement?.matches('.hand__slot')), 'dismissing details restores card focus without arming');
  if (touch) await toggleCard();
  else await page.key('Enter');
  if (touch) await toggleCard();
  else await page.key('Space');
  check(await page.eval(() => CM.match.held < 0 && CM.match.hands.White.join() === 'boots'), 'disarm retains Rain Boots');
  await toggleCard();
  await sq('e4');
  const diamonds = await page.eval(() => [...document.querySelectorAll('.sq.is-card.is-target')].map(b => square(Number(b.dataset.sq))));
  check(diamonds.join() === 'd4,f4', 'the shared board shows both gold card-only targets');
  await layout('diamonds');
  await sq(landing);
  await ply(4);
  check(await page.eval(() => !kingSafe(CM.match.s, 'White') && document.querySelector('.sq.is-check')?.dataset.sq === '60' &&
    CM.match.used.White.join() === 'boots' && !CM.match.hands.White.length && !document.querySelector('.hand__slot')),
  'spending the card leads to a live bishop check on e1');
  await sq('e1'); await sq('d2');
  check(await page.eval(() => CM.match.history.length === 4 && !kingSafe(CM.match.s, 'White')), 'a move that leaves White in check cannot commit');
  check(await page.eval(() => !document.querySelector('#lesson-hint').hidden), 'a wrong square opens the current hint');
  const boardTop = await page.eval(() => document.querySelector('[data-board]').getBoundingClientRect().top);
  await press('[data-lesson-hint]');
  check(await page.eval(() => document.querySelector('#lesson-hint').hidden), 'the hint button can hide the hint');
  await press('[data-lesson-hint]');
  check(await page.eval(() => !document.querySelector('#lesson-hint').hidden), 'the optional hint is revealed');
  check(await page.eval(top => document.querySelector('[data-board]').getBoundingClientRect().top === top, boardTop), 'opening the hint preserves the board position');
  await layout('check');
  await sq(reply[0]); await sq(reply[1]);
  await ply(5, 'complete');
  assert.deepEqual(await page.eval(() => events.moves), [
    ['e2', 'e4', null], ['e7', 'e5', null], ['e4', landing, 'boots'], ['f8', 'b4', null], [...reply, null]
  ]);
  passed++;
  check(await focus() === 'lesson-title' && await page.eval(() => kingSafe(CM.match.s, 'White') &&
    !document.querySelector('.sq.is-check') && !events.skipped.length &&
    document.querySelector('#lesson-title').textContent === CM.t('tutorial.complete')), 'settled completion focuses the heading with a safe board and no match overlays');
  await layout('complete');
  await unchanged();

  if (lifecycle) {
    await press('[data-lesson-replay]');
    await ply(0);
    check(await focus() === 'lesson-title' && await page.eval(() => !CM.match.used.White.length && CM.match.decks.White[0] === 'boots'), 'Replay restores the position, card and focus');
    const holdPresentation = () => page.eval(() => {
      window.heldIdle = false;
      const idle = CM.fx.boardIdle;
      CM.fx.boardIdle = () => new Promise(resolve => {
        heldIdle = true;
        window.release = () => { CM.fx.boardIdle = idle; resolve(); };
      });
    });
    await holdPresentation();
    await sq('e2'); await sq('e4');
    await wait('window.heldIdle');
    await sq('e7'); await sq('e5'); // rapid input can neither advance a settling turn nor play Black
    const token = await page.eval(() => CM.session.settleToken());
    await press(exit);
    await wait('CM.shell.current() === "title"');
    await page.eval(() => window.release());
    check(await page.eval(() => CM.match.phase === 'idle' && events.moves.length === 6 &&
      !!document.querySelector('[data-return]')), 'exit during settle discards the position and returns to a resumable title');
    await launch();
    await holdPresentation();
    await sq('e2'); await sq('e4');
    check(await page.eval(token => !CM.session.settle(token), token), 'an old callback cannot settle the same ply in a fresh attempt');
    await wait('window.heldIdle');
    await page.eval(() => { CM.shell.go('title'); window.release(); });
    await wait('CM.shell.current() === "title"');
    check(await page.eval(() => CM.match.phase === 'idle' && events.moves.length === 7), 'navigation cancels a held reply before swapping screens');
    await launch();
    await sq('e2'); await sq('e4');
    await page.send('Page.reload');
    await wait('window.CM?.shell?.current() === "title"');
    check(await page.eval(() => CM.match.phase === 'idle' && !!document.querySelector('[data-return]')), 'reload discards the attempt and retains the saved room');
  } else {
    await press('[data-lesson-play]');
    await wait('CM.shell.current() === "setup"');
    check(await page.eval(() => CM.match.phase === 'idle' && CM.settings.preset === 'Chaos'), 'Play opens regular Setup with saved preferences');
    await press('[data-start]');
    await wait('CM.shell.current() === "table" && CM.match.mode === "local"');
    check(await page.eval(() => CM.match.clock === 'game' && CM.match.s.mode === 'duel' &&
      !document.querySelector('[data-table]').classList.contains('is-tutorial')), 'regular Setup starts the configured Pass & Play game');
  }
  await unchanged();
  const errors = page.errors();
  if (entry.startsWith('file:')) {
    // A normal file launch cannot fetch sources for Online's engine hash. Local features use the loaded scripts.
    const hashSource = /file:\/\/\/[^'"]*\/(?:game\.js|app\/core\/decks\.js)/;
    errors.log = errors.log.filter(line => !(hashSource.test(line) && /blocked by CORS policy|net::ERR_FAILED/.test(line)));
    errors.failed = errors.failed.filter(line => !(hashSource.test(line) && line.endsWith('net::ERR_FAILED')));
  }
  check(Object.values(errors).every(list => !list.length), JSON.stringify(errors));
  console.log(`  ${name} passed`);
}

(async () => {
  const configs = [
    {name: 'desktop-en', url: file, width: 1440, height: 900, landing: 'd4', reply: ['e1', 'f1'], lifecycle: true},
    {name: 'portrait-zh', url: served, width: 390, height: 844, lang: 'zh-TW', mobile: true, touch: true, landing: 'f4', reply: ['c2', 'c3']},
    {name: 'portrait-en', url: served, width: 390, height: 844, mobile: true, touch: true, landing: 'd4', reply: ['e1', 'e2']},
    {name: 'landscape-en-reduced', url: served, width: 844, height: 390, mobile: true, touch: true, reducedMotion: true, landing: 'd4', reply: ['c2', 'c3']}
  ];
  for (const config of configs) await cdp.run(config.url, {...config, fileAccess: false}, page => play(page, config));
  console.log(`Tutorial Chrome audit: ${passed} checks passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
