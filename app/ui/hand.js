'use strict';
// CM.hand.mount(container) -> {unmount()}: the active seat's hand as a Hearthstone-style fan.
// CM.inspect(id, {actions:[{label, kind, onClick}], extra, onClose}) -> dialog handle: the card with its
// "How it plays" help (CM.cardHelp.panel), or a large card alone when card-help.js is not loaded.
//
// Structure (built once per card, never re-rendered while shown):
//   .hand > .hand__scrim (spread backdrop) + .hand__more ("+N", compact) + .hand__fan > button.hand__slot xn
//   .hand__slot (stationary hit area; slots tile the fan) > .hand__lift (CSS pose: rest / armed / hover)
//     > .hand__anim (WAAPI: rise, drop, fly) > .hand__flip (rotateY on reveal) > .hand__face (CM.card)
// Layouts (root data-layout): 'fan' (wide, portrait: arc along the bottom), 'ladder' (compact landscape:
// up to 4 cards cascading down the tall side slot, names readable, the rest tucked behind "+N"),
// 'spread' (compact: every card side by side over the table; the table is inert meanwhile).
// Pointer devices: hovering a slot lifts its visual; click / Enter / Space arms via CM.session.arm(i);
// locked cards open CM.inspect with the reason. Touch: tap inspects (Select / Back); in compact landscape
// the first tap spreads the hand; tapping outside or Escape collapses it.
// Bus: start -> reset; reveal -> rebuild for detail.seat, rise in + flip detail.newest on the first
// `cover {covered:false}` (at once when nothing covers); arm/select -> classes; move with detail.card -> the
// card flies to CM.table.boardRect() centre, the others close the gap; handoff -> every face becomes
// CM.cardBack() synchronously, then the cards drop and are removed; duel with another seat choosing ->
// faces become backs; duel/promote/over close the spread.
(function () {
  const ENTER = 'cubic-bezier(0.05,0.7,0.1,1)', EXIT = 'cubic-bezier(0.3,0,0.8,0.15)', IN_PLACE = 'cubic-bezier(0.2,0,0,1)';
  const RATIO = 1.4, PEEK = 0.55, LADDER_MAX = 4;
  const reduced = () => !!(CM.motion && CM.motion.reduced());

  // Why a card in hand cannot be played right now ('' when it can).
  function lockReason(id) {
    // The shown hand is the own seat online, the seat to move in Pass & Play.
    const seat = CM.match.seat || CM.session.activeSeat();
    if (!cards[id] || CM.session.playable(id, seat)) return '';
    const s = CM.match.s, why = s ? locked(s, id) : '';
    if (id === 'found') return CM.t('hand.lock.found');
    if (why === 'loan') return CM.t('hand.lock.loan');
    if (why === 'twice') return CM.t('hand.lock.twice');
    // docs/design/chaos-activation.md: a woken world card waits only while its own world is in force.
    if (cards[id][0] === 5 && s && (s.woken || []).includes(id)) return CM.t('hand.lock.force', {worldCard: id});
    return CM.t('hand.lock.dormant', {no: worldNo(id)});
  }

  // Unhinged (docs/design/table-rules.md): what playing a law card does to the laws, for inspect.
  function lawNote(id) {
    const f = CM.match.s ? lawFate(CM.match.s, id) : null;
    if (!f) return '';
    if (!f.law) return CM.t('hand.law.once', {heldCard: f.held});
    if (f.held === id) return CM.t('hand.law.already');
    return f.replaces ? CM.t('hand.law.replaces', {replacedCard: f.replaces}) : CM.t('hand.law.becomes');
  }

  // ---------- inspect ----------
  let inspectBody = null;
  function inspect(id, options) {
    if (!Object.prototype.hasOwnProperty.call(cards, id)) return null;
    const o = options || {};
    // "How it plays" (docs/design/cards-v2.md section 4): the help panel keeps the .inspect class names, so the
    // privacy wipe below and the audits find the same parts. Its player stops when the dialog closes.
    if (CM.cardHelp) {
      const help = CM.cardHelp.panel(id, {extra: o.extra});
      const actions = o.actions && o.actions.length ? o.actions : [{label: CM.t('shell.close'), kind: 'primary'}];
      inspectBody = help.el;
      return CM.shell.dialog({title: CM.cardName(id), body: help.el, actions, className: 'cm-inspect', dismissible: true,
        onClose: () => { help.destroy(); if (inspectBody === help.el) inspectBody = null; if (o.onClose) o.onClose(); }});
    }
    const body = document.createElement('div');
    body.className = 'inspect';
    body.innerHTML = `<div class="inspect__card">${CM.card(id, {variant: 'full'})}</div>` +
      `<div class="inspect__info"><p class="inspect__name">${CM.esc(CM.cardName(id))}</p>` +
      `<p class="inspect__rarity rarity-${CM.rarity(cards[id][0])}"><span class="inspect__gem" aria-hidden="true"></span>${CM.esc(CM.rankName(cards[id][0]))}</p>` +
      `<p class="inspect__rule">${CM.esc(CM.cardText(id))}</p>` +
      (o.extra ? `<p class="inspect__extra">${CM.esc(o.extra)}</p>` : '') + '</div>';
    const actions = o.actions && o.actions.length ? o.actions : [{label: CM.t('shell.close'), kind: 'primary'}];
    inspectBody = body;
    // The title names the dialog for assistive tech; it is visually hidden (the card shows the name).
    return CM.shell.dialog({title: CM.cardName(id), body, actions, className: 'cm-inspect', dismissible: true,
      onClose: () => { if (inspectBody === body) inspectBody = null; if (o.onClose) o.onClose(); }});
  }

  // ---------- hand ----------
  function mount(container) {
    const M = CM.match;
    const root = document.createElement('div');
    root.className = 'hand';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', CM.t('hand.aria'));
    root.innerHTML = '<button type="button" class="hand__scrim" tabindex="-1"></button>' +
      '<button type="button" class="hand__more" hidden></button><div class="hand__fan"></div>';
    const [scrim, more, fan] = root.children;
    scrim.setAttribute('aria-label', CM.t('hand.scrim'));
    container.append(root);

    let seat = null, items = [], hover = -1, lastArmed = -1, spread = false, hidden = false;
    let lastPointer = '', fly = null, ownDialog = null, geo = {cw: 150, ch: 210, layout: 'fan', shown: 0};
    let covered = false, pending = null, inertList = [];
    const timers = new Set();
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
    const active = () => CM.session.activeSeat();
    // Online the hand is always the own seat's; Pass & Play follows the active seat.
    const mine = () => M.seat || active();
    const interactive = () => M.phase === 'play' && !!seat && seat === active() && !hidden;
    const compact = () => document.documentElement.classList.contains('is-compact');

    function makeItem(id) {
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = 'hand__slot';
      slot.innerHTML = '<span class="hand__lift"><span class="hand__anim"><span class="hand__flip"><span class="hand__face"></span></span>' +
        '<span class="hand__glint" aria-hidden="true"></span><span class="hand__seal" aria-hidden="true"></span></span></span>';
      const lift = slot.firstChild, anim = lift.firstChild, flip = anim.firstChild, face = flip.firstChild;
      face.innerHTML = CM.card(id, {variant: 'full'});
      const item = {id, slot, lift, anim, flip, face, glint: anim.children[1], back: null};
      const index = () => items.indexOf(item);
      slot.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' || e.pointerType === 'pen') setHover(index()); });
      slot.addEventListener('pointerleave', e => { if (hover === index() && (e.pointerType === 'mouse' || e.pointerType === 'pen')) setHover(-1); });
      slot.addEventListener('pointerdown', e => { lastPointer = e.pointerType; });
      slot.addEventListener('click', e => activate(index(), e.pointerType || lastPointer));
      slot.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        const dir = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
        const next = items[index() + dir];
        if (next && !next.slot.classList.contains('is-tucked')) { e.preventDefault(); next.slot.focus(); }
      });
      return item;
    }

    function setHover(i) {
      if (i === hover) return;
      const prev = items[hover];
      if (prev) {
        // The card leaving hover stays above its neighbours (below the new one) until it has settled,
        // so it shrinks back into the fan instead of dropping behind it mid-motion.
        prev.slot.classList.remove('is-hover');
        prev.slot.classList.add('is-settling');
        clearTimeout(prev.settle);
        prev.settle = later(() => prev.slot.classList.remove('is-settling'), 260);
      }
      hover = i >= 0 && items[i] && interactive() ? i : -1;
      if (hover >= 0) { items[hover].slot.classList.remove('is-settling'); items[hover].slot.classList.add('is-hover'); }
      root.dataset.hover = hover;
    }

    function activate(i, pointer) {
      lastPointer = '';
      const item = items[i];
      if (!item || M.phase === 'handoff' || !seat || hidden) return;
      const reason = lockReason(item.id);
      if (pointer === 'touch') {
        if (compact() && !spread && interactive()) { setSpread(true); return; }
        setHover(-1);
        const armedNow = i === M.held;
        const actions = interactive() && !reason
          ? [{label: CM.t('hand.back'), kind: 'quiet'}, {label: CM.t(armedNow ? 'hand.deselect' : 'hand.select'), kind: 'primary', onClick: () => {
            const at = items.indexOf(item);
            if (at >= 0) CM.session.arm(armedNow ? -1 : at);
            if (spread) setSpread(false);
          }}]
          : [{label: CM.t('hand.back'), kind: 'primary'}];
        const extra = reason || [lawNote(item.id), armedNow ? CM.t('hand.armed') : ''].filter(Boolean).join(CM.t('hand.extra.join'));
        ownDialog = inspect(item.id, {extra, actions, onClose: () => { ownDialog = null; }});
        return;
      }
      if (!interactive()) return;
      if (reason) {
        setHover(-1); // the card goes back down while inspect is open
        ownDialog = inspect(item.id, {extra: reason, actions: [{label: CM.t('hand.back'), kind: 'primary'}], onClose: () => { ownDialog = null; }});
        return;
      }
      CM.session.arm(i);
    }

    // ---------- geometry ----------
    function restWidth() { return parseFloat(getComputedStyle(root).getPropertyValue('--hand-cw')) || 150; }
    function setSlot(it, left, top, width, height, z) {
      const s = it.slot.style;
      s.left = `${left}px`; s.top = `${top}px`; s.width = `${width}px`; s.height = `${height}px`; s.zIndex = String(z); // i18n-ok: CSS length, not text
    }
    function setPose(it, restTop, rot, tyHover, tyArmed, dxHover) {
      const l = it.lift.style;
      l.setProperty('--dx-hover', `${Math.round(dxHover || 0)}px`); // i18n-ok: CSS length, not text
      l.setProperty('--rest-top', `${restTop}px`); // i18n-ok: CSS length, not text
      l.setProperty('--rest-rot', `${rot.toFixed(2)}deg`); // i18n-ok: CSS length, not text
      l.setProperty('--ty-hover', `${tyHover}px`); // i18n-ok: CSS length, not text
      l.setProperty('--ty-armed', `${tyArmed}px`); // i18n-ok: CSS length, not text
    }
    // Hover scale: at least 1.5x, and enough for 13 px rule text (rule is 10.5/160 of the card width).
    // Viewports under 800 px tall lift to ~1.3x so the own clock stays visible.
    const hoverScale = cw => Math.max(innerHeight < 800 ? 1.3 : 1.5, 13 / (10.5 * cw / 160));
    function vars(cw, ch, s, ext, push, armedExt) {
      root.style.setProperty('--hand-s-hover', String(+s.toFixed(3)));
      root.style.setProperty('--hand-ext-hover', `${Math.max(0, Math.round(ext))}px`); // i18n-ok: CSS length, not text
      root.style.setProperty('--hand-ext-armed', `${Math.round(armedExt == null ? ch * 0.3 : armedExt)}px`); // i18n-ok: CSS length, not text
      root.style.setProperty('--hand-push', `${Math.round(push)}px`); // i18n-ok: CSS length, not text
      fan.style.setProperty('--card-w', `${cw}px`); // i18n-ok: CSS length, not text
    }

    function layout() {
      const n = items.length;
      const kind = spread ? 'spread' : compact() ? 'ladder' : 'fan';
      root.dataset.layout = kind;
      if (kind === 'spread') return layoutSpread(n);
      if (kind === 'ladder') return layoutLadder(n);
      return layoutFan(n);
    }
    function layoutFan(n) {
      const cw = restWidth(), ch = cw * RATIO;
      root.classList.toggle('is-unsized', root.clientWidth < cw * 1.5);
      root.classList.toggle('is-small', cw < 120);
      const W = root.clientWidth, H = root.clientHeight, pad = cw * 0.3;
      // The fan spans about the board's width (never more than the slot allows).
      const board = CM.table && typeof CM.table.boardRect === 'function' ? CM.table.boardRect() : null;
      const avail = Math.max(cw, Math.min(W - 2 * pad, board && board.width ? Math.max(board.width, cw * 2.5) : Infinity));
      const step = n > 1 ? Math.max(6, Math.min(cw * 0.6, (avail - cw) / (n - 1))) : 0;
      const x0 = (W - (cw + (n - 1) * step)) / 2;
      const rotStep = n > 1 ? Math.min(4, 16 / ((n - 1) / 2)) : 0;
      const peek = ch * PEEK, slotTop = Math.max(0, H - peek - 2), s = hoverScale(cw);
      const rr = root.getBoundingClientRect();
      // The hit area above a lifted or armed card stops at the board's bottom edge, so a square behind the
      // raised card still takes the click (playtest 2: clicking d8 above an armed card disarmed it).
      const reach = board && board.height ? Math.max(0, rr.top + slotTop - board.bottom) : Infinity;
      vars(cw, ch, s, Math.min(ch * s - peek + 10, reach), cw * 0.25, Math.min(ch * 0.3, reach));
      geo = {cw, ch, layout: 'fan', shown: n};
      // The lifted card never covers the own clock: overlapping cards slide left of it (right if no room).
      const clock = document.querySelector('.bar--bottom .bar__clock');
      const cr = clock ? clock.getBoundingClientRect() : null;
      items.forEach((it, i) => {
        const k = i - (n - 1) / 2;
        const drop = Math.min(ch * 0.3, 6 * (cw / 150) * k * k);
        const cardTop = H - peek + drop, left = x0 + i * step;
        let dx = 0;
        if (cr && cr.width && cr.height) {
          const cx = rr.left + left + cw / 2, half = cw * s / 2 + 8, bottom = rr.top + H - 4, top = bottom - ch * s;
          if (top < cr.bottom && bottom > cr.top && cx - half < cr.right && cx + half > cr.left) {
            dx = (cr.left - half) - cx;
            if (cx + dx - half + 8 < 4) dx = (cr.right + half) - cx;
          }
        }
        it.slot.classList.remove('is-tucked');
        it.slot.tabIndex = 0;
        setSlot(it, left, slotTop, i === n - 1 ? cw : step, H - slotTop, i + 1);
        setPose(it, cardTop - slotTop, k * rotStep, (H - 4) - (cardTop + ch), -ch * 0.3, dx);
      });
      more.hidden = true;
    }
    // Compact landscape: the side slot is tall and narrow, so cards cascade downward and each name row shows.
    function layoutLadder(n) {
      const W = root.clientWidth, H = root.clientHeight;
      const shown = Math.min(n, LADDER_MAX), rows = Math.max(1, shown);
      const gapK = 0.3; // each card shows its band and name row (30% of its height) above the next
      const cw = Math.max(72, Math.floor(Math.min(124, W - 24, (H - 4) / (RATIO * (1 + gapK * (rows - 1))))));
      const ch = cw * RATIO, dy = ch * gapK;
      root.classList.remove('is-unsized');
      root.classList.toggle('is-small', true);
      const total = ch + dy * (rows - 1), y0 = Math.max(0, H - total), x0 = (W - cw) / 2;
      const s = hoverScale(cw);
      vars(cw, ch, s, 0, 0, 0); // strips stack vertically: no hit extension over the neighbour above
      geo = {cw, ch, layout: 'ladder', shown};
      items.forEach((it, i) => {
        const r = Math.min(i, shown - 1), tucked = i >= shown;
        const top = y0 + r * dy, last = r === shown - 1;
        it.slot.classList.toggle('is-tucked', tucked);
        it.slot.tabIndex = tucked ? -1 : 0;
        setSlot(it, x0, top, cw, tucked ? 0 : last ? ch : dy, tucked ? 0 : i + 1);
        // Lifted: scaled about its bottom centre, bottom kept at the slot's bottom edge.
        setPose(it, 0, (r - (shown - 1) / 2) * 1.5, (H - 2) - (top + ch), -dy * 0.5);
      });
      more.hidden = n <= shown;
      if (!more.hidden) {
        more.textContent = `+${n - shown}`;
        more.setAttribute('aria-label', CM.t('hand.show.all', {n}));
        more.style.left = `${x0 + cw - 18}px`; // i18n-ok: CSS length, not text
        more.style.top = `${y0 + (shown - 1) * dy - 14}px`; // i18n-ok: CSS length, not text
      }
    }
    // Spread: every card side by side (6 px gaps, no overlap), at most five per row; rule text 12 px (CSS).
    function layoutSpread(n) {
      const W = innerWidth, H = innerHeight, gap = 6;
      const rows = Math.max(1, Math.ceil(n / 5)), per = Math.ceil(n / rows);
      const cw = Math.floor(Math.min(150, (W - 24 - gap * (per - 1)) / per, (H - 20 - 10 * (rows - 1)) / rows / RATIO));
      const ch = cw * RATIO;
      root.classList.toggle('is-small', cw < 120);
      vars(cw, ch, 1.06, 0, 0, 0);
      geo = {cw, ch, layout: 'spread', shown: n};
      const y0 = (H - (rows * ch + (rows - 1) * 10)) / 2;
      items.forEach((it, i) => {
        const r = Math.floor(i / per), c = i % per, inRow = Math.min(per, n - r * per);
        const x0 = (W - (inRow * cw + (inRow - 1) * gap)) / 2;
        it.slot.classList.remove('is-tucked');
        it.slot.tabIndex = 0;
        setSlot(it, x0 + c * (cw + gap), y0 + r * (ch + 10), cw, ch, i + 1);
        setPose(it, 0, 0, -ch * 0.04, -ch * 0.08);
      });
      more.hidden = true;
    }

    // Measure the visuals, run mutate, animate each visual from its old box (FLIP), CSS transitions off.
    function reflow(mutate, duration) {
      const lifts = items.map(it => it.lift);
      root.classList.add('is-reflow');
      const done = CM.motion.flip(lifts, mutate, {duration: duration || 320, easing: IN_PLACE});
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('is-reflow')));
      return done;
    }

    function paint() {
      const live = interactive();
      if (live) lastArmed = M.held;
      root.classList.toggle('is-idle', !live);
      items.forEach((it, i) => {
        if (hidden) return;
        const rank = cards[it.id][0], name = CM.cardName(it.id);
        const locked = !!lockReason(it.id), armed = live && i === M.held;
        // Chaos cards sleep until the die wakes them; Banners, Treaty and Lost and Found only wait.
        // A dormant world card's seal shows its number as a die face; a woken one waiting on its own world reads Waiting.
        const woken = rank === 5 && !!CM.match.s && (CM.match.s.woken || []).includes(it.id);
        const seal = rank === 5 && !woken ? 'dormant' : 'waiting', sealHtml = seal === 'dormant' ? CM.t('hand.seal.dormant') + CM.worldDie(worldNo(it.id)) : CM.t('hand.seal.waiting');
        const sealEl = it.anim.lastChild;
        if (sealEl.dataset.seal !== seal) { sealEl.dataset.seal = seal; sealEl.innerHTML = sealHtml; }
        it.slot.classList.toggle('is-locked', locked);
        it.slot.classList.toggle('is-armed', armed);
        it.slot.setAttribute('aria-pressed', String(armed));
        it.slot.setAttribute('aria-label', CM.t(locked ? (seal === 'dormant' ? 'hand.card.dormant' : 'hand.card.waiting') : armed ? 'hand.card.armed' : 'hand.card', {name, rank: CM.rankName(rank)}));
      });
      if (!live) setHover(-1);
      root.setAttribute('aria-label', items.length ? CM.t('hand.aria.count', {n: items.length}) : CM.t('hand.aria'));
    }

    function removeItems(list) {
      for (const it of list) {
        for (const a of it.anim.getAnimations()) a.cancel();
        it.slot.remove();
      }
    }
    function removeFly() { if (fly) { fly.remove(); fly = null; } }
    function rebuild(seatName, options) {
      const o = options || {};
      removeItems(items);
      items = []; hover = -1; lastArmed = -1; hidden = false; pending = null;
      root.classList.remove('is-waiting', 'is-hidden');
      root.dataset.hover = -1;
      seat = seatName || null;
      const hand = seat ? M.hands[seat] || [] : [];
      items = hand.map(makeItem);
      fan.append(...items.map(it => it.slot));
      layout(); paint();
      if (!o.animate || !items.length) return;
      if (!covered) { riseIn(o.newest); return; }
      // Something opaque covers the table: wait for it to clear, then rise in where the player can see it.
      pending = {newest: o.newest};
      root.classList.add('is-waiting');
      later(() => startPending(), 3000); // never stay hidden if the uncover signal is lost
    }
    function startPending() {
      if (!pending) return;
      const p = pending;
      pending = null;
      root.classList.remove('is-waiting');
      riseIn(p.newest);
    }
    // If the hand data changed without an event we animate (tests, direct edits), rebuild quietly.
    function reconcile() {
      if (!interactive()) return false;
      const want = M.hands[seat] || [];
      if (want.length === items.length && want.every((id, i) => items[i].id === id)) return false;
      rebuild(seat);
      return true;
    }

    function riseIn(newest) {
      const quiet = reduced(), {ch} = geo;
      items.forEach((it, i) => {
        if (quiet) it.anim.animate([{opacity: 0}, {opacity: 1}], {duration: 150, fill: 'backwards'});
        else it.anim.animate([{transform: `translateY(${ch * 0.9}px)`, opacity: 0}, {transform: 'none', opacity: 1}],
          {duration: 320, delay: i * 30, easing: ENTER, fill: 'backwards'});
      });
      if (!newest) return;
      let i = items.length - 1;
      if (!items[i] || items[i].id !== newest) i = items.map(it => it.id).lastIndexOf(newest);
      const it = items[i];
      if (!it) return;
      // The face-down side is a real card back without the .cm-card class, so face counts stay exact.
      const back = document.createElement('span');
      back.className = 'hand__back';
      back.innerHTML = CM.cardBack().replace('cm-card cm-card--back', 'cm-card--back hand__backcard');
      it.flip.append(back);
      it.back = back;
      const drop = () => { if (it.back === back) { back.remove(); it.back = null; } };
      if (quiet) {
        back.animate([{opacity: 1}, {opacity: 0}], {duration: 150, delay: 150, fill: 'both'}).finished.then(drop, drop);
        return;
      }
      const start = Math.min(i, 6) * 30 + 320;
      it.flip.animate([{transform: 'perspective(900px) rotateY(180deg)'}, {transform: 'perspective(900px) rotateY(0deg)'}],
        {duration: 400, delay: start, easing: IN_PLACE, fill: 'backwards'}).finished.then(drop, drop);
      it.glint.animate([{opacity: 0, transform: 'translateX(-70%)'}, {opacity: 1, offset: 0.4}, {opacity: 0, transform: 'translateX(70%)'}],
        {duration: 520, delay: start + 260, easing: 'ease-out', fill: 'backwards'});
    }

    // Privacy: every face becomes a back synchronously; any open hand inspect loses its face too.
    function faceDown() {
      if (inspectBody) {
        const card = inspectBody.querySelector('.inspect__card');
        if (card) card.innerHTML = CM.cardBack();
        for (const el of inspectBody.querySelectorAll('.inspect__info')) el.remove();
        const title = document.querySelector('#dialog #dialog-title');
        if (title && title.closest('#dialog').contains(inspectBody)) title.textContent = '';
      }
      if (ownDialog) { ownDialog.close(); ownDialog = null; }
      for (const it of items) {
        for (const a of it.flip.getAnimations()) a.cancel();
        if (it.back) { it.back.remove(); it.back = null; }
        it.face.innerHTML = CM.cardBack();
        it.slot.className = 'hand__slot' + (it.slot.classList.contains('is-tucked') ? ' is-tucked' : '');
        it.slot.setAttribute('aria-label', CM.t('hand.hidden'));
        it.slot.removeAttribute('aria-pressed');
        it.slot.disabled = true;
      }
      hidden = true;
      root.classList.add('is-hidden');
      setHover(-1);
    }
    // Online the hand always shows the own seat. After the own move the server's new draw arrives with the view,
    // but 'reveal' fires only when this seat is active again; show the draw as soon as the move has settled.
    const sameHand = () => { const want = M.hands[M.seat] || []; return seat === M.seat && want.length === items.length && want.every((id, i) => items[i].id === id); };
    function syncOnline(tries) {
      if (!M.seat || M.phase === 'idle' || M.phase === 'over') return;
      if (M.phase !== 'play') { if (tries < 40) later(() => syncOnline(tries + 1), 150); return; }
      if (active() === M.seat || hidden || sameHand()) return; // an active seat gets 'reveal'
      const want = M.hands[M.seat] || [];
      rebuild(M.seat, {animate: true, newest: want[want.length - 1]});
    }
    function dropAll() {
      // The flying card is public (it was just played): it finishes its own fade rather than vanishing.
      setSpread(false, true);
      faceDown();
      pending = null;
      root.classList.remove('is-waiting');
      const old = items;
      items = []; hover = -1; lastArmed = -1; seat = null;
      root.dataset.hover = -1;
      const quiet = reduced(), {ch} = geo;
      for (const it of old) {
        for (const a of it.anim.getAnimations()) a.cancel();
        it.anim.animate(quiet ? [{opacity: 1}, {opacity: 0}] : [{transform: 'none', opacity: 1}, {transform: `translateY(${ch * 0.6}px)`, opacity: 0}],
          {duration: quiet ? 120 : 180, easing: EXIT, fill: 'forwards'});
      }
      paint();
      more.hidden = true;
      if (old.length) later(() => removeItems(old), 200);
    }

    function focusBoard(to) {
      const sq = typeof to === 'number' ? document.querySelector(`#screen [data-sq="${to}"]`) : null;
      const target = sq || (() => {
        const b = CM.table && typeof CM.table.boardRect === 'function' ? CM.table.boardRect() : null;
        const el = b && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return el && el.closest('button, [tabindex]');
      })();
      if (target && typeof target.focus === 'function') target.focus({preventScroll: true});
    }

    function playCard(card, to) {
      let i = items[lastArmed] && items[lastArmed].id === card ? lastArmed : items.findIndex(it => it.id === card);
      lastArmed = -1;
      const it = items[i];
      if (!it) return;
      if (root.contains(document.activeElement)) focusBoard(to); // keyboard players keep a focus target
      if (hidden) it.face.innerHTML = CM.card(card, {variant: 'full'}); // the played card is public
      const {cw, ch} = geo;
      const r = it.face.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hovered = i === hover && !reduced();
      const s0 = hovered ? r.width / cw : r.width / cw > 1.02 ? r.width / cw : 1;
      const rot = hovered ? 0 : parseFloat(it.lift.style.getPropertyValue('--rest-rot')) || 0;
      setHover(-1);
      removeFly();
      fly = document.createElement('div');
      fly.className = 'hand-fly';
      fly.style.cssText = `--card-w:${cw}px;left:${cx - cw / 2}px;top:${cy - ch / 2}px;width:${cw}px;height:${ch}px`; // i18n-ok: CSS length, not text
      for (const a of it.anim.getAnimations()) a.cancel();
      fly.append(it.anim);
      document.body.append(fly);
      items.splice(i, 1);
      reflow(() => { it.slot.remove(); layout(); paint(); });
      const board = CM.table && typeof CM.table.boardRect === 'function' ? CM.table.boardRect() : null;
      const tx = board ? board.left + board.width / 2 : innerWidth / 2, ty = board ? board.top + board.height / 2 : innerHeight * 0.4;
      const dx = tx - cx, dy = ty - cy, end1 = `translate(${dx}px, ${dy}px) rotate(0deg) scale(1.3)`;
      const el = fly;
      const a = reduced()
        ? el.animate([{opacity: 1}, {opacity: 0}], {duration: 150, fill: 'forwards'})
        : el.animate([
          {transform: `translate(0px, 0px) rotate(${rot}deg) scale(${Math.min(s0, 2.4).toFixed(3)})`, opacity: 1, easing: ENTER},
          {transform: end1, opacity: 1, offset: 0.5},
          {transform: end1, opacity: 1, offset: 0.875, easing: EXIT},
          {transform: end1, opacity: 0}
        ], {duration: 400, fill: 'forwards'});
      const end = () => { if (fly === el) removeFly(); else el.remove(); };
      a.finished.then(end, end);
      later(end, 460);
    }

    // ---------- spread (compact) ----------
    function onKey(e) {
      if (!spread) return;
      const d = document.getElementById('dialog');
      if (d && d.open) return;
      if (e.key === 'Escape') { e.preventDefault(); setSpread(false); return; } // i18n-ok: key name
      if (e.key !== 'Tab' || !items.length) return; // i18n-ok: key name; keep focus among the spread cards
      const slots = items.map(it => it.slot), at = slots.indexOf(document.activeElement);
      if (at < 0 || (!e.shiftKey && at === slots.length - 1) || (e.shiftKey && at === 0)) {
        e.preventDefault();
        slots[e.shiftKey ? slots.length - 1 : 0].focus();
      }
    }
    function setInert(on) {
      for (const el of inertList) el.inert = false;
      inertList = [];
      if (!on) return;
      const stop = document.getElementById('screen');
      for (let el = root; el && el.parentElement && el !== stop; el = el.parentElement) {
        for (const sib of el.parentElement.children) if (sib !== el && !sib.inert) { sib.inert = true; inertList.push(sib); }
        if (el.parentElement === stop) break;
      }
    }
    function setSpread(on, instant) {
      on = !!on && items.length > 0;
      if (spread === on) return;
      const apply = () => { spread = on; root.classList.toggle('is-spread', on); layout(); };
      if (instant || reduced()) apply(); else reflow(apply, 320);
      setInert(on);
      if (on) document.addEventListener('keydown', onKey); else document.removeEventListener('keydown', onKey);
      if (on && items[0]) items[0].slot.focus({preventScroll: true});
      else if (!on && root.contains(document.activeElement) && document.activeElement.classList.contains('is-tucked')) more.focus({preventScroll: true});
    }
    scrim.addEventListener('click', () => setSpread(false));
    more.addEventListener('click', () => { if (interactive()) setSpread(true); });

    const relayout = () => { if (items.length) layout(); };
    // Lay out on the next frame, not inside the observer callback: layout() resizes the observed root,
    // which would otherwise raise "ResizeObserver loop completed with undelivered notifications".
    let roFrame = 0;
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (!roFrame) roFrame = requestAnimationFrame(() => { roFrame = 0; relayout(); }); }) : null;
    if (ro) ro.observe(root);
    // Every window resize re-lays out (next frame): a height-only resize can move the board without resizing
    // the hand root, and the fan's hit-area cap (layoutFan 'reach') follows the board's bottom edge.
    const onWindowResize = () => { if (spread) { layout(); return; } if (!roFrame) roFrame = requestAnimationFrame(() => { roFrame = 0; relayout(); }); };
    addEventListener('resize', onWindowResize);

    const on = (name, fn) => CM.bus.on(name, fn);
    const offs = [
      on('cover', d => { covered = !!(d && d.covered); if (!covered) startPending(); }),
      on('start', () => { removeFly(); setSpread(false, true); rebuild(mine(), {animate: true}); }),
      on('reveal', d => { setSpread(false, true); if (M.seat && !covered && !hidden && sameHand()) { paint(); return; } rebuild(d && d.seat ? d.seat : mine(), {animate: true, newest: d && d.newest}); }),
      on('arm', d => { if (!reconcile()) { if (d && typeof d.index === 'number') lastArmed = d.index; paint(); } }),
      on('select', () => { if (!reconcile()) paint(); }),
      on('move', d => { setSpread(false, true); if (d && d.card && seat && d.seat === seat) playCard(d.card, d.to); paint(); if (M.seat && d && d.seat === M.seat) later(() => syncOnline(0), 450); }),
      on('handoff', dropAll),
      on('promote', () => { setSpread(false, true); paint(); }),
      on('duel', d => {
        setSpread(false, true);
        if (d && d.seat && seat && d.seat !== seat && !hidden) faceDown(); // the other seat is choosing in private
        paint();
      }),
      on('over', () => { setSpread(false, true); paint(); }),
      on('quit', () => { removeFly(); setSpread(false, true); rebuild(null); }),
      on('viewport', () => { setSpread(false, true); relayout(); }),
      // Language switch (i18n.md section 2): redraw the faces of the hand on show; a hidden hand stays hidden.
      on('lang', () => { if (seat && !hidden) { setSpread(false, true); rebuild(seat); } })
    ];

    if (M.phase === 'play' || (M.seat && M.s && M.phase !== 'over')) rebuild(mine(), {animate: true});
    else rebuild(null);

    return {
      unmount() {
        offs.forEach(off => off());
        for (const t of timers) clearTimeout(t);
        timers.clear();
        if (ro) ro.disconnect();
        cancelAnimationFrame(roFrame); roFrame = 0;
        removeEventListener('resize', onWindowResize);
        document.removeEventListener('keydown', onKey);
        setInert(false);
        removeFly();
        removeItems(items);
        items = [];
        root.remove();
      }
    };
  }

  CM.hand = {mount};
  CM.inspect = inspect;
  CM.lawNote = lawNote;
})();
