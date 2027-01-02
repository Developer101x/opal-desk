# Changelog

What changed for people who use or build on Opal Desk. Versions follow [`versions.json`](versions.json). Opal Desk runs on Solana Devnet with test tokens; mainnet is locked in every version listed here.

## Unreleased

### Added

- **Price impact.** A new page estimates what selling or buying a block would do to the real coin's pool on mainnet, next to what it does in a room: nothing. Pick a coin and a size ([#/impact](https://opal-desk-preview.vercel.app/#/impact)). The home page links to it. It is an estimate from public pool data. Opal Desk itself stays on Devnet.
- The offer form says what the real coin's pool would keep of a block that size, under the reference price.
- The home page says how many test swaps have settled on Devnet so far, and links to the list.
- A price impact estimate has its own address, such as `#/impact/tech/sell/1000000`, and a button copies it. The footer links to the page.
- The reference price now also carries the two reserves of the pool it was read from.
- Glossary: seat, reference price, private payment, time to sign, cancellation, relay and free test tokens.
- A reference for the room service: every action, its fields, what the wallet signs and what comes back ([docs/api.md](docs/api.md)). It also covers the relay, the RPC forwarder and the network script. A test keeps it in step with the code.
- The security review brief now covers the keyed RPC forwarder, the network script the room page loads first, and the timer worker. They had been left out of its scope table. CI fails when a file that runs for a trader is missing from it.
- CI now checks that the version numbers agree: `versions.json`, the newest release in this file, and the pinned privacy SDK.

### Fixed

- A public offer goes back on the board when its taker walks away. Before, the first wallet to take an offer kept it for the rest of its 24 hours, so one wallet could take every offer and leave the board empty. Now another wallet can take it once nothing is agreed, no offer of the taker waits for a decision, and the taker has sent nothing for ten minutes. The room page and the guide say so.
- Home page: the statement that lights up word by word is readable before it lights up. The unlit words were too pale to read.

## [0.5.0] - 2026-12-24

The short version:

- Swaps settle again after the privacy program on Devnet changed, and a daily check now notices the next change.
- “Cancel and take my deposit back” ends a swap that does not happen, for both sides.
- A swap that was interrupted at any step goes on after a reload, and each wallet pays once. Two test wallets have shown that on Devnet.
- The seller has more of the 30 seconds to sign: the page and the room service no longer use up most of them.
- “Withdraw to my wallet” works for tokens, not only for SOL.
- Everybody can try it: a wallet without test tokens takes 1,000 of them for free in the quote room.

### Added

- Free test tokens. A wallet that holds none of a coin can take 1,000 of them in the quote room with one signature, and offer them right away. Before, only wallets that had received some from us could sell. The tokens come from a public faucet program on Devnet, so no key of ours is involved.
- The README, the room guide and the room page say how to start: set the wallet to Devnet and get free Devnet SOL. The room page shows this to a wallet that cannot pay the fees.
- A troubleshooting guide that explains each message the room shows and what to do. CI checks that every quoted message still exists in the code.
- CI now checks that `.env.example` and the variable table in the development guide list exactly the environment variables the room service reads, and that the example file holds no key and never sets a mainnet release.
- CI now checks that every page carries a strict Content-Security-Policy with no inline code, and that the security headers stay in place on every route.
- A site check in CI: every local link, image, sitemap entry and manifest icon must exist, and `security.txt` must not be within 30 days of expiry.
- Either side can stop a swap that has not been signed: “Cancel and take my deposit back” ends it for both and withdraws the deposit to the public wallet. The other side sees it and gets the same button for its own deposit.
- The offer form shows the coin, its mint and the network before your wallet is asked for the first time, as the room already did for the buyer.
- `settlement/resume-walkthrough.mjs` interrupts a Devnet swap at every step with two test wallets and checks that each wallet deposits once and the swap settles once. It passed on 24 December.
- A countdown shows both traders how long a signed swap can still settle. Its pace is measured from Solana's blocks.
- A browser test takes two wallets through the room page, from the invitation to the receipt, on a desktop and a phone screen. It also checks that the service never receives the key, the price or the size of a private room. CI runs it on every change.
- `settlement/local-site.mjs` serves the page and the room service on one local address, with the security headers of the deployment.
- An hourly check asks the live site for the room page, the settlement code, the network and the room service, and opens an issue when one of them does not answer or the room service takes longer than a second.
- A daily check compares the privacy program on Devnet with the last verified two-wallet swap and opens an issue when the program was updated since. The test suite refuses a privacy SDK version that no verified swap has used.

### Fixed

- With a computer clock that was more than two minutes off, every offer ended with “Signature expired. Sign again.” The page now signs with the time of the service, so a clock that is some minutes off no longer matters.
- One lost request to the privacy service stopped a deposit, a payment proof or a withdrawal. The page now asks again by itself for up to ten seconds, and after that says so in plain words. When the relay cannot reach its database, it answers 503 instead of 403, which reads as “not allowed”.
- A wallet was asked twice for the same connection to the privacy service when a room was set up. It is asked once now, and when it declines, the page shows the reason the wallet gives.
- Every request to the room service took about 1.5 seconds, also while a signature ran out. The functions ran in Washington and the database is in Frankfurt, and each request went back and forth about 15 times. The functions now run in Frankfurt as well, and the service looks up its tables once instead of on every request.
- An open room page kept the database awake around the clock, because it asks for the reference price once a minute. That request no longer touches the database.
- The architecture guide showed Devnet requests going through Opal's RPC forwarder. The browser asks the public Devnet endpoint itself. The privacy guide now lists every company in between and what it can see.
- The RPC forwarder (`/api/rpc`) is meant for mainnet but answered every caller on Devnet too, at the expense of the quota that swaps need. No page uses it there. It now forwards nothing on Devnet.
- With reduced motion, the example on the start page left five of its six rows almost unreadable. It now shows the whole example at once.
- A page that stayed open after its room had closed said nothing and went on asking the service every three seconds. It now says that the room is closed and stops.
- “Withdraw to my wallet” failed for tokens, so a buyer could not move a received token out of the private balance. SOL was not affected and nothing was lost. The page compared the target of the withdrawal with the wallet address, but a token goes to the wallet's token account. The check now names the exact account for each coin.
- “Withdraw to my wallet” ignored clicks for up to 40 seconds after a swap, without a word, because the page was still reading the private balance. The swap step now ends with the swap. A withdrawal starts right away and waits until the privacy service knows the swap, so it never finds the old balance. Any other click that has to wait is answered.
- After a swap, the private balance was read without success when the room service had confirmed the swap, and the page said that it was still syncing.
- Right after a swap, the receipt showed the private balance from before, often 0, as if nothing had arrived. It says “Updating…” now until the new balance is read.
- After a withdrawal, the receipt still showed the old private balance and the button to withdraw. It now says that what you received is in your public wallet, also after a reload.
- In a cancelled room, a wallet that took its deposit back read that it had cancelled the swap itself, and the button for the deposit stayed. The page now names the side that cancelled and says when the deposit is back, also after a reload.
- A step that fails inside the privacy SDK now shows the reason. Before, the page showed only a code such as `WALLET_BUILD_WITHDRAWAL`. An error from Solana says what to do instead of naming a command to run.
- When the public Solana endpoint refused requests, for example with both wallets behind one internet connection, every request asked again on its own and kept the limit exceeded. The page now waits as a whole and goes on by itself. While a signature waits, it also asks for the block height half as often.
- After the seller had sent the swap, the page still asked the seller to sign it.
- A closed room said that no funds had moved, also after a swap that did settle in it. It now says where the funds are, and the receipt says until when you can withdraw in this room.
- The page itself used up about half of the time the seller has to sign: it asked the room, Solana and the wallet registry one after another, and some of it twice. It now asks everything at once, looks a fresh swap up directly on Solana instead of through the room service, and opens the wallet only while at least 12 seconds are left.
- While a sent swap waited to become final, the seller's page still showed the countdown and the button to sign. It now shows the swap as submitted, and the receipt as soon as the swap is final.
- The page promised the seller about a minute to sign after the buyer. Solana halved its block time during 2026, so it is about 30 seconds. The page, the room guide and the docs say so now.
- When the time ran out and the buyer signed again, the seller's wallet could be asked up to 70 seconds later, when the new signature had expired as well. It is now asked once for every new signature, right away, and not at all when it would be too late to approve.
- A deposit, registration or withdrawal that was approved too late says so and what to do, instead of showing a technical error.
- A new room service whose very first request was invalid could not open rooms until it was restarted. It now saves its database changes before it relies on them.
- While a swap signed by both wallets still waits to be sent, the settlement steps no longer mark it as submitted.
- A label beside a long signature, for example on the receipt, no longer breaks inside a word.
- On a phone, the choice of who can answer an offer was cut off. It is short now, and a line below says what it means.
- The old `/preview/` redirect page had no Content-Security-Policy. It has the same strict policy as the other pages now.
- The reference price accepts ASCII digits only. A price written in other digit characters is ignored.
- A malformed answer from the price source, or a malformed coin name, now gets a clear error instead of a generic one.
- The check that keeps mainnet locked could be passed by setting the flag a second time further down the file, or by an expression that starts with the locked value. It now requires one plain value, set once.
- Swaps settle again. The Devnet privacy program was updated on 16 December and rejected swaps built with the older privacy SDK. The SDK is now `@heliuslabs/spr` 0.10.0-alpha.
- Keys that no wallet can hold (the small-order points of the curve) are refused for room actions, relay requests and relay sessions.
- A public offer for a coin that has no confirmed mint on the deployment's network is refused by the service, not only by the page. On Devnet all four coins stay available.
- An old-style unit-price quote whose total is larger than any transfer can carry is no longer read as a quote.

### Changed

- The privacy SDK is now `@heliuslabs/spr` 0.10.1-alpha, with Solana Kit 8.7.0. Nothing changes for a swap: the new SDK release corrects a part of Privacy Rings that Opal does not use. Two test wallets swapped, withdrew and finished an interrupted swap with it on Devnet.
- The relay counts each wallet's requests per minute and answers 429 above 600. For this it keeps a hash of the wallet address, the minute and the count, for five minutes.

## [0.4.0] - 2026-12-16

### Added

- A kill switch: the operator can pause new rooms, offers, quotes, acceptances and swap signatures within ten seconds, without a redeploy. Rooms stay readable while paused.
- An incident runbook for a future mainnet deployment (`docs/mainnet/RUNBOOK.md`).
- The page refuses an offer, quote or acceptance above the early-access cap before any wallet prompt. The cap applies on mainnet only and mainnet is locked.
- A page for reporting vulnerabilities, `/.well-known/security.txt`, a styled 404 page, `robots.txt` and a sitemap.
- Link previews: description, Open Graph and X card tags with a share image.
- Security headers on every response: no framing, no MIME sniffing, HTTPS only, a strict referrer policy on the room page.
- Tests grew from 26 to more than 120, covering the relay, the RPC forwarder, the room service and amount and signature edge cases. The weaknesses they found are listed in `docs/mainnet/FINDINGS.md`.
- Continuous integration: settlement tests, room service tests against PostgreSQL, a check that the committed browser bundle matches its source, and a check that fails if mainnet is unlocked.
- Contributor docs: `CONTRIBUTING.md`, `SECURITY.md`, issue forms, a pull request template, `AGENTS.md`, and `docs/` for architecture, privacy and development.

### Fixed

- The RPC forwarder now sends only the request it checked, and answers a malformed method with a clear error.
- The relay answers with a clear error when the privacy service cannot be reached.

### Changed

- Labels have higher contrast and the keyboard focus ring is visible on every surface.
- The favicon is a 192 px image instead of the full-size avatar.

## [0.3.0] - 2026-12-16

### Added

- One network table on each side (`settlement/network.mjs`, `api/_network.py`) with separate signed-message prefixes per network, so a Devnet signature cannot be replayed on mainnet.
- Mainnet described but locked twice: a flag in code and a setting in the deployment.
- Support for the real coins' nine token decimals, an early-access wallet list and a 0.01 SOL cap for a future mainnet phase.
- A keyed RPC forwarder with a method allowlist, so the provider key stays on the server.
- A read-only script that reports whether a mint can go through Privacy Rings on a network.
- The mainnet readiness checklist and the security review scope.

## [0.2.0] - 2026-12-15

### Added

- The public Devnet preview: home page, projects, open offers, settled swaps, docs and the quote room.
- Invite-only rooms with the key in the link fragment, and public offers.
- A recorded two-wallet Devnet swap, shown step by step.
