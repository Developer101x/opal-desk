// Opal Desk demo preview. Everything here is local sample data: no wallet, no network, no funds.
'use strict';
const trade = {qty: '100,000', token: 'Test-BOPZOP', total: '0.1151', sol: 'Test-SOL', unit: '0.000001151', fee: '0.00001',
  mint: 'BjeG7p98TGZezMhsFPSFw2DjD5LDRU1p5LbWRqtHgpoe'};
const wallets = {buyer: 'Sample buyer wallet', seller: 'Sample seller wallet'};
const RECEIPT_SIG = '4wRBruDn5EHuGfiF8uQHpcBA3f45NVKQ5HDkpcLVJUCyceEX5Ztc2DeCssG1jy363QXvdwsc13iHiz37UhXdSJdN';
const RECEIPT = `https://solscan.io/tx/${RECEIPT_SIG}?cluster=devnet`;
const SAMPLE_LINK = 'opal-desk.example/room#sample-key';
const QUOTE_SECONDS = 300;
const projects = [['tech.fun', 'TECH', 'tech-fun'], ['Mermail', 'MER', 'mermail'], ['bopzop', 'BOPZOP', 'bopzop'], ['DigitalDon', 'DON', 'digitaldon']];
const docTabs = [['docs', 'Room guide'], ['security', 'Security basics'], ['policies', 'Website policies'], ['privacy', 'Privacy policy'], ['cookies', 'Cookie policy'], ['terms', 'Terms of use']];
const still = matchMedia('(prefers-reduced-motion: reduce)');

// One demo trade at a time. `entry` is how the two wallets met. The seller opens a room,
// the buyer takes a listed offer, so each entry starts with the wallet that acts first.
const fresh = entry => ({entry, role: entry === 'room' ? 'seller' : 'buyer', invited: false, quotedAt: 0, accepted: false, signed: {buyer: false, seller: false}});
// Consent. The choice itself is kept for 180 days. Optional storage only remembers the viewing side.
const CONSENT = 'opal-preview-consent', SIDE = 'opal-preview-side', DAY = 864e5;
const store = {get: key => { try { return localStorage.getItem(key); } catch { return null; } }, set: (key, value) => { try { localStorage.setItem(key, value); } catch {} }, drop: key => { try { localStorage.removeItem(key); } catch {} }};
function consent() { try { const saved = JSON.parse(store.get(CONSENT)); return saved && Date.now() - saved.at < 180 * DAY ? saved.optional : null; } catch { return null; } }
const remembered = () => consent() === true && ['buyer', 'seller'].includes(store.get(SIDE)) ? store.get(SIDE) : 'buyer';
const rememberSide = role => { if (consent() === true) store.set(SIDE, role); };
let state = fresh('offers'), demoRole = remembered();
const view = document.getElementById('view');
const other = role => role === 'buyer' ? 'seller' : 'buyer';
const cap = text => text[0].toUpperCase() + text.slice(1);
const short = (text, n = 4) => text.slice(0, n) + '…' + text.slice(-n);

// What each wallet gives and gets. The buyer pays SOL and receives the token.
const sends = role => role === 'buyer' ? [trade.total, trade.sol] : [trade.qty, trade.token];
const gets = role => sends(other(role));
const amount = ([value, unit]) => `<span class="amount num">${value}<span class="unit">${unit}</span></span>`;
const pair = (cells, extra = '') => `<div class="pair ${extra}">${cells.map(([label, value]) => `<div><p class="eyebrow">${label}</p>${amount(value)}</div>`).join('')}</div>`;
const mine = role => pair([['You send', sends(role)], ['You receive', gets(role)]], 'mine');
const label = (text, tag = 'Sample data') => `<p class="eyebrow split"><span>${text}</span><span class="sample">${tag}</span></p>`;
const rows = (list, extra = '') => `<dl class="rows ${extra}">${list.map(([k, v, small]) => `<div><dt>${k}</dt><dd class="num">${v}${small ? `<small>${small}</small>` : ''}</dd></div>`).join('')}</dl>`;
const seg = (role, attr) => `<div class="seg" role="group" aria-label="Example view">${['buyer', 'seller'].map(r => `<button type="button" ${attr}="${r}" aria-pressed="${role === r}">${cap(r)}</button>`).join('')}</div><p class="note">Example view. In a real room your role is fixed by your link.</p>`;

function secondsLeft() { return Math.max(0, QUOTE_SECONDS - Math.floor((Date.now() - state.quotedAt) / 1000)); }
const clock = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

const stepNames = ['Offer', 'Quote', 'Sign', 'Settled'];
function head(step) {
  const crumbs = stepNames.map((name, i) => `<li${i === step ? ' aria-current="step"' : i < step ? ' class="done"' : ''}>${i + 1} ${name}</li>`).join('');
  return `<div class="flow-head"><ol class="crumbs" aria-label="Progress">${crumbs}</ol><div class="role"><span>Viewing as</span>${seg(state.role, 'data-role')}</div></div>`;
}
const page = (step, lead, detail) => `<div class="wrap flow">${head(step)}<div class="stage"><section class="lead">${lead}</section><section class="detail">${detail}</section></div></div>`;
const simple = (eyebrow, title, lede, body) => `<div class="wrap flow"><div class="page-head">${label(eyebrow)}<h1>${title}</h1><p class="lede">${lede}</p></div>${body}</div>`;
const switchTo = role => `<button type="button" class="btn quiet" data-role="${role}">Switch to ${role} view</button>`;
const met = () => ['Met through', state.entry === 'room' ? 'Invitation link' : 'Public offer'];
const demoTicket = () => `${mine(demoRole)}${rows([['Agreed price', `${trade.unit} SOL per token`, `${trade.total} ${trade.sol} total`], ['Network', 'Solana Devnet']])}`;
const board = action => `<ul class="rows board">
    <li><a href="#/offer"><span class="token" aria-hidden="true">BZ</span>
      <span class="what"><strong class="num">Sell ${trade.qty} ${trade.token}</strong><small>${wallets.seller} · quoted in SOL · Devnet</small></span>
      <span class="state open">Open</span><span class="go">${action}</span></a></li>
    <li class="closed"><span class="token" aria-hidden="true">BZ</span>
      <span class="what"><strong class="num">Sell ${trade.qty} ${trade.token}</strong><small>Another wallet opened this block first.</small></span>
      <span class="state">Taken</span></li>
    <li class="closed"><span class="token" aria-hidden="true">BZ</span>
      <span class="what"><strong class="num">Sell ${trade.qty} ${trade.token}</strong><small>The room closed after 24 hours without a trade.</small></span>
      <span class="state">Expired</span></li></ul>`;

const views = {
  home: () => `
    <section class="hero">
      <canvas class="field" data-field aria-hidden="true"></canvas>
      <div class="wrap hero-in">
        <div class="emblem"><canvas id="emblem" width="860" height="510" role="img" aria-label="Opal emblem"></canvas></div>
        <h1><span>Agree on a price.</span> <span>Settle together.</span></h1>
        <div class="hero-side">
          <p class="lede">Two wallets agree on a token amount and a price in SOL, then sign the same swap.</p>
          <div class="actions"><a class="btn light" href="/desk.html">Open a room</a><a class="btn ghost" href="#/how">See how it works</a></div>
          <p class="note on-dark">Open a room starts the live Devnet room with test assets. You get a real invitation link to send to one trader.</p>
        </div>
        <a class="feature" href="${RECEIPT}" target="_blank" rel="noopener noreferrer">
          <span class="eyebrow">Verified on Solana Devnet</span>
          <strong class="num">${trade.qty} ${trade.token} for ${trade.total} ${trade.sol}</strong>
          <span class="go">View the transaction</span>
        </a>
      </div>
    </section>

    <section class="band statement-band"><div class="wrap">
      <p class="statement" data-reveal>A public chat shows your size to everyone. An invitation shows it to one trader. Opal keeps the quote in a room and settles both payments in one transaction.</p>
    </div></section>

    <section class="band" id="demo"><div class="wrap duo">
      <div class="rise">
        ${label('A working quote')}
        <h2>Read the quote from your side.</h2>
        <p class="body">Switch wallets. The amounts trade places and the agreed price stays the same.</p>
        <div class="role">${seg(demoRole, 'data-demo')}</div>
      </div>
      <div class="ticket rise" id="ticket" aria-live="polite">${demoTicket()}</div>
    </div></section>

    <section class="band mist"><div class="wrap">
      <h2 class="rise">One transaction, followed from room to receipt.</h2>
      <div class="how">
        <div class="how-art"><div class="fragment" id="fragment" data-step="1">
          <p class="eyebrow split"><span>Room</span><span>Sample data</span></p>
          <dl>
            <div data-at="1"><dt>Block</dt><dd class="num">Sell ${trade.qty} ${trade.token}</dd></div>
            <div data-at="2"><dt>Quote</dt><dd class="num">${trade.total} ${trade.sol}</dd></div>
            <div data-at="2"><dt>Accepted</dt><dd>Within five minutes</dd></div>
            <div data-at="3"><dt>Buyer signature</dt><dd>1 of 2</dd></div>
            <div data-at="3"><dt>Seller signature</dt><dd>2 of 2</dd></div>
            <div data-at="3" class="final"><dt>Settlement</dt><dd>One swap, confirmed</dd></div>
          </dl>
        </div></div>
        <ol class="steps">
          <li data-step="1"><b>01</b><h3>Open a room</h3><p>The owner sets token and amount. One trader gets the link, or the block is listed for anyone to take.</p></li>
          <li data-step="2"><b>02</b><h3>Agree on the quote</h3><p>The trader quotes a price in SOL. Both screens show the total. The owner has five minutes to accept.</p></li>
          <li data-step="3"><b>03</b><h3>Sign and settle</h3><p>The buyer signs first, then the seller signs the same swap. Both payments settle together, or nothing moves.</p></li>
        </ol>
      </div>
    </div></section>

    <section class="band sand"><div class="wrap">
      <div class="duo">
        <h2 class="rise">What one finalized test swap took.</h2>
        <p class="body rise">Measured on Solana Devnet on 14 Dec 2026, on the project’s test swap of ${trade.qty} ${trade.token} for ${trade.total} ${trade.sol}. No trading volume is claimed.</p>
      </div>
      <div class="metrics">
        <div class="metric rise"><span class="what">Transactions for both sides</span><span class="big num">1</span></div>
        <div class="metric rise"><span class="what">Wallet signatures</span><span class="big num">2</span></div>
        <div class="metric rise"><span class="what">Network fee in SOL</span><span class="big num">${trade.fee}</span></div>
        <div class="metric rise"><span class="what">Minutes to accept a quote, a room rule</span><span class="big num">5</span></div>
      </div>
      <div class="receipt rise">
        <span><small>Network</small>Solana Devnet</span>
        <span><small>Signature</small><code title="${RECEIPT_SIG}">${short(RECEIPT_SIG, 8)}</code></span>
        <span><small>Status</small>Finalized</span>
        <a class="btn dark" href="${RECEIPT}" target="_blank" rel="noopener noreferrer">View on Solscan</a>
      </div>
    </div></section>

    <section class="band"><div class="wrap">
      <div class="duo"><h2 class="rise">Know what is public before you deposit.</h2>
        <p class="body rise">Opal’s part is the quote room and the shared settlement. The private balances run on Solana Privacy Rings. <a href="#/docs/security">Read the security basics</a>.</p></div>
      <div class="tiles">
        <div class="tile rise"><p class="eyebrow">Public</p><h3>Your deposit</h3><p>Moving funds from your wallet into your private balance is a public Solana transaction.</p></div>
        <div class="tile rise"><p class="eyebrow">Each participant</p><h3>The quote</h3><p>Whoever holds an invitation link can read the terms. For a public offer, side and size are listed and Opal’s room service can read the quote.</p></div>
        <div class="tile rise"><p class="eyebrow">Explorer</p><h3>After settlement</h3><p>Solscan shows the program call and both signing wallets. Each wallet reads its own private balance.</p></div>
      </div>
    </div></section>

    <section class="closing">
      <canvas data-traces aria-hidden="true"></canvas>
      <p class="hint" aria-hidden="true">Move across the field. Press anywhere.</p>
      <div class="wrap closing-in">
        <h2>Two sides. One signature each. One swap.</h2>
        <a class="btn light" href="/desk.html">Open a room</a>
      </div>
    </section>`,

  room: () => state.role === 'seller' ? page(0, `
      ${label('Simulated room')}<h1>Ask one trader for a total.</h1>
      <p class="lede">You set token and amount. The trader answers with one total in SOL. This walk-through uses sample data. <a href="/desk.html">Open a real Devnet room</a>.</p>`, `
      ${rows([['You want to', 'Sell'], ['Block', `${trade.qty} ${trade.token}`], ['Quoted in', 'SOL'], ['Who can open it', 'Only someone with your link']])}
      <div class="actions"><button type="button" class="btn dark" data-act="invite">Create invitation</button></div>`) : page(0, `
      ${label('Simulated room')}<h1>No invitation yet.</h1>
      <p class="lede">The seller creates the room and sends you one link.</p>`, `
      <div class="actions flush">${switchTo('seller')}</div>`),

  invited: () => state.role === 'seller' ? page(0, `
      ${label('Invitation · quoted')}<h1>Your trader sent a price.</h1>
      ${pair([['Token amount', [trade.qty, trade.token]], ['Quoted total', [trade.total, trade.sol]]])}`, `
      <div class="rows"><div class="link-row"><code>${SAMPLE_LINK}</code><button type="button" class="text-btn" data-act="copy" aria-live="polite">Copy link</button></div></div>
      <p class="note">Sample link. The room key sits after the #, so anyone holding the link can read the terms.</p>
      <div class="actions"><a class="btn dark" href="#/quote">Review quote</a></div>`) : page(0, `
      ${label('You were invited')}<h1>Price this block.</h1>
      ${pair([['Token amount', [trade.qty, trade.token]], ['Your quote, total', [trade.total, trade.sol]]])}`, `
      ${rows([['Invited by', wallets.seller], ['Per token', `${trade.unit} SOL`], ['Network', 'Solana Devnet']])}
      <p class="note">The demo fills in the sample quote. In a live room you enter a price per token and see the total.</p>
      <div class="actions"><a class="btn dark" href="#/quote">Review quote</a></div>`),

  blocks: () => `<div class="wrap flow"><div class="page-head">${label('Blocks', 'Live on Solana Devnet')}<h1>Open blocks</h1><p class="lede">Offers that holders listed on the public board. Each row shows coin and size. The first other wallet to take one gets the only seat in its room, where the price is agreed.</p></div>
    <ul class="rows board" id="live-offers" aria-live="polite"><li class="closed"><span class="what"><small>Loading open offers</small></span></li></ul>
    <p class="note">Test tokens only. Taking an offer moves no funds. A taken or expired offer leaves this list.</p>
    <div class="actions"><a class="btn dark" href="/desk.html">List your own offer</a></div></div>`,

  settled: () => `<div class="wrap flow"><div class="page-head">${label('Settled swaps', 'Live on Solana Devnet')}<h1>Private swaps settled through Opal Desk</h1><p class="lede">Every row is a swap that two wallets finalized in an Opal room. Coins, amounts and wallets are not listed here. Each row links to its public transaction.</p></div>
    <ul class="rows board" id="settled-list" aria-live="polite"><li class="closed"><span class="what"><small>Loading settled swaps</small></span></li></ul>
    <p class="note">Test tokens on Solana Devnet. The list holds only the transaction signature and its time. Solscan shows the two signing wallets and the program call. The amounts stay private.</p>
    <div class="actions"><a class="btn dark" href="#/how">See how a swap works</a><a class="btn quiet" href="/desk.html">Open a room</a></div></div>`,

  projects: () => simple('Projects', 'Projects on the desk', 'Example listings. A name here does not indicate a partnership or an endorsement.',
    `<div class="tiles four">${projects.map(([name, symbol, file]) => `<a class="tile project" href="#/blocks"><img src="/projects/${file}.png" width="56" height="56" alt=""><h3>${name}</h3><p class="eyebrow">${symbol} · Example listing</p><span class="go">See blocks</span></a>`).join('')}</div>
     <p class="note">The working example in this demo uses ${trade.token}, a Devnet test token with mint <span class="mono" title="${trade.mint}">${short(trade.mint)}</span>. An Opal token is coming soon. No contract address is confirmed.</p>`),

  launch: () => simple('Launch', 'Launch Studio is run by tech.fun', 'Opal links to the official studio. Submission, voting and wallet signing happen there, under tech.fun’s rules.',
    `<div class="actions flush"><a class="btn dark" href="https://tech.fun/create" target="_blank" rel="noopener noreferrer">Open tech.fun Launch Studio</a><a class="btn quiet" href="#/docs/policies">Website policies</a></div>
     <p class="note">Opal does not submit projects for you. An integration with tech.fun is planned, not live.</p>`),

  docs(page) {
    const book = typeof handbook === 'undefined' ? null : handbook[page] || handbook.docs;
    if (!book) return simple('Docs', 'Docs are unavailable', 'The docs text could not be loaded.', '');
    const link = html => html.replace(/href="#blocks"/g, 'href="#/blocks"').replace(/href="#docs"/g, 'href="#/docs"').replace(/href="#(security|privacy)"/g, 'href="#/docs/$1"');
    const current = handbook[page] ? page : 'docs';
    return `<div class="wrap flow"><div class="page-head"><p class="eyebrow">Docs</p><h1>${book.title}</h1><p class="lede">${book.intro}</p></div>
      <div class="docs"><nav class="doc-tabs" aria-label="Docs">${docTabs.map(([id, name]) => `<a href="#/docs${id === 'docs' ? '' : '/' + id}"${id === current ? ' aria-current="page"' : ''}>${name}</a>`).join('')}</nav>
      <div class="doc-body">${book.sections.map(([title, copy]) => `<section><h2>${title}</h2><p>${link(copy)}</p></section>`).join('')}${current === 'cookies' ? `<section><h2>Your choice in this preview</h2><p>This preview sets no cookies. It keeps your accept or decline choice in your browser’s local storage for 180 days. If you accept optional storage, it also remembers whether you last viewed the sample quote as buyer or seller. Nothing is sent to a server. <button type="button" class="text-btn" data-consent="open">Change cookie settings</button></p></section>` : ''}</div></div></div>`;
  },

  offer: () => page(0, `
      ${label('Sell offer · Open')}<h1>${state.role === 'buyer' ? 'Price this block.' : 'Your listed block.'}</h1>
      ${pair([['Token amount', [trade.qty, trade.token]], [state.role === 'buyer' ? 'Your quote, total' : 'Buyer’s quote, total', [trade.total, trade.sol]]], 'shared')}`, `
      ${rows([['Per token', `${trade.unit} SOL`], ['Token mint', `<span class="mono" title="${trade.mint}">${short(trade.mint)}</span>`], [state.role === 'buyer' ? 'Listed by' : 'Quoted by', wallets[other(state.role)]], ['Network', 'Solana Devnet']])}
      ${state.role === 'buyer' ? '<p class="note">The demo fills in the sample quote. In a live room you enter a price per token and see the total.</p>' : ''}
      <div class="actions"><a class="btn dark" href="#/quote">Review quote</a><a class="btn quiet" href="#/blocks" data-keep>Back to offers</a></div>`),

  quote() {
    if (!state.quotedAt) state.quotedAt = Date.now();
    const left = secondsLeft(), seller = state.role === 'seller';
    const status = state.accepted ? '<p class="status ok">Quote accepted. Nothing has moved yet.</p>'
      : !left ? '<p class="status">This quote expired. Nothing was signed.</p>'
      : `<p class="status wait">${seller ? 'You can accept for' : 'The seller can accept for'} <b class="num" data-clock>${clock(left)}</b></p>`;
    const action = state.accepted ? '<a class="btn dark" href="#/sign">Continue to signature</a>'
      : !left ? '<button type="button" class="btn dark" data-act="requote">Request a new quote</button>'
      : seller ? '<button type="button" class="btn dark" data-act="accept">Accept quote</button>' : switchTo('seller');
    return page(1, `
      ${label('Quote review · ' + wallets[state.role])}<h1>${seller ? 'Check the price before you accept.' : 'Your quote is with the seller.'}</h1>
      ${mine(state.role)}${status}`, `
      ${rows([['Per token', `${trade.unit} SOL`], met(), ['Who can read this', state.entry === 'room' ? 'Whoever holds the link' : 'Both wallets and Opal’s room service'], ['Accepting', 'Fixes the terms', 'Moves no funds'], ['Network', 'Solana Devnet']])}
      <div class="actions">${action}</div>`);
  },

  sign() {
    const {role} = state, buyer = role === 'buyer', turn = buyer ? !state.signed.buyer : state.signed.buyer && !state.signed.seller;
    const title = turn ? 'One signature for this swap.' : buyer ? 'You signed. The seller signs next.' : 'The buyer signs first.';
    const status = turn ? '' : `<p class="status wait">Waiting for the ${buyer ? 'seller' : 'buyer'}’s signature</p>`;
    const action = turn ? `<button type="button" class="btn dark" data-act="sign">Sign as ${role} · simulated</button>` : switchTo(other(role));
    return page(2, `
      ${label('Before you sign · ' + wallets[role])}<h1>${title}</h1>
      ${mine(role)}${status}`, `
      <h2 id="approval-title">Approval requested from your wallet</h2>
      ${rows([
        ['You approve', 'One swap transaction', 'No allowance, no other transfer'],
        ['Your signature', buyer ? '1 of 2, buyer first' : '2 of 2, after the buyer'],
        ['Leaves your private balance', sends(role).join(' ')],
        ['Network fee', buyer ? `About ${trade.fee} SOL` : 'None', buyer ? 'Paid from your public balance' : 'The buyer pays it'],
        ['If the other wallet does not sign', 'Nothing moves'],
      ])}
      <div class="actions">${action}</div>
      <p class="note">Simulated signature. No wallet approval is requested for this demo trade.</p>`);
  },

  done: () => page(4, `
      ${label('Simulated settlement · ' + wallets[state.role])}<h1>Demo complete. No funds moved.</h1>
      ${pair([['You sent', sends(state.role)], ['You received', gets(state.role)]], 'mine')}
      <p class="status ok confirmed"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/></svg>Confirmed · simulated</p>`, `
      ${rows([['Signatures', 'Buyer, then seller'], met(), ['Transaction', 'None in this demo', 'A live room shows both wallets the same signature'], ['Private balance', 'Read by each wallet', 'After the swap is finalized']])}
      <div class="actions"><a class="btn dark" href="/desk.html">Open a real room</a><a class="btn quiet" href="#/">Back to start</a></div>`),
};

// Each route names its view and the state it needs, so reloads and deep links land somewhere valid.
function route() {
  const [path, sub] = (location.hash.replace(/^#\/?/, '') || 'home').split('/');
  if (path === 'room' || path === 'invite') { location.replace('/desk.html'); return ['home']; }
  if (false) { if (state.entry !== 'room') state = fresh('room'); return [state.invited ? 'invited' : 'room']; }
  if (path === 'blocks' || path === 'offers') return ['blocks'];
  if (path === 'offer') { if (state.entry !== 'offers') state = fresh('offers'); return ['offer']; }
  if (path === 'quote') return ['quote'];
  if (path === 'sign') { state.accepted = true; if (!state.quotedAt) state.quotedAt = Date.now(); return ['sign']; }
  if (path === 'done') { state.accepted = true; state.signed = {buyer: true, seller: true}; return ['done']; }
  if (path === 'docs') return ['docs', sub || 'docs'];
  if (path === 'how') return ['how'];
  if (path === 'dex' || path === 'settled') return ['settled'];
  return [['projects', 'launch'].includes(path) ? path : 'home'];
}
// A recorded swap in the live room, step by step. The pictures are real pages, not mock-ups.
const HOW_SIG = '55eFRWJD8pLUJcNrpYBjfk2j6876YoA2EhNESpMXHvjV8AQLCDNaMmskCFTrMLzYiedbths1pBLUGwEojdkoNVzb';
const howSteps = [
  ['The seller offers a coin', 'Seller', 'The room reads what the wallet holds. The seller picks a coin, a quantity up to that holding and an asking total in SOL. Signing the request moves no funds.', [['1-seller-offer', 'Seller: the offer form with the coin list and holdings']]],
  ['The seller sends one invitation', 'Seller', 'The room creates a private link for exactly one buyer. The key that decrypts the terms sits in the link, so only the two traders can read the quote.', [['2-seller-invite', 'Seller: the trader invitation was copied']]],
  ['The buyer opens the link and takes the price', 'Buyer', 'The buyer sees coin, mint, quantity and the asking total before any wallet prompt. One click takes that price. The buyer can also name another total.', [['3-buyer-terms', 'Buyer: the terms of the room'], ['3-buyer-take', 'Buyer: take the asked price with one click']]],
  ['The seller accepts', 'Seller', 'The seller has five minutes to accept or decline. Accepting locks the terms. It is a signed message, not a payment.', [['4-seller-accept', 'Seller: accept or decline the offer']]],
  ['Each side funds its own private balance', 'Both', 'The page names the exact amount and asks before the wallet does. The buyer deposits the SOL, the seller deposits the coin. These deposits are public on Solscan.', [['5-buyer-deposit', 'Buyer: confirm the SOL deposit'], ['5-seller-deposit', 'Seller: confirm the coin deposit']]],
  ['Both wallets sign the same swap', 'Both', 'The buyer signs first, then the seller signs the same transaction within about a minute. If that minute passes, nothing moves and the buyer signs again.', [['6-buyer-sign', 'Buyer: sign the shared swap'], ['6-seller-sign', 'Seller: sign and submit the same swap']]],
  ['Both see the same receipt', 'Both', 'Both payments settle in one transaction or not at all. Each side sees the same signature and its own private balance.', [['7-buyer-receipt', 'Buyer: the receipt with the swap signature and private balance']]],
  ['Withdraw to the wallet', 'Either', 'What a trader received stays in the private balance until they withdraw it to their public wallet. The withdrawal is public on Solscan.', [['8-seller-withdraw', 'Seller: confirm the withdrawal'], ['8-seller-done', 'Seller: withdrawal confirmed']]]
];
views.how = () => `<div class="wrap walk"><div class="page-head">${label('How it works', 'Recorded on Solana Devnet')}<h1>Two traders, one private room, one swap.</h1>
  <p class="lede">These are pictures of the live room during a real test swap of 1,000 Test-TECH v3 for 0.005 Test-SOL on 15 December 2026.</p>
  <p class="note">Two automated test wallets ran this recording. With Phantom, each signature opens as a prompt in your wallet. <a href="https://solscan.io/tx/${HOW_SIG}?cluster=devnet" target="_blank" rel="noopener noreferrer">View this swap on Solscan</a>.</p></div>
  <ol class="how-steps">${howSteps.map(([title, who, copy, shots], i) => `<li><div class="how-copy"><p class="eyebrow">${String(i + 1).padStart(2, '0')} · ${who}</p><h2>${title}</h2><p class="body">${copy}</p></div>
    <div class="how-shots">${shots.map(([file, alt]) => `<figure><img src="/walkthrough/${file}.png" width="430" height="860" loading="lazy" alt="${alt}"><figcaption>${alt}</figcaption></figure>`).join('')}</div></li>`).join('')}</ol>
  <div class="actions"><a class="btn dark" href="/desk.html">Open a room</a><a class="btn quiet" href="#/docs">Read the room guide</a></div></div>`;

// Blocks reads the real open offers from the room service. Rows link to the live room.
async function loadSettled() {
  const list = document.getElementById('settled-list');
  if (!list) return;
  const say = text => { list.innerHTML = `<li class="closed"><span class="what"><small>${text}</small></span></li>`; };
  try {
    const response = await fetch('/api/rooms', {method: 'POST', cache: 'no-store', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action: 'settled'})});
    if (!response.ok) throw Error();
    const {swaps} = await response.json();
    const rows = swaps.filter(s => /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(s.signature) && Number.isFinite(s.at));
    if (!rows.length) return say('No swap has settled yet.');
    const when = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'});
    list.innerHTML = rows.map(s => `<li><a href="https://solscan.io/tx/${s.signature}?cluster=devnet" target="_blank" rel="noopener noreferrer"><span class="token" aria-hidden="true">✓</span>
      <span class="what"><strong class="num">Private swap · ${when.format(new Date(s.at * 1000))} UTC</strong><small>${s.signature.slice(0, 8)}…${s.signature.slice(-8)} · two signatures, one transaction · amounts private</small></span>
      <span class="state open">Finalized</span><span class="go">Transaction</span></a></li>`).join('');
    const head = document.querySelector('#view h1');
    if (head) head.textContent = rows.length + ' private swaps settled through Opal Desk';
  } catch { say('The list did not answer. Reload to try again.'); }
}
const LIVE = {tech: ['tech.fun', 'Test-TECH v3', 'tech-fun'], bopzop: ['Bopzop', 'Test-BOPZOP', 'bopzop'], mermail: ['Mermail', 'Test-MER', 'mermail'], digitaldon: ['DigitalDon', 'Test-DON', 'digitaldon']};
async function loadOffers() {
  const list = document.getElementById('live-offers');
  if (!list) return;
  const say = text => { list.innerHTML = `<li class="closed"><span class="what"><small>${text}</small></span></li>`; };
  try {
    const response = await fetch('/api/rooms', {method: 'POST', cache: 'no-store', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action: 'offers'})});
    if (!response.ok) throw Error();
    const {offers} = await response.json();
    if (!document.getElementById('live-offers')) return;
    const rows = offers.filter(o => /^[a-f0-9]{32}$/.test(o.room) && /^[0-9.]{1,20}$/.test(o.qty) && LIVE[o.coin || 'tech'] && o.side === 'Sell');
    if (!rows.length) return say('No open offers right now. List your own, or invite one trader by link.');
    list.innerHTML = rows.map(o => { const [name, token, slug] = LIVE[o.coin || 'tech']; const qty = Number(o.qty).toLocaleString('en-US', {maximumFractionDigits: 6});
      return `<li><a href="/desk.html?offer=${o.room}"><img class="token" src="/projects/${slug}.png" width="40" height="40" alt="">
      <span class="what"><strong class="num">Sell ${qty} ${token}</strong><small>${name} · price agreed in the room, in SOL · Devnet</small></span>
      <span class="state open">Open</span><span class="go">Open offer</span></a></li>`; }).join('');
  } catch { say('The offer board did not answer. Reload to try again.'); }
}

const titles = {home: 'Opal Desk · Private swaps for tech.fun coins', blocks: 'Blocks', offer: 'Open offer', room: 'Open a room', invited: 'Invitation', quote: 'Quote review', sign: 'Before you sign', done: 'Simulated settlement', settled: 'Settled swaps', projects: 'Projects', launch: 'Launch', docs: 'Docs', how: 'How it works'};
const navOf = {how: 'how', blocks: 'blocks', offer: 'blocks', settled: 'settled', projects: 'projects', launch: 'launch', docs: 'docs'};
let timer = 0, lastKey = '', cleanup = [];
function paint(name, arg) {
  cleanup.forEach(stop => stop()); cleanup = [];
  view.innerHTML = views[name](arg);
  if (name === 'blocks') loadOffers();
  if (name === 'settled') loadSettled();
  document.title = titles[name] + (name === 'home' ? '' : ' · Opal Desk demo');
  document.body.dataset.view = name;
  for (const link of document.querySelectorAll('[data-nav]')) link.dataset.nav === navOf[name] ? link.setAttribute('aria-current', 'page') : link.removeAttribute('aria-current');
  if (name === 'home') { drawEmblem(document.getElementById('emblem')); home(); }
  if (name === 'quote' && !state.accepted) timer = setInterval(() => {
    const left = secondsLeft(), node = view.querySelector('[data-clock]');
    if (!left) render(true); else if (node) node.textContent = clock(left);
  }, 1000);
}
function render(keep) {
  clearInterval(timer);
  const [name, arg] = route();
  if (name === 'sign' && state.signed.buyer && state.signed.seller) { location.hash = '#/done'; return; }
  const key = name + (arg || ''), moved = key !== lastKey;
  const draw = () => { paint(name, arg); if (!keep && moved) { scrollTo(0, 0); if (lastKey) view.focus({preventScroll: true}); } lastKey = key; };
  // Interface transition between views: a short cross-fade, and the trade amounts carry over
  // from the offer row into the offer, quote and signature views.
  if (moved && lastKey && document.startViewTransition && !still.matches && !document.hidden) document.startViewTransition(draw); else draw();
}

view.addEventListener('click', event => {
  const target = event.target.closest('[data-role],[data-act],[data-demo]');
  if (!target) return;
  if (target.dataset.demo) {
    if (demoRole === target.dataset.demo) return;
    demoRole = target.dataset.demo; rememberSide(demoRole);
    const ticket = document.getElementById('ticket');
    ticket.innerHTML = demoTicket(); ticket.querySelector('.pair').classList.add('swap');
    for (const button of view.querySelectorAll('[data-demo]')) button.setAttribute('aria-pressed', String(button.dataset.demo === demoRole));
    return;
  }
  if (target.dataset.role) {
    if (state.role === target.dataset.role) return;
    state.role = target.dataset.role; render(true); view.querySelector('.pair.mine')?.classList.add('swap'); return;
  }
  const act = target.dataset.act;
  if (act === 'invite') { state = {...fresh('room'), invited: true, quotedAt: Date.now()}; return render(true); }
  if (act === 'copy') { navigator.clipboard?.writeText(SAMPLE_LINK).catch(() => {}); target.textContent = 'Copied'; target.classList.add('copied'); return; }
  if (act === 'accept') { state.accepted = true; location.hash = '#/sign'; return; }
  if (act === 'requote') { state.quotedAt = Date.now(); return render(true); }
  if (act === 'sign') { state.signed[state.role] = true; return render(true); }
});
// Entering a flow from the top starts a new demo trade.
document.addEventListener('click', event => {
  const link = event.target.closest('a[href="#/room"],a[href="#/blocks"],a[href="#/"]');
  bar.classList.remove('open'); menuButton.setAttribute('aria-expanded', 'false');
  if (!link || 'keep' in link.dataset) return;
  const href = link.getAttribute('href');
  state = fresh(href === '#/room' ? 'room' : 'offers');
  if (location.hash === href) render();
});
addEventListener('hashchange', () => render());
const bar = document.getElementById('bar'), menuButton = bar.querySelector('.menu-btn');
menuButton.addEventListener('click', event => { event.stopPropagation(); menuButton.setAttribute('aria-expanded', String(bar.classList.toggle('open'))); });

// Home page motion. One system: things rise once when they enter, the statement lights up word by
// word, and the room fragment follows the step being read. Without motion everything is simply shown.
function home() {
  const watch = (nodes, options, hit) => {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => hit(entry, observer)), options);
    nodes.forEach(node => observer.observe(node)); cleanup.push(() => observer.disconnect());
  };
  const moving = !still.matches && 'IntersectionObserver' in window;
  const statement = view.querySelector('[data-reveal]');
  statement.innerHTML = statement.textContent.split(' ').map(word => `<span>${word}</span>`).join(' ');
  if (moving) {
    view.classList.add('moving');
    watch([...view.querySelectorAll('.rise')], {threshold: .15}, (entry, observer) => { if (entry.isIntersecting) { entry.target.classList.add('in'); observer.unobserve(entry.target); } });
    // The statement follows the scroll position in both directions.
    const words = [...statement.children];
    const light = () => {
      const box = statement.getBoundingClientRect(), progress = Math.min(1, Math.max(0, (innerHeight * .85 - box.top) / (box.height + innerHeight * .35)));
      words.forEach((word, i) => word.classList.toggle('lit', i < progress * words.length));
    };
    addEventListener('scroll', light, {passive: true}); light(); cleanup.push(() => removeEventListener('scroll', light));
  } else { view.classList.remove('moving'); [...statement.children].forEach(word => word.classList.add('lit')); }
  const fragment = document.getElementById('fragment');
  if ('IntersectionObserver' in window) watch([...view.querySelectorAll('.steps li')], {rootMargin: '-45% 0px -45% 0px'}, entry => { if (entry.isIntersecting) { fragment.dataset.step = entry.target.dataset.step; view.querySelectorAll('.steps li').forEach(li => li.classList.toggle('now', li === entry.target)); } });
  else fragment.dataset.step = 3;
  cleanup.push(glyphField(view.querySelector('[data-field]')), traces(view.querySelector('[data-traces]')));
}

// Runs a canvas painter only while it is on screen, and holds one still frame for reduced motion.
function animate(canvas, draw, interval) {
  const ctx = canvas.getContext('2d');
  let visible = false, frame = 0, last = 0, time = 0;
  const paintNow = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    const density = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * density) || canvas.height !== Math.round(h * density)) { canvas.width = Math.round(w * density); canvas.height = Math.round(h * density); }
    ctx.setTransform(density, 0, 0, density, 0, 0); draw(ctx, w, h, time, still.matches);
    canvas.dataset.time = time.toFixed(2);
  };
  const tick = now => { if (now - last >= interval) { time += Math.min(now - last, 200) / 1000; last = now; paintNow(); } frame = requestAnimationFrame(tick); };
  const update = () => { cancelAnimationFrame(frame); last = performance.now(); paintNow(); if (visible && !document.hidden && !still.matches) frame = requestAnimationFrame(tick); };
  const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); }); seen.observe(canvas);
  const sized = new ResizeObserver(paintNow); sized.observe(canvas);
  still.addEventListener('change', update); document.addEventListener('visibilitychange', update);
  return () => { cancelAnimationFrame(frame); seen.disconnect(); sized.disconnect(); still.removeEventListener('change', update); document.removeEventListener('visibilitychange', update); };
}

// Opening artwork: two bands of light set in a grid of characters, like a quote board seen from far away.
function glyphField(canvas) {
  const glyphs = ' .·:+=tTT#', cell = 10, line = 15;
  const noise = (x, y, k) => { const s = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s); };
  return animate(canvas, (ctx, w, h, time) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#060607'); sky.addColorStop(.55, '#0c1826'); sky.addColorStop(1, '#172a3c');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.font = '10px ui-monospace,Menlo,Consolas,monospace'; ctx.textBaseline = 'top';
    const t = time * .22, beat = Math.floor(time * 2.5);
    for (let y = 0; y < h; y += line) for (let x = 0; x < w; x += cell) {
      const u = x / w, v = y / h, spread = .006 + .03 * u;
      const cool = Math.exp(-((v - (.58 + .15 * Math.sin(u * 3.1 + t))) ** 2) / spread);
      const warm = Math.exp(-((v - (.74 + .13 * Math.sin(u * 2.3 - t * .8 + 1.9))) ** 2) / (spread * 1.5));
      // Quieter on the left, where the headline sits.
      const level = Math.min(1, cool * .85 + warm * .8) * (.3 + .7 * noise(x, y, beat + Math.floor(u * 7))) * (.34 + .62 * u);
      if (level < .05) continue;
      const mix = warm / (warm + cool + 1e-6);
      ctx.fillStyle = `rgba(${Math.round(111 + 113 * mix)},${Math.round(160 + 8 * mix)},${Math.round(200 - 88 * mix)},${level.toFixed(2)})`;
      ctx.fillText(glyphs[Math.min(9, Math.floor(level * 16))], x, y);
    }
  }, 90);
}

// Closing artwork: a field of T characters in the emblem's own colours. Slow bands drift through it,
// it brightens around the pointer, and every press sends a ring across the field.
function traces(canvas) {
  const mark = document.createElement('canvas'); mark.width = 430; mark.height = 255; drawEmblem(mark);
  const section = canvas.parentElement, pointer = {x: -1, y: -1, seen: 0, on: 0}, rings = [];
  const glyphs = ' ··:-+tTT', cell = 13, line = 18;
  let clock = 0;
  const move = event => { const box = canvas.getBoundingClientRect(); pointer.x = event.clientX - box.left; pointer.y = event.clientY - box.top; pointer.seen = 1; };
  const leave = () => { pointer.seen = 0; };
  const press = event => { if (event.target.closest('a,button')) return; move(event); rings.push({x: pointer.x, y: pointer.y, at: clock}); if (rings.length > 4) rings.shift(); section.classList.add('pressed'); if (event.pointerType !== 'mouse') setTimeout(leave, 900); };
  section.addEventListener('pointermove', move); section.addEventListener('pointerleave', leave); section.addEventListener('pointerdown', press);
  const stop = animate(canvas, (ctx, w, h, time, fixed) => {
    clock = time;
    pointer.on += (pointer.seen - pointer.on) * .15;
    const back = ctx.createLinearGradient(0, 0, w * .15, h);
    back.addColorStop(0, '#1d2a6b'); back.addColorStop(.5, '#3b2f86'); back.addColorStop(1, '#16566a');
    ctx.fillStyle = back; ctx.fillRect(0, 0, w, h);
    const cx = w / 2, cy = h * .42, size = Math.min(w * .44, 260);
    ctx.font = '600 13px ui-monospace,Menlo,Consolas,monospace'; ctx.textBaseline = 'top';
    const live = rings.filter(ring => time - ring.at < 2.6);
    canvas.dataset.rings = live.length;
    for (let y = 4; y < h; y += line) for (let x = 3; x < w; x += cell) {
      const u = x / w, v = y / h;
      let level = .16 + .2 * (.5 + .5 * Math.sin(u * 9 + v * 5 - time * .5)) * (.5 + .5 * Math.sin(v * 7 - u * 3 + time * .3));
      if (!fixed) {
        const dx = x - pointer.x, dy = y - pointer.y;
        level += .75 * pointer.on * Math.exp(-(dx * dx + dy * dy) / 26000);
        for (const ring of live) { const age = time - ring.at, d = Math.hypot(x - ring.x, y - ring.y) - age * 520; level += .95 * (1 - age / 2.6) * Math.exp(-d * d / 2600); }
      }
      // Keep the emblem clear.
      level *= Math.min(1, Math.hypot(x - cx, (y - cy) * 1.25) / (size * .62)) ** 3;
      if (level < .08) continue;
      level = Math.min(1, level);
      const hue = 225 + 73 * Math.sin(u * 3.2 + v * 1.6 + time * .12) + 24 * Math.cos(v * 4);
      ctx.fillStyle = `hsla(${hue.toFixed(0)},85%,${(62 + 26 * level).toFixed(0)}%,${(.18 + .82 * level).toFixed(2)})`;
      ctx.fillText(glyphs[Math.min(8, Math.floor(level * 9))], x, y);
    }
    ctx.drawImage(mark, cx - size / 2, cy - size * 255 / 860, size, size * 255 / 430);
  }, 33);
  return () => { stop(); section.removeEventListener('pointermove', move); section.removeEventListener('pointerleave', leave); section.removeEventListener('pointerdown', press); };
}

// The Opal emblem: the same folded iridescent band as the site mark, drawn once on a clear canvas
// and fitted inside it so no edge is cut off at any width.
function drawEmblem(canvas) {
  const ctx = canvas?.getContext('2d');
  if (!ctx) return;
  const tau = Math.PI * 2, faces = [];
  const point = (u, v) => {
    const radius = 111 + 17 * Math.cos(3 * u + .4), tube = 36 + 16 * Math.sin(2 * u - .5);
    const x = (radius + tube * Math.cos(v)) * Math.cos(u), y = (radius + tube * Math.cos(v)) * Math.sin(u);
    const z = .8 * tube * Math.sin(v) + 47 * Math.sin(2 * u + .6);
    const tilted = y * .52 - z * .854, depth = y * .854 + z * .52, scale = 2.03 * 600 / (600 - depth);
    return [(x * .94 + tilted * .342) * scale, (tilted * .94 - x * .342) * scale, depth];
  };
  for (let i = 0; i < 164; i++) for (let j = 0; j < 52; j++) {
    const u = i * tau / 164, v = j * tau / 52;
    const pts = [point(u, v), point(u + tau / 164, v), point(u + tau / 164, v + tau / 52), point(u, v + tau / 52)];
    const shine = Math.pow(Math.max(0, Math.cos(v - .9 * Math.sin(u) - 1)), 7), rib = Math.sin(34 * u + 4 * Math.sin(v)) * .5 + .5;
    const hue = 225 + 73 * Math.sin(u * 1.6 + v * .65) + 24 * Math.cos(2 * v), light = 22 + 25 * (.5 + .5 * Math.sin(v + u)) + 38 * shine + 8 * rib;
    faces.push({pts, z: (pts[0][2] + pts[1][2] + pts[2][2] + pts[3][2]) / 4, color: `hsl(${hue} 47% ${light}%)`});
  }
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const {pts} of faces) for (const [x, y] of pts) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  const fit = .92 * Math.min(canvas.width / (right - left), canvas.height / (bottom - top));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2); ctx.scale(fit, fit); ctx.translate(-(left + right) / 2, -(top + bottom) / 2);
  faces.sort((a, b) => a.z - b.z);
  for (const {pts, color} of faces) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
    ctx.closePath(); ctx.fillStyle = ctx.strokeStyle = color; ctx.lineWidth = .85; ctx.fill(); ctx.stroke();
  }
}

// Consent notice: shown until a choice is saved, and again from "Cookie settings" in the footer.
const notice = document.getElementById('consent');
function showNotice(open) { notice.hidden = !open; if (open) notice.querySelector('button').focus({preventScroll: true}); }
document.addEventListener('click', event => {
  const choice = event.target.closest('[data-consent]')?.dataset.consent;
  if (!choice) return;
  if (choice === 'open') return showNotice(true);
  store.set(CONSENT, JSON.stringify({optional: choice === 'accept', at: Date.now()}));
  if (choice === 'accept') store.set(SIDE, demoRole); else store.drop(SIDE);
  showNotice(false);
});
notice.hidden = consent() !== null;

render();
