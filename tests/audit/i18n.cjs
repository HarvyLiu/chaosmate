'use strict';
// Language audit (docs/design/i18n.md section 6), Node only. Loads game.js and app/i18n/* in a vm and checks:
// - CM.t: placeholders, id nouns (Piece, Card, Seat, Army), {card:id}, plurals, English fallback, missing key \u2192 key.
// - Key parity: zh-TW has no key English lacks, the same placeholder names per shared key, an .other for every
//   plural; every card, rank, piece, seat and army resolves in English. Missing zh-TW keys are counted; with
//   --strict (from stage 3 on) each one fails.
// - Encoding: zh-TW.js decodes as strict UTF-8; no U+FFFD under app/; i18n.js and en.js are ASCII (\u escapes);
//   zh-TW values hold no Latin letters except squares (e4), placeholders, EN and Chaosmate.
// - Default language: navigator.languages cases and a saved choice; set() saves, sets <html lang>, emits 'lang'.
// - Results: CM.i18n.parseResult over every engine and server result shape.
// - Static scan (tasks/i18n/count.js): prose literals in app/screens, app/ui and app/core/shell.js may only go
//   down from tasks/i18n/baseline.json (a ratchet; 0 at the end of stage 2). --baseline rewrites the baseline.
// Usage: node tests/audit/i18n.cjs [--strict] [--baseline]
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..', '..');
const scan = require(path.join(root, 'tasks', 'i18n', 'count.js'));
const STRICT = process.argv.includes('--strict'), REBASE = process.argv.includes('--baseline');
let passed = 0;
const notes = [];
function ok(cond, msg) { if (!cond) throw new Error(msg); passed++; }
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// A fresh app context: game.js plus the i18n files, with an optional fake browser (localStorage, navigator, html).
function load(env) {
  const e = env || {};
  const store = new Map(Object.entries(e.saved || {}));
  const html = {lang: ''}, events = [];
  const ctx = {console};
  if (e.browser) {
    ctx.localStorage = {getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v))};
    ctx.navigator = {languages: e.languages || [], language: (e.languages || [])[0] || ''};
    ctx.document = {documentElement: html};
  }
  vm.createContext(ctx);
  for (const f of ['game.js', 'app/i18n/i18n.js', 'app/i18n/en.js', 'app/i18n/zh-TW.js']) vm.runInContext(read(f), ctx, {filename: f});
  ctx.CM.bus = {emit: (n, d) => events.push([n, d])};
  return {ctx, CM: ctx.CM, store, html, events, run: code => vm.runInContext(code, ctx)};
}

function api() {
  const {CM, run} = load();
  CM.i18n.add('en', {'x.snare': 'Snare on {sq}: the {lostPiece} is gone', 'x.turns.one': '{n} turn', 'x.turns.other': '{n} turns',
    'x.who': '{moverSeat} moves the {movedArmy}; {playedCard} beats {card:retreat}.', 'x.label': '{bigPieceLabel}', 'x.only': 'Only English'});
  CM.i18n.add('zh-TW', {'x.snare': 'ZH {sq} {lostPiece}', 'x.turns.other': 'ZH {n}'});
  ok(CM.t('x.snare', {sq: 'e4', lostPiece: 'n'}) === 'Snare on e4: the knight is gone', 't: named placeholder and a Piece noun');
  ok(CM.t('x.turns', {n: 1}) === '1 turn' && CM.t('x.turns', {n: 2}) === '2 turns' && CM.t('x.turns', {n: 0}) === '0 turns', 't: plural one/other');
  ok(CM.t('x.who', {moverSeat: 'White', movedArmy: 'Black', playedCard: 'lance'}) === 'White moves the Black army; Long Lunch beats Cold Feet.', 't: Seat, Army, Card vars and {card:id}');
  ok(CM.t('x.label', {bigPieceLabel: 'Q'}) === 'Queen', 't: a PieceLabel var gives the label form');
  ok(CM.t('no.such.key') === 'no.such.key', 't: a missing key shows the key (the audit catches it)');
  ok(CM.t('x.snare', {}) === 'Snare on {sq}: the {lostPiece} is gone', 't: a missing var leaves its placeholder');
  ok(CM.cardName('boots') === run('cards.boots[1]') && CM.cardText('boots') === run('cards.boots[2]') && CM.rankName(4) === run('ranks[4]'), 'English card name, rule and rank come from game.js');
  CM.i18n.set('zh-TW');
  ok(CM.t('x.snare', {sq: 'e4', lostPiece: 'n'}) === 'ZH e4 ' + (CM.i18n.has('piece.n', 'zh-TW') ? CM.pieceName('n') : 'knight') && CM.pieceName('n') !== '', 'zh-TW: template used; the noun comes from zh-TW (English when zh-TW lacks it)');
  ok(CM.t('x.turns', {n: 1}) === 'ZH 1', 'zh-TW: one turn uses .other when Chinese has no .one');
  ok(CM.t('x.only') === 'Only English', 'zh-TW: a key Chinese lacks falls back to English');
}

function parity() {
  const {CM, run} = load();
  const en = new Set(CM.i18n.keys('en')), zh = CM.i18n.keys('zh-TW');
  const ids = run('Object.keys(cards)'), nRanks = run('ranks.length');
  const derived = [...ids.flatMap(id => [`card.${id}.name`, `card.${id}.text`]), ...Array.from({length: nRanks}, (_, n) => `rank.${n}`)];
  const required = [...derived, ...'pnbrqkd*'.split('').flatMap(c => [`piece.${c}`, `piece.${c}.label`]), 'seat.White', 'seat.Black', 'army.White', 'army.Black'];
  ok(ids.length === 44, `44 cards in game.js (${ids.length})`);
  const noEn = required.filter(k => !CM.i18n.has(k, 'en'));
  ok(!noEn.length, 'every card, rank, piece, seat and army resolves in English: ' + noEn.join(', '));
  const all = new Set([...en, ...derived]);
  const extra = zh.filter(k => !all.has(k) && !all.has(k.replace(/\.(one|other)$/, '') + '.one'));
  ok(!extra.length, 'zh-TW has no key English lacks: ' + extra.slice(0, 10).join(', '));
  const ph = s => [...String(s).matchAll(/\{(\w+(?::[\w-]+)?)\}/g)].map(m => m[1]).sort().join(',');
  const enOf = k => { const prev = CM.i18n.lang(); CM.i18n.set('en'); const v = CM.t(k); CM.i18n.set(prev); return v; };
  const zhRaw = (k => { CM.i18n.set('zh-TW'); const v = CM.t(k); CM.i18n.set('en'); return v; });
  const shared = zh.filter(k => all.has(k));
  const bad = shared.filter(k => ph(enOf(k)) !== ph(zhRaw(k)));
  ok(!bad.length, 'same placeholders in both languages: ' + bad.slice(0, 10).join(', '));
  const one = [...en].filter(k => k.endsWith('.one')).filter(k => !en.has(k.slice(0, -4) + '.other'));
  ok(!one.length, 'every English plural has an .other: ' + one.join(', '));
  const zhSet = new Set(zh), wanted = [...new Set([...en].map(k => k.replace(/\.one$/, '.other')).concat(required))];
  const missing = wanted.filter(k => !zhSet.has(k));
  notes.push(`zh-TW keys: ${zh.length}; missing ${missing.length} of ${wanted.length}`);
  if (STRICT) ok(!missing.length, 'zh-TW has every key (strict): ' + missing.slice(0, 15).join(', '));
}

function encoding() {
  const buf = fs.readFileSync(path.join(root, 'app/i18n/zh-TW.js'));
  let text = '';
  try { text = new TextDecoder('utf-8', {fatal: true}).decode(buf); } catch { text = null; }
  ok(text !== null, 'zh-TW.js decodes as strict UTF-8');
  ok(buf[0] !== 0xEF, 'zh-TW.js has no byte order mark');
  const files = fs.readdirSync(path.join(root, 'app'), {recursive: true}).filter(f => /\.(js|css)$/.test(f)).map(f => path.join('app', f));
  const fffd = files.filter(f => read(f).includes('\ufffd'));
  ok(!fffd.length, 'no U+FFFD under app/: ' + fffd.join(', '));
  const nonAscii = ['app/i18n/i18n.js', 'app/i18n/en.js'].filter(f => /[^\x00-\x7f]/.test(read(f)));
  ok(!nonAscii.length, 'i18n.js and en.js are ASCII (\\u escapes): ' + nonAscii.join(', '));
  const {CM} = load();
  CM.i18n.set('zh-TW');
  // lang.* holds the language names as endonyms ("English") and the bilingual toggle label, never translated.
  const latin = CM.i18n.keys('zh-TW').filter(k => !k.startsWith('lang.') && /[A-Za-z]/.test(CM.t(k).replace(/\{[^}]*\}/g, '').replace(/\b[a-h][1-8]\b/g, '').replace(/\b(EN|Chaosmate)\b/g, '')));
  ok(!latin.length, 'zh-TW values hold no Latin letters outside the allowlist: ' + latin.slice(0, 10).join(', '));
}

function defaults() {
  const cases = [[['zh-TW'], 'zh-TW'], [['zh-Hant-HK'], 'zh-TW'], [['zh-HK'], 'zh-TW'], [['zh-MO'], 'zh-TW'], [['zh-Hant'], 'zh-TW'],
    [['zh-CN'], 'en'], [['zh'], 'en'], [['zh-Hans-TW'], 'en'], [['en-US'], 'en'], [['fr'], 'en'], [[], 'en'],
    [['fr', 'zh-TW'], 'zh-TW'], [['en-GB', 'zh-TW'], 'en'], [['zh-CN', 'zh-TW'], 'en']];
  for (const [list, want] of cases) {
    const t = load({browser: true, languages: list});
    ok(t.CM.i18n.lang() === want, `default for ${JSON.stringify(list)} is ${want} (got ${t.CM.i18n.lang()})`);
    ok(t.html.lang === (want === 'en' ? 'en' : 'zh-Hant-TW'), `<html lang> for ${JSON.stringify(list)}`);
  }
  const saved = load({browser: true, languages: ['zh-TW'], saved: {'cm.lang': 'en'}});
  ok(saved.CM.i18n.lang() === 'en', 'a saved choice wins over navigator.languages');
  const junk = load({browser: true, languages: ['zh-TW'], saved: {'cm.lang': 'xx'}});
  ok(junk.CM.i18n.lang() === 'zh-TW', 'an unknown saved value is ignored');
  const t = load({browser: true, languages: ['en-US'], saved: {'cm.settings': '{}'}});
  t.CM.i18n.set('zh-TW');
  ok(t.store.get('cm.lang') === 'zh-TW' && t.store.get('cm.settings') === '{}', 'set() saves cm.lang apart from cm.settings');
  ok(t.html.lang === 'zh-Hant-TW' && t.events.length === 1 && t.events[0][0] === 'lang' && t.events[0][1].lang === 'zh-TW', 'set() sets <html lang> and emits lang once');
  t.CM.i18n.set('zh-TW'); t.CM.i18n.set('fr');
  ok(t.events.length === 1 && t.CM.i18n.lang() === 'zh-TW', 'setting the same or an unknown language emits nothing');
}

function results() {
  const {CM, run} = load();
  const P = r => JSON.parse(JSON.stringify(CM.i18n.parseResult(r)));
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const hill = run('cards.hill[1]'), race = run('cards.race[1]');
  ok(eq(P('White seat wins (White army) \u00b7 checkmate'), {winner: 'White', army: null, draw: false, how: 'checkmate', raw: 'White seat wins (White army) \u00b7 checkmate'}), 'parse: checkmate, own army');
  ok(P('Black seat wins (White army) \u00b7 checkmate').army === 'White', 'parse: the winning seat commanded the other army');
  ok(eq(['time', 'resignation', 'abandoned'].map(h => P(`White seat wins \u00b7 ${h}`).how), ['time', 'resignation', 'abandoned']), 'parse: time, resignation, abandoned (session and server)');
  ok(P(`Black seat wins (Black army) \u00b7 ${hill}`).how === 'hill' && P(`White wins \u00b7 ${race}`).how === 'race', 'parse: a world win names the card id (also the raw engine form)');
  ok(eq(P('Draw \u00b7 stalemate'), {winner: null, army: null, draw: true, how: 'stalemate', raw: 'Draw \u00b7 stalemate'}), 'parse: stalemate');
  ok(eq(P(''), {winner: null, army: null, draw: false, how: '', raw: ''}), 'parse: no result');
  // The engine and the server must still produce only these shapes.
  const shapes = [read('game.js'), read('app/core/session.js'), read('server/src/match.js')].join('\n').match(/seat wins[^`'"]*/g) || [];
  ok(shapes.length >= 5, 'result shapes found in game.js, session.js and the server: ' + shapes.length);
}

function staticScan() {
  const dirs = ['app/screens', 'app/ui'];
  const files = [...dirs.flatMap(d => fs.readdirSync(path.join(root, d)).filter(f => f.endsWith('.js')).map(f => `${d}/${f}`)), 'app/core/shell.js'];
  const now = Object.fromEntries(files.map(f => [f, scan.scanFile(path.join(root, f), {audit: true}).length]));
  const file = path.join(root, 'tasks', 'i18n', 'baseline.json');
  if (REBASE || !fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(now, null, 2) + '\n');
  const base = JSON.parse(fs.readFileSync(file, 'utf8'));
  const up = files.filter(f => now[f] > (base[f] || 0)).map(f => `${f} ${base[f] || 0} \u2192 ${now[f]}`);
  ok(!up.length, 'English prose literals only go down (tasks/i18n/baseline.json): ' + up.join(', '));
  const total = Object.values(now).reduce((a, b) => a + b, 0);
  notes.push(`static scan: ${total} prose literals left in ${files.filter(f => now[f]).length} files (${files.filter(f => now[f]).map(f => `${path.basename(f)} ${now[f]}`).join(', ')})`);
}

try {
  api(); parity(); encoding(); defaults(); results(); staticScan();
  for (const n of notes) console.log('  ' + n);
  console.log(`i18n audit: ${passed} checks passed${STRICT ? ' (strict)' : ''}`);
} catch (e) {
  for (const n of notes) console.log('  ' + n);
  console.error(`i18n audit FAILED after ${passed} checks: ${e.message}`);
  process.exit(1);
}
