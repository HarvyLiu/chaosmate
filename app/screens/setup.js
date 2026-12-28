'use strict';
// Match setup (writer A). One screen, no dialogs: mode, time control, table rules (+ the opening world
// for Chaos, docs/design/table-rules.md), both seats' decks and Start. DOM is built once at mount; settings and deck
// changes (bus 'settings' / 'deck') only update attributes, classes and text.
(function () {
  const SEATS = ['White', 'Black'];
  const ESCAPE = 'Escape'; // i18n-ok: KeyboardEvent.key value
  const T = (key, vars) => CM.esc(CM.t(key, vars)); // text placed in innerHTML or an attribute
  // Preset descriptions are keys (setup.presetText.<preset>); the preset ids stay English data. 'Standard' is shown as Full Table.
  const presetText = p => ['Standard', 'Chaos', 'Unhinged'].includes(p) ? CM.t('setup.preset.' + p.toLowerCase()) : ''; // i18n-ok: preset ids are data
  // Random world: a small die face (five pips, like the Chaos die), outlined in the Chaos colour like the world gems.
  const DIE = '<svg class="setup__world-die" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/>' +
    [[5, 5], [11, 5], [8, 8], [5, 11], [11, 11]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.35" fill="currentColor"/>`).join('') + '</svg>';
  const worldName = id => id === 'random' ? CM.t('setup.world.random') : CM.cardName(id);
  function worldNote(id) {
    if (!cards[id]) return CM.esc(CM.t('setup.world.note'));
    return `<strong>${CM.esc(CM.cardName(id))}:</strong> ${CM.esc(CM.cardText(id))}`;
  }
  const ARROW = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const GLOBE = '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="24" cy="24" r="16"/><path d="M8 24h32M24 8c-6 5-6 27 0 32M24 8c6 5 6 27 0 32"/></svg>';
  const piece = p => typeof chessman === 'function' ? chessman(p) : '';
  const clockLabel = f => `${formats[f][0] / 60}+${formats[f][1]}`;
  let offs = [], starting = false; // starting: Start was pressed; ignore further presses
  let mode = 'pass'; // last chosen mode, kept for this page load only
  const SIDES = [...SEATS, 'Random']; // i18n-ok: side IDs
  const DIFFICULTIES = ['easy', 'normal'];
  let soloSide = 'White', soloDifficulty = 'easy';
  const online = () => !!(CM.config && CM.config.server()); // no room server configured (production today): Online stays locked

  function build() {
    const S = CM.settings;
    const el = document.createElement('div');
    el.className = 'setup';
    el.innerHTML = '<div class="setup__inner">' +
      '<header class="setup__head">' +
        `<button type="button" class="btn btn--quiet btn--icon setup__back" data-back aria-label="${T('setup.back')}">${ARROW}</button>` +
        `<h1 class="setup__title">${T('setup.title')}</h1>` +
      '</header>' +
      '<div class="setup__body">' +
        '<div class="setup__options">' +
          '<section class="setup__section" aria-labelledby="setup-mode-label">' +
            `<h2 class="setup__label" id="setup-mode-label">${T('setup.mode')}</h2>` +
            '<div class="setup__modes">' +
              `<button type="button" class="mode-tile" aria-pressed="true" data-mode="pass">` +
                `<span class="mode-tile__icon mode-tile__icon--pair">${piece('K')}${piece('k')}</span>` +
                `<span class="mode-tile__text"><span class="mode-tile__name">${T('setup.mode.pass')}</span><span class="mode-tile__sub">${T('setup.mode.pass.sub')}</span></span>` +
                `<span class="mode-tile__badge mode-tile__badge--on" hidden>${CHECK}</span></button>` +
              `<button type="button" class="mode-tile" aria-pressed="false" data-mode="online">` +
                `<span class="mode-tile__icon">${GLOBE}</span>` +
                `<span class="mode-tile__text"><span class="mode-tile__name">${T('setup.mode.online')}</span><span class="mode-tile__sub" data-online-sub>${T('setup.mode.codes')}</span></span>` +
                `<span class="mode-tile__badge mode-tile__badge--on" hidden>${CHECK}</span></button>` +
              '<button type="button" class="mode-tile" aria-pressed="false" data-mode="solo">' +
                `<span class="mode-tile__icon">${piece('N')}</span>` +
                `<span class="mode-tile__text"><span class="mode-tile__name">${T('setup.mode.solo')}</span><span class="mode-tile__sub">${T('setup.mode.solo.sub')}</span></span>` +
                `<span class="mode-tile__badge mode-tile__badge--on" hidden>${CHECK}</span></button>` +
            '</div>' +
          '</section>' +
          '<section class="setup__section" aria-labelledby="setup-side-label" data-solo-sides hidden>' +
            `<h2 class="setup__label" id="setup-side-label">${T('setup.solo.side')}</h2>` +
            '<div class="segmented setup__seg" role="group" aria-labelledby="setup-side-label">' +
              SIDES.map(side => `<button type="button" data-side="${side}" aria-pressed="false"><span class="setup__seg-main">${side === 'Random' ? T('setup.world.random') : CM.esc(CM.seatName(side))}</span></button>`).join('') + // i18n-ok: side ID
            '</div>' +
          '</section>' +
          '<section class="setup__section" aria-labelledby="setup-difficulty-label" data-solo-difficulty hidden>' +
            `<h2 class="setup__label" id="setup-difficulty-label">${T('setup.solo.difficulty')}</h2>` +
            '<div class="segmented setup__seg setup__seg--kind" role="group" aria-labelledby="setup-difficulty-label">' +
              DIFFICULTIES.map(id => `<button type="button" data-difficulty="${id}" aria-pressed="false"><span class="setup__seg-main">${T('setup.solo.difficulty.' + id)}</span></button>`).join('') +
            '</div>' +
          '</section>' +
          '<section class="setup__section" aria-labelledby="setup-time-label">' +
            `<h2 class="setup__label" id="setup-time-label">${T('setup.time')}</h2>` +
            // docs/design/time-control.md: Standard (a fixed time per move, the default) or Classic (a game clock).
            '<div class="segmented setup__seg setup__seg--kind" role="group" aria-labelledby="setup-time-label">' +
              `<button type="button" data-clock="move" aria-pressed="false"><span class="setup__seg-main">${T('settings.standard')}</span><span class="setup__seg-sub">${T('setup.time.standard.sub')}</span></button>` +
              `<button type="button" data-clock="game" aria-pressed="false"><span class="setup__seg-main">${T('setup.time.classic')}</span><span class="setup__seg-sub">${T('setup.time.classic.sub')}</span></button>` +
            '</div>' +
            '<div class="setup__tc" data-tc="move">' +
              `<div class="setup__tc-row"><span class="setup__tc-name" id="setup-sec-label">${T('setup.time.move')}</span>` +
                '<div class="segmented setup__seg setup__seg--five" role="group" aria-labelledby="setup-sec-label">' +
                  S.moveSecs.map(n => `<button type="button" data-sec="${n}" aria-pressed="false" aria-label="${T('setup.seconds.aria', {n})}"><span class="setup__seg-main">${T('setup.seconds.short', {n})}</span></button>`).join('') +
                '</div></div>' +
              `<div class="setup__tc-row"><span class="setup__tc-name" id="setup-cards-label">${T('setup.cards.per')}</span>` +
                '<div class="segmented setup__seg setup__seg--five" role="group" aria-labelledby="setup-cards-label">' +
                  S.deckSizes.map(n => `<button type="button" data-cards="${n}" aria-pressed="false" aria-label="${T('setup.cards.aria', {n})}"><span class="setup__seg-main">${n}</span></button>`).join('') +
                '</div></div>' +
              `<p class="setup__tc-note">${T('setup.time.note')}</p>` +
            '</div>' +
            '<div class="setup__tc" data-tc="game">' +
              `<div class="segmented setup__seg" role="group" aria-label="${T('setup.time.clock')}">` +
                S.formats.map(f => `<button type="button" data-format="${f}" aria-pressed="false">` + // i18n-ok: markup only, no text
                  `<span class="setup__seg-main">${CM.esc(S.formatName(f))} <b>${CM.esc(clockLabel(f))}</b></span><span class="setup__seg-sub">${T('setup.decks.size', {size: formats[f][2]})}</span></button>`).join('') +
              '</div>' +
            '</div>' +
          '</section>' +
          '<section class="setup__section" aria-labelledby="setup-rules-label">' +
            `<h2 class="setup__label" id="setup-rules-label">${T('setup.rules')}</h2>` +
            '<div class="segmented setup__seg setup__seg--rules" role="group" aria-labelledby="setup-rules-label">' +
              S.presets.map(p => `<button type="button" data-preset="${p}" aria-pressed="false"><span class="setup__seg-main">${CM.esc(S.presetName(p))}</span></button>`).join('') +
            '</div>' +
            '<p class="setup__desc" data-preset-text></p>' +
            '<div class="setup__world-block" data-worlds>' +
              '<div class="setup__worlds" role="group" aria-labelledby="setup-worlds-label">' +
                `<span class="setup__worlds-label" id="setup-worlds-label">${T('setup.world')}</span>` +
                S.worlds.map(id => `<button type="button" class="chip setup__world" data-world="${id}" aria-pressed="false">` +
                  `${id === 'random' ? DIE : '<span class="setup__world-gem" aria-hidden="true"></span>'}${CM.esc(worldName(id))}</button>`).join('') +
              '</div>' +
              '<p class="setup__world-note" data-world-note aria-live="polite"></p>' +
            '</div>' +
          '</section>' +
        '</div>' +
        '<section class="setup__decks" aria-labelledby="setup-decks-label">' +
          `<h2 class="setup__label" id="setup-decks-label" data-decks-label>${T('setup.decks')}</h2>` +
          SEATS.map(seat =>
            `<div class="deck-slot" data-seat="${seat}">` +
              `<span class="deck-slot__pile" aria-hidden="true">${CM.cardBack()}${CM.cardBack()}</span>` +
              '<span class="deck-slot__info">' +
                `<span class="deck-slot__seat"><span class="deck-slot__piece">${piece(seat === 'White' ? 'K' : 'k')}</span><span data-seat-name>${CM.seatName(seat)}</span></span>` +
                '<span class="deck-slot__count tabular"><b data-count></b> / <span data-size></span></span>' +
                '<span class="deck-slot__status" data-status></span>' +
              '</span>' +
              `<button type="button" class="btn btn--quiet deck-slot__edit" data-edit="${seat}" aria-label="${T('setup.edit.aria', {editSeat: seat})}">${T('setup.edit')}</button>` +
            '</div>').join('') +
        '</section>' +
        '<div class="setup__foot">' +
          '<p class="setup__reason" id="setup-reason" data-reason aria-live="polite"></p>' +
          `<button type="button" class="btn btn--primary btn--large setup__start" data-start aria-describedby="setup-reason">${T('setup.start')}</button>` +
          `<button type="button" class="btn btn--quiet setup__join" data-join hidden>${T('setup.join')}</button>` +
          `<button type="button" class="btn btn--quiet setup__join" data-join-random hidden>${T('online.random-join.title')}</button>` +
          `<button type="button" class="btn btn--quiet setup__join" data-watch hidden>${T('online.watch.title')}</button>` +
          `<button type="button" class="btn btn--quiet setup__join" data-watch-random hidden>${T('online.watch.random')}</button>` +
        '</div>' +
      '</div></div>';
    return el;
  }

  function shortBy(seat) { return CM.decks.size() - CM.decks.get(seat).length; }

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
    const desc = el.querySelector('[data-preset-text]'), text = presetText(S.preset);
    const soft = !CM.motion.reduced() && desc.textContent !== ''; // first fill at mount stays still
    if (desc.textContent !== text) {
      desc.textContent = text;
      if (soft) desc.animate([{opacity: 0, transform: 'translateY(4px)'}, {opacity: 1, transform: 'none'}],
        {duration: 280, easing: 'cubic-bezier(0.33, 1, 0.68, 1)'});
    }
    const chaos = S.preset === 'Chaos', worlds = el.querySelector('[data-worlds]'); // i18n-ok: preset id compare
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
    const isOnline = mode === 'online', isSolo = mode === 'solo', ownDeck = isOnline || isSolo;
    for (const b of el.querySelectorAll('[data-mode]')) {
      const on = b.dataset.mode === mode;
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('is-selected', on);
      b.querySelector('.mode-tile__badge--on').hidden = !on;
    }
    const tile = el.querySelector('[data-mode="online"]');
    tile.disabled = !live;
    tile.classList.toggle('is-locked', !live);
    tile.setAttribute('aria-label', CM.t(live ? 'setup.mode.online.aria' : 'setup.mode.online.off'));
    el.querySelector('[data-online-sub]').textContent = CM.t(live ? 'setup.mode.codes' : 'setup.mode.unavailable');
    el.classList.toggle('is-online', isOnline);
    el.querySelector('[data-solo-sides]').hidden = !isSolo;
    for (const b of el.querySelectorAll('[data-side]')) b.setAttribute('aria-pressed', String(soloSide === b.dataset.side));
    el.querySelector('[data-solo-difficulty]').hidden = !isSolo;
    for (const b of el.querySelectorAll('[data-difficulty]')) b.setAttribute('aria-pressed', String(soloDifficulty === b.dataset.difficulty));
    const blackSlot = el.querySelector('.deck-slot[data-seat="Black"]');
    blackSlot.hidden = ownDeck;
    el.querySelector('.deck-slot[data-seat="White"] [data-seat-name]').textContent = ownDeck ? CM.t('setup.deck.yours') : CM.seatName('White');
    el.querySelector('.deck-slot[data-seat="White"] .deck-slot__piece').hidden = isSolo;
    el.querySelector('[data-edit="White"]').setAttribute('aria-label', isSolo ? CM.t('setup.solo.edit') : CM.t('setup.edit.aria', {editSeat: 'White'}));
    el.querySelector('[data-start]').textContent = CM.t(isOnline ? 'setup.create' : 'setup.start');
    el.querySelector('[data-join]').hidden = !isOnline;
    el.querySelector('[data-join-random]').hidden = !isOnline;
    el.querySelector('[data-watch]').hidden = !isOnline;
    el.querySelector('[data-watch-random]').hidden = !isOnline;

    const size = CM.decks.size(), short = [];
    for (const seat of ownDeck ? ['White'] : SEATS) {
      const slot = el.querySelector(`.deck-slot[data-seat="${seat}"]`);
      const n = CM.decks.get(seat).length, missing = size - n;
      slot.classList.toggle('is-ready', missing <= 0);
      slot.classList.toggle('is-short', missing > 0);
      slot.querySelector('[data-count]').textContent = n;
      slot.querySelector('[data-size]').textContent = size;
      slot.querySelector('[data-status]').textContent = missing > 0 ? CM.t('setup.incomplete', {n: missing}) : CM.t('setup.ready');
      if (missing > 0) short.push(seat);
    }
    const start = el.querySelector('[data-start]');
    start.disabled = starting || (!isOnline && short.length > 0);
    el.querySelector('[data-reason]').textContent = isOnline || !short.length ? ''
      : short.length === 2 ? CM.t('setup.reason.both')
      : ownDeck ? CM.t('setup.reason.you', {n: shortBy('White')})
      : CM.t('setup.reason.seat', {shortSeat: short[0], n: shortBy(short[0])});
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
      el.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
        if (b.disabled || mode === b.dataset.mode) return;
        mode = b.dataset.mode; update(el);
      }));
      el.querySelectorAll('[data-side]').forEach(b => b.addEventListener('click', () => { soloSide = b.dataset.side; update(el); }));
      el.querySelectorAll('[data-difficulty]').forEach(b => b.addEventListener('click', () => { soloDifficulty = b.dataset.difficulty; update(el); }));
      el.querySelector('[data-join]').addEventListener('click', () => { if (mode === 'online' && online()) CM.shell.go('online', {mode: 'join'}); });
      el.querySelector('[data-join-random]').addEventListener('click', () => { if (mode === 'online' && online()) CM.shell.go('online', {mode: 'random-join'}); });
      el.querySelector('[data-watch]').addEventListener('click', () => { if (mode === 'online' && online()) CM.shell.go('online', {mode: 'watch'}); });
      el.querySelector('[data-watch-random]').addEventListener('click', () => { if (mode === 'online' && online()) CM.shell.go('online', {mode: 'random'}); });
      el.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => CM.shell.go('collection', {seat: b.dataset.edit, back: 'setup', solo: mode === 'solo'})));
      const start = el.querySelector('[data-start]');
      start.addEventListener('click', () => {
        if (starting) return;
        if (mode === 'online') {
          if (online()) CM.shell.go('online', {mode: 'create'});
          else CM.shell.toast(CM.t('setup.toast.create'));
          return;
        }
        starting = true; start.disabled = true; // a double-click must not start two matches
        const started = mode === 'solo' ? CM.session.startSolo({side: soloSide, difficulty: soloDifficulty}) : CM.session.start();
        if (started) { CM.shell.go('table'); return; }
        starting = false; update(el);
        CM.shell.toast(CM.t('setup.toast.start'));
      });
      el.addEventListener('keydown', e => { // Escape goes back, unless a dialog or a toast owns it
        if (e.key === ESCAPE && !document.getElementById('dialog').open) { e.preventDefault(); CM.shell.go('title'); }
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
