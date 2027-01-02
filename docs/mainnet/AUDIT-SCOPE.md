# Opal Desk security review: scope

This brief is for an independent reviewer. It covers Opal's own code, which handles quoting, checking and joint signing. Solana Privacy Rings (Helius) does the settlement underneath and has its own audits (Certora, ZK Security, OtterSec). Those programs and circuits are out of scope. How Opal uses them is in scope.

## What Opal does

Two wallets agree on a fixed token amount for a total in SOL, inside a quote room. Each wallet deposits what it is missing into its own Privacy Rings balance. Then each wallet builds and proves its own outgoing private transfer, and the browser checks the other side's proof against the agreed terms. Both transfers go into **one** Solana transaction that both wallets sign, so either both payments settle or neither does. The Opal service never holds user funds or keys that can move them.

## In scope

About 2,830 lines at the commit under review (line counts as of 2 January 2027). `python3 -I scripts/check-audit-scope.py` prints the current count per file. CI runs it and fails when a file that runs for a trader is missing from this table.

| Area | Files | Lines | Focus |
| --- | --- | --- | --- |
| Swap construction | `settlement/swap.mjs` | 49 | Checks each leg's output against recipient, mint, amount and tree. Only the signer-authorized circuit is allowed. No public transfers or program data can be injected. |
| Joint signing | `public/settlement-signatures.mjs` | 37 | Exactly two signers, buyer in slot 0. Each signature is verified over the locally compiled message. A peer cannot substitute message bytes. |
| Browser settlement | `settlement/browser-room.mjs` with `withdrawal.mjs`, `signing-window.mjs`, `patient-fetch.mjs` and `refusal.mjs` (bundled to `public/devnet-room.mjs`) | 603 | Key derivation, including the HKDF fallback for wallets that won't sign the Rings derivation message. The relay session key. Checks on what a wallet may change in a transaction. Deposit, prepare, sign, settle, cancel and withdraw flows. Draft rounds and blockhash expiry. Resume state in `localStorage`. |
| Free test tokens | `settlement/test-tokens.mjs` | 55 | Devnet only. Builds one transaction that the wallet of the visitor alone signs. Must refuse on mainnet. |
| Private payment helper | `settlement/private-wallet.mjs` | 53 | Selecting inputs and proving a payment outside the browser. |
| Network selection | `settlement/network.mjs`, `api/_network.py`, `api/network.py` | 226 | The page loads `api/network.py` as a script before its own: it may only ever answer with the network name and the time of the service. Mainnet locks. Domain separation of all signed messages. No way to mix networks between the page, the bundle and the service. |
| Room service | `api/rooms.py` | 520 | Capability tokens, wallet-signed actions, quote revisions and acceptance, offer claiming, swap-part storage and conflict rules, cancellation, settled-swap verification. Data stored and logged. |
| Privacy relay | `api/devnet.py`, `api/_keys.py` | 181 | Refusal of small-order keys. Request authentication (room credential, wallet grant, session key), route allowlist, replay window and the per-wallet request budget, size limits, no open proxying of the Helius key, redirect handling. |
| Keyed RPC | `api/rpc.py` | 92 | Shut on Devnet. Method allowlist, one call per request, size limit, same-origin check, no redirects. The Helius key must not reach the browser or an error message, and the forwarder must not become an open proxy. |
| Room page | `public/room.js`, `public/wallet.js`, `public/amounts.js`, `public/impact.js`, `public/tick.js` | 985 | The price impact note under the reference price is an estimate and must never reach a signed amount. Amount parsing and units. What is shown before each signature, compared with what is signed. Invite-link fragment handling. Network label. Content-Security-Policy in `desk.html`. |

## Questions we want answered

1. **Fund safety.** Can either party, the service or a third party with a room link end up with a transaction where one payment settles and the other doesn't? Or with a different amount, mint or recipient than the agreed terms?
2. **Double spending in Opal's own flow.** Can retries, reloads, a second tab or a second signature round lead to a second deposit, a second swap, or a withdrawal that spends a prepared payment? Cancelling withdraws the funds of a prepared payment on purpose: can a cancelled swap still settle, or a signed one be cancelled too early?
3. **Signature misuse.** Can a message Opal asks a wallet to sign (quote, relay grant, key derivation, transaction) be replayed in another room, at another host or on another network, or used to move funds? Is the HKDF key fallback sound, and is its message clear to users?
4. **Transaction changes by wallets.** Is the allowlist in `submitOwn` for wallet-added compute-budget and Lighthouse instructions strict enough?
5. **Service trust.** What can a malicious or compromised Opal service do? Can it change terms, swap parts or the shown counterparty? Can it learn private amounts beyond what the README states?
6. **Relay.** Can the relay be used without a valid room seat, or to exhaust or leak the Helius key? On mainnet, can integration wallets get in?
7. **Privacy claims.** Does the "What is private" table in the README match what the code and the chain actually reveal?
8. **Web security.** XSS and injection in the room page. CSP strength. Invite keys leaking through the Referer header, logs or analytics.
9. **Mainnet locks.** Can mainnet be reached in any way while either flag is off?

## Out of scope

- Privacy Rings programs, circuits, prover, TEE and indexer (Helius). The reviewer should still check that Opal pins the signed TEE policy and verifies attestation the way Helius intends.
- `@solana/kit` and wallet extensions themselves.
- The marketing pages (`public/index.html`, `public/handbook.js`, `public/preview/`) and brand assets, except for the CSP and any script they share with the room.
- Test harnesses and recording scripts (`settlement/*test*`, `capture-walkthrough.mjs`, `cancel-walkthrough.mjs`, `browser-resume-harness.mjs`, `devnet-v2-wallet.py`). They are useful as reproduction tools.

## What we provide

- The repository at a tagged commit. The open items in READINESS.md section 3 should land first, so the review covers the code that will ship.
- The Devnet deployment and funded Devnet test wallets for both roles.
- Finalized Devnet transactions as a reference: a [swap](https://solscan.io/tx/reuS9Qv2TvnbCYeTuNw9FmPx9WctBf1nsxjkLxRM8K8NsAgGPdDRYrQRKua8BsEPZPU7s8RtECsWJuJDcBPC1Xb?cluster=devnet), a [swap after both sides were interrupted](https://solscan.io/tx/2WRP2hQUuVG8PzSHgpDfqqQ1iSnWjGejRS4oHC8c7gzcy2qNRT46653KsSyotvXtPxzoMexgm124AyVykzSnqBDy?cluster=devnet), and the withdrawal of a [token](https://solscan.io/tx/36gCRdS5ZcbyriD5UgxVjwV5Go7wGQfxHVbbwFVJ5DK3F68qaMBoCgg1gVXM6i1V1iNowD78VpjXosQjWzBvHqx9?cluster=devnet) and of [SOL](https://solscan.io/tx/4163CRHkXjS9ovNqkAS5Tw2beFcCJJcMWhm5giREHEZSR1KcbwfvfuqBuPXVGqoTZmCJybyrQa8FBi4wNwAy5Kjv?cluster=devnet).
- Tests: `cd settlement && npm test`, `python3 -I api/_network_test.py`, and `settlement/rooms_api_test.py` against a local room API.
- A point of contact and a private channel for reporting critical findings.

## Deliverables we expect

- Findings ranked by severity, each with a reproduction and a suggested fix.
- A re-check of the fixes.
- A short public summary that Opal can link from its Security docs page.

## Choosing a reviewer

Look for firms with Solana and zero-knowledge client experience, and ideally prior work on Privacy Rings integrations. Ask them for a fixed-scope quote based on this document. Budget for a fix-and-recheck round too.
