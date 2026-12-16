// Edge cases for public/settlement-signatures.mjs beyond signatures.test.mjs: signer order, signer
// count, signatures over another message, repeated signers, changed bytes and the cluster check.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSigner, createTransactionMessage, setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash, setTransactionMessageConfig,
  appendTransactionMessageInstruction, compileTransaction, getTransactionEncoder,
  getTransactionDecoder, partiallySignTransaction, assertIsFullySignedTransaction} from '@solana/kit';
import {combineSettlementSignatures, verifySettlementSignature} from '../public/settlement-signatures.mjs';
import {MAINNET_RELEASE_APPROVED} from './network.mjs';

const DEVNET = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const MAINNET = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const SYSTEM = '11111111111111111111111111111111';
const codec = getTransactionEncoder();
const rawKey = async signer => new Uint8Array(await crypto.subtle.exportKey('raw', signer.keyPair.publicKey));

// A v1 transaction paid by `payer` with every other signer as a read-only signer account.
function draft(payer, others, {blockhash = SYSTEM, version = 1, data = new Uint8Array()} = {}) {
  let msg = setTransactionMessageFeePayer(payer.address, createTransactionMessage({version}));
  msg = setTransactionMessageLifetimeUsingBlockhash({blockhash, lastValidBlockHeight: 10n}, msg);
  if (version === 1) msg = setTransactionMessageConfig({computeUnitLimit: 200000, loadedAccountsDataSizeLimit: 65536}, msg);
  msg = appendTransactionMessageInstruction({programAddress: SYSTEM, accounts: others.map(s => ({address: s.address, role: 2})), data}, msg);
  return compileTransaction(msg);
}
const signedBy = async (signer, tx) => Uint8Array.from(codec.encode(await partiallySignTransaction([signer.keyPair], tx)));

// A buyer and a seller, the unsigned swap, each side's partial and the options that combine them.
async function swap() {
  const buyer = await generateKeyPairSigner(), seller = await generateKeyPairSigner();
  const tx = draft(buyer, [seller]);
  const unsigned = Uint8Array.from(codec.encode(tx));
  const options = {clusterGenesis: DEVNET, compiledTransaction: unsigned, buyerPartial: await signedBy(buyer, tx),
    sellerPartial: await signedBy(seller, tx), buyerKey: await rawKey(buyer), sellerKey: await rawKey(seller)};
  return {buyer, seller, tx, unsigned, end: unsigned.length - 128, options};
}
// The unsigned bytes with one 64-byte signature written into a signer slot.
const withSignature = (unsigned, slot, signature) => {
  const bytes = Uint8Array.from(unsigned);
  bytes.set(signature, unsigned.length - 128 + slot * 64);
  return bytes;
};
const sign = async (signer, message) => new Uint8Array(await crypto.subtle.sign('Ed25519', signer.keyPair.privateKey, message));

test('the combined transaction carries the buyer in slot 0 and the seller in slot 1', async () => {
  const {buyer, seller, unsigned, end, options} = await swap();
  const before = Object.fromEntries(Object.entries(options).map(([k, v]) => [k, typeof v === 'string' ? v : Uint8Array.from(v)]));
  const combined = await combineSettlementSignatures(options);
  assert.deepEqual(combined.subarray(0, end), unsigned.subarray(0, end), 'the message is the locally compiled one');
  assert.deepEqual(combined.subarray(end, end + 64), options.buyerPartial.subarray(end, end + 64));
  assert.deepEqual(combined.subarray(end + 64), options.sellerPartial.subarray(end + 64));
  const decoded = getTransactionDecoder().decode(combined);
  assertIsFullySignedTransaction(decoded);
  assert.deepEqual(Object.keys(decoded.signatures), [buyer.address, seller.address], 'the buyer is the fee payer');
  assert.deepEqual(options, before, 'the inputs are left as they were');
  assert.deepEqual(await combineSettlementSignatures(options), combined, 'the same inputs give the same bytes');
});

test('swapped signer order is refused', async () => {
  const {options} = await swap();
  // The partials the wrong way round, the keys the wrong way round, and both.
  await assert.rejects(combineSettlementSignatures({...options, buyerPartial: options.sellerPartial, sellerPartial: options.buyerPartial}), /Missing valid wallet signature/);
  await assert.rejects(combineSettlementSignatures({...options, buyerKey: options.sellerKey, sellerKey: options.buyerKey}), /Missing valid wallet signature/);
  await assert.rejects(combineSettlementSignatures({...options, buyerPartial: options.sellerPartial, sellerPartial: options.buyerPartial,
    buyerKey: options.sellerKey, sellerKey: options.buyerKey}), /Missing valid wallet signature/);
});

test('a valid signature in the other slot does not count', async () => {
  const {unsigned, end, options} = await swap();
  const buyerSignature = options.buyerPartial.subarray(end, end + 64), sellerSignature = options.sellerPartial.subarray(end + 64);
  await assert.rejects(combineSettlementSignatures({...options, buyerPartial: withSignature(unsigned, 1, buyerSignature)}), /Missing valid wallet signature/);
  await assert.rejects(combineSettlementSignatures({...options, sellerPartial: withSignature(unsigned, 0, sellerSignature)}), /Missing valid wallet signature/);
  // One side's partial holding both valid signatures cannot stand in for the other side's.
  const both = withSignature(withSignature(unsigned, 0, buyerSignature), 1, sellerSignature);
  assert.deepEqual(await combineSettlementSignatures({...options, buyerPartial: both, sellerPartial: both}), both);
  await assert.rejects(verifySettlementSignature({compiledTransaction: unsigned, partial: both, key: options.buyerKey, slot: 1}), /Missing valid wallet signature/);
});

test('whatever a peer puts in the slot that is not its own is ignored', async () => {
  const {unsigned, end, options} = await swap();
  const honest = await combineSettlementSignatures(options);
  const junk = new Uint8Array(64).fill(0xab);
  const sellerPartial = Uint8Array.from(options.sellerPartial); sellerPartial.set(junk, end);
  const buyerPartial = Uint8Array.from(options.buyerPartial); buyerPartial.set(junk, end + 64);
  assert.deepEqual(await combineSettlementSignatures({...options, sellerPartial, buyerPartial}), honest);
  assert.equal(unsigned.subarray(end).some(Boolean), false);
});

test('three signers, one signer and other transaction versions are refused', async () => {
  const {buyer, seller, options} = await swap();
  const third = await generateKeyPairSigner();
  const three = draft(buyer, [seller, third]);
  const threeBytes = Uint8Array.from(codec.encode(three));
  assert.equal(threeBytes[1], 3, 'the header names three signers');
  const partial = Uint8Array.from(codec.encode(await partiallySignTransaction([buyer.keyPair, seller.keyPair, third.keyPair], three)));
  await assert.rejects(combineSettlementSignatures({...options, compiledTransaction: threeBytes, buyerPartial: partial, sellerPartial: partial}), /two-signer v1 settlement/);
  for (const slot of [0, 1]) await assert.rejects(verifySettlementSignature({compiledTransaction: threeBytes, partial, key: options.buyerKey, slot}), /two-signer v1 settlement/);
  // The two-signer swap offered together with a three-signer partial.
  await assert.rejects(combineSettlementSignatures({...options, sellerPartial: partial}), /Wallet changed the settlement message/);

  const one = draft(buyer, []);
  const oneBytes = Uint8Array.from(codec.encode(one));
  assert.equal(oneBytes[1], 1);
  await assert.rejects(verifySettlementSignature({compiledTransaction: oneBytes, partial: await signedBy(buyer, one), key: options.buyerKey, slot: 0}), /two-signer v1 settlement/);

  for (const version of [0, 'legacy']) {
    const old = draft(buyer, [seller], {version});
    const oldBytes = Uint8Array.from(codec.encode(old));
    await assert.rejects(combineSettlementSignatures({...options, compiledTransaction: oldBytes, buyerPartial: await signedBy(buyer, old),
      sellerPartial: await signedBy(seller, old)}), /two-signer v1 settlement/, 'version ' + version);
  }
});

test('a signature over a different message is refused', async () => {
  const {buyer, seller, unsigned, end, options} = await swap();
  const variants = {
    'another blockhash': draft(buyer, [seller], {blockhash: '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi'}),
    'other instruction data': draft(buyer, [seller], {data: new Uint8Array([1])}),
  };
  for (const [name, other] of Object.entries(variants)) {
    const otherBytes = Uint8Array.from(codec.encode(other));
    for (const [signer, slot, key, field] of [[buyer, 0, options.buyerKey, 'buyerPartial'], [seller, 1, options.sellerKey, 'sellerPartial']]) {
      const otherPartial = await signedBy(signer, other);
      // The whole partial of the other draft: its message bytes differ.
      await assert.rejects(combineSettlementSignatures({...options, [field]: otherPartial}), /Wallet changed the settlement message/, name);
      // Only its signature, placed under the agreed message: the bytes match, the signature does not.
      const transplanted = withSignature(unsigned, slot, otherPartial.subarray(otherBytes.length - 128 + slot * 64).subarray(0, 64));
      assert.deepEqual(transplanted.subarray(0, end), unsigned.subarray(0, end));
      await assert.rejects(combineSettlementSignatures({...options, [field]: transplanted}), /Missing valid wallet signature/, name);
      await assert.rejects(verifySettlementSignature({compiledTransaction: unsigned, partial: transplanted, key, slot}), /Missing valid wallet signature/, name);
    }
  }
  // A signature over the message with one byte more, one byte less, or its hash.
  const message = unsigned.slice(0, end);
  for (const signedBytes of [Uint8Array.from([...message, 0]), message.slice(0, -1), message.slice(1),
    new Uint8Array(await crypto.subtle.digest('SHA-256', message)), new Uint8Array()]) {
    const partial = withSignature(unsigned, 0, await sign(buyer, signedBytes));
    await assert.rejects(combineSettlementSignatures({...options, buyerPartial: partial}), /Missing valid wallet signature/);
  }
  // And the control: the raw signature over exactly the message is the one the wallet path gives.
  assert.deepEqual(withSignature(unsigned, 0, await sign(buyer, message)), options.buyerPartial);
});

test('a duplicate signer is refused', async () => {
  const {buyer, unsigned, end, options} = await swap();
  const buyerSignature = options.buyerPartial.subarray(end, end + 64);
  const twice = withSignature(withSignature(unsigned, 0, buyerSignature), 1, buyerSignature);
  for (const sellerKey of [options.buyerKey, Uint8Array.from(options.buyerKey), Array.from(options.buyerKey)])
    await assert.rejects(combineSettlementSignatures({...options, sellerKey, sellerPartial: twice}), /Two distinct public keys required/);
  await assert.rejects(combineSettlementSignatures({...options, buyerKey: options.sellerKey}), /Two distinct public keys required/);
  // A transaction in which the buyer is the only wallet and signs twice is not a two-signer settlement.
  const alone = draft(buyer, [buyer]);
  const aloneBytes = Uint8Array.from(codec.encode(alone));
  assert.equal(aloneBytes[1], 1);
  await assert.rejects(combineSettlementSignatures({...options, compiledTransaction: aloneBytes, buyerPartial: await signedBy(buyer, alone),
    sellerPartial: await signedBy(buyer, alone)}), /two-signer v1 settlement/);
  // The seller's signature copied into the buyer's slot under the seller's key in both roles.
  await assert.rejects(combineSettlementSignatures({...options, buyerKey: options.sellerKey, buyerPartial: options.sellerPartial}), /Two distinct public keys required/);
});

test('any changed, missing or extra byte of the message is refused', async () => {
  const {unsigned, end, options} = await swap();
  for (const index of [0, 1, 2, 3, 4, 36, 68, Math.floor(end / 2), end - 33, end - 1]) {
    const partial = Uint8Array.from(options.sellerPartial); partial[index] ^= 1;
    await assert.rejects(combineSettlementSignatures({...options, sellerPartial: partial}), /Wallet changed the settlement message/, 'byte ' + index);
  }
  for (const partial of [options.buyerPartial.slice(0, -1), options.buyerPartial.slice(1), Uint8Array.from([...options.buyerPartial, 0]),
    options.buyerPartial.slice(0, end), options.buyerPartial.slice(end), new Uint8Array(), new Uint8Array(unsigned.length)]) {
    await assert.rejects(combineSettlementSignatures({...options, buyerPartial: partial}), /Wallet changed the settlement message|Missing valid wallet signature/);
  }
  await assert.rejects(combineSettlementSignatures({...options, buyerPartial: options.buyerPartial.slice(0, -1)}), /Wallet changed the settlement message/);
});

test('a damaged or empty signature is refused', async () => {
  const {unsigned, end, options} = await swap();
  await assert.rejects(combineSettlementSignatures({...options, buyerPartial: unsigned}), /Missing valid wallet signature/, 'no signature at all');
  await assert.rejects(combineSettlementSignatures({...options, sellerPartial: unsigned}), /Missing valid wallet signature/);
  for (const index of [end, end + 31, end + 32, end + 63]) {
    const partial = Uint8Array.from(options.buyerPartial); partial[index] ^= 0x80;
    await assert.rejects(combineSettlementSignatures({...options, buyerPartial: partial}), /Missing valid wallet signature/, 'byte ' + index);
  }
  for (const fill of [0x00, 0xff, 0x01]) {
    const partial = withSignature(unsigned, 1, new Uint8Array(64).fill(fill));
    await assert.rejects(combineSettlementSignatures({...options, sellerPartial: partial}), /Missing valid wallet signature/);
  }
});

test('the local transaction must be unsigned and of a sane size', async () => {
  const {unsigned, end, options} = await swap();
  // A "compiled" transaction that already carries a signature did not come from the local builder.
  for (const compiledTransaction of [options.buyerPartial, options.sellerPartial, await combineSettlementSignatures(options)])
    await assert.rejects(combineSettlementSignatures({...options, compiledTransaction}), /Expected an unsigned settlement/);
  const marked = Uint8Array.from(unsigned); marked[marked.length - 1] = 1;
  await assert.rejects(combineSettlementSignatures({...options, compiledTransaction: marked}), /Expected an unsigned settlement/);
  for (const length of [0, 1, 2, 129, 130]) {
    const short = new Uint8Array(length); if (length > 1) { short[0] = 0x81; short[1] = 2; }
    await assert.rejects(combineSettlementSignatures({...options, compiledTransaction: short}), /two-signer v1 settlement/, 'length ' + length);
  }
  const long = new Uint8Array(4097); long[0] = 0x81; long[1] = 2;
  await assert.rejects(combineSettlementSignatures({...options, compiledTransaction: long}), /two-signer v1 settlement/);
  for (const [index, value] of [[0, 0x80], [0, 0x82], [0, 0x01], [1, 1], [1, 3], [1, 0]]) {
    const other = Uint8Array.from(unsigned); other[index] = value;
    await assert.rejects(combineSettlementSignatures({...options, compiledTransaction: other}), /two-signer v1 settlement/);
  }
  assert.equal(end > 2, true);
});

test('keys and slots outside the two seats are refused', async () => {
  const {unsigned, options} = await swap();
  for (const key of [options.buyerKey.slice(0, 31), Uint8Array.from([...options.buyerKey, 0]), new Uint8Array()]) {
    await assert.rejects(combineSettlementSignatures({...options, buyerKey: key}), /Two distinct public keys required/);
    await assert.rejects(combineSettlementSignatures({...options, sellerKey: key}), /Two distinct public keys required/);
    await assert.rejects(verifySettlementSignature({compiledTransaction: unsigned, partial: options.buyerPartial, key, slot: 0}), /Unexpected settlement signer/);
  }
  for (const slot of [2, -1, 0.5, '0', '1', null, undefined, true, NaN])
    await assert.rejects(verifySettlementSignature({compiledTransaction: unsigned, partial: options.buyerPartial, key: options.buyerKey, slot}), /Unexpected settlement signer/, String(slot));
  // A stranger's key with a stranger's valid signature over the same message, offered as the seller.
  const stranger = await generateKeyPairSigner();
  const message = unsigned.slice(0, unsigned.length - 128);
  const forged = withSignature(unsigned, 1, await sign(stranger, message));
  await assert.rejects(combineSettlementSignatures({...options, sellerPartial: forged}), /Missing valid wallet signature/, 'not the seller key');
});

test('the keys are the caller\'s word: the message itself is not searched for them', async () => {
  // NOTE: combineSettlementSignatures checks each signature against the key it is GIVEN. It does
  // not read the two signer addresses out of the compiled message. A caller that passed a key
  // that is not the message's second signer, with that key's signature, gets bytes back that the
  // chain would refuse. browser-room.mjs takes the keys from the same wallets it compiles the
  // message from, so this is a property to keep in mind when calling it, not a way to move funds.
  const {seller, unsigned, options} = await swap();
  const stranger = await generateKeyPairSigner();
  const message = unsigned.slice(0, unsigned.length - 128);
  const combined = await combineSettlementSignatures({...options, sellerKey: await rawKey(stranger),
    sellerPartial: withSignature(unsigned, 1, await sign(stranger, message))});
  const decoded = getTransactionDecoder().decode(combined);
  const sellerPublic = await crypto.subtle.importKey('raw', options.sellerKey, 'Ed25519', false, ['verify']);
  assert.equal(await crypto.subtle.verify('Ed25519', sellerPublic, decoded.signatures[seller.address], decoded.messageBytes), false,
    'the seat in the message is still the real seller, whose signature this is not');
});

test('the cluster must be a known and unlocked network', async () => {
  const {options} = await swap();
  for (const clusterGenesis of ['', 'devnet', DEVNET.toLowerCase(), DEVNET + ' ', '4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY', undefined, null])
    await assert.rejects(combineSettlementSignatures({...options, clusterGenesis}), /Wrong Solana network/, String(clusterGenesis));
  assert.equal(MAINNET_RELEASE_APPROVED, false);
  // Two valid signatures do not help while mainnet is locked.
  await assert.rejects(combineSettlementSignatures({...options, clusterGenesis: MAINNET}));
  await assert.rejects(combineSettlementSignatures({...options, clusterGenesis: MAINNET}), error => !/Wrong Solana network/.test(error.message));
});
