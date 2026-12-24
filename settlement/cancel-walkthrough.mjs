// A swap that does not happen, with the two disposable Devnet test wallets: both sides pay in, the
// buyer's wallet declines to sign, the seller cancels, and each side takes its own deposit back.
// Usage: node cancel-walkthrough.mjs <output folder>
import {agreePrice,closeBrowser,openBrowser,openWallet,text} from './browser-resume-harness.mjs';
const out=process.argv[2];if(!out)throw Error('Name an output folder');
const qty=process.env.OPAL_QTY||'10',ask=process.env.OPAL_ASK||'0.002';
const browser=await openBrowser();
const seller=await openWallet(browser,'seller'),buyer=await openWallet(browser,'buyer');
let n=0;
const say=(w,...words)=>console.log(new Date().toISOString().slice(11,19),w.name,...words);
// Once a deposit is back, a reloaded room has nothing left to settle and shows its status only.
const shot=async(w,label)=>{
 const area=await w.page.locator('#settlement').isVisible()?'#settlement':'#status';
 await w.page.locator(area).screenshot({path:out+'/cancel-'+(++n)+'-'+w.name+'-'+label+'.png'});
};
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
 await agreePrice(seller,buyer,{qty,ask});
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
 await until(buyer,'swapNext',/The other wallet cancelled this swap/,5000);
 // After a reload the room says it before anyone connects, and offers nothing that is already done.
 await seller.page.reload();await until(seller,'detail',/Your deposit is back in your public wallet/,30000);
 for(const id of ['advance','cancelSwap'])if(await seller.page.locator('#'+id).isVisible())throw Error('A cancelled swap still offers #'+id);
 await shot(seller,'after-reload');
 for(const w of [seller,buyer])say(w,'swap signatures',w.stats.swapSignatures,'own transactions',w.stats.ownSignatures,'signed messages',w.stats.messages);
 console.log('BOTH DEPOSITS BACK');
}catch(error){for(const w of [seller,buyer])await shot(w,'stopped').catch(()=>{});console.log('NOT FINISHED ·',error.message);process.exitCode=1;}
await closeBrowser(browser);
