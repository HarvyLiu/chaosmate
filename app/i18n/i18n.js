'use strict';
// CM.i18n and CM.t: the language toggle (docs/design/i18n.md). Loaded after settings.js and before card.js; the
// tables follow it (app/i18n/en.js, app/i18n/zh-TW.js). Works in the browser and in a Node vm (no DOM needed).
// CM.t(key, vars)      the string in the current language, else English, else the key itself (tests/audit/i18n.cjs
//                      catches a missing key). Placeholders are named: 'Snare on {sq}'. A var whose name ends in
//                      Piece, PieceLabel, Card, Seat or Army holds an id and is rendered by the helpers below, e.g.
//                      CM.t('x', {movedPiece: 'n'}) \u2192 'knight' / '\u9a0e\u58eb'. '{card:retreat}' in a template names
//                      a card by id, so renaming that card renames every rule that mentions it.
//                      Plurals: when the key is missing and vars.n is a number, key.one (n === 1) or key.other is used.
// CM.i18n.lang()       'en' | 'zh-TW'.   CM.i18n.set(lang) saves it in localStorage['cm.lang'] (apart from
//                      cm.settings), sets <html lang> (en | zh-Hant-TW) and emits bus 'lang' {lang}.
// CM.i18n.add(lang, table)  merges a flat {dotted.key: string} table.   CM.i18n.has(key, lang)   CM.i18n.keys(lang)
// CM.i18n.pick(languages)   the default for a navigator.languages list (exported for the audit).
// CM.i18n.parseResult(result)  an engine/server result string as data (see below); CM.moments.describe renders it.
// CM.cardName(id), CM.cardText(id), CM.rankName(n)  English is read from game.js (cards[id][1], cards[id][2], ranks[n]).
// CM.pieceName(letter) the noun inside a sentence ('knight'); CM.pieceLabel(letter) a label ('Knight').
// CM.seatName('White') 'White' / '\u767d\u65b9';  CM.armyName('Black') 'Black army' / '\u9ed1\u8ecd'.
// Data (seats, armies, results, card ids) stays English everywhere; only display goes through these.
(function () {
  const root = typeof window !== 'undefined' ? window : globalThis;
  const CM = root.CM = root.CM || {};
  const KEY = 'cm.lang', LANGS = ['en', 'zh-TW'], HTML_LANG = {en: 'en', 'zh-TW': 'zh-Hant-TW'};
  const tables = {en: {}, 'zh-TW': {}};
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  // English engine text comes from game.js so there is one English source for card names, rules and ranks.
  function derived(key) {
    let m = /^card\.([^.]+)\.(name|text)$/.exec(key);
    if (m && typeof cards !== 'undefined' && hasOwn(cards, m[1])) return cards[m[1]][m[2] === 'name' ? 1 : 2];
    m = /^rank\.(\d+)$/.exec(key);
    if (m && typeof ranks !== 'undefined' && ranks[m[1]] != null) return ranks[m[1]];
    return undefined;
  }
  function lookup(lang, key) {
    const t = tables[lang];
    if (t && hasOwn(t, key)) return t[key];
    return lang === 'en' ? derived(key) : undefined;
  }

  // navigator.languages in order: the first tag we can serve decides. Traditional Chinese (zh-TW, zh-Hant*, zh-HK,
  // zh-MO) gives zh-TW; any other Chinese gives English (a Simplified reader is better served by English); en* gives
  // English; other languages are skipped. Nothing usable: English.
  function pick(list) {
    for (const raw of list || []) {
      const tag = String(raw || '').toLowerCase();
      if (/^zh(-|$)/.test(tag)) return /^zh-(tw|hk|mo|hant)(-|$)/.test(tag) ? 'zh-TW' : 'en';
      if (/^en(-|$)/.test(tag)) return 'en';
    }
    return 'en';
  }
  function initial() {
    try { const saved = localStorage.getItem(KEY); if (LANGS.includes(saved)) return saved; } catch {}
    const nav = typeof navigator !== 'undefined' ? (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]) : [];
    return pick(nav);
  }
  let current = initial();
  function applyHtml() {
    if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = HTML_LANG[current];
  }
  applyHtml();

  function set(lang) {
    if (!LANGS.includes(lang)) return current;
    try { localStorage.setItem(KEY, lang); } catch {}
    if (lang === current) { applyHtml(); return current; }
    current = lang;
    applyHtml();
    if (CM.bus) CM.bus.emit('lang', {lang});
    return current;
  }

  function raw(key, vars) {
    let s = lookup(current, key);
    if (s === undefined && current !== 'en') s = lookup('en', key);
    if (s === undefined && vars && typeof vars.n === 'number') {
      const form = key + (vars.n === 1 ? '.one' : '.other');
      s = lookup(current, form);
      if (s === undefined && vars.n === 1) s = lookup(current, key + '.other');
      if (s === undefined) s = lookup('en', form);
    }
    return s;
  }
  function value(name, v) {
    if (v == null) return '';
    if (/PieceLabel$/.test(name)) return pieceLabel(v);
    if (/Piece$/.test(name)) return pieceName(v);
    if (/Card$/.test(name)) return cardName(v);
    if (/Seat$/.test(name)) return seatName(v);
    if (/Army$/.test(name)) return armyName(v);
    return String(v);
  }
  function t(key, vars) {
    const s = raw(key, vars);
    if (s === undefined) return key;
    return String(s).replace(/\{(\w+)(?::([\w-]+))?\}/g, (all, name, arg) => {
      if (arg !== undefined) return name === 'card' ? cardName(arg) : all;
      return vars && hasOwn(vars, name) ? value(name, vars[name]) : all;
    });
  }

  // Engine and server results stay English ('White seat wins (Black army) \u00b7 checkmate', 'White wins \u00b7 Claim
  // the Throne', 'Draw \u00b7 stalemate'), so they are parsed into data here and rendered in the reader's language.
  // \u2192 {winner: 'White'|'Black'|null, army: the winning army when it differs from the seat, else null, draw,
  //    how: 'checkmate'|'time'|'resignation'|'abandoned'|'stalemate'|<world card id>|<unknown English text>|''}
  function parseResult(result) {
    const r = String(result || '').trim();
    const out = {winner: null, army: null, draw: false, how: '', raw: r};
    const m = r.match(/^(White|Black)(?: seat)? wins(?: \((White|Black) army\))?\s*\u00b7?\s*(.*)$/);
    const named = how => {
      if (typeof cards === 'undefined') return how;
      const world = Object.keys(cards).find(id => cards[id][0] === 5 && cards[id][1] === how);
      return world || how;
    };
    if (m) { out.winner = m[1]; out.army = m[2] && m[2] !== m[1] ? m[2] : null; out.how = named(m[3].trim()); return out; }
    if (/^Draw/.test(r)) { out.draw = true; out.how = (r.split('\u00b7')[1] || '').trim(); }
    return out;
  }

  const cardName = id => t('card.' + id + '.name');
  const cardText = id => t('card.' + id + '.text');
  const rankName = n => t('rank.' + n);
  const letter = c => String(c || '').toLowerCase();
  const pieceName = c => t('piece.' + letter(c));
  const pieceLabel = c => t('piece.' + letter(c) + '.label');
  const seatName = s => t('seat.' + s);
  const armyName = a => t('army.' + a);

  CM.i18n = {
    langs: LANGS.slice(), htmlLang: l => HTML_LANG[l], lang: () => current, set, pick, parseResult,
    add(lang, table) { if (tables[lang]) Object.assign(tables[lang], table || {}); },
    has: (key, lang) => lookup(lang || current, key) !== undefined,
    keys: lang => Object.keys(tables[lang] || {})
  };
  CM.t = t;
  CM.cardName = cardName; CM.cardText = cardText; CM.rankName = rankName;
  CM.pieceName = pieceName; CM.pieceLabel = pieceLabel; CM.seatName = seatName; CM.armyName = armyName;
})();
