// Free test tokens, so that anybody can try to sell and not only the wallets we gave some to.
//
// On Devnet the right to mint each test token belongs to the SPL token faucet, a program that nobody
// can change. It mints up to a fixed amount to whoever asks. So Opal needs no key for this: the wallet
// that wants tokens signs the transaction and pays the fee. open-test-faucets.mjs sets it up once.
// https://github.com/paul-schaaf/spl-token-faucet
import {AccountRole,appendTransactionMessageInstructions,compileTransaction,createTransactionMessage,getAddressEncoder,getBase58Decoder,getBase64EncodedWireTransaction,getProgramDerivedAddress,getTransactionDecoder,getTransactionEncoder,pipe,setTransactionMessageFeePayer,setTransactionMessageLifetimeUsingBlockhash} from '@solana/kit';
import {network} from './network.mjs';
import {patientFetch} from './patient-fetch.mjs';

export const TOKEN_FAUCET='4bXpkKSV8swHSnwqtzuboGPaPDeEgAn4Vt8GfarV5rZt';
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',ASSOCIATED='ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',SYSTEM='11111111111111111111111111111111';
const {READONLY,WRITABLE,WRITABLE_SIGNER}=AccountRole;
const wait=ms=>new Promise(wake=>setTimeout(wake,ms));
export const amountBytes=units=>{const bytes=new Uint8Array(8);new DataView(bytes.buffer).setBigUint64(0,units,true);return bytes;};
export const mintAuthority=async()=>(await getProgramDerivedAddress({programAddress:TOKEN_FAUCET,seeds:['faucet']}))[0];

// Opens the token account of the wallet if it has none, and mints into it.
export async function testTokenInstructions({owner,mint,faucet,units}){
 const [account]=await getProgramDerivedAddress({programAddress:ASSOCIATED,seeds:[owner,TOKEN,mint].map(a=>getAddressEncoder().encode(a))});
 const with_=(...list)=>list.map(([address,role])=>({address,role}));
 return [
  {programAddress:ASSOCIATED,data:new Uint8Array([1]),accounts:with_([owner,WRITABLE_SIGNER],[account,WRITABLE],[owner,READONLY],[mint,READONLY],[SYSTEM,READONLY],[TOKEN,READONLY])},
  {programAddress:TOKEN_FAUCET,data:new Uint8Array([1,...amountBytes(units)]),accounts:with_([await mintAuthority(),READONLY],[mint,WRITABLE],[account,WRITABLE],[TOKEN,READONLY],[faucet,READONLY])},
 ];
}

// One signature of the wallet. Returns the signature of the transaction once Devnet has confirmed it.
export async function takeTestTokens({wallets,owner,mint,faucet,units,network:name,fetch=request=>globalThis.fetch(request),sleep=wait}){
 const net=network(name);
 if(!net.testAssets)throw Error('Test tokens exist on Devnet only.');
 const wallet=wallets().find(w=>w.accounts.some(a=>a.address===owner)&&w.features['solana:signTransaction']);
 if(!wallet)throw Error('Connect a wallet that supports transaction signing.');
 const ask=patientFetch({fetch,sleep,message:'Solana Devnet does not answer right now. Try again in a few seconds.'});
 const rpc=async(method,...params)=>{
  const response=await ask(new Request(net.rpcUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}));
  const {result,error}=await response.json();if(error)throw Error(error.message);return result;
 };
 const {value:{blockhash,lastValidBlockHeight}}=await rpc('getLatestBlockhash',{commitment:'confirmed'});
 const instructions=await testTokenInstructions({owner,mint,faucet,units});
 const tx=compileTransaction(pipe(createTransactionMessage({version:0}),m=>setTransactionMessageFeePayer(owner,m),
  m=>setTransactionMessageLifetimeUsingBlockhash({blockhash,lastValidBlockHeight:BigInt(lastValidBlockHeight)},m),m=>appendTransactionMessageInstructions(instructions,m)));
 const trial=await rpc('simulateTransaction',getBase64EncodedWireTransaction(tx),{encoding:'base64',sigVerify:false,commitment:'confirmed'});
 if(trial.value.err)throw Error('Devnet does not give out this test token right now. Nothing was signed.');
 const [{signedTransaction}]=await wallet.features['solana:signTransaction'].signTransaction({account:wallet.accounts.find(a=>a.address===owner),chain:net.chain,transaction:getTransactionEncoder().encode(tx)});
 const signed=getTransactionDecoder().decode(signedTransaction),signature=getBase58Decoder().decode(signed.signatures[owner]);
 await rpc('sendTransaction',getBase64EncodedWireTransaction(signed),{encoding:'base64',preflightCommitment:'confirmed'});
 for(let go=0;go<40;go++){
  const {value:[status]}=await rpc('getSignatureStatuses',[signature]);
  if(status?.err)throw Error('Devnet refused the test tokens. Nothing arrived. Try again.');
  if(['confirmed','finalized'].includes(status?.confirmationStatus))return signature;
  await sleep(1500);
 }
 throw Error('Devnet has not confirmed the test tokens yet. Read your balances again in a minute.');
}
