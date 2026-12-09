'use strict';
// PLACEHOLDER — owned by writer A (setup). Plain but usable.
(function () {
  let offs = [];
  function paint(root) {
    const S = CM.settings, seg = (key, values) => `<div class="segmented" role="group" aria-label="${key}">${values.map(v =>
      `<button type="button" data-${key}="${v}" aria-pressed="${S[key] === v}">${v}${key === 'format' ? ` · ${formats[v][2]}` : ''}</button>`).join('')}</div>`;
    const ready = ['White', 'Black'].every(CM.decks.ready);
    root.innerHTML = `<div style="display:grid;gap:16px;max-width:640px;margin:auto;padding:24px">
      <h1>Pass &amp; Play</h1>
      ${seg('format', S.formats)}
      ${seg('preset', S.presets)}
      ${S.preset === 'House Rules' ? `<fieldset><legend>Chaos worlds</legend>${S.chaos.map(id =>
        `<label style="margin-right:12px"><input type="checkbox" data-world="${id}" ${S.worlds.includes(id) ? 'checked' : ''}> ${cards[id][1]}</label>`).join('')}</fieldset>` : ''}
      ${['White', 'Black'].map(seat => `<p>${seat} deck: ${CM.decks.get(seat).length} / ${CM.decks.size()} <button class="btn btn--quiet" data-edit="${seat}">Edit</button></p>`).join('')}
      <div><button class="btn btn--quiet" data-back>Back</button> <button class="btn btn--primary" data-start ${ready ? '' : 'disabled'}>Start</button></div></div>`;
    root.querySelectorAll('[data-format]').forEach(b => b.onclick = () => S.set({format: b.dataset.format}));
    root.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => S.set({preset: b.dataset.preset}));
    root.querySelectorAll('[data-world]').forEach(b => b.onchange = () => S.set({worlds: [...root.querySelectorAll('[data-world]:checked')].map(x => x.dataset.world)}));
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => CM.shell.go('collection', {seat: b.dataset.edit, back: 'setup'}));
    root.querySelector('[data-back]').onclick = () => CM.shell.go('title');
    root.querySelector('[data-start]').onclick = () => {
      if (CM.session.start()) CM.shell.go('table'); else CM.shell.toast('Fill both decks before starting.');
    };
  }
  CM.screens.setup = {
    mount(root) { paint(root); offs = ['settings', 'deck'].map(n => CM.bus.on(n, () => paint(root))); },
    unmount() { offs.forEach(f => f()); offs = []; }
  };
})();
