#!/usr/bin/env node
// Does the deployed site work for a visitor right now?
//
//   node scripts/check-live-site.mjs [origin]
//
// Asks for the room page, the settlement code, the network and the public list of settled swaps,
// which needs the room service and its database. Read-only: it opens no room and signs nothing.
// Without an origin it takes the address from public/index.html.
//
// Exit code 0: everything answers. 1: something does not, three times in a row.
// .github/workflows/site-watch.yml runs it every hour.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TRIES = 3, APART = 20_000;
const PARTS = [
  ['Room page', '/desk.html', {}, text => text.includes('<title>Quote room · Opal Desk</title>')],
  ['Settlement code', '/devnet-room.mjs', {}, text => text.includes('connectRoom')],
  ['Network', '/api/network', {}, text => text.startsWith('window.OPAL_NETWORK="devnet";')],
  ['Room service', '/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"settled"}' },
    text => Array.isArray(JSON.parse(text).swaps)],
];

export function liveOrigin(html) {
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/);
  if (!canonical) throw Error('No canonical address in public/index.html');
  return new URL(canonical[1]).origin;
}

export async function checkLiveSite({ origin, fetch = globalThis.fetch, sleep = ms => new Promise(wake => setTimeout(wake, ms)) }) {
  // What is wrong with one answer, or nothing.
  async function trouble([, path, options, expected]) {
    try {
      const response = await fetch(origin + path, { ...options, signal: AbortSignal.timeout(20_000) });
      if (response.status !== 200) return 'answered ' + response.status;
      const text = await response.text();
      try { if (expected(text)) return; } catch { /* not even readable */ }
      return 'answered something else than expected';
    } catch (error) {
      return 'did not answer (' + error.message + ')';
    }
  }
  const found = await Promise.all(PARTS.map(async part => {
    for (let go = 1; ; go++) {
      const wrong = await trouble(part);
      if (!wrong) return;
      if (go === TRIES) return part[0] + ' (`' + part[1] + '`): ' + wrong + '.';
      await sleep(APART);
    }
  }));
  return found.filter(Boolean);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const origin = process.argv[2] || liveOrigin(readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'));
  const problems = await checkLiveSite({ origin });
  console.log(problems.length ? ['The live site does not work as it should:', '', ...problems.map(problem => '- ' + problem), '',
    'Each part was asked three times. What to do: docs/mainnet/RUNBOOK.md. This issue closes by itself when everything answers again.'].join('\n')
    : 'The live site works: the room page, the settlement code, the network and the room service answer.');
  process.exitCode = problems.length ? 1 : 0;
}
