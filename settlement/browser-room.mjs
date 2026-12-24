import {SprClient,SignedTeePolicy} from '@heliuslabs/spr/client';
import {Wallet,SOL_MINT} from '@heliuslabs/spr/transaction';
import {ed25519DerivationMessage,ViewingKey,NullifierKey,ShieldedAddress,ShieldedPublicKey} from '@heliuslabs/spr/keypair';
import {fetchAssetMetadata,LocalKeys,syncWallet,initializePoseidon,getPrivateTokenBalances,resolveRegisteredAddress,approveIntent,buildDepositTransaction,buildRegistrationTransaction,buildTransferTransaction,buildWithdrawalTransaction} from '@heliuslabs/spr/wallet';
import {getAddressDecoder,getAddressEncoder,getTransactionEncoder,getTransactionDecoder,getBase58Decoder,getCompiledTransactionMessageDecoder} from '@solana/kit';
import {authorizedPrivateTransactionMaterial} from './node_modules/@heliuslabs/spr/dist/client/ports.js';
import {compileSwap,verifyPaymentOutput} from './swap.mjs';
import {combineSettlementSignatures,verifySettlementSignature} from '../public/settlement-signatures.mjs';
import {network} from './network.mjs';
import {expiry,signingWindow} from './signing-window.mjs';
import {explained,refusal,SILENT} from './refusal.mjs';
import {approveWithdrawal} from './withdrawal.mjs';
import {patientFetch} from './patient-fetch.mjs';
const defaultMint='Fq8NFL9kPDbwxSrrtZqHTY3SJah15vHj9QoQYvkU3pc4';
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
const bytes=s=>Uint8Array.from(s.match(/../g)||[],v=>parseInt(v,16));
const eq=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const encode=o=>JSON.stringify(o,(_,v)=>typeof v==='bigint'?{int:String(v)}:v instanceof Uint8Array?{bytes:hex(v)}:v);
const decode=s=>JSON.parse(s,(_,v)=>v && typeof v==='object'&&Object.keys(v).length===1?(typeof v.int==='string'?BigInt(v.int):typeof v.bytes==='string'?bytes(v.bytes):v):v);
const units=(s,n)=>{const [w,f='']=s.split('.');if(f.length>n)throw Error('Amount exceeds token precision');return BigInt(w+f.padEnd(n,'0'));};
const insist=(ok,message)=>{if(!ok)throw Error(message);};
export {takeTestTokens} from './test-tokens.mjs';
// The settlement session of one wallet in one room. What goes wrong reaches the person in words.
export const connectRoom=ctx=>openSession(ctx).catch(error=>{throw explained(error);});
async function openSession(ctx){
 // Devnet unless the page names another network. A locked mainnet throws here, before any wallet prompt.
 const net=network(ctx.network||'devnet'),genesis=net.genesis;
 insist(net.testAssets||ctx.mint,'Name the token mint for this room');
 await initializePoseidon();
 const {provider,role,ownerSells,publish,read}=ctx;
 // In seconds. The page names the time of the service, because the clock of this device can be off.
 const clock=()=>Math.floor((ctx.now||Date.now)()/1000);
 // The page names the token of this room from its fixed list. Its decimals come from the page and are checked on chain.
 const mint=ctx.mint||defaultMint,token=ctx.symbol||'Test-TECH v2';
 insist(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)&&mint!==SOL_MINT&&/^[\w .-]{1,24}$/.test(token),'Unknown token for this room');
 const state=await read();
 const address=r=>getAddressDecoder().decode(bytes(state[r]));
 const me=address(role),peerRole=role==='guest'?'owner':'guest',other=address(peerRole);
 const seller=ownerSells?address('owner'):address('guest'),buyer=seller===me?other:me;
 const isSeller=seller===me;
 // Token amounts use the decimals the page names (6 for Devnet test tokens, 9 for the real coins).
 // They are checked against the mint account below, before any wallet prompt.
 const places=ctx.decimals??6;
 insist(Number.isInteger(places)&&places>=0&&places<=12,'Unknown token precision');
 const qty=units(ctx.quantity,places),sol=units(ctx.payment,9);
 insist(!net.maxLamports||sol<=net.maxLamports,'During early access a swap can move at most '+String(Number(net.maxLamports)/1e9)+' SOL. Nothing was signed.');
 const sign=async message=>{insist(provider.publicKey.toString()===me,'Wallet changed');const result=await provider.signMessage(message);return result.signature||result;};
 // One wallet signature opens a relay session for this room. An in-tab session key then signs
 // each indexer and prover request, so a real wallet is not prompted once per request.
 let session,opening;
 const relaySession=async()=>session&&session.expires-60>clock()?session
   :opening??=openRelay().finally(()=>{opening=undefined;}); // Steps that start together share one prompt.
 async function openRelay(){
   const pair=await crypto.subtle.generateKey({name:'Ed25519'},false,['sign','verify']);
   const key=hex(new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey))),expires=clock()+3600;
   const grant=hex(await sign(new TextEncoder().encode([net.relayGrant,ctx.roomId,me,key,String(expires)].join('\n'))));
   return session={pair,key,expires,grant};
 }
 // Everything this session asks Solana goes through one place, so all of it waits when the endpoint refuses.
 const solanaUrl=new URL(net.rpcUrl,globalThis.location?.origin).href,askSolana=patientFetch({fetch:request=>fetch(request),
   message:'Solana '+net.short+' does not answer right now. It limits how often one internet connection may ask. Try again in a few seconds, nothing is sent twice.'});
 // The SDK gives up a step when one read fails, so a read that got no answer is sent again. It proves and
 // attests with tries of its own.
 const askRelay=patientFetch({fetch:relay,message:SILENT,patience:10_000});
 async function transport(input,init){
   const req=new Request(input,init),url=new URL(req.url);
   if(url.href===solanaUrl)return askSolana(req);
   if(url.hostname!=='opal-sdk.invalid')return fetch(req);
   await relaySession(); // Here, so that a wallet that declines is not asked again.
   return url.pathname.startsWith('/get')?askRelay(req):relay(req);
 }
 async function relay(req){
   const url=new URL(req.url),body=new Uint8Array(await req.arrayBuffer()),route=url.pathname.slice(1),nonce=url.searchParams.get('nonce')||'',stamp=String(clock()),s=session;
   const signature=new Uint8Array(await crypto.subtle.sign('Ed25519',s.pair.privateKey,new TextEncoder().encode([ctx.roomId,net.relayDomain,stamp,req.method,route,nonce,hex(new Uint8Array(await crypto.subtle.digest('SHA-256',body)))].join('\n'))));
   const headers=new Headers(req.headers);headers.set("X-Opal-Room",ctx.roomId);headers.set("Authorization","Bearer "+ctx.roomCredential);
   for(const [k,v] of Object.entries({Owner:me,Method:req.method,Time:stamp,Sig:hex(signature),Session:s.key,Expires:String(s.expires),Grant:s.grant}))headers.set('X-Opal-'+k,v);
   return fetch('/api/devnet?'+new URLSearchParams({route,nonce}),{method:'POST',headers,body,redirect:'error'});
 }
 const client=new SprClient({solanaRpcUrl:solanaUrl,indexerUrl:'https://opal-sdk.invalid',proverUrl:'https://opal-sdk.invalid',fetch:transport,proverTee:SignedTeePolicy.forNetwork(net.teePolicy)});
 insist(await client.solanaRpc.getGenesisHash().send()===genesis,'Wrong Solana network');
 insist((await fetchAssetMetadata(client,mint)).decimals===places,'This token’s decimals differ from the room. Nothing was signed.');
 // Privacy Rings derives the private keys from a wallet signature over an off-chain message.
 // Phantom refuses to sign that envelope. For such a wallet the keys come from a signature over
 // a readable Opal message instead. They are valid Rings keys, but specific to Opal Desk.
 const publicKey=new Uint8Array(getAddressEncoder().encode(me));
 let keys;
 try{
   const seed=await sign(ed25519DerivationMessage(publicKey));
   keys=LocalKeys.fromDerivationSeed({solanaPublicKey:me,derivationSeed:seed},client.proofService);seed.fill(0);
 }catch(error){
   if(!/cannot sign solana transactions/i.test(error?.message||''))throw error;
   const text=new TextEncoder().encode(['Opal Desk private balance key',net.keyMessageNetwork,'This signature unlocks your private balance in Opal Desk.','Sign it only on a site you trust with that balance.','Wallet: '+me,'Version: 1'].join('\n'));
   const seed=Uint8Array.from(await sign(text));
   insist(seed.length===64&&await crypto.subtle.verify('Ed25519',await crypto.subtle.importKey('raw',publicKey,{name:'Ed25519'},false,['verify']),seed,text),'Wallet returned an invalid signature');
   const root=await crypto.subtle.importKey('raw',seed,'HKDF',false,['deriveBits']);seed.fill(0);
   const expand=async(info,length)=>new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode('Opal Desk/derive/v1'),info:new TextEncoder().encode(info)},root,length*8));
   const nullifierSecret=await expand('nullifier',31),viewingSecret=await expand('viewing',32);
   viewingSecret[0]&=248;viewingSecret[31]=(viewingSecret[31]&127)|64;
   const viewing=ViewingKey.fromBytes(viewingSecret),nullifier=NullifierKey.fromSecret(nullifierSecret);
   keys=LocalKeys.fromKeys({address:ShieldedAddress.fromPublicKeys(ShieldedPublicKey.fromEd25519(publicKey),nullifier.publicKey(),viewing.publicKey()),viewingKeys:[viewing],nullifierKey:nullifier},client.proofService);
   viewingSecret.fill(0);nullifierSecret.fill(0);
 }
 let wallet=new Wallet({identity:keys.address()});
 const parties={};
 async function identity(a){
   const registered=await resolveRegisteredAddress({rpc:client,owner:a});
   if(!registered)return false;
   if(a===me)insist(eq(keys.address().toBytes(),registered.address.toBytes()),'Wallet privacy identity differs from registration');
   parties[a]={address:a,ownerHash:registered.address.ownerHash(),identity:registered.address};
   return true;
 }
 async function register(){
   if(pendingOwn.has('Registration'))return confirmOwn('Registration');
   if(await identity(me))return 'Your private wallet is registered on '+net.short+'.';
   const tx=await buildRegistrationTransaction({client,owner:me,address:keys.address()});
   if(!tx)return 'Registration already exists. Verify your payment to continue.';
   return submitOwn(tx,'Registration');
 }
 // A registration or deposit this wallet has signed is remembered in this browser until Devnet
 // settles it, so a reload resumes that transaction instead of asking for a second one.
 const saved=name=>'opal-devnet:'+ctx.roomId+':'+me+':'+name;
 const recall=name=>{try{return decode(localStorage.getItem(saved(name))||'null');}catch{return null;}};
 const remember=(name,value)=>{try{value?localStorage.setItem(saved(name),encode(value)):localStorage.removeItem(saved(name));}catch{}};
 const pendingOwn=new Map();
 for(const label of ['Registration','Deposit','Withdrawal']){const entry=recall(label);if(entry?.signature&&entry.wire)pendingOwn.set(label,{...entry,resumed:true});}
 const forget=label=>{pendingOwn.delete(label);remember(label);};
 const height=async commitment=>BigInt(await client.solanaRpc.getBlockHeight({commitment}).send());
 // The first reading, so the pace of the blocks is known by the time a signature starts to run out.
 const validity=signingWindow();height('confirmed').then(now=>validity.saw(now)).catch(()=>{});
 // True once a transaction with this lifetime can no longer be included in a block.
 const lapsed=async lifetime=>await height('finalized')>BigInt(lifetime.lastValidBlockHeight);
 async function submitOwn(tx,label){
   const standard=ctx.wallets().find(w=>w.accounts.some(a=>a.address===me)&&w.features['solana:signTransaction']);
   insist(standard,'Connect a wallet that supports transaction signing');
   const [result]=await standard.features['solana:signTransaction'].signTransaction({account:standard.accounts.find(a=>a.address===me),chain:net.chain,transaction:getTransactionEncoder().encode(tx)});
   const signed=getTransactionDecoder().decode(result.signedTransaction);
   // A wallet may adjust a transaction only it signs in two ways: a fresh blockhash, and its own
   // compute-budget instructions for the priority fee. Fee payer, signers, account roles and every
   // instruction Opal built must come back unchanged and in order.
   let refreshed=false;
   if(!eq(signed.messageBytes,tx.messageBytes)){
     // Compute budget sets the fee. Lighthouse only asserts account state and fails the transaction otherwise.
     const guards=['ComputeBudget111111111111111111111111111111','L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95'];
     const shape=bytes=>{
       const m=getCompiledTransactionMessageDecoder().decode(bytes),n=m.staticAccounts.length,h=m.header;
       insist(m.version===1&&!m.addressTableLookups?.length,'unreadable');
       const role=i=>(i<h.numSignerAccounts?'s':'-')+(i<h.numSignerAccounts-h.numReadonlySignerAccounts||(i>=h.numSignerAccounts&&i<n-h.numReadonlyNonSignerAccounts)?'w':'-');
       const list=m.instructionHeaders.map((x,i)=>({program:m.staticAccounts[x.programAccountIndex],accounts:Array.from(m.instructionPayloads[i].instructionAccountIndices,j=>m.staticAccounts[j]),data:hex(m.instructionPayloads[i].instructionData)}));
       return {payer:m.staticAccounts[0],signers:h.numSignerAccounts,config:encode([m.configMask,m.configValues]),roles:Object.fromEntries(m.staticAccounts.map((address,i)=>[address,role(i)])),list};
     };
     let detail='';
     try{
       const want=shape(tx.messageBytes),got=shape(signed.messageBytes);
       const kept=got.list.filter(x=>!guards.includes(x.program)),added=got.list.filter(x=>guards.includes(x.program));
       const checks={payer:want.payer===got.payer,signers:want.signers===got.signers,config:want.config===got.config,
         own:!want.list.some(x=>guards.includes(x.program)),count:added.length<=4,
         kept:encode(kept)===encode(want.list),
         roles:Object.keys(got.roles).every(address=>address in want.roles?got.roles[address]===want.roles[address]:guards.includes(address)&&got.roles[address]==='--'),
         accounts:Object.keys(want.roles).every(address=>address in got.roles)};
       const failed=Object.keys(checks).filter(name=>!checks[name]);
       if(failed.length)detail=' ('+want.list.length+' to '+got.list.length+' instructions. Differs in: '+failed.join(', ')+'. Programs now: '+got.list.map(x=>x.program.slice(0,8)+'/'+x.accounts.length+'/'+x.data.length/2).join(' ')+'. New accounts: '+Object.keys(got.roles).filter(address=>!(address in want.roles)).map(address=>address.slice(0,8)+got.roles[address]).join(' ')+')';
     }catch{detail=' (unreadable message)';}
     insist(!detail,'Wallet changed the '+label.toLowerCase()+' transaction'+detail+'. Nothing was sent.');
     refreshed=true;
   }
   const signature=getBase58Decoder().decode(signed.signatures[me]);
   const wire=btoa(String.fromCharCode(...result.signedTransaction));
   const simulation=await client.solanaRpc.simulateTransaction(wire,{encoding:'base64',sigVerify:true,commitment:'confirmed'}).send();
   if(simulation.value.err)throw Error(refusal({label,err:simulation.value.err,logs:simulation.value.logs||[],refreshed,net}));
   const lifetime=refreshed||tx.lifetimeConstraint?.lastValidBlockHeight===undefined?await client.getLatestBlockhash():tx.lifetimeConstraint;
   const entry={signature,wire,lastValidBlockHeight:BigInt(lifetime.lastValidBlockHeight)};
   pendingOwn.set(label,entry);remember(label,entry);
   await client.solanaRpc.sendTransaction(wire,{encoding:'base64',preflightCommitment:'confirmed'}).send();
   return confirmOwn(label);
 }
 async function confirmOwn(label){
   const entry=pendingOwn.get(label),{signature}=entry;
   for(let i=0;i<60;i++){
     const [status]=(await client.solanaRpc.getSignatureStatuses([signature],{searchTransactionHistory:true}).send()).value;
     if(status?.err){forget(label);throw Error(label+' failed · '+signature);}
     if(['confirmed','finalized'].includes(status?.confirmationStatus)){
       if(label==='Deposit'){remember('DepositSlot',{slot:BigInt(status.slot)});await balance(status.slot);}
       if(label==='Withdrawal')changedSlot=status.slot;
       forget(label);return label+' confirmed · '+signature;
     }
     if(!status&&i%8===0&&await lapsed(entry)){forget(label);throw Error(label+' expired before '+net.short+' accepted it. No funds moved. Start it again.');}
     // The page may have reloaded between the wallet signature and the submission.
     if(!status&&entry.resumed){entry.resumed=false;await client.solanaRpc.sendTransaction(entry.wire,{encoding:'base64',skipPreflight:true}).send().catch(()=>{});}
     await new Promise(resolve=>setTimeout(resolve,1500));
   }
   throw Error(label+' pending · '+signature+' · Check again.');
 }
 const asset=isSeller?mint:SOL_MINT,target=isSeller?qty:sol;
 const symbol=isSeller?token:net.solSymbol,precision=isSeller?places:9;
 const shown=(amount,places=precision)=>{const digits=amount.toString().padStart(places+1,'0');return (digits.slice(0,-places)+'.'+digits.slice(-places)).replace(/\.?0+$/,'');};
 // This wallet's private balance of one asset, as of the last sync.
 const held=mint=>getPrivateTokenBalances(wallet).find(x=>x.mint===mint)?.amount||0n;
 const cancelled=state=>state.parts.some(x=>x.phase==='cancel');
 const cancelledText='This swap was cancelled. Nothing was exchanged. Open a new room to trade.';
 async function deposit(){
   if(pendingOwn.has('Deposit'))return confirmOwn('Deposit');
   insist(await identity(me),'Register your private wallet first.');
   // Wait for the privacy indexer to include a deposit this browser already confirmed.
   await balance(recall('DepositSlot')?.slot);
   const own=held(asset);
   if(own>=target)return 'Private balance covers this quote.';
   insist(!cancelled(await restore()),cancelledText);
   insist(!local,'Your payment for this room is already prepared. No further deposit is needed.');
   const amount=target-own,decimal=amount.toString().padStart(precision+1,'0');
   const display=decimal.slice(0,-precision)+'.'+decimal.slice(-precision);
   insist(await (ctx.confirm||(text=>window.confirm(text)))('Deposit '+display+' '+symbol+' from '+me+' into your own private '+net.short+' balance? The deposit is visible on-chain. Network fees apply.','Deposit now'),'Deposit cancelled. Nothing was sent.');
   const tx=await buildDepositTransaction({client,feePayer:me,recipient:keys.address(),asset,amount,tree:client.tree});
   return submitOwn(tx,'Deposit');
 }
 const confirmed=async(text,yes,no)=>insist(await (ctx.confirm||(text=>window.confirm(text)))(text,yes,no),no?'Nothing was cancelled. The swap stays open.':'Withdrawal cancelled. Nothing was sent.');
 const visible='The withdrawal is visible on-chain: anyone can see that this wallet received this amount from the private pool. Network fees apply.';
 // Moves what this wallet received in the swap from its private balance to its public wallet.
 // Only after this room's swap is final, so a prepared payment is never spent by a withdrawal.
 async function withdraw(){
   if(pendingOwn.has('Withdrawal'))return confirmOwn('Withdrawal');
   insist((await next()).done,'Withdraw after this room’s swap is final.');
   await balance();
   const out=isSeller?SOL_MINT:mint,name=isSeller?net.solSymbol:token,outPlaces=isSeller?9:places;
   const amount=held(out);
   insist(amount>0n,'Your private '+name+' balance is empty. Nothing to withdraw.');
   await confirmed('Withdraw '+shown(amount,outPlaces)+' '+name+' from your private balance to your public wallet '+me+'? '+visible,'Withdraw now');
   return takeOut(out,amount);
 }
 // Ends this room's swap for both sides, and takes the private balance this wallet would have paid
 // from back to its public wallet. The room is told first: from then on the service stores no
 // payment or signature and neither page signs, so the withdrawal never competes with the swap.
 // While a draft with this wallet's signature can still settle, there are only a few seconds to wait.
 async function cancel(){
   if(pendingOwn.has('Withdrawal'))return confirmOwn('Withdrawal');
   if(pendingOwn.has('Deposit'))await confirmOwn('Deposit');
   const state=await read(),seen=await review(state),over=cancelled(state);
   insist(!seen.landed||seen.landed.status.err,'This room’s swap is already on '+net.short+' and can no longer be cancelled.');
   insist(!committed(seen),'You signed this swap and it can still settle. Wait until the time to sign has passed, then cancel.');
   // The SDK holds the funds of a payment it just proved back for two minutes. This payment will
   // not be sent, so the balance is read into a new wallet state that does not hold them.
   wallet=new Wallet({identity:keys.address()});
   await balance(recall('DepositSlot')?.slot);
   const amount=held(asset),back='your whole private balance of '+shown(amount)+' '+symbol+' to your public wallet '+me;
   if(over){
     insist(amount,'Your private '+symbol+' balance is empty. Nothing to withdraw.');
     await confirmed('Withdraw '+back+'? '+visible,'Withdraw now');
   }else await confirmed('Cancel this swap'+(amount?' and withdraw '+back:'')+'? It ends for both sides and cannot be resumed in this room. '+(amount?visible:'Your private '+symbol+' balance is empty, so there is nothing to withdraw.'),amount?'Cancel and withdraw':'Cancel the swap','Keep the swap');
   // Whoever ends the swap tells the room. The other side only takes its own deposit back.
   if(!over)await publish('cancel','cancelled');
   return amount?takeOut(asset,amount):'Swap cancelled. There was no private '+symbol+' to withdraw.';
 }
 async function takeOut(out,amount){
   await client.attestProver();
   const tx=await buildWithdrawalTransaction({client,wallet,keys,feePayer:me,recipient:me,asset:out,amount,approve:approveWithdrawal({owner:me,asset:out,amount})});
   return submitOwn(tx,'Withdrawal');
 }
 let local,changedSlot;
 // Reads the private balance again. The privacy indexer follows the chain by some seconds, and until
 // then it knows the balance from before. So once this room's swap or a withdrawal has changed it,
 // the answer has to include that block.
 const sync=async(slot=changedSlot)=>{
   await relaySession(); // Asked here, the wallet itself says why it declined. The SDK would hide that.
   return syncWallet({wallet,keys,client,config:slot?{requireSlot:BigInt(slot)}:{}});
 };
 async function balance(slot){
   await sync(slot);
   const list=getPrivateTokenBalances(wallet),amount=a=>list.find(x=>x.mint===a)?.amount||0n;
   return String(Number(amount(mint))/10**places)+' '+token+' · '+String(Number(amount(SOL_MINT))/1e9)+' '+net.solSymbol;
 }
 // This wallet's own private balances in base units, for the room's balance panel.
 async function amounts(){
   await sync();
   const list=getPrivateTokenBalances(wallet),amount=a=>list.find(x=>x.mint===a)?.amount||0n;
   return {tech:amount(mint),sol:amount(SOL_MINT),registered:await identity(me)};
 }
 const prepared='Payment verified. Waiting for the other wallet.';
 const tree=()=>({id:client.treeId,address:client.tree});
 const part=(state,r,phase)=>state.parts.find(x=>x.role===r&&x.phase===phase)?.value;
 // The room keeps this wallet's proved payment. After a reload it is adopted from the room,
 // so the wallet never produces a second, conflicting payment for the same quote.
 async function restore(){
   const state=await read(),leg=part(state,role,'leg');
   if(leg&&leg!==local){
     await registered();
     await verifyPaymentOutput({ownerHash:parties[other].ownerHash,asset,amount:target,tree:tree()},decode(leg));
     local=leg;
   }
   return state;
 }
 async function prepare(){
   insist(await identity(me),'Register your private wallet first.');
   insist(await identity(other),'Waiting for the other wallet to register on '+net.short+'.');
   insist(!cancelled(await restore()),cancelledText);
   if(local){local=await publish('leg',local);return prepared;}
   await balance(recall('DepositSlot')?.slot);
   const available=getPrivateTokenBalances(wallet).find(x=>x.mint===(isSeller?mint:SOL_MINT))?.amount||0n;
   insist(available>=target,'Your private balance is '+shown(target-available)+' '+symbol+' short for this quote: '+shown(target)+' needed, '+shown(available)+' available. Use the deposit step first. Nothing was signed.');
   await client.attestProver();
   const asset=isSeller?mint:SOL_MINT,amount=isSeller?qty:sol,recipient=parties[other].identity;
   const facade={proofDataSource:client.proofDataSource,getAccount:client.getAccount.bind(client),async assembleAuthorizedPrivateTransaction({authorized}){
     const w=authorizedPrivateTransactionMaterial(authorized).proofInputs;
     const o=w.outputs.find(x=>!x.isDummy()&&x.asset===asset&&x.amount===amount&&x.ownerAddress?.solanaAddress()===other);
     insist(o,'Recipient output missing');const data=await client.proveTransact(w,keys);
     const index=data.outputs.findIndex(x=>eq(x.utxoHash,o.hash(client.treeId)));insist(index>=0,'Commitment mismatch');
     return {accounts:{data,inputTree:client.tree,outputTree:client.tree},opening:{index,blinding:o.blinding}};
   }};
   local=encode(await buildTransferTransaction({client:facade,wallet,keys,feePayer:buyer,recipient,asset,amount,approve({intent}){
     insist(intent.kind==='transfer'&&intent.asset===asset&&intent.amount===amount&&eq(intent.recipient.toBytes(),recipient.toBytes()),'Quote changed');return approveIntent(intent);
   }}));local=await publish('leg',local);return prepared;
 }
 // The room as it is now, with every draft checked and both registrations read again.
 async function checked(){
   const state=await restore();
   const [seen]=await Promise.all([review(state),registered()]);
   return {state,...seen};
 }
 async function registered(){
   insist((await Promise.all([identity(me),identity(other)])).every(Boolean),'Both wallets must be registered on '+net.short+'.');
 }
 function compiled(lifetime,state){
   const peer=part(state,peerRole,'leg');insist(local&&peer,'Both wallets must prepare their payments first');
   const [delivery,payment]=(isSeller?[local,peer]:[peer,local]).map(decode);
   return compileSwap({genesis,buyer:parties[buyer],seller:parties[seller],testMint:mint,quantity:qty,lamports:sol,tree:tree(),lifetime,computeUnitLimit:1400000},delivery,payment);
 }
 const signedText='Swap signed. Waiting for settlement.';
 const expiredBuyer='The last swap signature expired before settlement. No funds moved. Sign the rebuilt swap to continue in this room.';
 const expiredSeller='The last swap signature expired before settlement. No funds moved. Waiting for the SOL buyer to sign the rebuilt swap.';
 const exchange=isSeller?'you send '+ctx.quantity+' '+token+' and receive '+ctx.payment+' '+net.solSymbol+'.'
   :'you send '+ctx.payment+' '+net.solSymbol+' and receive '+ctx.quantity+' '+token+'. Your wallet also pays the network fee.';
 const buyerRole=isSeller?peerRole:role,sellerRole=isSeller?role:peerRole;
 const key=a=>getAddressEncoder().encode(a);
 // Signature rounds. Round 0 is the first swap draft. A later round is opened by the buyer only
 // after the previous draft's blockhash expired unsettled. Every round carries the same two
 // payments, whose inputs can be spent once, so at most one round can ever settle.
 const phaseOf=round=>round?'signature/'+round:'signature';
 function drafts(state){
   const list=[];
   try{
     for(let round=0;part(state,buyerRole,phaseOf(round));round++){
       const first=decode(part(state,buyerRole,phaseOf(round))),second=part(state,sellerRole,phaseOf(round));
       list.push({round,buyer:first,seller:second&&decode(second),id:getBase58Decoder().decode(first.signed.slice(-128,-64))});
       BigInt(first.lifetime.lastValidBlockHeight);
     }
   }catch{throw Error('The room holds unreadable swap signatures. Stop and open a new room.');}
   return list;
 }
 // Compares every draft with Devnet: the one that reached the chain, else the latest draft and
 // whether it can still settle. `dead` means its blockhash has expired for good.
 // Drafts proven absent from Devnet after their blockhash expired. That result is final, so it is
 // asked once per draft and remembered in this browser. The public endpoint rate limits history
 // searches hard, so they go out one signature at a time.
 const goneKey='opal-expired-drafts';
 const gone=new Set((()=>{try{return JSON.parse(localStorage.getItem(goneKey))||[];}catch{return [];}})());
 const forgetDraft=id=>{gone.add(id);try{localStorage.setItem(goneKey,JSON.stringify([...gone].slice(-60)));}catch{}};
 // Signature lookups go through the room service when it offers that. The public endpoint rate
 // limits them per caller address, and both participants may share one address.
 const statuses=async(ids,history)=>ctx.history?ctx.history(ids)
   :(await client.solanaRpc.getSignatureStatuses(ids,history?{searchTransactionHistory:true}:undefined).send()).value;
 // A draft that can still settle is less than a minute old. Any node answers for it from memory, in a
 // tenth of the time the room service needs to search the history. The service lists a final swap, so
 // it is told about one here.
 const recent=async id=>{
   try{
     const [status]=(await client.solanaRpc.getSignatureStatuses([id]).send(ctx.history&&{abortSignal:AbortSignal.timeout(2500)})).value;
     if(status?.confirmationStatus==='finalized')ctx.history?.([id]).catch(()=>{});
     return {status};
   }catch(error){
     return ctx.history?ctx.history([id]).then(([status])=>({status}),error=>({error})):{error};
   }
 };
 async function review(state){
   const list=drafts(state),current=list.at(-1);
   if(!current)return {};
   // The time to sign runs while this page asks, so the questions go out together. The buyer opened
   // this round only after checking that every earlier draft expired unsettled, and the payments can
   // be spent once, so the earlier drafts are not asked again while time is short. A draft that was
   // found expired and unsettled before stays that way, and costs no question at all.
   const known=gone.has(current.id),asked=known?{}:recent(current.id);
   const {dead,now}=known?{dead:true}:await expiry(current.buyer.lifetime.lastValidBlockHeight,height);
   if(!dead){
     const {status,error}=await asked;
     if(error)throw error;
     if(status)current.status=status;
     return {landed:status?current:undefined,current,dead:false,now};
   }
   // Expired drafts are looked up through the room service when it offers that, otherwise directly.
   const open=list.filter(d=>!gone.has(d.id));
   if(open.length){
     const found=await statuses(open.map(d=>d.id),true);
     insist(Array.isArray(found)&&found.length===open.length,net.short+' lookup failed. Try again.');
     const landed=open.find((d,i)=>(d.status=found[i]));
     if(landed)return {landed,current,dead:false,now};
     open.forEach(d=>forgetDraft(d.id));
   }
   return {current,dead:true};
 }
 // Whether this wallet's signature is on a draft that can still settle.
 const committed=({current,dead})=>!!current&&!dead&&(!isSeller||!!current.seller);
 const unsigned=tx=>Uint8Array.from(getTransactionEncoder().encode(tx));
 // A stored signature is reused only for exactly the transaction it was made for.
 const matches=(baseline,partial,address,slot)=>verifySettlementSignature({compiledTransaction:baseline,partial,key:key(address),slot})
   .catch(error=>{throw Error('A stored signature does not match this room’s swap ('+error.message+'). Nothing was sent.');});
 let unsent;
 async function authorize(){
   const {state,landed,current,dead}=await checked();
   insist(!cancelled(state),cancelledText);
   insist(local&&part(state,peerRole,'leg'),'Both wallets must prepare their payments first');
   insist(!landed,'This room’s swap is already on '+net.short+'. Confirm settlement instead.');
   const open=current&&!dead,mine=open&&(isSeller?current.seller:current.buyer);
   if(mine){
     // Signed before a reload or in another tab, and still valid: reuse it, never replace it.
     await matches(unsigned(await compiled(mine.lifetime,state)),mine.signed,me,isSeller?1:0);
     return signedText;
   }
   insist(!isSeller||current,'The SOL buyer signs first');
   insist(!isSeller||open,expiredSeller);
   const round=isSeller?current.round:current?current.round+1:0;
   // The wallet already signed this draft but the room did not receive it.
   const kept=unsent?.phase===phaseOf(round)&&(isSeller?unsent.lifetime.blockhash===current.buyer.lifetime.blockhash:!await lapsed(unsent.lifetime))?unsent:undefined;
   if(!kept){
     const lifetime=isSeller?current.buyer.lifetime:await client.getLatestBlockhash();
     const baseline=unsigned(await compiled(lifetime,state));
     // The seller only signs a message the buyer has verifiably signed.
     if(isSeller)await matches(baseline,current.buyer.signed,buyer,0);
     const standard=ctx.wallets().find(w=>w.accounts.some(a=>a.address===me)&&w.features['solana:signTransaction']);
     insist(standard,'Connect a Wallet Standard wallet with Solana v1 transaction signing');
     const [result]=await standard.features['solana:signTransaction'].signTransaction({account:standard.accounts.find(a=>a.address===me),chain:net.chain,transaction:baseline});
     const bytes=Uint8Array.from(result.signedTransaction);
     insist(eq(bytes.slice(0,-128),baseline.slice(0,-128)),'Wallet changed transaction bytes');
     // Store a signature only if it really is this wallet's signature over this swap.
     await verifySettlementSignature({compiledTransaction:baseline,partial:bytes,key:key(me),slot:isSeller?1:0})
       .catch(error=>{throw Error('Your wallet did not return a valid signature from '+me.slice(0,4)+'…'+me.slice(-4)+' for this swap ('+error.message+'). Keep the wallet on that account until you have approved, then try again. Nothing was stored.');});
     unsent={phase:phaseOf(round),lifetime,value:encode({signed:bytes,lifetime})};
   }
   await publish(unsent.phase,unsent.value,true);unsent=undefined;return signedText;
 }
 async function settle(){
   const {state,landed,current,dead,now}=await checked(),draft=landed||current;
   insist(landed||!cancelled(state),cancelledText);
   insist(draft,isSeller?'The SOL buyer has not signed the swap yet.':'Sign the shared swap first.');
   insist(!dead,isSeller?expiredSeller:expiredBuyer);
   insist(draft.seller,isSeller?'Sign the shared swap first.':'Waiting for the token seller to sign the swap.');
   const {lifetime}=draft.buyer,tx=await compiled(lifetime,state),wire=await combineSettlementSignatures({clusterGenesis:genesis,compiledTransaction:getTransactionEncoder().encode(tx),buyerPartial:draft.buyer.signed,sellerPartial:draft.seller.signed,buyerKey:key(buyer),sellerKey:key(seller)});
   const sig=getBase58Decoder().decode(wire.slice(-128,-64));
   const rpc=client.solanaRpc;const b64=btoa(String.fromCharCode(...wire));
   if(!landed){
     insist(now<=BigInt(lifetime.lastValidBlockHeight),'The swap signature has just expired. Checking that nothing settled. Check again in a few seconds.');
     const sim=await rpc.simulateTransaction(b64,{encoding:'base64',sigVerify:true}).send();insist(!sim.value.err,net.short+' simulation rejected the swap');
     insist(await rpc.sendTransaction(b64,{encoding:'base64'}).send()===sig,'Unexpected transaction signature');
     ctx.progress('Submitted · '+sig+' · Waiting until it is final…','submitted');
   }
   for(let i=0;i<48;i++){
     const [status]=await statuses([sig],i%8===0);
     insist(!status?.err,net.short+' rejected the transaction');if(status?.confirmationStatus==='finalized'){
       // The page reads the private balance next. That can take a minute, and nothing waits for it.
       changedSlot=status.slot;ctx.progress('Finalized · '+sig,'finalized',sig);return 'Finalized · '+sig;
     }
     if(!status&&i%8===7)insist(!await lapsed(lifetime),isSeller?expiredSeller:expiredBuyer);
     await new Promise(resolve=>setTimeout(resolve,1500));
   }
   throw Error('Confirmation pending. Check settlement again.');
 }
 // The next valid step for this wallet, derived from the room and Devnet rather than from this tab.
 // `step` names the one action that is open, or 'setup' before this wallet has prepared its payment.
 async function next(){
   const state=await restore(),seen=await review(state);
   const {landed,current,dead,now}=seen;
   if(landed?.status.err)return {stage:'rejected',signature:landed.id,text:net.short+' rejected this room’s swap. Nothing was exchanged. Open a new room to trade.'};
   if(landed){
     const final=landed.status.confirmationStatus==='finalized';if(final)changedSlot??=landed.status.slot;
     return {step:'settle',done:final,stage:final?'finalized':'submitted',signature:landed.id,text:'This room’s swap is '+(final?'finalized':'submitted')+' on '+net.short+'. Confirm to verify it and show your private balance.'};
   }
   if(cancelled(state)&&!committed(seen))return {stage:'cancelled',text:(part(state,role,'cancel')?'You cancelled this swap.':'The other wallet cancelled this swap.')+' Nothing was exchanged.'};
   if(dead)return isSeller?{stage:'buyer',text:expiredSeller}:{stage:'buyer',step:'authorize',text:expiredBuyer+' In it '+exchange};
   if(current){
     // Which draft is open and how long it can still settle. The page counts down between two checks.
     const {lastValidBlockHeight}=current.buyer.lifetime,open={draft:current.id,secondsLeft:validity.secondsLeft(lastValidBlockHeight,now)};
     if(current.seller)return {...open,stage:'signed',step:'settle',text:'Both wallets signed. Submit the swap now. Nothing has moved yet.'};
     return isSeller?{...open,stage:'seller',step:'authorize',text:'The SOL buyer signed. Sign the same swap now: '+exchange}
       :{...open,stage:'seller',text:'You signed the swap. Waiting for the token seller to sign.'};
   }
   if(local&&part(state,peerRole,'leg'))return isSeller?{stage:'buyer',text:'Both payments are prepared. Waiting for the SOL buyer to sign first.'}
     :{stage:'buyer',step:'authorize',text:'Both payments are prepared. Sign the shared swap: '+exchange};
   if(local)return {stage:'prepare',text:'Your payment is prepared. Waiting for the other wallet to prepare.'};
   return {stage:'setup',step:'setup',text:pendingOwn.has('Deposit')?'A deposit from this browser is still pending. Select “Set up my payment” to check it. Nothing is deposited twice.':''};
 }
 // What the page calls. A failed step says why, not only the code of the privacy SDK.
 const step=run=>async()=>{try{return await run();}catch(error){throw explained(error);}};
 return {register:step(register),deposit:step(deposit),prepare:step(prepare),authorize:step(authorize),settle:step(settle),withdraw:step(withdraw),cancel:step(cancel),next:step(next),balance,amounts,isSeller,address:me,disconnect:()=>keys.destroy()};
}
