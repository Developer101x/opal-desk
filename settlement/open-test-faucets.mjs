// Hands the right to mint the Devnet test tokens to the SPL token faucet, once. From then on anybody
// can take up to MOST of each token per transaction (test-tokens.mjs), and no key of ours is involved.
//
//   node open-test-faucets.mjs                  tries it on Devnet and prints the result, sends nothing
//   node open-test-faucets.mjs --send           does it
//   node open-test-faucets.mjs --close [--send] takes the right to mint back
//
// The wallet that holds the right to mint pays and signs: `seller` of the disposable test wallets,
// see devnet-v2-wallet.py or OPAL_TEST_SIGNER. The address of each faucet follows from that wallet
// and the coin, and goes into COINS in public/room.js.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {AccountRole,appendTransactionMessageInstructions,compileTransaction,createAddressWithSeed,createSolanaRpc,createTransactionMessage,getAddressDecoder,getAddressEncoder,getBase64EncodedWireTransaction,getSignatureFromTransaction,pipe,setTransactionMessageFeePayer,setTransactionMessageLifetimeUsingBlockhash} from '@solana/kit';
import {network} from './network.mjs';
import {amountBytes,mintAuthority,TOKEN_FAUCET} from './test-tokens.mjs';

const MOST=1_000_000_000n; // 1,000 tokens with 6 decimals
const SPACE=77n; // what the faucet program keeps: whether it is open, who may close it, amount, mint
const SYSTEM='11111111111111111111111111111111',TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',RENT='SysvarRent111111111111111111111111111111111';
const {READONLY,WRITABLE,READONLY_SIGNER,WRITABLE_SIGNER}=AccountRole;
const send=process.argv.includes('--send'),close=process.argv.includes('--close');
const rpc=createSolanaRpc(network('devnet').rpcUrl),short=a=>a.slice(0,4)+'…'+a.slice(-4);
const signer=(action,input)=>execFileSync(process.env.OPAL_PYTHON||'python3',[process.env.OPAL_TEST_SIGNER||new URL('./devnet-v2-wallet.py',import.meta.url).pathname,'seller',action],{input}).toString().trim();
const raw=(...parts)=>Uint8Array.from(parts.flatMap(part=>typeof part==='string'?[...getAddressEncoder().encode(part)]:typeof part==='bigint'?[...amountBytes(part)]:[...part]));
const instruction=(programAddress,data,...accounts)=>({programAddress,data,accounts:accounts.map(([address,role])=>({address,role}))});

const program=await mintAuthority();
const room=readFileSync(new URL('../public/room.js',import.meta.url),'utf8');
const coins=[...room.matchAll(/\{id:'([\w-]+)',(?!legacy)[^}]*?devnet:'(\w{32,44})'(?:,faucet:'(\w{32,44})')?/g)].map(([,id,mint,faucet])=>({id,mint,faucet}));
for(const {id,mint,faucet:listed} of coins){
 const holds=(await rpc.getAccountInfo(mint,{encoding:'jsonParsed'}).send()).value.data.parsed.info.mintAuthority;
 const open=holds===program;
 if(open!==close){console.log(id,open?'is open already'+(listed?' at '+listed:''):'has no open faucet');continue;}
 let holder=holds,faucet=listed;
 if(close){
  const kept=Buffer.from((await rpc.getAccountInfo(listed,{encoding:'base64'}).send()).value.data[0],'base64');
  holder=getAddressDecoder().decode(kept.subarray(5,37));
 }else{
  faucet=await createAddressWithSeed({baseAddress:holder,seed:'opal-'+id,programAddress:TOKEN_FAUCET});
  if(listed&&listed!==faucet)throw Error('public/room.js names another faucet for '+id+'. It has to be '+faucet);
 }
 const seed=new TextEncoder().encode('opal-'+id);
 const instructions=close?[
  instruction(TOKEN_FAUCET,raw([2]),[holder,READONLY_SIGNER],[faucet,WRITABLE],[holder,WRITABLE],[mint,WRITABLE],[TOKEN,READONLY],[program,READONLY]),
 ]:[
  instruction(SYSTEM,raw([3,0,0,0],holder,BigInt(seed.length),seed,await rpc.getMinimumBalanceForRentExemption(SPACE).send(),SPACE,TOKEN_FAUCET),[holder,WRITABLE_SIGNER],[faucet,WRITABLE]),
  instruction(TOKEN,raw([6,0,1],program),[mint,WRITABLE],[holder,READONLY_SIGNER]),
  instruction(TOKEN_FAUCET,raw([0],MOST),[mint,READONLY],[faucet,WRITABLE],[RENT,READONLY],[holder,READONLY]),
 ];
 const {value:lifetime}=await rpc.getLatestBlockhash().send();
 const tx=compileTransaction(pipe(createTransactionMessage({version:0}),m=>setTransactionMessageFeePayer(holder,m),m=>setTransactionMessageLifetimeUsingBlockhash(lifetime,m),m=>appendTransactionMessageInstructions(instructions,m)));
 const trial=(await rpc.simulateTransaction(getBase64EncodedWireTransaction(tx),{encoding:'base64',sigVerify:false,accounts:{encoding:'jsonParsed',addresses:[mint]}}).send()).value;
 if(trial.err)throw Error(id+' would fail: '+(trial.logs||[]).slice(-3).join(' · '));
 console.log(id,'mint',short(mint),'right to mint',short(holds),'to',short(trial.accounts[0].data.parsed.info.mintAuthority),'· faucet',faucet);
 if(!send)continue;
 if(signer('address')!==holder)throw Error('The right to mint '+id+' belongs to '+short(holder)+', and the test wallet is another one.');
 const signed={...tx,signatures:{...tx.signatures,[holder]:Uint8Array.from(Buffer.from(signer('sign',Buffer.from(tx.messageBytes)),'base64'))}};
 const signature=getSignatureFromTransaction(signed);
 await rpc.sendTransaction(getBase64EncodedWireTransaction(signed),{encoding:'base64'}).send();
 for(let go=0;;go++){
  const [status]=(await rpc.getSignatureStatuses([signature]).send()).value;
  if(status?.err||go>60)throw Error(id+' did not go through · '+signature);
  if(status?.confirmationStatus==='finalized')break;
  await new Promise(wake=>setTimeout(wake,1500));
 }
 console.log(id,close?'closed':'open','·',signature);
}
if(!send)console.log('Tried on Devnet, nothing was sent. Add --send to do it.');
