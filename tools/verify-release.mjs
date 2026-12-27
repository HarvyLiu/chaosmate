import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineHash} from '../server/scripts/gen-engine.mjs';
import {setTimeout as wait} from 'node:timers/promises';

const site = new URL(process.argv[2] || 'https://chaosmate.vercel.app');
const releaseHash = engineHash(...['../game.js','../app/core/decks.js']
  .map(file => readFileSync(new URL(file,import.meta.url),'utf8')));
async function get(url) {
  const res = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(8000)});
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}
async function verify() {
  const html = await (await get(site)).text();
  const endpoint = html.match(/<meta name="cm-server" content="(wss?:\/\/[^"]+)">/)?.[1];
  assert.ok(endpoint, 'Missing Online Worker URL');
  const worker = new URL(endpoint);
  worker.protocol = worker.protocol === 'wss:' ? 'https:' : 'http:';
  worker.pathname = '/api/engine';
  const [g,d,result] = await Promise.all([
    get(new URL('/game.js',site)).then(r => r.text()),
    get(new URL('/app/core/decks.js',site)).then(r => r.text()),
    get(worker).then(r => r.json())
  ]);
  const expected = engineHash(g,d);
  assert.equal(expected,releaseHash,'The site has not reached the release engine');
  assert.equal(result.engine,expected,'Site and Worker engine versions differ');
  console.log(`Production site and Worker match at ${expected}. Record this check in docs/status.md.`);
}
for (let attempt=1; ; attempt++) {
  try { await verify(); break; }
  catch (error) {
    if (attempt === 18) throw error;
    await wait(5000);
  }
}
