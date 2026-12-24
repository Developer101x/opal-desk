// The privacy SDK asks for approval right before it proves a withdrawal. Here the SDK itself builds
// that question for a wallet with one private note, so the check is tested against what it really gets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getAssociatedTokenAddress } from '@heliuslabs/spr/addresses';
import { SprClient } from '@heliuslabs/spr/client';
import { ed25519DerivationMessage } from '@heliuslabs/spr/keypair';
import { SOL_MINT, Utxo, Wallet, initializePoseidon } from '@heliuslabs/spr/transaction';
import { LocalKeys, buildWithdrawalTransaction } from '@heliuslabs/spr/wallet';
import { getAddressDecoder } from '@solana/kit';
import { approveWithdrawal } from './withdrawal.mjs';

const token = 'Fq8NFL9kPDbwxSrrtZqHTY3SJah15vHj9QoQYvkU3pc4';
await initializePoseidon();
const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)), me = getAddressDecoder().decode(publicKey);
const derivationSeed = new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, ed25519DerivationMessage(publicKey)));
const stranger = getAddressDecoder().decode(new Uint8Array(32).fill(9));

// The SDK's own way from “withdraw this amount” to the prover. The client names no prover policy, so
// the SDK stops right before it would send the proof request. Getting there means it was approved.
async function withdraw({ asset, amount, recipient = me }, approve) {
  const url = 'https://sdk.invalid', client = new SprClient({ solanaRpcUrl: url, indexerUrl: url, proverUrl: url,
    fetch: async () => { throw Error('No network in tests'); } });
  const keys = LocalKeys.fromDerivationSeed({ solanaPublicKey: me, derivationSeed }, client.proofService);
  const identity = keys.address(), wallet = new Wallet({ identity });
  if (asset !== SOL_MINT) wallet.registerAsset(2n, asset);
  const utxo = new Utxo({ owner: identity.signingPublicKey, asset, amount, blinding: new Uint8Array(32).fill(1) });
  wallet._replace({ transactions: [], nullifiers: [], utxos: [{ utxo, spent: false, nullifier: new Uint8Array(32).fill(2),
    outputContext: { hash: utxo.hash(identity.nullifierPublicKey, client.treeId), tree: client.tree, leafIndex: 0n } }] });
  let error = await buildWithdrawalTransaction({ client, wallet, keys, feePayer: me, recipient, asset, amount, approve }).catch(error => error);
  while (error.cause) error = error.cause;
  if (error.code === 'CLIENT_INVALID_CONFIG' && error.details?.field === 'tee') return 'approved';
  throw error;
}

for (const [name, asset, amount] of [['SOL', SOL_MINT, 2000000n], ['a token', token, 10000000n]])
  test('a withdrawal of ' + name + ' to the own wallet is approved', async () => {
    assert.equal(await withdraw({ asset, amount }, approveWithdrawal({ owner: me, asset, amount })), 'approved');
  });

test('a withdrawal that differs from what the person confirmed is refused', async () => {
  for (const [asset, amount] of [[SOL_MINT, 2000000n], [token, 10000000n]]) {
    const approve = approveWithdrawal({ owner: me, asset, amount });
    await assert.rejects(withdraw({ asset, amount, recipient: stranger }, approve), /Withdrawal changed/, 'another recipient');
    await assert.rejects(withdraw({ asset, amount: amount - 1n }, approve), /Withdrawal changed/, 'another amount');
    await assert.rejects(withdraw({ asset: asset === token ? SOL_MINT : token, amount }, approve), /Withdrawal changed/, 'another coin');
  }
});

test('a token goes to the token account of the wallet, never to the bare wallet address', async () => {
  const approve = approveWithdrawal({ owner: me, asset: token, amount: 5n }), intent = { kind: 'withdrawal', asset: token, amount: 5n };
  await approve({ intent: { ...intent, recipient: await getAssociatedTokenAddress(me, token) } });
  await assert.rejects(approve({ intent: { ...intent, recipient: me } }), /Withdrawal changed/);
  await assert.rejects(approve({ intent: { ...intent, kind: 'transfer', recipient: await getAssociatedTokenAddress(me, token) } }), /Withdrawal changed/);
});
