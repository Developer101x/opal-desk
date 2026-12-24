import test from 'node:test';
import assert from 'node:assert/strict';
import { refusal } from './refusal.mjs';
import { network } from './network.mjs';

const devnet = network('devnet');

test('a transaction approved after its time is named as late, with what to do', () => {
  const text = refusal({ label: 'Deposit', err: 'BlockhashNotFound', net: devnet });
  assert.equal(text, 'Deposit was approved too late, so it was not sent. A transaction is valid for about 30 seconds after your wallet shows it. Start it again and approve it in that time.');
});

test('a wallet that put its own blockhash on another network is told to switch', () => {
  const text = refusal({ label: 'Deposit', err: 'BlockhashNotFound', refreshed: true, net: devnet });
  assert.match(text, /^Deposit would fail on Devnet, so it was not sent\. Your wallet added its own checks to the transaction\. Set the wallet to Solana Devnet/);
  assert.match(text, /Devnet says: "BlockhashNotFound"$/);
});

test('any other refusal keeps the reason and the useful log lines', () => {
  const text = refusal({ label: 'Registration', err: { InstructionError: [0, { Custom: 1 }] }, net: devnet,
    logs: ['Program log: ok', 'Transfer: insufficient lamports 0, need 5', 'Program X failed: custom program error: 0x1'] });
  assert.equal(text, 'Registration would fail on Devnet, so it was not sent. Check your public balance and SOL for fees. Devnet says: {"InstructionError":[0,{"Custom":1}]} · Transfer: insufficient lamports 0, need 5 / Program X failed: custom program error: 0x1');
});
