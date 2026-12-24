// A swap that does not happen, with the two disposable Devnet test wallets: both sides pay in, the
// buyer's wallet declines to sign, the seller cancels, and each side takes its own deposit back.
// Usage: node cancel-walkthrough.mjs <output folder>
import {agreeQuote,openBrowser,openWallet,text} from './browser-resume-harness.mjs';
const out=process.argv[2];if(!out)throw Error('Name an output folder');
const qty=process.env.OPAL_QTY||'10',total=process.env.OPAL_ASK||'0.002';
const browser=await openBrowser();
const seller=await openWallet(browser,'seller'),buyer=await openWallet(browser,'buyer');
let n=0;
const say=(w,...words)=>console.log(new Date().toISOString().slice(11,19),w.name,...words);
const shot=(w,label)=>w.page.locator('#settlement').screenshot({path:out+'/cancel-'+(++n)+'-'+w.name+'-'+label+'.png'});
// Waits until one element says what is expected. An error on the page ends the wait.
async function until(w,id,pattern,timeout=150000){
 await w.page.waitForFunction(([id,source])=>new RegExp(source).test(document.getElementById(id).textContent)||document.getElementById('error').textContent,[id,pattern.source],{timeout});
 const said=await text(w,id),error=await text(w,'error');say(w,'#'+id,'→',said,error?'· ERROR '+error:'');
 if(!pattern.test(said))throw Error(w.name+' did not get to '+pattern);
}
async function takeBack(w){
 await w.page.evaluate(()=>{document.querySelector('#error').textContent='';document.querySelector('#stop').open=true;});
 say(w,'clicks',await text(w,'cancelSwap'));
 await w.page.locator('#cancelSwap').click();
 await until(w,'cancelStatus',/Withdrawal confirmed/);
 say(w,'was asked:',w.stats.dialogs.at(-1));
 await until(w,'outcome',/Swap cancelled/,5000);
 await shot(w,'took-deposit-back');
}
try{
 for(const w of [seller,buyer]){
  await w.page.addInitScript(()=>{window.opalKeepManualClosed=true;});
  w.stats.allowDeposit=w.stats.allowWithdraw=w.stats.allowCancel=true;
 }
 buyer.stats.declineSwap=true;
 await agreeQuote(buyer,seller,{qty,total}); // Accepting starts the buyer's setup.
 await seller.page.locator('#advance').click();
 await until(seller,'swapNext',/Both payments are prepared/);
 await buyer.page.waitForFunction(()=>document.querySelector('#error').textContent,null,{timeout:60000});
 say(buyer,'declined to sign:',await text(buyer,'error'));
 await shot(seller,'both-paid-in');
 await takeBack(seller);
 await buyer.page.evaluate(()=>{document.querySelector('#error').textContent='';});
 await until(buyer,'outcome',/Swap cancelled/,30000);
 await until(buyer,'swapNext',/The other wallet cancelled this swap/,5000);
 await shot(buyer,'other-side-cancelled');
 await takeBack(buyer);
 // After a reload the room says it before anyone connects, and there is nothing left to take back.
 await seller.page.reload();await until(seller,'outcome',/Swap cancelled/,30000);
 if(await seller.page.locator('#advance').isVisible())throw Error('A cancelled swap still offers to pay in');
 await shot(seller,'after-reload');
 await seller.page.locator('#cancelSwap').click();
 await seller.page.waitForFunction(()=>document.querySelector('#error').textContent,null,{timeout:60000});
 say(seller,'second try:',await text(seller,'error'));
 for(const w of [seller,buyer])say(w,'swap signatures',w.stats.swapSignatures,'own transactions',w.stats.ownSignatures);
 console.log('BOTH DEPOSITS BACK');
}catch(error){for(const w of [seller,buyer])await shot(w,'stopped').catch(()=>{});console.log('NOT FINISHED ·',error.message);process.exitCode=1;}
await browser.close();
