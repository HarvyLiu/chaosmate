'use strict';
// CM.settings: {format, preset, worlds}, persisted in localStorage['cm.settings'].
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
      format: FORMATS.includes(v.format) ? v.format : 'Blitz',
      preset: PRESETS.includes(v.preset) ? v.preset : 'Standard',
      worlds: Array.isArray(v.worlds) ? CHAOS.filter(id => v.worlds.includes(id)) : CHAOS.slice()
    };
  }
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { saved = {}; }
  const S = {};
  const values = () => ({format: S.format, preset: S.preset, worlds: S.worlds.slice()});
  Object.assign(S, clean(saved));
  Object.defineProperties(S, {
    formats: {value: FORMATS},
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
