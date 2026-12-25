# Development

## Requirements

- Node 22 (`.nvmrc`)
- Python 3.13
- PostgreSQL 16, only for the room service and its tests

## Static pages

```bash
python3 -m http.server 8080 --directory public
```

This is enough for layout work on the home page, the docs pages and the room page's markup. The room itself needs the service below, so `/api/...` calls fail on the static server.

## Settlement code

```bash
cd settlement
npm ci
npm test         # amounts, signatures, network table, payment checks
npm run build    # writes ../public/devnet-room.mjs
```

The build is reproducible. Commit `public/devnet-room.mjs` whenever something under `settlement/` changes. CI rebuilds it and fails on a difference.

## Room service

```bash
pip install -r requirements.txt pytest

# no database needed
python3 -I api/_network_test.py
python3 -m pytest -q api
```

For the state and permission tests, start a throwaway PostgreSQL and point both processes at it:

```bash
createdb opal_test
export DATABASE_URL=postgresql://localhost/opal_test
python3 settlement/local-rooms-api.py &      # serves api/rooms.py on 127.0.0.1:8787
python3 settlement/rooms_api_test.py
```

The service creates its tables on first use. The tests refuse to run against anything but localhost. Never point them at a deployment's database.

## The room page

The page needs its files and the room service on one address. `settlement/local-site.mjs` serves both, with the security headers from `vercel.json`:

```bash
python3 settlement/local-rooms-api.py &      # with DATABASE_URL as above
node settlement/local-site.mjs               # http://127.0.0.1:8080
```

Offers, invitations and the decision work there with any Devnet wallet. The relay to the privacy service needs a Helius key and is not served, so a room goes as far as the accepted offer.

`npm run test:page` takes two wallets through the page in Google Chrome, one of them on a phone-sized screen: invitation, counter-offer, decline, acceptance, public board, settlement steps and receipt. It also checks that the service never receives the key, the price or the size of a private room. It runs in under a minute, needs the room service above and makes no network calls:

```bash
cd settlement
npm install --no-save playwright-core@1.63.0   # drives the installed Chrome, not a dependency of the project
npm run test:page
```

A stand-in replaces the settlement bundle there, so this test says nothing about deposits, proofs or signatures. Those need the two-wallet run under [Recording a swap](#recording-a-swap).

## A full deployment

Rooms need the Python functions, PostgreSQL and a Helius Devnet key. Copy `.env.example` and fill it in:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL for the room service |
| `HELIUS_DEVNET_API_KEY` | Devnet key for the relay and for looking up swaps. Stays on the server |
| `OPAL_NETWORK` | `devnet` (default). `mainnet` is refused while the lock is on |
| `OPAL_EARLY_ACCESS_WALLETS` | Mainnet only: the wallets that may trade during early access. Kept out of the repository |
| `OPAL_PAUSE` | `1` pauses new trading. See the runbook |

CI compares this table and `.env.example` with what the functions read (`scripts/check-env.py`). The two variables of a mainnet release, `OPAL_MAINNET_RELEASE` and `HELIUS_MAINNET_API_KEY`, are left out of both on purpose. They are described in [mainnet/READINESS.md](mainnet/READINESS.md).

`vercel.json` serves `public/` as static files and sends the security headers. Files in `api/` whose names do not start with an underscore become functions.

It also names the region the functions run in (`regions`). Keep it the region of the database, which is Frankfurt (`fra1`) for Opal's own deployment. Every request opens a connection and asks the database a few times, and each question is a round trip. With the functions in Washington, Vercel's default, a request took about 1.5 seconds.

## Recording a swap

`settlement/capture-walkthrough.mjs` records a full Devnet swap with two disposable test wallets and writes the images under `public/walkthrough/`. It needs Playwright, Chrome, Python with `solders`, and funded test wallets. `OPAL_PLAYWRIGHT` and `OPAL_PYTHON` name them when they are not on the default path.

To try a page that is not released yet against the deployed service, name its files: `OPAL_SERVE=desk.html,room.js,wallet.js,room.css,devnet-room.mjs`. They then come from this checkout. With `OPAL_WITHDRAW=1` both sides also withdraw what they received, with `OPAL_REVERSED=1` the two test wallets change sides, and with `OPAL_CLOCK=-10` the clocks of both browsers are ten minutes slow.

Two more scripts play what can go wrong, with the same two wallets:

- `settlement/cancel-walkthrough.mjs <output folder>`: both sides pay in, the buyer declines to sign, the seller cancels, and each side takes its deposit back.
- `settlement/resume-walkthrough.mjs`: both sides reload in the middle, when a deposit was just sent, when a payment is prepared, after the first signature and when the swap was just sent. The first signature is left to expire. In the end there must be one deposit per wallet and one swap.

A room service that is not released yet runs beside the deployed one: start `settlement/local-rooms-api.py` with a throwaway `DATABASE_URL` and name it with `OPAL_LOCAL_ROOMS=http://127.0.0.1:8787`. It then stores the swap parts. Everything else, including the relay, stays with the deployment.

### Test tokens

Anybody can take test tokens in the quote room, so nobody has to ask us for some. The right to mint each of them belongs to the [SPL token faucet](https://github.com/paul-schaaf/spl-token-faucet), the program `4bXpkKSV8swHSnwqtzuboGPaPDeEgAn4Vt8GfarV5rZt` on Devnet. It mints at most 1,000 tokens per transaction to whoever signs and pays the fee. It cannot be upgraded, and no key of ours is involved.

`settlement/open-test-faucets.mjs` handed that right over, once for each token. Without `--send` it only tries the transactions on Devnet. With `--close` the wallet that created the tokens takes the right back. `settlement/free-tokens-walkthrough.mjs <coin id>` takes tokens in the page like a visitor. To add a coin, create its Devnet token with 6 decimals, add it to `COINS` in `public/room.js`, run the script and put the address it prints next to the token.

### After a verified swap

`settlement/verified-swap.json` names the last two-wallet swap that finalized with this code: its signature and slot, the date, and the versions of the privacy SDK and `@solana/kit` it ran with. Update it whenever you repeat the swap. Two checks read it:

- `npm test` fails when a pinned version differs from the one in the record. An SDK upgrade therefore needs a new swap first.
- `node scripts/check-devnet-program.mjs` asks Devnet whether the privacy program was redeployed after that swap. Helius updates it without notice, and an update can refuse swaps that worked the day before. The *Devnet watch* workflow runs it every day and opens an issue when the swap has to be repeated.

## Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and every pull request:

| Job | Checks |
| --- | --- |
| Settlement tests and bundle | `npm test`, then a rebuild that must match the committed bundle |
| Room service tests | Network lock, kill switch and network tables, then room states against PostgreSQL 16 |
| Room page in a browser | `npm run test:page`: two wallets go from an offer to the receipt against the local room service |
| Mainnet lock, links and config | `scripts/check-mainnet-lock.mjs`, relative Markdown links, site links and assets (`scripts/check-site.mjs`), environment variables against `.env.example` and the table above (`scripts/check-env.py`), JSON files, page scripts, a scan for committed keys |

Two more workflows need the network, so they are not part of CI. Each opens one issue when something is wrong and closes it again by itself:

- `.github/workflows/devnet-watch.yml` runs once a day. See [After a verified swap](#after-a-verified-swap).
- `.github/workflows/site-watch.yml` runs every hour. `node scripts/check-live-site.mjs` asks the deployed site for the room page, the settlement code, the network and the settled swaps, and reports what does not answer, or a room service that takes longer than a second, three times in a row.

## Releases

1. Move the *Unreleased* entries in `CHANGELOG.md` under a new version and date.
2. Set the same version in `versions.json`. `python3 -I scripts/check-release.py` fails, here and in CI, while the two disagree or the privacy SDK named there is not the one pinned in `settlement/package.json`.
3. Tag the commit `vX.Y.Z` on `main` after CI passes.

The branch `mainnet-team-test` is a test build with the code lock switched on for two team wallets. It must never be merged into `main`, and CI on `main` would fail if it were.
