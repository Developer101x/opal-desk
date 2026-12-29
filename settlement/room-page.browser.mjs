// The room page in a real browser: two wallets go from an offer to agreed terms, against the local
// room service. This covers what the unit tests cannot see: the page scripts, the encryption between
// two browsers, the Content-Security-Policy and a phone-sized screen.
//
//   DATABASE_URL=postgresql://... python3 settlement/local-rooms-api.py &
//   cd settlement && npm install --no-save playwright-core@1.63.0 && npm run test:page
//
// Nothing here reaches the network. Devnet balances and the reference price are fixed answers, and a
// stand-in replaces the settlement bundle: it keeps what the page hands over, and the test sets what
// it reports. A real swap still needs the two-wallet Devnet run (docs/development.md).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { serveSite } from './local-site.mjs';
import { installTestWallet } from './test-wallet.mjs';

const { chromium } = await import(process.env.OPAL_PLAYWRIGHT || 'playwright-core');
const rooms = process.env.OPAL_LOCAL_ROOMS || 'http://127.0.0.1:8787';
const TECH = 'B3aYsuScvVrbCxSDBY1jzPpCmmDkKBco5Wjm8GAZ2esk';
const PHONE = { width: 390, height: 844 }, DESKTOP = { width: 1280, height: 900 };

const standIn = `
export async function connectRoom(ctx) {
  const { role, ownerSells, network, decimals, mint, symbol, quantity, payment } = ctx;
  const stand = window.standIn = { ctx, ran: [], log: [], next: { stage: 'setup', step: 'setup', text: '' },
    handed: { role, ownerSells, network, decimals, mint, symbol, quantity, payment } };
  const step = (name, next) => async () => {
    stand.ran.push(name);
    stand.log.push(name);
    if (stand.declined === name) throw Error('The wallet declined.');
    if (stand.during?.[name]) await stand.during[name](ctx);
    if (next) stand.next = next;
    return name + ' ran';
  };
  return { isSeller: (role === 'owner') === ownerSells, disconnect() {},
    // A draft given 30 seconds has 27 left at a check three seconds later.
    // Every check reads the room first, as the real session does.
    next: async () => { await ctx.read(); const { until, ...next } = stand.next; stand.log.push('check ' + next.draft); return until ? { ...next, secondsLeft: Math.max(0, Math.round((until - Date.now()) / 1000)) } : next; },
    amounts: async () => { await stand.amounts; return { tech: 0n, sol: 0n, registered: true }; }, register: step('register'), deposit: step('deposit'),
    prepare: step('prepare', { stage: 'prepare', text: 'Your payment is prepared.' }),
    authorize: step('authorize', { stage: 'signed', text: 'Signed.' }), settle: step('settle'),
    withdraw: async () => { await step('withdraw')(); return 'Withdrawal confirmed · ' + '4'.repeat(88); },
    async cancel() {
      const over = (await ctx.read()).parts.some(part => part.phase === 'cancel');
      if (!await ctx.confirm(over ? 'Withdraw?' : 'Cancel?', over ? 'Withdraw now' : 'Cancel and withdraw', over ? undefined : 'Keep the swap')) throw Error('Nothing was cancelled.');
      if (!over) await ctx.publish('cancel', 'cancelled');
      await step('cancel', { stage: 'cancelled', text: (over ? 'The other wallet' : 'You') + ' cancelled this swap.' })();
      return 'Withdrawal confirmed · ' + '4'.repeat(88);
    } };
}`;

const standInTokens = `
export async function takeTestTokens({ wallets, ...asked }) {
  (window.tokensAsked ??= []).push({ ...asked, units: String(asked.units), wallets: wallets().length });
  if (window.declineTokens) throw Error('User rejected the request.');
}`;

let site, browser;
before(async () => {
  await fetch(rooms).catch(() => { throw Error('Start settlement/local-rooms-api.py with a throwaway DATABASE_URL first (' + rooms + ').'); });
  site = await serveSite({ rooms, files: { '/devnet-room.mjs': standIn + standInTokens } });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => { await browser?.close(); await site?.close(); });

// One person: a browser of their own with one wallet. What the page sends and what goes wrong is kept.
// `clock` is how many minutes the clock of the device is ahead.
async function person(t, name, { viewport = DESKTOP, sol = 2_000_000_000, tech = 5_000_000_000, clock = 0 } = {}) {
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(15_000);
  const who = { name, context, tech, sent: [], asked: [], trouble: [] };
  t.after(async () => {
    await context.close();
    assert.deepEqual(who.trouble, [], 'nothing went wrong in the browser of the ' + name);
  });
  await context.exposeFunction('walletAsked', message => { who.asked.push(message); });
  await context.addInitScript(installTestWallet);
  await context.addInitScript(ahead => { const now = Date.now; Date.now = () => now() + ahead; }, clock * 60_000);
  await context.addInitScript(() => {
    addEventListener('securitypolicyviolation', e => console.error('CSP blocked ' + e.blockedURI + ' (' + e.violatedDirective + ')'));
    // The tests run side by side and would share one real clipboard.
    navigator.clipboard.writeText = async text => { window.copiedText = text; };
  });
  await context.route(url => url.origin !== site.origin, async route => {
    const request = route.request(), { method } = request.postDataJSON() || {};
    const value = { getBalance: sol, getTokenAccountsByOwner: [{ account: { data: { parsed: { info: { mint: TECH, tokenAmount: { amount: String(who.tech), decimals: 6 } } } } } }] }[method];
    if (request.url() === 'https://api.devnet.solana.com/' && value !== undefined) return route.fulfill({ json: { jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value } } });
    who.trouble.push('Unexpected request to ' + request.url());
    return route.abort();
  });
  await context.route(site.origin + '/api/rooms', route => route.request().postDataJSON()?.action === 'reference_price'
    ? route.fulfill({ json: { price: '0.000035', dex: 'test pool', liquidityUsd: 1, at: 1790000000, mint: 'test', source: 'a fixed answer' } }) : route.continue());
  const page = who.page = await context.newPage();
  page.on('pageerror', error => who.trouble.push('Page error: ' + error.message));
  page.on('console', message => { if (message.type() === 'error') who.trouble.push('Console: ' + message.text()); });
  // As it leaves the browser: the part of an address after # stays inside.
  context.on('request', request => who.sent.push({ address: request.url().split('#')[0], headers: JSON.stringify(request.headers()), body: request.postData() || '' }));
  return who;
}

// Waits until the person can read these words there. No step may make the page wider than the screen
// or squeeze a row's label until a word breaks.
async function sees(who, id, words) {
  const read = () => who.page.locator('#' + id).innerText();
  for (const end = Date.now() + 15_000; !(await read()).includes(words);) {
    if (Date.now() > end) assert.fail(who.name + ': #' + id + ' says "' + await read() + '", not "' + words + '". Error line: "' + await who.page.locator('#error').textContent() + '"');
    await who.page.waitForTimeout(100);
  }
  const [content, screen] = await who.page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(content <= screen, who.name + ': the page is ' + content + ' px wide on a ' + screen + ' px screen at "' + words + '"');
  assert.deepEqual(await who.page.evaluate(() => [...document.querySelectorAll('.rows dt')].flatMap(({ firstChild: text }) =>
    [...text.data.matchAll(/\S+/g)].filter(word => {
      const range = document.createRange();
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      return new Set(Array.from(range.getClientRects(), box => box.top)).size > 1;
    }).map(String))), [], who.name + ': broken words at "' + words + '"');
}
const press = (who, id) => who.page.locator('#' + id).click();
const connect = who => who.page.locator('#walletChoices button', { hasText: 'Connect Phantom' }).click();

async function openRoom(seller, { qty, ask, visibility = 'private' }) {
  await seller.page.goto(site.origin + '/desk.html');
  await connect(seller);
  await sees(seller, 'holding', 'This wallet holds 5,000 Test-TECH v3 in public.');
  await seller.page.fill('#qty', qty);
  await seller.page.fill('#askTotal', ask);
  await seller.page.selectOption('#visibility', visibility);
  await press(seller, 'createButton');
  await sees(seller, 'heading', 'You are selling');
}
async function invitationFrom(seller) {
  await press(seller, 'invite');
  await sees(seller, 'copied', 'Trader invitation copied.');
  return seller.page.evaluate(() => window.copiedText);
}
// Seller and buyer in a room whose asking price was taken and accepted.
async function agreed(t, { qty = '1234.5', ask = '0.0345', clocks = [0, 0] } = {}) {
  const seller = await person(t, 'seller', { clock: clocks[0] }), buyer = await person(t, 'buyer', { viewport: PHONE, tech: 0, clock: clocks[1] });
  await openRoom(seller, { qty, ask });
  const invitation = await invitationFrom(seller);
  await buyer.page.goto(invitation);
  await connect(buyer);
  await press(buyer, 'takeAsk');
  await press(seller, 'accept');
  for (const who of [seller, buyer]) await who.page.waitForFunction(() => window.standIn?.ran.includes('prepare'));
  return { seller, buyer, invitation };
}
// What the stand-in reports as this wallet's next step, and the steps the page has run so far.
const report = (who, { secondsLeft, ...next }) => who.page.evaluate(([next, secondsLeft]) => {
  window.standIn.next = secondsLeft === undefined ? next : { ...next, until: Date.now() + secondsLeft * 1000 };
}, [next, secondsLeft]);
const ran = who => who.page.evaluate(() => window.standIn.ran.join(' '));
const stages = who => who.page.evaluate(() => Object.fromEntries(['done', 'on'].map(mark =>
  [mark, Array.from(document.querySelectorAll('#stages [data-' + mark + ']'), stage => stage.textContent)])));

describe('room page', { concurrency: 3 }, () => {
  test('an invited buyer names a total, is declined, and then takes the asking price', async t => {
    const seller = await person(t, 'seller'), buyer = await person(t, 'buyer', { viewport: PHONE, tech: 0 });
    await openRoom(seller, { qty: '1000', ask: '0.035' });
    await sees(seller, 'heading', 'You are selling 1,000 Test-TECH v3.');
    await sees(seller, 'outcome', 'Waiting for the buyer.');

    await buyer.page.goto(await invitationFrom(seller));
    await sees(buyer, 'heading', 'You are buying 1,000 Test-TECH v3.');
    await sees(buyer, 'outcome', 'The seller asks 0.035 SOL for 1,000 Test-TECH v3.');
    await connect(buyer);
    await buyer.page.fill('#bid', '0.03');
    await sees(buyer, 'unit', 'You typed a total of 0.03 SOL. 0.00003 SOL per TECH.');
    await press(buyer, 'reviewButton');
    await sees(buyer, 'reviewText', 'You offer exactly 0.03 SOL in total for all 1,000 Test-TECH v3.');
    await press(buyer, 'send');
    await sees(buyer, 'outcome', 'Your offer of 0.03 SOL is with the seller.');
    await sees(buyer, 'deadline', 'Open for ');

    await sees(seller, 'outcome', 'Buyer offers 0.03 SOL for your 1,000 Test-TECH v3.');
    await press(seller, 'decline');
    await sees(seller, 'outcome', 'You declined this offer.');
    await sees(buyer, 'outcome', 'Seller declined your offer.');
    await sees(buyer, 'detail', 'No funds moved.');

    await sees(buyer, 'takeAsk', 'Take this price: pay 0.035 SOL for 1,000 Test-TECH v3');
    await press(buyer, 'takeAsk');
    await sees(seller, 'outcome', 'Buyer offers 0.035 SOL for your 1,000 Test-TECH v3.');
    await press(seller, 'accept');
    await sees(seller, 'delivery', 'You send 1,000 Test-TECH v3 and receive 0.035 Test-SOL.');
    await sees(buyer, 'delivery', 'You send 0.035 Test-SOL and receive 1,000 Test-TECH v3.');
    // Both chose the guided way, so both sides go on into settlement with the terms they agreed on.
    const terms = { ownerSells: true, network: 'devnet', decimals: 6, mint: TECH, symbol: 'Test-TECH v3', quantity: '1000', payment: '0.035' };
    for (const [who, role] of [[seller, 'owner'], [buyer, 'guest']]) {
      await who.page.waitForFunction(() => window.standIn);
      assert.deepEqual(await who.page.evaluate(() => window.standIn.handed), { role, ...terms });
    }
    // A wallet only ever signed quote messages for this site.
    for (const who of [seller, buyer]) for (const message of who.asked)
      assert.ok(message.startsWith('Opal Desk | Devnet quote only | No transfer\n' + new URL(site.origin).host + '\n'), message);
    assert.deepEqual([seller, buyer].map(who => who.asked.map(message => message.split('\n')[3])), [['create', 'decline', 'accept'], ['quote', 'quote']]);
  });

  test('before a wallet is asked for the first time, its owner reads the coin, the mint, the amounts and the network', async t => {
    const seller = await person(t, 'seller'), buyer = await person(t, 'buyer', { viewport: PHONE, tech: 0 });
    const mint = who => who.page.locator('a:visible', { hasText: TECH }).getAttribute('href');
    await seller.page.goto(site.origin + '/desk.html');
    await connect(seller);
    await sees(seller, 'holding', 'This wallet holds 5,000 Test-TECH v3 in public.');
    assert.equal(await seller.page.locator('#intentRows').isVisible(), false, 'nothing to check in an empty form');
    await seller.page.fill('#qty', '1000');
    await seller.page.fill('#askTotal', '0.035');
    await sees(seller, 'intent', 'You offer 1,000 Test-TECH v3 for 0.035 SOL in total (0.000035 SOL per TECH).');
    for (const words of ['Test-TECH v3', 'It has no market value.', TECH, 'Check this address before you sign.', 'Solana Devnet, test assets only']) await sees(seller, 'intentRows', words);
    assert.equal(await mint(seller), 'https://solscan.io/token/' + TECH + '?cluster=devnet');
    const notices = () => seller.page.evaluate(() => ['privateNotice', 'publicNotice'].filter(id => !document.getElementById(id).hidden));
    await sees(seller, 'privateNotice', 'Only the person with your trader invitation can answer.');
    assert.deepEqual(await notices(), ['privateNotice']);
    await seller.page.selectOption('#visibility', 'public');
    await sees(seller, 'publicNotice', 'Anyone can see your side and quantity.');
    assert.deepEqual(await notices(), ['publicNotice']);
    await seller.page.selectOption('#visibility', 'private');
    assert.deepEqual(await notices(), ['privateNotice']);
    assert.deepEqual(seller.asked, []);
    await press(seller, 'createButton');
    await sees(seller, 'heading', 'You are selling 1,000 Test-TECH v3.');

    await buyer.page.goto(await invitationFrom(seller));
    await sees(buyer, 'heading', 'You are buying 1,000 Test-TECH v3.');
    await connect(buyer);
    for (const words of ['You buy TECH and pay SOL', '1,000 Test-TECH v3', 'The seller asks 0.035 SOL in total', TECH, 'Check this address before you sign.', 'Solana Devnet, test assets only']) await sees(buyer, 'facts', words);
    assert.equal(await mint(buyer), 'https://solscan.io/token/' + TECH + '?cluster=devnet');
    assert.deepEqual(buyer.asked, []);
  });

  test('the service learns neither key, price nor size of a private room, and no address carries a credential', async t => {
    const { seller, buyer, invitation } = await agreed(t, { qty: '1234.5', ask: '0.0345' });
    const [id, inviteToken, key] = invitation.split('#')[1].split('.');
    const [, ownerToken] = new URL(seller.page.url()).hash.slice(1).split('.');
    assert.ok(id && inviteToken && key && ownerToken);
    assert.ok(!invitation.includes(ownerToken), 'the invitation does not contain the owner credential');
    for (const who of [seller, buyer]) {
      assert.ok(who.sent.some(request => request.body.includes(id)), 'the room was used');
      for (const { address, headers, body } of who.sent) {
        for (const secret of [key, '1234.5', '1,234.5', '1234500000', '0.0345', '34500000'])
          assert.ok(![address, headers, body].some(part => part.includes(secret)), who.name + ' sent ' + secret + ' to ' + address);
        for (const credential of [ownerToken, inviteToken]) assert.ok(!address.includes(credential), who.name + ' put a credential into ' + address);
      }
    }
  });

  test('two people can trade when the clocks of their devices are wrong', async t => {
    // The service refuses a signature that is more than two minutes old or from the future.
    const { seller, buyer } = await agreed(t, { clocks: [-10, 15] });
    for (const who of [seller, buyer]) {
      const off = await who.page.evaluate(() => window.standIn.ctx.now()) - Date.now();
      assert.ok(Math.abs(off) < 5000, who.name + ': the settlement works with a time that is ' + off / 1000 + ' seconds off');
    }
  });

  test('when the clock of a device changes while the page is open, signing again works', async t => {
    const seller = await person(t, 'seller');
    await seller.page.goto(site.origin + '/desk.html');
    await connect(seller);
    await sees(seller, 'holding', 'This wallet holds 5,000 Test-TECH v3 in public.');
    await seller.page.evaluate(() => { const now = Date.now; Date.now = () => now() - 600_000; });
    await seller.page.fill('#qty', '10');
    await seller.page.fill('#askTotal', '0.001');
    await press(seller, 'createButton');
    await sees(seller, 'error', 'Signature expired. Sign again.');
    assert.deepEqual(seller.trouble.splice(0), ['Console: Failed to load resource: the server responded with a status of 403 (Forbidden)']);
    await press(seller, 'createButton');
    await sees(seller, 'heading', 'You are selling 10 Test-TECH v3.');
  });

  test('swap parts reach the other wallet encrypted, and a reload cannot replace them', async t => {
    const { seller, buyer } = await agreed(t);
    const publish = (who, value) => who.page.evaluate(value => window.standIn.ctx.publish('leg', value), value);
    const read = who => who.page.evaluate(() => window.standIn.ctx.read());
    assert.equal(await publish(seller, 'payment proof 1 of the seller'), 'payment proof 1 of the seller');
    const state = await read(buyer);
    assert.deepEqual(state.parts.map(({ role, phase, value }) => [role, phase, value]), [['owner', 'leg', 'payment proof 1 of the seller']]);
    assert.match(state.owner, /^[0-9a-f]{64}$/);
    assert.notEqual(state.owner, state.guest);
    assert.ok(!seller.sent.some(({ body }) => body.includes('payment proof')), 'the service only got ciphertext');
    // The same wallet after a reload, with a newly made proof: the room keeps the first one.
    await seller.page.reload();
    await press(seller, 'advance');
    await seller.page.waitForFunction(() => window.standIn?.ran.includes('prepare'));
    assert.equal(await publish(seller, 'payment proof 2 of the seller'), 'payment proof 1 of the seller');
    assert.deepEqual((await read(buyer)).parts.map(({ value }) => value), ['payment proof 1 of the seller']);
  });

  test('a public offer goes from the board to the first wallet that takes it', async t => {
    const seller = await person(t, 'seller'), buyer = await person(t, 'buyer', { viewport: PHONE, tech: 0 }), late = await person(t, 'late buyer', { tech: 0 });
    await openRoom(seller, { qty: '250', ask: '0.01', visibility: 'public' });
    await sees(seller, 'detail', 'Your request is on the public offer board.');
    const room = new URL(seller.page.url()).hash.slice(1, 33);

    await buyer.page.goto(site.origin + '/#/blocks');
    await buyer.page.locator('a[href="/desk.html?offer=' + room + '"]').click();
    await sees(buyer, 'heading', 'You would buy 250 Test-TECH v3.');
    await late.page.goto(site.origin + '/desk.html?offer=' + room);
    await sees(late, 'heading', 'You would buy 250 Test-TECH v3.');
    await connect(buyer);
    await press(buyer, 'claimButton');
    await sees(buyer, 'outcome', 'The seller asks 0.01 SOL for 250 Test-TECH v3.');

    await connect(late);
    await press(late, 'claimButton');
    await sees(late, 'error', 'Another trader already took this offer.');
    assert.deepEqual(late.trouble.splice(0), ['Console: Failed to load resource: the server responded with a status of 409 (Conflict)']);
    await late.page.reload();
    await sees(late, 'heading', 'This offer is no longer open.');

    await press(buyer, 'takeAsk');
    await sees(seller, 'outcome', 'Buyer offers 0.01 SOL for your 250 Test-TECH v3.');
  });

  test('a wallet with too little Devnet SOL reads where to get it for free', async t => {
    const seller = await person(t, 'seller'), buyer = await person(t, 'buyer', { viewport: PHONE, tech: 0, sol: 5_000_000 });
    await openRoom(seller, { qty: '10', ask: '0.002' });
    assert.equal(await seller.page.locator('#faucet').isVisible(), false, 'this wallet has enough');
    await buyer.page.goto(await invitationFrom(seller));
    await connect(buyer);
    await sees(buyer, 'faucet', 'Devnet SOL is free: faucet.solana.com sends it to your address.');
    assert.equal(await buyer.page.locator('#faucet a').getAttribute('href'), 'https://faucet.solana.com');
    await buyer.page.fill('#bid', '0.002');
    await sees(buyer, 'funding', 'You are 0.007 SOL short. You can still send the offer and add Devnet SOL before settlement.');
  });

  test('a wallet without test tokens takes some for free and can offer them', async t => {
    const visitor = await person(t, 'visitor', { viewport: PHONE, tech: 0 }), { page } = visitor, button = page.locator('#takeTokens');
    await page.goto(site.origin + '/desk.html');
    assert.equal(await button.isVisible(), false, 'not before a wallet is connected');
    await connect(visitor);
    await sees(visitor, 'holding', 'This wallet holds 0 Test-TECH v3 in public.');
    assert.equal(await button.textContent(), 'Get 1,000 free Test-TECH v3');
    await sees(visitor, 'takeNote', 'Your wallet signs one Devnet transaction and pays its network fee, less than 0.001 SOL.');
    await page.evaluate(() => { window.declineTokens = true; });
    await button.click();
    await sees(visitor, 'error', 'User rejected the request.');
    await page.evaluate(() => { window.declineTokens = false; });
    visitor.tech = 1_000_000_000; // What Devnet says after the next try.
    await button.click();
    await sees(visitor, 'holding', 'This wallet holds 1,000 Test-TECH v3 in public. That is the most it can offer.');
    assert.equal(await button.isVisible(), false, 'enough to start');
    assert.equal(await page.locator('#error').textContent(), '');
    const [, asked] = await page.evaluate(() => window.tokensAsked), owner = await page.evaluate(() => window.phantom.solana.publicKey.toString());
    assert.deepEqual({ ...asked, faucet: 0 }, { owner, mint: TECH, faucet: 0, units: '1000000000', network: 'devnet', wallets: 0 });
    assert.match(asked.faucet, /^[1-9A-HJ-NP-Za-km-z]{43,44}$/);
  });

  test('a wallet that cannot pay the fee is sent to the faucet for Devnet SOL first', async t => {
    const visitor = await person(t, 'visitor', { tech: 0, sol: 1_050_000 }); // The token account costs 759,475 lamports, and 329,600 have to stay.
    await visitor.page.goto(site.origin + '/desk.html');
    await connect(visitor);
    await sees(visitor, 'faucet', 'Devnet SOL is free: faucet.solana.com sends it to your address.');
    assert.equal(await visitor.page.locator('#takeTokens').isVisible(), false);
  });

  test('without motion the start page shows the whole example at once', async t => {
    const reader = await person(t, 'reader');
    await reader.page.emulateMedia({ reducedMotion: 'reduce' });
    await reader.page.goto(site.origin + '/');
    const faint = await reader.page.locator('#fragment dl div').evaluateAll(rows => rows.filter(row => getComputedStyle(row).opacity < 1).map(row => row.textContent));
    assert.deepEqual(faint, []);
  });

  test('a link that is cut off or belongs to a closed room says so', async t => {
    const visitor = await person(t, 'visitor');
    await visitor.page.goto(site.origin + '/desk.html#' + 'a'.repeat(32) + '.' + 'b'.repeat(64));
    await sees(visitor, 'error', 'This link is incomplete.');
    await visitor.page.goto(site.origin + '/desk.html?closed#' + ['a'.repeat(32), 'b'.repeat(64), 'A'.repeat(43)].join('.'));
    await sees(visitor, 'error', 'Rooms close 24 hours after they are opened, and a public offer goes to another wallet when its taker sends no offer for ten minutes. What you paid in or received stays in your private balance.');
    assert.deepEqual(visitor.trouble.splice(0), ['Console: Failed to load resource: the server responded with a status of 403 (Forbidden)']);
  });

  test('a page left open says when its room has closed, and stops asking the service', async t => {
    const waiting = await person(t, 'waiting seller'), { buyer } = await agreed(t);
    await openRoom(waiting, { qty: '10', ask: '0.001' });
    for (const who of [waiting, buyer]) {
      let asked = 0;
      // What the service answers once the 24 hours are over.
      await who.context.route(site.origin + '/api/rooms**', route => {
        if (route.request().postDataJSON().action !== 'reference_price') asked++;
        return route.fulfill({ status: 403, json: { error: 'Room unavailable.' } });
      });
      await sees(who, 'error', 'This room is closed or the link is not valid any more.');
      const before = asked;
      await who.page.waitForTimeout(7000);
      assert.equal(asked, before, who.name + ': no more requests');
      assert.ok((await who.page.locator('#error').textContent()).startsWith('This room is closed'), 'the message stays');
      assert.ok(who.trouble.splice(0).every(line => line.includes('403 (Forbidden)')));
    }
  });

  test('the settlement panel asks each wallet in turn and ends with the receipt', async t => {
    const { seller, buyer } = await agreed(t, { qty: '1000', ask: '0.035' });
    await sees(buyer, 'swapNext', 'Your payment is prepared.');
    assert.equal(await ran(buyer), 'register deposit prepare');

    // Both payments are ready: the buyer signs first, the seller waits.
    await report(seller, { stage: 'buyer', text: 'Waiting for the SOL buyer to sign first.' });
    await report(buyer, { stage: 'buyer', step: 'authorize', text: 'Sign the shared swap.' });
    await sees(buyer, 'swapNext', 'Signed.');
    await sees(seller, 'advance', 'Waiting for the other wallet');
    assert.equal(await ran(buyer), 'register deposit prepare authorize');
    assert.equal(await ran(seller), 'register deposit prepare');
    // Both have signed and nobody has sent the swap: no step claims that it was submitted.
    await report(buyer, { stage: 'signed', step: 'settle', text: 'Both wallets signed.' });
    await sees(buyer, 'advance', 'Submit the swap');
    assert.deepEqual(await stages(buyer), { done: ['Set up payments', 'Waiting for buyer signature', 'Waiting for seller signature'], on: [] });

    // The seller signs second, and the same approval submits the swap.
    await report(seller, { stage: 'seller', step: 'authorize', text: 'The SOL buyer signed. Sign the same swap now.', draft: 'one', secondsLeft: 30 });
    await seller.page.waitForFunction(() => window.standIn.ran.includes('settle'));
    assert.equal(await ran(seller), 'register deposit prepare authorize settle');

    const signature = '5'.repeat(88);
    for (const who of [seller, buyer]) await report(who, { stage: 'finalized', text: 'Done.', done: true, signature });
    await sees(seller, 'receiptMine', 'You received 0.035 SOL in your private balance and sent 1,000 Test-TECH v3.');
    await sees(buyer, 'receiptMine', 'You received 1,000 Test-TECH v3 in your private balance and sent 0.035 SOL.');
    for (const who of [seller, buyer])
      assert.equal(await who.page.locator('#receiptRows a').getAttribute('href'), 'https://solscan.io/tx/' + signature + '?cluster=devnet');
    await sees(buyer, 'receiptNote', 'Withdraw before this room closes on ');
    // The receipt is still there after a reload, before any wallet is connected to settlement again.
    await buyer.page.reload();
    await sees(buyer, 'receiptMine', 'You received 1,000 Test-TECH v3');
  });

  test('the seller sees the time run down and is asked once for each draft the buyer signs', async t => {
    const { seller, buyer } = await agreed(t);
    const toSign = (draft, secondsLeft) => ({ stage: 'seller', step: 'authorize', text: 'The SOL buyer signed. Sign the same swap now.', draft, secondsLeft });
    const seconds = async who => Number((await who.page.locator('#signingWindow').innerText()).match(/About (\d+) seconds left/)[1]);
    const asked = async who => (await ran(who)).split(' ').filter(step => step === 'authorize').length;
    await seller.page.evaluate(() => { window.standIn.declined = 'authorize'; });

    // Too late to read and approve in a wallet: the countdown runs, the wallet is left alone.
    await report(seller, toSign('one', 11));
    await sees(seller, 'signingWindow', 'seconds left for you to sign.');
    await report(buyer, { stage: 'seller', text: 'You signed the swap.', draft: 'one', secondsLeft: 11 });
    await sees(buyer, 'signingWindow', 'seconds left for the seller to sign.');
    await report(seller, toSign('one', 1));
    await sees(seller, 'signingWindow', 'The time to sign has passed. Nothing moved.');
    assert.equal(await asked(seller), 0);

    // A new draft with enough time: the wallet is asked once, also after the person declined.
    await report(seller, toSign('two', 30));
    await sees(seller, 'error', 'The wallet declined.');
    const before = await seconds(seller);
    await seller.page.waitForTimeout(4000);
    assert.ok(before - await seconds(seller) >= 3, 'the page counts down between two checks');
    assert.equal(await asked(seller), 1);

    // The buyer signed again after the time had passed: the seller is asked again, without waiting.
    await report(seller, toSign('three', 30));
    await seller.page.waitForFunction(() => window.standIn.ran.filter(step => step === 'authorize').length === 2, null, { timeout: 5000 });
    const log = await seller.page.evaluate(() => window.standIn.log);
    assert.deepEqual(log.slice(log.indexOf('check three')).slice(0, 2), ['check three', 'authorize'], 'no time is lost on a second check');

    // Nothing is left to sign: the countdown goes away.
    await report(seller, { stage: 'submitted', step: 'settle', text: 'Submitted.' });
    await seller.page.locator('#signingWindow').waitFor({ state: 'hidden' });
  });

  test('a swap shows as sent and as final while the page is still busy with it', async t => {
    const { seller } = await agreed(t), signature = '5'.repeat(88);
    await seller.page.evaluate(signature => {
      // Sending the swap and waiting until it is final are one step. The step is over with the swap.
      window.standIn.during = { settle: ({ progress }) => new Promise(over => {
        window.standIn.sent = () => progress('Submitted.', 'submitted');
        window.standIn.final = () => { progress('Finalized.', 'finalized', signature); over(); };
      }) };
    }, signature);
    await report(seller, { stage: 'seller', step: 'authorize', text: 'The SOL buyer signed. Sign the same swap now.', draft: 'one', secondsLeft: 30 });
    await seller.page.waitForFunction(() => window.standIn.sent);
    await sees(seller, 'signingWindow', 'seconds left');

    await seller.page.evaluate(() => window.standIn.sent());
    assert.deepEqual((await stages(seller)).on, ['Submitted']);
    for (const id of ['signingWindow', 'advance', 'stop']) assert.equal(await seller.page.locator('#' + id).isVisible(), false, id + ' is gone');
    assert.equal(await seller.page.locator('#swapNext').textContent(), '', 'the page no longer asks for a signature');
    // A click that has to wait for the running step is answered, not dropped without a word.
    await press(seller, 'recheck');
    await sees(seller, 'error', 'This page is still busy with the last step.');

    await seller.page.evaluate(() => { window.standIn.amounts = new Promise(read => { window.standIn.read = read; }); window.standIn.final(); });
    await sees(seller, 'receipt', 'Swap finalized on Devnet');
    await sees(seller, 'receiptRows', signature);
    // Until the new balance is read, the old one is not shown as if nothing had arrived.
    for (const id of ['receiptRows', 'walletRows']) await sees(seller, id, 'Updating…');
    assert.deepEqual((await stages(seller)).on, []);
    await seller.page.waitForFunction(() => !document.getElementById('error').textContent);
    // The privacy service can take a minute to show the new balance. The withdrawal starts all the same.
    await sees(seller, 'receiptNote', 'Withdraw before this room closes on');
    await press(seller, 'withdraw');
    await sees(seller, 'withdrawStatus', 'Withdrawal confirmed');
    await seller.page.evaluate(() => window.standIn.read());
    await sees(seller, 'receiptRows', '0 SOL');
    const settled = async () => {
      await sees(seller, 'receiptNote', 'This swap is final, and what you received is in your public wallet.');
      assert.equal(await seller.page.locator('#withdraw').isVisible(), false, 'nothing is left to withdraw');
    };
    await settled();
    await seller.page.reload();
    await settled();
  });

  test('either side can stop a swap that has not settled, and the other side learns it', async t => {
    const { seller, buyer } = await agreed(t, { qty: '1000', ask: '0.035' });
    await sees(seller, 'swapNext', 'Your payment is prepared.');
    await seller.page.locator('#stop summary').click();
    await sees(seller, 'cancelSwap', 'Cancel and take my deposit back');
    await press(seller, 'cancelSwap');
    await sees(seller, 'depositNo', 'Keep the swap');
    await press(seller, 'depositNo');
    await sees(seller, 'error', 'Nothing was cancelled.');
    await sees(seller, 'outcome', 'Offer accepted.');
    await press(seller, 'cancelSwap');
    await sees(seller, 'depositYes', 'Cancel and withdraw');
    await press(seller, 'depositYes');
    await sees(seller, 'cancelStatus', 'Withdrawal confirmed');
    await sees(seller, 'outcome', 'Swap cancelled.');
    await sees(seller, 'detail', 'Nothing was exchanged. Your deposit is back in your public wallet.');
    assert.equal(await seller.page.locator('#cancelSwap').isVisible(), false, 'nothing is left to take back');

    await report(buyer, { stage: 'cancelled', text: 'The other wallet cancelled this swap.' });
    await sees(buyer, 'outcome', 'Swap cancelled.');
    await sees(buyer, 'swapNext', 'The other wallet cancelled this swap.');
    for (const who of [seller, buyer]) {
      assert.deepEqual(await stages(who), { done: [], on: [] }, 'no settlement step is current any more');
      for (const id of ['advance', 'pathBox', 'stages', 'mintTip', 'keepOpen', 'swapStatus']) assert.equal(await who.page.locator('#' + id).isVisible(), false, id + ' is gone');
    }
    // The other side gets its own deposit back with one click, without searching for the button.
    await sees(buyer, 'cancelSwap', 'Take my deposit back');
    await press(buyer, 'cancelSwap');
    await sees(buyer, 'depositYes', 'Withdraw now');
    await press(buyer, 'depositYes');
    await sees(buyer, 'cancelStatus', 'Withdrawal confirmed');
    assert.equal(await ran(buyer), 'register deposit prepare cancel');
    await sees(buyer, 'detail', 'Your deposit is back in your public wallet.');
    assert.equal(await buyer.page.locator('#cancelSwap').isVisible(), false, 'nothing is left to take back');

    // After a reload the room says so before anyone connects a wallet to settle.
    await seller.page.reload();
    await sees(seller, 'outcome', 'Swap cancelled.');
    await sees(seller, 'detail', 'Your deposit is back in your public wallet.');
    assert.equal(await seller.page.locator('#settlement').isVisible(), false, 'nothing is left to settle');

    // Another browser does not know about the withdrawal, so it still offers one.
    await seller.page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('opal-returned:')).forEach(key => localStorage.removeItem(key)));
    await seller.page.reload();
    await sees(seller, 'outcome', 'Swap cancelled.');
    assert.equal(await seller.page.locator('#advance').isVisible(), false, 'nobody is asked to pay into a cancelled swap');
    await sees(seller, 'cancelSwap', 'Take my deposit back');
    await press(seller, 'cancelSwap');
    await press(seller, 'depositYes');
    await sees(seller, 'cancelStatus', 'Withdrawal confirmed');
    assert.equal(await ran(seller), 'cancel');
  });

  test('a swap that was sent cannot be stopped any more', async t => {
    const { buyer } = await agreed(t);
    await buyer.page.locator('#stop').waitFor();
    await report(buyer, { stage: 'submitted', step: 'settle', text: 'Submitted.' });
    await buyer.page.locator('#stop').waitFor({ state: 'hidden' });
  });
});
