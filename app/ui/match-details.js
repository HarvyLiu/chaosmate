'use strict';
// Match details use the same public records and board state for both seats and all layouts.
(function () {
  const LETTER = {p: '', n: 'N', b: 'B', r: 'R', q: 'Q', k: 'K', d: 'D'};
  const BOMB_TIMERS = {gun: 'table.st.gun', taunt: 'table.st.taunt', sick: 'table.st.sick'};
  const h = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  const button = (cls, text, action) => {
    const el = h('button', cls, text);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
  };

  function effects(s) {
    if (!s) return [];
    const statuses = s.status || [];
    const scorch = new Map(statuses.filter(x => x.kind === 'scorch').map(x => [x.at, x.n]));
    const dragons = s.b.flatMap((p, at) => p.toLowerCase() === 'd' ? [{card: 'dragon', at, army: side(p), n: scorch.get(at) || 0}] : []);
    const timers = statuses.flatMap(x => {
      const card = {charm: 'potion', sick: 'plague'}[x.kind], p = s.b[x.at];
      if (!card || !p) return [];
      return [{card, at: x.at, piece: p, army: side(p), n: Math.ceil(x.plies / 2), plies: x.plies,
        followers: x.kind === 'charm' ? statuses.filter(y => y.kind === 'follower' && y.owner === x.owner).map(y => square(y.at)).join(', ') : ''}];
    });
    const pairs = new Map();
    for (const {kind, at, id} of statuses) {
      if (kind !== 'split-link' || !s.b[at]) continue;
      if (!pairs.has(id)) pairs.set(id, []);
      pairs.get(id).push({at, piece: s.b[at]});
    }
    const links = [...pairs].flatMap(([id, members]) => members.length === 2 ? [{card: 'split', id, members}] : []);
    const timed = statuses.filter(x => Object.hasOwn(BOMB_TIMERS, x.kind));
    const powers = statuses.filter(x => x.kind === 'power' && s.b[x.at])
      .map(({at, power}) => ({at, power, piece: s.b[at], timed: timed.filter(x => x.at === at)})).sort((a, b) => a.at - b.at);
    return [...dragons, ...timers, ...links, ...(s.sealedCenter ? [{card: NUCLEAR_BOMB, id: 'center', powers}] : [])];
  }

  function bombSummary(wipe) {
    return CM.t(wipe.linked ? 'table.bomb.result.linked' : 'table.bomb.result', {
      pawns: CM.t('table.bomb.loss.pawn', {n: wipe.pawns}),
      linked: CM.t('table.bomb.loss.linked', {n: wipe.linked})
    });
  }

  function mount(root, perspective) {
    const M = CM.match;
    const q = sel => root.querySelector(sel);
    const rail = q('[data-moves]'), played = q('[data-played]'), playedBox = q('.tbl__played');
    const playedFace = q('[data-played-face]'), playedLabel = q('[data-played-label]');
    const effectRail = q('[data-effects]'), effectButtons = [...root.querySelectorAll('[data-effects-open]')];
    let movesKey, effectsKey, playedKey, activeTip, sheet, inspector, nextTip = 0;

    function dismissTip() {
      if (!activeTip) return;
      const tip = activeTip;
      activeTip = null;
      clearTimeout(tip.timer);
      if (tip.pop.matches(':popover-open')) tip.pop.hidePopover();
      tip.anchor.setAttribute('aria-expanded', 'false');
    }
    function positionTip() {
      if (!activeTip) return;
      const {anchor, pop} = activeTip, rect = anchor.getBoundingClientRect(), box = pop.getBoundingClientRect();
      if (!rect.width || rect.bottom < 0 || rect.top > innerHeight) { dismissTip(); return; }
      const min = 8;
      const x = Math.max(min, Math.min(rect.left, innerWidth - box.width - min));
      const y = rect.bottom + box.height + min + 4 > innerHeight ? Math.max(min, rect.top - box.height - 4) : rect.bottom + 4;
      pop.style.left = x + 'px'; // i18n-ok: CSS length
      pop.style.top = y + 'px'; // i18n-ok: CSS length
    }
    function scorchWord() {
      const anchor = h('button', 'effect__scorch', CM.t('effects.dragon.scorched'));
      const pop = h('span', 'effect__tip', CM.t('effects.dragon.fire'));
      anchor.type = 'button';
      pop.id = 'scorch-tip-' + (++nextTip);
      pop.setAttribute('role', 'tooltip');
      pop.setAttribute('popover', 'manual');
      anchor.setAttribute('aria-describedby', pop.id);
      anchor.setAttribute('aria-expanded', 'false');
      const show = pin => {
        if (activeTip && activeTip.anchor === anchor) {
          clearTimeout(activeTip.timer);
          if (pin && activeTip.pinned) dismissTip();
          else if (pin) activeTip.pinned = true;
          return;
        }
        dismissTip();
        activeTip = {anchor, pop, pinned: pin};
        pop.showPopover();
        anchor.setAttribute('aria-expanded', 'true');
        positionTip();
      };
      const leave = () => {
        if (activeTip && activeTip.anchor === anchor && !activeTip.pinned) {
          clearTimeout(activeTip.timer);
          activeTip.timer = setTimeout(() => {
            if (!anchor.matches(':focus-visible') && !anchor.matches(':hover') && !pop.matches(':hover')) dismissTip();
          }, 180);
        }
      };
      anchor.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') show(false); });
      anchor.addEventListener('pointerleave', leave);
      anchor.addEventListener('focus', () => { if (anchor.matches(':focus-visible')) show(false); });
      anchor.addEventListener('blur', leave);
      anchor.addEventListener('click', () => show(true));
      pop.addEventListener('pointerenter', () => { if (activeTip) clearTimeout(activeTip.timer); });
      pop.addEventListener('pointerleave', leave);
      return [anchor, pop];
    }

    function inspectCard(id, from, target, extra) {
      dismissTip();
      if (from) from.scroll = from.handle.element.querySelector('.cm-dialog__body').scrollTop;
      const restore = () => {
        if (from && sheet === from && root.isConnected && M.phase !== 'duel' && M.phase !== 'handoff' && M.phase !== 'over') openSheet(from.kind, from.scroll, target);
      };
      const handle = CM.inspect(id, from ? {extra, actions: [{label: CM.t('hand.back'), kind: 'primary', onClick: restore}], onClose: restore} : {extra});
      inspector = handle;
      if (handle) handle.closed.then(() => { if (inspector === handle) inspector = null; });
    }
    function cardAction(item, source, extra) {
      const id = item.card;
      const action = button('detail-card', CM.cardName(id), () => inspectCard(id, source, action.dataset.entry, extra));
      action.dataset.entry = String(item.seq ?? (id + (item.id ?? item.at)));
      action.setAttribute('aria-label', CM.t('table.card.details', {detailCard: id}));
      return action;
    }

    function moveRow(move, source) {
      const li = h('li', 'mv'), p = move.piece.toLowerCase();
      li.dataset.army = move.army;
      li.dataset.seat = move.seat;
      const n = Math.ceil(move.seq / 2) + (move.army === 'White' ? '.' : '\u2026');
      const from = square(move.from), to = square(move.to);
      let text = move.hidden ? '??' : (LETTER[p] || '') + from + (move.captured && move.outcome !== 'defended' ? '\u00d7' : '\u2013') +
        to + (move.promo ? '=' + move.promo.toUpperCase() : '');
      if (!move.hidden && move.action === 'cast' && move.split) text = CM.t('table.split.history.cast', {from, to, firstPiece: move.split.first, secondPiece: move.split.second});
      if (!move.hidden && move.action === 'merge') text = CM.t('table.split.history.merge', {from, to, queenPiece: 'q'});
      const mover = h('bdi', 'mv__by', CM.playerName(move.seat));
      mover.classList.toggle('visually-hidden', !source && move.seat === move.army && !move.card);
      li.append(h('span', 'mv__n', n), h('span', 'mv__dot'), h('span', 'mv__t', text), mover);
      if (move.outcome) li.append(h('span', 'mv__outcome', CM.t(move.outcome === 'refused' ? 'table.moves.refused'
        : move.outcome === 'defended' ? 'table.moves.defended' : 'table.moves.captured')));
      if (move.card) { li.classList.add('has-card'); li.append(cardAction(move, source)); }
      return li;
    }
    function lastCard() {
      const other = enemy(perspective());
      return CM.session.historyView().findLast(row => row.card && row.seat === other);
    }
    const playedText = row => CM.t('table.played.by', {player: CM.playerName(row.seat), playedCard: row.card});

    function fillMoves(list, source) {
      const history = CM.session.historyView(), rows = source ? history.slice().reverse() : history.slice(-6);
      if (rows.length) delete list.dataset.empty;
      else list.dataset.empty = CM.t('table.moves.empty');
      list.replaceChildren(...rows.map((move, i) => {
        const row = moveRow(move, source);
        row.classList.toggle('is-latest', i === (source ? 0 : rows.length - 1));
        return row;
      }));
    }
    function effectRow(effect, source) {
      const {card, at, n, army, piece, plies, followers} = effect;
      const li = h('li', 'effect');
      const title = h('strong', 'effect__title');
      const vars = {sq: square(at), ownerArmy: army, kindPiece: piece, n, plies, followers};
      let rule, notes;
      if (card === 'dragon') {
        const [before, after] = CM.t('effects.dragon.title', {...vars, word: '\u0001'}).split('\u0001');
        title.append(before, ...scorchWord(), after);
        rule = CM.t(n >= 2 ? 'effects.dragon.two' : n === 1 ? 'effects.dragon.marked' : 'effects.dragon.zero', vars);
        notes = CM.t('effects.dragon.cold', {affectedArmy: enemy(army)});
      } else if (card === 'potion') {
        title.textContent = CM.t('effects.charm.title', vars);
        rule = CM.t(followers ? 'effects.charm.followers' : 'effects.charm.rule', vars);
      } else if (card === 'split') {
        const [a, b] = effect.members;
        const member = ({at, piece}) => CM.t('effects.split.member', {sq: square(at), ownerArmy: side(piece), kindPiece: piece});
        title.textContent = CM.t('effects.split.title', {n: effect.id});
        rule = CM.t(side(a.piece) === side(b.piece) ? 'effects.split.link' : 'effects.split.mixed', {first: member(a), second: member(b)});
      } else if (card === NUCLEAR_BOMB) {
        title.textContent = CM.t('effects.bomb.title');
        li.append(title);
        const wipe = M.history.findLast(move => move.wipe)?.wipe;
        if (wipe) li.append(h('p', 'effect__rule', bombSummary(wipe)));
        for (const ownerArmy of ['White', 'Black']) {
          const powers = effect.powers.filter(x => side(x.piece) === ownerArmy).map(({at, piece, power, timed}) => {
            const label = CM.t('effects.bomb.piece', {sq: square(at), kindPieceLabel: piece, power: CM.cardHelp.powerName(power)});
            const marks = timed.map(({kind, plies}) => CM.t(BOMB_TIMERS[kind], {n: Math.ceil(plies / 2)}));
            return marks.length ? label + ' (' + marks.join(CM.t('table.sep')) + ')' : label;
          });
          if (powers.length) li.append(h('p', 'effect__rule', CM.t('effects.bomb.army', {ownerArmy, list: powers.join(CM.t('table.sep'))})));
        }
        li.append(cardAction(effect, source));
        return li;
      } else {
        title.textContent = CM.t('effects.sick.title', vars);
        rule = CM.t(plies === 1 ? 'effects.sick.next' : 'effects.sick.rule', vars);
      }
      li.append(title, h('p', 'effect__rule', rule), cardAction(effect, source, notes));
      return li;
    }

    function fillEffects(list, source, entries) {
      if (activeTip && list.contains(activeTip.anchor)) dismissTip();
      if (entries.length) delete list.dataset.empty;
      else list.dataset.empty = CM.t('effects.empty');
      list.replaceChildren(...entries.map(effect => effectRow(effect, source)));
    }
    function refreshSheet(state) {
      const list = state.body.querySelector('ol');
      const selection = document.activeElement && document.activeElement.dataset.entry;
      const scroll = state.handle.element.querySelector('.cm-dialog__body').scrollTop;
      if (state.kind === 'moves') {
        const row = lastCard();
        const summary = state.body.querySelector('.details__played');
        summary.hidden = !row;
        summary.replaceChildren(...(row ? [h('p', '', playedText(row)), cardAction(row, state)] : []));
        if (row) summary.querySelector('button').dataset.entry += '-summary';
        fillMoves(list, state);
      } else fillEffects(list, state, effects(CM.session.boardView()));
      const same = selection && [...list.parentElement.querySelectorAll('[data-entry]')].find(el => el.dataset.entry === selection);
      if (same) same.focus({preventScroll: true});
      state.handle.element.querySelector('.cm-dialog__body').scrollTop = scroll;
    }
    function openSheet(kind, scroll = 0, selected = '') {
      dismissTip();
      const body = h('div', 'details__content');
      if (kind === 'moves') body.append(h('div', 'details__played'));
      body.append(h('ol', kind === 'moves' ? 'details__moves' : 'effects__list'));
      const title = CM.t(kind === 'moves' ? 'table.moves' : 'effects.title');
      const handle = CM.shell.dialog({title, body, className: 'details-dialog', actions: [{label: CM.t('shell.close'), kind: 'primary'}]});
      const state = sheet = {kind, body, handle, scroll};
      handle.closed.then(() => { if (sheet === state && !handle._superseded) sheet = null; });
      refreshSheet(state);
      handle.element.querySelector('.cm-dialog__body').scrollTop = scroll;
      const restore = [...body.querySelectorAll('[data-entry]')].find(el => el.dataset.entry === selected);
      if (restore) restore.focus({preventScroll: true});
    }

    function update() {
      const covered = !CM.session.playerSeat() && (M.phase === 'duel' || M.phase === 'handoff');
      const row = covered ? null : lastCard(), lang = CM.i18n.lang();
      const key = JSON.stringify([row, lang, M.names]);
      const oldId = playedFace.dataset.id;
      if (key !== playedKey) {
        playedKey = key;
        playedBox.classList.toggle('is-shown', !!row);
        played.disabled = !row;
        played.classList.toggle('has-card', !!row);
        playedLabel.textContent = row ? playedText(row) : '';
        if (row) {
          played.setAttribute('aria-label', CM.t('table.card.details', {detailCard: row.card}));
          if (oldId !== row.card || !playedFace.firstChild || playedFace.dataset.lang !== lang) {
            playedFace.innerHTML = CM.card(row.card, {variant: 'compact'});
            playedFace.dataset.id = row.card;
            playedFace.dataset.lang = lang;
          }
        } else {
          playedFace.replaceChildren();
          delete playedFace.dataset.id;
        }
      }
      const history = CM.session.historyView(), newMoves = JSON.stringify([history.slice(-6), history.length, lang, M.names, perspective()]);
      const wipe = history.findLast(move => move.wipe)?.wipe;
      const outcome = q('[data-bomb-outcome]');
      outcome.hidden = !wipe;
      const losses = outcome.querySelector('[data-bomb-losses]');
      const summary = wipe ? bombSummary(wipe) : '';
      if (losses.textContent !== summary) losses.textContent = summary;
      const entries = effects(CM.session.boardView()), newEffects = JSON.stringify([entries, lang, wipe]);
      if (movesKey !== newMoves) fillMoves(rail, null);
      if (effectsKey !== newEffects) {
        fillEffects(effectRail, null, entries);
        for (const b of effectButtons) {
          b.textContent = b.classList.contains('detail-heading') ? CM.t('effects.title') : entries.length === 1 && entries[0].card === 'dragon' ? CM.t('effects.button.dragon', entries[0]) :
            entries.length ? CM.t('effects.button.count', {n: entries.length}) : CM.t('effects.button');
          b.setAttribute('aria-label', CM.t('effects.button.aria', {n: entries.length}));
        }
      }
      if (sheet && sheet.body.isConnected && (sheet.kind === 'moves' ? movesKey !== newMoves : effectsKey !== newEffects)) refreshSheet(sheet);
      movesKey = newMoves;
      effectsKey = newEffects;
    }
    function close() {
      dismissTip();
      if (inspector) inspector.close();
      if (sheet) { sheet.handle.close(); sheet = null; }
    }
    const outside = e => { if (activeTip && !activeTip.anchor.contains(e.target) && !activeTip.pop.contains(e.target)) dismissTip(); };
    const escape = e => { if (activeTip && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); dismissTip(); } }; // i18n-ok: key name
    q('[data-played]').addEventListener('click', () => { const row = lastCard(); if (row) inspectCard(row.card); });
    root.querySelectorAll('[data-moves-open]').forEach(b => b.addEventListener('click', () => openSheet('moves')));
    effectButtons.forEach(b => b.addEventListener('click', () => openSheet('effects')));
    q('[data-bomb-outcome]').addEventListener('click', () => openSheet('effects'));
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    document.addEventListener('scroll', positionTip, true);
    addEventListener('resize', positionTip);
    return {update, close, destroy() {
      close();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('scroll', positionTip, true);
      removeEventListener('resize', positionTip);
    }};
  }

  CM.matchDetails = {mount};
})();
