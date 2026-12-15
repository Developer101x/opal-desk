import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSigner,createTransactionMessage,setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,setTransactionMessageConfig,
  appendTransactionMessageInstruction,compileTransaction,getTransactionEncoder,
  getTransactionDecoder,partiallySignTransaction,assertIsFullySignedTransaction} from '@solana/kit';
import {combineSettlementSignatures} from '../public/settlement-signatures.mjs';

test('two independent signatures round-trip through the Kit v1 wire codec',async()=>{
  const buyer=await generateKeyPairSigner(),seller=await generateKeyPairSigner();
  let msg=setTransactionMessageFeePayer(buyer.address,createTransactionMessage({version:1}));
  msg=setTransactionMessageLifetimeUsingBlockhash({blockhash:'11111111111111111111111111111111',lastValidBlockHeight:10n},msg);
  msg=setTransactionMessageConfig({computeUnitLimit:200000,loadedAccountsDataSizeLimit:65536},msg);
  msg=appendTransactionMessageInstruction({programAddress:'11111111111111111111111111111111',accounts:[{address:seller.address,role:2}],data:new Uint8Array()},msg);
  const tx=compileTransaction(msg), codec=getTransactionEncoder();
  const raw=async s=>new Uint8Array(await crypto.subtle.exportKey('raw',s.keyPair.publicKey));
  const options={clusterGenesis:'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',compiledTransaction:codec.encode(tx),
    buyerPartial:codec.encode(await partiallySignTransaction([buyer.keyPair],tx)),
    sellerPartial:codec.encode(await partiallySignTransaction([seller.keyPair],tx)),
    buyerKey:await raw(buyer),sellerKey:await raw(seller)};
  const decoded=getTransactionDecoder().decode(await combineSettlementSignatures(options));
  assertIsFullySignedTransaction(decoded);
  for(const [signer,key] of [[buyer,options.buyerKey],[seller,options.sellerKey]]){
    const pub=await crypto.subtle.importKey('raw',key,'Ed25519',false,['verify']);
    assert(await crypto.subtle.verify('Ed25519',pub,decoded.signatures[signer.address],decoded.messageBytes));
  }
  await assert.rejects(combineSettlementSignatures({...options,sellerPartial:options.buyerPartial}));
});

test('a stored signature is accepted only for the exact message and signer slot',async()=>{
  const {verifySettlementSignature}=await import('../public/settlement-signatures.mjs');
  const buyer=await generateKeyPairSigner(),seller=await generateKeyPairSigner();
  const draft=blockhash=>{
    let msg=setTransactionMessageFeePayer(buyer.address,createTransactionMessage({version:1}));
    msg=setTransactionMessageLifetimeUsingBlockhash({blockhash,lastValidBlockHeight:10n},msg);
    msg=setTransactionMessageConfig({computeUnitLimit:200000,loadedAccountsDataSizeLimit:65536},msg);
    return compileTransaction(appendTransactionMessageInstruction({programAddress:'11111111111111111111111111111111',accounts:[{address:seller.address,role:2}],data:new Uint8Array()},msg));
  };
  const codec=getTransactionEncoder(),first=draft('11111111111111111111111111111111'),rebuilt=draft('4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi');
  const key=new Uint8Array(await crypto.subtle.exportKey('raw',buyer.keyPair.publicKey));
  const partial=codec.encode(await partiallySignTransaction([buyer.keyPair],first));
  assert.equal((await verifySettlementSignature({compiledTransaction:codec.encode(first),partial,key,slot:0})).length,64);
  // The same signature must not carry over to a rebuilt draft, the other signer slot or another key.
  await assert.rejects(verifySettlementSignature({compiledTransaction:codec.encode(rebuilt),partial,key,slot:0}));
  await assert.rejects(verifySettlementSignature({compiledTransaction:codec.encode(first),partial,key,slot:1}));
  await assert.rejects(verifySettlementSignature({compiledTransaction:codec.encode(first),partial,key:new Uint8Array(await crypto.subtle.exportKey('raw',seller.keyPair.publicKey)),slot:0}));
});
