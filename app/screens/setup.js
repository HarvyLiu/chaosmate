'use strict';
// Match setup (writer A). One screen, no dialogs: mode, time control, table rules (+ the opening world
// for Chaos, docs/design/table-rules.md), both seats' decks and Start. DOM is built once at mount; settings and deck
// changes (bus 'settings' / 'deck') only update attributes, classes and text.
(function () {
  const SEATS = ['White', 'Black'];
  const PRESET_TEXT = {
    'Standard': 'The full card pool. A Chaos world wakes when the die rolls a 6.', // shown as Full Table
    'Chaos': 'A Chaos world rules from the first move.',
    'Unhinged': 'Every move card played becomes a law for both sides, for the whole game. A rarer law replaces a commoner one on the same piece.'
  };
  // Random world: a small die face (five pips, like the Chaos die), outlined in the Chaos colour like the world gems.
  const DIE = '<svg class="setup__world-die" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/>' +
    [[5, 5], [11, 5], [8, 8], [5, 11], [11, 11]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.35" fill="currentColor"/>`).join('') + '</svg>';
  const worldName = id => id === 'random' ? 'Random' : CM.cardName(id);
  function worldNote(id) {
    if (!cards[id]) return 'A world is drawn at random and announced when the game starts. World cards leave the decks.';
    return `<strong>${CM.esc(CM.cardName(id))}:</strong> ${CM.esc(CM.cardText(id))}`;
  }
  const ARROW = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
  const LOCK = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false" fill="currentColor"><path d="M7 10V8a5 5 0 0 1 10 0v2h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm2 0h6V8a3 3 0 0 0-6 0z"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const GLOBE = '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="24" cy="24" r="16"/><path d="M8 24h32M24 8c-6 5-6 27 0 32M24 8c6 5 6 27 0 32"/></svg>';
  const piece = p => typeof chessman === 'function' ? chessman(p) : '';
  const clockLabel = f => `${formats[f][0] / 60}+${formats[f][1]}`;
  let offs = [], starting = false; // starting: Start was pressed; ignore further presses
  let mode = 'pass'; // last chosen mode, kept for this page load only
  const online = () => !!(CM.config && CM.config.server()); // no room server configured (production today): Online stays locked

  function build() {
    const S = CM.settings;
    const el = document.createElement('div');
    el.className = 'setup';
    el.innerHTML = '<div class="setup__inner">' +
      '<header class="setup__head">' +
        `<button type="button" class="btn btn--quiet btn--icon setup__back" data-back aria-label="Back to title">${ARROW}</button>` +
        '<h1 class="setup__title">New match</h1>' +
      '</header>' +
      '<div class="setup__body">' +
        '<div class="setup__options">' +
          '<section class="setup__section" aria-labelledby="setup-mode-label">' +
            '<h2 class="setup__label" id="setup-mode-label">Mode</h2>' +
            '<div class="setup__modes">' +
              `<button type="button" class="mode-tile" aria-pressed="true" data-mode="pass">` +
                `<span class="mode-tile__icon mode-tile__icon--pair">${piece('K')}${piece('k')}</span>` +
                '<span class="mode-tile__text"><span class="mode-tile__name">Pass &amp; Play</span><span class="mode-tile__sub">2 players \u00b7 one device</span></span>' +
                `<span class="mode-tile__badge mode-tile__badge--on" hidden>${CHECK}</span></button>` +
              `<button type="button" class="mode-tile" aria-pressed="false" data-mode="online">` +
                `<span class="mode-tile__icon">${GLOBE}</span>` +
                '<span class="mode-tile__text"><span class="mode-tile__name">Online</span><span class="mode-tile__sub" data-online-sub>Room codes</span></span>' +
                `<span class="mode-tile__badge mode-tile__badge--on" hidden>${CHECK}</span></button>` +
              `<button type="button" class="mode-tile is-locked" disabled data-mode="solo" aria-label="Solo, coming soon">` +
                `<span class="mode-tile__icon">${piece('N')}</span>` +
                '<span class="mode-tile__text"><span class="mode-tile__name">Solo</span><span class="mode-tile__sub">1 player \u00b7 practice</span></span>' +
                `<span class="mode-tile__badge mode-tile__badge--soon">${LOCK}Soon</span></button>` +
            '</div>' +
          '</section>' +
          '<section class="setup__section" aria-labelledby="setup-time-label">' +
            '<h2 class="setup__label" id="setup-time-label">Time control</h2>' +
            // docs/design/time-control.md: Standard (a fixed time per move, the default) or Classic (a game clock).
            '<div class="segmented setup__seg setup__seg--kind" role="group" aria-labelledby="setup-time-label">' +
              '<button type="button" data-clock="move" aria-pressed="false"><span class="setup__seg-main">Standard</span><span class="setup__seg-sub">Fixed time per move</span></button>' +
              '<button type="button" data-clock="game" aria-pressed="false"><span class="setup__seg-main">Classic</span><span class="setup__seg-sub">Game clock</span></button>' +
            '</div>' +
            '<div class="setup__tc" data-tc="move">' +
              '<div class="setup__tc-row"><span class="setup__tc-name" id="setup-sec-label">Time per move</span>' +
                '<div class="segmented setup__seg setup__seg--five" role="group" aria-labelledby="setup-sec-label">' +
                  S.moveSecs.map(n => `<button type="button" data-sec="${n}" aria-pressed="false" aria-label="${n} seconds"><span class="setup__seg-main">${n} s</span></button>`).join('') +
                '</div></div>' +
              '<div class="setup__tc-row"><span class="setup__tc-name" id="setup-cards-label">Cards per game</span>' +
                '<div class="segmented setup__seg setup__seg--five" role="group" aria-labelledby="setup-cards-label">' +
                  S.deckSizes.map(n => `<button type="button" data-cards="${n}" aria-pressed="false" aria-label="${n} cards"><span class="setup__seg-main">${n}</span></button>`).join('') +
                '</div></div>' +
              '<p class="setup__tc-note">When time runs out, a random legal move is played for you.</p>' +
            '</div>' +
            '<div class="setup__tc" data-tc="game">' +
              '<div class="segmented setup__seg" role="group" aria-label="Game clock">' +
                S.formats.map(f => `<button type="button" data-format="${f}" aria-pressed="false">` +
                  `<span class="setup__seg-main">${f} <b>${clockLabel(f)}</b></span><span class="setup__seg-sub">${formats[f][2]}-card decks</span></button>`).join('') +
              '</div>' +
            '</div>' +
          '</section>' +
          '<section class="setup__section" aria-labelledby="setup-rules-label">' +
            '<h2 class="setup__label" id="setup-rules-label">Table rules</h2>' +
            '<div class="segmented setup__seg setup__seg--rules" role="group" aria-labelledby="setup-rules-label">' +
              S.presets.map(p => `<button type="button" data-preset="${p}" aria-pressed="false"><span class="setup__seg-main">${CM.esc(S.presetName(p))}</span></button>`).join('') +
            '</div>' +
            '<p class="setup__desc" data-preset-text></p>' +
            '<div class="setup__world-block" data-worlds>' +
              '<div class="setup__worlds" role="group" aria-labelledby="setup-worlds-label">' +
                '<span class="setup__worlds-label" id="setup-worlds-label">World</span>' +
                S.worlds.map(id => `<button type="button" class="chip setup__world" data-world="${id}" aria-pressed="false">` +
                  `${id === 'random' ? DIE : '<span class="setup__world-gem" aria-hidden="true"></span>'}${CM.esc(worldName(id))}</button>`).join('') +
              '</div>' +
              '<p class="setup__world-note" data-world-note aria-live="polite"></p>' +
            '</div>' +
          '</section>' +
        '</div>' +
        '<section class="setup__decks" aria-labelledby="setup-decks-label">' +
          '<h2 class="setup__label" id="setup-decks-label" data-decks-label>Decks</h2>' +
          SEATS.map(seat =>
            `<div class="deck-slot" data-seat="${seat}">` +
              `<span class="deck-slot__pile" aria-hidden="true">${CM.cardBack()}${CM.cardBack()}</span>` +
              '<span class="deck-slot__info">' +
                `<span class="deck-slot__seat"><span class="deck-slot__piece">${piece(seat === 'White' ? 'K' : 'k')}</span><span data-seat-name>${seat}</span></span>` +
                '<span class="deck-slot__count tabular"><b data-count></b> / <span data-size></span></span>' +
                '<span class="deck-slot__status" data-status></span>' +
              '</span>' +
              `<button type="button" class="btn btn--quiet deck-slot__edit" data-edit="${seat}" aria-label="Edit ${seat} deck">Edit deck</button>` +
            '</div>').join('') +
        '</section>' +
        '<div class="setup__foot">' +
          '<p class="setup__reason" id="setup-reason" data-reason aria-live="polite"></p>' +
          '<button type="button" class="btn btn--primary btn--large setup__start" data-start aria-describedby="setup-reason">Start match</button>' +
          '<button type="button" class="btn btn--quiet setup__join" data-join hidden>Join with a code</button>' +
        '</div>' +
      '</div></div>';
    return el;
  }

  function shortBy(seat) { return CM.decks.size() - CM.decks.get(seat).length; }
  const cardsWord = n => n === 1 ? '1 card' : n + ' cards';

  function update(el) {
    const S = CM.settings;
    for (const b of el.querySelectorAll('[data-clock]')) b.setAttribute('aria-pressed', String(b.dataset.clock === S.clock));
    for (const b of el.querySelectorAll('[data-sec]')) b.setAttribute('aria-pressed', String(Number(b.dataset.sec) === S.moveSec));
    for (const b of el.querySelectorAll('[data-cards]')) b.setAttribute('aria-pressed', String(Number(b.dataset.cards) === S.deckSize));
    for (const b of el.querySelectorAll('[data-format]')) b.setAttribute('aria-pressed', String(b.dataset.format === S.format));
    const firstFill = el.querySelector('[data-preset-text]').textContent === ''; // first fill at mount stays still
    for (const tc of el.querySelectorAll('[data-tc]')) {
      const show = tc.dataset.tc === S.clock;
      if (tc.hidden !== show) continue;
      tc.hidden = !show;
      if (show && !firstFill && !CM.motion.reduced()) tc.animate([{opacity: 0, transform: 'translateY(-6px)'}, {opacity: 1, transform: 'none'}],
        {duration: 320, easing: 'cubic-bezier(0.33, 1, 0.68, 1)'});
    }
    for (const b of el.querySelectorAll('[data-preset]')) b.setAttribute('aria-pressed', String(b.dataset.preset === S.preset));
    const desc = el.querySelector('[data-preset-text]'), text = PRESET_TEXT[S.preset] || '';
    const soft = !CM.motion.reduced() && desc.textContent !== ''; // first fill at mount stays still
    if (desc.textContent !== text) {
      desc.textContent = text;
      if (soft) desc.animate([{opacity: 0, transform: 'translateY(4px)'}, {opacity: 1, transform: 'none'}],
        {duration: 280, easing: 'cubic-bezier(0.33, 1, 0.68, 1)'});
    }
    const chaos = S.preset === 'Chaos', worlds = el.querySelector('[data-worlds]');
    if (worlds.hidden === chaos) {
      worlds.hidden = !chaos;
      if (chaos && soft) worlds.animate([{opacity: 0, transform: 'translateY(-6px)'}, {opacity: 1, transform: 'none'}],
        {duration: 320, easing: 'cubic-bezier(0.33, 1, 0.68, 1)'});
    }
    for (const b of el.querySelectorAll('[data-world]')) b.setAttribute('aria-pressed', String(b.dataset.world === S.world));
    const note = el.querySelector('[data-world-note]'), html = worldNote(S.world);
    if (note.innerHTML !== html) note.innerHTML = html;

    const live = online();
    if (!live && mode === 'online') mode = 'pass';
    const isOnline = mode === 'online';
    for (const b of el.querySelectorAll('[data-mode="pass"], [data-mode="online"]')) {
      const on = b.dataset.mode === mode;
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('is-selected', on);
      b.querySelector('.mode-tile__badge--on').hidden = !on;
    }
    const tile = el.querySelector('[data-mode="online"]');
    tile.disabled = !live;
    tile.classList.toggle('is-locked', !live);
    tile.setAttribute('aria-label', live ? 'Online, room codes' : 'Online, not available yet');
    el.querySelector('[data-online-sub]').textContent = live ? 'Room codes' : 'Not available yet';
    el.classList.toggle('is-online', isOnline);
    const blackSlot = el.querySelector('.deck-slot[data-seat="Black"]');
    blackSlot.hidden = isOnline;
    el.querySelector('.deck-slot[data-seat="White"] [data-seat-name]').textContent = isOnline ? 'Your deck' : 'White';
    el.querySelector('[data-start]').textContent = isOnline ? 'Create room' : 'Start match';
    el.querySelector('[data-join]').hidden = !isOnline;

    const size = CM.decks.size(), short = [];
    for (const seat of isOnline ? ['White'] : SEATS) {
      const slot = el.querySelector(`.deck-slot[data-seat="${seat}"]`);
      const n = CM.decks.get(seat).length, missing = size - n;
      slot.classList.toggle('is-ready', missing <= 0);
      slot.classList.toggle('is-short', missing > 0);
      slot.querySelector('[data-count]').textContent = n;
      slot.querySelector('[data-size]').textContent = size;
      slot.querySelector('[data-status]').textContent = missing > 0 ? `Incomplete \u2014 ${cardsWord(missing)} short` : 'Ready';
      if (missing > 0) short.push(seat);
    }
    const start = el.querySelector('[data-start]');
    start.disabled = starting || short.length > 0;
    el.querySelector('[data-reason]').textContent = !short.length ? ''
      : short.length === 2 ? 'Both decks need more cards.'
      : isOnline ? `Your deck is ${cardsWord(shortBy('White'))} short.`
      : `${short[0]}'s deck is ${cardsWord(shortBy(short[0]))} short.`;
  }

  CM.screens.setup = {
    mount(root) {
      starting = false;
      const el = build();
      root.append(el);
      const S = CM.settings;
      el.querySelector('[data-back]').addEventListener('click', () => CM.shell.go('title'));
      el.querySelectorAll('[data-clock]').forEach(b => b.addEventListener('click', () => S.set({clock: b.dataset.clock})));
      el.querySelectorAll('[data-sec]').forEach(b => b.addEventListener('click', () => S.set({moveSec: Number(b.dataset.sec)})));
      el.querySelectorAll('[data-cards]').forEach(b => b.addEventListener('click', () => S.set({deckSize: Number(b.dataset.cards)})));
      el.querySelectorAll('[data-format]').forEach(b => b.addEventListener('click', () => S.set({format: b.dataset.format})));
      el.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => S.set({preset: b.dataset.preset})));
      el.querySelectorAll('[data-world]').forEach(b => b.addEventListener('click', () => S.set({world: b.dataset.world})));
      el.querySelectorAll('[data-mode="pass"], [data-mode="online"]').forEach(b => b.addEventListener('click', () => {
        if (b.disabled || mode === b.dataset.mode) return;
        mode = b.dataset.mode; update(el);
      }));
      el.querySelector('[data-join]').addEventListener('click', () => { if (mode === 'online' && online()) CM.shell.go('online', {mode: 'join'}); });
      el.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => CM.shell.go('collection', {seat: b.dataset.edit, back: 'setup'})));
      const start = el.querySelector('[data-start]');
      start.addEventListener('click', () => {
        if (starting) return;
        if (mode === 'online') { // room server only; the deck must be full (the button is disabled otherwise)
          if (online() && CM.decks.get('White').length >= CM.decks.size()) CM.shell.go('online', {mode: 'create'});
          else CM.shell.toast('Your deck must be full to create a room.');
          return;
        }
        starting = true; start.disabled = true; // a double-click must not start two matches
        if (CM.session.start()) { CM.shell.go('table'); return; }
        starting = false; update(el);
        CM.shell.toast('Both decks must be full to start.');
      });
      el.addEventListener('keydown', e => { // Escape goes back, unless a dialog or a toast owns it
        if (e.key === 'Escape' && !document.getElementById('dialog').open) { e.preventDefault(); CM.shell.go('title'); }
      });
      offs = ['settings', 'deck'].map(n => CM.bus.on(n, () => update(el)));
      update(el);
      el.querySelectorAll('.segmented, .setup__modes').forEach(g => offs.push(CM.motion.glide(g)));
      const pressed = el.querySelector('[data-start]:not(:disabled)') || el.querySelector('[data-back]');
      pressed.focus({preventScroll: true});
    },
    unmount() { offs.forEach(f => f()); offs = []; }
  };
})();
