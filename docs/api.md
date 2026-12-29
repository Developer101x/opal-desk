# Room service reference

What `api/rooms.py` accepts and answers. The room page is its only client today. This page is for people who read the code, test it or review it. It describes the Devnet preview. Mainnet is locked.

Related: [architecture](architecture.md) for how the service fits in, [privacy model](privacy.md) for what it can see, [troubleshooting](troubleshooting.md) for the messages a trader sees.

## One endpoint

Every call is a `POST` with a JSON object that names an `action`.

| Path | Actions | Largest body |
| --- | --- | --- |
| `/api/rooms` | all except the two below | 4 KiB |
| `/api/rooms?flow=swap` | `swap_read`, `swap_publish` | 64 KiB |

- An action sent to the wrong path is refused with 400.
- A request with an `Origin` header must come from the service's own host. Other origins get 403.
- Every answer is JSON with `Cache-Control: private, no-store`.
- An error is `{"error": "…"}` with one of these statuses:

| Status | Meaning |
| --- | --- |
| 400 | A field is missing or does not match its pattern |
| 403 | Wrong or missing credential, a signature that does not verify, or a wallet that may not act here |
| 409 | The request is valid but no longer fits the room: replaced, expired, already decided, cancelled |
| 413 | Body empty or too large |
| 429 | The service holds 5,000 rooms and takes no more |
| 503 | The service is paused, or the database or a chain lookup did not answer. Retry |

## Credentials

A room has two seats, **owner** (who created it) and **guest** (the invited trader). Each seat is a random 32-byte secret, written as 64 hex characters, that only that browser holds. The service stores the SHA-256 of each secret and never the secret.

Calls about one room send `Authorization: Bearer <secret>` and the room `id` (32 hex characters). A room lives for 24 hours. After that it answers 403 `Room unavailable.` like a room that never existed.

The terms and quotes of a room are encrypted in the browser with the room key. The service stores them as opaque text (`[A-Za-z0-9_-]`, 40 to 1,600 characters) and cannot read them. A public offer is the exception: its side, quantity and coin are public, and the service holds its room key to hand to the trader who takes it.

## Wallet signatures

Actions that commit a wallet carry three more fields:

| Field | Format |
| --- | --- |
| `wallet` | the wallet's public key, 64 hex characters |
| `timestamp` | Unix time in seconds, 10 digits. Accepted within two minutes of the service's clock |
| `signature` | Ed25519 signature, 128 hex characters |

The wallet signs these seven lines, joined by a line feed:

```
Opal Desk | Devnet quote only | No transfer
<host of the service>
<room id>
<action>
<wallet>
<timestamp>
<SHA-256 of the payload, hex>
```

The first line is the network's quote domain from `api/_network.py`, so a signature made for Devnet is worthless on another network, and the host line ties it to one deployment. The payload differs by action and is given below. The page reads the service's time from `/api/network` before signing, so a wrong device clock does not matter. A key that no wallet can hold (a small-order point) is refused.

## Public actions

These need no credential.

### `offers`

Open public offers, newest room first, at most 100. A taken offer is listed again when its taker walked away (see `claim`).

```json
{"offers": [{"room": "…", "side": "Sell", "qty": "1000", "coin": "tech"}]}
```

While the service is paused the answer is `{"offers": [], "paused": true}`.

### `settled`

The last 100 swaps that finalized through Opal Desk: `{"swaps": [{"signature": "…", "at": 1797340916}]}`. Signature and block time only. No wallets, coins or amounts are stored for this list.

### `reference_price`

Takes `coin` (`tech`, `bopzop` or `mermail`) and answers with the public market price of the real token in SOL, read from DexScreener and kept for 60 seconds: `price`, `dex`, `liquidityUsd`, `at`, `mint`, `source`. It is shown next to the price field as a reference. Nothing on Devnet is priced by it. This action does not touch the database.

## Opening a room

### `create`

Signed by the creator's wallet. No `Authorization` header.

| Field | Meaning |
| --- | --- |
| `id` | the new room's id |
| `owner`, `guest` | SHA-256 of the two seat secrets, 64 hex characters each. They must differ |
| `terms` | the encrypted terms |
| `public` | `true` for a public offer. Then also `side` (`Buy` or `Sell`), `qty` (a positive decimal with at most the network's token decimals), `roomKey` (43 characters) and optionally `coin` |

Signed payload: `terms + owner + guest`, followed for a public offer by `|public|<side>|<qty>|<roomKey>` and, when a coin is named, `|<coin>`.

Answers `{"created": true}`. 409 if the id is taken. 400 if the coin has no confirmed mint on this network.

### `claim`

Takes an open public offer. Sent with the claimant's own new secret as the bearer credential and signed by the claimant's wallet. Signed payload: the SHA-256 of that secret, in hex.

Answers `{"key": "<room key>"}`. The claimant becomes the guest. The creator's wallet cannot take its own offer (403). A second trader gets 409 `Another trader already took this offer.` The first claimant can repeat the call and gets the key again.

A taker who walks away does not keep the offer. Once nothing is agreed, no offer of the taker waits for a decision, and ten minutes have passed since the taker took the offer or last sent one, the offer is listed again and another wallet can claim it. The room then starts a new revision without a quote, and the earlier taker's credential stops working (403 `Room unavailable.`).

## Inside a room

All of these need the bearer credential of a seat.

### `read`

The state of the room as this seat may see it:

| Field | Meaning |
| --- | --- |
| `role` | `owner` or `guest` |
| `terms`, `quote` | the encrypted terms and the current encrypted quote, or `null` |
| `revision` | counts the quotes sent in this room |
| `fresh` | the current quote is still open: inside its five minutes and not declined |
| `declined`, `accepted` | the decision on the current quote |
| `seated` | a trader wallet has signed in this room |
| `ownWallet` | this seat's wallet once a quote is accepted, else `null` |
| `cancelled` | the accepted swap was cancelled by either side |
| `paused` | the kill switch is on |
| `now`, `deadline`, `expires` | the service's time, the end of the current quote and the end of the room, as ISO 8601 |

### `quote`

Guest only. Sends `quote` (encrypted), signed by the trader's wallet with the quote as payload. Each quote is a new revision and stays open for five minutes. A new one is refused while the current one is open (409), and after an acceptance (409). The trader's wallet must differ from the creator's, and it stays the same wallet for the life of the room.

Answers `{"quoted": true, "revision": n}`.

### `accept` and `decline`

Owner only. Both send back the exact `quote` they decide on and may send its `revision`. If the room has moved on, the answer is 409 `This offer was replaced. Reload to see the current one.`, so a stale tab cannot decide on a quote it never showed. Signed by the wallet that created the room, with the quote as payload.

Answers `{"accepted": true, "revision": n}` or `{"declined": true, "revision": n}`. Repeating the same decision returns it again. An expired quote cannot be accepted.

### `swap_read` and `swap_publish`

Only after an acceptance, and on the `?flow=swap` path. The two browsers exchange the encrypted parts of the swap through the service.

`swap_publish` stores one part for this seat: `phase` and `payload` (encrypted, up to 64,000 characters).

| Phase | What it is |
| --- | --- |
| `leg` | this seat's proven private payment. Fixed for the room, so only one swap can settle |
| `signature` | this seat's signature on the shared transaction |
| `signature/1` to `signature/19` | a signature on a rebuilt draft after the blockhash expired. Rounds open in order |
| `receipt` | this seat's confirmation after settlement |
| `cancel` | ends the swap for both seats, so each wallet takes its deposit back |

A part cannot be replaced: publishing a different payload for the same seat and phase gives 409. After a `cancel`, every other phase gives 409.

Both actions answer with all parts of the room and the two wallets: `{"parts": [{"role": "owner", "phase": "leg", "payload": "…"}], "owner": "<hex>", "guest": "<hex>"}`.

### `settlement_network`

Only after an acceptance. Asks the chain whether this deployment reaches the right network and the Privacy Rings pool, and whether the indexer and the prover answer: `{"network": "pool_verified", "indexer": "reachable", "prover": "reachable"}`. Otherwise `network` is `unverified` or `unconfigured`. The browser verifies the prover's attestation on its own. This answer only says the service is there.

### `settlement_status`

Only after an acceptance. Takes `signatures`, up to 20 transaction signatures separated by commas, and answers with `{"value": [...]}`: for each one `null` or `slot`, `err` and `confirmationStatus`. The first finalized swap of a room is added to the public `settled` list, after the service has checked on chain that exactly this room's two wallets signed it.

## While the service is paused

The kill switch ([runbook](mainnet/RUNBOOK.md)) refuses `create`, `claim`, `quote`, `accept` and every `swap_publish` phase except `cancel` with 503. `read`, `decline`, the `cancel` phase, `swap_read` and the chain lookups keep working, so a trader can always see the room and take a deposit back.
