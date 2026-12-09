'use strict';
// PLACEHOLDER — owned by writer B (table). Persistent square buttons (data-sq = engine index),
// click-to-move through CM.session.select, plain clocks. Calls CM.session.settle() right after 'move'
// (the real table settles after its ≤ 700 ms move/card animation, or at once with reduced motion).
(function () {
  let offs = [], hand = null;
  const names = {p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king'};
  const fmt = ms => { const v = Math.ceil(Math.max(0, ms) / 1000); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
  function mount(root) {
    const M = CM.match;
    root.innerHTML = `<div style="display:grid;justify-items:center;gap:8px;padding:12px">
      <p data-clock="top" class="clock"></p>
      <div data-board style="display:grid;grid-template-columns:repeat(8,1fr);grid-template-rows:repeat(8,1fr);width:min(92vw,70dvh,560px);aspect-ratio:1;border-radius:6px;overflow:hidden"></div>
      <p data-clock="bottom" class="clock"></p>
      <p data-status role="status"></p>
      <div><button class="btn btn--danger" data-resign>Resign</button> <button class="btn btn--quiet" data-title>Title</button></div>
      <div data-hand></div></div>`;
    const board = root.querySelector('[data-board]'), squares = [];
    for (let i = 0; i < 64; i++) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.sq = i;
      b.style.cssText = `border:0;padding:0;position:relative;background:${(i % 8 + (i >> 3)) % 2 ? 'var(--board-dark)' : 'var(--board-light)'}`;
      b.addEventListener('click', () => CM.session.select(i));
      squares.push(b); board.append(b);
    }
    const clockEls = {top: root.querySelector('[data-clock="top"]'), bottom: root.querySelector('[data-clock="bottom"]')};
    function clocks() {
      if (!M.s) return;
      const me = CM.session.activeSeat() || 'White', them = enemy(me);
      clockEls.bottom.textContent = `${me} seat ${fmt(M.clocks[me])} · ${M.scores[me]} pts`;
      clockEls.top.textContent = `${them} seat ${fmt(M.clocks[them])} · ${M.scores[them]} pts`;
    }
    function paint() {
      if (!M.s) return;
      const {all, cardOnly} = CM.session.targets(), flip = M.s.turn !== 'White';
      squares.forEach((b, i) => {
        const p = M.s.b[i];
        if ((b.dataset.p || '') !== p) { b.dataset.p = p; b.innerHTML = p ? chessman(p) : ''; }
        b.style.order = flip ? 63 - i : i;
        const lit = i === M.selected ? 'var(--hl-selected)' : M.lastMove && (i === M.lastMove.from || i === M.lastMove.to) ? 'var(--hl-last)' : '';
        b.style.boxShadow = lit ? `inset 0 0 0 100vmax ${lit}` : '';
        b.style.outline = cardOnly.includes(i) ? '3px solid var(--gold)' : all.includes(i) ? '3px solid rgba(0,0,0,.35)' : '';
        b.style.outlineOffset = '-3px';
        b.setAttribute('aria-label', `${square(i)} ${p ? side(p) + ' ' + names[p.toLowerCase()] : 'empty'}${all.includes(i) ? ', legal destination' : ''}`);
      });
      const status = root.querySelector('[data-status]');
      status.textContent = M.result || (M.phase === 'play' ? `${CM.session.activeSeat()} seat to move (${M.s.turn} army)${M.s.mode ? ' · ' + cards[M.s.mode][1] : ''}` : '');
      clocks();
    }
    offs = [
      ...['start', 'select', 'arm', 'reveal', 'over', 'promote', 'handoff'].map(n => CM.bus.on(n, paint)),
      CM.bus.on('move', () => { paint(); CM.session.settle(); }),
      CM.bus.on('clock', clocks)
    ];
    root.querySelector('[data-resign]').onclick = () => CM.shell.dialog({title: 'Resign this game?', body: '', actions: [
      {label: 'Keep playing', kind: 'quiet'}, {label: 'Resign', kind: 'danger', onClick: () => { CM.session.resign(); }}]});
    root.querySelector('[data-title]').onclick = () => { CM.session.quit(); CM.shell.go('title'); };
    hand = CM.hand.mount(root.querySelector('[data-hand]'));
    paint();
  }
  CM.screens.table = {
    mount,
    unmount() { offs.forEach(f => f()); offs = []; if (hand) hand.unmount(); hand = null; }
  };
})();
