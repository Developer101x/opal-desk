## What changes

<!-- One or two sentences a trader or reviewer can follow. -->

## Why

## How it was checked

- [ ] `npm test` in `settlement/`
- [ ] `python3 -m pytest -q api` and `python3 -I api/_network_test.py`
- [ ] `npm run build` in `settlement/` and committed `public/devnet-room.mjs`, if anything under `settlement/` changed
- [ ] Looked at the three views from CONTRIBUTING.md, if the page changed: home on a narrow screen, an open offer, the view just before the wallet signature

## Safety

- [ ] `MAINNET_RELEASE_APPROVED` is untouched in `settlement/network.mjs` and `api/_network.py`
- [ ] No keys, database URLs or wallet secrets in the diff
- [ ] Copy does not claim mainnet trading, a tech.fun partnership or an Opal token
- [ ] If what the service can see changed, the privacy table in the README and `docs/privacy.md` changed with it
