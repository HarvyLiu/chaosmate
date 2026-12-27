'use strict';
// Title screen. The table itself: game felt, a dimmed corner of the board with a rook, a knight and
// the card-target diamond, a flat wordmark whose "Chaos" letters sit knocked askew, the menu column
// and a fan of three sample cards lying on the board. DOM is built once per mount; afterwards only classes change.
// Hover stability: each card's <button> is a stationary hit slot; only the inner visual
// (.title-card__lift) moves, and it ignores the pointer.
// Entrance plays once per page load. Ambient loops pause when the tab is hidden and are off
// under reduced motion.
(function () {
  const SAMPLES = ['boots', 'mask', 'duel'];
  let entered = false;
  let cleanup = [];

  const FS_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>';
  // Speaker (docs/review/fx-plan.md): mutes or restores the last sound level; the level itself is set in the match menu.
  const SND_ICON = on => '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4Z" fill="currentColor"/>' + (on ? '<path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>' : '<path d="m16 9.5 5 5M21 9.5l-5 5"/>') + '</svg>';
  const ORNAMENT = '<svg class="title__ornament" viewBox="0 0 240 16" aria-hidden="true" focusable="false">' +
    '<path d="M4 8 H100" stroke="#c8902a" stroke-width="1.5" stroke-linecap="round"/><path d="M140 8 H236" stroke="#c8902a" stroke-width="1.5" stroke-linecap="round"/>' +
    '<path d="M100 8 l6-3 v6z M140 8 l-6-3 v6z" fill="#c8902a"/>' +
    '<path d="M120 1 l7 7 -7 7 -7-7z" fill="#e05a4a" stroke="#1b2420" stroke-width="1.5"/><path d="M120 5 l3 3 -3 3 -3-3z" fill="#fbf1d9"/></svg>';

  // Board corner: 5 x 4 squares, purely decorative (no coordinates, no hover).
  const BOARD_PIECES = {'1,3': 'R', '1,1': 'n'};
  const BOARD_TARGET = '0,2';
  const CHAOS_TILT = [-7, 5, -4, 8, -6];
  const CHAOS_DROP = [-0.03, 0.04, -0.05, 0.02, -0.02]; // em
  function board() {
    let sq = '';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) {
      const k = r + ',' + c, piece = BOARD_PIECES[k];
      sq += `<span class="title__sq ${(r + c) % 2 ? 'is-dark' : 'is-light'}">` +
        (piece ? `<span class="title__piece">${chessman(piece)}</span>` : '') +
        (k === BOARD_TARGET ? '<span class="title__target"></span>' : '') + '</span>';
    }
    return `<div class="title__board" aria-hidden="true">${sq}</div>`;
  }
  const WORDMARK = '<span class="visually-hidden">Chaosmate</span><span class="title__word" aria-hidden="true">' +
    '<span class="title__chaos">' + [...'Chaos'].map((ch, i) => // i18n-ok: the wordmark stays as it is
      `<span style="--t:${CHAOS_TILT[i]}deg;--y:${CHAOS_DROP[i]}em">${ch}</span>`).join('') + '</span>mate</span>'; // i18n-ok: wordmark

  // Provided by the hand component (CM.inspect) and the moments layer (CM.moments.howToPlay).
  const inspect = id => CM.inspect(id);
  const howToPlay = () => CM.moments.howToPlay({tutorial: true});
  const OTHER = () => CM.i18n.lang() === 'en' ? 'zh-TW' : 'en';
  const CREATOR = 'HarvyLiu';
  const REPOSITORY = 'https://github.com/HarvyLiu/chaosmate'; // i18n-ok: link destination
  function build() {
    const el = document.createElement('div');
    el.className = 'title';
    el.innerHTML =
      '<div class="title__bg" aria-hidden="true"></div>' +
      board() +
      '<div class="title__scrim" aria-hidden="true"></div>' +
      '<div class="title__layout">' +
        '<header class="title__brand">' +
          `<h1 class="title__logo">${WORDMARK}</h1>` +
          ORNAMENT +
          '<p class="title__tagline">' + CM.esc(CM.t('title.tagline')) + '</p>' +
        '</header>' +
        '<nav class="title__menu" aria-label="' + CM.esc(CM.t('title.menu')) + '">' +
          '<span class="title__marker" aria-hidden="true"></span>' +
          '<button type="button" class="btn btn--primary btn--large title__play" data-go="setup">' + CM.esc(CM.t('title.play')) + '</button>' +
          '<button type="button" class="btn btn--quiet title__item" data-go="collection">' + CM.esc(CM.t('title.collection')) + '</button>' +
          '<button type="button" class="btn btn--quiet title__item" data-howto>' + CM.esc(CM.t('title.howto')) + '</button>' +
        '</nav>' +
        '<div class="title__fan" role="group" aria-label="' + CM.esc(CM.t('title.samples')) + '">' +
          SAMPLES.map((id, i) =>
            `<button type="button" class="title-card" data-sample="${id}" style="--i:${i}" aria-label="${CM.esc(CM.t('title.inspect', {sampleCard: id}))}">` +
            `<span class="title-card__deal"><span class="title-card__bob"><span class="title-card__lift">${CM.card(id, {variant: 'full'})}</span></span></span></button>`
          ).join('') +
        '</div>' +
      '</div>' +
      `<button type="button" class="btn btn--quiet btn--icon title__fs" data-fullscreen aria-label="${CM.esc(CM.t('title.fullscreen'))}" aria-pressed="false">${FS_ICON}</button>` +
      (CM.sound ? `<button type="button" class="btn btn--quiet btn--icon title__snd" data-sound-toggle aria-label="${CM.esc(CM.t('title.sound'))}" aria-pressed="${CM.sound.on()}">${SND_ICON(CM.sound.on())}</button>` : '') +
      // Language toggle (docs/design/i18n.md section 2): shows the language a tap switches to.
      `<button type="button" class="btn btn--quiet btn--icon title__lang" data-lang-toggle aria-label="${CM.esc(CM.t('lang.toggle'))}" lang="${CM.i18n.htmlLang(OTHER())}">${CM.esc(CM.t('lang.short.' + OTHER()))}</button>` +
      '<footer class="title__footer">' +
        '<div class="title__credit">' +
          '<span>' + CM.esc(CM.t('title.credit', {creator: CREATOR})) + '</span>' +
          `<a class="title__contribute" href="${REPOSITORY}" target="_blank" rel="noopener noreferrer">${CM.esc(CM.t('title.contribute', {platform: 'GitHub'}))}</a>` +
        '</div>' +
      '</footer>';
    return el;
  }

  function entrance(el) {
    const ease = CM.motion.ease.enter;
    const brand = el.querySelector('.title__brand');
    brand.animate([{opacity: 0, transform: 'translateY(12px)'}, {opacity: 1, transform: 'none'}],
      {duration: 480, easing: ease, fill: 'backwards'});
    // The screen's one orchestrated moment: "Chaos" lands twice as askew and settles as the fan lands.
    el.querySelectorAll('.title__chaos > span').forEach((l, i) => l.animate(
      [{transform: `translateY(${(CHAOS_DROP[i] * 2 - 0.12).toFixed(3)}em) rotate(${CHAOS_TILT[i] * 2}deg)`},
       {transform: `translateY(${CHAOS_DROP[i]}em) rotate(${CHAOS_TILT[i]}deg)`}],
      {duration: 400, delay: 300 + i * 30, easing: ease, fill: 'backwards'}));
    el.querySelector('.title__board').animate([{opacity: 0}, {opacity: 1}], {duration: 600, easing: ease, fill: 'backwards'});
    el.querySelectorAll('.title__menu > button').forEach((b, i) => b.animate(
      [{opacity: 0, transform: 'translateY(10px)'}, {opacity: 1, transform: 'none'}],
      {duration: 320, delay: 140 + i * 40, easing: ease, fill: 'backwards'}));
    el.querySelectorAll('.title-card__deal').forEach((d, i) => d.animate(
      [{opacity: 0, transform: 'translate(-60px, 70px) rotate(-14deg) scale(.9)'}, {opacity: 1, transform: 'none'}],
      {duration: 420, delay: 180 + i * 70, easing: ease, fill: 'backwards'}));
    el.querySelectorAll('.title__fs, .title__snd, .title__lang, .title__footer').forEach(n => n.animate(
      [{opacity: 0}], {duration: 300, delay: 300, fill: 'backwards'}));
  }

  CM.screens.title = {
    mount(root) {
      const el = build();
      root.append(el);
      const on = (target, type, fn) => { target.addEventListener(type, fn); cleanup.push(() => target.removeEventListener(type, fn)); };

      const nav = el.querySelector('.title__menu');
      let menu = [...nav.querySelectorAll(':scope > button')];
      menu.forEach(b => {
        if (b.dataset.go) on(b, 'click', () => CM.shell.go(b.dataset.go, {back: 'title'}));
      });
      // Return to an online room (design section 4): only while a fresh stored room exists; a failed resume removes it.
      let ret = null;
      const dropReturn = () => {
        if (!ret) return;
        const was = document.activeElement === ret;
        ret.remove(); ret = null;
        menu = [...nav.querySelectorAll(':scope > button')];
        if (was) menu[0].focus({preventScroll: true});
        rest();
      };
      const stored = CM.online && CM.online.stored();
      if (stored) {
        ret = document.createElement('button');
        ret.type = 'button';
        ret.className = 'btn btn--quiet title__item';
        ret.dataset.return = '';
        ret.textContent = CM.t('title.return-room', {code: stored.code});
        nav.insertBefore(ret, el.querySelector('[data-howto]'));
        menu = [...nav.querySelectorAll(':scope > button')];
        on(ret, 'click', () => {
          if (!CM.online.resume()) { dropReturn(); return; }
          CM.shell.go('online', {mode: 'lobby'});
        });
        cleanup.push(CM.bus.on('net', n => { if (n && n.state === 'closed' && (n.error || n.reason) && ret && CM.shell.current() === 'title') dropReturn(); }));
      }
      const help = el.querySelector('[data-howto]');
      try { help.classList.toggle('is-first-visit', localStorage.getItem('cm.tutorial.seen') !== '1'); } catch {}
      on(help, 'click', () => {
        try { localStorage.setItem('cm.tutorial.seen', '1'); } catch {}
        help.classList.remove('is-first-visit');
        howToPlay();
      });
      on(nav, 'keydown', e => {
        const i = menu.indexOf(document.activeElement);
        if (i < 0) return;
        let n = -1;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') n = (i + 1) % menu.length;
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') n = (i - 1 + menu.length) % menu.length;
        else if (e.key === 'Home') n = 0; // i18n-ok: key name
        else if (e.key === 'End') n = menu.length - 1; // i18n-ok: key name
        if (n < 0) return;
        e.preventDefault();
        menu[n].focus();
      });
      el.querySelectorAll('.title-card').forEach(b => on(b, 'click', () => inspect(b.dataset.sample)));

      // Gold marker glides to the hovered or focused menu item; it rests on the focused one.
      const marker = el.querySelector('.title__marker');
      let markerShown = false;
      const mark = b => {
        if (!b || !b.offsetHeight) return;
        marker.classList.toggle('is-instant', !markerShown);
        marker.style.transform = `translate(${b.offsetLeft - 22}px, ${Math.round(b.offsetTop + b.offsetHeight / 2)}px) rotate(45deg)`;
        marker.classList.toggle('is-primary', b === menu[0]);
        if (!markerShown) { void marker.offsetWidth; marker.classList.remove('is-instant'); marker.classList.add('is-on'); }
        markerShown = true;
      };
      const rest = () => mark(menu.includes(document.activeElement) ? document.activeElement : menu[0]);
      menu.forEach(b => {
        on(b, 'pointerenter', () => mark(b));
        on(b, 'focus', () => mark(b));
      });
      on(nav, 'pointerleave', rest);
      on(window, 'resize', () => { markerShown = false; rest(); });

      // One tap switches; the shell rebuilds this screen in the new language, so focus moves to the new button.
      on(el.querySelector('[data-lang-toggle]'), 'click', () => {
        CM.i18n.set(OTHER());
        const b = document.querySelector('#screen [data-lang-toggle]');
        if (b) b.focus({preventScroll: true});
      });

      const snd = el.querySelector('[data-sound-toggle]');
      if (snd) {
        const show = () => { snd.setAttribute('aria-pressed', String(CM.sound.on())); snd.innerHTML = SND_ICON(CM.sound.on()); };
        on(snd, 'click', () => CM.sound.toggle());
        cleanup.push(CM.bus.on('sound', show));
      }

      // Ambient loop (card bob) pause while the tab is hidden.
      const sync = () => el.classList.toggle('is-paused', document.hidden);
      on(document, 'visibilitychange', sync);
      sync();

      if (!entered && !CM.motion.reduced()) entrance(el);
      entered = true;
      menu[0].focus({preventScroll: true});
      requestAnimationFrame(rest);
    },
    unmount() {
      cleanup.forEach(f => f());
      cleanup = [];
    }
  };
})();
