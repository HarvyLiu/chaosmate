// Review sheet for the Traditional Chinese table (docs/design/i18n.md section 7). Node only, no dependencies.
//   node tools/i18n-sheet.mjs export [--all] [out.csv]   writes docs/i18n/review-zh-TW.csv (UTF-8 with a BOM, CRLF, for
//       Excel and Google Sheets). Row 1 asks the chess-term question, then a placeholder legend, then rows grouped:
//       glossary, cards (name, rule, why, fine print, demo captions, then the shared How it plays strings), screens.
//       Screens list only keys that have Chinese unless --all is given.
//   node tools/i18n-sheet.mjs import <file.csv>          reads a sheet (this layout; columns are found by header name),
//       takes "better wording" where filled, else the Chinese column, and rewrites app/i18n/zh-TW.js. Rows with an empty
//       value keep the current Chinese. A row whose placeholders differ from English, an unknown key, a {card:id} naming
//       no card, or a U+FFFD rejects the whole import: nothing is written.
// This script is the only writer of app/i18n/zh-TW.js (raw UTF-8 via fs.writeFileSync(..., 'utf8')). Keep this file
// ASCII: Chinese in it is written as \u{...} escapes (the agent tool layer decodes the 4-digit form into raw text). Card "name plays on" notes live in docs/i18n/name-notes.json.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ZH_FILE = path.join(root, 'app', 'i18n', 'zh-TW.js');
const SHEET = path.join(root, 'docs', 'i18n', 'review-zh-TW.csv');
const ZH = '\u{4e2d}\u{6587}';
const COLS = ['key', 'where it shows', 'English', ZH, 'name plays on', 'max length', 'OK? (Y/N)', 'better wording', 'note'];
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// Loads game.js and the tables in a vm and keeps each table's raw templates (CM.t would fill {card:id}).
function load() {
  const ctx = {console};
  vm.createContext(ctx);
  vm.runInContext(read('game.js'), ctx, {filename: 'game.js'});
  vm.runInContext(read('app/i18n/i18n.js'), ctx, {filename: 'i18n.js'});
  const raw = {en: {}, 'zh-TW': {}}, add = ctx.CM.i18n.add;
  ctx.CM.i18n.add = (lang, table) => { Object.assign(raw[lang], table || {}); add(lang, table); };
  vm.runInContext(read('app/i18n/en.js'), ctx, {filename: 'en.js'});
  vm.runInContext(fs.readFileSync(ZH_FILE, 'utf8'), ctx, {filename: 'zh-TW.js'});
  const cards = vm.runInContext('cards', ctx), ranks = vm.runInContext('ranks', ctx);
  const ids = Object.keys(cards);
  const en = {};
  for (const id of ids) { en[`card.${id}.name`] = cards[id][1]; en[`card.${id}.text`] = cards[id][2]; }
  ranks.forEach((r, n) => { en[`rank.${n}`] = r; });
  Object.assign(en, raw.en);
  return {en, zh: raw['zh-TW'], ids, cards};
}

// Placeholder names, sorted; {card:id} references are names of cards, not variables, so they are left out.
const vars = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
const cardRefs = s => [...String(s).matchAll(/\{card:([\w-]+)\}/g)].map(m => m[1]);

// ---------- CSV ----------
const cell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}

// ---------- export ----------
// Fine-print rows in card-help.js pair a label key with a text key; the sheet says which label a text sits beside.
function fineLabels(en) {
  const src = read('app/ui/card-help.js'), out = {};
  for (const m of src.matchAll(/'(help\.label\.\w+)',\s*'(help\.[\w.]+\.text)'/g)) out[m[2]] = m[1];
  for (const m of src.matchAll(/NO_CAPTURE\('(help\.[\w.]+\.text)'\)/g)) out[m[1]] = 'help.label.nocapture';
  for (const k of Object.keys(out)) out[k] = en[out[k]] || out[k];
  return out;
}
const MAX = [[/^card\.[^.]+\.name$/, 6], [/^card\.[^.]+\.text$/, 40], [/^help\.[^.]+\.say\.\d+$/, 36], [/^help\.label\./, 6],
  [/^(piece|seat|army|rank|kind)\./, 4]];
function where(k, labels) {
  let m;
  if ((m = /^card\.([^.]+)\.name$/.exec(k))) return 'Card name (hand, inspect, collection, game log)';
  if ((m = /^card\.([^.]+)\.text$/.exec(k))) return 'Card rule (the card face)';
  if ((m = /^help\.([^.]+)\.why$/.exec(k))) return 'How it plays: Why it matters';
  if ((m = /^help\.([^.]+)\.fine\.(\d+)\.text$/.exec(k))) return `How it plays: fine print, after the label "${labels[k] || '?'}"`;
  if ((m = /^help\.([^.]+)\.say\.(\d+)$/.exec(k))) return `How it plays: demo caption ${m[2]}`;
  if (/^help\.[^.]+\.banner$/.test(k)) return 'How it plays: world banner in the demo';
  if (/^help\.label\./.test(k)) return 'How it plays: fine-print label (short, bold)';
  if (/^help\.fine\./.test(k)) return 'How it plays: fine print shared by many cards';
  if (/^help\.world\./.test(k)) return 'How it plays: fine print on world cards';
  if (/^help\.result/.test(k)) return 'How it plays: result line at the end of a world demo';
  if (/^help\./.test(k)) return 'How it plays: dialog heading, button or picture label';
  if (/^piece\.[^.]+\.label$/.test(k)) return 'Piece name as a label (promotion picker, chips)';
  if (/^piece\./.test(k)) return 'Piece name inside a sentence';
  if (/^seat\./.test(k)) return 'Player (seat) name inside sentences and bars';
  if (/^army\./.test(k)) return 'Army name (the swap cards keep seat and army apart)';
  if (/^rank\./.test(k)) return 'Card rarity (band on the card)';
  if (/^kind\./.test(k)) return 'Card category (How it plays, collection filter)';
  if (/^result\.lead\./.test(k)) return 'Game over: how it ended, at the start of a line';
  if (/^result\./.test(k)) return 'Game over and table: result words';
  return 'Screen text: ' + k.split('.')[0];
}

function exportSheet(args) {
  const all = args.includes('--all'), out = args.find(a => !a.startsWith('--')) || SHEET;
  const {en, zh, ids} = load();
  const notes = JSON.parse(read('docs/i18n/name-notes.json'));
  const labels = fineLabels(en);
  const enKeys = Object.keys(en), used = new Set();
  const rows = [COLS];
  const take = k => { used.add(k); const m = MAX.find(([re]) => re.test(k));
    const name = /^card\.([^.]+)\.name$/.exec(k);
    rows.push([k, where(k, labels), en[k], zh[k] || '', name ? notes[name[1]] || '' : '', m ? m[1] : '', '', '', '']); };
  const head = (title, note) => rows.push(['# ' + title, '', '', '', '', '', '', '', note || '']);
  rows.push(['#question', 'Answer in "better wording": casual or formal',
    'Chess piece names: casual (king \u{570b}\u{738b}, queen \u{7687}\u{540e}, rook \u{57ce}\u{5821}, bishop \u{4e3b}\u{6559}, knight \u{9a0e}\u{58eb}, pawn \u{58eb}\u{5175}) or formal (\u{738b} \u{540e} \u{8eca} \u{8c61} \u{99ac} \u{5175})?',
    '\u{68cb}\u{5b50}\u{540d}\u{7a31}\u{ff1a}\u{53e3}\u{8a9e}\u{ff08}\u{570b}\u{738b} \u{7687}\u{540e} \u{57ce}\u{5821} \u{4e3b}\u{6559} \u{9a0e}\u{58eb} \u{58eb}\u{5175}\u{ff09}\u{9084}\u{662f}\u{6b63}\u{5f0f}\u{ff08}\u{738b} \u{540e} \u{8eca} \u{8c61} \u{99ac} \u{5175}\u{ff09}\u{ff1f}',
    '', '', '', '', 'The draft uses the casual set. The short forms \u{738b} \u{540e} \u{5175} appear only where space is tight.']);
  const legend = [['{sq}', 'a square, written the same in both languages (e4)'], ['{n} {sec}', 'a number'],
    ['{...Piece} {...PieceLabel}', 'a piece name, filled in from the glossary rows'], ['{...Seat}', 'a player: \u{767d}\u{65b9} or \u{9ed1}\u{65b9}'],
    ['{...Army}', 'an army: \u{767d}\u{8ecd} or \u{9ed1}\u{8ecd}'], ['{...Card}', 'a card name'],
    ['{card:id}', 'names that card (for example {card:retreat}); renaming the card renames every line that uses it'],
    ['{how} {text} {head}', 'a piece of text the game fills in; keep it where the sentence needs it']];
  for (const [p, what] of legend) rows.push(['#legend', 'Placeholder ' + p, what, '', '', '', '', '', 'Keep every placeholder exactly; the import rejects a row that drops or adds one.']);
  head('Glossary', 'Nouns and result words used everywhere');
  for (const k of enKeys) if (/^(seat|army|piece|rank|kind|result|help\.result)\./.test(k) || /^help\.result$/.test(k)) take(k);
  head('Cards', '44 cards in game order: name, rule, why it matters, fine print, demo captions');
  for (const id of ids) {
    for (const k of [`card.${id}.name`, `card.${id}.text`]) take(k);
    const own = enKeys.filter(k => k.startsWith(`help.${id}.`) && !used.has(k));
    const order = k => /\.why$/.test(k) ? 0 : /\.fine\./.test(k) ? 1 : /\.say\./.test(k) ? 2 : 3;
    own.sort((a, b) => order(a) - order(b) || a.localeCompare(b, 'en', {numeric: true})).forEach(take);
  }
  head('Cards: shared How it plays text', 'Fine-print labels and lines shared by several cards');
  for (const k of enKeys) if (k.startsWith('help.') && !used.has(k)) take(k);
  const screens = enKeys.filter(k => !used.has(k) && (all || zh[k]));
  head('Screens', screens.length ? '' : 'Not translated yet (the UI round comes later)');
  screens.forEach(take);
  fs.mkdirSync(path.dirname(out), {recursive: true});
  fs.writeFileSync(out, '\u{feff}' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n', 'utf8');
  const data = rows.filter(r => !r[0].startsWith('#') && r[0] !== 'key');
  const done = data.filter(r => r[3]).length;
  const over = data.filter(r => r[5] && r[3] && [...r[3].replace(/\{[^}]*\}/g, 'X')].length > r[5]);
  console.log(`exported ${data.length} rows (${done} with Chinese) to ${path.relative(root, out)}`);
  for (const r of over) console.log(`  over the length guide (${[...r[3].replace(/\{[^}]*\}/g, 'X')].length} > ${r[5]}): ${r[0]}`);
}

// ---------- import ----------
function importSheet(args) {
  const file = args.find(a => !a.startsWith('--'));
  if (!file) throw new Error('usage: node tools/i18n-sheet.mjs import <file.csv>');
  let text;
  try { text = new TextDecoder('utf-8', {fatal: true}).decode(fs.readFileSync(file)); } catch { throw new Error(`${file} is not valid UTF-8`); }
  text = text.replace(/^\u{feff}/u, '');
  const rows = parseCsv(text);
  const header = rows.shift() || [];
  const col = name => header.findIndex(h => h.trim() === name);
  const K = col('key'), Z = col(ZH), B = col('better wording');
  if (K < 0 || Z < 0) throw new Error(`header must name the columns "key" and "${ZH}"`);
  const {en, zh, ids} = load();
  const next = {...zh}, errors = [];
  let changed = 0, rowsRead = 0;
  rows.forEach((r, n) => {
    const key = (r[K] || '').trim();
    if (!key || key.startsWith('#')) return;
    rowsRead++;
    const line = n + 2;
    if (!(key in en)) { errors.push(`line ${line}: unknown key ${key}`); return; }
    const better = B >= 0 ? (r[B] || '').trim() : '';
    const value = better || (r[Z] || '').trim();
    if (!value) return;
    if (value.includes('\u{fffd}')) { errors.push(`line ${line}: ${key} holds U+FFFD (a broken character)`); return; }
    if (vars(value) !== vars(en[key])) { errors.push(`line ${line}: ${key} placeholders {${vars(value)}} differ from English {${vars(en[key])}}`); return; }
    const bad = cardRefs(value).filter(id => !ids.includes(id));
    if (bad.length) { errors.push(`line ${line}: ${key} names no card: {card:${bad.join('}, {card:')}}`); return; }
    if (next[key] !== value) changed++;
    next[key] = value;
  });
  if (errors.length) { for (const e of errors) console.error('  ' + e); throw new Error(`import rejected: ${errors.length} problem(s); nothing written`); }
  const order = Object.keys(en).filter(k => k in next).concat(Object.keys(next).filter(k => !(k in en)));
  const body = order.map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(next[k])},`).join('\n');
  const out = "'use strict';\n" +
    '// Traditional Chinese (Taiwan). GENERATED by tools/i18n-sheet.mjs import from the review sheet; never edit it by hand\n' +
    '// or through a shell (docs/design/i18n.md section 1.4). Raw UTF-8; tests/audit/i18n.cjs decodes it strictly.\n' +
    "CM.i18n.add('zh-TW', {\n" + body + (body ? '\n' : '') + '});\n';
  fs.writeFileSync(ZH_FILE, out, 'utf8');
  console.log(`imported ${rowsRead} rows from ${file}: ${changed} changed; zh-TW.js now has ${order.length} keys`);
}

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === 'export') exportSheet(args);
  else if (cmd === 'import') importSheet(args);
  else { console.error('usage: node tools/i18n-sheet.mjs export [--all] [out.csv] | import <file.csv>'); process.exit(2); }
} catch (e) { console.error(e.message); process.exit(1); }
