import { Wallet, ConfidentialTransfer, ProofInputUtxo } from '@heliuslabs/spr/transaction';
import { LocalKeys, syncWallet, validateRegisteredKeypair } from '@heliuslabs/spr/wallet';
import { verifyPaymentOutput } from './swap.mjs';
import { network } from './network.mjs';

export function selectPaymentInputs(entries, asset, amount, tree) {
  if(typeof amount !== 'bigint' || amount <= 0n) throw Error('Invalid payment amount');
  const available=entries.filter(e=>!e.spent && !e.utxo.ringProgramId &&
    e.outputContext.tree===tree && e.utxo.asset===asset && e.utxo.amount>0n);
  available.sort((a,b)=>a.utxo.amount===b.utxo.amount?0:a.utxo.amount>b.utxo.amount?-1:1);
  const selected=[];
  let sum=0n;
  for(const entry of available){
    selected.push(entry); sum+=entry.utxo.amount;
    if(sum>=amount) return selected;
  }
  throw Error('Insufficient private balance');
}

// Runs in the owner's key context. The return value contains only the proved
// instruction and recipient opening; no wallet secret or proving witness leaves it.
export async function preparePrivatePayment({client,keypair,signer,recipient,asset,amount,feePayer,requireSlot,networkName='devnet'}){
  const identity=keypair.shieldedAddress();
  if(identity.solanaAddress()!==signer || recipient.solanaAddress()===signer)
    throw Error('Unexpected settlement wallet');
  const net=network(networkName);
  if(await client.solanaRpc.getGenesisHash().send()!==net.genesis)
    throw Error('Expected '+net.label);
  await validateRegisteredKeypair({rpc:client,owner:signer,keypair});
  await client.attestProver();
  const wallet=new Wallet({identity});
  const keys=LocalKeys.fromKeypair(keypair,client.proofService);
  try {
    await syncWallet({wallet,keys,client,config:{requireSlot}});
    const entries=selectPaymentInputs(wallet.utxos(),asset,amount,client.tree);
    const inputs=entries.map(e=>ProofInputUtxo.fromKeypair(e.utxo,keypair,
      {dataHash:e.dataHash,ringDataHash:e.ringDataHash},client.treeId));
    const transfer=new ConfidentialTransfer(identity,inputs,feePayer).withOutputTreeId(client.treeId);
    transfer.send(recipient,asset,amount);
    const witness=transfer.sign(keypair,wallet.registry);
    const output=witness.outputs.find(o=>!o.isDummy() && o.asset===asset && o.amount===amount &&
      o.ownerAddress?.solanaAddress()===recipient.solanaAddress());
    if(!output) throw Error('Missing recipient output');
    const data=await client.proveTransact(witness,keys,{requireSlot});
    const expected=output.hash(client.treeId);
    const index=data.outputs.findIndex(o=>o.utxoHash.every((b,i)=>b===expected[i]));
    const leg={accounts:{data,inputTree:client.tree,outputTree:client.tree},
      opening:{index,blinding:output.blinding}};
    await verifyPaymentOutput({ownerHash:recipient.ownerHash(),asset,amount,
      tree:{id:client.treeId,address:client.tree}},leg);
    return leg;
  } finally {keys.destroy();}
}
