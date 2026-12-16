# Security

Opal Desk is a Solana Devnet preview with test tokens. The code has had no independent security review yet, and mainnet is locked in code. We still want to hear about problems now, before real funds are possible.

## Report a vulnerability

Report privately. Do not open a public issue and do not post exploit details.

1. If this repository shows a **Report a vulnerability** button under the Security tab, use it. It opens a private advisory that only the maintainers can read.
2. Otherwise send a direct message to [@OpalDeskApp](https://x.com/OpalDeskApp) on X. Say only that you have a security report, and we will agree on a private channel for the details.

Please include what you found, the steps to reproduce it on Devnet, and what an attacker could gain. Never send a seed phrase or a private key. We will never ask for one.

We aim to answer within three working days and to tell you what we plan to do within ten. There is no bug bounty yet. With your permission we credit you in the changelog once a fix is out.

## In scope

- The quote room and site in `public/`
- The settlement code in `settlement/`: payment preparation, the checks on mint, amount and recipient, and the shared signing flow
- The service in `api/`: rooms, the relay to the privacy service, the RPC forwarder and the network lock
- Anything that lets someone read a quote they should not see, sign something other than what the page shows, take the other side's payment without paying, or switch on mainnet

The full list for reviewers is in [`docs/mainnet/AUDIT-SCOPE.md`](docs/mainnet/AUDIT-SCOPE.md).

## Out of scope

- Solana Privacy Rings itself and the `@heliuslabs/spr` SDK. Report those to Helius.
- Wallet extensions and tech.fun. Report those to their teams.
- Findings that need a compromised device or a stolen invitation link. Anyone holding an invite-only link can read that room's quote, by design. See [`docs/privacy.md`](docs/privacy.md).
- Denial of service through volume, and reports from automated scanners without a working example.

## Testing rules

Use Devnet and your own test wallets. Do not try to read or disturb other people's rooms, and do not run load tests against the preview deployment.

## Security properties we hold ourselves to

- No Opal server key can move user funds. Funds move only when a wallet signs.
- Both traders sign the same transaction message, and each side checks mint, amount and recipient against the agreed quote before the wallet prompt.
- Mainnet needs two switches, one in code and one in the deployment. CI fails when the code switch is on (`scripts/check-mainnet-lock.mjs`).
- Devnet and mainnet use different prefixes for signed messages, so a signature for one cannot be replayed on the other.
