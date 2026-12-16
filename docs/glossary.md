# Glossary

**Block.** A fixed amount of one coin offered as a single trade, for one total in SOL.

**Room.** The private space where two wallets agree on a block. A room has one seller and one buyer.

**Invitation link.** A link to an invite-only room. The part after `#` is the room key. Anyone holding the full link can read the quote.

**Public offer.** A block listed for anyone to take. Coin, side and quantity are public. The first separate wallet to claim it becomes the counterparty.

**Quote.** A total in SOL for the block. Each new quote has a revision number, and an acceptance applies to one exact revision.

**Public balance.** What the wallet holds on chain, visible to everyone. It pays transaction fees.

**Private balance.** What the wallet holds inside Solana Privacy Rings. Only the wallet's keys can spend it. A swap pays from the private balance.

**Deposit.** Moving funds from the public balance to the private balance. Public on chain.

**Withdrawal.** Moving funds from the private balance back to the public wallet. Public on chain.

**Shared swap.** One Solana transaction that carries both payments and needs both signatures. Both payments settle together or not at all.

**Signature (transaction).** The identifier of the finalized swap. Both traders see the same one and can look it up in an explorer.

**Devnet.** Solana's test network. Tokens there have no value.

**Kill switch.** A setting that makes the room service refuse new trading within seconds, without a redeploy.

**Early access.** A list of wallets that may trade during a first phase, together with a cap on trade size. It applies to a future mainnet phase only.
