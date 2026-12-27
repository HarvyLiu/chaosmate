'use strict';
// Board choreography from Chaosmate studies 02, 03 (Ash) and 04 (link and Dragon fire).
// One square = 100 SVG units. Use the displayed cells, including the mover's view during handoff.
CM.boardFx = (mount, unmount) => {
  const ink = '#112c24', gold = '#ffce60', cream = '#fff6d5', red = '#ff6453', pink = '#ff8092', wine = '#79253e';
  const metal = 'url(#metal)', hot = 'url(#halo)';
  const gradients = `
    <linearGradient id="metal" x2=".8" y2="1"><stop stop-color="#fff6bc"/><stop offset=".34" stop-color="#fec457"/><stop offset=".56" stop-color="#af581b"/><stop offset=".78" stop-color="#ffdf80"/><stop offset="1" stop-color="#95501f"/></linearGradient>
    <linearGradient id="cloth" x2="1" y2=".2"><stop stop-color="#681e35"/><stop offset=".24" stop-color="#c7383e"/><stop offset=".54" stop-color="#ff7551"/><stop offset=".76" stop-color="#bb2f39"/><stop offset="1" stop-color="#61192c"/></linearGradient>
    <linearGradient id="heat"><stop stop-color="#be2620" stop-opacity=".05"/><stop offset=".55" stop-color="#f04b1a"/><stop offset="1" stop-color="#ffbc38"/></linearGradient>
    <radialGradient id="halo"><stop stop-color="#fff4ac"/><stop offset=".46" stop-color="#ffd24e" stop-opacity=".48"/><stop offset="1" stop-color="#ff9000" stop-opacity="0"/></radialGradient>`;
  const clamp = x => Math.max(0, Math.min(1, x));
  const f = (t, a, b) => clamp((t - a) / (b - a));
  const ease = (t, a = 0, b = 1) => 1 - (1 - f(t, a, b)) ** 3;
  const glide = (t, a, b) => .5 - .5 * Math.cos(Math.PI * f(t, a, b));
  const arc = h => Math.sin(Math.PI * h);
  const many = (n, fn) => Array.from({length: n}, (_, i) => fn(i)).join('');
  const path = (d, c, w = 4, fill = 'none') => `<path d="${d}" fill="${fill}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const fill = (d, col) => path(d, 'none', 0, col);
  const oval = (x, y, a, b, col) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${col}"/>`;
  const at = (x, y, art, r = 0, k = 1) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${k})">${art}</g>`;
  const mirror = art => `<g transform="scale(-1 1)">${art}</g>`;
  const pair = art => art + mirror(art);
  // Nest only the drawing group. A nested SVG otherwise inherits the outer board viewport.
  const piece = p => p ? chessman(p).replace('<svg ', '<g transform="scale(1.375) translate(-32 -30)" ')
    .replace('</svg>', '</g>') : '';
  const other = p => p && (p === p.toUpperCase() ? p.toLowerCase() : p.toUpperCase());
  const as = (p, type) => p === p.toUpperCase() ? type.toUpperCase() : type;
  const heart = path('M0 26C-61 -14 -12 -42 0 -15C14 -43 61 -12 0 26Z',wine,3,pink) +
    fill('M-24 -7Q-20 -27 -8 -15Q-18 -16 -24 -7',cream);
  const leaf = fill('M0 0Q-12 -15 6 -29Q15 -10 0 0',metal) +
    path('M0 0L5 -22',cream,1.6);
  const wing = path('M0 0Q26 -30 38 -63Q85 -74 115 -108Q108 -72 96 -54L107 -61Q99 -30 80 -16L90 -20Q72 10 42 10Q35 -14 0 0Z','#321a32',4,'#632a49') +
    fill('M10 -4L42 -59Q80 -68 105 -90Q76 -46 51 -40L65 -41Q55 -27 39 -24Z','#cb4143') +
    fill('M37 -22L87 -52L70 -27L81 -31L58 -5Z','#ef7840') +
    path('M2 -2Q30 -25 38 -63L49 -79L49 -65Q85 -74 115 -108M38 -63L42 6M38 -63L80 -16M38 -63L95 -53',gold,3);
  const feather = path('M0 0Q-10 -31 1 -65L5 -48L9 -65Q24 -85 24 -100Q44 -28 0 0Z','#53746b',2.5,'#fffbed') +
    path('M0 0Q16 -21 22 -78','#dfba79',2);
  const shield = path('M0 -42Q21 -29 39 -32L36 5Q30 30 0 48Q-32 30 -36 5L-39 -32Q-19 -29 0 -42Z',ink,4,metal) +
    path('M0 -32Q20 -22 30 -24L27 6Q18 25 0 37Q-18 25 -27 6L-30 -24Q-20 -22 0 -32Z','#633c24',2,'#286393') +
    fill('M0 -31L0 35Q-17 24 -26 6L-29 -23Q-14 -23 0 -31','#8bd7ee') +
    path('M0 -26V30M-22 -4H22',cream,5);
  const cloak = path('M-21 -30Q-45 7 -78 40Q-44 27 -32 52Q-1 38 25 53Q56 30 76 45Q40 0 19 -30Z',ink,3,'url(#cloth)') +
    fill('M-17 -23Q-30 27 -66 36Q-41 32 -33 45Z','#841834') +
    fill('M17 -21Q36 13 66 39Q38 32 28 45Z','#8d2230') +
    path('M-71 37Q-44 23 -32 47Q-1 33 25 48Q56 26 71 41',gold,3);
  const lens = oval(0,0,38,38,ink) +
    oval(0,0,33,33,metal) +
    oval(0,0,25,25,ink) +
    many(4,n=>at(0,0,path('M0 -43V-18',cream,5),90*n)) +
    oval(0,0,6,6,red);
  const flame = oval(-12,0,98,94,hot) +
    fill('M21 -27Q-18 -42 -63 -17L-132 -33L-83 -7L-170 9Q-138 21 -86 15L-114 38Q-78 21 -31 33Q40 48 38 -5Z','url(#heat)') +
    fill('M30 2Q26 -41 -54 -9L-98 -12L-48 5L-84 20Q33 39 30 2','#ffca37') +
    fill('M20 -5Q10 -18 -6 -9L-42 4L-17 2L-25 12Q27 19 20 -5',cream);

  const running = new Map();
  const moves = new WeakMap();
  let serial = 0, current;
  function clear() {
    for (const stop of running.keys()) stop();
    current = null;
  }

  // Capture public chessmen and pair IDs before reconcile reuses or removes their nodes.
  // Keep FLIP for drag drops, placement previews, castling, promotion and Changeling.
  function prepare(d, pieces, preview, cell) {
    clear();
    const before = pieces.map(n => n?.dataset.p || '');
    const ids = pieces.map(n => Number(n?.querySelector('.st-split')?.textContent) || 0);
    const effects = CM.session.moveView()?.effects || [];
    const ranged = effects.some(e => ['shot', 'burn', 'scorch'].includes(e.kind) && e.at === d.to);
    const shared = ids[d.to] && effects.some(e => e.kind === 'linked-loss' &&
      ids[e.at === d.to ? d.from : e.at] === ids[d.to]);
    const castle = d.piece?.toLowerCase() === 'k' && Math.abs(d.to - d.from) === 2 && !before[d.to];
    const glide = !d.action && (preview || pieces[d.from]?.classList.contains('is-drag') || castle || d.promo || d.card === 'changeling');
    const view = {before, ids, ranged, shared, cell, glide, d, nodes: []};
    moves.set(d, view);
    return view;
  }

  // Build each layer once. WAAPI runs the sampled poses on the same timeline as the real
  // pieces. Stop restores those pieces even when a cover, quit or faster online move interrupts.
  function scene(kind, duration, setup, delay = 0) {
    const root = mount(kind);
    if (!root) return;
    const reduced = CM.motion.reduced();
    const prefix = 'cm-board-' + ++serial + '-';
    const animations = [], tracks = [];
    let markup = '', frame = null;
    const stop = () => {
      if (!running.delete(stop)) return;
      if (frame != null) cancelAnimationFrame(frame);
      for (const a of animations) a.cancel();
      unmount(root);
    };
    running.set(stop, null);
    const point = i => {
      const {c, r} = current?.cell(i) || {c: i % 8, r: i >> 3};
      return [50 + c * 100, 50 + r * 100];
    };
    const delta = (a, b) => {
      const [x, y] = point(a), [u, v] = point(b);
      return [u - x, v - y];
    };
    const play = (node, frames, ms = duration, wait = delay) => {
      const a = node.animate(frames, {duration: ms, delay: wait, fill: 'both', id: 'cm-board-' + kind});
      animations.push(a);
      return a;
    };
    const sample = fn => Array.from({length: 31}, (_, i) => fn(i / 30));
    // Poses are offsets from a square centre, angle, scale, opacity and optional Y scale.
    const draw = (sq, art, pose, clip = '') => {
      if (!art) return;
      markup += at(...point(sq), `<g ${clip}><g data-track>${art}</g></g>`);
      tracks.push(pose);
    };
    const hide = (sq, selector, until = 1) => {
      const node = current?.nodes[sq];
      if (!node || reduced) return;
      for (const n of selector ? node.querySelectorAll(selector) : [node]) {
        const a = play(n, [{opacity: 0}, {opacity: 0}], delay + duration * until, 0);
        a.effect.updateTiming({fill: 'none'});
      }
    };
    try {
      const ms = reduced ? 260 : duration;
      const clock = play(root, reduced ? [{opacity: 0}, {opacity: .92, offset: .24}, {opacity: 0}] : [{opacity: 1}, {opacity: 1}], ms, reduced ? 0 : delay);
      // Keep the unsplit queen and the two sacrifices on the board during the lead-in.
      clock.effect.updateTiming({fill: kind === 'split' || kind === 'fuse' ? 'backwards' : 'none'});
      running.set(stop, clock.finished.then(stop, stop));
      const paint = setup({draw, delta, hide, play, sample, reduced, point});
      if (markup) {
        const svg = `<svg viewBox="0 0 800 800"><defs>${gradients}</defs>${markup}</svg>`;
        root.innerHTML = svg.replace(/(id="|url\(#)(metal|halo|heat|cloth|left|right|hole|melt)/g, '$1' + prefix + '$2');
        root.querySelectorAll('[data-track]').forEach((node, i) => {
          if (!tracks[i]) return;
          if (node.parentNode.hasAttribute('data-melt')) {
            play(node, sample(t => ({clipPath: `inset(${100 * ease(t, .18, .64)}% 0 0) fill-box`})));
            return;
          }
          play(node, sample(t => {
            const [x = 0, y = 0, r = 0, k = 1, opacity = 1, sy = k] = tracks[i](t);
            return {transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${k}, ${sy})`, opacity: clamp(opacity)};
          }));
        });
      }
      if (paint) {
        const tick = () => {
          const t = clamp((clock.currentTime - delay) / duration);
          paint(root, t);
          if (t < 1) frame = requestAnimationFrame(tick);
        };
        tick();
      }
    } catch (error) { stop(); throw error; }
  }

  function dust(draw, sq, progress, col = gold, n = 12) {
    for (let i = 0; i < n; i++) {
      draw(sq, fill('M-3 -8L5 -3L2 7L-4 3Z', i % 3 ? col : cream), t => {
        const h = progress(t), a = (35 + i % 5 * 15) * ease(h);
        return [Math.cos(i * 2.4) * a, Math.sin(i * 2.4) * a - 46 * h + 70 * h * h, i * 50 + 180 * h,
          (1 - h) * (.6 + i % 4 * .28), clamp(h * 40)];
      });
    }
  }

  // V3 Ash. A small transparent canvas keeps all 188 flecks in one layer.
  function ash(a, view, duration) {
    scene('ash', duration, ({play, sample, point, reduced, draw}) => {
      if (reduced) return draw(a, oval(0, 12, 35, 12, '#978272'));
      if (view.nodes[a]) play(view.nodes[a], sample(t => ({opacity: glide(t, .23, .63)})));
      const [x, y] = point(a);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 240;
      Object.assign(canvas.style, {left: (x - 100) / 8 + '%', top: (y - 150) / 8 + '%'});
      const ctx = canvas.getContext('2d');
      ctx.translate(100, 150);
      const seed = n => { const k = Math.sin(n * 81.397 + 4.213) * 8917.453; return k - Math.floor(k); };
      const flecks = Array.from({length: 188}, (_, n) => [seed(n), seed(n + 229), seed(n + 431)]);
      return (root, t) => {
        if (!canvas.parentNode) root.append(canvas);
        ctx.clearRect(-100, -150, 240, 240);
        const w = f(t, .075, .98);
        ctx.globalAlpha = .26 * arc(w);
        ctx.filter = 'blur(8px)';
        for (let n = 0; n < 10; n++) {
          const j = seed(n);
          ctx.fillStyle = n % 3 ? '#716351' : '#eee2c5';
          ctx.beginPath();
          ctx.ellipse(46 * (j - .5) + w * (28 + 29 * j), 28 - 18 * seed(n + 9) - w * (53 + 51 * j), 14 + 24 * w, 7 + 18 * w, 0, 0, 2 * Math.PI);
          ctx.fill();
        }
        ctx.filter = 'none';
        flecks.forEach(([j, k, b], n) => {
          const u = f(t, .04 + .24 * b, .66 + .33 * k);
          const dx = (j - .5) * (50 + 79 * u) + 39 * u + 8 * Math.sin(7 * u + 17 * k);
          const dy = 33 - 23 * k - (23 + 101 * k) * u + 12 * u * u, r = (.48 + 1.7 * b) * (1 - .56 * u);
          ctx.globalAlpha = arc(u) * .89;
          ctx.fillStyle = n % 5 === 0 ? '#f3e6c6' : n % 3 ? '#524b40' : '#978272';
          ctx.beginPath();
          ctx.ellipse(dx, dy, r, r * .86, 0, 0, 2 * Math.PI);
          ctx.fill();
        });
      };
    }, view.d.card ? 235 : 0);
  }

  function move(d) {
    const view = current = moves.get(d);
    if (!view || view.ranged || d.outcome === 'refused') return;
    const {from: a, to: z, piece: p, captured} = d;
    if (d.action) return crown(d, view);
    const swap = view.before[z] && side(view.before[z]) === side(p);
    const tunnel = d.card === 'tunnel', repel = d.outcome === 'defended';
    const ashes = captured && !repel && p.toLowerCase() === 'n' && CM.session.boardView().b[a]?.toLowerCase() === 'p';
    const kind = repel ? 'repel' : swap ? 'understudy' : tunnel ? 'tunnel' : captured ? 'capture' : 'move';
    const duration = {repel: 490, understudy: 360, tunnel: 600, capture: 390, move: 255}[kind];
    if (ashes) ash(a, view, d.card ? 450 : 430);
    scene(kind, duration, ({draw, delta, play, sample, hide, reduced}) => {
      if (reduced) return draw(z, path('M-38 33H38', gold, 6));
      const [dx, dy] = delta(a, z);
      const step = t => glide(t, .05, .63), land = t => f(t, .58, 1);
      if (repel) {
        draw(a, piece(p), t => {
          const jump = arc(step(t));
          return [dx * .62 * jump, dy * .6 * jump, 30 * jump, 1 - land(t)];
        });
        draw(z, shield, t => [-20, 42, 22, arc(step(t))]);
        dust(draw, a, land, cream);
        return;
      }
      if (captured && !view.shared) {
        // En passant removes the adjacent pawn, not a piece on the empty landing cell.
        const victim = !view.before[z] && p.toLowerCase() === 'p' ? (a & 56) + z % 8 : z;
        draw(victim, piece(captured), t => {
          const h = land(t);
          return ashes ? [0, 0, 0, 1, 1 - glide(t, .44, .59)] : [38 * h, -40 * arc(h) + 27 * h, 80 * h, 1 - h];
        });
        if (!ashes) dust(draw, victim, land, ink, 8);
      }
      if (tunnel) {
        hide(z);
        for (const i of [a, z]) {
          const hole = t => arc(i === a ? f(t, 0, .51) : f(t, .38, 1));
          draw(i, oval(0, 32, 54, 19, metal) + oval(0, 32, 49, 14, ink), t => [0, 0, 0, hole(t)]);
          const id = 'hole' + i;
          const clip = `<clipPath id="${id}"><path d="M-65 -120H65V38H-65Z"/></clipPath>`;
          draw(i, clip + piece(p), t => [0, 90 * (i === a ? ease(t, .17, .47) : 1 - ease(t, .52, .83))], `clip-path="url(#${id})"`);
          draw(i, oval(0, 0, 53, 13, '#79482d') + oval(0, -4, 51, 11, metal) + oval(0, -4, 44, 8, '#694529'),
            t => [0, 22, -38 * hole(t), hole(t)]);
        }
        return;
      }
      if (view.glide) return;
      // Move the actual piece with its live badges. An arriving transformation or a
      // simultaneous loss may have replaced it already, in which case draw its old face.
      for (const dir of swap ? [-1, 1] : [1]) {
        const to = dir === 1 ? z : a, man = dir === 1 ? p : view.before[z], node = view.nodes[to];
        const pose = t => {
          const plain = !swap && !captured, h = plain ? glide(t, 0, .9) : step(t), jump = arc(h);
          // Opposite arcs stay separated for horizontal and vertical exchanges too.
          const bend = dir * 46 * jump / Math.hypot(dx, dy);
          const x = swap ? -dy * bend : plain ? 0 : 24 * jump;
          const y = swap ? dx * bend : plain ? 0 : -20 * jump;
          return [dir * dx * (h - 1) + x, dir * dy * (h - 1) + y,
            plain ? 0 : dir * 7 * jump, 1 + (plain ? .08 : .09) * jump];
        };
        if (node?.dataset.p === man) {
          play(node, sample(t => {
            const [x, y, r, s] = pose(t);
            return {transform: `translate(${x}%, ${y}%) rotate(${r}deg) scale(${s})`, zIndex: 3};
          }));
        } else {
          draw(to, piece(man), t => [...pose(t), 1 - f(t, .6, .65)]);
        }
      }
    }, swap && d.card ? 325 : 0);
  }

  function pairTag(id) {
    return '<rect x="-21" y="-14" width="42" height="28" rx="10" stroke="#112c24" stroke-width="3" fill="#ffce60"/>' +
      `<text text-anchor="middle" y="8" font-size="22" font-weight="bold" fill="${ink}">${id}</text>`;
  }

  function crown(d, view) {
    const merge = d.action === 'merge';
    const a = merge ? d.to : d.from, z = merge ? d.from : d.to;
    const b = merge ? view.before : CM.session.boardView().b;
    const queen = piece(merge ? CM.session.boardView().b[a] : d.piece);
    scene(merge ? 'merge' : 'split', merge ? 440 : 430, ({draw, delta, hide, reduced}) => {
      const seam = 'M3 -53L-7 -14L6 -18L-6 8L3 3L-4 51';
      const crack = 'M-2 -27L-7 -14L6 -18L-6 8L3 3L-2 36';
      const sprig = path('M0 0Q-44 -6 -47 -57', '#7c481d', 5) +
        many(5, n => at(-18 - 7 * n, -5 - n * n * 2.5, leaf, -82 + n * 12, .67));
      if (reduced) {
        for (const i of [a, z]) draw(i, at(0, 43, pair(sprig), 0, .8));
        return;
      }
      const [x, y] = delta(a, z);
      const travelSide = x < 0 ? -1 : 1;
      const time = t => merge ? 1 - t : t;
      const flight = t => glide(time(t), .25, .69);
      const open = t => ease(time(t), .14, .31) * (1 - glide(time(t), .53, .77));
      const land = t => ease(time(t), .57, .75);
      draw(a, oval(0, 0, 126, 126, hot), t => [0, 0, 0, 1, open(t)]);
      draw(z, oval(0, 0, 116, 116, hot), t => [0, 0, 0, 1, arc(land(t))]);
      const scroll = path(`M0 0Q${x * .375} -123 ${x} ${y}Q${x * .49} -94 0 0Z`, '#93461a', 2, metal) +
        path(`M0 -4Q${x * .37} -131 ${x} ${y - 3}`, cream, 3);
      draw(a, scroll, t => [0, 0, 0, 1, arc(flight(t))]);
      draw(a, queen, t => [0, 0, 0, 1, 1 - ease(time(t), .12, .19)]);
      for (const dir of [-1, 1]) {
        const id = dir < 0 ? 'left' : 'right';
        const half = `<clipPath id="${id}"><path d="${seam}H${dir * 80}V-53Z"/></clipPath><g clip-path="url(#${id})">${queen}</g>`;
        draw(a, half + path(crack, '#8c471a', 4) + path(crack, cream, 2), t => {
          const h = open(t), e = dir === travelSide ? flight(t) : 0;
          return [dir * 15 * h + x * e, y * e - 22 * h - 105 * arc(e), (dir < 0 ? -21 : 22) * h + travelSide * 18 * arc(e), 1 + h * .44, h];
        });
      }
      for (const i of [a, z]) {
        if (!merge || i === a) hide(i, '.pc__g');
        if (!merge) hide(i, '.pc__st > *', .71);
        if (merge) draw(i, pairTag(view.ids[i]), t => [0, -32, 0, ease(time(t), .71, .85)]);
        draw(i, piece(b[i]), t => {
          const h = land(t);
          return [0, -(i === a ? 8 : 15) * arc(h), 0, 1 - (i === a ? .35 : .3) * (1 - h), h];
        });
        draw(i, pair(sprig), t => [0, 48, 0, .8 + .24 * land(t), arc(f(time(t), .49, .95))]);
      }
      dust(draw, a, t => f(time(t), .17, .61), gold, 16);
      dust(draw, z, t => f(time(t), .59, .99));
    }, merge ? 0 : 270);
  }

  function sharedLoss(e) {
    const {before, ids, d} = current || {};
    if (!d) return;
    // The report uses the partner's settled square. Undo the mover's travel when
    // looking up the old pair, including a winner taking its own linked opponent.
    const z = e.at;
    const swap = before[d.to] && side(before[d.to]) === side(d.piece);
    const moved = !current.ranged && !d.action && d.outcome !== 'defended' && d.outcome !== 'refused';
    const old = moved && z === d.to ? d.from : moved && swap && z === d.from ? d.to : z;
    const id = ids[old];
    if (!id) return;
    const source = ids.findIndex((v, i) => v === id && i !== old);
    if (source < 0) return;
    const a = moved && source === d.from ? d.to : moved && swap && source === d.to ? d.from : source;
    scene('linked-loss', d.card ? 570 : 410, ({draw, delta, reduced}) => {
      const [x, y] = delta(a, z);
      const bolt = fill('M-9 -14L3 0L-6 0L11 17L-1 4L8 4Z', red);
      if (reduced) { draw(a, bolt); draw(z, bolt); return; }
      // For a direct capture this replaces the ordinary toss. A plague, sacrifice,
      // repel or sprung Snare still has its own animation at the first square.
      if (current.shared && a === d.to && !current.ranged && d.outcome !== 'defended' && d.outcome !== 'refused') {
        draw(a, piece(d.captured), t => {
          const h = glide(t, .18, .56);
          return [0, 28 * h, 16 * h, 1 - h];
        });
      }
      draw(z, piece(e.piece), t => {
        const h = glide(t, .47, .85);
        return [0, 28 * h, 16 * h, 1 - h, old === z ? 1 : f(t, .42, .53)];
      });
      draw(a, pairTag(id), t => [26, -32, 0, 1 - glide(t, .18, .56)]);
      draw(z, pairTag(id), t => [26, -32, 0, 1 - glide(t, .47, .85)]);
      const link = 'M-12 0A12 6 0 1 0 12 0A12 6 0 1 0 -12 0';
      const angle = Math.atan2(y, x) * 180 / Math.PI;
      for (let n = 0; n <= 8; n++) {
        const u = n / 8;
        draw(a, path(link, ink, 7) + path(link, n % 2 ? cream : gold, 3), t => {
          const g = f(t, .2 + u * .35, .54 + u * .35);
          return [x * u, y * u - 45 * arc(u) + g * g * 58, angle - 36 + 73 * u + 120 * g, (1 - g) * ease(t, 0, .15)];
        });
      }
      draw(a, bolt, t => {
        const r = ease(t, .38, .78);
        return [x * r, y * r - 43 * arc(r), 0, arc(r) * 1.9];
      });
    });
  }

  function fire(from, z, n) {
    const second = n >= 2;
    scene('scorch', from == null ? 260 : second ? 500 : 480, ({draw, delta, hide, reduced}) => {
      if (reduced) return draw(z, at(0, -31, flame, -90, .4));
      if (from != null) {
        const [x, y] = delta(from, z), r = Math.atan2(y, x) * 180 / Math.PI;
        const p = t => f(t, .14, .6), fly = t => p(t) ** 2 * .38 + .62 * p(t);
        hide(z, '[data-st="scorch"]', .6);
        if (second) {
          const chip = '<rect x="6" y="-48" width="44" height="27" rx="13" stroke="#112c24" stroke-width="3" fill="#ffab40"/>' +
            '<text x="28" y="-28" text-anchor="middle" font-size="18" font-weight="bold" fill="#112c24">1/2</text>';
          draw(z, embers(1) + chip, t => [0, 0, 0, 1, 1 - f(t, .59, .61)]);
        }
        draw(from, flame, t => [x * fly(t), y * fly(t), r, ease(t, 0, .18) * (1 - ease(t, .6, .71)) * (1 + .08 * Math.sin(t * 42))]);
        for (let i = 0; i < 13; i++) {
          draw(from, oval(0, 0, 9, 3, i % 2 ? cream : '#ff721c'), t => {
            const h = Math.sin(2 * i + 8 * t) * (10 + i * 2), a = r * Math.PI / 180;
            return [x * fly(t) - i * 15 * Math.cos(a) - h * Math.sin(a), y * fly(t) - i * 15 * Math.sin(a) + h * Math.cos(a),
              r - 12 + i, (1 - i / 15) * arc(p(t))];
          });
        }
      }
      const end = t => from == null ? t : f(t, .6, 1);
      for (let i = 0; i < (second ? 7 : 4); i++) {
        draw(z, `<g transform="scale(.35 .55)">${flame}</g>`, t => [0, -18 * end(t), i * (second ? 51 : 90) + 10, (1 - end(t)) * arc(end(t))]);
      }
      dust(draw, z, end, '#d64c16');
    });
  }

  // Same artwork for a saved position and for the first mark during the second flight.
  function embers(n) {
    const coal = path('M-9 1L-3 -6L6 -5L10 2L1 7L-8 5Z', ink, 2.6, '#d94a22') + path('M-6 0L0 -4L5 0', gold, 3);
    return at(0, 37, '<ellipse rx="39" ry="8" fill="#512418" opacity=".6"/>' + path('M-34 0Q0 8 34 0', ink, 5) +
      path('M-31 0Q0 6 31 0', '#ee7328', 2) + many(n, i => at(n === 1 ? 0 : i ? 12 : -12, 1, coal)));
  }

  function transform(e) {
    if (e.kind === 'linked-loss') return sharedLoss(e);
    const {kind, at: target} = e, b = CM.session.boardView().b;
    const z = Array.isArray(target) ? target[0] : target;
    const mover = current?.d.to === z;
    const delay = mover && !current.glide ? (current.d.captured ? 238 : 200) : 0;
    const duration = (current?.d.card ? 680 : 450) - delay;
    scene(kind, duration, ({draw, delta, reduced, hide, play}) => {
      const p = e.piece || b[z];
      if (reduced) {
        const art = {fuse: pair(at(0, 16, wing, 0, .62)), die: oval(0, 0, 30, 27, '#a5de62'),
          grow: pair(at(10, 24, feather, 20, .7)), convert: heart, defect: heart};
        for (const i of [].concat(target)) draw(i, art[kind]);
        return;
      }
      const fall = t => glide(t, .55, .89), fade = t => 1 - glide(t, .61, .93);
      if (kind === 'die') {
        draw(z, piece(p), () => [], 'data-melt');
        for (let i = 0; i < 7; i++) {
          draw(z, oval(0, 0, 29, 26, '#537e32') + fill('M-24 3Q-22 -31 12 -20Q-12 -16 -24 3', '#c5ef75'), t => {
            const h = f(t, .22, .97);
            return [(i % 2 ? 1 : -1) * i * 8 * ease(h), -h * (75 + i * 6) + 15 * Math.sin(i * 4), i * 24,
              arc(h) * (.55 + i % 4 * .28), 1 - h * h];
          });
        }
        for (let i = 0; i < 12; i++) draw(z, oval(0, 0, 6, 6, '#bbfa6b') + oval(-2, -2, 2, 2, cream),
          t => [51 * Math.sin(i * 3), -i * 8 - 24 * ease(t, .18, .64), 0, arc(f(t, i * .02, .77 + i * .02))]);
      } else if (kind === 'fuse') {
        const dragon = p || as(current?.d.piece || 'D', 'd');
        const rise = t => ease(t, .26, .53), spread = t => ease(t, .3, .56) * (1 - glide(t, .63, .9));
        const board = document.querySelector('[data-board]');
        if (board) {
          // Restore the original recoil as the wings open, then settle with the Dragon.
          const recoil = [[0, 0], [-3, 7], [5, -5], [-4, 3], [3, -2], [-2, 1], [1, -1], [0, 0]];
          const shake = play(board, recoil.map(([x, y]) => ({transform: `translate(${x}px, ${y}px)`})),
            Math.min(240, duration / 2), delay + duration / 2);
          shake.effect.updateTiming({fill: 'none'});
        }
        hide(z, '.pc__g');
        (e.lost || []).forEach((i, n) => {
          const [x, y] = delta(z, i);
          draw(z, piece(current?.before[i] || as(dragon, n ? 'b' : 'n')), t => {
            const h = glide(t, .02, .39);
            return [x * (1 - h), y * (1 - h) - 60 * arc(h), (n ? 36 : -36) * h, 1 - h];
          });
        });
        draw(z, oval(0, 0, 165, 165, hot), t => [0, 0, 0, 1, spread(t)]);
        for (const dir of [-1, 1]) draw(z, dir === 1 ? wing : mirror(wing),
          t => [0, 18, dir * (-18 * (1 - spread(t)) + 8 * Math.sin(11 * t)), spread(t)]);
        draw(z, piece(as(dragon, 'n')), t => [0, 0, 0, 1 - rise(t), delay ? f(t, 0, .04) : 1]);
        draw(z, piece(dragon), t => [0, -10 * spread(t), 0, rise(t) * (1 + .44 * spread(t))]);
        draw(z, pair(at(36, 10, fill('M0 20Q15 -19 46 -22Q15 -14 8 26Z', '#ffda75'))), t => [0, 0, 0, spread(t)]);
        dust(draw, z, t => f(t, .31, .83), '#ed6529', 17);
      } else if (kind === 'grow' && p) {
        hide(z, '.pc__g');
        const open = t => ease(t, .1, .46) * fade(t);
        draw(z, oval(0, 0, 140, 140, hot), t => [0, 0, 0, 1, open(t)]);
        for (const dir of [-1, 1]) for (let n = 0; n < 6; n++) {
          draw(z, dir === 1 ? feather : mirror(feather), t => [12 * dir, 29, dir * (n * 13 * open(t) - 3), open(t) * (1.37 - .084 * n)]);
        }
        for (const grown of [false, true]) draw(z, piece(grown ? p : as(p, 'p')), t => {
          const o = arc(f(t, .05, .96));
          return [0, -16 * o, 0, 1 + .17 * o, (t >= .44) === grown ? 1 : 0];
        });
        for (const dir of [-1, 1]) draw(z, dir === 1 ? feather : mirror(feather),
          t => [dir * (6 + 60 * fall(t)), 7 + 91 * fall(t), dir * (54 + 56 * fall(t)), .64 * arc(f(t, .29, .99))]);
      } else if (kind === 'convert' || kind === 'defect') {
        const queen = kind === 'defect' ? z : current?.d.to ?? z;
        const list = [].concat(target);
        list.forEach((i, n) => {
          const [x, y] = delta(queen, i), offset = n * Math.min(.13, .38 / list.length);
          const progress = t => glide(t, .08 + offset, .6 + offset);
          const man = b[i] || e.piece;
          hide(i, '.pc__g');
          draw(queen, heart, t => {
            const h = progress(t);
            return [x * h, y * h - 40 * arc(h), -25 + 50 * h, .8 * arc(h)];
          });
          for (const turned of [false, true]) draw(i, piece(turned ? man : other(man)), t => {
            const h = progress(t);
            return [0, -18 * arc(h), 0, Math.abs(1 - 2 * h), (h >= .5) === turned ? 1 : 0, 1];
          });
        });
      }
    }, delay);
  }

  function apply(kind, z) {
    const drop = path('M-12 -30H12V-13C55 19 22 39 0 39C-24 39 -55 19 -12 -13Z', ink, 3, '#fff4d8') +
      fill('M-25 4Q-8 12 26 0C49 44 -43 46 -25 4', pink) + '<rect x="-17" y="-37" width="34" height="13" rx="3" fill="url(#metal)"/>';
    const art = {shield, taunt: cloak, charm: heart, gun: lens}[kind];
    scene(kind, 360, ({draw, hide, reduced}) => {
      if (reduced) return draw(z, at(24, -24, art, 0, .55));
      const h = t => ease(t, .18, .64), fall = t => glide(t, .55, .89);
      const icon = {shield: 'shield', taunt: 'cloak', charm: 'charm', gun: 'blunder'}[kind];
      hide(z, `[data-st="${icon}"]`, .86);
      if (kind === 'shield') {
        draw(z, shield, t => [29 * fall(t), -110 * (1 - h(t)) - 30 * fall(t), -24 * (1 - h(t)), (1.25 - .92 * fall(t)) * ease(t, 0, .17)]);
        draw(z, path('M-30 0H30', cream, 4), t => [0, -15 + 38 * f(t, .29, .56), -25, arc(f(t, .29, .56))]);
      } else if (kind === 'taunt') {
        draw(z, cloak, t => {
          const k = ease(t, 0, .23) * (1 - fall(t));
          return [-80 * (1 - h(t)), -65 * (1 - h(t)), -40 * (1 - h(t)), k * (1 + .32 * arc(h(t))), 1, k];
        });
        draw(z, piece(CM.session.boardView().b[z]));
        draw(z, pair(path('M0 0Q25 10 32 -14L18 -16Q10 -4 0 0Z', wine, 2, 'url(#cloth)')) +
          path('M0 -11L8 0L0 11L-8 0Z', ink, 2, gold) + fill('M0 -9L0 0L-6 0Z', cream),
          t => [0, 4 - 40 * (1 - h(t)), 0, .82 * h(t) * (1 - fall(t))]);
      } else if (kind === 'charm') {
        draw(z, drop, t => [-65, -68 + 15 * h(t), 35 + 83 * h(t), arc(f(t, 0, .62))]);
        draw(z, oval(0, 0, 7, 11, pink), t => [-35 + 35 * f(t, .24, .45), -60 + 56 * f(t, .24, .45), 20, arc(f(t, .22, .46))]);
        draw(z, heart, t => [0, -35, 0, ease(t, .39, .55) * (1 + .18 * Math.sin(t * 32)) * (1 - glide(t, .61, .93))]);
      } else {
        draw(z, lens, t => [29 * fall(t), -30 * fall(t), 90 * h(t), (1.7 - h(t) * .6 - .75 * fall(t)) * ease(t, 0, .15)]);
      }
      if (kind === 'taunt' || kind === 'charm') draw(z, oval(0, 2, 19, 19, ink) + oval(0, 0, 17, 17, cream) +
        at(0, 0, art, 0, .43), t => [29, -30, 0, fall(t)]);
    }, 335);
  }
  return {prepare, move, apply, transform, fire, embers, clear, idle: () => Promise.all(running.values())};
};
