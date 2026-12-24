// An interrupted swap with the two disposable Devnet test wallets. Both sides reload in the middle:
// when a deposit was just sent, when a payment is prepared, after the first signature and when the
// swap was just sent. The first signature is left to expire, so a second round is signed as well.
// However often a step is repeated, there must be one deposit per wallet and one swap in the end.
// Usage: node resume-walkthrough.mjs
import {getBase58Decoder,getTransactionDecoder} from '@solana/kit';
import {agreePrice,closeBrowser,openBrowser,openWallet,reconnect,reload,step,text} from './browser-resume-harness.mjs';
const qty=process.env.OPAL_QTY||'10',ask=process.env.OPAL_ASK||'0.002';
const browser=await openBrowser();
const seller=await openWallet(browser,'seller'),buyer=await openWallet(browser,'buyer');
const say=(...words)=>console.log(new Date().toISOString().slice(11,19),...words);
const check=(ok,what)=>{say(ok?'ok  ':'FAIL',what);if(!ok)process.exitCode=1;};
async function until(what,happened,timeout=120000){
 for(const end=Date.now()+timeout;;){
  const value=await happened();if(value)return say(what),value;
  if(Date.now()>end)throw Error('Waited in vain until '+what);
  await new Promise(resolve=>setTimeout(resolve,150));
 }
}
// The different transactions a page sent, by signature: one signer moves its own funds, two swap.
const sent=(w,signers)=>[...new Set(w.stats.sends.map(wire=>Object.values(getTransactionDecoder().decode(Buffer.from(wire,'base64')).signatures))
 .filter(all=>all.length===signers).map(([first])=>getBase58Decoder().decode(first)))];
const canSign=()=>seller.page.locator('#authorize').isEnabled();
// The buyer uses the one main button, like most people, and presses it again after each reload. The
// seller goes step by step after its first reload.
async function startOver(w,when){
 say(w.name,'reloads',when);await reload(w);await w.page.locator('#advance').click();
}
try{
 for(const w of [seller,buyer])w.stats.allowDeposit=true;
 seller.stats.declineSwap=true;
 await agreePrice(seller,buyer,{qty,ask});
 await Promise.all([(async()=>{
  await until('the buyer sent its deposit',()=>sent(buyer,1).length);
  await startOver(buyer,'while its deposit is on the way');
 })(),(async()=>{
  await until('the seller sent its deposit',()=>sent(seller,1).length);
  say('seller reloads while its deposit is on the way');await reconnect(seller);
  await step(seller,'deposit');
  check(/covers this quote/.test((await step(seller,'deposit')).status),'a second click on the deposit finds the first one');
  await step(seller,'prepare');
  say('seller reloads after its payment was prepared');await reconnect(seller);
 })()]);

 await until('the buyer signed the swap',()=>buyer.stats.swapSignatures===1);
 await until('the seller is asked to sign',canSign,30000);
 check(/rejected/.test((await step(seller,'authorize')).error),'the seller declined in its wallet');
 await startOver(buyer,'after its signature');
 say('seller reloads after the buyer’s signature');await reconnect(seller);

 await until('the first signature ran out and the buyer signed again',()=>buyer.stats.swapSignatures===2,150000);
 seller.stats.declineSwap=false;
 await until('the seller is asked to sign again',canSign,30000);
 await seller.page.locator('#authorize').click();
 await until('the seller sent the swap',()=>sent(seller,2).length,60000);
 say('seller reloads while the swap is on the way');await reconnect(seller);
 await step(seller,'settle');

 for(const w of [seller,buyer])await w.page.locator('#receipt').waitFor({timeout:120000});
 const receipts=await Promise.all([seller,buyer].map(w=>w.page.locator('#receiptRows a').innerText()));
 const swaps=new Set([...sent(seller,2),...sent(buyer,2)]);
 check(swaps.size===1&&receipts.every(signature=>swaps.has(signature)),'one swap, and both receipts name it: '+[...swaps].join(', '));
 for(const w of [seller,buyer])check(w.stats.ownSignatures===1&&sent(w,1).length===1,w.name+' made one deposit: '+sent(w,1).join(', '));
 check(seller.stats.swapSignatures===1&&buyer.stats.swapSignatures===2,'the seller signed the swap once, the buyer once for each round');
 const all=[...swaps,...sent(seller,1),...sent(buyer,1)];
 const {result}=await (await fetch('https://api.devnet.solana.com',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getSignatureStatuses',params:[all,{searchTransactionHistory:true}]})})).json();
 check(result.value.every(status=>status&&!status.err&&status.confirmationStatus==='finalized'),'all '+all.length+' transactions are finalized on Devnet without an error');
}catch(error){check(false,error.message);for(const w of [seller,buyer])say(w.name,'saw:',await text(w,'swapNext').catch(()=>''),'·',await text(w,'swapStatus').catch(()=>''),'·',await text(w,'error').catch(()=>''));}
console.log(process.exitCode?'NOT PASSED':'ONE DEPOSIT EACH, ONE SWAP');
await closeBrowser(browser);
