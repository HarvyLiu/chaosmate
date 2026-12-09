'use strict';
// PLACEHOLDER — owned by writer D (moments). A layer, not a routed screen:
// CM.layers.moments = {mount(overlayRoot), unmount()} — mounted once by CM.shell.boot().
// Plain dialogs for handoff/reveal, duel, promotion, game over, world change.
(function () {
  let offs = [], open = null;
  const show = options => { open = CM.shell.dialog(options); return open; };
  const pieceNames = {q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight'};
  const gestures = ['Strike', 'Guard', 'Feint'];
  function summary(m) {
    return [`${m.seat} seat moved the ${m.army} army: ${square(m.from)} → ${square(m.to)}`,
      m.card && cards[m.card][1], m.outcome, m.gain ? `+${m.gain} pts` : '',
      m.dealt ? `${m.seat} drew one card` : 'Deck empty', m.rollText].filter(Boolean).join(' · ');
  }
  function choose(d) {
    show({title: `${d.seat} seat, choose.`, dismissible: false,
      body: `<p>Trial by Combat. Stamina: attacker ${d.h[0]} / defender ${d.h[1]}. Guard beats Strike; Feint beats Guard; Strike beats Feint. Ties drain both; the defender holds a double knockout.</p>`,
      actions: gestures.map((g, i) => ({label: g, kind: 'quiet', onClick: () => { CM.session.duelChoose(i, d.seat); }}))});
  }
  const handlers = {
    handoff(d) {
      show({title: `Pass to ${d.to} seat.`, dismissible: false,
        body: `<p>${CM.esc(summary(d.move))}</p>${d.move.dealt ? `<div style="--card-w:96px">${CM.cardBack()}</div>` : ''}<p>You command the ${d.army} army.</p>`,
        actions: [{label: 'Reveal my hand', kind: 'primary', onClick: () => { CM.session.reveal(); }}]});
    },
    reveal() { if (open) open.close(); open = null; },
    promote(d) {
      show({title: 'Promote pawn', dismissible: true,
        onClose: () => { if (CM.match.phase === 'promote') CM.session.promote(null); },
        actions: Object.keys(pieceNames).map(p => ({label: pieceNames[p], kind: 'quiet', onClick: () => { CM.session.promote(p); }}))});
    },
    duel(d) {
      if (d.stage === 'choose') choose(d);
      else if (d.stage === 'sealed' || d.stage === 'round') {
        show({title: `Pass to ${d.seat} seat.`, dismissible: false,
          body: d.stage === 'round' ? `<p>Round result: ${gestures[d.last[0]]} vs ${gestures[d.last[1]]}. Stamina ${d.h[0]} / ${d.h[1]}.</p>` : '<p>Choice sealed. Choose your response in private.</p>',
          actions: [{label: 'Choose', kind: 'primary', onClick: () => { choose(d); return false; }}]});
      }
    },
    over(d) {
      show({title: 'Game over', dismissible: false, body: `<p>${CM.esc(d.result)}</p>`, actions: [
        {label: 'Title', kind: 'quiet', onClick: () => { CM.session.quit(); CM.shell.go('title'); }},
        {label: 'Rematch', kind: 'primary', onClick: () => {
          if (CM.session.start()) return;
          CM.session.quit(); CM.shell.go('setup'); CM.shell.toast('Fill both decks before a rematch.');
        }}]});
    },
    world(d) { CM.shell.toast(`World rule changed: ${cards[d.id][1]}`); },
    quit() { if (open) open.close(); open = null; }
  };
  CM.layers.moments = {
    mount() { offs = Object.entries(handlers).map(([n, fn]) => CM.bus.on(n, fn)); },
    unmount() { offs.forEach(f => f()); offs = []; }
  };
})();
