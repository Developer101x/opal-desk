# Glossary

**Block.** A fixed amount of one coin offered as a single trade, for one total in SOL.

**Room.** The private space where two wallets agree on a block. A room has one seller and one buyer.

**Seat.** One of the two places in a room: the owner, who created it, and the guest, who was invited or took the offer. Each seat is a secret that only its browser holds. The room service keeps a hash of it ([service reference](api.md#credentials)).

**Invitation link.** A link to an invite-only room. The part after `#` is the room key. Anyone holding the full link can read the quote.

**Public offer.** A block listed for anyone to take. Coin, side and quantity are public. The first separate wallet to claim it becomes the counterparty.

**Quote.** A total in SOL for the block. Each new quote has a revision number, and an acceptance applies to one exact revision.

**Reference price.** What the real coin trades for on mainnet, shown next to the price field as a guide. It is public market data. It sets no price in a room.

**Price impact.** What a trade does to a pool's price. A pool pays less for every further coin sold into it, so part of a large block's value stays in the pool. A room has one agreed total for the whole block and does not touch the pool. The site estimates the difference from a real pool's depth (`public/impact.js`).

**Public balance.** What the wallet holds on chain, visible to everyone. It pays transaction fees.

**Private balance.** What the wallet holds inside Solana Privacy Rings. Only the wallet's keys can spend it. A swap pays from the private balance.

**Deposit.** Moving funds from the public balance to the private balance. Public on chain.

**Private payment.** One side's half of the swap, built and proven in that side's browser. The other browser checks its recipient, coin and amount against the agreed terms before anything is signed. The code calls it a leg.

**Withdrawal.** Moving funds from the private balance back to the public wallet. Public on chain.

**Shared swap.** One Solana transaction that carries both payments and needs both signatures. Both payments settle together or not at all.

**Signature (transaction).** The identifier of the finalized swap. Both traders see the same one and can look it up in an explorer.

**Time to sign.** How long a signature on the shared swap can still settle: 150 blocks after it was made, about half a minute. After that the signature is void, and nothing can move with it.

**Cancellation.** Either side can stop an accepted swap. From then on the room takes no payment and no signature, and each wallet withdraws what it deposited. A wallet that has already signed waits until its time to sign has passed.

**Relay.** The part of the service that passes a wallet's requests on to Solana Privacy Rings, so the provider's key stays on the server. It checks that the request comes from a seat in a room and counts requests per wallet.

**Devnet.** Solana's test network. Tokens there have no value.

**Free test tokens.** Test coins a visitor can take in the quote room to try selling. A faucet program on Devnet mints them. The visitor's wallet alone signs and pays the fee, and Opal holds no key for it.

**Kill switch.** A setting that makes the room service refuse new trading within seconds, without a redeploy.

**Early access.** A list of wallets that may trade during a first phase, together with a cap on trade size. It applies to a future mainnet phase only.
