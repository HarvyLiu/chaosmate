'use strict';
// Rough inventory of user-facing English string literals (heuristic; docs/design/i18n.md section 8), and the static
// scan behind tests/audit/i18n.cjs. A literal counts when it reads like prose (two letters, a space or punctuation,
// another letter) or is a single capitalised word; selectors, class lists, SVG paths and keys are skipped.
// CLI:    node tasks/i18n/count.js [root]            per-file counts, words and three samples, as in the design survey
//         node tasks/i18n/count.js [root] --list f   every hit in file f with its line
// Module: require('./count.js').scanFile(path) \u2192 [{line, text}]
const fs = require('node:fs'), path = require('node:path');
const FILES = ['index.html', 'game.js', 'app/core/session.js', 'app/core/shell.js', 'app/core/online.js', 'app/core/settings.js',
  'app/core/decks.js', 'app/core/config.js', 'app/core/sound.js', 'app/core/fx.js', 'app/core/fighter.js', 'app/ui/card.js',
  'app/ui/card-help.js', 'app/ui/hand.js', 'app/screens/title.js', 'app/screens/setup.js', 'app/screens/table.js',
  'app/screens/moments.js', 'app/screens/collection.js', 'app/screens/online.js', 'server/src'];
const LIT = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
function visible(s) {
  s = s.replace(/\$\{[^}]*\}/g, 'X');
  if (/^[a-z0-9_.:#\[\]=\-\s>*+~()]*$/.test(s)) return false; // selectors, ids, classes, keys
  if (/^[a-z][a-zA-Z0-9_-]*(\.[a-zA-Z0-9_*-]+)+$/.test(s)) return false; // string-table keys (lowercase dotted)
  if (/^(M|m|L|l|C|c)[\d .,\-]/.test(s) || /<path|<svg|<circle|<rect|viewBox|class=/.test(s)) return false;
  if (/^(White|Black|Draw)$/.test(s)) return true;
  if (/^[A-Z][a-z]+$/.test(s)) return true; // single capitalised word (labels)
  return /[A-Za-z]{2,}[ ,.:;!?][A-Za-z]/.test(s) && !/^[a-z-]+( [a-z-]+)+$/.test(s); // prose, not "is-a is-b" class lists
}
// Comments are blanked to spaces (newlines kept) so hit lines match the file.
function strip(txt) {
  const blank = m => m.replace(/[^\n]/g, ' ');
  return txt.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[\s;{}(,])(\/\/.*)$/gm, (_, a, b) => a + blank(b)).replace(/<!--[\s\S]*?-->/g, blank);
}
// opts.audit: skip 'White'/'Black' (seat and army data, shown through CM.seatName) and lines marked i18n-ok in a
// comment (data or log text that only looks like prose; the reviewer checks each marker).
function scanText(txt, opts) {
  const src = strip(txt), out = [], raw = txt.split('\n'), audit = opts && opts.audit;
  for (const m of src.matchAll(LIT)) {
    const s = m[1] ?? m[2] ?? m[3];
    if (!s || !visible(s)) continue;
    const line = src.slice(0, m.index).split('\n').length;
    if (audit && (/^(White|Black)$/.test(s) || /i18n-ok/.test(raw[line - 1] || ''))) continue;
    out.push({line, text: s});
  }
  return out;
}
const scanFile = (f, opts) => scanText(fs.readFileSync(f, 'utf8'), opts);
module.exports = {visible, scanText, scanFile, FILES};

if (require.main === module) {
  const args = process.argv.slice(2), li = args.indexOf('--list');
  const root = args[0] && args[0] !== '--list' ? args[0] : path.join(__dirname, '..', '..');
  if (li >= 0) {
    for (const h of scanFile(path.join(root, args[li + 1]))) console.log(String(h.line).padStart(5), h.text.slice(0, 110));
    process.exit(0);
  }
  const out = [];
  for (const f of FILES) {
    const p = path.join(root, f);
    if (fs.statSync(p).isDirectory()) { for (const g of fs.readdirSync(p, {recursive: true})) if (/\.(js|ts)$/.test(g)) out.push([f + '/' + g, scanFile(path.join(p, g))]); }
    else out.push([f, scanFile(p)]);
  }
  let T = 0, W = 0;
  for (const [f, hits] of out) {
    const words = hits.reduce((n, h) => n + h.text.split(/\s+/).length, 0);
    T += hits.length; W += words;
    console.log(String(hits.length).padStart(4), String(words).padStart(6), f, '|', hits.slice(0, 3).map(h => h.text.slice(0, 70)).join(' || '));
  }
  console.log('total', T, W);
}
