# Contributing to Opal Desk

Thanks for looking. Opal Desk is a small codebase with one hard requirement: a trader must be able to trust what the page shows before signing. Every change is judged against that first.

No open-source licence has been granted for the code yet. By opening a pull request you agree that your contribution can be used in Opal Desk under whatever licence the project later adopts.

## Ways to help

- **Report a bug** with the issue form. Never paste a seed phrase, a private key or a full invitation link.
- **Suggest an idea** with the request form.
- **Report a vulnerability privately.** See [SECURITY.md](SECURITY.md).
- **Send a pull request** for a bug, a test or the docs. For anything larger, open an issue first so we can agree on the approach.

## Set up

You need Node 22, Python 3.13 and, for the room service tests, PostgreSQL 16.

```bash
git clone <this repository>
cd opal-desk
cd settlement && npm ci && cd ..
pip install -r requirements.txt pytest
python3 -m http.server 8080 --directory public   # static pages
```

[`docs/development.md`](docs/development.md) covers the room service, the database and the Devnet key.

## Before you open a pull request

Run what CI runs:

```bash
cd settlement && npm test && npm run build && cd ..
python3 -I api/_network_test.py
python3 -m pytest -q api
node scripts/check-mainnet-lock.mjs
python3 -I scripts/check-links.py
node scripts/check-site.mjs
python3 -I scripts/check-doc-messages.py
python3 -I scripts/check-env.py
python3 -I scripts/check-release.py
python3 -I scripts/check-audit-scope.py
```

`npm run build` rewrites `public/devnet-room.mjs`. Commit it when anything under `settlement/` changed. CI fails if the committed bundle does not match its source.

If the page changed, look at these three views, on a narrow screen as well: the home page, an open offer, and the view just before the wallet signature. The two-wallet flow must still work.

## Rules that do not bend

1. **Mainnet stays locked.** Do not change `MAINNET_RELEASE_APPROVED` in `settlement/network.mjs` or `api/_network.py`. Unlocking is a release decision with its own process ([readiness checklist](docs/mainnet/READINESS.md)).
2. **Keep the two network tables in step.** `settlement/network.mjs` and `api/_network.py` describe the same networks. `api/_network_tables_test.py` checks them.
3. **No secrets.** No keys, database URLs or wallet secrets in code, tests, issues or screenshots.
4. **Say what is true.** Copy must not claim mainnet trading, a tech.fun partnership or an Opal token. Label Devnet and sample data as such.
5. **Privacy changes are product changes.** If a change alters what the service or the public can see, update the table in the README and [`docs/privacy.md`](docs/privacy.md) in the same pull request and call it out.
6. **The page stays dependency-free.** Plain HTML, CSS and JavaScript under a strict Content-Security-Policy. No third-party scripts, fonts or analytics.
7. **Tests make no network calls** and never touch a real database. `settlement/rooms_api_test.py` refuses to run against anything but localhost.

## Style

- Small pull requests with one purpose. Describe what changes for a trader, then how you checked it.
- Commit subjects in the imperative, under about 70 characters: `Refuse a quote above the early-access cap`.
- Messages the page shows say what happened and what to do next, in plain words.
- Match the code around you. `.editorconfig` holds indentation and line endings.
- Add a line to [CHANGELOG.md](CHANGELOG.md) under *Unreleased* for anything a user or integrator would notice.

## Conduct

Be direct and kind. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
