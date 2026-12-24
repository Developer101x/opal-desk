// Two isolated browser contexts with the local disposable Devnet wallets, for interrupted-swap tests.
// `serve` maps a served file name to a local path, so unreleased client code runs on the
// deployed origin against the deployed room API and Devnet relay. `localRooms` (OPAL_LOCAL_ROOMS) is
// the address of a locally served api/rooms.py (see local-rooms-api.py): it then stores the swap
// parts, and room creation, quotes and acceptance are mirrored to it, so an unreleased room API is
// exercised while the deployment stays untouched.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import http from 'node:http';
import {getAddressEncoder,getTransactionDecoder,getTransactionEncoder} from '@solana/kit';
const {chromium}=await import(process.env.OPAL_PLAYWRIGHT||'playwright');
// OPAL_ORIGIN points the tests at another deployment of the same room, for example a Vercel preview.
export const origin=process.env.OPAL_ORIGIN||'https://opal-desk-preview.vercel.app';
const python=process.env.OPAL_PYTHON||'python3';
const walletFile=process.env.OPAL_TEST_SIGNER||new URL('./devnet-v2-wallet.py',import.meta.url).pathname;
const signer=(name,action,input)=>execFileSync(python,[walletFile,name,action],{input}).toString().trim();
// OPAL_SERVE=desk.html,room.js,wallet.js,room.css,devnet-room.mjs takes these files from this checkout's public/
// folder instead of the deployment, to run a page that is not released yet.
const unreleased=Object.fromEntries((process.env.OPAL_SERVE||'').split(',').filter(Boolean).map(file=>[file,new URL('../public/'+file,import.meta.url).pathname]));
export const openBrowser=()=>chromium.launch({channel:'chrome',headless:true});
// The pages ask until the end. A request that is still open then would end a passed test with an error,
// and the text of that error holds the credential of the room.
export async function closeBrowser(browser){
 for(const context of browser.contexts())await context.unrouteAll({behavior:'ignoreErrors'});
 await browser.close();
}

// OPAL_REVERSED=1 lets the two test wallets change sides, so the wallet that usually buys sells this time.
const reversed=name=>process.env.OPAL_REVERSED?{seller:'buyer',buyer:'seller'}[name]:name;

export async function openWallet(browser,name,{serve=unreleased,localRooms=process.env.OPAL_LOCAL_ROOMS,account=reversed(name)}={}){
 const address=signer(account,'address');
 const context=await browser.newContext({permissions:['clipboard-read','clipboard-write'],...(process.env.OPAL_VIEWPORT?{viewport:{width:Number(process.env.OPAL_VIEWPORT.split('x')[0]),height:Number(process.env.OPAL_VIEWPORT.split('x')[1])},deviceScaleFactor:2}:{})});
 const stats={swapSignatures:0,ownSignatures:0,messages:[],sends:[],dialogs:[]};
 // OPAL_CLOCK=-10 sets the clock of this browser ten minutes back.
 if(process.env.OPAL_CLOCK)await context.addInitScript(ahead=>{const now=Date.now;Date.now=()=>now()+ahead;},process.env.OPAL_CLOCK*60000);
 for(const [file,path] of Object.entries(serve))
  await context.route(url=>url.origin===origin&&url.pathname==='/'+file,route=>route.fulfill({
   contentType:file.endsWith('html')?'text/html':file.endsWith('css')?'text/css':'text/javascript',body:readFileSync(path)}));
 // An unreleased page also gets the time from /api/network, as api/network.py in this checkout names it.
 if(Object.keys(serve).length)await context.route(origin+'/api/network',route=>route.fulfill({contentType:'text/javascript',body:'window.OPAL_NETWORK="devnet";\nwindow.OPAL_SKEW='+Date.now()+'-Date.now();\n'}));
 if(localRooms)await context.route(url=>url.origin===origin&&url.pathname==='/api/rooms',async route=>{
  const request=route.request(),body=request.postData()||'',search=new URL(request.url()).search;
  const local=()=>new Promise((resolve,reject)=>{
   const target=new URL(localRooms+'/api/rooms'+search),headers={Host:new URL(origin).host,Origin:origin,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)};
   if(request.headers().authorization)headers.Authorization=request.headers().authorization;
   const call=http.request({hostname:target.hostname,port:target.port,path:target.pathname+target.search,method:'POST',headers},response=>{
    let text='';response.on('data',chunk=>text+=chunk);response.on('end',()=>resolve({status:response.statusCode,body:text}));});
   call.on('error',reject);call.end(body);
  });
  if(search==='?flow=swap'){const result=await local();return route.fulfill({status:result.status,contentType:'application/json',body:result.body});}
  const response=await route.fetch(),{action}=JSON.parse(body);
  // Whether the swap was cancelled is known where the swap parts are.
  if(response.ok()&&action==='read')return route.fulfill({response,json:{...await response.json(),cancelled:JSON.parse((await local()).body).cancelled}});
  if(response.ok()&&['create','quote','accept'].includes(action)){
   const result=await local();if(result.status!==200)console.log('Local room API disagreed on',action,result.status,result.body);
  }
  return route.fulfill({response});
 });
 // Every request and wallet signature of this page with its start and length, for signingTimeline().
 const timeline=[],started=new Map(),done=(at,what)=>timeline.push({name,at,ms:Date.now()-at,what});
 const guard=frame=>{if(new URL(frame.url()).origin!==origin)throw Error('Wrong origin');};
 await context.exposeBinding('testSign',({frame},payload)=>{guard(frame);stats.messages.push(payload[0]===0xff?'keys of the private balance':Buffer.from(payload).toString().split('\n')[0]);return Array.from(Buffer.from(signer(account,'sign',Buffer.from(payload)),'base64'));});
 await context.exposeBinding('signDevnetTx',({frame},payload)=>{
  guard(frame);
  const tx=getTransactionDecoder().decode(Uint8Array.from(payload));
  if(!Object.hasOwn(tx.signatures,address))throw Error('Unexpected signer');
  const swap=Object.keys(tx.signatures).length===2,at=Date.now();
  if(swap&&stats.declineSwap)throw Error('User rejected the request.');
  stats[swap?'swapSignatures':'ownSignatures']++;
  const sig=Buffer.from(signer(account,'sign',Buffer.from(tx.messageBytes)),'base64');
  done(at,swap?'wallet signs the swap':'wallet signs its own transaction');
  return Array.from(getTransactionEncoder().encode({...tx,signatures:{...tx.signatures,[address]:sig}}));
 });
 await context.addInitScript(({address,pub,strict})=>{
  const account={address,publicKey:Uint8Array.from(pub)};
  window.solana={connect:async()=>{},publicKey:{toBytes:()=>account.publicKey,toString:()=>address},signMessage:async m=>{if(strict&&m[0]===0xff)throw Error('You cannot sign solana transactions using sign message');return {signature:Uint8Array.from(await window.testSign(Array.from(m)))};}};
  const wallet={accounts:[account],features:{'solana:signTransaction':{async signTransaction({transaction}){
   return [{signedTransaction:Uint8Array.from(await window.signDevnetTx(Array.from(transaction)))}];}}}};
  window.addEventListener('wallet-standard:app-ready',e=>e.detail.register(wallet));
 },{address,pub:Array.from(getAddressEncoder().encode(address)),strict:process.env.OPAL_WALLET_LIKE==='phantom'});
 const page=await context.newPage();
 page.on('request',r=>started.set(r,Date.now()));
 page.on('requestfinished',r=>{
  const url=new URL(r.url());let body={};try{body=JSON.parse(r.postData())||{};}catch{}
  done(started.get(r),body.method||[url.pathname,url.searchParams.get('route'),body.action,body.phase].filter(Boolean).join(' '));started.delete(r);
 });
 page.on('pageerror',e=>console.log(name,'page error',e.message));
 page.on('request',r=>{const body=r.url()==='https://api.devnet.solana.com/'&&r.postData();if(body&&body.includes('"sendTransaction"'))stats.sends.push(JSON.parse(body).params[0]);});
 // A deposit prompt is only accepted when the scenario asks for one.
 page.on('dialog',async d=>{stats.dialogs.push(d.message());await (stats.allowDeposit&&d.message().startsWith('Deposit ')?d.accept():d.dismiss());});
 // The page now asks in its own panel. Same rule: accepted only when the scenario asks for one.
 await page.exposeFunction('opalDepositPrompt',async message=>{stats.dialogs.push(message);await stats.onPrompt?.(message);return !!(stats.allowDeposit&&message.startsWith('Deposit ')||stats.allowWithdraw&&message.startsWith('Withdraw ')||stats.allowCancel&&message.startsWith('Cancel this swap'));});
 // The single steps this test presses sit in a closed section below the guided button.
 await page.addInitScript(()=>{let asked='';setInterval(async()=>{
   const manual=document.getElementById('manual');if(manual&&!manual.open&&!window.opalKeepManualClosed)manual.open=true;
   const panel=document.getElementById('depositConfirm');if(!panel||panel.hidden){asked='';return;}
   const message=document.getElementById('depositConfirmText').textContent;if(asked===message)return;asked=message;
   document.getElementById(await window.opalDepositPrompt(message)?'depositYes':'depositNo').click();},150);});
 return {name,address,page,stats,context,timeline};
}
// The race against the blockhash, step by step: from the buyer's wallet signing the swap to the
// request that sends it. Seconds since the start, and how long each step took.
export function signingTimeline(...people){
 const all=people.flatMap(w=>w.timeline).sort((a,b)=>a.at-b.at);
 const from=all.findLastIndex(e=>e.name==='buyer'&&e.what==='wallet signs the swap');if(from<0)return console.log('No swap signature by the buyer.');
 for(const e of all.slice(from)){
  console.log('+'+((e.at-all[from].at)/1000).toFixed(1).padStart(4),(e.ms/1000).toFixed(1).padStart(4)+' s',e.name.padEnd(6),e.what);
  if(e.what==='sendTransaction')return;
 }
}
export const text=(w,id)=>w.page.locator('#'+id).textContent();
// Clicks a step and returns what the participant sees once the click has been handled.
export async function step(w,id,timeout=110000){
 if(await w.page.locator('#'+id).isDisabled()){console.log(w.name,id,'→ not available now');return {disabled:true,error:'',status:''};}
 const shown=await w.page.evaluate(()=>{document.querySelector('#error').textContent='';document.querySelector('#swapStatus').textContent='';return document.querySelector('#steps').dataset.shown;});
 await w.page.locator('#'+id).click({timeout:10000});
 await w.page.waitForFunction(id=>document.querySelector('#error').textContent||(id==='bindWallet'?!document.querySelector('#steps').hidden:
  document.querySelector('#swapStatus').textContent&&!document.querySelector('#swapStatus').textContent.endsWith('…')),id,{timeout});
 const result={error:await text(w,'error'),status:await text(w,'swapStatus')};
 // The page then refreshes which step is open; wait for that so the next click sees it.
 await w.page.waitForFunction(shown=>document.querySelector('#steps').dataset.shown!==shown,shown,{timeout:20000}).catch(()=>{});
 console.log(w.name,id,'→',result.error?'ERROR '+result.error:result.status||'ok');
 return result;
}
// What the participant is told to do next, and which steps are open.
export async function view(w){
 const v=await w.page.evaluate(()=>({next:document.querySelector('#swapNext')?.textContent,open:['register','deposit','prepare','authorize','settle'].filter(id=>!document.getElementById(id).disabled)}));
 console.log(w.name,'sees:',v.next||'(setup)','· open steps:',v.open.join(', ')||'none');return v;
}
export async function reconnect(w){await reload(w);await step(w,'bindWallet');return view(w);}
export async function reload(w){await w.page.reload();await w.page.locator('#settlement').waitFor({timeout:30000});}
// Opens an invite room in which `seller` offers a block at an asking total. `buyer` takes that price
// and the seller accepts. Both pages then start to set up their payment on their own.
export async function agreePrice(seller,buyer,{qty='10',ask='0.002'}={}){
 const s=seller.page,b=buyer.page;
 await s.goto(origin+'/desk.html');await s.locator('#disconnect').waitFor({timeout:30000});
 await s.waitForFunction(()=>/You hold/.test(document.querySelector('#coins').innerText),null,{timeout:30000});
 await s.fill('#qty',qty);await s.fill('#askTotal',ask);await s.locator('#createButton').click();
 await s.locator('#invite').click({timeout:30000});await s.waitForFunction(()=>document.querySelector('#copied').textContent);
 await b.goto(await s.evaluate(()=>navigator.clipboard.readText()));await b.locator('#takeAsk').click({timeout:30000});
 await s.locator('#accept').click({timeout:30000});
 for(const w of [seller,buyer]){await w.page.locator('#settlement').waitFor({timeout:30000});console.log(w.name,await text(w,'delivery'));}
}
