'use strict';
// Title screen (writer A). Full-bleed kingdom.svg, carved wordmark, menu column and a fan of
// three sample cards. DOM is built once per mount; afterwards only classes change.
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
  const ORNAMENT = '<svg class="title__ornament" viewBox="0 0 240 16" aria-hidden="true" focusable="false">' +
    '<path d="M4 8 H100" stroke="#c8902a" stroke-width="1.5" stroke-linecap="round"/><path d="M140 8 H236" stroke="#c8902a" stroke-width="1.5" stroke-linecap="round"/>' +
    '<path d="M100 8 l6-3 v6z M140 8 l-6-3 v6z" fill="#c8902a"/>' +
    '<path d="M120 1 l7 7 -7 7 -7-7z" fill="#e05a4a" stroke="#1b2420" stroke-width="1.5"/><path d="M120 5 l3 3 -3 3 -3-3z" fill="#fbf1d9"/></svg>';

  // Provided by the hand component (CM.inspect) and the moments layer (CM.moments.howToPlay).
  const inspect = id => CM.inspect(id);
  const howToPlay = () => CM.moments.howToPlay();
  function build() {
    const el = document.createElement('div');
    el.className = 'title';
    el.innerHTML =
      '<div class="title__bg" aria-hidden="true"></div>' +
      '<div class="title__mist" aria-hidden="true"><span></span></div>' +
      '<div class="title__scrim" aria-hidden="true"></div>' +
      '<div class="title__layout">' +
        '<header class="title__brand">' +
          '<h1 class="title__logo" data-text="Chaosmate">Chaosmate</h1>' +
          ORNAMENT +
          '<p class="title__tagline">Chess, with a <em>wild card</em>.</p>' +
        '</header>' +
        '<nav class="title__menu" aria-label="Main menu">' +
          '<span class="title__marker" aria-hidden="true"></span>' +
          '<button type="button" class="btn btn--primary btn--large title__play" data-go="setup">Play</button>' +
          '<button type="button" class="btn btn--quiet title__item" data-go="collection">Collection</button>' +
          '<button type="button" class="btn btn--quiet title__item" data-howto>How to play</button>' +
        '</nav>' +
        '<div class="title__fan" role="group" aria-label="Sample cards">' +
          SAMPLES.map((id, i) =>
            `<button type="button" class="title-card" data-sample="${id}" style="--i:${i}" aria-label="Inspect ${CM.esc(cards[id][1])}">` +
            `<span class="title-card__deal"><span class="title-card__bob"><span class="title-card__lift">${CM.card(id, {variant: 'full'})}</span></span></span></button>`
          ).join('') +
        '</div>' +
      '</div>' +
      `<button type="button" class="btn btn--quiet btn--icon title__fs" data-fullscreen aria-label="Fullscreen" aria-pressed="false">${FS_ICON}</button>` +
      '<p class="title__version">Local playtest \u00b7 Online and solo coming</p>';
    return el;
  }

  function entrance(el) {
    const ease = CM.motion.ease.enter;
    const brand = el.querySelector('.title__brand');
    brand.animate([{opacity: 0, transform: 'translateY(12px)'}, {opacity: 1, transform: 'none'}],
      {duration: 480, easing: ease, fill: 'backwards'});
    // One sheen across the wordmark as the cards land: the screen's single orchestrated moment.
    el.querySelector('.title__logo').animate(
      [{backgroundPosition: '100% 0, 0 0'}, {backgroundPosition: '0% 0, 0 0'}],
      {duration: 1100, delay: 520, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::after'});
    el.querySelectorAll('.title__menu > button').forEach((b, i) => b.animate(
      [{opacity: 0, transform: 'translateY(10px)'}, {opacity: 1, transform: 'none'}],
      {duration: 320, delay: 140 + i * 40, easing: ease, fill: 'backwards'}));
    el.querySelectorAll('.title-card__deal').forEach((d, i) => d.animate(
      [{opacity: 0, transform: 'translate(-60px, 70px) rotate(-14deg) scale(.9)'}, {opacity: 1, transform: 'none'}],
      {duration: 420, delay: 180 + i * 70, easing: ease, fill: 'backwards'}));
    el.querySelectorAll('.title__fs, .title__version').forEach(n => n.animate(
      [{opacity: 0}], {duration: 300, delay: 300, fill: 'backwards'}));
  }

  CM.screens.title = {
    mount(root) {
      const el = build();
      root.append(el);
      const on = (target, type, fn) => { target.addEventListener(type, fn); cleanup.push(() => target.removeEventListener(type, fn)); };

      const menu = [...el.querySelectorAll('.title__menu > button')];
      menu.forEach(b => {
        if (b.dataset.go) on(b, 'click', () => CM.shell.go(b.dataset.go, {back: 'title'}));
      });
      on(el.querySelector('[data-howto]'), 'click', howToPlay);
      on(el.querySelector('.title__menu'), 'keydown', e => {
        const i = menu.indexOf(document.activeElement);
        if (i < 0) return;
        let n = -1;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') n = (i + 1) % menu.length;
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') n = (i - 1 + menu.length) % menu.length;
        else if (e.key === 'Home') n = 0;
        else if (e.key === 'End') n = menu.length - 1;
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
      on(el.querySelector('.title__menu'), 'pointerleave', rest);
      on(window, 'resize', () => { markerShown = false; rest(); });

      // Ambient loops (mist drift, card bob) pause while the tab is hidden.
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
