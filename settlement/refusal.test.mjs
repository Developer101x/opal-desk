import test from 'node:test';
import assert from 'node:assert/strict';
import { WalletError } from '@heliuslabs/spr/wallet';
import { explained, refusal } from './refusal.mjs';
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

test('a step that failed inside the privacy SDK shows the reason, not only a code', () => {
  const inner = new WalletError('WALLET_INSUFFICIENT_BALANCE', { details: { requested: '5', available: '0' } });
  const error = new WalletError('WALLET_BUILD_WITHDRAWAL', { cause: new WalletError('WALLET_CREATE_TRANSFER', { cause: inner }) });
  assert.equal(error.message, 'WALLET_BUILD_WITHDRAWAL');
  assert.equal(explained(error).message, 'This step did not finish. Try it again, nothing is sent twice. The privacy SDK says: WALLET_BUILD_WITHDRAWAL · WALLET_CREATE_TRANSFER · WALLET_INSUFFICIENT_BALANCE {"requested":"5","available":"0"}');
  assert.equal(explained(error).cause, error);
  assert.match(explained(new WalletError('WALLET_BUILD_WITHDRAWAL', { cause: Error('Withdrawal changed') })).message, /says: WALLET_BUILD_WITHDRAWAL · Withdrawal changed$/);
});

test('an error that already says what happened stays as it is', () => {
  for (const error of [Error('Deposit cancelled. Nothing was sent.'), Error('SOL'), Error(''), undefined]) assert.equal(explained(error), error);
});
