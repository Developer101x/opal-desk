// scripts/check-devnet-program.mjs compares the privacy program on Devnet with the last swap that
// two wallets completed there. These tests give it canned RPC answers. They make no network calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GENESIS } from './network.mjs';
import { checkProgram, deployedSlot, unverifiedPackages, PROGRAM } from '../scripts/check-devnet-program.mjs';

const json = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const DATA = 'CMV9fRyA66cwi1ce4bynyXR9zDU7f99gXZWCUNesp8xr';
const record = { signature: '5'.repeat(88), slot: 1000, date: '2026-12-19', packages: { '@heliuslabs/spr': '0.10.0-alpha' } };

// The first 45 bytes of a ProgramData account: kind 3, the slot of the last deploy, the authority.
function header(slot, kind = 3) {
  const bytes = Buffer.alloc(45);
  bytes.writeUInt32LE(kind, 0);
  bytes.writeBigUInt64LE(BigInt(slot), 4);
  return bytes.toString('base64');
}

// Answers as Devnet would, for a program last deployed in `slot`. `swap` is the recorded swap's status.
function devnet({ slot = 900, genesis = GENESIS.devnet, swap = { slot: 1000, err: null }, time = 1797952390 } = {}) {
  return async (method, params) => {
    if (method === 'getGenesisHash') return genesis;
    if (method === 'getSignatureStatuses') return { value: [swap] };
    if (method === 'getBlockTime') return time;
    if (params[0] === PROGRAM) return { value: { data: { parsed: { type: 'program', info: { programData: DATA } } } } };
    if (params[0] === DATA) return { value: { data: [header(slot), 'base64'] } };
    throw Error('unexpected ' + method);
  };
}

test('the deploy slot is read from the program data header', () => {
  assert.equal(deployedSlot(header(535904913)), 535904913);
  assert.throws(() => deployedSlot(header(535904913, 2)), /not a program data account/i);
  assert.throws(() => deployedSlot(''), /not a program data account/i);
});

test('a program deployed before the verified swap needs nothing', async () => {
  const result = await checkProgram({ record, rpc: devnet({ slot: 900 }) });
  assert.equal(result.changed, false);
  assert.match(result.text, /has not changed since the last verified swap on 2026-12-19/);
});

test('a program deployed after the verified swap is reported with its date and versions', async () => {
  const result = await checkProgram({ record, rpc: devnet({ slot: 1001 }), newest: '0.10.1-alpha' });
  assert.equal(result.changed, true);
  assert.match(result.text, /redeployed on 2026-12-22 15:13 UTC \(slot 1001\)/);
  assert.match(result.text, /last verified swap on 2026-12-19/);
  assert.match(result.text, /pinned: 0\.10\.0-alpha.*newest on npm: 0\.10\.1-alpha/i);
});

test('the report still names the slot when Devnet no longer knows its time', async () => {
  const result = await checkProgram({ record, rpc: devnet({ slot: 1001, time: null }) });
  assert.match(result.text, /redeployed in slot 1001,/);
});

test('a record that does not match the chain is an error, not a pass', async () => {
  await assert.rejects(checkProgram({ record, rpc: devnet({ swap: { slot: 1000, err: { InstructionError: [0, { Custom: 7091 }] } } }) }), /recorded swap failed/i);
  await assert.rejects(checkProgram({ record, rpc: devnet({ swap: { slot: 999, err: null } }) }), /slot 999, not 1000/);
  // Devnet drops old history. A swap it no longer knows is compared by its recorded slot.
  assert.equal((await checkProgram({ record, rpc: devnet({ swap: null }) })).changed, false);
});

test('only Devnet is compared', async () => {
  await assert.rejects(checkProgram({ record, rpc: devnet({ genesis: GENESIS.mainnet }) }), /not Solana Devnet/i);
});

test('a package that was never part of a verified swap is named', () => {
  assert.deepEqual(unverifiedPackages(record, { '@heliuslabs/spr': '0.10.0-alpha', other: '1.0.0' }), []);
  const [problem, ...rest] = unverifiedPackages(record, { '@heliuslabs/spr': '0.10.1-alpha' });
  assert.equal(rest.length, 0);
  assert.match(problem, /@heliuslabs\/spr is pinned to 0\.10\.1-alpha.*verified with 0\.10\.0-alpha/);
  assert.match(unverifiedPackages(record, {})[0], /@heliuslabs\/spr is pinned to nothing/);
});

// AGENTS.md: the privacy SDK is upgraded only together with a full two-wallet Devnet swap.
test('the pinned packages are the ones the last verified swap used', () => {
  assert.deepEqual(unverifiedPackages(json('./verified-swap.json'), json('./package.json').dependencies), []);
});
