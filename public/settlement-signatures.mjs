// Coordinator for a locally verified Solana message requiring exactly two signatures.
// Input message bytes come from the local settlement builder, never a room peer.
// Each party signs its compiled message through its wallet transaction API.
import {networkForGenesis} from '../settlement/network.mjs';
const same = (left,right) => left.length === right.length && left.every((v,i)=>v===right[i]);
function unsignedSettlement(compiledTransaction) {
  const baseline = Uint8Array.from(compiledTransaction);
  // Kit v1 writes the message first and appends exactly 64 bytes per signer.
  // The local swap builder always uses the buyer as fee payer (signer zero).
  if (baseline.length<=130 || baseline.length>4096 || baseline[0]!==0x81 || baseline[1]!==2)
    throw Error('Expected a two-signer v1 settlement');
  const end = baseline.length - 128;
  if (baseline.subarray(end).some(Boolean)) throw Error('Expected an unsigned settlement');
  return {baseline, end, message: baseline.slice(0,end)};
}
// Returns one party's 64-byte signature once it verifies over the locally compiled message.
// Slot 0 is the buyer, slot 1 the seller. Also used to check a signature restored from the room.
export async function verifySettlementSignature({compiledTransaction, partial, key, slot}) {
  const {baseline, end, message} = unsignedSettlement(compiledTransaction);
  if(key.length!==32 || ![0,1].includes(slot)) throw Error('Unexpected settlement signer');
  const bytes=Uint8Array.from(partial);
  if(bytes.length!==baseline.length || !same(bytes.subarray(0,end),message)) throw Error('Wallet changed the settlement message');
  const publicKey=await crypto.subtle.importKey('raw',key,{name:'Ed25519'},false,['verify']);
  const offset=end+slot*64;
  const signature=bytes.slice(offset,offset+64);
  if(!await crypto.subtle.verify('Ed25519',publicKey,signature,message)) throw Error('Missing valid wallet signature');
  return signature;
}
export async function combineSettlementSignatures({clusterGenesis, compiledTransaction, buyerPartial, sellerPartial, buyerKey, sellerKey}) {
  // Throws for an unknown cluster and for mainnet while it is locked.
  networkForGenesis(clusterGenesis);
  const {baseline, end} = unsignedSettlement(compiledTransaction);
  if(buyerKey.length!==32 || sellerKey.length!==32 || same(buyerKey,sellerKey)) throw Error('Two distinct public keys required');
  for(const [slot,partial,key] of [[0,buyerPartial,buyerKey],[1,sellerPartial,sellerKey]])
    baseline.set(await verifySettlementSignature({compiledTransaction, partial, key, slot}),end+slot*64);
  return baseline;
}
