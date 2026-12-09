'use strict';
// PLACEHOLDER — owned by writer E (collection). Plain but usable: add from the pool, remove from the deck.
(function () {
  let offs = [];
  function paint(root, state) {
    const list = CM.decks.get(state.seat);
    root.innerHTML = `<div style="padding:16px;display:grid;gap:12px">
      <div><button class="btn btn--quiet" data-back>Back</button>
      ${['White', 'Black'].map(s => `<button class="chip" data-seat="${s}" aria-pressed="${s === state.seat}">${s}</button>`).join(' ')}
      <b>${list.length} / ${CM.decks.size()}</b> <button class="btn btn--quiet" data-reset>Restore starter</button></div>
      <ul data-list>${[...new Set(list)].map(id => `<li><button class="btn btn--quiet" data-remove="${id}">${cards[id][1]} ×${list.filter(x => x === id).length} −</button></li>`).join('')}</ul>
      <div style="display:flex;flex-wrap:wrap;gap:8px;--card-w:120px">${CM.decks.pool().map(id => {
        const why = CM.decks.reason(list, id);
        return `<button data-add="${id}" ${why ? 'aria-disabled="true"' : ''} title="${why || 'Add'}" aria-label="Add ${cards[id][1]}${why ? ': ' + why : ''}" style="padding:0;border:0;background:none;${why ? 'opacity:.5' : ''}">${CM.card(id, {variant: 'mini'})}<small>${why || '+ Add'}</small></button>`;
      }).join('')}</div></div>`;
    root.querySelector('[data-back]').onclick = () => CM.shell.go(state.back || 'title');
    root.querySelector('[data-reset]').onclick = () => CM.decks.reset(state.seat);
    root.querySelectorAll('[data-seat]').forEach(b => b.onclick = () => { state.seat = b.dataset.seat; paint(root, state); });
    root.querySelectorAll('[data-add]').forEach(b => b.onclick = () => CM.decks.add(state.seat, b.dataset.add));
    root.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => CM.decks.remove(state.seat, b.dataset.remove));
  }
  CM.screens.collection = {
    mount(root, params) {
      const state = {seat: params.seat === 'Black' ? 'Black' : 'White', back: params.back};
      paint(root, state);
      offs = [CM.bus.on('deck', () => paint(root, state))];
    },
    unmount() { offs.forEach(f => f()); offs = []; }
  };
})();
