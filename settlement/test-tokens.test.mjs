import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountRole, decompileTransactionMessage, generateKeyPairSigner, getCompiledTransactionMessageDecoder, getTransactionDecoder, getTransactionEncoder, signTransaction } from '@solana/kit';
import { takeTestTokens, TOKEN_FAUCET } from './test-tokens.mjs';

const MINT = 'B3aYsuScvVrbCxSDBY1jzPpCmmDkKBco5Wjm8GAZ2esk';
const { READONLY, WRITABLE, WRITABLE_SIGNER } = AccountRole;

// A wallet as an extension registers it, and Devnet with fixed answers.
async function people({ answers = {}, declines = false } = {}) {
  const signer = await generateKeyPairSigner(), faucet = await generateKeyPairSigner();
  const asked = [], calls = [];
  const wallet = { accounts: [{ address: signer.address }], features: { 'solana:signTransaction': { async signTransaction(request) {
    asked.push(request);
    if (declines) throw Error('User rejected the request.');
    const signed = await signTransaction([signer.keyPair], getTransactionDecoder().decode(request.transaction));
    return [{ signedTransaction: getTransactionEncoder().encode(signed) }];
  } } } };
  const devnet = {
    getLatestBlockhash: { value: { blockhash: '4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM', lastValidBlockHeight: 150 } },
    simulateTransaction: { value: { err: null, logs: [] } },
    sendTransaction: 'sent',
    getSignatureStatuses: { value: [{ err: null, confirmationStatus: 'confirmed' }] },
    ...answers,
  };
  const fetch = async request => {
    const { method, params } = await request.json();
    calls.push([method, params, request.url]);
    const answer = typeof devnet[method] === 'function' ? devnet[method](calls.filter(([name]) => name === method).length) : devnet[method];
    return Response.json({ jsonrpc: '2.0', id: 1, result: answer });
  };
  const take = extra => takeTestTokens({ wallets: () => [wallet], owner: signer.address, mint: MINT, faucet: faucet.address, units: 1_000_000_000n, fetch, sleep: async () => {}, ...extra });
  return { owner: signer.address, faucet: faucet.address, asked, calls, take };
}

describe('test tokens', () => {
  test('one signature opens the token account and mints the amount to the wallet that asks', async () => {
    const { owner, faucet, asked, calls, take } = await people();
    const signature = await take();
    assert.equal(asked.length, 1);
    assert.equal(asked[0].chain, 'solana:devnet');
    const message = decompileTransactionMessage(getCompiledTransactionMessageDecoder().decode(getTransactionDecoder().decode(asked[0].transaction).messageBytes));
    assert.equal(message.feePayer.address, owner);
    const [open, mint, ...more] = message.instructions;
    assert.deepEqual(more, []);
    const account = open.accounts[1].address;
    assert.equal(open.programAddress, 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
    assert.deepEqual([...open.data], [1], 'does nothing when the account exists');
    assert.deepEqual(open.accounts.map(a => [a.address, a.role]), [[owner, WRITABLE_SIGNER], [account, WRITABLE], [owner, WRITABLE_SIGNER], [MINT, WRITABLE],
      ['11111111111111111111111111111111', READONLY], ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', READONLY]]);
    assert.equal(mint.programAddress, TOKEN_FAUCET);
    assert.deepEqual([...mint.data], [1, 0, 202, 154, 59, 0, 0, 0, 0], 'mint 1,000 tokens with 6 decimals');
    assert.deepEqual(mint.accounts.slice(1).map(a => [a.address, a.role]), [[MINT, WRITABLE], [account, WRITABLE], ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', READONLY], [faucet, READONLY]]);
    assert.deepEqual(calls.map(([method]) => method), ['getLatestBlockhash', 'simulateTransaction', 'sendTransaction', 'getSignatureStatuses']);
    assert.ok(calls.every(([, , url]) => url === 'https://api.devnet.solana.com/'));
    assert.match(signature, /^[1-9A-HJ-NP-Za-km-z]{64,88}$/);
    assert.deepEqual(calls[3][1][0], [signature]);
  });

  test('a wallet is not asked to sign what Devnet would refuse', async () => {
    const { asked, take } = await people({ answers: { simulateTransaction: { value: { err: { InstructionError: [1, { Custom: 4 }] }, logs: [] } } } });
    await assert.rejects(take(), { message: 'Devnet does not give out this test token right now. Nothing was signed.' });
    assert.equal(asked.length, 0);
  });

  test('nothing is sent when the wallet declines', async () => {
    const { calls, take } = await people({ declines: true });
    await assert.rejects(take(), { message: 'User rejected the request.' });
    assert.ok(!calls.some(([method]) => method === 'sendTransaction'));
  });

  test('it waits until Devnet has confirmed, and says so when that takes too long or fails', async () => {
    const slow = await people({ answers: { getSignatureStatuses: go => ({ value: [go < 3 ? null : { err: null, confirmationStatus: 'finalized' }] }) } });
    await slow.take();
    assert.equal(slow.calls.filter(([method]) => method === 'getSignatureStatuses').length, 3);
    const never = await people({ answers: { getSignatureStatuses: { value: [null] } } });
    await assert.rejects(never.take(), /^Error: Devnet has not confirmed the test tokens yet\. Read your balances again in a minute\.$/);
    const failed = await people({ answers: { getSignatureStatuses: { value: [{ err: { InstructionError: [1, 'x'] }, confirmationStatus: 'confirmed' }] } } });
    await assert.rejects(failed.take(), /^Error: Devnet refused the test tokens\. Nothing arrived\. Try again\.$/);
  });

  test('there are none on mainnet', async () => {
    const { asked, calls, take } = await people();
    await assert.rejects(take({ network: 'mainnet' }), /Mainnet is not enabled/);
    assert.deepEqual([asked, calls], [[], []]);
  });
});
