# Architecture

Opal Desk has four parts. None of them holds user funds or a key that can move them.

```mermaid
flowchart LR
  subgraph Browser["Each trader's browser"]
    Page["Room page<br/>public/room.js"]
    Bundle["Settlement bundle<br/>public/devnet-room.mjs"]
    Wallet["Wallet extension"]
  end
  Rooms["Room service<br/>api/rooms.py + PostgreSQL"]
  Relay["Relay<br/>api/devnet.py"]
  Rpc["RPC forwarder<br/>api/rpc.py<br/>(mainnet only)"]
  Rings["Solana Privacy Rings<br/>(Helius)"]
  Chain["Solana"]

  Page --> Bundle
  Bundle --> Wallet
  Page -- "encrypted quotes, swap parts" --> Rooms
  Bundle -- "signed requests" --> Relay --> Rings
  Bundle -- "Devnet: the public endpoint" --> Chain
  Bundle -. "mainnet" .-> Rpc -.-> Chain
  Rings --> Chain
```

## The parts

| Part | Code | What it does | What it is trusted with |
| --- | --- | --- | --- |
| Site and room page | `public/` | Shows the terms, collects the quote, drives each step, encrypts room data in the browser | Showing exactly what will be signed |
| Settlement bundle | `settlement/`, built into `public/devnet-room.mjs` | Derives the private key material, deposits, proves each side's payment, checks the other side's payment, compiles and signs the shared swap, withdraws | The checks on mint, amount and recipient |
| Room service | `api/rooms.py` | Stores rooms, roles, encrypted quotes, public offers and encrypted swap parts. Enforces who may act and in which order. Holds the kill switch | Ordering and access. Not amounts in invite-only rooms, and never funds |
| Relay and RPC | `api/devnet.py`, `api/rpc.py` | Forward authenticated requests to the privacy service and an allowlist of JSON-RPC methods, so the provider key stays on the server. On Devnet the browser asks the public endpoint itself, and the RPC forwarder answers nothing | Keeping the key private and refusing everything off the allowlist |

Solana Privacy Rings does the settlement underneath, through `@heliuslabs/spr`. Opal adds the quote room, the checks and the joint signing.

## One swap, end to end

```mermaid
sequenceDiagram
  participant S as Seller
  participant R as Room service
  participant B as Buyer
  participant C as Solana (Privacy Rings)

  S->>R: create room (wallet-signed, terms encrypted)
  S-->>B: invitation link, key in the fragment
  B->>R: quote (wallet-signed, encrypted)
  S->>R: accept the exact revision
  S->>C: deposit missing tokens to own private balance
  B->>C: deposit missing SOL to own private balance
  B->>R: own payment part and first signature (encrypted)
  S->>R: own payment part
  Note over S,B: each browser checks the other side's payment against the agreed terms
  S->>C: second signature, one transaction with both payments
  C-->>S: finalized, same signature for both
  C-->>B: finalized, same signature for both
```

1. **Create.** The seller signs a message with the terms. No funds move. For an invite-only room the room key stays in the link fragment and never reaches the service.
2. **Quote and accept.** The buyer takes the price or names another total. Every quote has a revision number, and the seller accepts one exact revision within five minutes. A repeated accept is harmless.
3. **Deposit.** Each side registers its private wallet once and deposits what is missing. Deposits are public on chain.
4. **Prove and check.** Each browser builds and proves its own private payment. The other browser checks the proven output against the agreed recipient, mint and amount (`settlement/swap.mjs`).
5. **Sign together.** Both payments go into one transaction. The buyer signs first, the seller second, and each signature is verified over the locally compiled message (`public/settlement-signatures.mjs`). Either both payments settle or neither does.
6. **Receipt and withdrawal.** Both sides see the same signature and their own private balance. A withdrawal moves the received amount to the public wallet.

**When it does not happen.** Either side can cancel an accepted swap. The browser stores a cancellation in the room first. From then on the service refuses payments and signatures for that room, and neither browser signs. Only then does the wallet withdraw its private balance, so a withdrawal never competes with the swap. A wallet that has signed must wait until its signature has expired, because until then the other side can still complete the swap.

## Networks and the mainnet lock

One deployment serves one network, chosen by `OPAL_NETWORK` (default `devnet`). Each side has one network table: `settlement/network.mjs` for the browser and `api/_network.py` for the service. They hold the genesis hash, the token decimals, the signed-message prefixes, the early-access list and the trade-size cap, and a test keeps them in step.

Mainnet is described in those tables but locked twice: `MAINNET_RELEASE_APPROVED` must be true in code, and the deployment must set `OPAL_MAINNET_RELEASE=approved-real-funds`. CI fails when the code flag is on. Signed messages use different prefixes per network, so nothing signed on Devnet can be replayed on mainnet.

## Stopping trading

A `pause` row in the `opal_service_flags` table, or `OPAL_PAUSE=1`, makes the room service refuse new rooms, offers, quotes, acceptances and swap parts within ten seconds. Rooms stay readable, and a wallet can still cancel and withdraw. See the [runbook](mainnet/RUNBOOK.md).

## Data the service stores

Room identifiers, hashed credentials, wallet addresses, timestamps, quote revisions, encrypted terms and encrypted swap parts. For public offers it also stores the coin, side, quantity and the room key. It never stores a wallet key. See the [privacy model](privacy.md).
