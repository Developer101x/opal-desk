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

## A full deployment

Rooms need the Python functions, PostgreSQL and a Helius Devnet key. Copy `.env.example` and fill it in:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL for the room service |
| `HELIUS_DEVNET_API_KEY` | Devnet key for the relay and the RPC forwarder. Stays on the server |
| `OPAL_NETWORK` | `devnet` (default). `mainnet` is refused while the lock is on |
| `OPAL_EARLY_ACCESS_WALLETS` | Mainnet only: the wallets that may trade during early access. Kept out of the repository |
| `OPAL_PAUSE` | `1` pauses new trading. See the runbook |

CI compares this table and `.env.example` with what the functions read (`scripts/check-env.py`). The two variables of a mainnet release, `OPAL_MAINNET_RELEASE` and `HELIUS_MAINNET_API_KEY`, are left out of both on purpose. They are described in [mainnet/READINESS.md](mainnet/READINESS.md).

`vercel.json` serves `public/` as static files and sends the security headers. Files in `api/` whose names do not start with an underscore become functions.

## Recording a swap

`settlement/capture-walkthrough.mjs` records a full Devnet swap with two disposable test wallets and writes the images under `public/walkthrough/`. It needs Playwright, Chrome, Python with `solders`, and funded test wallets. The script currently uses local paths for Playwright and Python.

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
| Mainnet lock, links and config | `scripts/check-mainnet-lock.mjs`, relative Markdown links, site links and assets (`scripts/check-site.mjs`), environment variables against `.env.example` and the table above (`scripts/check-env.py`), JSON files, page scripts, a scan for committed keys |

`.github/workflows/devnet-watch.yml` runs once a day and needs the network, so it is not part of CI. See [After a verified swap](#after-a-verified-swap).

## Releases

1. Move the *Unreleased* entries in `CHANGELOG.md` under a new version and date.
2. Set the same version in `versions.json`.
3. Tag the commit `vX.Y.Z` on `main` after CI passes.

The branch `mainnet-team-test` is a test build with the code lock switched on for two team wallets. It must never be merged into `main`, and CI on `main` would fail if it were.
