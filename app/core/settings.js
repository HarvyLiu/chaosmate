'use strict';
// CM.settings: {clock, moveSec, deckSize, format, preset, world}, persisted in localStorage['cm.settings'].
// preset (docs/design/table-rules.md): 'Standard' (shown Full Table), 'Chaos' (world: 'random' or a world id is in force
// from move 1) or 'Unhinged' (law cards become slot laws). Old presets (Quiet Table, House Rules) read as Standard.
// clock 'move' = Standard (moveSec per move, deckSize cards; the default), 'game' = Classic (format: Bullet/Blitz/Rapid).
// docs/design/time-control.md. Settings saved before the time-control change have no clock and get Standard.
// CM.settings.set(patch) validates, persists and emits 'settings' with the new values.
(function () {
  const KEY = 'cm.settings';
  const FORMATS = ['Bullet', 'Blitz', 'Rapid']; // i18n-ok: format ids are data
  const PRESETS = ['Standard', 'Chaos', 'Unhinged']; // i18n-ok: preset ids are data
  const CHAOS = Object.keys(cards).filter(id => cards[id][0] === 5);
  const WORLDS = ['random', ...CHAOS];
  function clean(v) {
    v = v && typeof v === 'object' ? v : {};
    return {
      clock: CLOCKS.includes(v.clock) ? v.clock : 'move',
      moveSec: MOVE_SECS.includes(v.moveSec) ? v.moveSec : 30,
      deckSize: DECK_SIZES.includes(v.deckSize) ? v.deckSize : 15,
      format: FORMATS.includes(v.format) ? v.format : 'Blitz', // i18n-ok: format id default
      preset: PRESETS.includes(v.preset) ? v.preset : 'Standard', // i18n-ok: preset id default
      world: WORLDS.includes(v.world) ? v.world : 'random'
    };
  }
  // One line for a time control, e.g. 'Standard \u00b7 30 s a move' or 'Blitz \u00b7 3 + 2' (table, lobby, online).
  // The text is a CM.t template evaluated when called (settings.js loads before i18n.js).
  function label(v) {
    v = v || S;
    if (v.clock === 'move') return CM.t('settings.label.standard', {sec: v.moveSec});
    const f = formats[v.format] || formats.Blitz;
    return CM.t('settings.label.classic', {format: CM.t('settings.format.' + (formats[v.format] ? v.format : 'Blitz').toLowerCase()), base: f[0] / 60, inc: f[1]}); // i18n-ok: format id fallback
  }
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { saved = {}; }
  const S = {};
  const values = () => ({clock: S.clock, moveSec: S.moveSec, deckSize: S.deckSize, format: S.format, preset: S.preset, world: S.world});
  Object.assign(S, clean(saved));
  Object.defineProperties(S, {
    formats: {value: FORMATS},
    moveSecs: {value: MOVE_SECS},
    deckSizes: {value: DECK_SIZES},
    label: {value: label},
    // The preset stored as 'Standard' shows as Full Table (time-control.md: Standard is the time-control name).
    presetName: {value: p => PRESETS.includes(p) ? CM.t('settings.preset.' + p.toLowerCase()) : p},
    // Time-control kind for a line such as 'Standard \u00b7 Full Table': Standard (per move) or the Classic format.
    kindName: {value: v => (v || S).clock === 'move' ? CM.t('settings.standard') : CM.t('settings.format.' + (FORMATS.includes(v?.format) ? v.format : S.format).toLowerCase())},
    formatName: {value: f => CM.t('settings.format.' + (FORMATS.includes(f) ? f : S.format).toLowerCase())},
    presets: {value: PRESETS},
    chaos: {value: CHAOS},
    worlds: {value: WORLDS},
    values: {value: values},
    set: {value(patch) {
      Object.assign(S, clean({...values(), ...(patch || {})}));
      try { localStorage.setItem(KEY, JSON.stringify(values())); } catch {}
      CM.bus.emit('settings', values());
      return values();
    }}
  });
  CM.settings = S;
})();
