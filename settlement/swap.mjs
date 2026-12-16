import { initializePoseidon, ownerUtxoHash, SOL_MINT } from '@heliuslabs/spr/transaction';
import { checkedTransactionSize, transactInstruction } from '@heliuslabs/spr/interface';
import { networkForGenesis } from './network.mjs';
import { appendTransactionMessageInstructions, compileTransaction, createTransactionMessage,
  setTransactionMessageConfig, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash } from '@solana/kit';

const maxU64=(1n<<64n)-1n;
function positiveAmount(amount) {
  if(typeof amount!=='bigint'||amount<=0n||amount>maxU64) throw Error('Invalid asset amount');
  return amount;
}

// The wallet supplies the accepted amounts, registry-verified asset mint, shielded
// recipient owner hash and RPC-verified output tree. No value comes from quote display text.
export async function verifyPaymentOutput({ownerHash,asset,amount,tree},leg) {
  if(leg.accounts.outputTree!==tree.address) throw Error('Output tree changed');
  await initializePoseidon();
  const expected=ownerUtxoHash({owner:ownerHash,asset,amount:positiveAmount(amount),
    treeId:tree.id,blinding:leg.opening.blinding});
  const output=leg.accounts.data.outputs[leg.opening.index];
  if(output?.utxoHash?.length!==expected.length || !expected.every((v,i)=>output.utxoHash[i]===v))
    throw Error('Private output does not match recipient, mint and amount');
}

// Each participant must build their own outgoing transfer locally, including change,
// and independently reconstruct the entire message before allowing their wallet to sign.
// Only the signer-authorized circuit is allowed: a detached proof still needs the
// spending owner's on-chain signature. Both instructions share the same transaction.
export async function compileSwap({genesis,buyer,seller,testMint,quantity,lamports,tree,lifetime,computeUnitLimit},delivery,payment) {
  networkForGenesis(genesis);
  if(buyer.address===seller.address||testMint===SOL_MINT) throw Error('Wrong cluster, asset or participants');
  const instructions=[];
  for(const [leg,sender,receiver,asset,amount] of [
    [delivery,seller,buyer,testMint,quantity],[payment,buyer,seller,SOL_MINT,lamports]
  ]) {
    const data=leg.accounts.data;
    if(data.circuit.kind!=='confidentialSigner'||data.interfaceTransfers.length||
       leg.accounts.cache||leg.accounts.withdrawal||data.ringDataHash||data.dataHash)
      throw Error('Unexpected public transfer, authorization or program data');
    await verifyPaymentOutput({ownerHash:receiver.ownerHash,asset,amount,tree},leg);
    instructions.push(await transactInstruction({data,inputTree:leg.accounts.inputTree,
      outputTree:tree.address,ownerSigners:[sender.address],payer:buyer.address}));
  }
  let message=createTransactionMessage({version:1});
  message=setTransactionMessageFeePayer(buyer.address,message);
  message=setTransactionMessageLifetimeUsingBlockhash(lifetime,message);
  message=setTransactionMessageConfig({computeUnitLimit,loadedAccountsDataSizeLimit:64*1024*1024},message);
  return checkedTransactionSize(compileTransaction(appendTransactionMessageInstructions(instructions,message)));
}
