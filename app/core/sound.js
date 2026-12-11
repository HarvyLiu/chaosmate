'use strict';
// CM.sound (M3 stage 3, docs/review/fx-plan.md): synthesized WebAudio sound, no files.
// The level ('off' | 'low' | 'medium' | 'high', default medium) is personal, so it lives in
// localStorage['cm.sound'], not in CM.settings (an online join swaps CM.settings for the room's).
// The AudioContext is made on the first user gesture and only when sound is on, and never under
// automation unless CM.fx.enable(true) turned effects on. CM.sound.play(name, arg) is silent until then.
// CM.sound.set(level) persists and emits 'sound'; CM.sound.toggle() mutes or restores the last level.
(function () {
  const KEY = 'cm.sound';
  const LEVELS = ['off', 'low', 'medium', 'high'];
  const GAIN = {off: 0, low: .2, medium: .42, high: .6};
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { saved = {}; }
  let level = LEVELS.includes(saved.level) ? saved.level : 'medium';
  let last = LEVELS.includes(saved.last) && saved.last !== 'off' ? saved.last : 'medium';
  let ac = null, master = null, noiseBuf = null, gestured = false;

  const allowed = () => level !== 'off' && gestured && !(CM.fx && !CM.fx.enabled());
  function context() {
    if (!allowed()) return null;
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ac = new AC(); } catch { return null; }
      master = ac.createGain();
      master.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    master.gain.value = GAIN[level];
    return ac;
  }
  function gesture() {
    gestured = true;
    removeEventListener('pointerdown', gesture, true);
    removeEventListener('keydown', gesture, true);
    context();
  }
  addEventListener('pointerdown', gesture, true);
  addEventListener('keydown', gesture, true);

  // ---------- voices ----------
  function tone(f, t0, dur, o) {
    o = o || {};
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(f, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain || .3, t0 + (o.attack || .005));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let out = g;
    if (o.lp) { const f2 = ac.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.lp; g.connect(f2); out = f2; }
    osc.connect(g); out.connect(master);
    osc.start(t0); osc.stop(t0 + dur + .05);
  }
  function noise(t0, dur, o) {
    o = o || {};
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf;
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.f || 1800, t0);
    f.Q.value = o.q || 1;
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain || .3, t0 + (o.attack || .004));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t0); s.stop(t0 + dur + .05);
  }
  const NOTES = [659.3, 784, 880, 987.8, 1174.7, 1318.5];
  const SET = {
    move(t) { noise(t, .05, {f: 2400, q: 2, gain: .35}); tone(190, t, .08, {gain: .25, to: 120}); },
    capture(t) { tone(130, t, .22, {gain: .5, to: 55}); noise(t, .12, {type: 'lowpass', f: 900, gain: .4}); noise(t, .04, {f: 3000, q: 2, gain: .25}); },
    check(t) { tone(660, t, .14, {type: 'triangle', gain: .25, lp: 2400}); tone(880, t + .13, .2, {type: 'triangle', gain: .25, lp: 2400}); },
    promote(t) { [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * .07, .35, {type: 'triangle', gain: .18})); },
    cast(t, rank) {
      rank = Math.max(0, Math.min(4, rank | 0));
      const n = Math.min(rank + 1, 3);
      for (let i = 0; i < n; i++) {
        tone(NOTES[Math.min(5, rank + i * 2)], t + i * .08, .6, {gain: .2});
        tone(NOTES[rank] * 2, t + i * .08, .3, {gain: .05});
      }
      if (rank >= 3) { const b = rank === 4 ? 98 : 131; tone(b, t, 1.1, {gain: .3}); tone(b * 2.76, t, .7, {gain: .08}); }
    },
    world(t) {
      tone(73.4, t, 1.6, {gain: .45, attack: .02}); tone(73.4 * 2.76, t, 1.1, {gain: .12}); tone(73.4 * 5.4, t, .7, {gain: .05});
      tone(55, t, 1.4, {type: 'sawtooth', gain: .12, attack: .25, lp: 400});
      noise(t, 1.2, {type: 'lowpass', f: 300, to: 3000, gain: .12, attack: .3});
    },
    roll(t) { for (let i = 0; i < 6; i++) noise(t + i * .07 + Math.random() * .03, .035, {f: 1500 + Math.random() * 1500, q: 3, gain: .3}); },
    wake(t) { [0, 2, 4].forEach((k, i) => tone(NOTES[k] * .75, t + i * .06, .7, {type: 'triangle', gain: .18})); tone(98, t, .9, {gain: .25}); },
    law(t) { tone(1318.5, t, .6, {gain: .12}); tone(1975, t + .05, .5, {gain: .06}); },
    draw(t) { noise(t, .16, {f: 500, to: 3500, q: 1.5, gain: .25, attack: .03}); },
    ret(t) { noise(t, .2, {f: 3500, to: 500, q: 1.5, gain: .25, attack: .03}); tone(392, t + .15, .2, {gain: .12}); },
    discard(t) { noise(t, .14, {f: 2500, to: 700, q: 1, gain: .3}); tone(220, t + .08, .25, {type: 'triangle', gain: .2, to: 150}); },
    place(t) { tone(150, t, .2, {gain: .5, to: 60}); noise(t, .08, {type: 'lowpass', f: 1200, gain: .3}); tone(150, t + .14, .14, {gain: .3, to: 70}); },
    swap(t) { noise(t, .25, {f: 800, to: 2400, q: 4, gain: .2}); noise(t + .05, .25, {f: 2400, to: 800, q: 4, gain: .2}); },
    ash(t) { noise(t, .5, {f: 600, to: 200, q: .7, gain: .25, attack: .05}); tone(330, t + .2, .4, {type: 'triangle', gain: .1}); },
    hatch(t) { tone(110, t, .12, {type: 'square', gain: .12, lp: 600}); tone(140, t + .22, .12, {type: 'square', gain: .12, lp: 600}); },
    treaty(t) { [392, 494, 587].forEach((f, i) => tone(f, t + i * .05, .9, {type: 'triangle', gain: .14})); },
    banners(t) { tone(440, t, .15, {type: 'square', gain: .08, lp: 1800}); tone(587, t + .12, .25, {type: 'square', gain: .08, lp: 1800}); },
    tick(t) { tone(1760, t, .05, {gain: .15}); tone(1760, t + .12, .05, {gain: .15}); tone(2093, t + .24, .2, {gain: .12}); },
    clash(t) { noise(t, .2, {f: 4000, q: 6, gain: .35}); tone(800, t, .25, {type: 'square', gain: .06, lp: 3000}); tone(110, t, .25, {gain: .4, to: 60}); },
    clank(t) { tone(523, t, .5, {type: 'triangle', gain: .2}); tone(1569, t, .3, {gain: .06}); noise(t, .06, {f: 2000, gain: .2}); },
    mate(t) { tone(65.4, t, 2.2, {gain: .5, attack: .02}); tone(65.4 * 2.76, t, 1.4, {gain: .1}); [392, 330, 262, 196].forEach((f, i) => tone(f, t + .3 + i * .18, .6, {type: 'triangle', gain: .14})); },
    buzz(t) { tone(110, t, .4, {type: 'sawtooth', gain: .12, lp: 700}); },
    // M3 stage 4 fighter: a whoosh into a low thump; a knockout boom with two falling bell strikes.
    special(t) { noise(t, .14, {f: 600, to: 4000, q: 2, gain: .18, attack: .08}); tone(70, t + .06, .45, {gain: .6, to: 38}); noise(t + .06, .25, {type: 'lowpass', f: 1400, gain: .45}); tone(1200, t + .06, .18, {type: 'square', gain: .05, lp: 2600}); },
    ko(t) { tone(55, t, 1.1, {gain: .5, to: 40}); [784, 587].forEach((f, i) => tone(f, t + .05 + i * .16, .7, {type: 'triangle', gain: .16})); noise(t, .5, {type: 'lowpass', f: 600, gain: .25}); }
  };

  function play(name, arg, delayMs) {
    const fn = SET[name];
    if (!fn || !context()) return false;
    try { fn(ac.currentTime + .01 + (delayMs || 0) / 1000, arg); } catch { return false; }
    return true;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({level, last})); } catch {} }
  function set(next) {
    if (!LEVELS.includes(next)) return level;
    level = next;
    if (next !== 'off') last = next;
    save();
    if (ac && master) master.gain.value = GAIN[level];
    CM.bus.emit('sound', {level});
    return level;
  }
  CM.sound = {
    levels: LEVELS,
    level: () => level,
    on: () => level !== 'off',
    set,
    toggle: () => set(level === 'off' ? last : 'off'),
    play,
    // For audits: whether an AudioContext exists (an off level must never make one).
    started: () => !!ac
  };
})();
