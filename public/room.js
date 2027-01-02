'use strict';
// The live Devnet quote room. Amounts are exact base units from OpalAmounts (amounts.js).
const A = OpalAmounts;
// Coins launched on tech.fun. `devnet` is the test token this preview moves, always with six
// decimals. `mainnet` is the real coin, used only to read a reference price. A coin without a
// Devnet test token is listed but cannot be offered yet.
const COINS = [
  {id:'tech',symbol:'TECH',name:'tech.fun',image:'/projects/tech-fun.png',test:'Test-TECH v3',devnet:'B3aYsuScvVrbCxSDBY1jzPpCmmDkKBco5Wjm8GAZ2esk',faucet:'xQisXXmw5ucGEfmvQD4FWwGRFnkz8dxtjAyZad6iAAH',mainnet:'7tbuLDPa5RFZcZDPRrJG3PaaDw2g5LEpiawkHhPDtech'},
  {id:'bopzop',symbol:'BOPZOP',name:'Bopzop',image:'/projects/bopzop.png',test:'Test-BOPZOP',devnet:'BjeG7p98TGZezMhsFPSFw2DjD5LDRU1p5LbWRqtHgpoe',faucet:'9cz11LqQU3qHRvTruGoWcauAHk6shC4Yb9XiZpgG58t8',mainnet:'2woXqTQ8GwzwRvheTKYpuJGHFfufxNm4sPDSg6UWyfoX'},
  {id:'mermail',symbol:'MER',name:'Mermail',image:'/projects/mermail.png',test:'Test-MER',devnet:'HRbvrywme9Kj6eni5XFEy6kXbJWhZ4Qqep1yn3LbCG4J',faucet:'EHALvmDncpQ5jauWaa3nERzNitDkEum6wtbrb7k4qPEM',mainnet:'B7e4nEFFZcPj5i1E3pg8HNfm4LFucAUNVQZ82Yd3tech'},
  {id:'digitaldon',symbol:'DON',name:'DigitalDon',image:'/projects/digitaldon.png',test:'Test-DON',devnet:'5iJuaDdWG2t4PW1qjV5Kvjie4JroVvaiXYFLwztp5re',faucet:'5FtNeD3YeRaK4y4uE3DStVCUisna1ahRszxrZSWLMCuy',mainnet:null},
  // The first test token, fixed supply 1,000. Rooms opened before the coin list existed still settle in it.
  {id:'tech-v2',legacy:true,ref:'tech',symbol:'TECH',name:'tech.fun',image:'/projects/tech-fun.png',test:'Test-TECH v2',devnet:'Fq8NFL9kPDbwxSrrtZqHTY3SJah15vHj9QoQYvkU3pc4',mainnet:'7tbuLDPa5RFZcZDPRrJG3PaaDw2g5LEpiawkHhPDtech'},
];
// The network this deployment serves. /api/network sets it before this script runs; Devnet if absent.
// On mainnet a coin trades as its real mint and symbol, and the legacy test coin is not offered.
const NET = window.OPAL_NETWORK==='mainnet'
  ? {name:'mainnet',short:'mainnet',label:'Solana mainnet',rpc:'/api/rpc',cluster:'',sol:'SOL',test:false,maxLamports:10000000n}
  : {name:'devnet',short:'Devnet',label:'Solana Devnet',rpc:'https://api.devnet.solana.com',cluster:'?cluster=devnet',sol:'Test-SOL',test:true,maxLamports:null};
const mintOf = c => !c ? null : NET.test ? c.devnet : (c.legacy ? null : c.mainnet);
const nameOf = c => NET.test ? c.test : c.symbol;
// Token decimals per network. Devnet test tokens use 6. The real TECH, BOPZOP and MER mints use 9
// (read on chain 16 Dec 2026). The page checks every balance it reads against this value and the
// settlement bundle checks it against the mint account, so a mismatch stops before any signature.
OpalAmounts.ASSETS.TECH.decimals = NET.test ? 6 : 9;
let coin = COINS[0];
// The static page text is written for Devnet. On mainnet it is relabelled once, before anything is shown.
if(!NET.test){
  document.documentElement.dataset.network='mainnet';
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode())
    node.nodeValue=node.nodeValue.replace(/test assets only · no real funds/g,'real funds').replace(/ with test assets/g,'').replace(/Devnet/g,'mainnet');
}
function useCoin(next){
  coin=next;OpalAmounts.ASSETS.TECH.name=nameOf(coin);
  const label=document.getElementById('qtyLabel');if(label)label.textContent='Quantity in '+nameOf(coin);
  const check=document.getElementById('mintCheck');if(check)check.textContent=mintOf(coin)||'';
}
const RPC = NET.rpc;
// Public SOL to keep for network fees and the one-time private registration. An estimate, not a quote.
const FEE_RESERVE = 10000000n;
// The faucet of a Devnet test token gives this much at a time (settlement/open-test-faucets.mjs).
// Taking it opens a token account for 0.00076 SOL, and Solana wants 0.00033 SOL to stay in the wallet.
const FREE_TOKENS = 1000000000n, TAKING_NEEDS = 2000000n;
const byId = id => document.getElementById(id);
const show = (id, on) => { byId(id).hidden = !on; };
const ascii = new TextEncoder();
const hex = arr => Array.from(arr, n => n.toString(16).padStart(2,'0')).join('');
const random = size => crypto.getRandomValues(new Uint8Array(size));
const pack = arr => btoa(String.fromCharCode(...arr)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const unpack = str => Uint8Array.from(atob(str.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
const digest = async str => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',ascii.encode(str))));
const keyFor = raw => crypto.subtle.importKey('raw',unpack(raw),'AES-GCM',false,['encrypt','decrypt']);
const tech = units => A.grouped(A.format(units,'TECH')) + ' ' + nameOf(coin);
const sol = lamports => A.format(lamports,'SOL') + ' SOL';
const cap = word => word[0].toUpperCase() + word.slice(1);
// Early-access cap on the SOL total of one swap (maxLamports in settlement/network.mjs, max_lamports
// in api/_network.py). Checked before an offer, a quote or an acceptance is signed.
function withinCap(lamports){
  if(NET.maxLamports&&BigInt(lamports)>NET.maxLamports)throw Error('During early access a swap can move at most '+sol(NET.maxLamports)+' in total. Nothing was signed.');
}
function unitLine(lamports, units) {
  const price = A.unitPrice(lamports, units);
  if (price.text === '0') return 'Less than 0.000000001 SOL per '+coin.symbol+'. The total is exact.';
  return price.exact ? price.text + ' SOL per ' + coin.symbol : 'About ' + price.text + ' SOL per ' + coin.symbol + ', shown rounded. The total is exact.';
}
function rows(id, list) {
  const dl = byId(id); dl.replaceChildren();
  for (const [name, value, note] of list) {
    const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = name;
    if (value instanceof Node) dd.append(value); else dd.textContent = value;
    if (note) { const small = document.createElement('small'); small.textContent = note; dd.append(small); }
    row.append(dt, dd); dl.append(row);
  }
}
// Which coin, which mint and which network. Shown before the wallet of either side is asked for the first time.
const assetRow = () => ['Asset',nameOf(coin),NET.test?'Devnet test token for '+coin.name+'. It has no market value.':'The real '+coin.symbol+' token of '+coin.name+'. Real funds.'];
const mintRow = () => ['Mint',link('https://solscan.io/token/'+mintOf(coin)+NET.cluster,mintOf(coin)),'Check this address before you sign.'];
const networkRow = () => ['Network',NET.test?'Solana Devnet, test assets only':'Solana mainnet, real funds'];
function link(href, text) { const a = document.createElement('a'); a.href = href; a.textContent = text; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }
function code(text) { const c = document.createElement('code'); c.textContent = text; return c; }

let id,token,rawKey,inviteToken,key,latest,terms,offer,busy=false,skew=window.OPAL_SKEW||0,draft=null,session=null,seenStamp='';
let claimGone = false;
let armed = false; // the buyer took the asked price in this tab and wants setup to follow acceptance
let wallet = null; // {provider, name, address}
const held = {sol:null, tech:null, privateSol:null, privateTech:null, error:''};
// A swap or a withdrawal changed the private balance, and the new one is not read yet.
let updating=false,changes=0;
const balanceChanged=()=>{updating=true;changes++;};

async function encrypt(part,data){
  const iv=random(12);
  const bytes=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:ascii.encode(id+part)},key,ascii.encode(JSON.stringify(data))));
  return pack(new Uint8Array([...iv,...bytes]));
}
async function decrypt(part,value){
  const bytes=unpack(value);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:ascii.encode(id+part)},key,bytes.slice(12))));
}
// A room is gone 24 hours after it was opened. A page that is still open says so and stops asking.
const CLOSED='This room is closed or the link is not valid any more. Rooms close 24 hours after they are opened, and a public offer goes to another wallet when its taker sends no offer for ten minutes. What you paid in or received stays in your private balance.';
let closed=false;
function refusal(response,result,otherwise){
  if(response.status===403&&result.error==='Room unavailable.')closed=true;
  const error=Error(closed?CLOSED:result.error||otherwise);error.status=response.status;return error;
}
const sayClosed=error=>{if(closed)byId('error').textContent=error.message;};
// The service refuses a signature that is not from right now, and the clock of a device can be
// minutes off. So whatever is signed here carries the time of the service. /api/network names it
// before this script runs, and every later answer names it again.
const serviceNow=()=>Date.now()+skew;
function setClock(response){
  const told=Date.parse(response.headers.get('Date'));
  if(Math.abs(told-serviceNow())>2000)skew=told-Date.now(); // In whole seconds. The time in the room's data is finer.
}
async function api(action,extra={}){
  const response=await fetch('/api/rooms',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',...(action==='create'?{}:{Authorization:'Bearer '+token})},body:JSON.stringify({id,action,...extra})});
  setClock(response);
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw refusal(response,result,'The room service did not answer. Try again.');
  return result;
}
async function perform(fn){
  // One step at a time. The message goes away when the running step is done.
  if(busy){byId('error').textContent='This page is still busy with the last step. Try again in a moment.';return;}
  busy=true;
  try{await fn();byId('error').textContent='';}
  catch(e){byId('error').textContent=e.message;}
  finally{busy=false;}
}

// ---- Wallet -------------------------------------------------------------------------------
function providers(){
  const list=[['Phantom',window.phantom?.solana],['Solflare',window.solflare],['Detected wallet',window.solana]];
  return list.filter(([,p],i)=>p?.connect&&p.signMessage&&list.findIndex(([,q])=>q===p)===i);
}
function needWallet(){
  if(!wallet)throw Error('Connect your wallet first.');
  if(wallet.provider.publicKey?.toString()!==wallet.address)throw Error('The wallet account changed. Check the address shown here before you continue.');
  return wallet.provider;
}
async function connect(name,provider,silent){
  if(!provider.publicKey)await provider.connect(silent?{onlyIfTrusted:true}:undefined);
  if(!provider.publicKey)throw Error('The wallet did not share an address.');
  wallet={provider,name,address:provider.publicKey.toString()};
  window.opalWallet=provider;
  try{sessionStorage.setItem('opal-wallet',name);}catch{}
  if(!provider.opalWatched){provider.opalWatched=true;provider.on?.('accountChanged',next=>{
    if(wallet?.provider!==provider)return;
    if(next)wallet.address=next.toString();else wallet=null;
    Object.assign(held,{sol:null,tech:null,coins:null,privateSol:null,privateTech:null,error:''});
    paintWallet();if(wallet)readPublic();
  });}
  paintWallet();readPublic();
}
function paintChoices(){
  const found=providers(),box=byId('walletChoices');box.replaceChildren();
  for(const [name,provider] of found){
    const button=document.createElement('button');button.type='button';button.className='btn dark';button.textContent=name==='Detected wallet'?'Connect wallet':'Connect '+name;
    button.dataset.wallet=name;button.onclick=()=>perform(()=>connect(name,provider));box.append(button);
  }
  show('walletNone',!found.length);
}
async function rpc(method,params){
  const response=await fetch(RPC,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  const result=await response.json();if(result.error)throw Error(result.error.message);return result.result;
}
async function readPublic(){
  if(!wallet)return;
  const address=wallet.address,asked=coin;held.error='';
  try{
    const [balance,accounts]=await Promise.all([rpc('getBalance',[address,{commitment:'confirmed'}]),rpc('getTokenAccountsByOwner',[address,{programId:'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'},{encoding:'jsonParsed',commitment:'confirmed'}])]);
    if(wallet?.address!==address)return;
    held.sol=BigInt(balance.value);
    // Every tech.fun coin this wallet holds in public, by coin id. One read covers all of them.
    held.coins=Object.fromEntries(COINS.filter(c=>mintOf(c)).map(c=>[c.id,accounts.value.filter(a=>a.account.data.parsed.info.mint===mintOf(c)).reduce((sum,a)=>{const t=a.account.data.parsed.info.tokenAmount;
      // Amounts in this page and the settlement bundle use the network's token decimals.
      if(t.decimals!==A.ASSETS.TECH.decimals)throw Error(c.symbol+' uses '+t.decimals+' decimals, not '+A.ASSETS.TECH.decimals+'. Opal Desk cannot trade it yet.');
      return sum+BigInt(t.amount);},0n)]));
    held.tech=held.coins[coin.id]??0n;
  }catch(error){held.error=/ decimals, not /.test(error?.message||'')?error.message:NET.short+' did not answer. Use "Read balances again".';}
  paintWallet();
}
async function readPrivate(){
  if(!session)return;
  const asked=changes;
  try{const own=await session.amounts();held.privateSol=own.sol;held.privateTech=own.tech;if(asked===changes)updating=false;}catch{held.error='Private balance is still syncing. Nothing is lost. Read balances again in a moment.';}
  paintWallet();
}
// Whether this participant delivers TECH. Unknown on the start page until a side is chosen.
function selling(){
  if(latest)return (latest.role==='owner')===(terms.side==='Sell');
  const side=document.querySelector('input[name=side]:checked')?.value;
  return side?side==='Sell':null;
}
function paintWallet(){
  show('walletOff',!wallet);show('walletOn',!!wallet);
  show('faucet',NET.test&&!!wallet&&held.sol!==null&&held.sol<FEE_RESERVE);
  byId('walletTitle').textContent=wallet?'Your wallet':'Wallet';
  if(wallet){
    const sells=selling(),unread=held.error||'Reading…';
    const pub=(value,fmt)=>value===null?unread:fmt(value);
    const privateNote=latest?.accepted?'Read after you connect your settlement wallet below. That asks for one signature, because only your key can decrypt it.'
      :'Opal can read it once an offer is accepted in this room. Reading asks for one wallet signature, because only your key can decrypt it.';
    const priv=(value,fmt)=>updating?'Updating…':value===null?'Not checked yet':fmt(value);
    const list=[['Address',code(wallet.address),wallet.name],['Network','Solana '+NET.short+'','Opal reads '+NET.short+' only. Set your wallet to '+NET.short+' before you approve a transaction.']];
    if(sells!==true)list.push(['Public SOL',pub(held.sol,sol)],['Private SOL, spendable in a swap',priv(held.privateSol,sol),held.privateSol===null?privateNote:'Visible only to you.']);
    if(sells!==false)list.push(['Public '+nameOf(coin),pub(held.tech,tech)],['Private '+nameOf(coin)+', spendable in a swap',priv(held.privateTech,tech),held.privateTech===null?privateNote:'Visible only to you.']);
    if(sells===true)list.push(['Public SOL, for fees only',pub(held.sol,sol)]);
    list.push(['Reserved for fees',sol(FEE_RESERVE)+' of your public SOL','Estimate for network fees and the one-time private registration. Not counted as spendable.']);
    rows('walletRows',list);
  }
  paintFunding();paintActions();
}
// Explains what this participant can cover and what is missing, without counting anything twice.
function fundingText(sells,need){
  if(!wallet)return '';
  const publicHeld=sells?held.tech:held.sol,privateHeld=sells?held.privateTech:held.privateSol,fmt=sells?tech:sol,name=sells?nameOf(coin):'SOL';
  if(publicHeld===null||held.sol===null)return '';
  const parts=[];
  const covered=privateHeld===null?0n:(privateHeld<need?privateHeld:need),deposit=need-covered;
  parts.push(privateHeld===null?'Your private '+name+' is not checked yet, so this assumes it is empty.':'Your private balance covers '+fmt(covered)+' of '+fmt(need)+'.');
  if(deposit===0n)parts.push('No deposit is needed.');
  else if(sells){
    parts.push('You would deposit '+fmt(deposit)+' from your public balance of '+fmt(publicHeld)+'.');
    if(publicHeld<deposit)parts.push('You are '+fmt(deposit-publicHeld)+' short.');
  }else{
    const required=deposit+FEE_RESERVE;
    parts.push('You would deposit '+sol(deposit)+' from public SOL. With the fee estimate of '+sol(FEE_RESERVE)+' that takes '+sol(required)+'. You have '+sol(held.sol)+' public.');
    if(held.sol<required)parts.push('You are '+sol(required-held.sol)+' short. You can still send the offer and add '+NET.short+' SOL before settlement.');
  }
  if(sells&&held.sol<FEE_RESERVE)parts.push('For fees keep about '+sol(FEE_RESERVE)+' public SOL. You have '+sol(held.sol)+'.');
  if(!sells){const most=(privateHeld||0n)+(held.sol>FEE_RESERVE?held.sol-FEE_RESERVE:0n);parts.push('The most you could fund today is '+sol(most)+(privateHeld===null?', from public SOL after the fee estimate.':', private plus public SOL after the fee estimate.'));}
  return parts.join(' ');
}
function paintFunding(){
  if(!latest){return;}
  const sells=selling(),typed=A.parse(byId('bid').value,'SOL');
  const need=sells?terms.units:(latest.accepted||latest.fresh?offer?.lamports:typed.units);
  byId('funding').textContent=need?fundingText(sells,need):(wallet&&!sells?'Enter an amount to see what it needs from your balances.':'');
}

// ---- Reference price ----------------------------------------------------------------------
// The market price of the real TECH token on mainnet, read through the room service. It only
// suggests a price for a test block. Test-TECH v2 itself has no market value.
let reference=null,referenceAt=0,referenceFor='',askTouched=false;
async function loadReference(){
  if(referenceFor===coin.id&&Date.now()-referenceAt<60000)return;
  if(referenceFor!==coin.id)reference=null;
  referenceAt=Date.now();referenceFor=coin.id;const first=!reference,asked=coin;
  if(!coin.mainnet){if(!latest&&!location.hash)intent();return;}
  try{
    const found=await api('reference_price',{coin:coin.ref||coin.id}),[whole,fraction='']=String(found.price).split('.');
    const perTech=A.parse(whole+'.'+(fraction.slice(0,9)||'0'),'SOL');
    if(coin!==asked)return;
    reference=perTech.units?{...found,perTech:perTech.units}:null;
  }catch{if(coin===asked)reference=null;}
  if(!latest){if(!location.hash)intent();}else if(reference&&first)paint();
}
// Reference total in lamports for a block of Test-TECH v2 base units.
const referenceTotal=units=>reference?units*reference.perTech/10n**BigInt(A.ASSETS.TECH.decimals):0n;
// What that pool would keep of a block this size if it were sold there at once (impact.js). An estimate
// from the pool's two reserves, shown from 0.01% up. A room has one total for the whole block.
const impactNote=units=>{
  if(typeof OpalImpact==='undefined'||!reference)return '';
  const found=OpalImpact.estimate('Sell',Number(units)/10**A.ASSETS.TECH.decimals,OpalImpact.pool(reference));
  return found.error||found.lostShare<0.0001?'':' Sold into that pool at once, about '+OpalImpact.percent(found.lostShare)+' of that would stay in the pool, by an estimate from its depth. A room has one total for the whole block.';
};
const referenceNote=units=>{
  const total=referenceTotal(units);
  return reference&&total?'Reference: real '+coin.symbol+' trades near '+sol(reference.perTech)+' each on mainnet ('+reference.dex+' pool, read from '+reference.source+' at '+new Date(reference.at*1000).toLocaleTimeString()+'). For '+tech(units)+' that is about '+sol(total)+'.'+impactNote(units)+(NET.test?' '+nameOf(coin)+' has no market value.':'')
    :'No reference price is available right now. Name your own total.';
};

// ---- Start page ---------------------------------------------------------------------------
// One row per tech.fun coin. A coin without a Devnet test token is shown but cannot be chosen.
function paintCoins(){
  const box=byId('coins');if(!box)return;
  if(!box.querySelector('label')){
    for(const item of COINS.filter(c=>!c.legacy)){
      const label=document.createElement('label'),input=document.createElement('input'),img=document.createElement('img'),text=document.createElement('span'),b=document.createElement('b'),small=document.createElement('small'),right=document.createElement('span');
      input.type='radio';input.name='coin';input.value=item.id;input.disabled=!mintOf(item);input.checked=item===coin;
      img.src=item.image;img.alt='';img.width=32;img.height=32;
      b.textContent=item.name+' · '+item.symbol;
      small.textContent=!NET.test?(mintOf(item)?'Mint '+mintOf(item):'Not available on mainnet yet.'):mintOf(item)?'Devnet test token: '+nameOf(item)+(item.mainnet?'':'. No market price yet.'):'No Devnet test token yet.';
      text.append(b,small);right.className='held';right.dataset.coin=item.id;
      if(!mintOf(item))label.setAttribute('data-off','');
      label.append(input,img,text,right);box.append(label);
    }
    box.onchange=e=>{const next=COINS.find(c=>c.id===e.target.value);if(!mintOf(next)||next===coin)return;useCoin(next);held.tech=held.coins?(held.coins[next.id]??0n):null;askTouched=false;byId('askTotal').value='';if(!held.coins)readPublic();loadReference();intent();paintWallet();};
  }
  for(const cell of box.querySelectorAll('.held')){const item=COINS.find(c=>c.id===cell.dataset.coin),amount=held.coins?.[item.id];cell.textContent=!mintOf(item)||!wallet?'':amount===undefined?'Reading…':'You hold '+A.grouped(A.format(amount,'TECH'));}
  byId('solHeld').textContent=wallet&&held.sol!==null?'This wallet holds '+sol(held.sol)+' in public SOL on '+NET.short+', for fees and for buying.':'';
}
function intent(){
  const side=document.querySelector('input[name=side]:checked')?.value,qty=A.parse(byId('qty').value,'TECH');
  const typed=byId('qty').value.trim(),listed=byId('visibility').value==='public';
  show('publicNotice',listed);show('privateNotice',!listed);
  byId('qtyError').textContent=typed&&qty.error?qty.error:'';
  if(side)byId('sideError').textContent='';
  // A wallet offers at most the TECH it holds. Public holdings are read from Devnet.
  const known=wallet&&held.tech!==null,over=known&&qty.units&&qty.units>held.tech;
  byId('holding').textContent=!mintOf(coin)?'':!wallet?'Connect your wallet to see how much '+nameOf(coin)+' you can offer.':!known?'':'This wallet holds '+tech(held.tech)+' in public. That is the most it can offer'+(held.tech===0n?', so it can only buy by answering an offer, unless it holds '+coin.symbol+' in its private Opal balance.':'.');
  // Whoever holds no test token can take some. That costs a fee, so the wallet needs Devnet SOL first.
  const free=NET.test&&!!coin.faucet&&known&&held.tech===0n&&held.sol>=TAKING_NEEDS;
  show('freeTokens',free);
  if(free)byId('takeTokens').textContent='Get '+A.grouped(A.format(FREE_TOKENS,'TECH'))+' free '+nameOf(coin);
  show('privateHeldBox',!!over);
  if(typed&&!qty.error&&over&&!byId('privateHeld').checked)byId('qtyError').textContent='This wallet holds '+tech(held.tech)+' in public, which is '+tech(qty.units-held.tech)+' less than this block.';
  if(qty.units&&!askTouched){const suggested=referenceTotal(qty.units);byId('askTotal').value=suggested?A.format(suggested,'SOL'):'';}
  byId('refLine').textContent=qty.units?referenceNote(qty.units):'';
  const ask=A.parse(byId('askTotal').value,'SOL');
  byId('askError').textContent=byId('askTotal').value.trim()&&ask.error?ask.error:'';
  paintCoins();
  const ready=side&&mintOf(coin)&&qty.units&&ask.units&&(!over||byId('privateHeld').checked);
  show('intent',!!ready);show('intentRows',!!ready);
  if(ready)byId('intent').textContent='You offer '+tech(qty.units)+' for '+sol(ask.units)+' in total ('+unitLine(ask.units,qty.units)+'). The buyer can take that price or name another total. You accept or decline.';
  if(ready)rows('intentRows',[assetRow(),mintRow(),networkRow()]);
  return ready?{side,qty,ask,over}:null;
}
function paintActions(){
  const start=!location.hash&&!offerId;
  if(start)intent();
  show('createButton',start);show('createHint',start||!!offerId&&!location.hash&&!claimGone);show('claimButton',!!offerId&&!location.hash&&!claimGone);
  byId('createButton').disabled=!wallet;byId('claimButton').disabled=!wallet;
  byId('send').disabled=!wallet;byId('takeAsk').disabled=!wallet;
  byId('walletWhy').textContent=latest&&!wallet?(latest.role==='owner'?'Connect the wallet that created this room to decide on offers.':'Connect the wallet you will trade with. Connecting only shares your public address. It does not take the seat in this room.')
    :'Connect the wallet you will trade with. Connecting only shares your public address.';
}
byId('takeTokens').onclick=()=>perform(async()=>{
  needWallet();
  const note=byId('takeNote'),before=note.textContent;
  note.textContent='Confirm it in your wallet. After that Devnet needs a few seconds.';
  try{
    const {takeTestTokens}=await import('/devnet-room.mjs');
    await takeTestTokens({wallets:()=>Array.from(standardWallets),owner:wallet.address,mint:mintOf(coin),faucet:coin.faucet,units:FREE_TOKENS,network:NET.name});
    await readPublic();
  }finally{note.textContent=before;}
});
byId('create').oninput=e=>{if(e.target.id==='askTotal')askTouched=!!e.target.value.trim();intent();paintWallet();};
byId('create').onsubmit=e=>e.preventDefault();
byId('createButton').onclick=()=>perform(async()=>{
  const chosen=intent();
  if(!document.querySelector('input[name=side]:checked')){byId('sideError').textContent='Choose whether you sell or buy TECH.';throw Error('Choose a direction first.');}
  needWallet();
  if(!mintOf(coin))throw Error(coin.name+(NET.test?' has no Devnet test token yet, so it cannot be offered in this preview.':' is not available on mainnet yet.'));
  if(held.tech===null)throw Error('Your '+nameOf(coin)+' balance is not read yet. Use "Read balances again".');
  if(!chosen){const typedQty=A.parse(byId('qty').value,'TECH');if(typedQty.error)byId('qtyError').textContent=typedQty.error;const typedAsk=A.parse(byId('askTotal').value,'SOL');if(typedAsk.error)byId('askError').textContent=typedAsk.error;throw Error('Check the quantity and your asking total. A wallet offers at most the TECH it holds.');}
  withinCap(chosen.ask.units);
  const qty=chosen.qty.text,side=chosen.side;
  id=hex(random(16));token=hex(random(32));inviteToken=hex(random(32));rawKey=pack(random(32));key=await keyFor(rawKey);
  const owner=await digest(token),guest=await digest(inviteToken);
  const listed=byId('visibility').value==='public';
  const sealed=await encrypt('terms',{qty,side,currency:'SOL',listed,ask:chosen.ask.text,coin:coin.id});
  const fields=listed?{public:true,side,qty,roomKey:rawKey,coin:coin.id}:{};
  const suffix=listed?'|public|'+side+'|'+qty+'|'+rawKey+'|'+coin.id:'';
  await api('create',{owner,guest,terms:sealed,...fields,...await walletProof('create',sealed+owner+guest+suffix)});
  location.replace('#'+(listed?[id,token,rawKey]:[id,token,rawKey,inviteToken]).join('.'));location.reload();
});

// ---- Room ---------------------------------------------------------------------------------
async function refresh(){
  const data=await api('read');
  const details=await decrypt('terms',data.terms);
  const named=COINS.find(c=>c.id===(details.coin||'tech-v2'));
  if(!mintOf(named))throw Error('This room names a coin this page cannot trade. Nothing was agreed. Open a new room.');
  if(named!==coin){useCoin(named);held.tech=held.coins?(held.coins[named.id]??0n):null;if(!held.coins)readPublic();loadReference();}
  const qty=A.parse(String(details.qty),'TECH');
  if(qty.error||!['Buy','Sell'].includes(details.side)||details.currency!=='SOL')throw Error('This room holds terms this page cannot read. Nothing was agreed. Open a new room.');
  let parsed=null;
  if(data.quote){
    parsed=A.readQuote(await decrypt('quote',data.quote),qty.text);
    if(!parsed)throw Error('The stored offer is not a payable amount. Nothing was agreed. Ask for a new offer.');
  }
  skew=Date.parse(data.now||new Date().toISOString())-Date.now();
  // The room is polled. Repaint only when something changed, so typing and focus are left alone.
  const stamp=JSON.stringify({...data,now:0});
  if(stamp===seenStamp){latest=data;return;}
  seenStamp=stamp;
  if(latest&&(latest.revision!==data.revision||latest.accepted!==data.accepted||latest.declined!==data.declined))draft=null;
  const asked=details.ask?A.parse(String(details.ask),'SOL'):null;
  terms={...details,qty:qty.text,units:qty.units,ask:asked?.units||null};latest=data;offer=parsed;
  paint();
}
function paint(){
  const owner=latest.role==='owner',sells=selling(),other=sells?'buyer':'seller',block=tech(terms.units);
  const verb=sells?'ask':'offer';  // the guest names the total: a buyer offers, a seller asks
  show('create',false);show('status',true);
  byId('kicker').textContent=owner?'Your room':'Trader invitation';
  byId('heading').textContent='You are '+(sells?'selling ':'buying ')+block+'.';
  byId('lead').textContent=terms.ask?(owner?'You ask '+sol(terms.ask)+' for the whole block. The '+other+' takes that price or names another total. You accept or decline. Nothing moves until both wallets sign the same swap.':'The '+other+' asks '+sol(terms.ask)+' for the whole block. Take that price or name another total. The '+other+' accepts or declines. Nothing moves until both wallets sign the same swap.')
    :owner?'The '+other+(sells?' offers':' asks')+' one total in SOL for the whole block. You accept or decline. Nothing moves until both wallets sign the same swap.'
    :'You name one total in SOL for the whole block. The '+other+' accepts or declines. Nothing moves until both wallets sign the same swap.';
  rows('facts',[['Direction',sells?'You sell '+coin.symbol+' and receive SOL':'You buy '+coin.symbol+' and pay SOL'],assetRow(),
    mintRow(),['Quantity',block],['Price',terms.ask?(owner?'You ask ':'The seller asks ')+sol(terms.ask)+' in total':'One total in SOL, named by the '+(owner?other:'invited trader'),terms.ask?unitLine(terms.ask,terms.units)+'. The buyer can take it or name another total.':undefined],
    ...(terms.ask?[['Reference',reference?'About '+sol(referenceTotal(terms.units))+' at the mainnet price':'Not available right now',referenceNote(terms.units)]]:[]),
    networkRow(),['Room closes',new Date(latest.expires).toLocaleString()],['Your link',owner?'Owner link. Keep it private.':'Trader invitation'+(latest.seated?'':'. The seat is taken when a wallet sends the first offer.')]]);
  show('facts',true);
  const total=offer&&sol(offer.lamports),unit=offer&&unitLine(offer.lamports,terms.units);
  let outcome,detail,tone='wait';
  if(cancelled()){
    outcome='Swap cancelled.';tone='stop';
    detail='Nothing was exchanged. '+(did('returned')?'Your deposit is back in your public wallet.':'If you deposited for it, you can take that back below.')+' To trade, open a new room.';
  }else if(latest.accepted){
    outcome='Offer accepted.';tone='good';
    detail='Agreed: '+total+' in total for '+block+' ('+unit+'). The terms are locked. No payment has moved yet. Next: settle below.';
  }else if(latest.declined){
    tone='stop';
    outcome=owner?'You declined this offer.':cap(other)+' declined your '+verb+'.';
    detail=(offer?'It was '+total+' for '+block+'. ':'')+'No funds moved. '+(owner?'The '+other+' can send a new one while the room is open.':'You can send a revised amount below.');
  }else if(latest.fresh){
    outcome=owner?(sells?'Buyer offers '+total+' for your '+block+'.':'Seller asks '+total+' for '+block+'.'):'Your '+verb+' of '+total+' is with the '+other+'.';
    detail=unit+'. '+(owner?'Accept to lock these terms, or decline. Neither moves funds.':'The '+other+' can accept or decline. No funds move at this stage. This page updates on its own.');
  }else if(offer){
    tone='stop';
    outcome=owner?'The last '+(sells?'offer':'ask')+' expired.':'Your '+verb+' expired without a decision.';
    detail='It was '+total+'. Nothing was agreed and no funds moved. '+(owner?'The '+other+' can send a new one.':'You can send a new amount below.');
  }else{
    outcome=owner?'Waiting for the '+other+'.':terms.ask?'The seller asks '+sol(terms.ask)+' for '+block+'.':'Name your total.';
    detail=owner?(terms.listed?'Your request is on the public offer board. This page updates on its own when a wallet takes it and names a total.':'Send the trader invitation to your '+other+'. This page updates on its own when a total arrives.'):(terms.ask?'That is '+unitLine(terms.ask,terms.units)+'. Send this total to take the price, or name another. The seller accepts or declines.':'The '+other+' is waiting for your total in SOL.');
  }
  byId('status').dataset.tone=tone;byId('outcome').textContent=outcome;byId('detail').textContent=detail;
  paintPath(owner,sells,other,verb);
  tick();
  const canBid=!owner&&!latest.accepted&&!latest.fresh;
  show('offer',canBid&&!draft);show('review',canBid&&!!draft);
  const canTake=canBid&&!draft&&!owner&&!sells&&!!terms.ask;
  show('takeBox',canTake);
  if(canTake)byId('takeAsk').textContent='Take this price: pay '+sol(terms.ask)+' for '+block;
  byId('takeAsk').disabled=!wallet;
  byId('ask').textContent=canTake?'Or name another total for all '+block:sells?'How much SOL do you ask for all '+block+'?':'How much SOL do you offer for all '+block+'?';
  // A buyer who took the price in this tab continues into setup as soon as the seller accepts.
  if(latest.accepted&&armed&&!session&&!busy){armed=false;setTimeout(()=>{if(!session)byId('advance').click();},400);}
  byId('bidLabel').textContent=sells?'Your total ask in SOL':'Your total offer in SOL';
  byId('reviewButton').textContent=sells?'Review ask':'Review offer';
  byId('send').textContent=sells?'Sign and send ask':'Sign and send offer';
  const deciding=owner&&latest.fresh&&!latest.accepted;
  show('decision',deciding);show('decisionHint',deciding);
  byId('accept').textContent=sells?'Accept offer and set up my payment':'Accept ask and set up my payment';
  show('inviteBox',owner&&!!inviteToken&&!latest.accepted);
  show('settlement',!!latest.accepted&&!(cancelled()&&did('returned')&&!session));
  if(latest.accepted){
    const pay=sol(offer.lamports).replace(' SOL',' '+NET.sol);
    byId('delivery').textContent=cancelled()?'':'You send '+(sells?block:pay)+' and receive '+(sells?pay:block)+'.';
    paintStop();
    showReceipt();
  }
  paintWallet();
}
function tick(){
  if(closed){byId('deadline').textContent='';return;}
  const left=latest&&latest.fresh&&!latest.accepted&&latest.deadline?Date.parse(latest.deadline)-serviceNow():0;
  if(left>0){const s=Math.ceil(left/1000);byId('deadline').textContent='Open for '+Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+' more, until '+new Date(Date.parse(latest.deadline)-skew).toLocaleTimeString()+'.';}
  else{byId('deadline').textContent='';if(latest?.fresh&&!latest.accepted&&!busy)perform(refresh);}
}
byId('bid').oninput=()=>{
  const typed=byId('bid').value.trim(),amount=A.parse(typed,'SOL');
  byId('bidError').textContent=typed&&amount.error?amount.error:'';
  byId('unit').textContent=amount.units?'You typed a total of '+sol(amount.units)+'. '+unitLine(amount.units,terms.units)+'.':'';
  paintFunding();
};
byId('offer').onsubmit=e=>{e.preventDefault();
  const amount=A.parse(byId('bid').value,'SOL');
  if(amount.error){byId('bidError').textContent=amount.error;byId('bid').focus();return;}
  const sells=selling(),block=tech(terms.units);
  draft=amount.units;
  byId('reviewText').textContent=sells?'You ask exactly '+sol(draft)+' in total for your '+block+'.':'You offer exactly '+sol(draft)+' in total for all '+block+'.';
  rows('reviewRows',[[sells?'You would send':'You would receive',block],[sells?'You would receive':'You would pay',sol(draft)+' in total'],['That is',unitLine(draft,terms.units)],['Mint',code(mintOf(coin))]]);
  byId('error').textContent='';paint();byId('send').focus();
};
byId('edit').onclick=()=>{draft=null;paint();byId('bid').focus();};
byId('send').onclick=()=>perform(async()=>{
  needWallet();
  if(!draft)throw Error('Enter your total first.');
  withinCap(draft);
  const sealed=await encrypt('quote',A.writeQuote(draft));
  try{await api('quote',{quote:sealed,...await walletProof('quote',sealed)});}
  finally{await refresh().catch(()=>{});}
  byId('bid').value='';byId('unit').textContent='';
});
const decide=action=>()=>perform(async()=>{
  needWallet();
  if(action==='accept'&&offer)withinCap(offer.lamports);
  const seen={quote:latest.quote,revision:latest.revision};
  try{await api(action,{...seen,...await walletProof(action,seen.quote)});}
  finally{await refresh().catch(()=>{});}
});
// Accepting leads straight into this side's payment setup, so the owner does not hunt for the next button.
byId('accept').onclick=async()=>{await decide('accept')();if(latest?.accepted&&!session)byId('advance').click();};
byId('takeAsk').onclick=()=>{if(!terms?.ask)return;draft=terms.ask;armed=true;byId('send').click();};
byId('decline').onclick=decide('decline');
async function copy(text,note,message){
  await navigator.clipboard.writeText(text);
  byId(note).textContent=message;setTimeout(()=>{byId(note).textContent='';},6000);
}
byId('invite').onclick=()=>perform(()=>copy(location.origin+location.pathname+'#'+[id,inviteToken,rawKey].join('.'),'copied','Trader invitation copied. It lets one wallet answer this room.'));
// On the owner's page this copies the trader invitation, never the owner link.
byId('copyHere').onclick=()=>perform(()=>copy(inviteToken?location.origin+location.pathname+'#'+[id,inviteToken,rawKey].join('.'):location.href,'copiedHere',inviteToken?'Trader invitation copied, not your owner link.':'Link copied.'));
byId('recheck').onclick=()=>perform(async()=>{await readPublic();await readPrivate();});
byId('disconnect').onclick=()=>perform(async()=>{
  const old=wallet;wallet=null;window.opalWallet=null;try{sessionStorage.removeItem('opal-wallet');}catch{}
  Object.assign(held,{sol:null,tech:null,coins:null,privateSol:null,privateTech:null,error:''});
  await old?.provider.disconnect?.().catch(()=>{});paintChoices();paintWallet();
});

const offerId=new URLSearchParams(location.search).get('offer');
if(!location.hash && /^[a-f0-9]{32}$/.test(offerId||'')){
 id=offerId;token=hex(random(32));show('create',false);show('claimOffer',true);
 byId('heading').textContent='Take a public offer.';
 // Show the request from the taker's side before any signature.
 api('offers').then(({offers})=>{
   const found=offers.find(o=>o.room===offerId);
   if(found)useCoin(COINS.find(c=>c.id===found.coin&&!c.legacy)||COINS[0]);
   const qty=found&&A.parse(found.qty,'TECH');
   if(!found||qty.error){byId('heading').textContent='This offer is no longer open.';byId('lead').textContent='Another wallet took it, or the room closed after 24 hours. No funds moved. Open your own room or pick another offer.';show('claimOffer',false);show('claimButton',false);show('createHint',false);claimGone=true;return;}
   const buys=found.side==='Sell';
   byId('heading').textContent='You would '+(buys?'buy ':'sell ')+tech(qty.units)+'.';
   byId('lead').textContent='This is a public request on Solana '+NET.short+'. The '+(buys?'seller':'buyer')+' waits for one total in SOL for the whole block. Taking it gives your wallet the only seat in this room. It moves no funds. Send your total within ten minutes, or the request opens to other wallets again.';
 }).catch(()=>{});
 byId('claimButton').onclick=()=>perform(async()=>{
   needWallet();
   const result=await api('claim',await walletProof('claim',await digest(token)));
   // Leaving ?offer= behind is a full navigation, so the room loads by itself.
   location.replace(location.pathname+'#'+[id,token,result.key].join('.'));
 });
}
if(location.hash){
  show('create',false);
  [id,token,rawKey,inviteToken]=location.hash.slice(1).split('.');
  perform(async()=>{
    if(!/^[a-f0-9]{32}$/.test(id||'')||!/^[a-f0-9]{64}$/.test(token||'')||!rawKey)throw Error('This link is incomplete. Ask for the invitation again and open the whole link, including everything after the # sign.');
    key=await keyFor(rawKey);await refresh();
  });
  setInterval(()=>{if(!closed&&!document.hidden&&latest&&!latest.accepted&&key&&!busy)refresh().catch(sayClosed);},3000);
  setInterval(()=>{if(latest)tick();},1000);
}
addEventListener('hashchange',()=>location.reload());

// ---- Settlement ---------------------------------------------------------------------------
const STAGES=['setup','buyer','seller','submitted','finalized'];
// The whole route from the first total to the final swap, with the step this room is on. Both sides see it,
// so whoever sends a total knows what follows before the other side answers.
const baseTitle=document.title;
let settleAt=0,pathArgs=null;  // how far settlement got, as far as this tab has read it
let swapStage='';  // what the connected settlement session says; empty before a wallet is connected
// One side ended the accepted swap. The session reads that from the room itself. Before a wallet is
// connected the room service says it, so nobody starts paying into a cancelled swap.
const cancelled=()=>swapStage?swapStage==='cancelled':!!latest?.cancelled&&settleAt<5;
// What this browser took out of the room already: the deposit of a cancelled swap ('returned') or what
// a swap brought ('withdrawn'). Nothing is left to do then, and the page says so.
const did=what=>{try{return !!localStorage.getItem('opal-'+what+':'+id);}catch{return false;}};
const noted=(what,said)=>{if(said.startsWith('Withdrawal confirmed'))try{localStorage.setItem('opal-'+what+':'+id,'1');}catch{}};
function paintStop(){
  const over=cancelled(),back=over&&did('returned');
  show('stop',back?!!byId('cancelStatus').textContent:over||!!session&&!!swapStage&&!['submitted','finalized'].includes(swapStage));
  byId('stopTitle').textContent=back?'Your deposit is back':over?'Take my deposit back':'Stop this swap';
  show('cancelSwap',!back);show('stopHint',!back);
  byId('cancelSwap').textContent=over?'Take my deposit back':'Cancel and take my deposit back';
  byId('stopHint').textContent=(over?'What you deposited stays in your private balance until you take it back or use it in another room. This':'Ends the swap for both sides. You can do this until you sign the swap, and again if the time to sign passes. It also')
    +' sends your private balance back to your public wallet, after you confirm the amount. That transfer is visible on-chain.';
  if(!over)return;
  byId('stop').open=true;
  // Nothing on the way to a swap applies any more, and neither does the last thing a step reported.
  for(const name of ['advance','advanceHint','manual','pathBox','mintTip','stages','keepOpen','swapStatus'])show(name,false);
}
function paintPath(owner,sells,other,verb){
  const namer=owner?'The '+other:'You',decider=owner?'You':'The '+other;
  const at=latest.accepted?Math.max(2,settleAt):latest.fresh?1:0;pathArgs=[owner,sells,other,verb];
  const steps=[
    [namer+(owner?' names':' name')+' one total in SOL','A signed message. It moves no funds.'],
    [decider+(owner?' accept or decline':' accepts or declines'),'Accepting locks the terms. It is still not a payment.'],
    ['Each side funds its own private balance','Below on this page: connect, register once, then deposit '+(sells?'the '+coin.symbol+' you sell':'the SOL you pay')+'. The deposit is public on Solscan.'],
    ['Both wallets sign the same swap','The buyer signs first, then the seller within about 30 seconds. Both payments move together or not at all.'],
    ['Finalized','Both sides see the same signature and their own private balance.']];
  const list=byId('path');list.replaceChildren(...steps.map(([title,note],i)=>{
    const li=document.createElement('li'),b=document.createElement('b'),span=document.createElement('span');
    b.textContent=title;span.textContent=note;li.append(b,span);
    li.toggleAttribute('data-done',i<at);li.toggleAttribute('data-on',i===at);if(i===at)li.setAttribute('aria-current','step');
    return li;}));
  byId('pathLead').textContent=settleAt===5?'This room is complete. Nothing is left to do.':latest.accepted?'Where this room stands. Steps 3 to 5 happen under “Settle on '+NET.short+'”.'
    :!owner&&latest.fresh?'Your '+verb+' is sent. This is what follows.':'What happens in this room, in order.';
  show('pathBox',!cancelled());
}
function paintStage(stage){
  const before=cancelled();swapStage=stage;
  settleAt=stage==='finalized'?5:['buyer','seller','submitted','signed'].includes(stage)?3:2;if(pathArgs)paintPath(...pathArgs);
  const at=STAGES.indexOf(stage==='prepare'?'setup':stage==='signed'?'submitted':stage);
  // Signed by both and not sent yet: the signatures are done, and nothing is shown as submitted.
  byId('stages').querySelectorAll('li').forEach((li,i)=>{li.toggleAttribute('data-done',at>i||stage==='finalized');li.toggleAttribute('data-on',at===i&&!['signed','finalized'].includes(stage));});
  if(cancelled()!==before)paint();else paintStop();
}
const receiptKey=()=>'opal-receipt:'+id;
function showReceipt(signature){
  try{if(signature)localStorage.setItem(receiptKey(),signature);else signature=localStorage.getItem(receiptKey());}catch{}
  if(!signature||!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(signature))return;
  const sells=selling(),block=tech(terms.units),pay=sol(offer.lamports);
  byId('receiptMine').textContent='You received '+(sells?pay:block)+' in your private balance and sent '+(sells?block:pay)+'.';
  const mine=sells?held.privateSol:held.privateTech;
  rows('receiptRows',[['Swap signature',link('https://solscan.io/tx/'+signature+NET.cluster,signature),'The same signature for both sides. Opens Solscan on '+NET.short+'.'],
    ['Your private balance',updating?'Updating…':mine===null?'Not checked yet':(sells?sol(held.privateSol):tech(held.privateTech)),mine===null&&!updating?'Connect your settlement wallet to read it. Only you can see it.':'Visible only to you.']]);
  const out=did('withdrawn');show('withdraw',!out);show('withdrawTip',!out);
  byId('receiptNote').textContent=out?'This swap is final, and what you received is in your public wallet.':'This swap is final. While your private balance is updating, the privacy service is catching up. Do not pay or deposit again. Withdraw before this room closes on '+new Date(latest.expires).toLocaleString()+'. After that you need another accepted room to withdraw.';
  show('receipt',true);show('advance',false);show('advanceHint',false);paintStage('finalized');
}
byId('networkCheck').onclick = () => perform(async () => {
  const button = byId('networkCheck');
  button.disabled = true;
  try {
    const {network,indexer,prover} = await api('settlement_network');
    const messages = {
      unconfigured: 'Helius '+NET.short+' access has not been configured.',
      unverified: 'The service could not verify the '+NET.short+' connection and shielded pool.',
      pool_verified: NET.short+' pool verified. Privacy indexer: ' + indexer + '. Prover attestation endpoint: ' + prover + '. No funds moved.'
    };
    byId('networkResult').textContent = messages[network] || messages.unverified;
  } finally {
    button.disabled = false;
  }
});

// The guided button: one click per decision. It connects, then runs every step that is open for
// this wallet until it has to wait for the other side. The single steps stay available below it.
let guide=null,guided=false;
byId('advance').onclick=async()=>{
  guided=true;
  await perform(async()=>{if(!session)await bind();await guide.run();});
  guide?.after();
};
byId('bindWallet').onclick = () => perform(bind);
// After the swap: move what was received from the private balance to the public wallet.
byId('withdraw').onclick=async()=>{
  const note=byId('withdrawStatus');
  await perform(async()=>{
    if(!session)await bind();
    note.textContent='Reading your private balance. Right after a swap this can take up to a minute. Then confirm the amount on this page and approve one transaction in your wallet.';
    try{note.textContent=await session.withdraw();}catch(error){note.textContent='';throw error;}
    noted('withdrawn',note.textContent);balanceChanged();showReceipt();
  });
  readPublic();readPrivate().then(()=>showReceipt());
};
// Before the swap is sent, either side can end it. After that each side takes its own deposit back here.
byId('cancelSwap').onclick=async()=>{
  const note=byId('cancelStatus');
  await perform(async()=>{
    if(!session)await bind();
    note.textContent='Reading your private balance. Confirm the amount on this page, then approve the withdrawal in your wallet.';
    try{note.textContent=await session.cancel();}catch(error){note.textContent='';throw error;}
    noted('returned',note.textContent);paint();
  });
  guide?.after();
};
async function bind() {
  const status = byId('boundWallet');
  status.textContent = '';
  if (!latest?.accepted || !latest.ownWallet) throw Error('A wallet-signed accepted offer is required.');
  if (!wallet) throw Error('Connect your wallet in the wallet section first.');
  const provider = wallet.provider;
  if (!provider.publicKey) await provider.connect();
  const pub = provider.publicKey;
  if (!pub || hex(pub.toBytes()) !== latest.ownWallet) throw Error('This is not the wallet that signed your side of the offer. Switch back to that wallet. Nothing was signed.');
  status.textContent = 'Connected to the wallet that signed this side · ' + pub.toString();
  const module=await import('/devnet-room.mjs');
  async function exchange(action,extra={}) {
    const response=await fetch('/api/rooms?flow=swap',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({id,action,...extra})});
    const result=await response.json();if(!response.ok)throw refusal(response,result,'Swap unavailable');return result;
  }
  const role=latest.role;
  const pendingParts=new Map();
  const stored=async phase=>(await exchange('swap_read')).parts.find(p=>p.role===role&&p.phase===phase)?.payload;
  // The session gets the exact agreed amounts: the quantity and the accepted total in lamports.
  session=await module.connectRoom({roomId:id,roomCredential:token,now:serviceNow,progress:(msg,stage,signature)=>{
    byId('swapStatus').textContent=msg;
    // Sending the swap and waiting until it is final is one long step, and no check runs meanwhile.
    if(stage){setWindow(stage);paintStage(stage);show('advance',false);byId('swapNext').textContent='';}
    if(stage==='finalized'){balanceChanged();showReceipt(signature);paintWallet();}
  },provider,role,ownerSells:terms.side==='Sell',network:NET.name,decimals:A.ASSETS.TECH.decimals,mint:mintOf(coin),symbol:nameOf(coin),quantity:A.format(terms.units,'TECH'),payment:A.format(offer.lamports,'SOL'),wallets:()=>Array.from(standardWallets),// Asked in the page, not with a browser dialog: a dialog blocks the wallet and cannot be read by assistive tools reliably.
    confirm:(text,label,keep)=>new Promise(resolve=>{
      const yes=byId('depositYes'),no=byId('depositNo');yes.textContent=label||'Deposit now';no.textContent=keep||'Cancel';
      const done=answer=>{show('depositConfirm',false);yes.onclick=no.onclick=null;resolve(answer);};
      byId('depositConfirmText').textContent=text;show('depositConfirm',true);
      yes.onclick=()=>done(true);no.onclick=()=>done(false);yes.focus();
    }),
    history:async ids=>(await api('settlement_status',{signatures:ids.join(',')})).value,
    async read(){const state=await exchange('swap_read');for(const p of state.parts)p.value=await decrypt('swap/'+p.role+'/'+p.phase,p.payload);return state;},
    // Each role stores one value per phase. The room's copy wins, also after a reload or when
    // another tab of this wallet stored it first. Returns the value the room holds. `unread` skips
    // the look before the write for a caller that has just read the room. If the room got another
    // value since, it refuses this one, and the value it holds is read below.
    async publish(phase,value,unread){
      const label='swap/'+role+'/'+phase;
      let part=pendingParts.get(phase);
      if(!part){
        const payload=unread?null:await stored(phase);
        part=payload?{value:await decrypt(label,payload),payload}:{value,payload:await encrypt(label,value)};
        pendingParts.set(phase,part);
        if(payload)return part.value;
      }
      const result=await fetch('/api/rooms?flow=swap',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({id,action:'swap_publish',phase,payload:part.payload})});
      if(result.status===409){
        const payload=await stored(phase);
        if(!payload)throw Error((await result.json()).error||'Swap unavailable');
        part={value:await decrypt(label,payload),payload};pendingParts.set(phase,part);
      }else if(result.status===400&&phase.includes('/'))throw Error('This room service cannot store a re-signed swap yet. Open a new room to trade.');
      else if(!result.ok)throw refusal(result,await result.json(),'Swap unavailable');
      return part.value;
    }
  });
  const steps=['register','deposit','prepare','authorize','settle'];
  // Shows the one step that is valid now, from the room and Devnet rather than from this tab.
  let watching=true;
  async function showNext(own){
    const now=await session.next(),{step,text,done,stage,signature}=now;
    if(busy&&!own)return;
    paintAdvance({step,done,stage});
    setWindow(stage,now.secondsLeft);
    for(const name of steps)byId(name).disabled=step==='setup'?['authorize','settle'].includes(name):name!==step;
    byId('swapNext').textContent=text;
    // A tab in the background cannot open a wallet prompt on its own, so the tab title asks for attention.
    document.title=(step==='authorize'&&!done?'Sign now · ':'')+baseTitle;
    if(stage)paintStage(stage);
    if(done&&signature){if(!balanceRead)balanceChanged();showReceipt(signature);if(!balanceRead){balanceRead=true;
      // The privacy indexer can lag a few seconds behind the final swap, so the balance is read again.
      for(const wait of [0,8000,20000,40000])setTimeout(()=>{if(session)readPrivate().then(()=>showReceipt());},wait);}}
    byId('steps').dataset.shown=1+Number(byId('steps').dataset.shown||0);
    if(done||stage==='cancelled')watching=false;
    else if(guided&&!own)auto(now);
  }
  // A signed draft settles within a fixed number of blocks. The session says how many seconds that
  // still is at every check, and the page counts down in between.
  let closes=0,windowFor='';
  function setWindow(stage,secondsLeft){
    const next=secondsLeft===undefined?0:Date.now()+secondsLeft*1000;
    if(!next||Math.abs(next-closes)>2000)closes=next; // Small corrections would make the number jump.
    windowFor=stage==='signed'?'to submit the swap':session.isSeller?'for you to sign':'for the seller to sign';
    paintWindow();
  }
  function paintWindow(){
    const left=Math.ceil((closes-Date.now())/1000);
    byId('signingWindow').textContent=left>0?'About '+left+' seconds left '+windowFor+'.':'The time to sign has passed. Nothing moved. The buyer can sign again in a moment.';
    show('signingWindow',!!closes);
  }
  const countdown=setInterval(()=>{if(closes)paintWindow();},1000);
  let balanceRead=false,funded=false,bothSigned=0,askedFor='',retried=0,buyerAsked=false;
  const say=text=>{byId('swapStatus').textContent=text;};
  function paintAdvance({step,done,stage}){
    const label=done?'':step==='setup'?'Set up my payment':step==='authorize'?(session.isSeller?'Sign and submit shared swap':'Sign shared swap')
      :step==='settle'?(stage==='signed'?'Submit the swap':'Show my private balance'):'';
    const button=byId('advance');show('advance',!done&&!['rejected','cancelled'].includes(stage));button.disabled=!label;button.textContent=label||'Waiting for the other wallet';
  }
  // Runs what is open now. Wallet approvals still appear one by one in the wallet. `known` is the
  // state of a check that was just made, so a signature with a deadline does not wait for a second one.
  async function run(known){
    for(let turn=0;turn<4;turn++){
      const now=turn===0&&known||await session.next();paintAdvance(now);
      if(now.done||!now.step)return;
      if(now.step==='setup'){
        say('Checking your registration on '+NET.short+'…');say(await session.register());
        say('Checking your private balance…');say(await session.deposit());
        funded=true;say('Verifying and preparing your payment. This can take about 20 seconds…');
        try{say(await session.prepare());}
        catch(error){if(!/^Waiting for the other wallet/.test(error.message))throw error;say(error.message+' This page continues on its own.');return;}
        continue;
      }
      if(now.step==='authorize')askedFor=now.draft;
      say(await session[now.step]());
      // The seller signs last and the signatures run out soon, so the same approval also submits.
      if(now.step==='authorize'&&session.isSeller){say('Swap signed by both wallets. Submitting to '+NET.short+'…');say(await session.settle());}
      return;
    }
  }
  const after=()=>{showNext(true).catch(()=>{});readPublic();readPrivate().then(()=>{if(!byId('receipt').hidden)showReceipt();});};
  const quietly=known=>perform(()=>run(known)).then(after);
  // Steps that need no decision from this person continue without a click, once they chose the guided way.
  function auto(state){
    const {step,stage,draft,secondsLeft}=state,now=Date.now();
    bothSigned=stage==='signed'?bothSigned+1:0;
    // Payment funded, the other wallet was not registered yet: try again every ten seconds.
    if(step==='setup'&&funded&&now-retried>10000){retried=now;quietly();}
    // Both signed and nobody submitted yet: either side may send it.
    else if(step==='settle'&&bothSigned>=2&&now-retried>10000){retried=now;quietly();}
    // Both payments are ready: the buyer who chose the guided way is asked to sign once, without another click.
    else if(step==='authorize'&&!session.isSeller&&stage==='buyer'&&!buyerAsked&&!document.hidden){buyerAsked=true;quietly(state);}
    // The buyer signed: the seller's wallet is asked right away, once per draft, while there is time to approve.
    // Reading and approving takes a person some seconds, and sending the swap takes a few more.
    else if(step==='authorize'&&session.isSeller&&!document.hidden&&draft!==askedFor&&secondsLeft>=12)quietly(state);
  }
  guide={run,after};show('advanceHint',false);
  show('steps',true);byId('bindWallet').disabled=true;
  if(session.isSeller)byId('authorize').textContent='Sign and submit shared swap';
  for(const name of steps)byId(name).onclick=async()=>{
    await perform(async()=>{
      byId('swapStatus').textContent=await session[name]();
      // The seller signs last and the signatures run out soon, so the same approval also submits.
      if(name==='authorize'&&session.isSeller){byId('swapStatus').textContent='Swap signed by both wallets. Submitting to '+NET.short+'…';byId('swapStatus').textContent=await session.settle();}
    });
    showNext(true).catch(()=>{});
    readPublic();readPrivate().then(()=>{if(!byId('receipt').hidden)showReceipt();});
  };
  // A failed first read must not stop the periodic check below.
  await showNext(true).catch(()=>{byId('swapNext').textContent='Reading the settlement state from '+NET.short+' again. This can take a few seconds.';});
  readPrivate().then(()=>{if(!byId('receipt').hidden)showReceipt();});
  // Also runs in a background tab: the other wallet's signature is only valid for about 30 seconds.
  // Timers of a background tab can drop to one per minute, which is longer than a signature lives.
  // A worker's timer is not slowed that way, so it sets the pace; the page timer is the fallback.
  let checking=false,checked=0;
  const check=()=>{if(!watching||closed||busy||checking||Date.now()-checked<2500)return;checking=true;checked=Date.now();showNext().catch(sayClosed).finally(()=>{checking=false;});};
  let ticker=null;try{ticker=new Worker('/tick.js');ticker.onmessage=check;ticker.onerror=()=>{ticker=null;};}catch{}
  const watch=setInterval(check,5000);
  const clear=()=>{clearInterval(watch);clearInterval(countdown);ticker?.terminate();document.title=baseTitle;session.disconnect();session=null;swapStage='';guide=null;status.textContent='';show('steps',false);byId('bindWallet').disabled=false;for(const name of steps)byId(name).disabled=true;byId('advance').disabled=false;byId('advance').textContent='Connect and set up my payment';};
  // Wallets also emit these events while they show a prompt. The session ends only when the
  // wallet really left or switched to another account.
  const bound=pub.toString();
  // Keep the prepared session when the wallet shows another account. Every signature still checks the bound account, so nothing can be signed from the other one.
  const boundText=status.textContent;
  const left=()=>{if(!session||ended)return;status.textContent=provider.publicKey?.toString()===bound?boundText:'Your wallet now shows another account. Switch back to '+bound.slice(0,4)+'…'+bound.slice(-4)+' to continue here. Nothing is signed from the other account.';};
  let ended=false;
  function recheck(){setTimeout(left,600);}
  provider.on?.('accountChanged',recheck);
  provider.on?.('disconnect',recheck);
}

const standardWallets=new Set();
const registry=Object.freeze({register(...wallets){wallets.forEach(w=>standardWallets.add(w));return ()=>wallets.forEach(w=>standardWallets.delete(w));}});
window.addEventListener('wallet-standard:register-wallet',e=>e.detail(registry));
window.dispatchEvent(new CustomEvent('wallet-standard:app-ready',{detail:registry}));

// ---- Start --------------------------------------------------------------------------------
const menuButton=document.querySelector('.menu-btn');
menuButton.onclick=()=>{const open=byId('bar').classList.toggle('open');menuButton.setAttribute('aria-expanded',open);};
async function restoreWallet(){
  paintChoices();
  if(wallet)return;
  let remembered=null;try{remembered=sessionStorage.getItem('opal-wallet');}catch{}
  for(const [name,provider] of providers()){
    if(provider.publicKey)return connect(name,provider,true).catch(()=>{});
    if(name===remembered)return connect(name,provider,true).catch(()=>{});
  }
}
if(NET.test)byId('faucet').append('Devnet SOL is free: ',link('https://faucet.solana.com','faucet.solana.com'),' sends it to your address.');
useCoin(coin);paintWallet();restoreWallet();loadReference();setInterval(loadReference,30000);
// Wallet extensions may inject after the page script runs.
addEventListener('load',()=>{restoreWallet();setTimeout(restoreWallet,800);});
