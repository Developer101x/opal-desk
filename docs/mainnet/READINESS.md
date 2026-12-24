# Opal Desk mainnet readiness

Status on 16 December 2026: **not ready for real funds.** Opal Desk runs on Solana Devnet with test tokens. This checklist lists what has to be true before a mainnet room can move real SOL or tokens. Each item needs evidence (a link, a test run or a signed-off document) before it is ticked.

Two gates come from the project brief and cannot be skipped. One is an independent security review. The other is a real-funds rollout that the founder explicitly approves in writing. Until both are done, mainnet stays locked in code:

- `settlement/network.mjs` keeps `MAINNET_RELEASE_APPROVED = false`, so the browser refuses mainnet before any wallet prompt.
- `api/_network.py` keeps `MAINNET_RELEASE_APPROVED = False`. A deployment also needs `OPAL_MAINNET_RELEASE=approved-real-funds`, so the service refuses mainnet as well.

Changing either flag is a release decision, not a code cleanup. Do it in its own reviewed commit that links the audit report and the written approval.

## 1. Gates

- [ ] Independent security review of the Opal code in [AUDIT-SCOPE.md](AUDIT-SCOPE.md) is complete. Every critical and high finding is fixed and re-checked by the reviewer.
- [ ] The founder has approved the real-funds rollout in writing: the date, the trade-size cap for the first phase and who may trade.
- [ ] Legal and operator details are settled: who operates the service, Terms of Use, Privacy Policy, Cookie Policy, and the jurisdictions where it is offered. The operator details are still open.
- [ ] A code licence decision has been made. The README says no licence has been granted yet.

## 2. Dependencies

- [x] Solana Privacy Rings is live on mainnet. Helius announced it on 10 November 2026. The programs were audited by Certora, ZK Security and OtterSec. Formal verification is due by the end of 2026. Sources: [Helius blog](https://www.helius.dev/blog/solana-privacy-rings), [addresses](https://www.helius.dev/docs/privacy/addresses).
- [x] The program IDs are the same on Devnet and mainnet: `ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW` (privacy) and `regy3WAeRXMYuMYxr5iK3Bf9Arr3PcxGxyzAddbiqDQ` (user registry). The SDK includes a signed mainnet TEE policy (`SignedTeePolicy.forNetwork('mainnet')`).
- [x] **Token support confirmed on chain (16 Dec 2026).** The mainnet Privacy Rings protocol config allows anyone to create a new SPL interface, so the first deposit of TECH, BOPZOP or MER creates it (one extra rent cost, paid once by that depositor). All three are classic SPL Token mints with 9 decimals. Re-run `node settlement/check-token-support.mjs https://api.mainnet-beta.solana.com` before launch; Helius could make creation permissioned later.
- [ ] Upgrade `@heliuslabs/spr` to a release Helius supports for mainnet. Partly done on 19 December 2026: upgraded from `0.9.0-alpha` to `0.10.0-alpha`, because the Devnet program was updated on 16 December and rejected swaps built with the old version (program error 7091). A two-wallet Devnet swap with the new version finalized ([transaction](https://solscan.io/tx/2vVJBv5S34CVTGSzreWLxB976Jds21p4Rf47GfVrUpXYunFX5kQTjBcgWTp7paA4zt8RqrA2YrKhBujycHAxqv39?cluster=devnet)). The package ships no changelog, so what changed was not read. Helius redeployed the Devnet program again on 22 December and published `0.10.1-alpha` on 23 December. A swap built with `0.10.0-alpha` finalized against that program on 24 December ([transaction](https://solscan.io/tx/4Eb7QcJ8cM8NKxjh8wZyNQFc3am3BBPXznLcyZhE8tDAqXr6AM4quyamUUJ3qH2mx2XdQ5rnrHyv9K9fcqigfZTe?cluster=devnet)). Comparing the two packages shows changes for ring instructions and for proofs that carry the owner's signature inside, and the swap uses neither. Upgraded to `0.10.1-alpha` on 24 December after two test wallets had swapped and withdrawn ([transaction](https://solscan.io/tx/2jd67BHGpJRUttty3gSLqXNk8KQtUfZpFmPr4VQcNtwYHAPSq3Ptus5mLXGF8uAMZi72Z8LLxtBEoma5pp1KuMMj?cluster=devnet)) and finished an interrupted swap with it ([transaction](https://solscan.io/tx/qf2LeRSqEUhKwTRVCjSoCqpBwaQuf36zQP1ozrLFdnwznA7NSdBtTh73rQscrFQk7gYFZ8qbPsRGDEeFV54eeBW?cluster=devnet)). A daily check now reports such updates (`scripts/check-devnet-program.mjs`). Still open: confirm with Helius which release is supported for mainnet, and repeat the swap with Phantom and Solflare.
- [ ] Get a Helius plan and a mainnet API key with rate limits that fit the expected traffic. Store it as `HELIUS_MAINNET_API_KEY` in the mainnet deployment only.
- [x] Dedicated mainnet RPC for the browser: `api/rpc.py` forwards an allowlist of JSON-RPC methods to the keyed Helius endpoint, so the key stays on the server and the public endpoint is not used.
- [ ] Rate-limit `/api/rpc` and `/api/devnet` per client (for example Vercel Firewall rules) so nobody can burn the Helius quota. Partly done: the relay (`/api/devnet`) counts each wallet's verified requests and answers 429 above 600 a minute (`relay_requests_per_minute` in `api/_network.py`). `/api/rpc` has no caller identity, so it still needs a per-client limit in front of it, and so does the relay for requests that fail its checks. For choosing the limit: a whole swap with its withdrawal took one browser 26 requests to `/api/rooms` and 48 to `/api/devnet` within a minute, measured on the live site on 24 December. Two traders behind one internet connection need twice as many.

## 3. Code (beyond the network config in this change)

Done in this change:

- [x] A single network table on each side (`settlement/network.mjs`, `api/_network.py`). It holds the genesis hash, wallet chain, RPC, TEE policy, Helius host and the prefixes of signed messages.
- [x] Settlement, signature combining, the relay and the room service read their network from that table. Devnet keeps its existing strings, so live rooms are unaffected.
- [x] Mainnet uses its own prefixes for signed messages (`opal-mainnet-v1`, `Opal Desk | Mainnet relay session | No transfer`, `Opal Desk | Mainnet quote | No transfer`), so a Devnet signature can't be replayed on mainnet.
- [x] The Devnet integration wallets that can use the relay without a room are disabled on mainnet.
- [x] The hand-checked Devnet list of settled swaps is not shown on a mainnet deployment.
- [x] The page takes its network from the deployment (`/api/network`, set by `OPAL_NETWORK`). On mainnet it uses each coin's real mint and symbol, links Solscan without `?cluster=devnet`, signs the mainnet quote prefix and relabels all Devnet wording to mainnet and real funds.
- [x] Token decimals per network: 6 for the Devnet test tokens, 9 for the real coins. The page, the room service and the settlement bundle use the network's value, and the bundle checks it against the mint account before any wallet prompt.
- [x] `settlement/check-token-support.mjs <rpc-url>` reports, read-only, whether each tech.fun mint can go through Privacy Rings on that network.

Still open:

- [x] Interrupted swaps. Both sides can reload at any step and continue in the same room. `settlement/resume-walkthrough.mjs` is the acceptance test: two test wallets reload when a deposit was just sent, when a payment is prepared, after the first signature and when the swap was just sent, and the first signature is left to expire. It passed on Devnet on 24 December with one deposit per wallet and one swap ([transaction](https://solscan.io/tx/2WRP2hQUuVG8PzSHgpDfqqQ1iSnWjGejRS4oHC8c7gzcy2qNRT46653KsSyotvXtPxzoMexgm124AyVykzSnqBDy?cluster=devnet)). It ran with the automated test wallets, so repeat it with Phantom and Solflare as part of the wallet tests below.
- [ ] A coin whose decimals differ from the network's value (6 on Devnet, 9 on mainnet) is refused. Per-coin decimals would be needed only if such a coin is added.
- [ ] Token-2022 mints. Find out whether any tech.fun coin uses Token-2022 extensions (such as transfer fees or hooks) and how Privacy Rings handles them.
- [ ] Token-2022: the page reads public balances from the classic SPL Token program only. If a tech.fun coin is a Token-2022 mint, add that program to the balance read.
- [ ] Landing page and docs (`index.html`, `handbook.js`, `preview/`) still describe Devnet. The room page itself relabels on mainnet.
- [ ] Holdings check on the server. Today the page limits an offer to the wallet's holdings, but the service doesn't check this. Not done, because the service can't check it cleanly: it sees a quantity only for public offers (invite-room terms are encrypted), it can't read private balances, and the page lets a seller offer more than its public holding when the rest is in its private Opal balance. A failed holding can't settle anyway (the swap is atomic), so the remaining risk is spam offers. Decide whether a public-holdings check on public sell offers, without the private-balance option, is wanted on mainnet.
- [ ] Signing window. A signed swap is valid for 150 blocks. Solana cut its block time from 0.4 to 0.2 seconds during 2026 ([mainnet since 9 October, Devnet as well](https://solana.com/upgrades/reduced-slot-times)), so the time the buyer and the seller share is about 30 seconds and no longer a minute. Measured on Devnet on 24 December: 36 seconds. Done: the page shows a countdown with the measured pace, asks the seller's wallet once for every new draft, and does not open a prompt that would come too late. The page's own share of that time went from more than 16 seconds to between 1 and 3.4 seconds in three test swaps ([transaction](https://solscan.io/tx/reuS9Qv2TvnbCYeTuNw9FmPx9WctBf1nsxjkLxRM8K8NsAgGPdDRYrQRKua8BsEPZPU7s8RtECsWJuJDcBPC1Xb?cluster=devnet)), and was under 2 seconds on the live site once its functions ran next to the database ([transaction](https://solscan.io/tx/4yJwh4edsqBKz8yacsfsZkPsxkxBQfj6pp7wDXCkTcsfscHTrV46k1cDeMXMX8uccQSUo5Se5DTFZJdWigDSZsth?cluster=devnet)). Still open: decide whether about 30 seconds is acceptable with real funds and real wallet prompts. A durable nonce would remove the limit, but then the second signer could hold a signed swap and settle it only if the price moves in their favour.
- [ ] Wallets. Run full tests with Phantom and Solflare, on desktop and mobile, against mainnet-style transactions, including wallets that add their own instructions (compute budget, Lighthouse guards).
- [ ] Withdrawals. Tokens and SOL have been withdrawn on Devnet with the automated test wallets only ([token](https://solscan.io/tx/36gCRdS5ZcbyriD5UgxVjwV5Go7wGQfxHVbbwFVJ5DK3F68qaMBoCgg1gVXM6i1V1iNowD78VpjXosQjWzBvHqx9?cluster=devnet), [SOL](https://solscan.io/tx/4163CRHkXjS9ovNqkAS5Tw2beFcCJJcMWhm5giREHEZSR1KcbwfvfuqBuPXVGqoTZmCJybyrQa8FBi4wNwAy5Kjv?cluster=devnet)). Repeat both with real wallet extensions.
- [x] Early-access allowlist: on mainnet only the wallets named in the deployment setting `OPAL_EARLY_ACCESS_WALLETS` can sign room actions. The two team test wallets (`5Bj…UhMT` and `D8h…GVgW`) are set there, and full addresses are kept out of the repository. An unset or empty setting locks the network (`api/_network.py`).
- [ ] Trade-size cap for the first phase, enforced in the service and in the page. Page and bundles done: `max_lamports` in `api/_network.py`, `maxLamports` in `settlement/network.mjs` and the mainnet `NET` in `public/room.js` (0.01 SOL), kept in step by `api/_network_tables_test.py`. The page refuses an offer, quote or acceptance above it, and both settlement bundles refuse before any wallet prompt, so one honest side is enough to stop an over-cap swap. The service can't enforce it: quotes and asks are end-to-end encrypted, so it never sees a SOL total. Enforcing it there would mean sending the total to the service in clear on mainnet, which changes the privacy table in the README. Decide whether page plus bundle is enough.
- [x] A kill switch that stops new rooms and new swap signatures without a redeploy. Existing private balances must still be withdrawable. A `pause` row in `opal_service_flags` (or `OPAL_PAUSE=1`) makes `api/rooms.py` refuse new rooms, offers, quotes, acceptances and swap parts within 10 seconds. Reading rooms, declining, chain lookups and the relay keep working. How to flip it: [RUNBOOK.md](RUNBOOK.md). Tests: `api/_kill_switch_test.py`, `settlement/rooms_api_test.py`.
- [x] Withdrawing a deposit when no swap happened. Either side can cancel an accepted swap in the room page and take its deposit back, also while the service is paused. The service stores no payment and no signature for a cancelled swap, and a wallet that signed has to wait until its signature has expired, so a withdrawal never competes with the swap. Tests: `settlement/rooms_api_test.py`, `settlement/room-page.browser.mjs`. On Devnet on 24 December both test wallets took their deposits back after a swap that did not happen (`settlement/cancel-walkthrough.mjs`, seller [transaction](https://solscan.io/tx/3YQhZrXdvtCsQf72hTc7oBUtqqUUEvEYexatyCB294Y5uewqdPVwYdVpg5DM7bnkggXks2UoJShMprCP28A6zjcT?cluster=devnet), buyer [transaction](https://solscan.io/tx/4163CRHkXjS9ovNqkAS5Tw2beFcCJJcMWhm5giREHEZSR1KcbwfvfuqBuPXVGqoTZmCJybyrQa8FBi4wNwAy5Kjv?cluster=devnet)). A room closes after 24 hours. A deposit left in it can be taken back from the wallet's next accepted room for the same coin.
- [ ] A standalone withdrawal tool for wallets whose keys come from Opal's fallback message (`Opal Desk private balance key`), so they can withdraw if Opal is down. See [RUNBOOK.md](RUNBOOK.md).

## 4. Copy and UI

- [x] The room page states the network and "real funds" on mainnet, from the network config.
- [ ] Same for the landing page, docs and FAQ.
- [x] Before the first wallet prompt, show the role, token, quantity, total SOL, network and the mint to check. The offer form shows them above the button and the room shows them to both sides. Mainnet mints link to Solscan without `?cluster=devnet`. Test: `settlement/room-page.browser.mjs`.
- [ ] Use official token images and mints for real coins. Mark a future Opal token "Coming soon" while it has no confirmed contract.
- [ ] Don't describe tech.fun automatic submission, a partnership or mainnet trading as available until each is confirmed. The README states that Opal Desk is not affiliated with tech.fun.
- [x] Document the privacy limits in the UI and docs. Deposits and withdrawals are public. Swap signers and the program call are public. In a public offer the service holds the room key. In an invite room, anyone with the link can read the quote. All of it is under “Who can see what” on the room page (`public/desk.html`), under “Understand visibility” in the site's security basics (`public/handbook.js`), in the README table and in [privacy.md](../privacy.md).

## 5. Operations

- [ ] A separate mainnet deployment with its own domain, database, keys and environment. Never point Devnet and mainnet at the same database. Create the database in the region `vercel.json` names for the functions.
- [ ] Monitoring and alerts for relay errors, RPC errors, failed simulations, swaps stuck between signatures, and Helius quota. Started on 24 December: an hourly check of the live site (`scripts/check-live-site.mjs`) and a daily check of the Devnet privacy program each open an issue when something is wrong. The other signals are open.
- [ ] An incident runbook: who decides, how to pause, how to tell users, and how users withdraw if Opal is down. Their private balance belongs to their wallet keys, not to Opal. Draft in [RUNBOOK.md](RUNBOOK.md). Still needs the on-call names, the founder's deputy and the status channels, and the founder's sign-off.
- [ ] Key handling. No Opal server key can move user funds. Keep it that way, and document it as a security property. Stated in [RUNBOOK.md](RUNBOOK.md); the security review should confirm it.
- [ ] Backups and a retention policy for room data, which is encrypted terms plus wallet addresses and timing.

## 6. Rollout (each step needs the founder's go-ahead)

1. Mainnet deployment behind access control, with no public link, with both flags still locked. Run it as a read-only smoke test: genesis check, pool check, TEE attestation.
2. Unlock in a reviewed commit, linking the audit and the written approval.
3. Team-only trades with small amounts, using the team's own wallets, at a low cap.
4. Invite-only rooms for a small group of named community members, with the cap still in place.
5. Public offers, once there is a clean record and monitoring has proven itself.

Every step has a written rollback: lock the flag, redeploy, and tell users how to withdraw.
