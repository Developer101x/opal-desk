const handbook = {
  docs: {
    title:'Room guide', intro:'Find a counterparty on the board or invite someone directly. Both paths lead to a wallet-signed Devnet quote.',
    sections:[
      ['Before you start','Everything here runs on Solana Devnet, a test network whose coins have no value, so a swap costs nothing. Set your wallet to Devnet. In Phantom: Settings, Developer Settings, Testnet Mode. Then get free Devnet SOL from <a href="https://faucet.solana.com" target="_blank" rel="noopener noreferrer">faucet.solana.com</a>. About 0.01 SOL covers the fees, and a buyer also needs the price. Test tokens are free as well: in <a href="/desk.html">the quote room</a>, a wallet that holds none of a coin can take 1,000 of them with one signature. Then offer them, or take an open offer on <a href="#blocks">Blocks</a>. A swap needs two wallets at the same time: another person, or a second browser with a wallet of its own.'],
      ['Offer a coin you hold','Opal trades coins launched on tech.fun. In <a href="/desk.html">the quote room</a>, connect your wallet. The page reads how much of each coin and how much SOL the wallet holds. Choose the coin, enter a quantity up to what you hold (six decimal places at most) and set your asking total in SOL. The field starts at a reference value taken from the real coin’s market price. Only a wallet that holds a coin opens an offer. Everyone else buys by answering one.'],
      ['Invite a trader or list the offer','Invite only is the default. Keep the owner link private and send the separate trader invitation to your buyer. Or choose Public offer board to publish coin side and quantity. The first other wallet to claim a listed offer takes the only seat in the room. A claim moves no funds. A taker who sends no offer for ten minutes gives the seat up, and the offer is listed again. For listed offers Opal stores the room key and can read the quote. A room expires after 24 hours.'],
      ['Agree on the price','The buyer sees the asking total and the reference value. One click takes that price, or the buyer names another total. The seller has five minutes to accept or decline. A declined or expired total moves no funds and can be replaced. Acceptance locks the terms. It is not a payment.'],
      ['Set up your payment','After acceptance, “Connect and set up my payment” takes each side through setup. Your wallet asks for two messages that unlock your private balance, a one-time registration if the wallet is new, and the deposit you still need. You confirm the exact deposit amount on the page first. The deposit into your own private balance is public on Solscan. The SOL buyer also needs public SOL for fees.'],
      ['Sign the shared swap','Check the mint, amount and recipient. The SOL buyer signs the shared transaction first, then the token seller signs the same message within about 30 seconds. The page counts them down. If the time passes, nothing moves and the buyer signs again. You can reload or come back later in the same room and continue at the step that is open. <a href="#security">Read the security checks</a>'],
      ['Receipt and withdrawal','After finalization both sides see the same transaction signature and their own private balance. What you received stays in your private Opal balance until you choose “Withdraw to my wallet”. A withdrawal sends it to your public wallet and is visible on-chain. While it says “Updating…”, the privacy service is catching up. Do not pay or deposit again.'],
      ['If the swap does not happen','Until you sign the shared swap, you can open “Stop this swap” and choose “Cancel and take my deposit back”. That ends the swap for both sides. Your private balance goes back to your public wallet after you confirm the amount. The other side sees that the swap was cancelled and gets the same button for its own deposit. If you already signed, wait until the time to sign has passed. A room closes after 24 hours. A deposit you left in it stays in your private balance. It pays for your next swap with the same coin, or comes back when you cancel that swap.'],
      ['What is live and what is an example','Open offers on <a href="#blocks">Blocks</a> and the list of settled swaps come from the live Devnet service. The buyer and seller example on the start page repeats the figures of one finalized test swap. Use the room for a Devnet swap of your own.'],
      ['Questions and problems','Report a bug or ask a question in the <a href="https://github.com/Developer101x/opal-desk/issues" target="_blank" rel="noopener noreferrer">GitHub issues</a> or write to <a href="https://x.com/OpalDeskApp" target="_blank" rel="noopener noreferrer">@OpalDeskApp on X</a>. Never post a room link, a recovery phrase or a private key.']
    ]
  },
  security: {
    title:'Security basics',intro:'Check these details in your own wallet before authorizing a private swap.',
    sections:[
      ['Confirm the network and token','The room runs on Solana Devnet with test tokens that stand in for tech.fun coins: Test-TECH v3 <code>B3aYsuScvVrbCxSDBY1jzPpCmmDkKBco5Wjm8GAZ2esk</code>, Test-BOPZOP <code>BjeG7p98TGZezMhsFPSFw2DjD5LDRU1p5LbWRqtHgpoe</code>, Test-MER <code>HRbvrywme9Kj6eni5XFEy6kXbJWhZ4Qqep1yn3LbCG4J</code> and Test-DON <code>5iJuaDdWG2t4PW1qjV5Kvjie4JroVvaiXYFLwztp5re</code>. They have no market value. The room shows the mint of its coin. Match the entire address. Different tokens can share a ticker.'],
      ['Protect both room links','The link contains an access credential and the room decryption key. Share only the trader invitation, directly with your intended counterparty. If either link reaches the wrong person, abandon that room and create a new one.'],
      ['Review both sides','Check what you send, what you receive, and which wallet receives each asset. The room prepares both payments in one transaction. Both signatures are required. Reject an unexpected network, mint, amount or recipient.'],
      ['Understand visibility','The room encrypts quote terms. The service can observe wallet identities, timing and activity. A finalized swap is public on Solana: anyone can see the two wallets that signed it, but not the amounts. Deposits and withdrawals are public with their amounts. Each participant reads only their own private balance. <a href="#privacy">Read the privacy policy</a>'],
      ['Test scope','Swaps on Devnet have been completed with a Wallet Standard test adapter, with the Phantom browser extension and with the Phantom mobile app on a second device. Withdrawals have run with the test adapter. Solflare, withdrawals with Phantom and an independent security review before any mainnet use remain open. Use test assets only.'],
      ['Read the code','The site, the quote room, the settlement code and its tests are public on <a href="https://github.com/Developer101x/opal-desk" target="_blank" rel="noopener noreferrer">GitHub</a>. Public code is not a security review.']
    ]
  },
  policies: {
    title:'Website policies',intro:'What Opal Desk is, who runs it and how to use it.',
    sections:[
      ['Who runs Opal Desk','Opal Desk is an independent project. Its code is published by <a href="https://github.com/Developer101x/opal-desk" target="_blank" rel="noopener noreferrer">Developer101x on GitHub</a> and its account on X is <a href="https://x.com/OpalDeskApp" target="_blank" rel="noopener noreferrer">@OpalDeskApp</a>. It is not operated by or affiliated with tech.fun.'],
      ['Project names','Project names and logos belong to their projects. They show which coin a Devnet test token stands in for. A listing does not indicate a partnership, an endorsement or a commitment from a project team.'],
      ['External services','Launch opens the official tech.fun studio. Its submission, voting and wallet-signing rules apply there. Transaction links open Solscan.'],
      ['Responsible use','Use a wallet set to Devnet and test tokens only. Keep room links private. Anyone who holds one can act in that role.']
    ]
  },
  privacy: {
    title:'Privacy policy',intro:'What the site and the room service handle, and for how long.',
    sections:[
      ['Private rooms','Your browser encrypts the side, quantity, price and the prepared payment parts before it sends them. The key is in the room link and is not sent to the service. The service stores the encrypted data, hashed role credentials, the public wallet addresses of both traders, deadlines, the agreement status and whether a side cancelled the swap.'],
      ['Public offers','A listed offer publishes coin, side and quantity. The service also stores its room key to admit the first wallet that takes it, so the service can read the terms of that room.'],
      ['How long room data is kept','A room closes after 24 hours. Its records are deleted when the next room is created after that. Backups at the hosting providers can last longer.'],
      ['Settled swaps','The public list keeps the transaction signature and the time. The service also keeps the room number with it, so that a swap is listed once. This entry stays. It holds no coin, amount or wallet address. The transaction itself is public on Solana.'],
      ['Providers','Vercel hosts the site and the service. Neon hosts the database. Helius answers the private balance requests, which the service forwards. Your browser also contacts a public Solana Devnet node and a file server with the security policy of the private balance service. These providers can see technical request data such as an IP address. <a href="https://vercel.com/legal/privacy-notice" target="_blank" rel="noopener noreferrer">Vercel privacy notice</a>'],
      ['Analytics','Opal Desk uses no analytics, advertising or tracking service.'],
      ['Contact','Send privacy questions to <a href="https://x.com/OpalDeskApp" target="_blank" rel="noopener noreferrer">@OpalDeskApp on X</a>.']
    ]
  },
  cookies: {
    title:'Cookie policy',intro:'What Opal Desk stores in your browser.',
    sections:[
      ['Cookies','Opal Desk sets no cookies.'],
      ['Storage the room needs','The room keeps the name of the wallet app you chose until you close the tab. It also keeps registrations, deposits and withdrawals that are sent but not confirmed yet, swap signatures that expired, the signature of a finished swap, and whether you took your funds out of a room. This lets you reload without paying twice.'],
      ['Browser controls','Clear the site data in your browser to remove these entries. Wait until a pending deposit or withdrawal is confirmed before you do. External sites may use cookies under their own policies.']
    ]
  },
  terms: {
    title:'Terms of use',intro:'What you can expect from this Devnet preview.',
    sections:[
      ['Purpose','Opal Desk is a preview for testing two-party swaps on Solana Devnet. The test tokens have no market value. Prices of real coins are shown as a reference only and are not an offer or advice.'],
      ['Agreements in a room','Accepting a total locks the terms in that room. It does not oblige either side to settle. Each wallet authorizes its own deposits and the shared swap.'],
      ['Availability','The preview is provided as it is. It can change, pause or lose room data. Solana Devnet can be reset at any time.'],
      ['Your responsibility','Check mint, amount and recipient in your wallet before you sign. Never enter a recovery phrase or a private key. Do not send real funds to any address shown here.']
    ]
  }
};
