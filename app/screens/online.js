'use strict';
// Online screen (B1): create a room, join with a code, and the lobby both players share.
// params {mode: 'create'|'join'|'lobby'}. Reached from setup (create/join) and from the title's
// "Return to room" (lobby, after CM.online.resume()). DOM is built once at mount; afterwards only
// text, attributes and `hidden` change. When the match starts (bus 'start' with online: true) the
// screen goes to the table. The room outlives this screen: Edit deck leaves for the collection and
// comes back with {mode: 'lobby'}; only Cancel / Leave end the room (CM.online.leave()).
// Exports CM.screens.online.copy(code, extra) -> user-facing text for a server error code, a network
// failure ('server') or a closed reason ('expired', 'abandoned', 'left', 'friend_left', 'gone'). `extra` is the
// retryAfter in seconds for 'rate_limited'. B3/B4 use it for in-match errors.
(function () {
  const SEATS = ['White', 'Black'];
  const COPY = {
    bad_request: 'That request was not understood. Try again.',
    protocol: 'This page is out of date — reload',
    bad_settings: 'Those match settings are not allowed online. Go back and check them.',
    bad_code: 'Codes use the letters A to Z except I and O',
    not_found: 'No open room has that code. Check it with your friend; empty rooms close after 15 minutes.',
    rate_limited: 'Too many tries.',
    bad_token: 'This seat is no longer yours. Leave the room and join again.',
    not_your_turn: 'It is not your turn.',
    illegal: 'That move is not allowed.',
    stale: 'The board changed first. Try again.',
    bad_deck: 'Your deck does not fit these rules. Edit it and try Ready again.',
    server: 'Cannot reach the server. Check your connection and try again.',
    outdated: 'A new version is out. Reload to play.',
    replaced: 'This seat was opened in another tab or window.',
    expired: 'The room expired. Create a new one.',
    abandoned: 'Your friend left, so the match ended.',
    left: 'You left the room.',
    friend_left: 'Your friend left the room.',
    gone: 'That room no longer exists.'
  };
  function copy(code, extra) {
    const base = COPY[code] || COPY.server;
    if (code === 'rate_limited') {
      const s = Math.ceil(Number(extra));
      return Number.isFinite(s) && s > 0 ? `${base} Wait ${s} ${s === 1 ? 'second' : 'seconds'} and try again.` : `${base} Wait a moment and try again.`;
    }
    return base;
  }
  const ARROW = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const piece = p => typeof chessman === 'function' ? chessman(p) : '';
  const cardsWord = n => n === 1 ? '1 card' : n + ' cards';
  const normalize = v => String(v == null ? '' : v).toUpperCase().replace(/[\s-]+/g, '');
  const validCode = c => /^[A-HJ-NP-Z]{4,6}$/.test(c);
  const clockLabel = f => formats[f] ? `${formats[f][0] / 60}+${formats[f][1]}` : '';

  let S = null; // per-mount state; null while unmounted

  function build(mode) {
    const el = document.createElement('div');
    el.className = 'online';
    el.innerHTML = '<div class="online__inner">' +
      '<header class="online__head">' +
        `<button type="button" class="btn btn--quiet btn--icon online__back" data-back aria-label="Back to setup">${ARROW}</button>` +
        '<h1 class="online__title" data-title></h1>' +
      '</header>' +
      '<div class="online__body">' +
        '<div class="online__main">' +
          // connecting / failure / closed
          '<section class="panel online__panel" data-panel="note" hidden>' +
            '<p class="online__note" data-note-text role="status"></p>' +
            '<div class="online__actions">' +
              '<button type="button" class="btn btn--quiet" data-retry hidden>Try again</button>' +
              '<button type="button" class="btn btn--primary" data-leave-note>Back to setup</button>' +
            '</div>' +
          '</section>' +
          // join form
          '<section class="panel online__panel" data-panel="join" hidden>' +
            '<form class="online__form" data-form novalidate>' +
              '<label class="online__label" for="online-code">Room code</label>' +
              '<input class="online__field" id="online-code" data-code type="text" maxlength="8" autocapitalize="characters" autocomplete="off" inputmode="text" spellcheck="false" autocorrect="off" aria-describedby="online-code-error">' +
              '<p class="online__error" id="online-code-error" data-code-error aria-live="polite"></p>' +
              '<div class="online__actions">' +
                '<button type="button" class="btn btn--quiet" data-cancel>Cancel</button>' +
                '<button type="submit" class="btn btn--primary" data-join>Join</button>' +
              '</div>' +
            '</form>' +
          '</section>' +
          // create: the code to share
          '<section class="panel online__panel online__share" data-panel="share" hidden>' +
            '<h2 class="online__label">Room code</h2>' +
            '<p class="online__code" data-share-code role="img"></p>' +
            '<p class="online__hint">Share this code with your friend</p>' +
            '<div class="online__actions">' +
              '<button type="button" class="btn btn--quiet" data-copy>Copy</button>' +
              '<button type="button" class="btn btn--quiet" data-newcode>New code</button>' +
              '<button type="button" class="btn btn--quiet" data-cancel>Cancel</button>' +
            '</div>' +
          '</section>' +
        '</div>' +
        // the lobby both seats share
        '<section class="online__lobby" data-panel="lobby" hidden>' +
          '<div class="panel online__panel online__rules">' +
            '<h2 class="online__label">Match</h2>' +
            '<div class="online__chips" data-summary></div>' +
            '<p class="online__expiry tabular" data-expiry></p>' +
          '</div>' +
          '<div class="online__deck">' +
            '<h2 class="online__label" id="online-deck-label">Your deck</h2>' +
            '<div class="deck-slot" data-slot aria-labelledby="online-deck-label">' +
              `<span class="deck-slot__pile" aria-hidden="true">${CM.cardBack()}${CM.cardBack()}</span>` +
              '<span class="deck-slot__info">' +
                '<span class="deck-slot__seat"><span class="deck-slot__piece" data-piece></span><span data-seat-name></span></span>' +
                '<span class="deck-slot__count tabular"><b data-count></b> / <span data-size></span></span>' +
                '<span class="deck-slot__status" data-status></span>' +
              '</span>' +
              '<button type="button" class="btn btn--quiet deck-slot__edit" data-edit aria-label="Edit deck">Edit deck</button>' +
            '</div>' +
          '</div>' +
          '<div class="online__foot">' +
            '<p class="online__status" data-status-line aria-live="polite"></p>' +
            '<p class="online__error" data-error aria-live="polite"></p>' +
            '<button type="button" class="btn btn--primary btn--large online__ready" data-ready>Ready</button>' +
            '<button type="button" class="btn btn--quiet online__leave" data-newcode-lobby hidden>New code</button>' +
            '<button type="button" class="btn btn--quiet online__leave" data-leave>Leave room</button>' +
          '</div>' +
        '</section>' +
      '</div></div>';
    return el;
  }

  const q = (s, sel) => s.el.querySelector(sel);
  function setText(node, text) { if (node.textContent !== text) node.textContent = text; }
  function setHidden(node, hidden) { if (node.hidden !== hidden) node.hidden = hidden; }

  // ---- derived state
  function room() { return CM.online.state(); }
  function mySeat(r) { return SEATS.includes(r.seat) ? r.seat : 'White'; }
  function lobbySeats(r) { return r.lobby && r.lobby.seats ? r.lobby.seats : {}; }

  function statusFor(r) {
    const seat = mySeat(r), other = seat === 'White' ? 'Black' : 'White', L = lobbySeats(r);
    if (r.state === 'connecting') return 'Connecting to the room';
    if (r.state === 'reconnecting') return 'Reconnecting';
    if (!r.lobby) return 'Connecting to the room';
    if (r.state === 'playing' || r.lobby.state === 'playing') return 'Starting';
    const me = L[seat] || {}, them = L[other] || {};
    if (me.ready && them.ready) return 'Starting';
    if (!them.taken) return 'Waiting for your friend';
    if (me.ready) return 'Waiting for your friend';
    if (them.ready) return 'Your friend is ready';
    return 'Friend joined — choosing a deck';
  }

  function summaryChips() {
    const v = CM.settings.values();
    const out = v.clock === 'move' ? [`Standard \u00b7 ${v.moveSec} s a move`, `${v.deckSize} cards`, CM.settings.presetName(v.preset)]
      : [`${v.format} ${clockLabel(v.format)}`, CM.settings.presetName(v.preset)];
    if (v.preset === 'House Rules') for (const id of v.worlds) out.push(cards[id] ? cards[id][1] : id);
    return out;
  }

  function countdown(r) {
    const at = r.lobby && r.lobby.expiresAt;
    if (!Number.isFinite(at) || r.state === 'playing') return '';
    const left = Math.max(0, Math.round((at - Date.now()) / 1000));
    return `Room closes in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }

  // ---- render: one function from (view, CM.online.state()) to the DOM
  function render() {
    if (!S) return;
    const r = room(), seat = mySeat(r);
    const inRoom = S.view === 'room';
    const L = lobbySeats(r), friendIn = !!(L[seat === 'White' ? 'Black' : 'White'] || {}).taken;
    const sharing = inRoom && S.created && !friendIn && !(r.lobby && r.lobby.state === 'playing');
    const joining = S.view === 'join';
    const note = S.view === 'making' || S.view === 'failed' || S.view === 'closed';
    const main = note || joining || sharing;
    setHidden(q(S, '.online__main'), !main);
    q(S, '.online__body').classList.toggle('is-solo', !main);
    setHidden(q(S, '[data-panel="note"]'), !note);
    setHidden(q(S, '[data-panel="join"]'), !joining);
    setHidden(q(S, '[data-panel="share"]'), !sharing);
    setHidden(q(S, '[data-panel="lobby"]'), !inRoom);
    setText(q(S, '[data-title]'), joining ? 'Join a room' : inRoom ? (S.created ? 'Your room' : 'Room') + (r.code ? ' ' + r.code : '') : S.created ? 'Your room' : 'Online');
    q(S, '[data-back]').setAttribute('aria-label', inRoom ? 'Leave room' : 'Back to setup');

    if (note) {
      setText(q(S, '[data-note-text]'), S.note);
      setHidden(q(S, '[data-retry]'), S.view !== 'failed' || !S.created);
      setHidden(q(S, '[data-leave-note]'), S.view === 'making');
    }
    if (joining) {
      setText(q(S, '[data-code-error]'), S.error);
      const input = q(S, '[data-code]');
      if (S.error) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      input.disabled = S.busy;
      q(S, '[data-join]').disabled = S.busy;
      setText(q(S, '[data-join]'), S.busy ? 'Joining' : 'Join');
    }
    if (sharing && r.code) {
      const code = q(S, '[data-share-code]');
      setText(code, r.code);
      code.setAttribute('aria-label', 'Room code: ' + r.code.split('').join(' '));
    }
    if (inRoom) {
      const chips = summaryChips(), box = q(S, '[data-summary]');
      if (box.dataset.sig !== chips.join('|')) {
        box.dataset.sig = chips.join('|');
        box.replaceChildren(...chips.map(t => { const c = document.createElement('span'); c.className = 'chip'; c.textContent = t; return c; }));
      }
      setText(q(S, '[data-expiry]'), countdown(r));
      const slot = q(S, '[data-slot]'), size = CM.decks.size(), n = CM.decks.get(seat).length, missing = size - n;
      const me = L[seat] || {}, ready = !!me.ready;
      const piecesHost = q(S, '[data-piece]');
      if (piecesHost.dataset.seat !== seat) { piecesHost.dataset.seat = seat; piecesHost.innerHTML = piece(seat === 'White' ? 'K' : 'k'); }
      slot.dataset.seat = seat;
      slot.classList.toggle('is-ready', missing <= 0);
      slot.classList.toggle('is-short', missing > 0);
      setText(q(S, '[data-seat-name]'), seat);
      setText(q(S, '[data-count]'), String(n));
      setText(q(S, '[data-size]'), String(size));
      setText(q(S, '[data-status]'), missing > 0 ? `Incomplete — ${cardsWord(missing)} short` : 'Ready');
      const edit = q(S, '[data-edit]');
      edit.disabled = ready; edit.setAttribute('aria-label', `Edit ${seat} deck`);
      const go = r.state === 'playing' || (r.lobby && r.lobby.state === 'playing');
      if (ready || go || r.error) S.pending = false;
      const rb = q(S, '[data-ready]');
      rb.disabled = ready || S.pending || missing > 0 || !r.lobby || r.state !== 'lobby' || go;
      rb.innerHTML = ready ? `${CHECK}<span>Ready</span>` : '<span>Ready</span>';
      rb.classList.toggle('is-done', ready);
      setText(q(S, '[data-status-line]'), statusFor(r));
      const err = r.error && r.error.code !== 'replaced' ? copy(r.error.code, r.error.retryAfter) : '';
      setText(q(S, '[data-error]'), err);
      setHidden(q(S, '[data-newcode-lobby]'), !(S.created && friendIn && !go));
      // The creator is ready from the moment the room exists, so until a friend joins there is nothing to
      // choose: the code panel (Copy, New code, Cancel) is the only set of actions.
      setHidden(q(S, '.online__deck'), sharing);
      setHidden(q(S, '[data-ready]'), sharing);
      setHidden(q(S, '[data-leave]'), sharing);
    }
  }

  // ---- actions
  async function doCreate() {
    S.view = 'making'; S.created = true; S.note = 'Creating your room'; S.cancelled = false; render();
    const res = await CM.online.create(CM.settings.values(), CM.decks.get('White'));
    if (res.ok && S && S.cancelled) { CM.online.leave(); return; }
    if (!S) { if (res.ok) CM.online.leave(); return; }
    if (res.ok) { S.view = 'room'; render(); const b = S.el.querySelector('[data-copy]'); if (b && !b.closest('[hidden]')) b.focus({preventScroll: true}); return; }
    S.view = 'failed'; S.note = copy(res.error.code, res.error.retryAfter); render();
  }
  async function doJoin() {
    if (S.busy) return;
    const input = q(S, '[data-code]'), code = normalize(input.value);
    if (!validCode(code)) { S.error = copy('bad_code'); render(); input.focus(); return; }
    S.busy = true; S.error = ''; render();
    const res = await CM.online.join(code);
    if (!S) { if (res.ok) CM.online.leave(); return; }
    S.busy = false;
    if (res.ok) { S.view = 'room'; S.created = false; S.error = ''; render(); const rb = q(S, '[data-ready]'); if (!rb.disabled) rb.focus({preventScroll: true}); return; }
    S.error = copy(res.error.code, res.error.retryAfter); render(); input.focus();
  }
  function leaveRoom() {
    if (S.view === 'making') S.cancelled = true;
    S.leaving = true;
    CM.online.leave();
    CM.shell.go('setup');
  }
  function askLeave() {
    const r = room(), seat = mySeat(r), L = lobbySeats(r);
    const friendIn = !!(L[seat === 'White' ? 'Black' : 'White'] || {}).taken;
    if (S.view !== 'room' || !friendIn) { leaveRoom(); return; }
    CM.shell.dialog({
      title: 'Leave this room?',
      body: '<p>Your friend will be told that you left, and the room closes.</p>',
      actions: [{label: 'Stay', kind: 'quiet', autofocus: true}, {label: 'Leave room', kind: 'danger', onClick: () => leaveRoom()}]
    });
  }
  async function newCode() {
    if (S.busy) return;
    S.busy = true;
    S.leaving = true;
    CM.online.leave();
    S.leaving = false;
    S.busy = false;
    await doCreate();
  }
  async function copyCode() {
    const code = room().code;
    if (!code) return;
    let ok = false;
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(code); ok = true; } } catch {}
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = code; ta.setAttribute('readonly', ''); ta.setAttribute('aria-hidden', 'true');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
      document.body.append(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch {}
      ta.remove();
      const b = S && q(S, '[data-copy]'); if (b) b.focus({preventScroll: true});
    }
    CM.shell.toast(ok ? 'Code copied' : 'Could not copy. Select the code and copy it by hand.');
  }

  function onNet(d) {
    if (!S) return;
    if (d.state === 'playing') { toTable(); return; }
    if (d.state === 'closed' && S.view === 'room' && !S.leaving) {
      if (d.reason === 'left') return;
      S.view = 'closed';
      S.note = d.error ? copy(d.error.code, d.error.retryAfter) : copy(d.reason || 'gone');
      render();
      return;
    }
    render();
  }
  function toTable() {
    if (S.went) return;
    S.went = true;
    CM.shell.go('table');
  }

  CM.screens.online = {
    copy,
    mount(root, params) {
      const mode = params && ['create', 'join', 'lobby'].includes(params.mode) ? params.mode : 'join';
      const el = build(mode);
      root.append(el);
      S = {el, view: 'note', created: false, note: '', error: '', busy: false, pending: false, cancelled: false, leaving: false, went: false, offs: [], timer: 0};
      const on = (node, type, fn) => { node.addEventListener(type, fn); S.offs.push(() => node.removeEventListener(type, fn)); };
      const cur = room();

      on(q(S, '[data-back]'), 'click', () => askLeave());
      el.querySelectorAll('[data-cancel]').forEach(b => on(b, 'click', () => leaveRoom()));
      on(q(S, '[data-leave-note]'), 'click', () => leaveRoom());
      on(q(S, '[data-leave]'), 'click', () => askLeave());
      on(q(S, '[data-retry]'), 'click', () => doCreate());
      on(q(S, '[data-copy]'), 'click', () => copyCode());
      on(q(S, '[data-newcode]'), 'click', () => newCode());
      on(q(S, '[data-newcode-lobby]'), 'click', () => newCode());
      on(q(S, '[data-form]'), 'submit', e => { e.preventDefault(); doJoin(); });
      const input = q(S, '[data-code]');
      on(input, 'input', () => {
        const v = input.value.toUpperCase().replace(/[^A-Z\s-]/g, '');
        if (v !== input.value) input.value = v;
        if (S.error) { S.error = ''; render(); }
      });
      on(q(S, '[data-edit]'), 'click', () => CM.shell.go('collection', {seat: mySeat(room()), back: 'online'}));
      on(q(S, '[data-ready]'), 'click', () => {
        const seat = mySeat(room());
        S.pending = true;
        if (!CM.online.ready(CM.decks.get(seat))) S.pending = false;
        render();
      });
      on(el, 'keydown', e => {
        if (e.key === 'Escape' && !document.getElementById('dialog').open) { e.preventDefault(); askLeave(); }
      });
      S.offs.push(CM.bus.on('net', onNet), CM.bus.on('settings', render), CM.bus.on('deck', render));
      S.offs.push(CM.bus.on('start', d => { if (d && d.online) toTable(); }));
      S.timer = setInterval(() => { if (S && S.view === 'room') setText(q(S, '[data-expiry]'), countdown(room())); }, 1000);

      if (cur.state === 'playing') { toTable(); return; }
      if (cur.state !== 'closed') { // a live room: coming back from the collection, or a resumed room
        S.view = 'room'; S.created = cur.seat === 'White'; render();
      } else if (mode === 'create') {
        doCreate();
      } else if (mode === 'join') {
        S.view = 'join'; render(); input.focus({preventScroll: true});
      } else {
        S.view = 'closed'; S.note = 'There is no room to return to.'; render();
      }
    },
    unmount() {
      if (!S) return;
      clearInterval(S.timer);
      S.offs.forEach(f => f());
      S = null;
    }
  };
})();
