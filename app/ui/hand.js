'use strict';
// PLACEHOLDER — owned by writer C (hand fan). Contract kept by the replacement:
// CM.hand.mount(container) → {unmount()}. Shows the active seat's hand only in phase 'play';
// removes every card face on 'move'/'handoff'/'over' (privacy). Clicking a card calls CM.session.arm(i).
(function () {
  function mount(container) {
    const M = CM.match;
    const paint = () => {
      container.replaceChildren();
      if (M.phase !== 'play') return;
      const seat = CM.session.activeSeat();
      M.hands[seat].forEach((id, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ph-hand-card';
        b.dataset.slot = i;
        b.style.cssText = '--card-w:96px;padding:0;border:0;background:none;margin:4px;vertical-align:top;' + (i === M.held ? 'transform:translateY(-12px)' : '');
        b.setAttribute('aria-pressed', String(i === M.held));
        b.setAttribute('aria-label', `${cards[id][1]}${CM.session.playable(id) ? '' : ' (dormant)'}`);
        if (!CM.session.playable(id)) b.style.opacity = '.55';
        b.innerHTML = CM.card(id, {variant: 'compact'});
        b.title = cards[id][2];
        b.addEventListener('click', () => CM.session.arm(i));
        container.append(b);
      });
      const info = document.createElement('p');
      info.textContent = `${M.hands[seat].length} in hand · ${M.decks[seat].length} in deck`;
      container.append(info);
    };
    const offs = ['start', 'reveal', 'arm', 'move', 'handoff', 'over', 'quit'].map(n => CM.bus.on(n, paint));
    paint();
    return {unmount() { offs.forEach(f => f()); container.replaceChildren(); }};
  }
  CM.hand = {mount};
})();
