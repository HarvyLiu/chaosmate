'use strict';
// PLACEHOLDER — owned by writer A (title). Plain but usable.
CM.screens.title = {
  mount(root) {
    root.innerHTML = `<div style="display:grid;place-content:center;gap:16px;min-height:100dvh;text-align:center;padding:16px">
      <h1 style="font-size:3rem">Chaosmate</h1><p>Chess, with a wild card.</p>
      <button class="btn btn--primary btn--large" data-go="setup">Play</button>
      <button class="btn btn--quiet" data-go="collection">Collection</button>
      <button class="btn btn--icon btn--quiet" data-fullscreen aria-label="Fullscreen" style="position:fixed;top:12px;right:12px">⛶</button></div>`;
    root.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => CM.shell.go(b.dataset.go, {back: 'title'})));
  },
  unmount() {}
};
