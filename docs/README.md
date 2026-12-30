# Opal Desk documentation

Opal Desk is a Solana Devnet preview with test tokens. Mainnet is locked.

## Understand it

- [Architecture](architecture.md): the page, the settlement bundle, the room service and the relay, and what each one is trusted with
- [Privacy model](privacy.md): who can see what, in an invite-only room and in a public offer
- [Troubleshooting](troubleshooting.md): what each message in the room means and what to do
- [Glossary](glossary.md): room, quote, block, private balance and the other terms the page uses

## Work on it

- [Development](development.md): local setup, tests, the room service, the Devnet key
- [Service reference](api.md): every action of `api/rooms.py`, its fields, signatures and answers, and the same for the relay, the RPC forwarder and the network script
- [Contributing](../CONTRIBUTING.md) and [AGENTS.md](../AGENTS.md)
- [Changelog](../CHANGELOG.md) and [versions.json](../versions.json)

## Mainnet preparation

- [Readiness checklist](mainnet/READINESS.md)
- [Security review scope](mainnet/AUDIT-SCOPE.md)
- [Incident runbook](mainnet/RUNBOOK.md)
- [Internal findings](mainnet/FINDINGS.md)

## For traders

The guide for using a room is on the site: [How it works](https://opal-desk-preview.vercel.app/#/how) and [Docs](https://opal-desk-preview.vercel.app/#/docs).
