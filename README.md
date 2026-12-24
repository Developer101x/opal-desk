<h1 align="center">Opal Desk</h1>

<p align="center"><b>Agree on a price. Settle together.</b><br>
Private quote rooms for coins launched on tech.fun. Two wallets sign one transaction, so both payments settle together or not at all.</p>

<p align="center">
  <a href="https://opal-desk-preview.vercel.app"><img alt="Live preview" src="https://img.shields.io/badge/live-preview-111111?style=flat-square"></a>
  <img alt="Network: Solana Devnet" src="https://img.shields.io/badge/network-Solana%20Devnet-111111?style=flat-square">
  <img alt="Funds: test tokens only" src="https://img.shields.io/badge/funds-test%20tokens%20only-111111?style=flat-square">
  <img alt="Mainnet: locked" src="https://img.shields.io/badge/mainnet-locked-8a1f1f?style=flat-square">
  <a href="https://x.com/OpalDeskApp"><img alt="@OpalDeskApp on X" src="https://img.shields.io/badge/X-%40OpalDeskApp-111111?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://opal-desk-preview.vercel.app/desk.html"><b>Open a room on Devnet</b></a> ·
  <a href="#how-a-swap-works">How a swap works</a> ·
  <a href="#what-is-private">What is private</a> ·
  <a href="#run-it">Run it</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="docs/mainnet/READINESS.md">Mainnet readiness</a> ·
  <a href="SECURITY.md">Security</a>
</p>

<p align="center">
  <img src="public/brand/opal-share.png" width="100%" alt="Opal Desk: private quote rooms on Solana Devnet. The Opal emblem next to the line 'Agree on a price. Settle together.'">
</p>

> **Status: Solana Devnet preview with test tokens.** There is no mainnet version, no Opal token and no independent security review. Do not use it with real funds. Opal Desk is not affiliated with tech.fun.

A holder offers a fixed amount of a coin for one total in SOL. One buyer answers, through an invitation link or a public offer. Both see what they give and what they get before any wallet prompt.

| You want to | Go to |
| --- | --- |
| Try a swap with test tokens | [Quote room](https://opal-desk-preview.vercel.app/desk.html) |
| Watch a recorded swap, step by step | [How it works](https://opal-desk-preview.vercel.app/#/how) |
| See finalized Devnet swaps with their signatures | [Settled swaps](https://opal-desk-preview.vercel.app/#/settled) |
| Understand how the pieces fit | [`docs/architecture.md`](docs/architecture.md) |
| Know who can see what | [`docs/privacy.md`](docs/privacy.md) |
| Understand a message the room showed you | [`docs/troubleshooting.md`](docs/troubleshooting.md) |
| Report a vulnerability | [`SECURITY.md`](SECURITY.md) |
| Change the code | [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`AGENTS.md`](AGENTS.md) for coding assistants |

## Try it

It runs on Solana Devnet, so it costs nothing.

1. Set your wallet to Devnet. In Phantom: *Settings*, *Developer Settings*, *Testnet Mode*.
2. Get free Devnet SOL from [faucet.solana.com](https://faucet.solana.com). About 0.01 SOL covers the fees, and a buyer also needs the price.
3. Get free test tokens in the [quote room](https://opal-desk-preview.vercel.app/desk.html): connect your wallet, choose a coin and press *Get 1,000 free Test-TECH v3*.
4. Offer them and send the invitation to the person who buys. Or take an open offer on the [offer board](https://opal-desk-preview.vercel.app/#/blocks).

A swap needs two people at the same time, or two wallets in two browsers. From the first signature on, the other side has about 30 seconds to sign.

## How a swap works

1. The seller picks a coin, a quantity up to the wallet's holding and an asking total in SOL. The wallet signs a message. No funds move.
2. The buyer opens the invitation and takes the price or names another total. The seller has five minutes to accept.
3. Each side unlocks its private balance and deposits what is missing.
4. The buyer signs the shared swap, then the seller signs the same transaction.
5. Both sides see the same transaction signature and their own private balance. A withdrawal moves the received amount to the public wallet.

If the swap does not happen, either side can cancel it and take its deposit back.

<p align="center">
  <img src="public/walkthrough/3-buyer-terms.png" width="49%" alt="The buyer's view of a quote room on Devnet: the coin, the quantity and the total in SOL, shown before any wallet prompt.">
  <img src="public/walkthrough/7-buyer-receipt.png" width="49%" alt="The buyer's receipt after the swap: the shared transaction signature and the buyer's private balance.">
</p>
<p align="center"><sub>A recorded Devnet swap between two test wallets: the terms before signing, and the receipt after.</sub></p>

Settlement uses Solana Privacy Rings through `@heliuslabs/spr`. Opal adds the quote room, the checks on mint, amount and recipient, and the joint signing flow.

## What is private

| Item | Who can see it |
| --- | --- |
| Quote in an invite-only room | Anyone holding a room link. The key is in the link fragment |
| Quote in a public offer | The two traders and the service, which keeps the room key |
| Coin, side and quantity of a public offer | Everyone |
| Deposits and withdrawals | Everyone, on chain |
| Swap transaction | The signing wallets and the program call are public on chain. Amounts are not shown |

The service also sees wallet addresses, timing and whether an accepted swap was cancelled. More detail, also on the hosting and RPC companies in between: [`docs/privacy.md`](docs/privacy.md).

## Known limits

- The page limits an offer to what the wallet holds. The service does not check this yet.
- The seller has about 30 seconds to sign after the buyer. The page counts them down. If the time passes, nothing moves and the buyer signs again.
- Resuming a swap after a reload has passed on Devnet with two automated test wallets. It has not been repeated with Phantom or Solflare yet.
- A room closes after 24 hours. A deposit left in it stays in the wallet's private balance and can be used or taken back from its next accepted room for the same coin.
- Prices for real coins are only a reference, read from DexScreener.
- Tested with Phantom on desktop and mobile. Solflare is untested. Withdrawals of tokens and SOL have run with automated test wallets only.

## Mainnet

Mainnet is locked in code and stays locked until an independent security review is complete and the real-funds rollout is approved in writing. CI fails if either release flag is switched on.

- [Readiness checklist](docs/mainnet/READINESS.md): what has to be true first, with evidence per item
- [Security review scope](docs/mainnet/AUDIT-SCOPE.md)
- [Incident runbook](docs/mainnet/RUNBOOK.md): how to pause trading and how users withdraw
- [Internal findings](docs/mainnet/FINDINGS.md): weaknesses our own tests found, fixed and open

## What's in here

```
public/            site and quote room: plain HTML, CSS and JavaScript, no framework
  devnet-room.mjs  built from settlement/browser-room.mjs (CI checks it is current)
settlement/        payment preparation, verification, shared signing, and their tests
api/               Python functions: rooms, network, relay to the privacy service, RPC
docs/              architecture, privacy model, development, mainnet preparation
scripts/           repository checks used by CI
AGENTS.md          rules and entry points for coding assistants
CHANGELOG.md       what changed, per release
versions.json      current version of the site, the settlement bundle and the room service
```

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

Tests for the room service (network lock, kill switch, network tables):

```bash
pip install -r requirements.txt pytest
python3 -I api/_network_test.py
python3 -m pytest -q api
```

Rebuild the browser bundle with `npm run build` in `settlement/`. Rooms need a deployment with the Python functions, PostgreSQL and a Helius Devnet key. See [`.env.example`](.env.example) and [`docs/development.md`](docs/development.md).

`settlement/capture-walkthrough.mjs` records a full Devnet swap with two disposable test wallets. It needs Playwright, Chrome, Python with `solders`, and funded test wallets.

## Contributing and support

Bug reports and ideas are welcome as issues. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before a pull request. Report anything that could put funds or quotes at risk privately, as described in [`SECURITY.md`](SECURITY.md). Updates are posted by [@OpalDeskApp](https://x.com/OpalDeskApp).

## Rights

Coin names and logos in `public/projects/` belong to their projects. No open-source licence has been granted for the Opal Desk code yet, so the code is published for reading and review only.

Nothing Opal Desk shows is financial advice.
