# Internal findings

Weaknesses found by our own tests on 16 December 2026, before any independent review. Each open one is pinned by a test with a `FINDING` comment, so a fix has to update that test. None of them lets anyone move funds. This list is not a substitute for the review in [AUDIT-SCOPE.md](AUDIT-SCOPE.md).

## Fixed

| # | Where | What | Fix |
| --- | --- | --- | --- |
| 1 | `api/rpc.py` | The allowlist checked Python's reading of the request but forwarded the original bytes. A body with a repeated `method` key, or in UTF-16, could have read differently upstream | The forwarder now sends the checked object, serialised again |
| 2 | `api/rpc.py` | A `method` that was a list or object raised an unhandled error instead of a 400 | `checked()` asks for a string first |
| 3 | `api/devnet.py` | A DNS failure or timeout from the privacy service was an unhandled error | The relay answers 502 |
| 7 | `api/rooms.py` `reference_price` | The price pattern used `\d`, which also matches non-ASCII digits | The pattern accepts ASCII digits only |

## Open

| # | Severity | Where | What | Suggested fix |
| --- | --- | --- | --- | --- |
| 4 | Low | `api/rooms.py` `verified_wallet`, `api/devnet.py` | A small-order Ed25519 key (`01` followed by zeros) verifies for every message. It gains nothing over a throwaway keypair, and the mainnet early-access list still blocks it | Reject the known small-order keys before verifying |
| 5 | Low | `api/devnet.py` | No replay record: the same signed relay request is accepted again for 60 seconds. It costs provider quota only | Remember nonces for the window, or rate-limit per wallet |
| 6 | Low | `api/rooms.py` `reference_price` | An unexpected shape in the price feed's answer escapes as an uncaught error type. The handler still answers a generic 503 | Catch `AttributeError` and `OverflowError` with the others |
| 8 | Low | `public/amounts.js` `readQuote` | A legacy unit-price quote has no upper bound, so a very large counterparty-supplied value reads as payable. The settlement checks still apply | Apply the u64 bound to legacy quotes too |

## Noted, not counted as findings

- `api/rpc.py` has no caller authentication: a request without an `Origin` header passes. It needs per-client rate limits before mainnet (readiness checklist, Dependencies).
- `combineSettlementSignatures` trusts the two keys it is given and does not read the signers from the message. Its caller passes the room's wallets.
- `api/_network_test.py` runs its checks at import and has no `test_` functions, so pytest counts none of them. CI runs the file directly as well.
