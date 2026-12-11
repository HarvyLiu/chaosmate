'use strict';
// CM.settings: {clock, moveSec, deckSize, format, preset, worlds}, persisted in localStorage['cm.settings'].
// clock 'move' = Standard (moveSec per move, deckSize cards; the default), 'game' = Classic (format: Bullet/Blitz/Rapid).
// docs/design/time-control.md. Settings saved before the time-control change have no clock and get Standard.
// CM.settings.set(patch) validates, persists and emits 'settings' with the new values.
(function () {
  const KEY = 'cm.settings';
  const FORMATS = ['Bullet', 'Blitz', 'Rapid'];
  const PRESETS = ['Standard', 'Quiet Table', 'House Rules'];
  const CHAOS = Object.keys(cards).filter(id => cards[id][0] === 5);
  // Worlds are kept in catalog order so deck storage keys match v2 exactly.
  function clean(v) {
    v = v && typeof v === 'object' ? v : {};
    return {
      clock: CLOCKS.includes(v.clock) ? v.clock : 'move',
      moveSec: MOVE_SECS.includes(v.moveSec) ? v.moveSec : 30,
      deckSize: DECK_SIZES.includes(v.deckSize) ? v.deckSize : 15,
      format: FORMATS.includes(v.format) ? v.format : 'Blitz',
      preset: PRESETS.includes(v.preset) ? v.preset : 'Standard',
      worlds: Array.isArray(v.worlds) ? CHAOS.filter(id => v.worlds.includes(id)) : CHAOS.slice()
    };
  }
  // One line for a time control, e.g. 'Standard \u00b7 30 s a move' or 'Blitz \u00b7 3 + 2' (table, lobby, online).
  function label(v) {
    v = v || S;
    if (v.clock === 'move') return `Standard \u00b7 ${v.moveSec} s a move`;
    const f = formats[v.format] || formats.Blitz;
    return `${formats[v.format] ? v.format : 'Blitz'} \u00b7 ${f[0] / 60} + ${f[1]}`;
  }
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { saved = {}; }
  const S = {};
  const values = () => ({clock: S.clock, moveSec: S.moveSec, deckSize: S.deckSize, format: S.format, preset: S.preset, worlds: S.worlds.slice()});
  Object.assign(S, clean(saved));
  Object.defineProperties(S, {
    formats: {value: FORMATS},
    moveSecs: {value: MOVE_SECS},
    deckSizes: {value: DECK_SIZES},
    label: {value: label},
    // The preset stored as 'Standard' shows as Full Table (time-control.md: Standard is the time-control name).
    presetName: {value: p => p === 'Standard' ? 'Full Table' : p},
    presets: {value: PRESETS},
    chaos: {value: CHAOS},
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
