#!/usr/bin/env node
// Does the deployed site work for a visitor right now?
//
//   node scripts/check-live-site.mjs [origin]
//
// Asks for the room page, the settlement code, the network and the public list of settled swaps,
// which needs the room service and its database. The room service also has to be quick, because two
// traders wait for it while a signature runs out. Read-only: it opens no room and signs nothing.
// Without an origin it takes the address from public/index.html.
//
// Exit code 0: everything answers. 1: something does not, or too slowly, three times in a row.
// .github/workflows/site-watch.yml runs it every hour.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TRIES = 3, APART = 20_000;
// From a runner in the United States to Frankfurt and back takes about a tenth of a second.
const QUICK = 1000;
const PARTS = [
  ['Room page', '/desk.html', {}, text => text.includes('<title>Quote room · Opal Desk</title>')],
  ['Settlement code', '/devnet-room.mjs', {}, text => text.includes('connectRoom')],
  ['Network', '/api/network', {}, text => text.startsWith('window.OPAL_NETWORK="devnet";')],
  ['Room service', '/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"settled"}' },
    text => Array.isArray(JSON.parse(text).swaps), QUICK],
];

export function liveOrigin(html) {
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/);
  if (!canonical) throw Error('No canonical address in public/index.html');
  return new URL(canonical[1]).origin;
}

export async function checkLiveSite({ origin, fetch = globalThis.fetch, sleep = ms => new Promise(wake => setTimeout(wake, ms)), now = Date.now }) {
  // What is wrong with one answer, or nothing.
  async function trouble([, path, options, expected, limit]) {
    try {
      const started = now();
      const response = await fetch(origin + path, { ...options, signal: AbortSignal.timeout(20_000) });
      if (response.status !== 200) return 'answered ' + response.status;
      const text = await response.text(), took = now() - started;
      let right = false;
      try { right = expected(text); } catch { /* not even readable */ }
      if (!right) return 'answered something else than expected';
      if (took > limit) return 'took ' + (took / 1000).toFixed(1) + ' seconds to answer, and a swap needs several answers within 30 seconds';
    } catch (error) {
      return 'did not answer (' + error.message + ')';
    }
  }
  const found = [];
  // One after another, so that no part is measured while another one is still loading.
  for (const part of PARTS) {
    for (let go = 1; ; go++) {
      const wrong = await trouble(part);
      if (!wrong) break;
      if (go === TRIES) { found.push(part[0] + ' (`' + part[1] + '`): ' + wrong + '.'); break; }
      await sleep(APART);
    }
  }
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const origin = process.argv[2] || liveOrigin(readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'));
  const problems = await checkLiveSite({ origin });
  console.log(problems.length ? ['The live site does not work as it should:', '', ...problems.map(problem => '- ' + problem), '',
    'Each part was asked three times. What to do: docs/mainnet/RUNBOOK.md. This issue closes by itself when everything answers again.'].join('\n')
    : 'The live site works: the room page, the settlement code, the network and the room service answer.');
  process.exitCode = problems.length ? 1 : 0;
}
