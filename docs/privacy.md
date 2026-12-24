# Privacy model

Opal Desk makes the **price** of a trade private between the two traders. It does not hide that a trade happened or who took part. This page says exactly who can see what, so nobody has to guess.

## At a glance

| Item | Who can see it |
| --- | --- |
| Quote in an invite-only room | Anyone holding a room link. The key is in the link fragment |
| Quote in a public offer | The two traders and the service, which keeps the room key |
| Coin, side and quantity of a public offer | Everyone |
| Deposits and withdrawals | Everyone, on chain |
| Swap transaction | The signing wallets and the program call are public on chain. Amounts are not shown |
| Wallet addresses, timing of room actions and relay requests, and whether a side cancelled an accepted swap | The service |
| Your IP address | The companies your browser talks to: Vercel, and on Devnet a public Solana node and a file server. See [below](#companies-in-between) |

## Invite-only rooms

The browser creates a room key and puts it in the part of the invitation link after `#`. Browsers do not send that part to any server. Terms and quotes are encrypted with it in the browser, with AES-GCM, before they reach the room service. The service stores ciphertext and cannot read the total.

What follows from that:

- **The link is the secret.** Anyone who gets the full link can read the quote. Send it over a channel you trust, and do not paste it into an issue or a screenshot.
- The service still sees which wallets acted in the room and when. It also sees when a side cancels an accepted swap, because from then on it refuses payments and signatures for that room. It does not see whether or how much that side had deposited for it. The deposit and the withdrawal themselves are public on chain.
- To limit how much of the privacy provider's quota one wallet can use, the relay counts each wallet's requests per minute. It keeps a hash of the wallet address, the minute and the count for five minutes, and nothing about what was requested.
- The room page sends no referrer, and the site loads no third-party scripts or analytics that could capture the link.

## Public offers

A public offer has to be discoverable, so the coin, the side and the quantity are public. A stranger has no link, so the service keeps the room key and hands it to the wallet that claims the offer. That means the service can read the quote in a public offer. Use an invite-only room when that matters.

## On chain

- **Deposits and withdrawals are ordinary public transfers** between a wallet and the privacy program. Their amounts are visible.
- **The swap is one transaction** signed by both wallets. An explorer shows the two signers and the call to the privacy program. It does not show the amounts.
- Someone who watches both a deposit and a later withdrawal of similar size can guess at a link between them. Deposit and withdraw in amounts and at times that do not line up exactly if that matters to you.

## Companies in between

- **Vercel** runs the site and the service, so what the service can see passes through its machines. It also sees each visitor's IP address. Opal's own code does not read or store IP addresses.
- **Neon** runs the database, in Frankfurt. It holds what the service stores: ciphertext, wallet addresses and times, and for public offers the room key.
- **Helius** answers the requests about private balances. The service forwards them, so Helius sees Opal's server and not your IP address.
- **A public Solana node** (`api.devnet.solana.com`) answers your browser directly on Devnet. It sees your IP address together with the wallet address whose balance or transaction the page asks for. On mainnet the service would forward these requests as well.
- **A file server on CloudFront** hands your browser the signed security policy of the private balance service. It sees your IP address and nothing about your wallet or the room.

## What Opal cannot do

- It cannot move funds. Funds move only when a wallet signs, and no server key can sign for a user.
- It cannot change agreed terms without the browsers noticing: each side checks the other's proven payment against the accepted quote before the wallet prompt.

## What is still open

- The service does not yet check that a seller holds what a public offer lists. The page does.
- A cap on trade size can only be enforced in the page and the settlement bundle today, because the service never sees the total in an invite-only room. Enforcing it in the service would mean sending the total in clear, which would change this page. That decision is listed in the [readiness checklist](mainnet/READINESS.md).
- The privacy claims here are in scope for the independent review ([question 7](mainnet/AUDIT-SCOPE.md)). Until that review is done, treat them as the design, not as a verified result.
