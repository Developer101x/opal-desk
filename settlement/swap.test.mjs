import test from 'node:test';
import assert from 'node:assert/strict';
import {initializePoseidon, ownerUtxoHash,SOL_MINT} from '@heliuslabs/spr/transaction';
import {verifyPaymentOutput} from './swap.mjs';
test('wallet compares the payment commitment to the agreed 35 million lamports',async()=>{
  await initializePoseidon();
  const ownerHash=new Uint8Array(32);ownerHash[31]=1;
  const blinding=new Uint8Array(32);blinding[31]=2;
  const tree={address:'test-tree',id:1};
  const terms={tree,amount:35000000n,asset:SOL_MINT,ownerHash};
  const utxoHash=ownerUtxoHash({owner:ownerHash,asset:SOL_MINT,amount:35000000n,treeId:1,blinding});
  const leg={accounts:{outputTree:tree.address,data:{outputs:[{utxoHash}]}},opening:{index:0,blinding}};
  await verifyPaymentOutput(terms,leg);
  for(const patch of [{amount:34999999n},{asset:'So11111111111111111111111111111111111111112'},{ownerHash:new Uint8Array(32)},{tree:{...tree,id:2}}])
    await assert.rejects(verifyPaymentOutput({...terms,...patch},leg));
});

test('SOL input selection rejects one lamport short, spent notes and different assets',async()=>{
  const {selectPaymentInputs}=await import('./private-wallet.mjs');
  const entry=(asset,amount,spent=false)=>({utxo:{asset,amount},spent,outputContext:{tree:'tree'}});
  const required=35000000n;
  const entries=[entry(SOL_MINT,required-1n),entry(SOL_MINT,1n,true),entry('other',10n)];
  assert.throws(()=>selectPaymentInputs(entries,SOL_MINT,required,'tree'),/Insufficient/);
  entries.push(entry(SOL_MINT,1n));
  assert.equal(selectPaymentInputs(entries,SOL_MINT,required,'tree').length,2);
});
