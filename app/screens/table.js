'use strict';
// CM.screens.table \u2014 the match table (writer B). Board centred between two player bars, side
// columns (menu, format, objective, moves | opponent hand, last played card, own deck) and the
// hand slot (CM.hand mounts into it).
// The DOM is built once at mount. Afterwards only classes, attributes, inline grid placement and
// text change. 64 square <button>s (data-sq = engine index) and persistent piece elements
// (.pc, positioned by grid placement) live in two stacked 8\u00d78 grids; a move slides the existing
// piece element (FLIP, 200 ms), captured pieces fade out (150 ms) and are removed.
// Pass & Play turns the active army to the bottom under the curtain. Solo and Online follow one seat.
// Solo settles after the move, duel result and any world entrance. Other modes keep their usual settle beat.
// CM.table = {squareRect(sq), boardRect(), handHost()} \u2014 each returns null while unmounted.
(function () {
  const FAN_MAX = 8;
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  let ui = null, rotateHinted = false;

  const fmt = ms => {
    ms = Math.max(0, ms || 0);
    if (ms < 20000) return `0:${(Math.ceil(ms / 100) / 10).toFixed(1).padStart(4, '0')}`;
    const v = Math.ceil(ms / 1000);
    return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
  };
  // Result wording comes from CM.moments.describe (shared with the game-over dialog; moments is always loaded).
  const describe = result => CM.moments.describe(result);
  const reduced = () => CM.motion.reduced();
  const myTurn = () => !CM.match.spectator && (!CM.session.playerSeat() || CM.session.activeSeat() === CM.session.playerSeat());
  const mmss = ms => { const v = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
  const running = () => CM.match.phase === 'play' || CM.match.phase === 'promote' || CM.match.phase === 'place';
  const oddsText = chances => chances.length > 1 ? CM.t('table.oblivion.range', {min: chances[0], max: chances.at(-1)})
    : CM.t('table.oblivion.chance', {n: chances[0]});

  const TEMPLATE = `
<div class="tbl" data-table>
  <div class="tbl__left">
    <div class="tbl__menu-row">
      <button type="button" class="btn btn--quiet btn--icon tbl__menu" data-menu data-resign data-i18n-aria="table.menu.aria">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
      </button>
      <span class="tbl__format" data-format></span>
      <button type="button" class="btn btn--quiet tbl-control tbl-control--landscape" data-moves-open data-i18n="table.moves"></button>
      <button type="button" class="btn btn--quiet tbl-control tbl-control--landscape" data-effects-open></button>
    </div>
    <section class="tbl__moves" data-i18n-aria="table.moves.aria">
      <h2 class="tbl__label"><button type="button" class="detail-heading" data-moves-open data-i18n="table.moves"></button></h2>
      <ol class="tbl__mlist" data-moves></ol>
    </section>
    <section class="tbl__effects" aria-labelledby="active-effects-label">
      <h2 id="active-effects-label" class="tbl__label"><button type="button" class="detail-heading" data-effects-open></button></h2>
      <ol class="effects__list" data-effects></ol>
    </section>
  </div>
  <section class="tbl__lesson" data-lesson hidden aria-labelledby="lesson-title">
    <button type="button" class="btn btn--quiet lesson__exit" data-lesson-exit data-i18n="tutorial.exit"></button>
    <div class="lesson__instructions" role="status" aria-atomic="true">
      <p class="lesson__progress" data-lesson-progress></p>
      <h2 id="lesson-title" tabindex="-1" aria-describedby="lesson-prompt"></h2>
      <p id="lesson-prompt"></p>
      <p class="lesson__hint-text" id="lesson-hint" hidden data-i18n="tutorial.hint.text"></p>
    </div>
    <button type="button" class="btn btn--quiet lesson__hint" data-lesson-hint aria-expanded="false" aria-controls="lesson-hint" data-i18n="tutorial.hint" hidden></button>
    <div class="lesson__actions" data-lesson-actions hidden>
      <button type="button" class="btn btn--primary" data-lesson-play data-i18n="title.play"></button>
      <button type="button" class="btn btn--quiet" data-lesson-replay data-i18n="tutorial.replay"></button>
    </div>
  </section>
  <div class="bar bar--top" data-bar="top"></div>
  <div class="board" data-board role="group" data-i18n-aria="table.board.aria">
    <div class="board__squares" data-squares></div>
    <div class="board__pieces" data-pieces aria-hidden="true"></div>
  </div>
  <div class="bar bar--bottom" data-bar="bottom"></div>
  <div class="tbl__right">
    <section class="tbl__obj" data-obj data-i18n-aria="table.obj.aria">
      <span class="tbl__obj-mark" data-obj-mark aria-hidden="true"></span>
      <span class="tbl__kicker" data-obj-kicker></span>
      <strong class="tbl__obj-title" data-obj-title></strong>
      <span class="tbl__obj-text" data-obj-text></span>
      <button type="button" class="tbl__rule-details" data-rule-details data-i18n="table.details" hidden></button>
      <button type="button" class="tbl__laws-pill" data-laws-pill hidden><span class="tbl__laws-gems" data-laws-gems aria-hidden="true"></span><span data-laws-pill-n></span></button>
    </section>
    <button type="button" class="tbl__bomb-outcome" data-bomb-outcome hidden>
      <strong data-i18n="card.bomb.name"></strong>
      <span data-bomb-losses role="status"></span>
      <span data-i18n="table.bomb.effects"></span>
    </button>
    <section class="tbl__laws" data-laws hidden aria-labelledby="tbl-laws-label">
      <div class="tbl__laws-head"><h2 class="tbl__label" id="tbl-laws-label" data-i18n="table.laws"></h2><span class="tbl__laws-n" data-laws-n></span></div>
      <ol class="tbl__llist" data-llist></ol>
      <p class="tbl__laws-empty" data-laws-empty data-i18n="table.laws.empty"></p>
    </section>
    <section class="tbl__played" data-i18n-aria="table.played.aria">
      <h2 class="tbl__label" data-i18n="table.played"></h2>
      <p class="tbl__played-label" data-played-label dir="auto"></p>
      <button type="button" class="tbl__played-slot" data-played disabled><span class="tbl__played-face" data-played-face></span></button>
    </section>
  </div>
  <div class="tbl__controls">
    <button type="button" class="btn btn--quiet tbl-control" data-hand-open disabled></button>
    <button type="button" class="btn btn--quiet tbl-control tbl-control--portrait" data-moves-open data-i18n="table.moves"></button>
    <button type="button" class="btn btn--quiet tbl-control tbl-control--portrait" data-effects-open></button>
  </div>
  <div class="tbl__hand" data-hand-slot></div>
  <div class="tbl__ask" data-ask hidden role="group" aria-labelledby="tbl-ask-title">
    <div class="tbl__ask-text"><strong id="tbl-ask-title" data-ask-title></strong><span data-ask-text></span></div>
    <button type="button" class="tbl__ask-back" data-ask-back data-i18n="table.ask.back"></button>
  </div>
  <div hidden data-stash>
    <span class="bar__stack bar__stack--hand" data-stack="hand"><span class="tbl__fan" data-fan aria-hidden="true"></span><span class="bar__count"><b data-opp-n></b><span class="bar__count-word" data-opp-word></span></span><span class="bar__cpu-deck" data-cpu-deck hidden></span></span>
    <span class="bar__stack bar__stack--deck" data-stack="deck"><span class="tbl__pile" data-pile aria-hidden="true"></span><span class="bar__count"><b data-deck-n></b><span class="bar__count-word" data-deck-word></span></span></span>
  </div>
  <p class="visually-hidden" role="status" data-status></p>
</div>`;

  function barHTML() {
    return '<span class="bar__disc" data-disc></span>' +
      '<span class="bar__who"><span class="bar__name" data-name></span><span class="bar__army" data-army></span></span>' +
      '<span class="bar__pts" data-pts></span>' +
      '<span class="bar__clock clock" data-clock><span class="bar__time" data-time></span><span class="bar__bank" data-bank></span></span>';
  }

  function mount(root, params = {}) {
    const M = CM.match;
    const tutorial = !!params.tutorial;
    root.innerHTML = TEMPLATE;
    const q = s => root.querySelector(s);
    // Static labels of the built HTML (data-i18n: text, data-i18n-aria: aria-label); rerun on a language switch.
    const labels = () => {
      for (const n of root.querySelectorAll('[data-i18n]')) n.textContent = CM.t(n.dataset.i18n);
      for (const n of root.querySelectorAll('[data-i18n-aria]')) n.setAttribute('aria-label', CM.t(n.dataset.i18nAria));
    };
    labels();
    const el = {
      table: q('[data-table]'), board: q('[data-board]'), squaresBox: q('[data-squares]'), piecesBox: q('[data-pieces]'),
      top: q('[data-bar="top"]'), bottom: q('[data-bar="bottom"]'), format: q('[data-format]'),
      obj: q('[data-obj]'), objKicker: q('[data-obj-kicker]'), objTitle: q('[data-obj-title]'), objText: q('[data-obj-text]'),
      fan: q('[data-fan]'), pile: q('[data-pile]'), objMark: q('[data-obj-mark]'),
      oppN: q('[data-opp-n]'), oppWord: q('[data-opp-word]'), cpuDeck: q('[data-cpu-deck]'), deckN: q('[data-deck-n]'), deckWord: q('[data-deck-word]'),
      handStack: q('[data-stack="hand"]'), deckStack: q('[data-stack="deck"]'),
      hand: q('[data-hand-slot]'), status: q('[data-status]'), ruleDetails: q('[data-rule-details]'),
      laws: q('[data-laws]'), lawsN: q('[data-laws-n]'), llist: q('[data-llist]'), lawsEmpty: q('[data-laws-empty]'),
      lawsPill: q('[data-laws-pill]'), lawsGems: q('[data-laws-gems]'), lawsPillN: q('[data-laws-pill-n]'),
      ask: q('[data-ask]'), askBack: q('[data-ask-back]'), askTitle: q('[data-ask-title]'), askText: q('[data-ask-text]')
    };
    const st = {
      squares: [], pieces: new Array(64).fill(null), view: {army: 'White', seat: 'White'},
      timers: new Set(), offs: [], objKey: '',
      roving: 56, hover: -1, drag: null, swallow: false, hand: null, bars: {},
      lawKey: null, lawBy: {}, preview: null, ghost: null, snares: []
    };
    el.table.classList.toggle('is-solo', !!M.humanSeat);
    el.table.classList.toggle('is-spectator', M.spectator);
    el.table.classList.toggle('is-tutorial', tutorial);
    const later = (fn, ms) => { const t = setTimeout(() => { st.timers.delete(t); fn(); }, ms); st.timers.add(t); return t; };
    const clearTimers = () => { st.timers.forEach(clearTimeout); st.timers.clear(); };
    const lesson = q('[data-lesson]'), lessonTitle = q('#lesson-title'), lessonPrompt = q('#lesson-prompt');
    const progress = q('[data-lesson-progress]'), hint = q('[data-lesson-hint]'), hintText = q('#lesson-hint');
    function showHint(open) {
      hint.setAttribute('aria-expanded', String(open));
      hintText.hidden = !open;
      lessonPrompt.hidden = open;
    }
    let hintStep = 0;
    function paintLesson() {
      const complete = M.phase === 'complete';
      // Hold the previous instruction until Black's move has finished presenting.
      const settled = M.history.length - (M.phase === 'resolving' ? 1 : 0);
      const step = Math.min(3, Math.floor(settled / 2) + 1);
      const title = CM.t(complete ? 'tutorial.complete' : 'tutorial.title.' + step);
      const message = CM.t(complete ? 'tutorial.next' : 'tutorial.prompt.' + step);
      const count = complete ? '' : CM.t('tutorial.progress', {n: step});
      el.table.classList.toggle('is-lesson-card', step === 2 && M.phase === 'play');
      if (progress.textContent !== count) progress.textContent = count;
      if (lessonTitle.textContent !== title) lessonTitle.textContent = title;
      if (lessonPrompt.textContent !== message) lessonPrompt.textContent = message;
      hint.hidden = complete;
      if (hint.hidden || hintStep !== step) showHint(false);
      hintStep = step;
      hintText.textContent = CM.t(step === 3 ? 'tutorial.hint.text' : 'tutorial.hint.' + step);
      q('[data-lesson-actions]').hidden = !complete;
    }
    if (tutorial) {
      lesson.hidden = false;
      for (const selector of ['.tbl__left', '.tbl__right', '.tbl__controls']) q(selector).hidden = true;
      const leave = name => {
        if (M.mode !== 'tutorial') return;
        CM.shell.go(name, {back: 'title'});
      };
      q('[data-lesson-exit]').addEventListener('click', () => leave('title'));
      q('[data-lesson-play]').addEventListener('click', () => { if (M.phase === 'complete') leave('setup'); });
      q('[data-lesson-replay]').addEventListener('click', () => { if (M.phase === 'complete') CM.session.startTutorial(); });
      hint.addEventListener('click', () => {
        showHint(hintText.hidden);
      });
    }

    // ---------- build: bars ----------
    for (const pos of ['top', 'bottom']) {
      const bar = el[pos];
      bar.innerHTML = barHTML();
      st.bars[pos] = {bar, disc: bar.querySelector('[data-disc]'), name: bar.querySelector('[data-name]'), army: bar.querySelector('[data-army]'),
        pts: bar.querySelector('[data-pts]'), time: bar.querySelector('[data-time]'), bank: bar.querySelector('[data-bank]'), seat: null};
    }
    st.bars.top.bar.insertBefore(el.handStack, st.bars.top.pts);
    st.bars.bottom.bar.insertBefore(el.deckStack, st.bars.bottom.pts);
    q('[data-stash]').remove();
    el.objMark.innerHTML = chessman('K');
    const details = CM.matchDetails.mount(root, () => st.view.seat);
    // ---------- build: opponent fan and deck pile ----------
    for (let i = 0; i < FAN_MAX; i++) {
      const s = document.createElement('span');
      s.className = 'tbl__fan-card'; s.style.setProperty('--i', i);
      s.innerHTML = CM.cardBack();
      el.fan.append(s);
    }
    for (let i = 0; i < 3; i++) {
      const s = document.createElement('span');
      s.className = 'tbl__pile-card'; s.style.setProperty('--i', i);
      s.innerHTML = CM.cardBack();
      el.pile.append(s);
    }
    // ---------- build: squares ----------
    for (let i = 0; i < 64; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sq ' + (((i % 8) + (i >> 3)) % 2 ? 'sq--dark' : 'sq--light');
      b.dataset.sq = i;
      b.tabIndex = -1;
      b.innerHTML = '<span class="sq__r" aria-hidden="true"></span><span class="sq__f" aria-hidden="true"></span>';
      st.squares.push(b);
      el.squaresBox.append(b);
    }

    // ---------- geometry ----------
    const flipped = () => st.view.army === 'Black';
    const cell = i => flipped() ? {r: 7 - (i >> 3), c: 7 - (i % 8)} : {r: i >> 3, c: i % 8};
    const fromCell = (r, c) => flipped() ? (7 - r) * 8 + (7 - c) : r * 8 + c;
    const place = (node, i) => { const {r, c} = cell(i); node.style.gridArea = `${r + 1} / ${c + 1}`; };
    function orient() {
      st.squares.forEach((b, i) => {
        place(b, i);
        const {r, c} = cell(i);
        b.children[0].textContent = c === 0 ? String(8 - (i >> 3)) : '';
        b.children[1].textContent = r === 7 ? 'abcdefgh'[i % 8] : '';
      });
      st.pieces.forEach((p, i) => { if (p) place(p, i); });
      el.board.classList.toggle('is-flipped', flipped());
    }
    function sqAt(x, y) {
      const r = el.board.getBoundingClientRect();
      const c = Math.floor((x - r.left) / r.width * 8), w = Math.floor((y - r.top) / r.height * 8);
      return c < 0 || c > 7 || w < 0 || w > 7 ? -1 : fromCell(w, c);
    }

    // ---------- pieces ----------
    function makePiece(p, i) {
      const node = document.createElement('span');
      node.className = 'pc';
      node.dataset.p = p;
      node.innerHTML = `<span class="pc__g">${chessman(p)}</span>`;
      place(node, i);
      el.piecesBox.append(node);
      return node;
    }
    const glyph = (node, p) => { node.firstChild.innerHTML = chessman(p); };
    function removePiece(node, animate) {
      node.classList.add('is-gone');
      if (!animate || reduced()) { node.remove(); return; }
      const a = node.animate([{opacity: 1, transform: 'scale(1)'}, {opacity: 0, transform: 'scale(.7)'}],
        {duration: 150, delay: 70, easing: CM.motion.ease.exit, fill: 'forwards'});
      a.finished.catch(() => {}).then(() => node.remove());
    }
    // Bring the piece elements in line with the engine board. `detail` (a bus 'move' detail)
    // names the primary mover so a promoted pawn keeps its element.
    function reconcile(detail, animate, replacedAtSource = false) {
      const s = CM.session.boardView(), b = s?.b || new Array(64).fill('');
      const next = new Array(64).fill(null), free = [], need = [], moves = [];
      for (let i = 0; i < 64; i++) {
        const node = st.pieces[i];
        if (node && node.dataset.p === b[i] && !(replacedAtSource && detail.from === i)) next[i] = node;
        else if (node) free.push({node, sq: i});
      }
      for (let i = 0; i < 64; i++) if (b[i] && !next[i]) need.push(i);
      const take = (k, to) => {
        const {node} = free.splice(k, 1)[0];
        next[to] = node; need.splice(need.indexOf(to), 1);
        moves.push({node, to, p: b[to], swap: node.dataset.p !== b[to]});
        node.dataset.p = b[to];
      };
      if (detail && detail.action !== 'cast' && need.includes(detail.to)) {
        const k = free.findIndex(o => o.sq === detail.from);
        if (k >= 0 && side(free[k].node.dataset.p) === side(b[detail.to])) take(k, detail.to);
      }
      for (const j of need.slice()) {
        let best = -1, dist = 99;
        free.forEach((o, k) => {
          if (o.node.dataset.p !== b[j] || isBishop(b[j]) && (s.sniperFog || st.sniperFog)) return;
          const d = Math.max(Math.abs(o.sq % 8 - j % 8), Math.abs((o.sq >> 3) - (j >> 3)));
          if (d < dist) { dist = d; best = k; }
        });
        if (best >= 0) take(best, j);
      }
      st.sniperFog = !!s?.sniperFog;
      st.pieces = next;
      for (const o of free) removePiece(o.node, animate && !(isBishop(o.node.dataset.p) && st.sniperFog));
      for (const j of need) {
        const node = next[j] = makePiece(b[j], j);
        if (animate && !reduced()) node.animate([{opacity: 0}, {opacity: 1}], {duration: 150, delay: 120, fill: 'backwards'});
      }
      const settle = () => { for (const m of moves) m.node.classList.remove('is-moving'); };
      const mutate = () => {
        for (const m of moves) {
          place(m.node, m.to);
          m.node.style.transform = '';
          m.node.classList.remove('is-drag');
          m.node.classList.add('is-moving');
        }
      };
      const swaps = moves.filter(m => m.swap);
      if (animate && !reduced() && moves.length) {
        CM.motion.flip(moves.map(m => m.node), mutate).then(() => {
          settle();
          for (const m of swaps) if (st.pieces[m.to] === m.node && m.node.dataset.p === m.p) glyph(m.node, m.p);
        });
      } else { mutate(); settle(); for (const m of swaps) glyph(m.node, m.p); }
    }

    // ---------- status badges (cards v2 stage 3, docs/review/status-badges-mockup.html variant B; snare = variant A) ----------
    // Piece statuses live inside the piece element (.pc__st), so they glide with FLIP. A snare is a marker inside its
    // empty square. Pass & Play holds every snare: one shows only while its seat's hand is up (phase play/promote/place).
    const ICON = {
      shield: '<svg class="ico" viewBox="0 0 10 10"><path d="M5 .9 8.6 2.2V5c0 2-1.6 3.3-3.6 4.1C3 8.3 1.4 7 1.4 5V2.2Z"/></svg>',
      cloak: '<svg class="ico" viewBox="0 0 10 10"><path d="M3 1.2h4l1.9 7.6H1.1Z"/></svg>',
      duckling: '<svg class="ico" viewBox="0 0 10 10"><path d="M5 1c2 0 3 2.2 3 4.1C8 7.2 6.8 9 5 9S2 7.2 2 5.1C2 3.2 3 1 5 1Z"/></svg>',
      blunder: '<svg class="ico" viewBox="0 0 10 10"><circle class="stk" cx="5" cy="5" r="2.9"/><path class="stk" d="M5 .6v2.1M5 7.3v2.1M.6 5h2.1M7.3 5h2.1"/></svg>',
      charm: '<svg class="ico" viewBox="0 0 10 10"><path d="M5 8.6 1.4 5A2.1 2.1 0 0 1 5 2.6 2.1 2.1 0 0 1 8.6 5Z"/></svg>',
      follower: '<svg class="ico" viewBox="0 0 10 10"><path class="stk" d="M5 8.1 2.1 5.2A1.8 1.8 0 0 1 5 3 1.8 1.8 0 0 1 7.9 5.2Z"/></svg>',
      plague: '<svg class="ico" viewBox="0 0 10 10"><circle cx="5" cy="5" r="2"/><circle cx="5" cy="1.6" r="1.1"/><circle cx="2" cy="7" r="1.1"/><circle cx="8" cy="7" r="1.1"/></svg>',
      snare: '<svg class="ico" viewBox="0 0 10 10"><path class="stk" d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5"/><circle class="stk" cx="5" cy="5" r="3.2"/></svg>',
      scorch: '<svg class="ico" viewBox="0 0 10 10"><path d="M5 0C6 3 9 4 9 7a4 3 0 0 1-8 0c0-2 2-3 2-5 1 1 1 2 2 2C5 3 5 1 5 0Z"/></svg>'
    };
    const ST = {shield: 'shield', taunt: 'cloak', cygnet: 'duckling', gun: 'blunder', charm: 'charm', follower: 'follower', sick: 'plague', trap: 'snare', scorch: 'scorch'};
    const turnsOf = s => Math.max(1, Math.ceil((s.plies || 0) / 2));
    // One status as {st (data-st), n (chip text or ''), dying, label}.
    function stInfo(s) {
      const st = ST[s.kind], t = turnsOf(s);
      if (s.kind === 'power') return {st: 'power', label: CM.cardHelp.powerLabel(s.power)};
      if (s.kind === 'split-link') {
        const partner = splitPartner(CM.session.boardView(), s.at);
        return {st: 'split', n: s.id, label: CM.t('table.st.split', {n: s.id, sq: square(partner)})};
      }
      if (s.kind === 'shield') return {st, n: String(t), label: CM.t('table.st.shield', {n: t})};
      if (s.kind === 'taunt') return {st, n: '', label: CM.t('table.st.taunt')};
      if (s.kind === 'cygnet') return {st, n: `${s.n || 0}/2`, label: CM.t('table.st.cygnet', {n: s.n || 0})};
      if (s.kind === 'gun') return {st, n: String(t), label: CM.t('table.st.gun', {n: t})};
      if (s.kind === 'charm') return {st, n: String(t), label: CM.t('table.st.charm', {n: t})};
      if (s.kind === 'follower') return {st, n: '', label: CM.t('table.st.follower')};
      if (s.kind === 'sick') return {st, n: String(t), dying: (s.plies || 0) <= 2, label: CM.t('table.st.sick', {n: t})};
      if (s.kind === 'scorch') return {st, n: String(s.n || 1), hot: (s.n || 1) >= 2, label: CM.t((s.n || 1) >= 2 ? 'table.st.scorch.hot' : 'table.st.scorch', {n: s.n || 1})};
      return {st: st || 'snare', n: '', label: CM.t('table.st.snare')};
    }
    const SNARE_MARK = `<span class="st-snare" data-st="snare"><span class="st-pill" data-st="snare">${ICON.snare}</span></span>`;
    function badgeHTML(list) {
      const split = list.find(x => x.st === 'split');
      const fire = list.find(x => x.st === 'scorch');
      const power = list.find(x => x.st === 'power');
      const vis = list.filter(x => x !== split && x !== fire && x !== power).slice(0, 2);
      const brand = fire ? `<svg class="st-embers" data-st="scorch" viewBox="-50 -50 100 100">${CM.fx.embers(+fire.n)}</svg>` +
        `<span class="st-chip st-fire${fire.hot ? ' is-hot' : ''}" data-st="scorch">${ICON.scorch}${fire.n}/2</span>` : '';
      const rings = vis.map((x, i) => `<span class="st-ring${i ? ' r2' : ''}${x.dying ? ' is-dying' : ''}${x.hot ? ' is-hot' : ''}${x.st === 'follower' ? ' is-follow' : ''}" data-st="${x.st}"></span>`).join('');
      const chips = vis.filter(x => x.st !== 'follower');
      return brand + rings + chips.map((x, i) => `<span class="st-chip${chips.length > 1 ? (i ? ' r' : ' l') : ''}${x.dying ? ' is-dying' : ''}${x.hot ? ' is-hot' : ''}" data-st="${x.st}">${ICON[x.st]}${x.n}</span>`).join('') +
        (split ? `<span class="st-chip st-split" data-st="split">${CM.cardHelp.splitIcon}${CM.esc(split.n)}</span>` : '') +
        (power ? `<span class="st-chip st-power" data-st="power">${CM.cardHelp.powerIcon}</span>` : '');
    }
    // Pass & Play: a snare shows only while the hand of the seat that hid it is up. Online: whatever the server sent.
    function trapsShown() {
      const s = M.s;
      if (!s) return [];
      const traps = (s.status || []).filter(t => t.kind === 'trap');
      if (M.seat) return traps;
      if (M.humanSeat) return traps.filter(t => t.seat === CM.session.playerSeat());
      if (M.phase !== 'play' && M.phase !== 'promote' && M.phase !== 'place') return [];
      const seat = CM.session.activeSeat();
      return traps.filter(t => t.seat === seat);
    }
    // Returns the accessible status words per square index.
    function badges() {
      const s = CM.session.boardView(), words = {};
      if (!s) return words;
      const by = {};
      for (const t of s.status || []) if (t.kind !== 'trap') (by[t.at] = by[t.at] || []).push(stInfo(t));
      st.pieces.forEach((node, i) => {
        if (!node) return;
        const list = by[i] || [], key = list.map(x => x.st + x.n + (x.dying ? '!' : '') + (x.hot ? '*' : '')).join('|');
        if (list.length) words[i] = list.map(x => x.label);
        if ((node.dataset.stk || '') === key) return;
        let box = node.querySelector(':scope > .pc__st');
        if (!list.length) { if (box) box.remove(); delete node.dataset.stk; return; }
        if (!box) { box = document.createElement('span'); box.className = 'pc__st'; node.append(box); }
        box.innerHTML = badgeHTML(list);
        node.dataset.stk = key;
      });
      const shown = new Set(trapsShown().map(t => t.at));
      shown.forEach(i => { (words[i] ||= []).push(CM.t('table.st.snare')); });
      st.squares.forEach((b, i) => {
        let m = st.snares[i];
        if (!m && shown.has(i)) {
          m = st.snares[i] = document.createElement('span');
          m.className = 'sq__snare'; m.setAttribute('aria-hidden', 'true'); m.innerHTML = SNARE_MARK;
          b.append(m);
        }
        if (m) m.hidden = !shown.has(i);
      });
      return words;
    }

    // ---------- highlights ----------
    const HINT = {snare: 'table.sq.hint.snare', convert: 'table.sq.hint.convert', fuse: 'table.sq.hint.fuse', place: 'table.sq.hint.place'};
    function paint() {
      const s = CM.session.boardView();
      if (!s) return;
      // Drummer Boy's place phase: the move's squares stay lit and the empty second-rank squares get the card diamond.
      const input = !M.spectator && (!M.humanSeat || myTurn() && (M.phase === 'play' || M.phase === 'place'));
      const placing = input && M.phase === 'place' && M.placing ? M.placing : null;
      const sel = placing || !input ? -1 : M.selected, lm = placing ? {from: placing.from, to: placing.to} : CM.session.moveView();
      const {all, cardOnly} = placing ? {all: [], cardOnly: placing.squares} : input ? CM.session.targets() : {all: [], cardOnly: []};
      const card = input ? CM.session.armed() : null;
      const casting = card === SPLIT_CROWN && myTurn() && M.phase === 'play';
      const casts = casting ? CM.session.castTargets() : [];
      const odds = new Map();
      if (input && myTurn() && s.mode === 'oblivion' && !casting) {
        if (placing) for (const place of placing.squares) odds.set(place, [oblivionChance(s, {t: 'move', ...placing, card, place})]);
        else if (M.phase === 'play') for (const to of all) odds.set(to, oblivionRouteOdds(s, sel, to, card));
      }
      if (input && myTurn() && s.mode === 'oblivion' && M.phase === 'play' &&
          !odds.has(st.oddsSq) && CM.session.canTry(sel, st.oddsSq)) {
        odds.set(st.oddsSq, oblivionRouteOdds(s, sel, st.oddsSq, card));
      }
      st.odds = odds;
      if (!odds.has(st.oddsSq)) st.oddsSq = -1;
      const partner = !placing && !casting && sel >= 0 ? splitPartner(s, sel) : -1;
      const merge = partner >= 0 && myTurn() ? CM.session.mergeTarget() : -1;
      const partnerHint = merge < 0 ? 'table.split.blocked' : all.includes(merge) ? 'table.split.ready-choice' : 'table.split.ready';
      const splitHint = partner < 0 ? '' : CM.t(partnerHint, {sq: square(partner)});
      st.splitHint = casting ? CM.t(sel >= 0 ? 'table.split.choose-landing' :
        casts.length ? 'table.split.choose' : 'table.split.no-queen') : splitHint;
      const duel = !placing && myTurn() && (card && cards[card][0] === 5 ? card === 'duel' : s.mode === 'duel');
      const fightTargets = new Map();
      const duelState = s.mode === 'duel' ? s : {...s, mode: 'duel'};
      if (duel) for (const to of all) {
        if (!contested(duelState, sel, to)) continue;
        const choices = picks(s, sel, to, undefined, card);
        const opens = (choices.length ? choices : [undefined]).map(at => duelOpens(s, sel, to, card, at));
        if (opens.some(Boolean)) fightTargets.set(to, opens.every(Boolean) ? 'table.sq.hint.duel' : 'table.sq.hint.duel.maybe');
      }
      const kingAt = s.b.indexOf(s.turn === 'White' ? 'K' : 'k');
      const check = s.sniperCheck ?? (kingAt >= 0 && threat(s, kingAt, s.turn));
      const cue = tutorial ? CM.session.tutorialCue() : -1;
      const words = badges(), pk = placing ? placing.kind || 'place' : '';
      st.squares.forEach((b, i) => {
        const pick = cardOnly.includes(i) && !!placing;
        // Placement and snare choices are empty after the previewed move.
        const p = pick && (pk === 'place' || pk === 'snare') ? '' : s.b[i];
        const target = all.includes(i), cast = casts.includes(i), movable = myTurn() && CM.session.movable(i);
        const t = b.classList;
        const sealed = blocked(s, i);
        t.toggle('is-sealed', sealed);
        t.toggle('is-last', !!lm && (i === lm.from || lm.outcome !== 'refused' && i === lm.to));
        t.toggle('is-odds', i === st.oddsSq);
        t.toggle('is-sel', i === sel);
        t.toggle('is-dot', target && !p);
        // Love Potion's picks are occupied squares: they take the corner diamond, as a card capture does.
        t.toggle('is-cap', (cast && sel < 0) || (target && !!p) || (pick && !!p));
        t.toggle('is-card', cast || cardOnly.includes(i));
        t.toggle('is-check', check && i === kingAt);
        t.toggle('is-lesson-cue', i === cue);
        t.toggle('is-movable', movable || (M.phase === 'play' && !casting && myTurn() && splitPartner(s, i) >= 0));
        t.toggle('is-target', target || cast || i === merge);
        t.toggle('is-split-partner', i === partner);
        t.toggle('is-merge-target', i === merge);
        t.toggle('is-duel-target', fightTargets.has(i));
        let marker = b.querySelector('.sq__duel');
        if (fightTargets.has(i) && !marker) {
          marker = document.createElement('span'); marker.className = 'sq__duel'; marker.setAttribute('aria-hidden', 'true'); b.append(marker);
        }
        if (marker) marker.hidden = !fightTargets.has(i);
        const who = sealed ? CM.t('table.sq.sealed', {sq: square(i)}) :
          p ? CM.t('table.sq.piece', {sq: square(i), ownerSeat: side(p), kindPiece: p}) : CM.t('table.sq.empty', {sq: square(i)});
        const hint = pick ? CM.t(HINT[pk] || HINT.place) : target ? CM.t(fightTargets.get(i) || (cardOnly.includes(i) ? 'table.sq.hint.card' : 'table.sq.hint.legal')) : '';
        const splitLabel = cast ? CM.t(sel < 0 ? 'table.split.cast' : 'table.split.landing') :
          i === partner ? CM.t(merge < 0 ? 'table.split.partner' : target ? 'table.split.either' : 'table.split.merge') : '';
        const label = [who, i === sel ? CM.t('table.sq.selected') : '', splitLabel, i === merge ? '' : hint,
          odds.has(i) ? oddsText(odds.get(i)) : '',
          i === cue ? CM.t('tutorial.square') : '', ...(words[i] || [])].filter(Boolean).join(CM.t('table.sep'));
        if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
        if (i === sel) b.setAttribute('aria-pressed', 'true');
        else b.removeAttribute('aria-pressed');
      });
      st.pieces.forEach((node, i) => { if (node) node.classList.toggle('is-sel', i === sel); });
      el.table.classList.toggle('is-play', M.phase === 'play' || M.phase === 'place');
      if (placing) cardOnly.forEach(i => st.squares[i].classList.add('is-target'));
      el.table.classList.toggle('is-over', M.phase === 'over');
      el.table.classList.toggle('is-waiting', !!M.seat && M.phase === 'resolving');
      hoverAt(st.hover);
      objective(false);
      details.update();
      if (s.mode === 'oblivion') { objective(false); askText(); }
      status();
      if (tutorial) paintLesson();
    }
    function hoverAt(i) {
      const prev = st.hover;
      if (prev >= 0 && st.pieces[prev]) st.pieces[prev].classList.remove('is-hover');
      st.hover = i;
      if (i >= 0 && fine.matches && st.pieces[i] && st.squares[i].classList.contains('is-movable') && !st.drag) st.pieces[i].classList.add('is-hover');
    }

    // ---------- bars, clocks ----------
    const seatAt = pos => pos === 'bottom' ? st.view.seat : enemy(st.view.seat);
    function clock(pos) {
      if (tutorial) return;
      const B = st.bars[pos], seat = B.seat;
      if (!seat) return;
      const ms = M.clocks[seat] || 0;
      const run = M.spectator ? CM.session.onlineClockSeat() === seat
        : running() && !CM.session.openingClockHeld() && CM.session.activeSeat() === seat;
      // Standard: time banked by Pocket Watch belongs to the seat's next turn, so a waiting clock shows the usual
      // budget plus a "+5 s next turn" pill; the turn itself then starts from the larger budget.
      const base = M.clock === 'move' && M.moveSec ? M.moveSec * 1000 : 0;
      const banked = base && !run && M.phase !== 'over' && ms > base ? ms - base : 0;
      const txt = fmt(banked ? base : ms), note = banked ? CM.t('table.clock.bank', {n: Math.round(banked / 1000)}) : '';
      if (B.time.textContent !== txt) B.time.textContent = txt;
      if (B.bank.textContent !== note) B.bank.textContent = note;
      B.bar.classList.toggle('is-running', run);
      // Standard (per-move budget): only the running seat's last 10 s are low; Classic: under 20 s.
      B.bar.classList.toggle('is-low', !!M.s && (M.clock === 'move' ? run && ms < 10000 : ms < 20000));
    }
    function bars() {
      const winner = M.phase === 'over' ? describe(M.result).winner : null;
      for (const pos of ['top', 'bottom']) {
        const B = st.bars[pos], seat = seatAt(pos);
        if (B.seat !== seat) {
          B.seat = seat;
          B.bar.dataset.seat = seat;
          B.disc.innerHTML = chessman(seat === 'White' ? 'K' : 'k');
        }
        const seatTxt = CM.playerName(seat);
        B.name.dir = 'auto';
        if (B.name.textContent !== seatTxt) B.name.textContent = seatTxt;
        const army = M.s ? CM.session.armyOf(seat) : seat;
        let armyTxt = army && army !== seat ? CM.t(M.s.loanMask ? 'table.army.banners' : 'table.army.treaty', {playArmy: army}) : '';
        if (pos === 'top' && st.grace) armyTxt = CM.t('table.reconnecting', {time: mmss(st.grace - Date.now())});
        if (pos === 'top' && M.mode === 'solo' && M.phase === 'play' && !myTurn()) armyTxt = CM.t('solo.thinking.short');
        if (B.army.textContent !== armyTxt) B.army.textContent = armyTxt;
        B.bar.classList.toggle('is-swapped', !!armyTxt);
        const pts = M.scores[seat] || 0;
        B.pts.textContent = pts ? `+${pts}` : '';
        B.pts.setAttribute('aria-label', CM.t('table.pts.aria', {n: pts}));
        B.bar.classList.toggle('is-winner', winner === seat);
        if (winner === seat) B.name.dataset.winner = CM.t('table.winner');
        clock(pos);
      }
    }

    // ---------- side columns ----------
    function counts() {
      if (M.spectator) return;
      const top = seatAt('top'), bottom = seatAt('bottom');
      const n = (M.hands[top] || []).length, shown = Math.min(n, FAN_MAX);
      el.fan.style.setProperty('--n', shown);
      el.fan.classList.toggle('is-empty', n === 0);
      [...el.fan.children].forEach((c, i) => c.classList.toggle('is-out', i >= shown));
      el.oppN.textContent = String(n); el.oppWord.textContent = CM.t('table.cards', {n});
      const cpuDeck = (M.decks[top] || []).length;
      const solo = M.mode === 'solo';
      el.cpuDeck.hidden = !solo;
      el.cpuDeck.textContent = solo ? CM.t('solo.deck.short', {n: cpuDeck}) : '';
      if (solo) el.handStack.setAttribute('role', 'img');
      else el.handStack.removeAttribute('role');
      el.handStack.setAttribute('aria-label', CM.t(solo ? 'solo.counts' : 'table.opp.hand', {ownerSeat: top, n, deck: cpuDeck}));
      const d = (M.decks[bottom] || []).length;
      [...el.pile.children].forEach((c, i) => c.classList.toggle('is-out', i >= Math.min(d, 3)));
      el.pile.classList.toggle('is-empty', d === 0);
      el.deckN.textContent = String(d); el.deckWord.textContent = CM.t('table.deck.in');
      el.deckStack.setAttribute('aria-label', CM.t('table.deck.left', {n: d}));
    }
    const KICKER = {objective: 'table.obj.kicker', world: 'table.obj.world', over: 'result.over', card: 'table.obj.selected', split: 'effects.title'};
    el.ruleDetails.addEventListener('click', () => {
      if (el.ruleDetails.dataset.ruleId === SPLIT_CROWN) {
        if (CM.session.arm(-1)) setRoving(st.roving, true);
      } else CM.inspect(el.ruleDetails.dataset.ruleId);
    });
    function objective(animate) {
      let mode = 'objective', title = CM.t('table.obj.checkmate'), text = CM.t('table.obj.checkmate.text'), rule;
      if (M.phase === 'over' && M.result) {
        const r = describe(M.result);
        mode = 'over'; title = r.headline; text = r.lead;
      } else if (M.phase === 'play' && st.splitHint) {
        if (CM.session.armed() === SPLIT_CROWN) rule = SPLIT_CROWN;
        mode = rule ? 'card' : 'split'; title = CM.cardName(SPLIT_CROWN); text = st.splitHint;
      } else {
        const card = !M.humanSeat || myTurn() ? CM.session.armed() : null;
        const power = M.phase === 'play' && !card && M.s ? powerAt(CM.session.boardView(), M.selected) : null;
        rule = M.s?.mode === 'oblivion' ? 'oblivion' : ['duel', 'potion', 'dragon', NUCLEAR_BOMB].includes(card) ? card : M.s?.mode === 'duel' ? 'duel' : null;
        if (rule) {
          mode = card === rule ? 'card' : 'world';
          title = CM.cardName(rule);
          text = rule === 'oblivion' ? (M.phase === 'resolving' && M.lastMove?.outcome === 'refused' ? CM.t('table.oblivion.refused')
            : M.phase === 'play' && st.odds?.has(st.oddsSq) ? CM.t('table.oblivion.confirm', {odds: oddsText(st.odds.get(st.oddsSq))})
            : M.phase === 'play' && st.odds?.size ? CM.t('table.oblivion.preview') : CM.cardText(rule))
            : rule === NUCLEAR_BOMB ? CM.t('table.bomb.preview') : CM.rulePreview(rule);
        } else if (M.s && cards[M.s.mode]) {
          mode = 'world'; title = CM.cardName(M.s.mode); text = CM.cardText(M.s.mode);
        }
        if (power && !st.odds?.has(st.oddsSq)) text = CM.cardHelp.powerLabel(power);
      }
      const kicker = CM.t(KICKER[mode]);
      const key = [mode, kicker, title, text].join('|');
      if (key === st.objKey) return;
      const first = !st.objKey;
      st.objKey = key;
      el.objKicker.textContent = kicker; el.objTitle.textContent = title; el.objText.textContent = text;
      el.obj.classList.toggle('is-world', mode === 'world');
      el.obj.classList.toggle('has-rule-preview', !!rule || (M.phase === 'play' && !!st.splitHint));
      el.ruleDetails.hidden = !rule;
      el.ruleDetails.dataset.ruleId = rule || '';
      el.ruleDetails.textContent = CM.t(rule === SPLIT_CROWN ? 'table.ask.back' : 'table.details');
      el.obj.classList.toggle('is-over', mode === 'over');
      if (!animate || first) return;
      if (reduced()) el.obj.animate([{opacity: .4}, {opacity: 1}], {duration: 150});
      else {
        el.obj.animate([{transform: 'scale(1)'}, {transform: 'scale(1.06)', offset: .35}, {transform: 'scale(1)'}],
          {duration: 520, easing: CM.motion.ease.inPlace});
        el.obj.animate([{opacity: 0}, {opacity: 1, offset: .3}, {opacity: 0}], {duration: 900, pseudoElement: '::after'});
      }
    }
    function format() {
      el.format.textContent = M.spectator ? CM.t('online.watch.watching') : CM.settings.label(M);
    }
    function status() {
      // Control aura: Borrowed Banners breathes while its loan runs, a Treaty glows steady; it fades when the swap ends.
      // Pass & Play holds it while the move resolves and under the curtain, so the change happens on reveal where it is seen.
      if (CM.session.playerSeat() || (M.phase !== 'handoff' && M.phase !== 'resolving')) {
        el.board.classList.toggle('is-loan', !!(M.s && M.s.loanMask));
        el.board.classList.toggle('is-treaty', !!(M.s && M.s.swapped && !M.s.loanMask));
      }
      if (tutorial) return; // the lesson announces each instruction through its own status region
      let t = '';
      const player = CM.session.playerSeat(), played = M.phase === 'resolving' && (M.spectator || (player && M.lastMove?.seat !== player)) && M.lastMove?.card;
      if (M.phase === 'over') { const r = describe(M.result); t = r.detail ? CM.t('table.status.over', {headline: r.headline, detail: r.detail}) : CM.t('table.status.over.bare', {headline: r.headline}); }
      else if (M.phase === 'resolving' && M.lastMove?.outcome === 'refused') t = CM.t('table.oblivion.refused');
      else if (st.odds?.has(st.oddsSq)) t = CM.t('table.oblivion.confirm', {odds: oddsText(st.odds.get(st.oddsSq))});
      else if (played === 'sniper') t = CM.t('table.sniper.played');
      else if (played) t = CM.t('table.played.by', {player: CM.playerName(M.lastMove.seat), playedCard: played});
      else if (M.spectator && M.phase === 'duel') t = CM.t('moments.duel.waiting', {waitSeat: M.fight?.chooser});
      else if (M.seat && M.phase === 'resolving') t = CM.t('table.status.wait');
      else if (M.humanSeat && M.phase === 'play' && !myTurn()) t = CM.t('solo.thinking', {turnArmy: M.s.turn});
      else if (M.s && M.phase === 'play') t = st.splitHint || CM.t('table.status.move', {moverSeat: CM.session.activeSeat(), turnArmy: M.s.turn});
      if (el.status.textContent !== t) el.status.textContent = t;
    }
    // Orientation follows the active army; only changes when hidden (handoff) or on start.
    function adoptView() {
      if (!M.s) return;
      // A fixed seat follows its own army; Pass & Play follows the active army.
      const player = CM.session.playerSeat(), own = player && CM.session.armyOf(player);
      const army = M.spectator ? 'White' : own || M.s.turn;
      const seat = M.spectator ? controller(M.s, army) : player || CM.session.activeSeat() || army;
      const changed = army !== st.view.army;
      st.view = {army, seat};
      if (changed) {
        orient();
        st.roving = fromCell(7, 0);
        st.squares.forEach((b, i) => { b.tabIndex = i === st.roving ? 0 : -1; });
      }
      bars(); counts();
    }

    // ---------- input ----------
    const sqOf = t => { const b = t && t.closest && t.closest('[data-sq]'); return b && el.board.contains(b) ? Number(b.dataset.sq) : -1; };
    el.board.addEventListener('click', e => {
      if (st.swallow) { st.swallow = false; return; }
      const i = sqOf(e.target);
      if (i < 0) return;
      setRoving(i, false);
      if (M.phase === 'place') { if (M.placing?.squares.includes(i) && !previewOdds(i)) CM.session.place(i); return; }
      selectSquare(i);
    });
    function previewOdds(i) {
      if (st.oddsSq === i || (!st.odds?.has(i) &&
          !(M.s?.mode === 'oblivion' && M.phase === 'play' && CM.session.canTry(M.selected, i)))) return false;
      st.oddsSq = i;
      paint();
      return true;
    }
    function selectSquare(i, choice) {
      if (!choice && previewOdds(i)) return;
      const accepted = CM.session.select(i, choice);
      if (accepted && M.seat && M.phase === 'resolving') paint();
      if (tutorial && M.phase === 'play' && i !== M.selected && !hint.hidden) {
        showHint(true);
      }
    }
    el.askBack.addEventListener('click', () => CM.session.place(null));
    function setRoving(i, focus) {
      if (st.roving !== i) { st.squares[st.roving].tabIndex = -1; st.roving = i; st.squares[i].tabIndex = 0; }
      if (focus) st.squares[i].focus({preventScroll: true});
    }
    // Escape cancels a drag, else deselects the selected piece (only when no dialog is open).
    function onEscape(e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return; // i18n-ok: key name
      const dlg = document.getElementById('dialog');
      if (dlg && dlg.open) return;
      if (st.drag) { e.preventDefault(); cancelDrag(); return; }
      if (M.phase === 'place') { e.preventDefault(); CM.session.place(null); return; }
      if (M.phase === 'play' && CM.session.armed() === SPLIT_CROWN) { e.preventDefault(); CM.session.arm(-1); return; }
      if (M.phase === 'play' && M.selected >= 0) { e.preventDefault(); CM.session.select(M.selected); }
    }
    document.addEventListener('keydown', onEscape);
    st.offs.push(() => document.removeEventListener('keydown', onEscape));
    el.board.addEventListener('keydown', e => {
      const i = sqOf(e.target);
      const d = {ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1]}[e.key];
      if (i < 0 || !d) return;
      e.preventDefault();
      const {r, c} = cell(i);
      const nr = Math.min(7, Math.max(0, r + d[0])), nc = Math.min(7, Math.max(0, c + d[1]));
      setRoving(fromCell(nr, nc), true);
    });
    el.board.addEventListener('pointerdown', e => {
      if (e.button !== 0 || M.phase !== 'play' || st.drag || !myTurn()) return;
      const i = sqOf(e.target);
      if (i < 0 || !st.pieces[i] || !CM.session.movable(i)) return;
      st.drag = {from: i, x: e.clientX, y: e.clientY, id: e.pointerId, on: false};
    });
    el.board.addEventListener('pointermove', e => {
      if (e.pointerType === 'mouse' && !st.drag) { const i = sqOf(e.target); if (i !== st.hover) hoverAt(i); }
      if (M.phase === 'place') { const i = sqOf(e.target); ghostAt(M.placing && M.placing.squares.includes(i) ? i : -1); }
      const d = st.drag;
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.on) {
        if (Math.hypot(dx, dy) < 3) return;
        d.on = true;
        try { el.board.setPointerCapture(e.pointerId); } catch {}
        if (M.selected !== d.from) CM.session.select(d.from);
        hoverAt(-1);
        if (st.pieces[d.from]) st.pieces[d.from].classList.add('is-drag');
      }
      const node = st.pieces[d.from];
      if (node && M.phase === 'play') {
        const to = sqAt(e.clientX, e.clientY);
        const aiming = st.squares[to]?.classList.contains('is-target') && ranged(CM.session.boardView(), d.from, to, CM.session.armed());
        node.style.transform = aiming ? '' : `translate(${dx}px, ${dy}px)`;
      }
    });
    // Snap the dragged piece home (animated unless reduced motion) and forget the drag.
    function snapHome(node, animate = true) {
      if (!node) return;
      if (node.isConnected && node.style.transform) {
        const from = node.style.transform;
        node.style.transform = '';
        if (animate && !reduced()) node.animate([{transform: from}, {transform: 'none'}], {duration: 120, easing: CM.motion.ease.inPlace});
      }
      node.classList.remove('is-drag');
    }
    function cancelDrag() {
      const d = st.drag;
      st.drag = null;
      if (!d) return;
      try { if (el.board.hasPointerCapture(d.id)) el.board.releasePointerCapture(d.id); } catch {}
      if (d.on) { st.swallow = true; later(() => { st.swallow = false; }, 0); }
      for (const node of el.piecesBox.querySelectorAll('.pc.is-drag')) snapHome(node);
    }
    function endDrag(e, cancel) {
      const d = st.drag;
      if (!d || e.pointerId !== d.id) return;
      if (cancel || !d.on) { cancelDrag(); return; }
      st.drag = null;
      st.swallow = true;
      later(() => { st.swallow = false; }, 0);
      const node = st.pieces[d.from];
      const to = sqAt(e.clientX, e.clientY);
      if (to >= 0 && to !== d.from && M.phase === 'play' && M.selected === d.from &&
          (CM.session.targets().all.includes(to) || CM.session.mergeTarget() === to || CM.session.canTry(d.from, to))) {
        // A ranged drop aims from the origin. Restore that square before any preview or effects.
        if (ranged(CM.session.boardView(), d.from, to, CM.session.armed())) snapHome(node, false);
        selectSquare(to);
      }
      snapHome(node);
    }
    el.board.addEventListener('pointerup', e => endDrag(e, false));
    el.board.addEventListener('pointercancel', e => endDrag(e, true));
    el.board.addEventListener('lostpointercapture', e => {
      // A touch's starting square can lose its implicit capture when the board takes over.
      if (e.target === el.board && st.drag && e.pointerId === st.drag.id) cancelDrag();
    });
    el.board.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !st.drag) hoverAt(-1); ghostAt(-1); });

    // ---------- Drummer Boy placement (M3 stage 2) ----------
    // A faint pawn on the hovered square, the moving piece shown on its destination, and the prompt.
    function ghostAt(i) {
      const kind = M.placing ? M.placing.kind || 'place' : 'place';
      if (i < 0 || M.phase !== 'place' || kind === 'convert' || kind === 'fuse') { if (st.ghost) st.ghost.hidden = true; return; }
      if (!st.ghost) {
        st.ghost = document.createElement('span');
        st.ghost.className = 'pc is-ghost';
        st.ghost.setAttribute('aria-hidden', 'true');
        el.piecesBox.append(st.ghost);
      }
      const p = kind === 'snare' ? 'snare' : M.s.turn === 'White' ? 'P' : 'p';
      if (st.ghost.dataset.p !== p) { st.ghost.dataset.p = p; st.ghost.innerHTML = p === 'snare' ? SNARE_MARK : `<span class="pc__g">${chessman(p)}</span>`; }
      place(st.ghost, i);
      st.ghost.hidden = false;
    }
    function startPreview(d) {
      endPreview(true);
      if (ranged(CM.session.boardView(), d.from, d.to, CM.session.armed())) return;
      const node = st.pieces[d.from], cap = st.pieces[d.to];
      if (!node) return;
      place(node, d.to);
      if (cap) cap.classList.add('is-previewed');
      st.preview = {from: d.from, to: d.to, node, cap};
    }
    // back: return the piece to its square (Back, a refused online move, a duel); otherwise the move commits.
    function endPreview(back) {
      const P = st.preview;
      ghostAt(-1);
      if (!P) return;
      st.preview = null;
      if (P.cap) P.cap.classList.remove('is-previewed');
      if (back && st.pieces[P.from] === P.node) place(P.node, P.from);
    }
    // kind -> [card id (its name is the title), prompt key]
    const PICK = {place: ['drummer', 'table.ask.place'], snare: ['snare', 'table.ask.snare'], convert: ['potion', 'table.ask.convert'], fuse: ['dragon', 'table.ask.fuse']};
    function askText() {
      if (!st.pick) return;
      el.askTitle.textContent = CM.cardName(st.pick[0]);
      el.askText.textContent = M.phase === 'place' && st.odds?.has(st.oddsSq)
        ? CM.t('table.oblivion.confirm', {odds: oddsText(st.odds.get(st.oddsSq))}) : CM.t(st.pick[1]);
    }
    function ask(show, kind) {
      if (show) { st.pick = PICK[kind] || PICK.place; askText(); }
      if (el.ask.hidden === !show) return;
      el.ask.hidden = !show;
      if (show && !reduced()) el.ask.animate([{opacity: 0, translate: '0 8px'}, {opacity: 1, translate: 'none'}], {duration: 200, easing: CM.motion.ease.enter});
    }

    // ---------- Laws: Pandemonium (M3 stage 2) and the Unhinged table (docs/design/table-rules.md) ----------
    const lawTable = () => !!M.s && (M.s.mode === 'chaos' || M.s.table === 'unhinged');
    // Wide: a panel under the objective, newest first, 6 rows at most ("+N more" opens the sheet).
    // Compact and portrait: a pill in the objective that opens the sheet.
    function laws(animate) {
      const L = lawTable() ? M.s.laws || [] : null;
      el.laws.hidden = !L; el.lawsPill.hidden = !L;
      if (!L) { st.lawKey = null; return; }
      const key = L.join(',');
      if (key === st.lawKey) return;
      const grew = st.lawKey !== null && L.length > 0 && L[L.length - 1] !== st.lawKey.split(',').pop(); // a new law, added or replacing
      st.lawKey = key;
      el.lawsN.textContent = String(L.length);
      el.lawsEmpty.hidden = L.length > 0;
      const newest = L.slice().reverse(), shown = newest.length > 6 ? newest.slice(0, 5) : newest;
      el.llist.replaceChildren(...shown.map((id, k) => {
        const li = document.createElement('li');
        li.className = 'tbl__law' + (k === 0 ? ' is-latest' : '');
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'tbl__law-btn';
        const by = st.lawBy[id];
        b.innerHTML = `<i class="tbl__law-gem" data-rank="${cards[id][0]}" aria-hidden="true"></i><span class="tbl__law-name">${CM.esc(CM.cardName(id))}</span>` +
          (by ? `<i class="tbl__law-dot" data-army="${by}" aria-hidden="true"></i>` : '');
        b.setAttribute('aria-label', by ? CM.t('table.law.aria.from', {lawCard: id, fromArmy: by}) : CM.t('table.law.aria', {lawCard: id}));
        b.addEventListener('click', () => { if (typeof CM.inspect === 'function') CM.inspect(id); });
        li.append(b);
        return li;
      }));
      if (newest.length > shown.length) {
        const li = document.createElement('li'), b = document.createElement('button');
        li.className = 'tbl__law'; b.type = 'button'; b.className = 'tbl__law-btn tbl__law-more';
        b.textContent = CM.t('table.law.more', {n: newest.length - shown.length});
        b.addEventListener('click', openLaws);
        li.append(b); el.llist.append(li);
      }
      el.lawsGems.innerHTML = newest.slice(0, 4).map(id => `<i data-rank="${cards[id][0]}"></i>`).join('');
      el.lawsPillN.textContent = CM.t('table.laws.count', {n: L.length});
      el.lawsPill.setAttribute('aria-label', CM.t('table.laws.pill', {n: L.length}));
      if (animate && grew) {
        const row = el.llist.firstChild, target = el.laws.offsetParent ? row : el.lawsPill;
        if (target) target.animate(reduced() ? [{opacity: .4}, {opacity: 1}] : [{opacity: 0, transform: 'translateY(-6px)'}, {opacity: 1, transform: 'none'}],
          {duration: reduced() ? 150 : 320, easing: CM.motion.ease.enter});
      }
    }
    function openLaws() {
      const L = (M.s && M.s.laws || []).slice().reverse();
      const body = document.createElement('div');
      body.className = 'tbl-lawsheet';
      const p = document.createElement('p');
      const unhinged = !!M.s && M.s.table === 'unhinged';
      p.textContent = CM.t(L.length ? (unhinged ? 'table.laws.sheet.unhinged' : 'table.laws.sheet') : (unhinged ? 'table.laws.empty.unhinged' : 'table.laws.empty'));
      const ul = document.createElement('ul');
      for (const id of L) {
        const li = document.createElement('li');
        li.innerHTML = `<i class="tbl__law-gem" data-rank="${cards[id][0]}" aria-hidden="true"></i><span><b>${CM.esc(CM.cardName(id))}</b><span>${CM.esc(CM.cardText(id))}</span></span>`;
        ul.append(li);
      }
      body.append(p, ul);
      CM.shell.dialog({title: CM.t('table.laws.title'), body, dismissible: true, className: 'tbl-lawsheet-dialog', actions: [{label: CM.t('shell.close'), kind: 'primary'}]});
    }
    el.lawsPill.addEventListener('click', openLaws);

    // The menu button also carries data-resign: Resign lives in the pause menu it opens.
    q('[data-menu]').addEventListener('click', () => {
      if (CM.moments && typeof CM.moments.pause === 'function') { CM.moments.pause(); return; }
      CM.shell.dialog({title: CM.t('table.pause.title'), dismissible: true, actions: [
        {label: CM.t('table.pause.resume'), kind: 'primary'},
        {label: CM.t('table.pause.resign'), kind: 'danger', onClick: () => { CM.session.resign(); }},
        {label: CM.t('table.pause.quit'), kind: 'quiet', onClick: () => { if (M.seat && CM.online) CM.online.leave(); CM.session.quit(); CM.shell.go('title'); }}
      ]});
    });

    // ---------- bus ----------
    function closeMergeChoice() {
      if (st.mergeChoice) st.mergeChoice.close();
      st.mergeChoice = null;
    }
    const soloAt = (token, phase) => el.table.isConnected && M.phase === phase && CM.session.soloCurrent(token);
    function startSoloPresentation() {
      const token = CM.session.soloToken(), seat = M.humanSeat, world = M.s.mode;
      later(() => {
        if (!soloAt(token, 'opening')) return;
        CM.moments.introSolo(seat, () => {
          if (soloAt(token, 'opening')) CM.moments.soloWorld(world, true, null, () => {
            if (soloAt(token, 'opening')) CM.session.readySolo(token);
          });
        });
      }, 0);
    }
    function reset() {
      el.table.classList.toggle('is-solo', M.mode === 'solo');
      closeMergeChoice();
      cancelDrag();
      st.swallow = false;
      clearTimers();
      st.covered = false;
      details.close();
      st.objKey = ''; st.lawKey = null; st.lawBy = {};
      endPreview(false); ask(false);
      st.pieces.forEach(node => { if (node) node.remove(); });
      st.pieces = new Array(64).fill(null);
      adoptView(); reconcile(null, false);
      format(); objective(false); laws(false); paint(); status();
      if (tutorial) {
        setRoving(CM.session.tutorialCue(), false);
        lessonTitle.focus({preventScroll: true});
      }
      if (M.mode === 'solo' && M.phase === 'opening') startSoloPresentation();
    }
    const on = (name, fn) => st.offs.push(CM.bus.on(name, fn));
    on('start', reset);
    // Language switch (i18n.md section 2): the persistent DOM stays; only the text pass runs again. Board and clocks
    // are untouched.
    on('lang', () => {
      labels(); st.lawKey = null; format(); objective(false); laws(false); bars(); counts(); status(); askText();
      paint();
    });
    on('select', () => { st.oddsSq = -1; if (M.phase !== 'place') { endPreview(true); ask(false); } paint(); });
    on('merge-choice', ({from, to}) => {
      const position = M.s, held = M.held;
      const choose = choice => {
        if (M.s !== position || M.selected !== from || M.held !== held) return;
        selectSquare(to, choice);
      };
      const body = document.createElement('p');
      body.textContent = CM.t('table.split.choice.text', {sq: square(to)});
      const handle = st.mergeChoice = CM.shell.dialog({title: CM.t('table.split.choice'), body, actions: [
        {label: CM.t('table.split.merge-button'), onClick: () => choose('merge')},
        {label: CM.t('table.split.swap-button'), onClick: () => choose('swap')},
        {label: CM.t('table.ask.back'), autofocus: true}
      ]});
      handle.closed.then(() => { if (st.mergeChoice === handle) st.mergeChoice = null; });
    });
    on('place', d => { st.oddsSq = -1; startPreview(d); ask(true, d.kind); paint(); });
    on('arm', () => { st.oddsSq = -1; paint(); });
    on('promote', () => { paint(); bars(); });
    on('clock', d => {
      const pos = d && d.seat === st.bars.top.seat ? 'top' : d && d.seat === st.bars.bottom.seat ? 'bottom' : null;
      if (pos) clock(pos); else { clock('top'); clock('bottom'); }
    });
    on('move', d => {
      const token = CM.session.settleToken();
      const beat = reduced() ? 150 : d.card ? 480 : 260;
      if (token) cancelDrag();
      closeMergeChoice();
      const preview = st.preview;
      // When Drummer Boy refills the starting square, the pawn there is a new piece.
      const replacedAtSource = d.piece?.toLowerCase() === 'p' && d.card === 'drummer' && d.outcome !== 'defended' &&
        CM.session.boardView().b[d.to] === d.piece && M.lastMove?.effects?.some(e => e.kind === 'place' && e.at === d.from);
      const restorePreview = preview && (preview.from !== d.from || preview.to !== d.to ||
        !replacedAtSource && CM.session.boardView().b[preview.from] === preview.node.dataset.p);
      const view = !d.hidden && CM.fx?.enabled() && CM.fx.prepare(d, st.pieces, !!preview && !restorePreview, cell);
      endPreview(restorePreview); ask(false);
      if (d.card && M.s && M.s.mode === 'chaos' && (M.s.laws || []).includes(d.card) && !st.lawBy[d.card]) st.lawBy[d.card] = d.army;
      if (d.card && M.s && M.s.table === 'unhinged' && M.s.lastMove && M.s.lastMove.law) st.lawBy[d.card] = d.army;
      reconcile(d.outcome === 'refused' || d.hidden ? null : d, !d.hidden && (!view || view.glide || view.ranged), replacedAtSource);
      if (view) view.nodes = st.pieces;
      laws(true);
      objective(true);
      paint(); bars(); counts(); status();
      const mine = CM.session.playerSeat();
      if (mine && M.lastMove?.timeout) CM.shell.toast(d.seat === mine ? CM.t('table.toast.timeout.you')
        : M.humanSeat ? CM.t('solo.timeout') : CM.t('table.toast.timeout.other', {timeSeat: d.seat}));
      if (tutorial) {
        later(async () => {
          await CM.fx?.boardIdle();
          if (el.table.isConnected) CM.session.settle(token);
        }, beat);
        return;
      }
      if (!token) { later(() => CM.session.settle(token), beat); return; }
      const {world, replaced} = M.lastMove;
      CM.moments.afterSoloDuel(() => {
        if (!soloAt(token, 'resolving')) return;
        later(async () => {
          await CM.fx?.boardIdle();
          if (!soloAt(token, 'resolving')) return;
          CM.moments.soloWorld(world, false, replaced, () => {
            if (soloAt(token, 'resolving')) {
              adoptView();
              CM.session.settle(token);
            }
          });
        }, beat);
      });
    });
    on('solo-ready', ({seat, token}) => {
      if (!soloAt(token, 'play')) return;
      adoptView(); paint();
      if (seat !== CM.session.playerSeat()) CM.solo.playTurn();
    });
    on('world', () => objective(true));
    on('duel', () => { if (M.spectator) { bars(); status(); } });
    // Online there is no curtain: say what the other seat's card did (a stolen card is named to its owner).
    const NEW_FX = new Set(['trap', 'spring', 'die', 'convert', 'defect', 'grow', 'fuse', 'burn', 'scorch', 'shot']); // sentences that stand alone, for both seats
    on('effect', e => {
      const mine = CM.session.playerSeat();
      if (!mine || !e || !CM.moments || typeof CM.moments.effectText !== 'function') return;
      const mover = M.lastMove && M.lastMove.seat;
      if (e.kind === 'discard' && e.seat === mine && e.id) CM.shell.toast(CM.t('table.toast.pickpocket', {lostCard: e.id}));
      else if (NEW_FX.has(e.kind)) { const t = CM.moments.effectText(e); if (t) CM.shell.toast(CM.t('table.toast.effect', {text: t})); }
      else if (mover && mover !== mine) { const t = CM.moments.effectText(e); if (t) CM.shell.toast(CM.t('table.toast.effect.by', {moverSeat: mover, text: t})); }
    });
    // Online there is no curtain: every world die roll is a toast for both seats (docs/design/chaos-activation.md).
    on('draw', d => {
      counts();
      if (CM.session.playerSeat() && d && d.roll) CM.shell.toast(d.roll.woke && cards[d.roll.woke] ? CM.t('table.toast.roll.wake', {rollSeat: d.seat, die: d.roll.die, wakeCard: d.roll.woke}) : CM.t('table.toast.roll.none', {rollSeat: d.seat, die: d.roll.die}));
    });
    on('illegal', () => { if (myTurn()) CM.shell.toast(CM.t('online.err.illegal')); });
    on('duel', () => { details.close(); endPreview(true); ask(false); reconcile(null, false); paint(); bars(); });
    on('handoff', () => {
      details.close(); reconcile(null, false);
      paint(); bars(); status();
      // Under the duel layer the board keeps the mover's view: it shows the result before the curtain flips it.
      if (st.covered && st.coverKind !== 'duel') { adoptView(); paint(); }
    });
    // Moments emits 'cover' when an opaque layer fully covers the table and when it has gone.
    // The board flips only while covered; otherwise the flip happens on 'reveal' (curtain still up).
    on('cover', d => {
      st.covered = !!(d && d.covered); st.coverKind = st.covered ? d.kind : null;
      if (st.covered && M.phase === 'handoff' && d.kind !== 'duel') { adoptView(); paint(); }
    });
    on('reveal', () => {
      adoptView(); reconcile(null, false); paint(); objective(true); laws(false); status();
    });
    on('settled', () => {
      adoptView(); paint(); status();
      if (tutorial && M.phase === 'complete') lessonTitle.focus({preventScroll: true});
    });
    // Online: the opponent's reconnect countdown rides in the opponent bar's second line.
    function graceTick() {
      const o = CM.online && CM.online.state ? CM.online.state() : null, lob = o && o.lobby, mine = M.seat;
      const other = mine ? (mine === 'White' ? 'Black' : 'White') : null;
      const g = other && lob && lob.seats && lob.seats[other] && lob.seats[other].connected === false && o.state !== 'closed' ? lob.seats[other].graceUntil : null;
      const next = g && g > Date.now() ? g : 0;
      if (next !== st.grace) { st.grace = next; bars(); }
      else if (next) bars();
    }
    on('net', d => {
      graceTick();
      if (d && d.error && M.seat && d.state !== 'closed') { // a closed room gets moments' own dialog
        const copy = CM.screens && CM.screens.online && CM.screens.online.copy;
        CM.shell.toast((copy && copy(d.error.code)) || CM.t('net.problem')); // never the server's English message
      }
    });
    st.graceTimer = setInterval(() => { if (st.grace) graceTick(); }, 1000);
    on('over', () => {
      closeMergeChoice();
      if (M.humanSeat) cancelDrag();
      endPreview(false); ask(false);
      paint(); bars(); objective(true); status();
    });

    // ---------- hooks ----------
    ui = {el, st};
    orient();
    st.roving = fromCell(7, 0);
    st.squares[st.roving].tabIndex = 0;
    if (M.spectator) {
      q('[data-hand-open]').hidden = true;
      el.hand.hidden = el.handStack.hidden = el.deckStack.hidden = true;
    } else st.hand = CM.hand && CM.hand.mount ? CM.hand.mount(el.hand, q('[data-hand-open]')) : null;
    if (tutorial) {
      if (!CM.session.startTutorial()) later(() => CM.shell.go('title'), 0);
    } else if (M.s) {
      adoptView(); reconcile(null, false);
      format(); objective(false); laws(false); paint(); status();
      if (M.humanSeat && M.phase === 'opening') startSoloPresentation();
    }
    st.cleanup = () => { closeMergeChoice(); details.destroy(); clearTimers(); clearInterval(st.graceTimer); };
    if (!tutorial && document.documentElement.classList.contains('is-portrait') && matchMedia('(pointer: coarse)').matches && !rotateHinted) {
      rotateHinted = true;
      later(() => CM.shell.toast(CM.t('table.toast.rotate')), 600);
    }
  }
  CM.oblivionOddsText = oddsText;

  function unmount() {
    if (!ui) return;
    const {st} = ui;
    st.offs.forEach(off => off());
    st.offs = [];
    st.cleanup();
    if (st.hand && st.hand.unmount) { try { st.hand.unmount(); } catch (e) { CM.report && CM.report(e); } }
    st.hand = null;
    ui = null;
    if (CM.match.humanSeat) CM.session.quit();
  }

  CM.screens.table = {mount, unmount, beforeLeave() {
    // Stop the script before a route transition can defer unmounting the table.
    if (CM.match.mode === 'tutorial') CM.session.quit();
  }};
  CM.table = {
    squareRect: sq => ui && ui.st.squares[sq] ? ui.st.squares[sq].getBoundingClientRect() : null,
    boardRect: () => ui ? ui.el.board.getBoundingClientRect() : null,
    handHost: () => ui ? ui.el.hand : null
  };
})();
