#!/usr/bin/env node
// Has the privacy program on Devnet changed since two wallets last completed a swap with this code?
//
//   node scripts/check-devnet-program.mjs [rpc-url]
//
// Helius updates the Privacy Rings program on Devnet without notice. An update can refuse swaps
// built with the SDK pinned here, as on 16 December 2026 (program error 7091). This compares the
// slot of the program's last deploy with the last verified swap in settlement/verified-swap.json.
// Read-only: it asks a public RPC and npm, and sends nothing about anyone.
//
// Exit code 0: unchanged. 1: changed, repeat the swap. 2: the check itself did not work.
// .github/workflows/devnet-watch.yml runs it every day.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { GENESIS } from '../settlement/network.mjs';

export const PROGRAM = 'ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW';
const SDK = '@heliuslabs/spr';

// The slot of the last deploy, from the header of an upgradeable program's data account.
export function deployedSlot(base64) {
  const bytes = Buffer.from(base64 || '', 'base64');
  if (bytes.length < 12 || bytes.readUInt32LE(0) !== 3) throw Error('Not a program data account');
  return Number(bytes.readBigUInt64LE(4));
}

// Packages whose pinned version is not the one the verified swap ran with.
export function unverifiedPackages(record, dependencies) {
  return Object.entries(record.packages).filter(([name, version]) => dependencies[name] !== version)
    .map(([name, version]) => `${name} is pinned to ${dependencies[name] || 'nothing'}, but the last swap was verified with ${version}. `
      + 'Repeat the two-wallet Devnet swap and record it in settlement/verified-swap.json (docs/development.md).');
}

export async function checkProgram({ record, rpc, newest }) {
  if (await rpc('getGenesisHash', []) !== GENESIS.devnet) throw Error('This RPC is not Solana Devnet');
  const [swap] = (await rpc('getSignatureStatuses', [[record.signature], { searchTransactionHistory: true }])).value;
  if (swap?.err) throw Error('The recorded swap failed on Devnet. Record one that finalized.');
  if (swap && swap.slot !== record.slot) throw Error(`The recorded swap is in slot ${swap.slot}, not ${record.slot}. Correct the record.`);

  const program = await rpc('getAccountInfo', [PROGRAM, { encoding: 'jsonParsed' }]);
  const data = await rpc('getAccountInfo', [program.value.data.parsed.info.programData, { encoding: 'base64', dataSlice: { offset: 0, length: 45 } }]);
  const slot = deployedSlot(data.value.data[0]);
  if (slot <= record.slot) return { changed: false, text: `The privacy program on Devnet has not changed since the last verified swap on ${record.date}.` };

  const time = await rpc('getBlockTime', [slot]).catch(() => null);
  const when = time ? `on ${new Date(time * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC (slot ${slot})` : `in slot ${slot}`;
  return { changed: true, text: [
    `The privacy program on Devnet was redeployed ${when}, after the last verified swap on ${record.date}.`,
    '',
    'New swaps may be refused until a swap with the current code has gone through:',
    '',
    '1. Run a two-wallet Devnet swap (docs/development.md, *Recording a swap*).',
    '2. If it finalizes, record it in `settlement/verified-swap.json`. This check then passes again.',
    `3. If the program refuses it, look for a newer SDK. ${SDK} pinned: ${record.packages[SDK]}${newest ? `, newest on npm: ${newest}` : ''}.`,
  ].join('\n') };
}

// The public endpoint limits how often one address may ask, so a refusal is tried again.
function connect(url) {
  return async (method, params) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20000) });
        const answer = await response.json();
        if (answer.error) throw Error(method + ': ' + answer.error.message);
        return answer.result;
      } catch (error) {
        if (attempt === 5) throw error;
        await new Promise(resolve => setTimeout(resolve, 1500 * attempt));
      }
    }
  };
}

async function newestSdk() {
  const response = await fetch(`https://registry.npmjs.org/-/package/${SDK}/dist-tags`, { signal: AbortSignal.timeout(20000) });
  return (await response.json()).latest;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const record = JSON.parse(readFileSync(new URL('../settlement/verified-swap.json', import.meta.url), 'utf8'));
    const result = await checkProgram({ record, rpc: connect(process.argv[2] || 'https://api.devnet.solana.com'), newest: await newestSdk().catch(() => undefined) });
    console.log(result.text);
    process.exitCode = result.changed ? 1 : 0;
  } catch (error) {
    console.error('Could not check the program: ' + error.message);
    process.exitCode = 2;
  }
}
