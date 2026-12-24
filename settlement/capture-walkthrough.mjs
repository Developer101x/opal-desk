// Records one complete invite swap with the two disposable Devnet test wallets and saves a
// picture of each step for both traders. Usage: node capture-walkthrough.mjs <output folder>
import {closeBrowser,openBrowser,openWallet,origin,signingTimeline} from './browser-resume-harness.mjs';
const out=process.argv[2];if(!out)throw Error('Name an output folder');
const qty=process.env.OPAL_QTY||'1000',ask=process.env.OPAL_ASK||'0.005';
const browser=await openBrowser();
const seller=await openWallet(browser,'seller'),buyer=await openWallet(browser,'buyer');
let n=0;const log=[];
async function shot(w,label,target){
 if(target!==null)await w.page.evaluate(sel=>{const el=document.querySelector(sel);if(el){el.scrollIntoView({block:'start'});scrollBy(0,-84);}},target||(await w.page.locator('#receipt').isVisible()?'#receipt':await w.page.locator('#settlement').isVisible()?'#settlement':'#heading'));
 await w.page.waitForTimeout(250);
 const file=String(++n).padStart(2,'0')+'-'+w.name+'-'+label.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.png';
 await w.page.screenshot({path:out+'/'+file});log.push(file);console.log(new Date().toISOString().slice(11,19),file);
}
for(const w of [seller,buyer]){await w.page.addInitScript(()=>{window.opalKeepManualClosed=true;});w.stats.allowDeposit=true;w.stats.allowWithdraw=true;w.stats.onPrompt=m=>shot(w,m.startsWith('Withdraw')?'confirm withdrawal':'confirm deposit','#depositConfirm');}
const s=seller.page,b=buyer.page;
await s.goto(origin+'/desk.html');await s.locator('#disconnect').waitFor({timeout:30000});
await s.waitForFunction(()=>/You hold/.test(document.querySelector('#coins').innerText),null,{timeout:40000});
await s.fill('#qty',qty);await s.fill('#askTotal',ask);await s.waitForTimeout(500);
await shot(seller,'offer form','#create');
await s.locator('#createButton').click();await s.locator('#invite').waitFor({timeout:40000});await s.waitForTimeout(800);
await shot(seller,'room open','#heading');
await s.locator('#invite').click();await s.waitForFunction(()=>document.querySelector('#copied').textContent);
const invitation=await s.evaluate(()=>navigator.clipboard.readText());
await shot(seller,'invitation copied','#invite');
await b.goto(invitation);await b.locator('#takeAsk').waitFor({timeout:40000});await b.waitForFunction(()=>!document.querySelector('#takeAsk').disabled,null,{timeout:30000});
await shot(buyer,'sees asking price','#heading');await shot(buyer,'take this price','#takeBox');
await b.locator('#takeAsk').click();await b.locator('#takeBox').waitFor({state:'hidden',timeout:40000});await b.waitForTimeout(800);
await shot(buyer,'offer sent','#pathBox');
await s.locator('#accept').waitFor({timeout:40000});await shot(seller,'offer received','#decision');
await s.locator('#accept').click();
const seen={seller:'',buyer:''},end=Date.now()+8*60000;let done=0;
while(Date.now()<end&&done<2){
 done=0;
 for(const w of [seller,buyer]){
  const v=await w.page.evaluate(()=>{const q=i=>document.getElementById(i),a=q('advance');return {receipt:q('receipt')&&!q('receipt').hidden,label:a&&a.offsetParent?a.textContent:'',off:!a||a.disabled,next:(q('swapNext')||{}).textContent||'',error:q('error').textContent,hint:(q('advanceHint')||{}).textContent||'',left:q('signingWindow')&&!q('signingWindow').hidden?q('signingWindow').textContent:''};});
  if(v.left)console.log(new Date().toISOString().slice(11,19),w.name,v.left);
  if(v.receipt){done++;if(seen[w.name]!=='receipt'){seen[w.name]='receipt';await w.page.waitForTimeout(1500);await shot(w,'receipt');}continue;}
  const key=v.label+'|'+v.next;
  if(key!==seen[w.name]&&key!=='|'){seen[w.name]=key;console.log(w.name,'→',v.label,'·',v.next.slice(0,90),v.error?'· ERROR '+v.error:'');await shot(w,v.label||v.next||'step');}
  if(process.env.OPAL_CLICK&&v.label&&!v.off)await w.page.locator('#advance').click({timeout:1000}).catch(()=>{});
 }
 await new Promise(r=>setTimeout(r,2500));
}
for(const w of [seller,buyer]){console.log(w.name,'swap signatures',w.stats.swapSignatures,'own',w.stats.ownSignatures,'sends',w.stats.sends.length,'prompts',w.stats.dialogs,'signed messages',w.stats.messages);
 console.log(w.name,'receipt:',(await w.page.locator('#receipt').innerText().catch(()=>'none')).replace(/\s+/g,' ').slice(0,400));}
signingTimeline(seller,buyer);
console.log(done===2?'BOTH RECEIPTS':'NOT FINISHED');
// OPAL_WITHDRAW=1 also takes out what each side received. The seller gets SOL and the buyer the token.
// They go to different kinds of accounts, so only both together show that withdrawals work.
if(done===2&&process.env.OPAL_WITHDRAW){
 let withdrawn=0;
 for(const w of [seller,buyer]){
  await w.page.locator('#withdraw').click();
  await w.page.waitForFunction(()=>/^Withdrawal confirmed/.test(document.querySelector('#withdrawStatus').textContent)||document.querySelector('#error').textContent,null,{timeout:150000}).catch(()=>{});
  const status=await w.page.locator('#withdrawStatus').textContent();if(/^Withdrawal confirmed/.test(status))withdrawn++;
  console.log(w.name,'withdraw status:',status,'| error:',await w.page.locator('#error').textContent());
  await w.page.waitForTimeout(6000);await shot(w,'after withdrawal','#receipt');
  console.log(w.name,'own signatures',w.stats.ownSignatures,'prompts',w.stats.dialogs.slice(-1));
 }
 console.log(withdrawn===2?'BOTH WITHDRAWN':'NOT WITHDRAWN');
}
await closeBrowser(browser);
