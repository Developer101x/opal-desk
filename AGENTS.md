# AGENTS.md: working on Opal Desk

Written for coding assistants and the developers using them. Read this file first. It links into `docs/` for detail.

Opal Desk is a Solana **Devnet preview** of private quote rooms: two wallets agree on a fixed token amount for one total in SOL and sign the same transaction. It uses test tokens. There is no mainnet version.

## Rules that must not be broken

1. **Mainnet stays locked.** Never change `MAINNET_RELEASE_APPROVED` in `settlement/network.mjs` or `api/_network.py`, never set `OPAL_MAINNET_RELEASE`, and never deploy or send a transaction with real funds. Unlocking needs an independent security review and the founder's written approval ([docs/mainnet/READINESS.md](docs/mainnet/READINESS.md)). `scripts/check-mainnet-lock.mjs` fails CI otherwise.
2. **What the page shows is what the wallet signs.** Recipient, mint and amount must match the commitment being proven, and both traders sign the same transaction message. Do not weaken a check in `settlement/swap.mjs` or `public/settlement-signatures.mjs` to make a flow pass.
3. **No custody.** No server key may be able to move user funds.
4. **Do not change what the service can see** without updating the privacy table in the README and [docs/privacy.md](docs/privacy.md), and saying so in the pull request.
5. **Say only what is true.** No copy that claims mainnet trading, a tech.fun partnership, an Opal token or a completed audit.
6. **No secrets** in code, tests, fixtures, logs or screenshots.
7. **Keep other people's changes.** Do not rewrite files you were not asked to touch.

## Entry points

| Task | Start here |
| --- | --- |
| Home page, docs pages, offers list | `public/index.html`, `public/preview/preview.js`, `public/preview/preview.css`, `public/handbook.js` |
| Price impact estimate on the site | `public/impact.js` (the arithmetic), `views.impact` in `public/preview/preview.js` |
| Quote room UI and state | `public/desk.html`, `public/room.js`, `public/room.css` |
| Deposit, prove, sign, settle, withdraw in the browser | `settlement/browser-room.mjs` (bundled to `public/devnet-room.mjs`) |
| Checks on each payment leg, swap compilation | `settlement/swap.mjs` |
| Combining the two signatures | `public/settlement-signatures.mjs` |
| Amount parsing and units | `public/amounts.js` |
| Rooms, quotes, offers, swap parts, kill switch | `api/rooms.py` |
| Network table and mainnet lock | `settlement/network.mjs`, `api/_network.py` (keep them in step) |
| Relay to the privacy service, per-wallet request budget | `api/devnet.py` |
| Which keys count as a wallet (small-order keys are refused) | `api/_keys.py` |
| Keyed RPC with a method allowlist | `api/rpc.py` |

How these fit together: [docs/architecture.md](docs/architecture.md).

## Commands

```bash
# settlement: amounts, signatures, network, payment checks
cd settlement && npm ci && npm test

# rebuild the browser bundle after any change under settlement/, then commit public/devnet-room.mjs
cd settlement && npm run build

# room service: network lock, kill switch, network tables
pip install -r requirements.txt pytest
python3 -I api/_network_test.py
python3 -m pytest -q api

# room states and permissions, needs a throwaway local PostgreSQL
DATABASE_URL=postgresql://... python3 settlement/local-rooms-api.py &
DATABASE_URL=postgresql://... python3 settlement/rooms_api_test.py

# the room page in Google Chrome with two wallets, needs the local rooms API above (docs/development.md)
cd settlement && npm install --no-save playwright-core@1.63.0 && npm run test:page

# repository checks
node scripts/check-mainnet-lock.mjs
python3 -I scripts/check-links.py
node scripts/check-site.mjs
python3 -I scripts/check-doc-messages.py
python3 -I scripts/check-env.py
python3 -I scripts/check-release.py
python3 -I scripts/check-audit-scope.py

# static pages
python3 -m http.server 8080 --directory public
```

## Pitfalls

- **Files in `api/` become deployed functions** unless their name starts with an underscore. Helpers and tests are named `_name.py` and `_name_test.py`.
- **`public/devnet-room.mjs` is generated.** Edit `settlement/browser-room.mjs` and rebuild. The build is reproducible, and CI compares the result.
- **Public and private balance are different things.** SOL in the wallet pays fees. It does not cover the private payment until it is deposited.
- **Every database statement is a round trip.** Two traders wait for the room service while a signature runs out. A test in `api/_rooms_unit_test.py` lists what a request may ask. The functions run in the region of the database (`regions` in `vercel.json`).
- **Decimals differ per network:** 6 for the Devnet test tokens, 9 for the real coins. Read the value from the network table. Do not hard-code it.
- **The invite key lives in the URL fragment.** Never send it to the service, log it or put it in a query string. Public offers are different: there the service holds the room key.
- **Strict Content-Security-Policy.** `default-src 'self'`. No inline scripts, third-party scripts, fonts or analytics.
- **Browser state and room state can disagree after a reload.** The session takes the next step from the room and from Devnet, never from what this tab remembers (`next()` in `settlement/browser-room.mjs`). After a change to that flow, run `settlement/resume-walkthrough.mjs` and `settlement/cancel-walkthrough.mjs` again ([development.md](docs/development.md#recording-a-swap)).
- **`@heliuslabs/spr` is pinned.** Upgrade it only together with a full two-wallet Devnet swap, and record that swap in `settlement/verified-swap.json`. `npm test` compares the two.

## When you change the page

Compare three views before and after, on a narrow screen as well: the home page, an open offer, and the view just before the wallet signature. The interface is in English. The product name is Opal Desk.
