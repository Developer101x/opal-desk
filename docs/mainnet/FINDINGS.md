# Internal findings

Weaknesses found by our own tests, before any independent review. The first eight were found on 16 December 2026 and fixed by 19 December, the ninth was found and fixed on 24 December. None of them let anyone move funds. This list is not a substitute for the review in [AUDIT-SCOPE.md](AUDIT-SCOPE.md).

## Fixed

| # | Where | What | Fix |
| --- | --- | --- | --- |
| 1 | `api/rpc.py` | The allowlist checked Python's reading of the request but forwarded the original bytes. A body with a repeated `method` key, or in UTF-16, could have read differently upstream | The forwarder now sends the checked object, serialised again |
| 2 | `api/rpc.py` | A `method` that was a list or object raised an unhandled error instead of a 400 | `checked()` asks for a string first |
| 3 | `api/devnet.py` | A DNS failure or timeout from the privacy service was an unhandled error | The relay answers 502 |
| 7 | `api/rooms.py` `reference_price` | The price pattern used `\d`, which also matches non-ASCII digits | The pattern accepts ASCII digits only |
| 6 | `api/rooms.py` `reference_price` | An unexpected shape in the price feed's answer, or a `coin` that was not text, escaped as an uncaught error type | Both now get the clear refusal every other bad input gets |
| 4 | `api/rooms.py` `verified_wallet`, `api/devnet.py` | A small-order Ed25519 key (`01` followed by zeros) verified for every message, so a "wallet" nobody holds could sign room actions and relay requests | `api/_keys.py` refuses the seven small-order encodings, with either sign bit, before any signature is checked. This covers wallet keys and relay session keys. Its test derives the list from the curve equation |
| 5 | `api/devnet.py` | No replay record: the same signed relay request was accepted again for 60 seconds, without limit | Every verified request is counted against its wallet's minute in `opal_relay_use`. Past the budget (`relay_requests_per_minute`, 600) the relay answers 429 and forwards nothing. A repeat inside the window is still accepted, because two honest reads in the same second can be identical, but it now spends the wallet's budget |
| 8 | `public/amounts.js` `readQuote` | A legacy unit-price quote had no upper bound, so a very large counterparty-supplied value read as payable | A legacy total above u64 is no quote, like a v2 quote above the limit |
| 9 | `api/rpc.py` | The RPC forwarder is meant for mainnet, but it answered on Devnet too, where no page uses it. It has no caller authentication, so anyone could spend the Helius quota that the relay needs for swaps | The network tables say which network uses the forwarder. On Devnet it answers 404 and forwards nothing |

## Open

None of the nine is open. New ones go here, each pinned by a test with a `FINDING` comment.

## Noted, not counted as findings

- `api/rpc.py` has no caller authentication: a request without an `Origin` header passes. It needs per-client rate limits before mainnet (readiness checklist, Dependencies). The relay's per-wallet budget does not cover it.
- `npm audit` reports three low-severity advisories, all one chain: `elliptic` (GHSA-848j-6mx2-7j84), used by `@phala/dcap-qvl`, used by the pinned `@heliuslabs/spr` to check the prover's attestation. No fixed `elliptic` exists. Check again when the SDK is upgraded (readiness checklist, Dependencies), and ask the reviewer whether the attestation check is affected.
- `combineSettlementSignatures` trusts the two keys it is given and does not read the signers from the message. Its caller passes the room's wallets.
