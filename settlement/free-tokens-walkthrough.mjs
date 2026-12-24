// Takes free test tokens in the quote room as a visitor would, with the disposable Devnet wallet
// `buyer`. The coin has to be one that this wallet does not hold yet.
// Usage: node free-tokens-walkthrough.mjs <coin id, see COINS in public/room.js>
import {closeBrowser,openBrowser,openWallet,origin,text} from './browser-resume-harness.mjs';
const coin=process.argv[2];if(!coin)throw Error('Name a coin, for example bopzop');
const browser=await openBrowser(),buyer=await openWallet(browser,'buyer'),{page,stats}=buyer;
try{
 await page.goto(origin+'/desk.html');
 await page.locator('#coins input[value="'+coin+'"]').check({timeout:30000});
 await page.locator('#takeTokens').click({timeout:30000});
 await page.waitForFunction(()=>document.getElementById('error').textContent||document.getElementById('freeTokens').hidden,null,{timeout:90000});
 const error=await text(buyer,'error'),holding=await text(buyer,'holding');
 console.log(error?'ERROR '+error:holding,'· own transactions',stats.ownSignatures);
 if(error||!holding.startsWith('This wallet holds 1,000 '))throw Error('The tokens did not arrive');
 console.log('TOKENS ARRIVED');
}catch(error){console.log('NOT FINISHED ·',error.message);process.exitCode=1;}
await closeBrowser(browser);
