# Changelog

What changed for people who use or build on Opal Desk. Versions follow [`versions.json`](versions.json). Opal Desk runs on Solana Devnet with test tokens; mainnet is locked in every version listed here.

## Unreleased

### Fixed

- The reference price accepts ASCII digits only. A price written in other digit characters is ignored.
- A malformed answer from the price source, or a malformed coin name, now gets a clear error instead of a generic one.
- Swaps settle again. The Devnet privacy program was updated on 16 December and rejected swaps built with the older privacy SDK. The SDK is now `@heliuslabs/spr` 0.10.0-alpha.
- Keys that no wallet can hold (the small-order points of the curve) are refused for room actions, relay requests and relay sessions.
- A public offer for a coin that has no confirmed mint on the deployment's network is refused by the service, not only by the page. On Devnet all four coins stay available.
- An old-style unit-price quote whose total is larger than any transfer can carry is no longer read as a quote.

### Changed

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
