# Opal Desk

Private quote rooms for coins launched on tech.fun. A holder offers a fixed amount of a coin for one total in SOL. One buyer answers, through an invitation link or a public offer. Both wallets sign the same transaction, so both payments settle together or not at all.

**Status: Solana Devnet preview with test tokens.** There is no mainnet version, no Opal token and no independent security review. Do not use it with real funds. Opal Desk is not affiliated with tech.fun.

Mainnet preparation: [readiness checklist](docs/mainnet/READINESS.md) and [security review scope](docs/mainnet/AUDIT-SCOPE.md). Mainnet is locked in code until both are complete.

- Site: https://opal-desk-preview.vercel.app
- Quote room: https://opal-desk-preview.vercel.app/desk.html
- Recorded swap, step by step: https://opal-desk-preview.vercel.app/#/how
- Finalized Devnet swaps: https://opal-desk-preview.vercel.app/#/settled
- X: https://x.com/OpalDeskApp

## How a swap works

1. The seller picks a coin, a quantity up to the wallet's holding and an asking total in SOL. The wallet signs a message. No funds move.
2. The buyer opens the invitation and takes the price or names another total. The seller has five minutes to accept.
3. Each side unlocks its private balance and deposits what is missing.
4. The buyer signs the shared swap, then the seller signs the same transaction.
5. Both sides see the same transaction signature and their own private balance. A withdrawal moves the received amount to the public wallet.

Settlement uses Solana Privacy Rings through `@heliuslabs/spr`. Opal adds the quote room, the checks on mint, amount and recipient, and the joint signing flow.

## What is private

| Item | Who can see it |
| --- | --- |
| Quote in an invite-only room | Anyone holding a room link. The key is in the link fragment |
| Quote in a public offer | The two traders and the service, which keeps the room key |
| Coin, side and quantity of a public offer | Everyone |
| Deposits and withdrawals | Everyone, on chain |
| Swap transaction | The signing wallets and the program call are public on chain. Amounts are not shown |

The service also sees wallet addresses and timing.

## Known limits

- The page limits an offer to what the wallet holds. The service does not check this yet.
- The seller has about a minute to sign after the buyer. If it passes, nothing moves and the buyer signs again.
- Prices for real coins are only a reference, read from DexScreener.
- Tested with Phantom on desktop and mobile. Solflare is untested. Withdrawals have run with the automated test adapter only.

## Code

| Path | Content |
| --- | --- |
| `public/` | Site and quote room, plain HTML, CSS and JavaScript |
| `public/devnet-room.mjs` | Built from `settlement/browser-room.mjs` |
| `settlement/` | Payment preparation, verification, shared signing and tests |
| `api/rooms.py` | Room service: roles, quotes, offers, swap parts, settled swaps |
| `api/devnet.py` | Signed relay to the Devnet privacy service |

## Run it

Static pages only:

```bash
python3 -m http.server 8080 --directory public
```

Tests for amounts, signatures and payment checks:

```bash
cd settlement
npm ci
npm test
```

Rebuild the browser bundle with `npm run build` in `settlement/`. Rooms need a deployment with the Python functions, PostgreSQL and a Helius Devnet key. See `.env.example`.

`settlement/capture-walkthrough.mjs` records a full Devnet swap with two disposable test wallets. It needs Playwright, Chrome, Python with `solders`, and funded test wallets.

## Report a problem

Open an issue in this repository or write to [@OpalDeskApp](https://x.com/OpalDeskApp). Never post a room link, a recovery phrase or a private key.

## Rights

Coin names and logos in `public/projects/` belong to their projects. No open-source licence has been granted for the Opal Desk code yet.
