'use strict';
// Collection (writer E): Hearthstone-style deck builder. One screen, the deck panel is always present.
// params {seat:'White'|'Black', back:'setup'|'title'|'online'}. Built once at mount; afterwards only classes,
// attributes and text change. Deck rows are keyed by card id and added/removed with FLIP.
// Grid tiles: stationary .cl-tile slot -> .cl-tile__hit (add) -> .cl-tile__visual (moves on hover/dip/shake).
(function () {
  const SEATS = ['White', 'Black'];
  const LONG_PRESS = 450;
  const PIECES = [['p', 'P'], ['n', 'N'], ['b', 'B'], ['r', 'R'], ['q', 'Q'], ['k', 'K'], ['*', null]]; // [slot letter, chessman letter]; labels via CM.pieceLabel
  const MOVEMENT = 'Movement'; // i18n-ok: kind id (data); shown through CM.t('kind.' + id)
  const ESCAPE = 'Escape'; // i18n-ok: KeyboardEvent.key value
  const DECK_FULL = 'Deck full'; // i18n-ok: reason string from app/core/decks.js (data, compared; shown through whyText)
  const tx = (key, vars) => esc(CM.t(key, vars)); // text placed in innerHTML or an attribute
  const seatDot = s => 'cl-seat-dot cl-seat-dot--' + s.toLowerCase();
  // Reasons come from app/core/decks.js in English: map the known shapes to keys (a rarity limit names the card's rarity).
  function whyText(why, id) {
    if (!why) return '';
    if (why === DECK_FULL) return CM.t('collection.why.full');
    if (why === 'Temporarily disabled') return CM.t('collection.why.disabled'); // i18n-ok: decks.js reason id
    if (why === 'Outside preset') return CM.t('collection.why.outside'); // i18n-ok: decks.js reason id
    if (why === 'Copy limit') return CM.t('collection.why.copies'); // i18n-ok: decks.js reason id
    if (cards[id] && why === ranks[cards[id][0]] + ' limit') return CM.t('collection.why.rank', {rank: CM.rankName(cards[id][0])});
    return why; // i18n-ok: unknown reason, shown as is
  }
  const kindOf = id => CM.cardHelp ? CM.cardHelp.kindOf(id) : null;
  let st = null;

  const esc = s => CM.esc(s);
  const nameOf = id => CM.cardName(id);
  const rarity = r => CM.rarity(r);
  const count = (list, id) => list.reduce((n, k) => n + (k === id), 0);
  const ICON = {
    back: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    info: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 10.5v6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="7.3" r="1.5" fill="currentColor"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m15.5 15.5 5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    minus: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="M5 12h14" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="m6 15 6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  // ---------- build (once per mount) ----------
  function sortedIds() {
    return Object.keys(cards).sort((a, b) => cards[a][0] - cards[b][0] || nameOf(a).localeCompare(nameOf(b)));
  }
  function tileHTML(id) {
    const r = cards[id][0];
    return `<div class="cl-tile" data-id="${esc(id)}" data-rank="${r}" role="listitem">` +
      `<button type="button" class="cl-tile__hit" data-add="${esc(id)}" aria-label="${tx('collection.add', {addCard: id})}" aria-describedby="cl-cap-${esc(id)}">` +
      `<span class="cl-tile__visual">${CM.card(id, {variant: 'full'})}` +
      `<span class="cl-tile__cap" id="cl-cap-${esc(id)}"></span>` +
      `<span class="cl-tile__count" aria-hidden="true"><span class="cl-tile__pips"></span><span class="cl-tile__num">0/2</span></span></span></button>` +
      `<button type="button" class="cl-tile__info" data-info="${esc(id)}" aria-label="${tx('collection.inspect', {inspectCard: id})}"><span class="cl-tile__i">${ICON.info}</span></button></div>`;
  }
  function build(root) {
    const chips = [`<button type="button" class="chip cl-chip" data-filter="-1" aria-pressed="true">${tx('collection.all')}</button>`]
      .concat(ranks.map((_, r) => `<button type="button" class="chip cl-chip rarity-${rarity(r)}" data-filter="${r}" aria-pressed="false"><span class="cl-chip__dot" aria-hidden="true"></span>${esc(CM.rankName(r))}</button>`));
    // Kind chips (docs/design/cards-v2.md section 3): All plus the six kinds, each with its count; Movement opens a piece
    // row built from SLOT (the piece each move card moves). Compact landscape folds both rows into a "Kind" popover.
    const help = CM.cardHelp, kinds = help ? help.KINDS : [];
    const kindChips = [`<button type="button" class="chip cl-chip" data-kind="" aria-pressed="true">${tx('collection.all')}</button>`]
      .concat(kinds.map(k => `<button type="button" class="chip cl-chip" data-kind="${k}" aria-pressed="false">${help.icon(k)}${tx('kind.' + k)} <span class="cl-chip__n">${Object.keys(cards).filter(id => help.kindOf(id) === k).length}</span></button>`));
    const pieceChips = [`<button type="button" class="chip cl-chip" data-piece="" aria-pressed="true">${tx('collection.all')}</button>`]
      .concat(PIECES.map(([k, p]) => `<button type="button" class="chip cl-chip cl-piece" data-piece="${k}" aria-pressed="false" aria-label="${esc(CM.pieceLabel(k))}" title="${esc(CM.pieceLabel(k))}">${p ? chessman(p) : `<span class="cl-piece__any">${tx('collection.piece.any')}</span>`}</button>`));
    const quotas = ranks.map((_, r) => `<li class="cl-quota__item rarity-${rarity(r)}" data-quota="${r}">` +
      `<span class="cl-quota__name">${esc(CM.rankName(r))}</span><span class="cl-quota__num tabular">0/0</span>` +
      `<span class="cl-quota__bar" aria-hidden="true"><span class="cl-quota__fill"></span></span></li>`).join('');
    root.innerHTML = `<div class="cl">
      <header class="cl-top">
        <button type="button" class="btn btn--quiet cl-back" data-back>${ICON.back}<span class="cl-back__label"></span></button>
        <h1 class="cl-title">${tx('collection.title')}</h1>
        <div class="segmented cl-seats" role="group" aria-label="${tx('collection.owner')}">${SEATS.map(s =>
          `<button type="button" data-seat="${s}" aria-pressed="false"><span class="${seatDot(s)}" aria-hidden="true"></span>${esc(CM.seatName(s))}</button>`).join('')}</div>
        <div class="cl-summary"><span class="cl-summary__text"></span><button type="button" class="btn btn--quiet cl-change" data-setup aria-label="${tx('collection.change.aria')}" hidden>${tx('collection.change')}</button></div>
      </header>
      <section class="cl-main" aria-label="${tx('collection.cards')}">
        <div class="cl-tools">
          <div class="cl-chips" role="group" aria-label="${tx('collection.filter.rarity')}">${chips.join('')}</div>
          <button type="button" class="btn btn--quiet cl-kind-toggle" data-kind-toggle aria-expanded="false" aria-controls="cl-kindbar"${help ? '' : ' hidden'}>${tx('collection.kind')}<span class="cl-kind-toggle__now" data-kind-now></span></button>
          <button type="button" class="btn btn--quiet btn--icon cl-search-toggle" data-search-toggle aria-label="${tx('collection.search')}" aria-expanded="false" aria-controls="cl-search">${ICON.search}</button>
          <label class="cl-search" id="cl-search">${ICON.search}<span class="visually-hidden">${tx('collection.search')}</span>
            <input type="search" placeholder="${tx('collection.search')}" autocomplete="off" spellcheck="false" data-search></label>
        </div>
        <div class="cl-kindbar" id="cl-kindbar" data-kindbar${help ? '' : ' hidden'}>
          <div class="cl-chips cl-kinds" role="group" aria-label="${tx('collection.filter.kind')}">${kindChips.join('')}</div>
          <div class="cl-chips cl-pieces" role="group" aria-label="${tx('collection.filter.piece')}" data-pieces hidden>${pieceChips.join('')}</div>
        </div>
        <div class="cl-grid" role="list" aria-label="${tx('collection.grid')}">
          <h2 class="cl-group" data-group="out" role="presentation">${tx('collection.out')} <span class="cl-group__note">${tx('collection.out.note')}</span></h2>
          ${sortedIds().map(tileHTML).join('')}
          <p class="cl-empty" hidden></p>
        </div>
      </section>
      <div class="cl-scrim" data-scrim aria-hidden="true"></div>
      <aside class="cl-deck" aria-label="${tx('collection.deck')}">
        <button type="button" class="cl-deck__handle" aria-expanded="false" aria-controls="cl-deck-body" data-handle>
          <span class="cl-deck__grip" aria-hidden="true"></span>
          <span class="cl-deck__handle-label">${tx('collection.deck')} <b class="tabular" data-handle-count>0/0</b></span>
          <span class="cl-deck__handle-bar" aria-hidden="true"><span class="cl-deck__handle-fill"></span></span>
          <span class="cl-deck__handle-status" data-handle-status></span>
          <span class="cl-deck__chev" aria-hidden="true">${ICON.chevron}</span>
        </button>
        <div class="cl-deck__body" id="cl-deck-body">
          <header class="cl-deck__head">
            <span class="cl-deck__box" aria-hidden="true">${CM.cardBack()}</span>
            <span class="cl-deck__titles"><h2 class="cl-deck__name"></h2><span class="cl-deck__fmt"></span></span>
            <span class="cl-deck__count tabular"><b data-n>0</b><span data-size>/ 0</span></span>
          </header>
          <div class="cl-deck__bar" role="progressbar" aria-label="${tx('collection.deck.cards')}" aria-valuemin="0"><span class="cl-deck__fill"></span></div>
          <ul class="cl-quota" aria-label="${tx('collection.limits')}">${quotas}</ul>
          <ol class="cl-rows" aria-label="${tx('collection.deck.cards')}"></ol>
          <p class="cl-rows__empty" hidden>${tx('collection.deck.empty')}</p>
          <footer class="cl-deck__foot">
            <p class="cl-status" role="status" aria-live="polite"></p>
            <div class="cl-deck__actions">
              <button type="button" class="btn btn--quiet cl-reset" data-share-deck>${tx('collection.share.title')}</button>
              <button type="button" class="btn btn--quiet cl-reset" data-random-deck>${tx('collection.random')}</button>
              <button type="button" class="btn btn--quiet cl-reset" data-reset>${tx('collection.reset')}</button>
            </div>
          </footer>
        </div>
      </aside>
    </div>`;
    const q = s => root.querySelector(s);
    st.el = {
      shell: q('.cl'), grid: q('.cl-grid'), groupOut: q('[data-group="out"]'), empty: q('.cl-empty'),
      search: q('[data-search]'), searchToggle: q('[data-search-toggle]'), chips: [...root.querySelectorAll('[data-filter]')], kinds: [...root.querySelectorAll('[data-kind]')],
      pieceChips: [...root.querySelectorAll('[data-piece]')], pieces: q('[data-pieces]'), kindToggle: q('[data-kind-toggle]'), kindNow: q('[data-kind-now]'), kindbar: q('[data-kindbar]'), seats: [...root.querySelectorAll('[data-seat]')],
      back: q('[data-back]'), backLabel: q('.cl-back__label'), summary: q('.cl-summary__text'), setupLink: q('[data-setup]'),
      deck: q('.cl-deck'), body: q('.cl-deck__body'), handle: q('[data-handle]'), handleCount: q('[data-handle-count]'),
      handleFill: q('.cl-deck__handle-fill'), handleStatus: q('[data-handle-status]'), scrim: q('[data-scrim]'),
      name: q('.cl-deck__name'), fmt: q('.cl-deck__fmt'), n: q('[data-n]'), size: q('[data-size]'),
      bar: q('.cl-deck__bar'), fill: q('.cl-deck__fill'), rows: q('.cl-rows'), rowsEmpty: q('.cl-rows__empty'),
      status: q('.cl-status'), reset: q('[data-reset]'),
      quotas: [...root.querySelectorAll('[data-quota]')].map(li => ({li, num: li.querySelector('.cl-quota__num'), fill: li.querySelector('.cl-quota__fill')}))
    };
    for (const tile of root.querySelectorAll('.cl-tile')) {
      st.tiles.set(tile.dataset.id, {
        tile, hit: tile.querySelector('.cl-tile__hit'), visual: tile.querySelector('.cl-tile__visual'),
        num: tile.querySelector('.cl-tile__num'), pips: tile.querySelector('.cl-tile__pips'), cap: tile.querySelector('.cl-tile__cap'),
        info: tile.querySelector('.cl-tile__info'), order: 0, told: ''
      });
    }
    st.el.backLabel.textContent = CM.t('collection.back.' + (st.back === 'online' ? 'room' : st.back === 'setup' ? 'setup' : 'title'));
    st.el.back.setAttribute('aria-label', CM.t('collection.back.' + (st.back === 'online' ? 'room' : st.back === 'setup' ? 'setup' : 'title') + '.aria'));
    st.el.setupLink.hidden = st.back !== 'setup';
  }

  // ---------- update (classes, attributes, text only) ----------
  function captionFor(list, id) {
    const why = CM.decks.reason(list, id);
    if (why) return whyText(why, id);
    return CM.t('collection.cap.add', {have: count(list, id) + 1, cap: CM.decks.cap(id)});
  }
  function update() {
    if (!st) return;
    const E = st.el, seat = st.seat, list = CM.decks.get(seat), size = CM.decks.size(), pool = CM.decks.pool();
    if (st.invalidateShare) st.invalidateShare();
    const S = CM.settings, quotas = CM.decks.quotas();
    for (const b of E.seats) b.setAttribute('aria-pressed', String(b.dataset.seat === seat));
    const rules = S.presetName(S.preset);
    E.summary.textContent = CM.t('collection.summary', {kind: S.kindName(), rules, size});
    E.name.textContent = deckName();
    E.fmt.textContent = S.clock === 'move' ? CM.t('collection.fmt.standard', {size, rules}) : CM.t('collection.fmt.classic', {format: S.kindName(), rules});
    E.n.textContent = String(list.length);
    E.size.textContent = `/ ${size}`;
    E.bar.setAttribute('aria-valuemax', String(size));
    E.bar.setAttribute('aria-valuenow', String(list.length));
    const ratio = size ? Math.min(1, list.length / size) : 0;
    E.fill.style.transform = `scaleX(${ratio})`;
    E.handleFill.style.transform = `scaleX(${ratio})`;
    E.handleCount.textContent = `${list.length}/${size}`;
    E.shell.classList.toggle('is-ready', list.length === size);
    const missing = size - list.length;
    const status = missing === 0 ? CM.t('collection.ready') : CM.t('collection.status.add', {n: missing});
    E.status.textContent = status;
    E.status.classList.toggle('is-ready', missing === 0);
    E.handleStatus.textContent = missing === 0 ? CM.t('collection.ready') : CM.t('collection.togo', {n: missing});
    E.handle.setAttribute('aria-label', CM.t(st.solo ? 'collection.solo.handle' : 'collection.handle.aria', {ownerSeat: seat, have: list.length, size, status}));
    quotas.forEach((max, r) => {
      const used = list.filter(id => cards[id][0] === r).length, row = E.quotas[r];
      row.num.textContent = max ? `${used}/${max}` : '\u2014';
      row.fill.style.transform = `scaleX(${max ? Math.min(1, used / max) : 0})`;
      row.li.classList.toggle('is-full', max > 0 && used >= max);
      row.li.classList.toggle('is-off', max === 0);
      row.li.setAttribute('aria-label', max ? CM.t('collection.quota', {rank: CM.rankName(r), used, max}) : CM.t('collection.quota.off', {rank: CM.rankName(r)}));
    });
    // Grid tiles: counters, classes and order (CSS order keeps nodes in place when groups change).
    let outCount = 0;
    sortedIds().forEach((id, i) => {
      const t = st.tiles.get(id), allowed = pool.includes(id), c = count(list, id), cap = CM.decks.cap(id);
      const why = CM.decks.reason(list, id);
      if (!allowed) outCount++;
      t.tile.style.order = String(allowed ? i : 1000 + i);
      t.tile.classList.toggle('is-out', !allowed);
      // "Deck full" is about the deck, not the card: the card is not dimmed, the reason shows on hover/focus.
      t.tile.classList.toggle('is-blocked', !!why && why !== DECK_FULL);
      t.tile.classList.toggle('is-deck-full', why === DECK_FULL);
      t.tile.classList.toggle('is-in', c > 0);
      t.tile.classList.toggle('is-max', c >= cap);
      t.num.textContent = `${c}/${cap}`;
      if (t.pips.childElementCount !== cap) t.pips.replaceChildren(...Array.from({length: cap}, () => document.createElement('i')));
      [...t.pips.children].forEach((p, k) => p.classList.toggle('is-on', k < c));
      t.cap.textContent = t.told && why ? t.told : captionFor(list, id);
      if (!why) t.told = '';
      t.hit.setAttribute('aria-disabled', String(!!why));
      t.hit.setAttribute('aria-label', CM.t('collection.add.full', {addCard: id, rank: CM.rankName(cards[id][0]), have: c, cap}));
    });
    E.groupOut.style.order = '999';
    st.outCount = outCount;
    applyFilter();
    syncRows(list);
  }

  // Filter changes from the chips glide: kept tiles slide to their new places, newly shown ones fade up.
  function applyFilterSoftly() {
    if (CM.motion.reduced()) { applyFilter(); return; }
    const tiles = [...st.tiles.values()].map(t => t.tile), was = new Set(tiles.filter(el => !el.hidden));
    CM.motion.flip([...was], applyFilter, {duration: 340, easing: 'cubic-bezier(0.65, 0, 0.35, 1)'});
    tiles.filter(el => !el.hidden && !was.has(el)).forEach((el, i) => el.animate(
      [{opacity: 0, transform: 'translateY(10px) scale(.96)'}, {opacity: 1, transform: 'none'}],
      {duration: 320, delay: 60 + Math.min(i, 8) * 18, easing: 'cubic-bezier(0.33, 1, 0.68, 1)', fill: 'backwards'}));
  }

  function applyFilter() {
    const E = st.el, words = st.query.trim().toLowerCase();
    let shown = 0, shownOut = 0;
    for (const [id, t] of st.tiles) {
      const r = cards[id][0], name = CM.cardName(id), rule = CM.cardText(id);
      const ok = (st.filter < 0 || r === st.filter) && (!st.kind || kindOf(id) === st.kind) && (!st.piece || st.kind !== MOVEMENT || SLOT[id] === st.piece) &&
        (!words || name.toLowerCase().includes(words) || rule.toLowerCase().includes(words));
      t.tile.hidden = !ok;
      if (ok) { shown++; if (t.tile.classList.contains('is-out')) shownOut++; }
    }
    E.groupOut.hidden = shownOut === 0;
    E.empty.hidden = shown > 0;
    E.empty.style.order = '2000';
    // Empty text names both filters: "No Epic Hand cards."; a piece narrows Movement: "No Rare pawn Movement cards."
    // One whole template per set of filters (key suffix r, p, k in that order), so a translator can reorder the words.
    const piece = st.kind === MOVEMENT && st.piece ? (st.piece === '*' ? CM.t('collection.empty.piece') : CM.pieceName(st.piece)) : '';
    const rank = st.filter >= 0 ? CM.rankName(st.filter) : '', kind = st.kind ? CM.t('kind.' + st.kind) : '';
    const named = (rank ? 'r' : '') + (piece ? 'p' : '') + (kind ? 'k' : '');
    const query = st.query.trim();
    E.empty.textContent = CM.t('collection.empty.' + (words ? 'match' : 'none') + (named ? '.' + named : ''), {rank, piece, kind, query});
    for (const c of E.chips) c.setAttribute('aria-pressed', String(Number(c.dataset.filter) === st.filter));
    for (const c of E.kinds) c.setAttribute('aria-pressed', String(c.dataset.kind === st.kind));
    for (const c of E.pieceChips) c.setAttribute('aria-pressed', String(c.dataset.piece === st.piece));
    E.pieces.hidden = st.kind !== MOVEMENT;
    E.kindNow.textContent = st.kind ? CM.t('collection.kind.now', {kind: CM.t('kind.' + st.kind)}) : '';
  }

  // ---------- deck rows (keyed, FLIP) ----------
  function artSVG(id) {
    const t = document.createElement('template');
    t.innerHTML = CM.card(id, {variant: 'mini'});
    const svg = t.content.querySelector('svg');
    return svg ? svg.outerHTML : '';
  }
  function makeRow(id) {
    const li = document.createElement('li');
    li.className = 'cl-row-slot';
    li.dataset.id = id;
    li.innerHTML = `<button type="button" class="cl-row rarity-${rarity(cards[id][0])}" data-remove="${esc(id)}">` +
      `<span class="cl-row__gem" aria-hidden="true"></span><span class="cl-row__name">${esc(nameOf(id))}</span>` +
      `<span class="cl-row__art" aria-hidden="true">${artSVG(id)}</span>` +
      `<span class="cl-row__count tabular" aria-hidden="true"></span><span class="cl-row__minus" aria-hidden="true">${ICON.minus}</span></button>`;
    return {li, btn: li.firstChild, count: li.querySelector('.cl-row__count'), n: 0};
  }
  function syncRows(list) {
    const E = st.el;
    const ids = [...new Set(list)].sort((a, b) => cards[a][0] - cards[b][0] || nameOf(a).localeCompare(nameOf(b)));
    const want = new Set(ids);
    const current = [...E.rows.children].map(li => li.dataset.id);
    const sameOrder = current.length === ids.length && current.every((id, i) => id === ids[i]);
    const ticks = [];
    const apply = () => {
      for (const [id, row] of st.rows) if (!want.has(id)) { row.li.remove(); st.rows.delete(id); }
      ids.forEach((id, i) => {
        let row = st.rows.get(id);
        if (!row) { row = makeRow(id); st.rows.set(id, row); row.fresh = true; }
        if (E.rows.children[i] !== row.li) E.rows.insertBefore(row.li, E.rows.children[i] || null);
      });
    };
    if (sameOrder) apply();
    else {
      const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('.cl-row-slot');
      const focusIdx = focused ? [...E.rows.children].indexOf(focused) : -1;
      CM.motion.flip([...E.rows.children], apply, {duration: CM.motion.dur.slide});
      if (focused && !focused.isConnected) { // the removed row had focus: keep keyboard users in the list
        const next = E.rows.children[Math.min(focusIdx, E.rows.children.length - 1)];
        (next ? next.firstChild : E.reset).focus({preventScroll: true});
      }
    }
    for (const id of ids) {
      const row = st.rows.get(id), n = count(list, id);
      if (row.n !== n && !row.fresh) ticks.push(row.count);
      row.n = n;
      row.count.textContent = n > 1 ? `\u00d7${n}` : '';
      row.li.classList.toggle('is-pair', n > 1);
      row.btn.setAttribute('aria-label', CM.t('collection.remove', {removeCard: id, n}));
      if (row.fresh) {
        row.fresh = false;
        if (!CM.motion.reduced()) row.li.animate([{opacity: 0, transform: 'translateX(-12px)'}, {opacity: 1, transform: 'none'}],
          {duration: 220, easing: CM.motion.ease.enter, delay: st.flying ? 160 : 0, fill: 'backwards'});
      }
    }
    if (!CM.motion.reduced()) for (const el of ticks) el.animate([{transform: 'scale(1.45)'}, {transform: 'scale(1)'}], {duration: 260, easing: CM.motion.ease.enter});
    E.rowsEmpty.hidden = ids.length > 0;
  }

  // ---------- interactions ----------
  function later(fn, ms) {
    const id = setTimeout(() => { st && st.timers.delete(id); fn(); }, ms);
    st.timers.add(id);
    return id;
  }
  function add(id) {
    const t = st.tiles.get(id);
    const list = CM.decks.get(st.seat);
    const why = CM.decks.reason(list, id);
    if (why || !CM.decks.add(st.seat, id)) { refuse(t, why ? whyText(why, id) : CM.t('collection.cannot')); return false; }
    t.told = '';
    dip(t);
    fly(t, id);
    return true;
  }
  function refuse(t, why) {
    t.told = why;
    t.cap.textContent = why;
    t.tile.classList.add('is-told');
    clearTimeout(t.toldTimer);
    st.timers.delete(t.toldTimer);
    t.toldTimer = later(() => { t.tile.classList.remove('is-told'); }, 1600);
    CM.shell.toast(`${nameOf(t.tile.dataset.id)}: ${why}`);
    if (CM.motion.reduced()) return;
    for (const a of t.visual.getAnimations()) if (a.id === 'cl-fx') a.cancel();
    const a = t.visual.animate([
      {transform: 'translateX(0)'}, {transform: 'translateX(-6px)'}, {transform: 'translateX(6px)'},
      {transform: 'translateX(-6px)'}, {transform: 'translateX(6px)'}, {transform: 'translateX(0)'}
    ], {duration: 320, easing: 'linear', composite: 'add'});
    a.id = 'cl-fx';
  }
  function dip(t) {
    if (CM.motion.reduced()) return;
    for (const a of t.visual.getAnimations()) if (a.id === 'cl-fx') a.cancel();
    const a = t.visual.animate([{transform: 'scale(1)'}, {transform: 'scale(.93)', offset: .35}, {transform: 'scale(1)'}],
      {duration: 240, easing: CM.motion.ease.inPlace, composite: 'add'});
    a.id = 'cl-fx';
  }
  function deckTarget(id) {
    const E = st.el;
    if (isSheet() && !st.sheetOpen) return E.handleCount;
    const row = st.rows.get(id);
    if (row) {
      const r = row.li.getBoundingClientRect(), box = E.rows.getBoundingClientRect();
      if (r.height && r.bottom > box.top && r.top < box.bottom) return row.li;
      row.li.scrollIntoView({block: 'nearest'});
      return row.li;
    }
    return E.n;
  }
  function fly(t, id) {
    if (CM.motion.reduced()) return;
    const face = t.visual.querySelector('.cm-card');
    const from = face.getBoundingClientRect(), target = deckTarget(id);
    if (!target || !from.width) return;
    const to = target.getBoundingClientRect();
    const ghost = document.createElement('div');
    ghost.className = 'cl-ghost';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = `left:${from.left}px;top:${from.top}px;--card-w:${from.width}px`; // i18n-ok: CSS, no text
    ghost.innerHTML = CM.card(id, {variant: 'full'});
    st.el.shell.append(ghost);
    const s = Math.max(.12, Math.min(.4, (to.height * 1.6) / from.height));
    const dx = (to.left + Math.min(to.width, 140) / 2) - (from.left + from.width / 2);
    const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
    st.flying = true;
    const a = ghost.animate([
      {transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1},
      {transform: `translate(${dx * .35}px, ${dy * .35 - 24}px) scale(${(1 + s) / 2}) rotate(-4deg)`, opacity: 1, offset: .4},
      {transform: `translate(${dx}px, ${dy}px) scale(${s}) rotate(0deg)`, opacity: 0}
    ], {duration: 340, easing: CM.motion.ease.inPlace});
    const done = () => { ghost.remove(); if (st) st.flying = false; };
    a.finished.then(done, done);
  }

  function inspect(id, opener) {
    const actions = [];
    const why = CM.decks.reason(CM.decks.get(st.seat), id);
    if (!why) actions.push({label: CM.t(st.solo ? 'collection.solo.add' : 'collection.add.to', {ownerSeat: st.seat}), kind: 'primary', onClick: () => { if (st) add(id); }});
    if (opener && typeof opener.focus === 'function' && document.activeElement !== opener) opener.focus({preventScroll: true});
    const note = why ? whyText(why, id) : CM.t(st.solo ? 'collection.solo.copies' : 'collection.copies', {have: count(CM.decks.get(st.seat), id), cap: CM.decks.cap(id), ownerSeat: st.seat});
    if (typeof CM.inspect === 'function') return CM.inspect(id, {actions, extra: CM.cardHelp ? note : ''});
    const body = document.createElement('div');
    body.className = 'cl-inspect';
    body.innerHTML = `<div class="cl-inspect__card">${CM.card(id, {variant: 'full'})}</div>` +
      `<p class="cl-inspect__note">${esc(note)}</p>`;
    return CM.shell.dialog({title: nameOf(id), body, className: 'cl-inspect-dialog', actions: actions.concat([{label: CM.t('collection.close'), kind: 'quiet'}])});
  }

  function confirmReset() {
    const seat = st.seat, S = CM.settings, rules = S.presetName(S.preset);
    const text = st.solo ? tx('collection.solo.reset') : S.clock === 'move' ? tx('collection.reset.standard', {ownerSeat: seat, size: CM.decks.size(), rules}) : tx('collection.reset.classic', {ownerSeat: seat, format: S.kindName(), rules});
    CM.shell.dialog({
      title: CM.t('collection.reset.title'),
      body: `<p>${text}</p>`,
      actions: [{label: CM.t('collection.reset.keep'), kind: 'quiet', autofocus: true}, {label: CM.t('collection.reset.do'), kind: 'danger', onClick: () => CM.decks.reset(seat)}]
    });
  }
  function confirmRandomDeck() {
    const seat = st.seat, body = document.createElement('p');
    body.textContent = CM.t('collection.random.text', {n: CM.decks.size()});
    CM.shell.dialog({title: CM.t('collection.random'), body, actions: [
      {label: CM.t('collection.reset.keep'), kind: 'quiet', autofocus: true},
      {label: CM.t('collection.random.apply'), kind: 'primary', onClick: () => CM.decks.randomize(seat)}
    ]});
  }

  function deckName() {
    return st.solo ? CM.t('setup.deck.yours') : CM.t('collection.deck.name', {ownerSeat: st.seat});
  }
  function shareDeck(opener) {
    const view = st, decks = CM.decks;
    const t = (suffix, vars) => CM.t('collection.share.' + suffix, vars);
    const x = (suffix, vars) => esc(t(suffix, vars));
    const body = document.createElement('div');
    body.className = 'cl-share';
    body.innerHTML = `
      <div class="segmented cl-share__modes" role="group" aria-label="${x('title')}">
        <button type="button" data-export aria-pressed="true">${x('export')}</button>
        <button type="button" data-import aria-pressed="false">${x('import')}</button>
      </div>
      <div class="cl-share__panel" data-export-panel>
        <label for="cl-export-code">${x('code')}</label>
        <textarea id="cl-export-code" readonly rows="3" dir="ltr" spellcheck="false"></textarea>
        <button type="button" class="btn btn--primary" data-copy-code>${x('copy')}</button>
      </div>
      <div class="cl-share__panel" data-import-panel hidden>
        <label for="cl-import-code">${x('paste')}</label>
        <textarea id="cl-import-code" rows="3" dir="ltr" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
        <button type="button" class="btn btn--primary" data-preview-code>${x('preview')}</button>
        <section class="cl-share__preview" data-deck-preview hidden></section>
      </div>
      <p class="cl-share__status" role="status"></p>`;
    const q = selector => body.querySelector(selector);
    const output = q('#cl-export-code'), input = q('#cl-import-code');
    const exportPanel = q('[data-export-panel]'), importPanel = q('[data-import-panel]');
    const feedback = q('[role=status]'), preview = q('[data-deck-preview]');
    let pending = null;
    let copyAttempt = 0;
    function selectMode(importing) {
      copyAttempt++;
      feedback.textContent = '';
      pending = null;
      preview.hidden = true;
      q('[data-export]').setAttribute('aria-pressed', String(!importing));
      q('[data-import]').setAttribute('aria-pressed', String(importing));
      exportPanel.hidden = importing;
      importPanel.hidden = !importing;
      if (importing) input.focus();
      else output.value = decks.encode(decks.snapshot(st.seat).list);
    }
    function showPreview(changed = false) {
      pending = null;
      preview.hidden = true;
      const size = decks.size(), result = decks.decode(input.value);
      if (result.error) {
        const details = result.error === 'rule' ? {name: nameOf(result.id), reason: whyText(result.why, result.id)}
          : {id: result.id, size, max: decks.MAX_CODE_LENGTH};
        feedback.textContent = [changed && t('changed'), t(result.error, details)].filter(Boolean).join(' ');
        return;
      }
      const list = result.list;
      pending = {seat: st.seat, destination: decks.snapshot(st.seat), list};
      const rules = CM.settings.presetName(CM.settings.preset);
      const missing = size - list.length;
      preview.innerHTML = /* i18n-ok: markup with localized labels */ `
        <h3 tabindex="-1">${x('destination', {deck: deckName()})}</h3>
        <p>${x('rules', {rules, size})}</p>
        <p>${x('slots', {have: list.length, size})} ${missing ? tx('collection.status.add', {n: missing}) : tx('collection.ready')}</p>
        ${list.length ? `<ul tabindex="0">${[...new Set(list)].map(id =>
          `<li>${x('card', {name: nameOf(id), n: count(list, id)})}</li>`).join('')}</ul>` : `<p>${x('empty')}</p>`}
        <button type="button" class="btn btn--danger" data-replace-deck>${x('replace')}</button>`;
      preview.hidden = false;
      feedback.textContent = changed ? t('changed') : '';
      preview.querySelector('h3').focus();
    }
    opener.focus({preventScroll: true});
    const dialog = CM.shell.dialog({title: t('title'), body, className: 'cl-share-dialog',
      actions: [{label: t('cancel'), kind: 'quiet'}]});
    view.share = dialog;
    view.invalidateShare = () => {
      if (pending && !pending.destination.matches(decks.key(view.seat))) pending.stale = true;
    };
    dialog.closed.then(() => {
      if (st !== view || view.share !== dialog) return;
      view.share = null;
      view.invalidateShare = null;
      update();
    });
    const active = () => st === view && body.isConnected && !dialog.closing && dialog.element.open;
    q('[data-export]').onclick = () => selectMode(false);
    q('[data-import]').onclick = () => selectMode(true);
    q('[data-copy-code]').onclick = async () => {
      const attempt = ++copyAttempt;
      let copied = false;
      try { await navigator.clipboard.writeText(output.value); copied = true; } catch {}
      if (!active() || attempt !== copyAttempt) return;
      feedback.textContent = t(copied ? 'copied' : 'manual');
      if (!copied) { output.focus(); output.select(); }
    };
    input.oninput = () => {
      pending = null;
      preview.hidden = true;
      feedback.textContent = '';
    };
    q('[data-preview-code]').onclick = () => showPreview();
    preview.onclick = event => {
      if (!active() || !pending || !event.target.closest('[data-replace-deck]')) return;
      const {seat, destination, list, stale} = pending;
      const outcome = !stale && seat === st.seat ? decks.replace(seat, destination, list) : 'stale';
      if (outcome === 'stale') showPreview(true);
      else if (outcome === 'save') feedback.textContent = t('save');
      else { pending = null; dialog.close(); CM.shell.toast(t('saved')); }
    };
    selectMode(false);
  }

  // Portrait and compact landscape (phones) use the collapsible bottom sheet.
  const isSheet = () => /\bis-(portrait|compact)\b/.test(document.documentElement.className);
  // Compact landscape: search is an icon button that expands over the chip row.
  function setSearch(open, focus) {
    const E = st.el;
    st.searchOpen = !!open;
    E.shell.classList.toggle('is-search-open', st.searchOpen);
    E.searchToggle.setAttribute('aria-expanded', String(st.searchOpen));
    if (focus) (st.searchOpen ? E.search : E.searchToggle).focus({preventScroll: true});
  }
  function setSheet(open) {
    const E = st.el;
    st.sheetOpen = !!open && isSheet();
    E.shell.classList.toggle('is-sheet-open', st.sheetOpen);
    E.handle.setAttribute('aria-expanded', String(st.sheetOpen));
    if (isSheet() && !st.sheetOpen) E.body.setAttribute('inert', ''); else E.body.removeAttribute('inert');
  }

  // Compact landscape: the Kind and piece rows open as a popover under the tools.
  function setKindbar(open) {
    const E = st.el;
    st.kindOpen = !!open;
    E.shell.classList.toggle('is-kind-open', st.kindOpen);
    E.kindToggle.setAttribute('aria-expanded', String(st.kindOpen));
  }
  function onClick(e) {
    const T = e.target.closest.bind(e.target);
    if (st.kindOpen && !T('[data-kindbar], [data-kind-toggle]')) setKindbar(false);
    let b;
    if ((b = T('[data-add]'))) {
      if (st.suppressClick) { st.suppressClick = false; return; }
      add(b.dataset.add);
    } else if ((b = T('[data-info]'))) inspect(b.dataset.info, b);
    else if ((b = T('[data-remove]'))) CM.decks.remove(st.seat, b.dataset.remove);
    else if ((b = T('[data-filter]'))) { st.filter = Number(b.dataset.filter); applyFilterSoftly(); }
    else if ((b = T('[data-kind]'))) { st.kind = b.dataset.kind; if (st.kind !== MOVEMENT) st.piece = ''; applyFilterSoftly(); if (st.kind !== MOVEMENT) setKindbar(false); }
    else if ((b = T('[data-piece]'))) { st.piece = b.dataset.piece; applyFilterSoftly(); }
    else if (T('[data-kind-toggle]')) setKindbar(!st.kindOpen);
    else if ((b = T('[data-seat]'))) { if (b.dataset.seat !== st.seat) { st.seat = b.dataset.seat; for (const t of st.tiles.values()) t.told = ''; update(); } }
    else if (T('[data-back]')) { if (st.back === 'online') CM.shell.go('online', {mode: 'lobby'}); else CM.shell.go(st.back === 'setup' ? 'setup' : 'title'); }
    else if (T('[data-setup]')) CM.shell.go('setup');
    else if (T('[data-reset]')) confirmReset();
    else if (T('[data-random-deck]')) confirmRandomDeck();
    else if ((b = T('[data-share-deck]'))) shareDeck(b);
    else if (T('[data-search-toggle]')) setSearch(!st.searchOpen, true);
    else if (T('[data-handle]')) setSheet(!st.sheetOpen);
    else if (T('[data-scrim]')) setSheet(false);
  }
  function onKey(e) {
    if (e.key === ESCAPE && st.kindOpen && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      setKindbar(false);
      st.el.kindToggle.focus({preventScroll: true});
      return;
    }
    if (e.key === ESCAPE && st.sheetOpen && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      setSheet(false);
      st.el.handle.focus({preventScroll: true});
    }
  }
  // Long-press on touch inspects (and the click that follows is swallowed).
  function onPointerDown(e) {
    if (e.pointerType === 'mouse') return;
    const hit = e.target.closest('[data-add]');
    if (!hit) return;
    cancelPress();
    st.press = {x: e.clientX, y: e.clientY, id: hit.dataset.add, hit,
      timer: later(() => { st.press = null; st.suppressClick = true; later(() => { if (st) st.suppressClick = false; }, 800); inspect(hit.dataset.add); }, LONG_PRESS)};
    hit.closest('.cl-tile').classList.add('is-pressing');
  }
  function onPointerMove(e) {
    if (st.press && Math.hypot(e.clientX - st.press.x, e.clientY - st.press.y) > 8) cancelPress();
  }
  function cancelPress() {
    if (!st || !st.press) return;
    clearTimeout(st.press.timer); st.timers.delete(st.press.timer);
    st.press.hit.closest('.cl-tile').classList.remove('is-pressing');
    st.press = null;
  }
  function endPress() {
    for (const t of st.el.grid.querySelectorAll('.is-pressing')) t.classList.remove('is-pressing');
    cancelPress();
  }

  CM.screens.collection = {
    mount(root, params) {
      const p = params || {};
      st = {root, seat: !p.solo && SEATS.includes(p.seat) ? p.seat : 'White', solo: !!p.solo, back: p.back === 'setup' || p.back === 'online' ? p.back : 'title',
        filter: -1, kind: '', piece: '', kindOpen: false, query: '', tiles: new Map(), rows: new Map(), offs: [], timers: new Set(), sheetOpen: false, press: null, flying: false};
      build(root);
      if (st.solo) root.querySelector('.cl-seats').remove();
      update();
      setSheet(false);
      root.querySelectorAll('.cl-seats, .cl-chips').forEach(g => st.offs.push(CM.motion.glide(g)));
      const E = st.el, on = (el, type, fn, opt) => { el.addEventListener(type, fn, opt); st.offs.push(() => el.removeEventListener(type, fn, opt)); };
      on(E.shell, 'click', onClick);
      on(document, 'keydown', onKey);
      on(E.grid, 'pointerdown', onPointerDown);
      on(E.grid, 'pointermove', onPointerMove);
      on(E.grid, 'pointerup', endPress);
      on(E.grid, 'pointercancel', endPress);
      on(E.grid, 'contextmenu', e => { if (e.target.closest('[data-add]')) e.preventDefault(); });
      on(E.search, 'input', () => { st.query = E.search.value; applyFilter(); });
      on(E.search, 'keydown', e => {
        if (e.key !== ESCAPE) return;
        if (E.search.value) { e.stopPropagation(); E.search.value = ''; st.query = ''; applyFilter(); }
        else if (st.searchOpen) { e.stopPropagation(); setSearch(false, true); }
      });
      on(E.search, 'blur', e => { if (st && st.searchOpen && !E.search.value && e.relatedTarget !== E.searchToggle) setSearch(false); });
      st.offs.push(CM.bus.on('deck', d => { if (!d || d.seat === st.seat) update(); }));
      st.offs.push(CM.bus.on('settings', update));
      st.offs.push(CM.bus.on('viewport', () => setSheet(st.sheetOpen)));
    },
    unmount() {
      if (!st) return;
      if (st.share) st.share.close();
      st.offs.forEach(f => f());
      st.timers.forEach(clearTimeout);
      for (const g of st.root.querySelectorAll('.cl-ghost')) g.remove();
      st = null;
    }
  };
})();
