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
  // Error copy: codes map to string-table keys; the text is looked up when shown, in the current language.
  const COPY = {
    bad_request: 'online.err.bad_request',
    protocol: 'online.err.protocol',
    bad_settings: 'online.err.bad_settings',
    bad_nickname: 'online.err.bad_nickname',
    bad_code: 'online.err.bad_code',
    not_found: 'online.err.not_found',
    bad_token: 'online.err.bad_token',
    not_your_turn: 'online.err.not_your_turn',
    illegal: 'online.err.illegal',
    stale: 'online.err.stale',
    bad_deck: 'online.err.bad_deck',
    server: 'online.err.server',
    outdated: 'online.err.outdated',
    replaced: 'online.err.replaced',
    expired: 'online.err.expired',
    abandoned: 'online.err.abandoned',
    left: 'online.err.left',
    friend_left: 'online.err.friend_left',
    gone: 'online.err.gone',
    watch_unavailable: 'online.watch.unavailable',
    no_waiting_rooms: 'online.random-join.none',
    no_public_matches: 'online.watch.none',
    public_match_ended: 'online.watch.ended'
  };
  function copy(code, extra) {
    if (code === 'rate_limited') {
      const s = Math.ceil(Number(extra));
      return Number.isFinite(s) && s > 0 ? CM.t('online.err.rate-limited', {n: s}) : CM.t('online.err.rate-limited.soon');
    }
    return CM.t(COPY[code] || COPY.server);
  }
  const ARROW = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const piece = p => typeof chessman === 'function' ? chessman(p) : '';
  const normalize = v => String(v == null ? '' : v).toUpperCase().replace(/[\s-]+/g, '');
  const validCode = c => /^[A-HJ-NP-Z]{4,6}$/.test(c);
  const clockLabel = f => formats[f] ? `${formats[f][0] / 60}+${formats[f][1]}` : '';

  let S = null; // per-mount state; null while unmounted

  function nicknameField(mode) {
    return '<label class="online__label" for="nickname-' + mode + '">' + CM.esc(CM.t('online.nickname')) + '</label>' +
      '<input class="online__field online__nickname" id="nickname-' + mode + '" data-nickname="' + mode +
      '" type="text" autocomplete="nickname" dir="auto" aria-describedby="nickname-error-' + mode + '">';
  }

  function build() {
    const el = document.createElement('div');
    el.className = 'online';
    el.innerHTML = '<div class="online__inner">' +
      '<header class="online__head">' +
        `<button type="button" class="btn btn--quiet btn--icon online__back" data-back aria-label="${CM.esc(CM.t('online.back'))}">${ARROW}</button>` +
        '<h1 class="online__title" data-title></h1>' +
      '</header>' +
      '<div class="online__body">' +
        '<div class="online__main">' +
          // connecting / failure / closed
          '<section class="panel online__panel" data-panel="note" hidden>' +
            '<p class="online__note" data-note-text role="status"></p>' +
            '<div class="online__actions">' +
              '<button type="button" class="btn btn--quiet" data-retry hidden>' + CM.esc(CM.t('online.retry')) + '</button>' +
              '<button type="button" class="btn btn--primary" data-leave-note>' + CM.esc(CM.t('online.back')) + '</button>' +
            '</div>' +
          '</section>' +
          '<section class="panel online__panel" data-panel="create" hidden>' +
            '<form class="online__form" data-create-form novalidate>' +
              nicknameField('create') +
              '<p class="online__error" id="nickname-error-create" data-create-error aria-live="polite"></p>' +
              '<div class="online__actions">' +
                '<button type="button" class="btn btn--quiet" data-cancel>' + CM.esc(CM.t('online.cancel')) + '</button>' +
                '<button type="submit" class="btn btn--primary" data-create>' + CM.esc(CM.t('setup.create')) + '</button>' +
              '</div>' +
            '</form>' +
          '</section>' +
          // join form
          '<section class="panel online__panel" data-panel="join" hidden>' +
            '<form class="online__form" data-form novalidate>' +
              '<label class="online__label" for="online-code">' + CM.esc(CM.t('online.room-code')) + '</label>' +
              '<input class="online__field" id="online-code" data-code type="text" maxlength="8" autocapitalize="characters" autocomplete="off" inputmode="text" spellcheck="false" autocorrect="off" aria-describedby="online-code-error">' +
              '<p class="online__error" id="online-code-error" data-code-error aria-live="polite"></p>' +
              nicknameField('join') +
              '<p class="online__note" id="random-join-name-note" hidden>' + CM.esc(CM.t('online.random-join.nickname')) + '</p>' +
              '<p class="online__error" id="nickname-error-join" data-join-error aria-live="polite"></p>' +
              '<div class="online__actions">' +
                '<button type="button" class="btn btn--quiet" data-cancel>' + CM.esc(CM.t('online.cancel')) + '</button>' +
                '<button type="submit" class="btn btn--primary" data-join>' + CM.esc(CM.t('online.join')) + '</button>' +
              '</div>' +
            '</form>' +
          '</section>' +
          // create: the code to share
          '<section class="panel online__panel online__share" data-panel="share" hidden>' +
            '<h2 class="online__label">' + CM.esc(CM.t('online.room-code')) + '</h2>' +
            '<p class="online__code" data-share-code role="img"></p>' +
            '<p class="online__hint">' + CM.esc(CM.t('online.share.hint')) + '</p>' +
            '<div class="online__actions">' +
              '<button type="button" class="btn btn--quiet" data-copy>' + CM.esc(CM.t('online.copy')) + '</button>' +
              '<button type="button" class="btn btn--quiet" data-newcode>' + CM.esc(CM.t('online.new-code')) + '</button>' +
              '<button type="button" class="btn btn--quiet" data-cancel>' + CM.esc(CM.t('online.cancel')) + '</button>' +
            '</div>' +
          '</section>' +
        '</div>' +
        // the lobby both seats share
        '<section class="online__lobby" data-panel="lobby" hidden>' +
          '<div class="online__deck">' +
            '<h2 class="online__label" id="online-deck-label">' + CM.esc(CM.t('online.your-deck')) + '</h2>' +
            '<div class="deck-slot" data-slot aria-labelledby="online-deck-label">' +
              `<span class="deck-slot__pile" aria-hidden="true">${CM.cardBack()}${CM.cardBack()}</span>` +
              '<span class="deck-slot__info">' +
                '<span class="deck-slot__seat"><span class="deck-slot__piece" data-piece></span><span data-seat-name></span></span>' +
                '<span class="deck-slot__count tabular"><b data-count></b> / <span data-size></span></span>' +
                '<span class="deck-slot__status" data-status></span>' +
              '</span>' +
              '<button type="button" class="btn btn--quiet deck-slot__edit" data-edit aria-label="' + CM.esc(CM.t('online.edit-deck')) + '">' + CM.esc(CM.t('online.edit-deck')) + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="online__foot">' +
            '<p class="online__status" data-status-line aria-live="polite"></p>' +
            '<p class="online__error" data-error aria-live="polite"></p>' +
            '<button type="button" class="btn btn--primary btn--large online__ready" data-ready>' + CM.esc(CM.t('online.ready')) + '</button>' +
            '<button type="button" class="btn btn--quiet online__leave" data-newcode-lobby hidden>' + CM.esc(CM.t('online.new-code')) + '</button>' +
            '<button type="button" class="btn btn--quiet online__leave" data-leave>' + CM.esc(CM.t('online.leave')) + '</button>' +
          '</div>' +
          '<div class="panel online__panel online__rules">' +
            '<h2 class="online__label">' + CM.esc(CM.t('online.match')) + '</h2>' +
            '<div class="online__chips" data-summary></div>' +
            '<ul class="online__players" data-players></ul>' +
            '<p class="online__expiry tabular" data-expiry></p>' +
          '</div>' +
          '<section class="panel online__panel" data-random-opponents hidden>' +
            '<button type="button" class="btn btn--quiet" data-allow-random aria-pressed="false" aria-describedby="random-opponents-note">' + CM.esc(CM.t('online.random-join.allow')) + '</button>' +
            '<p class="online__note" id="random-opponents-note">' + CM.esc(CM.t('online.random-join.allow-note')) + '</p>' +
          '</section>' +
          '<section class="panel online__panel" data-visibility hidden>' +
            `<h2 class="online__label" id="online-visibility-label">${CM.esc(CM.t('online.watch.visibility'))}</h2>` +
            '<div class="setup__seg setup__seg--kind online__visibility" role="group" aria-labelledby="online-visibility-label">' +
              `<button type="button" class="btn btn--quiet" data-watch-mode="off" aria-pressed="true"><span class="setup__seg-main">${CM.esc(CM.t('online.watch.off'))}</span></button>` +
              `<button type="button" class="btn btn--quiet" data-watch-mode="code" aria-pressed="false"><span class="setup__seg-main">${CM.esc(CM.t('online.watch.code'))}</span></button>` +
              `<button type="button" class="btn btn--quiet" data-watch-mode="public" aria-pressed="false"><span class="setup__seg-main">${CM.esc(CM.t('online.watch.public'))}</span></button>` +
            '</div>' +
            `<p class="online__hint">${CM.esc(CM.t('online.watch.hint'))}</p>` +
          '</section>' +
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
    if (r.state === 'connecting') return CM.t('online.status.connecting');
    if (r.state === 'reconnecting') return CM.t('online.status.reconnecting');
    if (!r.lobby) return CM.t('online.status.connecting');
    if (r.state === 'playing' || r.lobby.state === 'playing') return CM.t('online.status.starting');
    const me = L[seat] || {}, them = L[other] || {};
    if (me.ready && them.ready) return CM.t('online.status.starting');
    if (!them.taken) return CM.t('online.status.wait-friend');
    if (me.ready) return CM.t('online.status.wait-friend');
    if (them.ready) return CM.t('online.status.friend-ready');
    return CM.t('online.status.friend-joined');
  }

  function summaryChips() {
    const v = CM.settings.values();
    const out = v.clock === 'move' ? [CM.t('online.chip.standard', {sec: v.moveSec}), CM.t('online.cards', {n: v.deckSize}), CM.settings.presetName(v.preset)]
      : [CM.t('online.chip.classic', {format: CM.settings.formatName(v.format), clock: clockLabel(v.format)}), CM.settings.presetName(v.preset)];
    if (v.preset === 'Chaos') out.push(cards[v.world] ? CM.cardName(v.world) : CM.t('online.random-world')); // i18n-ok: preset id is data
    return out;
  }

  function countdown(r) {
    const at = r.lobby && r.lobby.expiresAt;
    if (!Number.isFinite(at) || r.state === 'playing') return '';
    const left = Math.max(0, Math.round((at - Date.now()) / 1000));
    return CM.t('online.expiry', {time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`});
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
    const creating = S.view === 'create';
    const main = note || creating || joining || sharing;
    setHidden(q(S, '.online__main'), !main);
    q(S, '.online__body').classList.toggle('is-solo', !main);
    setHidden(q(S, '[data-panel="note"]'), !note);
    setHidden(q(S, '[data-panel="join"]'), !joining);
    setHidden(q(S, '[data-panel="create"]'), !creating);
    if (creating) setText(q(S, '[data-create-error]'), S.nameError);
    setHidden(q(S, '[data-panel="share"]'), !sharing);
    setHidden(q(S, '[data-panel="lobby"]'), !inRoom);
    setText(q(S, '[data-title]'), S.random ? CM.t('online.watch.random') : S.randomJoin && !inRoom ? CM.t('online.random-join.title') : joining ? CM.t(S.watching ? 'online.watch.title' : 'online.title.join') : inRoom ? CM.t(S.created ? (r.code ? 'online.title.your-room-code' : 'online.title.your-room') : (r.code ? 'online.title.room-code' : 'online.title.room'), {code: r.code}) : CM.t(S.created ? 'online.title.your-room' : 'online.title.online'));
    q(S, '[data-back]').setAttribute('aria-label', inRoom ? CM.t('online.leave') : CM.t('online.back'));

    if (note) {
      setText(q(S, '[data-note-text]'), S.note);
      setHidden(q(S, '[data-retry]'), S.view !== 'failed' || (!S.created && !S.random && !S.randomJoin));
      setHidden(q(S, '[data-leave-note]'), S.view === 'making');
      setText(q(S, '[data-leave-note]'), CM.t(S.randomJoin ? 'online.random-join.back' : 'online.back'));
    }
    if (joining) {
      setHidden(q(S, '[for="online-code"]'), S.randomJoin);
      setHidden(q(S, '[data-code]'), S.randomJoin);
      setHidden(q(S, '[data-code-error]'), S.randomJoin);
      setHidden(q(S, '#random-join-name-note'), !S.randomJoin);
      q(S, '[data-nickname="join"]').setAttribute('aria-describedby', S.randomJoin ? 'nickname-error-join random-join-name-note' : 'nickname-error-join');
      setHidden(q(S, '[for="nickname-join"]'), S.watching);
      setHidden(q(S, '[data-nickname="join"]'), S.watching);
      setHidden(q(S, '[data-join-error]'), S.watching);
      setText(q(S, '[data-join-error]'), S.nameError);
      q(S, '[data-nickname="join"]').disabled = S.busy;
      setText(q(S, '[data-code-error]'), S.error);
      const input = q(S, '[data-code]');
      if (S.error) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      input.disabled = S.busy;
      q(S, '[data-join]').disabled = S.busy;
      setText(q(S, '[data-join]'), S.watching ? CM.t(S.busy ? 'online.status.connecting' : 'online.watch.start') : CM.t(S.busy ? (S.randomJoin ? 'online.random-join.searching' : 'online.joining') : (S.randomJoin ? 'online.random-join.search' : 'online.join')));
    }
    if (sharing && r.code) {
      const code = q(S, '[data-share-code]');
      setText(code, r.code);
      code.setAttribute('aria-label', CM.t('online.code-aria', {code: r.code.split('').join(' ')}));
    }
    if (inRoom) {
      setHidden(q(S, '[data-visibility]'), !(r.lobby?.host ? r.lobby.host === mySeat(r) : S.created));
      const selectedVisibility = r.lobby?.watch || 'off';
      if (S.visibilityPending === selectedVisibility || r.error) S.visibilityPending = null;
      q(S, '[data-visibility]').querySelectorAll('[data-watch-mode]').forEach(b => {
        b.setAttribute('aria-pressed', String(b.dataset.watchMode === selectedVisibility));
        b.disabled = r.state !== 'lobby' || !!S.visibilityPending;
      });
      const allow = r.lobby?.randomOpponents;
      setHidden(q(S, '[data-random-opponents]'), typeof allow !== 'boolean' || r.lobby.host !== seat);
      if (S.randomPending === allow || r.error || r.state !== 'lobby') S.randomPending = null;
      const toggle = q(S, '[data-allow-random]');
      toggle.setAttribute('aria-pressed', String(allow === true));
      toggle.disabled = r.state !== 'lobby' || S.randomPending != null;
      const chips = summaryChips(), box = q(S, '[data-summary]');
      if (box.dataset.sig !== chips.join('|')) {
        box.dataset.sig = chips.join('|');
        box.replaceChildren(...chips.map(t => { const c = document.createElement('span'); c.className = 'chip'; c.textContent = t; return c; }));
      }
      const players = q(S, '[data-players]');
      const names = SEATS.map(k => L[k] && L[k].taken ? L[k].nickname || CM.seatName(k) : '');
      if (players.dataset.names !== JSON.stringify(names)) {
        players.dataset.names = JSON.stringify(names);
        players.replaceChildren(...SEATS.flatMap((k, i) => {
          if (!names[i]) return [];
          const li = document.createElement('li'), mark = document.createElement('span'), name = document.createElement('bdi');
          mark.className = 'deck-slot__piece';
          mark.innerHTML = piece(k === 'White' ? 'K' : 'k');
          mark.setAttribute('aria-label', CM.seatName(k));
          name.textContent = names[i];
          li.append(mark, name);
          return [li];
        }));
      }
      setText(q(S, '[data-expiry]'), countdown(r));
      const slot = q(S, '[data-slot]'), size = CM.decks.size(), n = CM.decks.get(seat).length, missing = size - n;
      const me = L[seat] || {}, ready = !!me.ready;
      const piecesHost = q(S, '[data-piece]');
      if (piecesHost.dataset.seat !== seat) { piecesHost.dataset.seat = seat; piecesHost.innerHTML = piece(seat === 'White' ? 'K' : 'k'); }
      slot.dataset.seat = seat;
      slot.classList.toggle('is-ready', missing <= 0);
      slot.classList.toggle('is-short', missing > 0);
      setText(q(S, '[data-seat-name]'), me.nickname || CM.seatName(seat));
      setText(q(S, '[data-count]'), String(n));
      setText(q(S, '[data-size]'), String(size));
      setText(q(S, '[data-status]'), missing > 0 ? CM.t('online.deck.short', {n: missing}) : '');
      const go = r.state === 'playing' || (r.lobby && r.lobby.state === 'playing');
      if (ready || r.state !== 'lobby' || r.error) S.pending = false;
      const edit = q(S, '[data-edit]');
      edit.disabled = ready || S.pending; edit.setAttribute('aria-label', CM.t('online.edit-seat-deck', {deckSeat: seat}));
      const rb = q(S, '[data-ready]');
      rb.disabled = ready || S.pending || missing > 0 || !r.lobby || r.state !== 'lobby' || go;
      rb.innerHTML = ready ? `${CHECK}<span>${CM.esc(CM.t('online.ready'))}</span>` : `<span>${CM.esc(CM.t('online.ready'))}</span>`;
      rb.classList.toggle('is-done', ready);
      setText(q(S, '[data-status-line]'), statusFor(r));
      const err = r.error && r.error.code !== 'replaced' ? copy(r.error.code, r.error.retryAfter) : '';
      setText(q(S, '[data-error]'), err);
      setHidden(q(S, '[data-newcode-lobby]'), !(S.created && friendIn && !go));
      setHidden(q(S, '[data-leave]'), sharing);
    }
  }

  // ---- actions
  function readName(mode) {
    const input = q(S, '[data-nickname="' + mode + '"]');
    const name = input.value.trim();
    if (name.isWellFormed() && [...name].length <= 16 && !/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name)) return name;
    S.nameError = copy('bad_nickname');
    render();
    input.focus();
    return null;
  }

  async function doCreate() {
    if (S.busy) return;
    const screen = S;
    const name = readName('create');
    if (name === null) return;
    S.view = 'making'; S.created = true; S.note = CM.t('online.making'); S.busy = true; render();
    const res = await CM.online.create(CM.settings.values(), name);
    if (S !== screen || S.leaving || res.error?.code === 'cancelled') return;
    S.busy = false;
    if (res.ok) { S.view = 'room'; render(); const b = S.el.querySelector('[data-copy]'); if (b && !b.closest('[hidden]')) b.focus({preventScroll: true}); return; }
    S.view = 'failed'; S.note = copy(res.error.code, res.error.retryAfter); render();
  }
  async function doJoin() {
    if (S.busy) return;
    const screen = S;
    const input = q(S, '[data-code]'), code = normalize(input.value);
    if (!S.randomJoin && !validCode(code)) { S.error = copy('bad_code'); render(); input.focus(); return; }
    if (S.watching) { doWatch(code); return; }
    const name = readName('join');
    if (name === null) return;
    if (S.randomJoin) S.view = 'join';
    S.busy = true; S.error = ''; render();
    const res = await (S.randomJoin ? CM.online.joinRandom(S.settings, name) : CM.online.join(code, name));
    if (S !== screen || S.leaving || res.error?.code === 'cancelled') return;
    S.busy = false;
    if (res.ok) { S.view = 'room'; S.created = false; S.error = ''; render(); const rb = q(S, '[data-ready]'); if (!rb.disabled) rb.focus({preventScroll: true}); return; }
    if (S.randomJoin) {
      S.view = 'failed'; S.note = copy(res.error.code, res.error.retryAfter); render();
      q(S, '[data-retry]').focus({preventScroll: true});
    } else { S.error = copy(res.error.code, res.error.retryAfter); render(); input.focus(); }
  }
  function doWatch(code, resume = false) {
    S.busy = true; S.error = ''; render();
    if (CM.online.watch(code, resume)) return;
    S.busy = false; S.error = copy('server'); render();
  }

  function doRandom(id = null) {
    S.view = 'making'; S.busy = true; S.note = CM.t('online.status.connecting'); render();
    if (CM.online.watchRandom(id)) return;
    S.view = 'failed'; S.busy = false; S.note = copy('server'); render();
  }

  function leaveRoom() {
    S.leaving = true;
    if (!S.watching || room().spectator) CM.online.leave();
    CM.shell.go('setup');
  }
  function askLeave() {
    const r = room(), seat = mySeat(r), L = lobbySeats(r);
    const friendIn = !!(L[seat === 'White' ? 'Black' : 'White'] || {}).taken;
    if (S.view !== 'room' || !friendIn) { leaveRoom(); return; }
    CM.shell.dialog({
      title: CM.t('online.leave-dialog.title'),
      body: '<p>' + CM.esc(CM.t('online.leave-dialog.body')) + '</p>',
      actions: [{label: CM.t('online.leave-dialog.stay'), kind: 'quiet', autofocus: true}, {label: CM.t('online.leave'), kind: 'danger', onClick: () => leaveRoom()}]
    });
  }
  async function newCode() {
    if (S.busy) return;
    const r = room(), player = lobbySeats(r)[mySeat(r)];
    if (player && player.nickname) q(S, '[data-nickname="create"]').value = player.nickname;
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
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'; // i18n-ok: CSS, not text
      document.body.append(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch {}
      ta.remove();
      const b = S && q(S, '[data-copy]'); if (b) b.focus({preventScroll: true});
    }
    CM.shell.toast(CM.t(ok ? 'online.toast.copied' : 'online.toast.copy-failed'));
  }

  function onNet(d) {
    if (!S) return;
    if (d.state === 'playing') { toTable(); return; }
    if (S.watching && S.busy && d.state === 'closed' && !S.leaving) {
      S.busy = false;
      const message = copy(d.error?.code || 'watch_unavailable', d.error?.retryAfter);
      if (S.random) { S.view = 'failed'; S.note = message; }
      else S.error = message;
      render();
      q(S, S.random ? '[data-retry]' : '[data-code]').focus({preventScroll: true});
      return;
    }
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
      const mode = params && ['create', 'join', 'lobby', 'watch', 'random', 'random-join'].includes(params.mode) ? params.mode : 'join';
      const el = build();
      root.append(el);
      S = {el, watching: mode === 'watch' || mode === 'random', random: mode === 'random', randomJoin: mode === 'random-join', settings: CM.settings.values(), randomPending: null, visibilityPending: null, view: 'note', created: false, note: '', error: '', nameError: '', busy: false, pending: false, leaving: false, went: false, offs: [], timer: 0};
      const on = (node, type, fn) => { node.addEventListener(type, fn); S.offs.push(() => node.removeEventListener(type, fn)); };
      const cur = room();

      on(q(S, '[data-back]'), 'click', () => askLeave());
      el.querySelectorAll('[data-cancel]').forEach(b => on(b, 'click', () => leaveRoom()));
      on(q(S, '[data-leave-note]'), 'click', () => leaveRoom());
      on(q(S, '[data-leave]'), 'click', () => askLeave());
      on(q(S, '[data-retry]'), 'click', () => S.random ? doRandom() : S.randomJoin ? doJoin() : doCreate());
      on(q(S, '[data-copy]'), 'click', () => copyCode());
      on(q(S, '[data-newcode]'), 'click', () => newCode());
      on(q(S, '[data-newcode-lobby]'), 'click', () => newCode());
      el.querySelectorAll('[data-watch-mode]').forEach(b => on(b, 'click', () => {
        if (b.getAttribute('aria-pressed') === 'true') return;
        if (CM.online.setWatchVisibility(b.dataset.watchMode)) { S.visibilityPending = b.dataset.watchMode; render(); }
      }));
      on(q(S, '[data-allow-random]'), 'click', () => {
        const allow = room().lobby?.randomOpponents === false;
        if (CM.online.setRandomOpponents(allow)) { S.randomPending = allow; render(); }
      });
      on(q(S, '[data-form]'), 'submit', e => { e.preventDefault(); doJoin(); });
      on(q(S, '[data-create-form]'), 'submit', e => { e.preventDefault(); doCreate(); });
      el.querySelectorAll('[data-nickname]').forEach(field => on(field, 'input', () => { S.nameError = ''; render(); }));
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
        if (e.key === 'Escape' && !document.getElementById('dialog').open) { e.preventDefault(); askLeave(); } // i18n-ok: key name
      });
      S.offs.push(CM.bus.on('net', onNet), CM.bus.on('settings', render), CM.bus.on('deck', render));
      S.offs.push(CM.bus.on('start', d => { if (d && d.online) toTable(); }));
      S.timer = setInterval(() => { if (S && S.view === 'room') setText(q(S, '[data-expiry]'), countdown(room())); }, 1000);

      if (cur.state === 'playing') { toTable(); return; }
      if (cur.state !== 'closed') { // a live room: coming back from the collection, or a resumed room
        S.view = 'room'; S.created = cur.seat === 'White'; render();
      } else if (mode === 'create') {
        S.view = 'create'; S.created = true; render();
      } else if (mode === 'random') {
        doRandom(params.watchId);
      } else if (mode === 'join' || mode === 'watch' || mode === 'random-join') {
        S.view = 'join'; render();
        if (mode === 'watch' && validCode(params.code)) { input.value = params.code; doWatch(params.code, true); }
        else (S.randomJoin ? q(S, '[data-nickname="join"]') : input).focus({preventScroll: true});
      } else {
        S.view = 'closed'; S.note = CM.t('online.no-room'); render();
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
