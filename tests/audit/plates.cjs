'use strict';
// Card plate contact sheet. Renders each card in the real CM.card frame at hand size (92 px, plus the
// strip a fanned hand shows) and at Collection size (225 px), on the game felt.
//   node tests/audit/plates.cjs [ids|all] [--draft dir] [--out file.png]
// --draft dir: use <dir>/<id>.svg fragments (inner SVG markup, no <svg> wrapper) on the press ground
// instead of the live card-art.js plates; cards without a fragment keep the live plate.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {pathToFileURL} = require('node:url');
const cdp = require('./cdp.cjs');
const root = path.resolve(__dirname, '..', '..');
const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const draft = opt('--draft', null);
const out = path.resolve(opt('--out', path.join(os.tmpdir(), 'opencode', 'plates', 'sheet.png')));
const want = argv.length && argv[0] !== 'all' ? argv.join(',').split(',').filter(Boolean) : null;
fs.mkdirSync(path.dirname(out), {recursive: true});

const fragments = {};
if (draft) for (const f of fs.readdirSync(path.resolve(draft))) if (f.endsWith('.svg')) fragments[f.slice(0, -4)] = fs.readFileSync(path.join(path.resolve(draft), f), 'utf8');

cdp.run(pathToFileURL(path.join(root, 'index.html')).href, {width: 900, height: 400}, async page => {
  await page.waitFor("window.CM && CM.card && typeof cardFace === 'function'", 8000);
  const size = await page.eval((want, fragments) => {
    const ids = (want || Object.keys(cards)).filter(id => Object.prototype.hasOwnProperty.call(cards, id));
    const ground = typeof cardGround === 'function' ? cardGround() : '';
    document.body.innerHTML = '<div id="s"></div>';
    document.body.style.cssText = 'margin:0;background:#17382b;height:auto;overflow:visible';
    const s = document.getElementById('s');
    s.style.cssText = 'display:grid;grid-template-columns:repeat(3,300px);gap:18px 24px;padding:18px;width:max-content;font:12px system-ui;color:#fbf1d9';
    for (const id of ids) {
      const art = fragments[id] != null
        ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 104" stroke-linejoin="round" stroke-linecap="round"><rect width="160" height="104" fill="#17382b"/>${ground || '<path d="M0 0h26v26H0zm52 0h26v26H52zm52 0h26v26h-26zm52 0h4v26h-4zM26 26h26v26H26zm52 0h26v26H78zm52 0h26v26h-26zM0 52h26v26H0zm52 0h26v26H52zm52 0h26v26h-26zm52 0h4v26h-4zM26 78h26v26H26zm52 0h26v26H78zm52 0h26v26h-26z" fill="#1f4a38"/>'}${fragments[id]}</svg>`
        : null;
      const make = w => {
        const d = document.createElement('div');
        d.style.cssText = `--card-w:${w}px;width:${w}px`;
        d.innerHTML = CM.card(id, {variant: 'full'});
        if (art) d.querySelector('.cm-card__art').innerHTML = art;
        return d;
      };
      const cell = document.createElement('div');
      cell.style.cssText = 'display:grid;grid-template-columns:92px 1fr;gap:8px 10px;align-items:start';
      const small = make(92), peek = make(92), big = make(170);
      peek.style.cssText += ';height:72px;overflow:hidden;border-radius:6px';
      const left = document.createElement('div');
      left.style.cssText = 'display:grid;gap:8px';
      left.append(small, peek);
      const label = document.createElement('div');
      label.textContent = id + (art ? ' (draft)' : '');
      label.style.cssText = 'grid-column:1 / -1';
      cell.append(label, left, big);
      s.append(cell);
    }
    const r = s.getBoundingClientRect();
    return {w: Math.ceil(r.width), h: Math.ceil(r.height), n: ids.length};
  }, want, fragments);
  await page.send('Emulation.setDeviceMetricsOverride', {width: size.w, height: size.h, deviceScaleFactor: 1, mobile: false});
  await page.wait(300);
  await page.screenshot(out);
  console.log(`${size.n} cards -> ${out}`);
});
