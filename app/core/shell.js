'use strict';
// CM.shell: screen router, dialog, toast, fullscreen, viewport classes and the clock loop.
// CM.motion: reduced-motion query, motion tokens and a WAAPI FLIP helper (transform only).
// Screens register as CM.screens[name] = {mount(root, params), unmount(), beforeLeave?()}.
// Overlay layers that live for the whole app (moments) register as CM.layers[name] = {mount(root), unmount()}.
CM.screens = CM.screens || {};
CM.layers = CM.layers || {};
(function () {
  const html = document.documentElement;
  const emit = (name, detail) => CM.bus.emit(name, detail);

  // ---------- motion ----------
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const motion = {
    reduced: () => reducedQuery.matches,
    dur: {press: 100, hover: 150, select: 150, slide: 200, card: 360, flip: 400, curtain: 360, screen: 240, title: 500, fade: 150},
    ease: {enter: 'cubic-bezier(0.05,0.7,0.1,1)', exit: 'cubic-bezier(0.3,0,0.8,0.15)', inPlace: 'cubic-bezier(0.2,0,0,1)'},
    // First, Last, Invert, Play. Measures els, runs mutate(), animates each moved element
    // from its old box to its new one. Resolves when all animations finish.
    flip(els, mutate, options) {
      const o = options || {};
      const list = [...(els || [])].filter(el => el && el.nodeType === 1);
      if (motion.reduced()) { if (mutate) mutate(); return Promise.resolve(); }
      // First is measured where the element is drawn now (mid-animation if one is running),
      // then the running FLIP is cancelled so Last is measured without it.
      const first = new Map(list.map(el => [el, el.getBoundingClientRect()]));
      for (const el of list) for (const a of el.getAnimations()) if (a.id === 'cm-flip') a.cancel();
      if (mutate) mutate();
      const running = [];
      for (const [el, a] of first) {
        if (!el.isConnected) continue;
        const b = el.getBoundingClientRect();
        if (!b.width || !b.height || !a.width || !a.height) continue;
        const dx = (a.left + a.width / 2) - (b.left + b.width / 2), dy = (a.top + a.height / 2) - (b.top + b.height / 2);
        const sx = a.width / b.width, sy = a.height / b.height;
        if (Math.abs(dx) < .5 && Math.abs(dy) < .5 && Math.abs(sx - 1) < .01 && Math.abs(sy - 1) < .01) continue;
        const base = getComputedStyle(el).transform, end = base && base !== 'none' ? base : 'none';
        const animation = el.animate([
          {transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})${end === 'none' ? '' : ' ' + end}`},
          {transform: end}
        ], {duration: o.duration || motion.dur.slide, easing: o.easing || motion.ease.inPlace});
        animation.id = 'cm-flip';
        running.push(animation.finished.catch(() => {}));
      }
      return Promise.all(running).then(() => {});
    },
    // Gliding selection: one .glide-thumb behind a group's buttons eases to whichever button is
    // pressed (aria-pressed / aria-checked = "true"). Watches the attribute, so screens only keep
    // setting aria-pressed. Resizes place it without motion. Returns a dispose function.
    glide(group) {
      const thumb = document.createElement('span');
      thumb.className = 'glide-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      group.prepend(thumb);
      group.classList.add('has-glide');
      let shown = false;
      const place = animate => {
        const on = [...group.children].find(b => b !== thumb && (b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true'));
        if (!on || !on.offsetWidth) { thumb.style.opacity = '0'; shown = false; return; }
        const instant = !animate || !shown || motion.reduced();
        if (instant) thumb.classList.add('is-instant');
        const s = thumb.style;
        s.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
        s.width = on.offsetWidth + 'px';
        s.height = on.offsetHeight + 'px';
        s.opacity = '1';
        if (instant) { void thumb.offsetWidth; thumb.classList.remove('is-instant'); }
        shown = true;
      };
      const mo = new MutationObserver(() => place(true));
      mo.observe(group, {subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-checked']});
      const ro = new ResizeObserver(() => place(false));
      ro.observe(group);
      place(false);
      return () => { mo.disconnect(); ro.disconnect(); };
    }
  };
  CM.motion = motion;

  // ---------- viewport classes ----------
  let viewportKind = '';
  function viewport() {
    const w = innerWidth, h = innerHeight;
    const kind = h > w ? 'portrait' : h >= 600 ? 'wide' : 'compact';
    if (kind === viewportKind) return;
    viewportKind = kind;
    for (const k of ['wide', 'compact', 'portrait']) html.classList.toggle('is-' + k, k === kind);
    emit('viewport', {kind});
  }
  addEventListener('resize', viewport);
  addEventListener('orientationchange', viewport);
  if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', viewport);
  viewport();

  // ---------- router ----------
  let current = null, transition = null, goSeq = 0;
  const root = () => document.getElementById('screen');
  function go(name, params) {
    const next = CM.screens[name];
    if (!next) return Promise.reject(new Error('Unknown screen ' + name)); // i18n-ok: developer error, never shown
    const seq = ++goSeq; // only the newest go() may swap; an older pending swap becomes a no-op
    current?.screen.beforeLeave?.();
    const swap = () => {
      if (seq !== goSeq) return;
      const el = root();
      if (current) { try { current.screen.unmount(); } catch (e) { CM.report(e); } }
      el.replaceChildren();
      el.dataset.screen = name; html.dataset.screen = name;
      current = {name, screen: next, params: params || {}};
      next.mount(el, params || {});
      syncFullscreen();
      emit('screen', {name, params: params || {}});
    };
    if (transition) { try { transition.skipTransition(); } catch {} transition = null; }
    html.classList.remove('is-transitioning');
    if (current && document.startViewTransition && !motion.reduced() && !document.hidden) {
      // The swap runs once: from the transition callback, or from a fallback timer if the
      // browser never gets a rendering opportunity (throttled or virtual-time headless runs).
      let done, failed, ran = false;
      const swapped = new Promise((res, rej) => { done = res; failed = rej; });
      const once = () => { if (ran) return; ran = true; try { swap(); done(); } catch (e) { failed(e); throw e; } };
      const vt = transition = document.startViewTransition(once);
      vt.ready.catch(() => {});
      vt.updateCallbackDone.catch(() => {});
      html.classList.add('is-transitioning'); // hit-testing goes to the transition overlay meanwhile
      vt.finished.catch(() => {}).then(() => {
        if (transition === vt) transition = null;
        if (seq === goSeq) html.classList.remove('is-transitioning');
      });
      setTimeout(() => { if (!ran) { try { vt.skipTransition(); } catch {} once(); } }, 400);
      setTimeout(() => { if (seq === goSeq) html.classList.remove('is-transitioning'); }, 1000); // safety net
      return swapped;
    }
    try { swap(); } catch (e) { return Promise.reject(e); }
    return Promise.resolve();
  }

  // ---------- language ----------
  // A language switch (bus 'lang', docs/design/i18n.md section 2) rebuilds the current screen in place, without a
  // view transition. The table keeps its persistent DOM and re-runs its own text pass; the online screen holds a live
  // room, so it changes language on its next render. Never a page reload.
  const KEEPS_DOM = ['table', 'online'];
  CM.bus.on('lang', () => {
    if (!current || KEEPS_DOM.includes(current.name) || transition) return;
    const el = root(), {name, screen, params} = current;
    try { screen.unmount(); } catch (e) { CM.report(e); }
    el.replaceChildren();
    screen.mount(el, params);
    syncFullscreen();
    emit('screen', {name, params});
  });

  // ---------- dialog ----------
  let active = null, opener = null;
  const dlg = () => document.getElementById('dialog');
  function finalize(handle) {
    const el = dlg();
    el.classList.remove('is-in');
    if (el.open) el.close();
    el.replaceChildren();
    active = null;
    const back = opener; opener = null;
    if (back && back.isConnected && typeof back.focus === 'function') back.focus({preventScroll: true});
    handle._resolve();
    if (handle.onClose) { try { handle.onClose(); } catch (e) { CM.report(e); } }
  }
  function dialog(options) {
    const o = options || {};
    const el = dlg();
    const focused = document.activeElement;
    if (active) { active._superseded = true; active._resolve(); }
    else if (focused && focused !== document.body && !el.contains(focused)) opener = focused;
    let resolve;
    const handle = {
      dismissible: o.dismissible !== false, onClose: o.onClose || null, closing: false,
      closed: new Promise(r => { resolve = r; }), _resolve: () => resolve(), _superseded: false,
      element: el,
      close() {
        if (handle.closing || handle._superseded || active !== handle) return handle.closed;
        handle.closing = true;
        el.classList.remove('is-in');
        let done = false;
        const end = () => { if (done) return; done = true; el.removeEventListener('transitionend', onEnd); if (active === handle) finalize(handle); else handle._resolve(); };
        const onEnd = e => { if (e.target === el && e.propertyName === 'opacity') end(); };
        el.addEventListener('transitionend', onEnd);
        setTimeout(end, (motion.reduced() ? motion.dur.fade : motion.dur.curtain) + 80);
        return handle.closed;
      }
    };
    active = handle;
    el.className = 'cm-dialog' + (o.className ? ' ' + o.className : '');
    el.setAttribute('aria-labelledby', 'dialog-title');
    const title = document.createElement('h2');
    title.id = 'dialog-title'; title.className = 'cm-dialog__title'; title.textContent = o.title || '';
    const body = document.createElement('div');
    body.className = 'cm-dialog__body';
    if (o.body instanceof Node) body.append(o.body); else if (o.body != null) body.innerHTML = String(o.body);
    const actions = document.createElement('div');
    actions.className = 'cm-dialog__actions';
    for (const a of o.actions || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn--' + (a.kind || 'quiet');
      b.textContent = a.label;
      if (a.autofocus || a.kind === 'primary') b.autofocus = true;
      b.addEventListener('click', ev => {
        const result = a.onClick ? a.onClick(ev, handle) : undefined;
        if (result !== false && active === handle) handle.close();
      });
      actions.append(b);
    }
    el.replaceChildren(title, body, actions);
    if (!o.title) title.classList.add('visually-hidden');
    if (!el.open) el.showModal();
    el.getBoundingClientRect(); // flush so the opening transition starts from the closed state
    el.classList.add('is-in');
    const first = el.querySelector('[autofocus]') || el.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (first) first.focus({preventScroll: true});
    return handle;
  }
  function wireDialog() {
    const el = dlg();
    if (!el || el.dataset.wired) return;
    el.dataset.wired = '1';
    el.addEventListener('cancel', e => {
      e.preventDefault();
      if (active && active.dismissible) active.close();
    });
    el.addEventListener('close', () => { // the browser may force-close on repeated Escape
      // 'close' is queued as a task: if a newer dialog is already open, this event is stale.
      if (!active || active.closing || el.open) return;
      if (active.dismissible) finalize(active);
      else { el.showModal(); el.classList.add('is-in'); }
    });
    el.addEventListener('click', e => { // backdrop click
      if (e.target !== el || !active || !active.dismissible) return;
      const r = el.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) active.close();
    });
  }

  // ---------- toast ----------
  let toastTimer = 0;
  function toast(text, options) {
    const o = options || {};
    const el = document.getElementById('toast');
    if (!el) return () => {};
    el.textContent = text;
    el.classList.add('is-shown');
    clearTimeout(toastTimer);
    const hide = () => { clearTimeout(toastTimer); el.classList.remove('is-shown'); };
    toastTimer = setTimeout(hide, o.ms || 2600);
    el.onclick = hide;
    return hide;
  }

  // ---------- fullscreen ----------
  const fullscreen = {
    supported: () => !!(document.fullscreenEnabled && html.requestFullscreen),
    active: () => !!document.fullscreenElement,
    async toggle() {
      try {
        if (document.fullscreenElement) {
          try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch {}
          await document.exitFullscreen();
          return false;
        }
        if (!fullscreen.supported()) return false;
        await html.requestFullscreen();
        if (matchMedia('(pointer: coarse)').matches && screen.orientation && screen.orientation.lock) {
          try { await screen.orientation.lock('landscape'); } catch (e) { console.info('Orientation lock declined:', e.message); } // i18n-ok: console message
        }
        return true;
      } catch (e) {
        console.info('Fullscreen request declined:', e.message); // i18n-ok: console message
        return false;
      }
    }
  };
  function syncFullscreen() {
    html.classList.toggle('no-fullscreen', !fullscreen.supported());
    html.classList.toggle('is-fullscreen', fullscreen.active());
    for (const b of document.querySelectorAll('[data-fullscreen]')) b.setAttribute('aria-pressed', String(fullscreen.active()));
  }
  document.addEventListener('fullscreenchange', () => { syncFullscreen(); emit('fullscreen', {active: fullscreen.active()}); });
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-fullscreen]');
    if (b) fullscreen.toggle();
  });
  syncFullscreen();

  // ---------- clock loop ----------
  // Clocks keep running when the tab is hidden; the session charges real elapsed time.
  let clockTimer = 0;
  function startClock() {
    if (clockTimer) return;
    // Online the server clock also runs during duel and resolving, so tick in every live phase.
    const ticks = phase => CM.match.seat != null || CM.match.spectator ? phase !== 'idle' && phase !== 'over'
      : phase === 'play' || phase === 'promote' || (CM.match.humanSeat && phase === 'place');
    clockTimer = setInterval(() => { if (ticks(CM.match.phase)) CM.session.tick(performance.now()); }, 200);
  }

  function boot(options) {
    const o = options || {};
    wireDialog(); syncFullscreen(); viewport();
    if (o.clock !== false) startClock();
    const overlay = document.getElementById('overlay');
    for (const layer of Object.values(CM.layers)) { try { layer.mount(overlay); } catch (e) { CM.report(e); } }
    return go(o.screen || 'title', o.params);
  }

  CM.shell = {go, dialog, toast, fullscreen, boot, wireDialog, current: () => current && current.name, viewport: () => viewportKind};
  document.addEventListener('DOMContentLoaded', () => {
    wireDialog();
    if (html.hasAttribute('data-no-boot')) return;
    const code = CM.online?.storedWatch();
    boot(code ? {screen: 'online', params: {mode: 'watch', code}} : undefined);
  });
})();
