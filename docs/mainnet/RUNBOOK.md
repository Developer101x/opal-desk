# Opal Desk incident runbook

Draft of 16 December 2026, for the mainnet deployment. It is not signed off yet. Fill in the names and contact channels marked *to decide* before the first real-funds trade (see [READINESS.md](READINESS.md), section 5).

## Who decides

- **Pausing.** Anyone on the operator rota may pause straight away when funds could be at risk, then tell the founder. A pause stops new trading. It never moves or locks user funds, so pausing early is cheap. On-call rota and contact channel: *to decide*.
- **Resuming, rolling back, telling the public.** The founder decides. If the founder can't be reached, their named deputy decides: *to decide*.
- **Locking mainnet completely** (setting `MAINNET_RELEASE_APPROVED` back to false, or removing `OPAL_MAINNET_RELEASE`) needs a redeploy. Use it only when the pause is not enough, for example when the room page or the settlement bundle itself is at fault.

## What Opal holds, and what it can't do

- Opal never holds user funds or a key that can move them. Each wallet's private balance in Solana Privacy Rings belongs to keys derived from that wallet's own signature. The service keeps encrypted room terms, wallet addresses, timing, swap parts that both wallets already signed, and the Helius API key.
- Opal can't freeze, move or withdraw anyone's private balance, and it can't finish a swap on its own: a swap needs both wallets' signatures in one transaction.
- Keep it that way. Any change that would give the service a key able to move user funds is a release decision and needs a new security review.

## How to pause

Pausing is a database row, so it needs no redeploy. Every function instance reads it again within 10 seconds (`FLAG_TTL` in `api/rooms.py`).

Pause:

```sql
INSERT INTO opal_service_flags(name, enabled, note)
VALUES ('pause', true, 'incident <date>: <short reason>, by <name>')
ON CONFLICT (name) DO UPDATE SET enabled = excluded.enabled, note = excluded.note, updated = now();
```

Resume, after the founder agrees:

```sql
UPDATE opal_service_flags SET enabled = false, note = 'resumed <date> by <name>', updated = now()
WHERE name = 'pause';
```

Check the state:

```sql
SELECT name, enabled, note, updated FROM opal_service_flags;
```

The table is created by the room service on its first request. If the database itself is down, Opal is effectively paused already, because every room action fails closed.

As a fallback, `OPAL_PAUSE=1` in the deployment's environment pauses too, whatever the table says. On Vercel, an environment change only takes effect after a redeploy, so prefer the table.

### What a pause stops

| Stopped (answers 503 "Opal Desk is paused…") | Still works |
| --- | --- |
| Opening a room or a public offer | Reading a room, its state and the agreed quote |
| Taking a public offer | Declining an open quote |
| Sending a quote | Reading the swap parts already stored |
| Accepting a quote | Chain lookups: settlement status, settled swaps, network check |
| Storing a new payment or swap signature (`swap_publish`) | The privacy relay (`/api/devnet`) and RPC proxy (`/api/rpc`), so deposits, balance reads and withdrawals keep running |

The public offer list shows no offers while paused. A swap that both wallets have already signed and submitted can't be stopped by Opal. It either lands on chain or expires within about 30 seconds.

## How to tell users

1. Pause first, then post a short status note on the site and the project's channels: what is paused, that no funds were moved by Opal, and that private balances stay with each wallet. Channels: *to decide*.
2. Update the note when anything changes, and when trading resumes.
3. Within a week, publish a short write-up: what happened, which rooms were affected, what changed.

## How users withdraw

### While Opal is up (paused or not)

A wallet withdraws from the room page after its room's swap is final: the withdrawal button moves the received amount from the private balance to the same public wallet. A pause doesn't block this.

Known limits that the operator must keep in mind:

- **Withdrawing a deposit when no swap happened.** The room page only offers a withdrawal after the room's swap is final, so a payment prepared for that swap is never spent twice. A wallet that deposited and then never swapped (the other side left, the room was paused or expired) can't withdraw that deposit through Opal today. The funds are safe in its private balance; see the next section. This is an open item in READINESS.md.
- **Room expiry.** The relay only serves wallets of an accepted room for 24 hours after the room opened. After that, the room page can't reach the privacy services for that room.

### When Opal is down, or the room is gone

The private balance belongs to the wallet's keys, not to Opal. Any Privacy Rings client can withdraw it with the same keys, for example the `@heliuslabs/spr` SDK (`buildWithdrawalTransaction`) against a Helius endpoint, or a wallet or app that supports Privacy Rings.

- Wallets that signed the standard Privacy Rings key-derivation message have standard keys. Any Privacy Rings client derives the same keys from the same wallet.
- Wallets that refused that message (Phantom, for example) got keys from Opal's own readable message, `Opal Desk private balance key` (see `settlement/browser-room.mjs`). Those keys are valid Privacy Rings keys, but only code that signs the same message can derive them. Keep a minimal withdrawal tool for these wallets ready before launch, outside the Opal deployment, and link it from the status note. *To build.*

## After the incident

- Keep the pause on until the cause is understood and fixed, or proven harmless.
- Write down the timeline, the rooms affected (by room id only) and the decision to resume.
- Re-run the tests listed in [AUDIT-SCOPE.md](AUDIT-SCOPE.md) before resuming. If code changed in scope of the security review, ask the reviewer whether it needs a re-check.
