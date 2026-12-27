'use strict';
// CM.decks: deck rules and storage, ported from v2 binder.js/ui.js.
// Storage: localStorage.cmDecks = {"preset|format|worlds|seat": [ids]}. The worlds field keeps the
// v2 full-world namespace (docs/design/table-rules.md). In Standard time control
// (settings.clock 'move') the format part is 'Deck<size>', e.g. Deck15 (docs/design/time-control.md).
// Rank quotas follow the deck size: up to 6 the Bullet row, up to 10 Blitz, else Rapid, scaled by size/18 above 18.
// A saved draft that breaks today's rules (a rarity change, a narrower preset) keeps its longest valid
// prefix and is stored back; only a missing or non-list draft falls back to the starter deck.
(function () {
  // One column per rank; the 7th is Jester, its own bucket outside the ladder (docs/design/cards-v2.md section 1).
  const LIMITS = {Bullet: [3, 2, 2, 1, 1, 1, 1], Blitz: [5, 4, 3, 2, 1, 2, 1], Rapid: [7, 5, 4, 3, 2, 2, 2]};
  const SEATS = ['White', 'Black'];
  const DRAFT_WORLD_KEY = 'duel,race,hill,chaos'; // Preserve each preset's saved drafts as the catalogue grows.
  const OLD = ['Standard', 'House Rules', 'Quiet Table']; // old-draft copy order (table-rules.md section 5)
  const disabled = id => id === 'swap'; // Temporarily unavailable for new matches.
  let saved = {};
  let persisted = {};
  function readStorage() {
    const raw = localStorage.getItem('cmDecks');
    let data;
    try { data = JSON.parse(raw); } catch { return {}; }
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  }
  function reload() {
    try { persisted = readStorage(); } catch { persisted = {}; }
    saved = {...persisted};
    let changed = adopt();
    for (const [k, list] of Object.entries(saved)) {
      if (!Array.isArray(list) || !list.some(disabled)) continue;
      saved[k] = list.filter(id => !disabled(id));
      changed = true;
    }
    if (changed) store();
  }
  // Old drafts (Quiet Table, House Rules, or Full Table under a narrowed worlds list) are copied to the matching
  // Full Table key when that key has none; old keys stay. get() trims a copy that breaks today's quotas.
  function adopt() {
    let changed = false;
    for (const preset of OLD) {
      for (const k of Object.keys(saved)) {
        const part = k.split('|');
        if (part.length !== 4 || part[0] !== preset || (preset === 'Standard' && part[2] === DRAFT_WORLD_KEY)) continue;
        const to = ['Standard', part[1], DRAFT_WORLD_KEY, part[3]].join('|');
        if (Array.isArray(saved[k]) && !Array.isArray(saved[to])) { saved[to] = saved[k].slice(); changed = true; }
      }
    }
    return changed;
  }
  function store() {
    try {
      const disk = readStorage();
      for (const k of new Set([...Object.keys(saved), ...Object.keys(persisted)])) {
        if (JSON.stringify(saved[k]) === JSON.stringify(persisted[k])) continue;
        if (Object.hasOwn(saved, k)) disk[k] = saved[k];
        else delete disk[k];
      }
      localStorage.setItem('cmDecks', JSON.stringify(disk));
      saved = {...disk};
      persisted = disk;
    } catch {}
  }
  const cfg = () => CM.settings;
  const standard = (settings = cfg()) => settings.clock === 'move';
  const size = (settings = cfg()) => standard(settings) ? settings.deckSize : formats[settings.format][2];
  const cap = id => cards[id][0] >= 4 ? 1 : 2; // Legendary, Chaos and Jester: one copy
  const key = seat => [cfg().preset, standard() ? 'Deck' + size() : cfg().format, DRAFT_WORLD_KEY, seat].join('|');
  // Full Table: every card. Chaos: no world cards (the opening world holds all game; Jester stays). Unhinged: no Pandemonium.
  function allowed(id, {preset}) {
    return typeof id === 'string' && Object.hasOwn(cards, id) && !disabled(id) &&
      (preset === 'Chaos' ? cards[id][0] !== 5 : preset !== 'Unhinged' || id !== 'chaos');
  }
  const pool = (settings = cfg()) => Object.keys(cards).filter(id => allowed(id, settings));
  function quotas(settings = cfg()) {
    const n = size(settings), tier = n <= 6 ? 'Bullet' : n <= 10 ? 'Blitz' : 'Rapid';
    let q = LIMITS[tier].slice();
    if (n > 18) q = q.map(x => Math.ceil(x * n / 18));
    if (settings.preset === 'Chaos') q[5] = 0;
    if (settings.preset === 'Unhinged') q[5] = Math.min(q[5], pool(settings).filter(id => cards[id][0] === 5).length);
    return q;
  }
  const copies = (list, id) => list.filter(k => k === id).length;
  const used = (list, r) => list.filter(k => cards[k][0] === r).length;
  function reason(list, id, settings = cfg()) {
    if (disabled(id)) return 'Temporarily disabled';
    if (!allowed(id, settings)) return 'Outside preset';
    if (copies(list, id) >= cap(id)) return 'Copy limit';
    const r = cards[id][0];
    if (used(list, r) >= quotas(settings)[r]) return `${ranks[r]} limit`;
    return list.length >= size(settings) ? 'Deck full' : '';
  }
  function valid(list, settings = cfg()) {
    if (!Array.isArray(list) || list.length > size(settings)) return false;
    const prefix = [];
    for (const id of list) {
      if (reason(prefix, id, settings)) return false;
      prefix.push(id);
    }
    return true; // An unfinished deck is a valid saved draft; setup checks its size.
  }
  const MAX_CODE_LENGTH = 1024;
  const encode = list => 'CM1:' + list.join(',');
  function decode(code, settings = cfg()) {
    if (typeof code !== 'string') return {error: 'syntax'};
    if (code.length > MAX_CODE_LENGTH) return {error: 'length'};
    const match = /^CM([0-9]+):([\s\S]*)$/i.exec(code.trim());
    if (!match) return {error: 'syntax'};
    const [, version, payload] = match;
    if (version !== '1') return {error: 'version'};
    if (payload && !/^[a-z0-9]+(?:,[a-z0-9]+)*$/.test(payload)) return {error: 'syntax'};
    const ids = payload ? payload.split(',') : [];
    if (ids.length > size(settings)) return {error: 'size'};
    const list = [];
    for (const id of ids) {
      if (!Object.hasOwn(cards, id)) return {error: 'unknown', id};
      const why = reason(list, id, settings);
      if (why) return {error: 'rule', id, why};
      list.push(id);
    }
    return {list};
  }
  // Choose among eligible IDs for each slot using the supplied settings.
  function randomDeck(random, settings = cfg()) {
    const list = [], ids = pool(settings), count = size(settings);
    while (list.length < count) {
      const eligible = ids.filter(id => !reason(list, id, settings));
      if (!eligible.length) throw new Error(`Insufficient legal cards for ${settings.preset} / ${count} cards`);
      list.push(eligible[Math.floor(random() * eligible.length)]);
    }
    return list;
  }
  function starter() {
    const list = [], ids = pool();
    // Alternate ranks and exhaust unique faces before filling with second copies.
    const groups = ranks.map((_, r) => ids.filter(id => cards[id][0] === r));
    const order = [];
    for (let i = 0; groups.some(g => i < g.length); i++) {
      for (const g of groups) if (g[i]) order.push(g[i]);
    }
    for (let pass = 0; pass < Math.max(...ids.map(cap)); pass++) {
      for (const id of order) if (!reason(list, id)) list.push(id);
      if (list.length === size()) return list;
    }
    throw new Error(`Insufficient legal cards for ${cfg().preset} / ${size()} cards`);
  }
  function check(seat) { if (!SEATS.includes(seat)) throw new Error('Unknown seat ' + seat); }
  // Longest prefix of `list` that is a valid draft under the current settings.
  function trim(list) {
    const prefix = [];
    for (const id of list.filter(id => !disabled(id)).slice(0, size())) {
      if (typeof id !== 'string' || reason(prefix, id)) break;
      prefix.push(id);
    }
    return prefix;
  }
  function get(seat) {
    check(seat);
    const k = key(seat);
    try { syncDraft(k, readStorage()); } catch {}
    const draft = saved[k];
    if (!Array.isArray(draft)) return starter();
    if (valid(draft)) return draft.slice();
    saved[k] = trim(draft);
    store();
    return saved[k].slice();
  }
  // Read through changes from another tab without overwriting unrelated stored drafts.
  function syncDraft(k, disk) {
    if (JSON.stringify(disk[k]) === JSON.stringify(persisted[k])) return;
    if (Object.hasOwn(disk, k)) saved[k] = persisted[k] = disk[k];
    else { delete saved[k]; delete persisted[k]; }
  }
  function snapshot(seat) {
    check(seat);
    const k = key(seat);
    try { syncDraft(k, readStorage()); } catch {} // Export and preview also work with storage blocked.
    const draft = saved[k];
    return {matches: currentKey => currentKey === k && saved[k] === draft,
      list: Array.isArray(draft) ? trim(draft) : starter()};
  }
  function replace(seat, expected, list) {
    check(seat);
    const k = key(seat);
    if (!expected.matches(k) || !valid(list)) return 'stale';
    const next = list.slice();
    let disk;
    try {
      disk = readStorage();
      syncDraft(k, disk);
      if (!expected.matches(k)) return 'stale';
      localStorage.setItem('cmDecks', JSON.stringify({...disk, [k]: next}));
    } catch { return 'save'; }
    // Keep subsequent Collection edits from restoring older copies of drafts changed in another tab.
    for (const draftKey of new Set([...Object.keys(disk), ...Object.keys(persisted)])) {
      if (draftKey.includes('|')) syncDraft(draftKey, disk);
    }
    saved[k] = persisted[k] = next;
    CM.bus.emit('deck', {seat, list: next.slice()});
    return 'saved';
  }
  function commit(seat, list) {
    saved[key(seat)] = list;
    store();
    CM.bus.emit('deck', {seat, list: list.slice()});
    return true;
  }
  function add(seat, id) {
    const list = get(seat);
    if (reason(list, id)) return false;
    list.push(id);
    return commit(seat, list);
  }
  function remove(seat, id) {
    const list = get(seat);
    if (!list.includes(id)) return false;
    list.splice(list.indexOf(id), 1);
    return commit(seat, list);
  }
  function reset(seat) {
    check(seat);
    const k = key(seat);
    try { syncDraft(k, readStorage()); } catch {}
    delete saved[k];
    store();
    CM.bus.emit('deck', {seat, list: get(seat)});
  }
  function randomize(seat, random = Math.random) {
    check(seat);
    return commit(seat, randomDeck(random));
  }
  const ready = seat => get(seat).length === size();
  reload();
  CM.decks = {pool, size, cap, quotas, reason, valid, trim, starter, randomDeck, get, add, remove, reset, randomize, ready, key, reload,
    encode, decode, snapshot, replace, MAX_CODE_LENGTH};
})();
