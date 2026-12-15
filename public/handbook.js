const handbook = {
  docs: {
    title:'Room guide', intro:'Find a counterparty on the board or invite someone directly. Both paths lead to a wallet-signed Devnet quote.',
    sections:[
      ['Offer a coin you hold','Opal trades coins launched on tech.fun. In <a href="/desk.html">the quote room</a>, connect your wallet. The page reads how much of each coin and how much SOL the wallet holds. Choose the coin, enter a quantity up to what you hold (six decimal places at most) and set your asking total in SOL. The field starts at a reference value taken from the real coin’s market price. Only a wallet that holds a coin opens an offer. Everyone else buys by answering one.'],
      ['Invite a trader or list the offer','Invite only is the default. Keep the owner link private and send the separate trader invitation to your buyer. Or choose Public offer board to publish coin side and quantity. The first other wallet to claim a listed offer takes the only seat in the room. A claim moves no funds. For listed offers Opal stores the room key and can read the quote. A room expires after 24 hours.'],
      ['Agree on the price','The buyer sees the asking total and the reference value. One click takes that price, or the buyer names another total. The seller has five minutes to accept or decline. A declined or expired total moves no funds and can be replaced. Acceptance locks the terms. It is not a payment.'],
      ['Set up your payment','After acceptance, “Connect and set up my payment” takes each side through setup. Your wallet asks for two messages that unlock your private balance, a one-time registration if the wallet is new, and the deposit you still need. You confirm the exact deposit amount on the page first. The deposit into your own private balance is public on Solscan. The SOL buyer also needs public SOL for fees.'],
      ['Sign the shared swap','Check the mint, amount and recipient. The SOL buyer signs the shared transaction first, then the token seller signs the same message within about a minute. If that minute passes, nothing moves and the buyer signs again. You can reload or come back later in the same room and continue at the step that is open. <a href="#security">Read the security checks</a>'],
      ['Receipt and withdrawal','After finalization both sides see the same transaction signature and their own private balance. What you received stays in your private Opal balance until you choose “Withdraw to my wallet”. A withdrawal sends it to your public wallet and is visible on-chain. If the balance still shows the old amount, the privacy indexer is catching up. Do not pay or deposit again.'],
      ['What is live and what is an example','Open offers on <a href="#blocks">Blocks</a> and the list of settled swaps come from the live Devnet service. The Projects directory and the buyer and seller example on the start page illustrate the idea. Use the room for a real Devnet swap.']
    ]
  },
  security: {
    title:'Security basics',intro:'Check these details in your own wallet before authorizing a private swap.',
    sections:[
      ['Confirm the network and token','The room runs on Solana Devnet with test tokens that stand in for tech.fun coins: Test-TECH v3 <code>B3aYsuScvVrbCxSDBY1jzPpCmmDkKBco5Wjm8GAZ2esk</code>, Test-BOPZOP <code>BjeG7p98TGZezMhsFPSFw2DjD5LDRU1p5LbWRqtHgpoe</code>, Test-MER <code>HRbvrywme9Kj6eni5XFEy6kXbJWhZ4Qqep1yn3LbCG4J</code> and Test-DON <code>5iJuaDdWG2t4PW1qjV5Kvjie4JroVvaiXYFLwztp5re</code>. They have no market value. The room shows the mint of its coin. Match the entire address. Different tokens can share a ticker.'],
      ['Protect both room links','The link contains an access credential and the room decryption key. Share only the trader invitation, directly with your intended counterparty. If either link reaches the wrong person, abandon that room and create a new one.'],
      ['Review both sides','Check what you send, what you receive, and which wallet receives each asset. The room prepares both payments in one transaction. Both signatures are required. Reject an unexpected network, mint, amount or recipient.'],
      ['Understand visibility','The room encrypts quote terms. The service can observe wallet identities, timing and activity. A finalized swap has a public transaction signature. Each participant reads their own private balance. <a href="#privacy">Read the privacy policy</a>'],
      ['Test scope','Swaps on Devnet have been completed with a Wallet Standard test adapter, with the Phantom browser extension and with the Phantom mobile app on a second device. Withdrawals have run with the test adapter. Solflare, withdrawals with Phantom and an independent security review before any mainnet use remain open. Use test assets only.']
    ]
  },
  policies: {
    title:'Website policies',intro:'How to use this independent Opal Desk preview.',
    sections:[
      ['Sample projects','Project names identify examples in the interface. Listings do not indicate a partnership, endorsement or commitment from a project team.'],
      ['External services','Launch opens the official tech.fun studio. Its submission, voting and wallet-signing rules apply.'],
      ['Responsible use','Use fictional details when testing. Share the public preview link if you want another person to explore the interface. The sample board is local to your tab. Private room links work across devices.']
    ]
  },
  privacy: {
    title:'Privacy policy',intro:'How the sample board and private rooms handle information.',
    sections:[
      ['Public requests','Publishing a request lists the side and quantity on the board. The service stores the room key to admit the first separate wallet that claims it and can read that room’s terms. Choose Invite only for a link-held key.'],
      ['Private rooms','Your browser encrypts the order side, quantity and total price. Vercel receives requests. Neon stores ciphertext, hashed role credentials, deadlines and agreement status. Links contain the decryption key and grant role access. Room access expires after 24 hours. Expired records are removed on subsequent room creation. Hosting logs and backups may have separate retention.'],
      ['Demo inputs','Opal processes quantities, quote prices on the sample board in browser memory. Reloading clears your changes. The role switch simulates visibility and offers no confidentiality guarantee.'],
      ['Website delivery','Vercel hosts the preview. Serving a page can expose technical request data, including an IP address, to the host. <a href="https://vercel.com/legal/privacy-notice" target="_blank" rel="noopener">Vercel privacy notice</a>'],
      ['External links','If you open an external site, your browser connects to its provider. Its privacy policy applies there.']
    ]
  },
  cookies: {
    title:'Cookie policy',intro:'Storage and measurement in this preview.',
    sections:[
      ['Application storage','The Opal frontend sets no application cookies and does not store quotes in local storage. Demo state lasts until you reload or close the tab.'],
      ['Usage metrics','Desk metrics are counts and totals calculated from the sample blocks in this tab. The frontend does not send these figures to an analytics service.'],
      ['Browser controls','Use your browser’s site-data settings to inspect or clear stored website data. External sites may use cookies under their own policies.']
    ]
  },
  terms: {
    title:'Terms of use',intro:'Scope of the Opal Desk demonstration.',
    sections:[
      ['Purpose','Use this preview to evaluate the interface and test workflows with sample data. Displayed prices are illustrations.'],
      ['Private agreements','Acceptance in a shared room is a nonbinding expression of interest. Each wallet separately authorizes settlement on Devnet.'],
      ['Demo transactions','On the sample board, a quote, acceptance or swap receipt records a simulated action in this tab. It does not create an order with another person, an obligation to deliver tokens or an on-chain transfer.'],
      ['User inputs','Only enter information you can share in a demo. Keep recovery phrases, private keys and confidential trading intentions out of all fields.']
    ]
  }
};
function sessionMetrics(){
  const accepted=blocks.filter(block=>block.stage==='Accepted');
  return [
    ['Projects',assets.length,'Distinct sample tokens available on the desk.'],
    ['Blocks',blocks.length,'All sample blocks, including those you create during this session.'],
    ['Accepted quotes',accepted.length,'Blocks whose owner has accepted a demo quote.'],
    ['Quoted value',fmt(accepted.reduce((sum,b)=>sum+b.qty*b.price,0))+' SOL','Sum of quantity × accepted unit price across accepted blocks. This measures simulated agreements.']
  ];
}
function metricStrip(){
  return '<dl class="metric-strip">'+sessionMetrics().map(([name,value])=>'<div><dt>'+name+'</dt><dd>'+value+'</dd></div>').join('')+'</dl>';
}
function showReference(page){
  const isMetrics=page==='metrics';
  const info=isMetrics?{title:'Desk metrics',intro:'Sample activity in this browser tab. Reload to reset the session.',sections:sessionMetrics().map(([name,,definition])=>[name,definition])}:handbook[page];
  $('title').textContent=info.title;
  $('subtitle').textContent=info.intro;
  $('introAction').replaceChildren();
  $('workspace').innerHTML=(isMetrics?metricStrip():'')+((page==='docs'||page==='security')?'<div class="doc-links"><a href="#docs">Room guide</a><a href="#security">Security basics</a><a href="#privacy">Privacy policy</a></div>':'')+'<article class="reading-surface">'+info.sections.map(([title,copy])=>'<section><h2>'+title+'</h2><p>'+copy+'</p></section>').join('')+'</article>';
}
