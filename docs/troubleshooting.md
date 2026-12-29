# Troubleshooting

What the quote room says when something does not go through, what it means, and what to do. Every quoted message below is the exact text the page or the room service shows. CI checks that each one still exists in the code.

Two things hold in every case on this page:

- **No message here means funds were lost.** Funds move only when your wallet approves a transaction. A refused step moved nothing.
- **Do not deposit or pay a second time** because a balance looks old. Read the balance again first.

Opal Desk is a Solana Devnet preview with test tokens.

## Opening a room or a link

> This link is incomplete. Ask for the invitation again and open the whole link, including everything after the # sign.

The part after `#` is the room key. Some chat apps cut it off or break the link across lines. Ask the other person to send it again, and copy the whole link.

> This room is closed or the link is not valid any more. Rooms close 24 hours after they are opened, and a public offer goes to another wallet when its taker sends no offer for ten minutes. What you paid in or received stays in your private balance.

Open a new room. If you had already deposited for this room, your deposit is still in your private balance and you can use it in the next room.

> Another wallet took it, or the room closed after 24 hours. No funds moved. Open your own room or pick another offer.

A public offer goes to the first separate wallet that claims it.

> A separate wallet must take an open offer.

You are connected with the wallet that created the offer. Take it with a different wallet, or wait for someone else.

> Room capacity reached.

The preview limits how many rooms can be open at once. Try again later.

## Wallets and signatures

> Signature expired. Sign again.

A signed request is valid for two minutes, and the wallet prompt stayed open longer than that. Press the button again and approve it sooner.

> Wallet signature could not be verified.

The signature does not match the wallet address or the request. Reconnect the wallet and try again. If you switched accounts inside the wallet, switch back.

> The wallet account changed. Check the address shown here before you continue.

Your wallet now reports a different account than the one you connected. Compare the address on the page with the one you mean to trade with.

> This is not the wallet that signed your side of the offer. Switch back to that wallet. Nothing was signed.

Each side of a room belongs to one wallet from the first signed step on.

> Use the wallet that created this room.

Only the wallet that opened the room can accept or decline offers in it.

> Use the original, separate trader wallet.

The buyer's seat is already taken by another wallet, or you are trying to answer your own room.

## Offers and quotes

> Your current offer is still open. Wait for the decision or until it expires.

One offer at a time. The seller has five minutes to accept or decline. After that you can send a new one.

> This offer expired. Nothing was agreed.

The five minutes passed. Send a new offer.

> This offer was replaced. Reload to see the current one.

The other side sent a newer offer while you were looking at an older one. An acceptance always applies to one exact offer, so reload and decide on the current one.

> This offer was already accepted. Reload the room.

The terms are locked. Reload to continue with the deposit.

> You already declined this offer. Wait for a new one.

> The stored offer is not a payable amount. Nothing was agreed. Ask for a new offer.

The page could not read the offer as an amount it can pay. Nothing is locked.

> No reference price is available right now. Name your own total.

The reference price comes from a public market feed and is only a guide. The room works without it.

## Balances and deposits

> Private balance is still syncing. Nothing is lost. Read balances again in a moment.

> The privacy service has not caught up with your last transaction yet. Nothing is lost. Try again in a minute.

The privacy service follows Solana by some seconds, sometimes by a minute or more. Wait a little and read the balances again, or press the same button again. Do not deposit again.

> The privacy service does not answer right now. Try again in a few seconds, nothing is sent twice.

The page could not reach the privacy service, or it answered with an error. The page asks again by itself for some seconds before it shows this. Check your internet connection and press the same button again.

> A transaction is valid for about 30 seconds after your wallet shows it. Start it again and approve it in that time.

You approved a deposit, a registration or a withdrawal too late, and it was not sent. Press the same button again.

> This step did not finish. Try it again, nothing is sent twice. The privacy SDK says:

A deposit, a payment proof or a withdrawal stopped inside the privacy software. What follows names the reason, for example `WALLET_SYNC` while your private balance is still being read. Press the same button again after a few seconds. If the same text comes back, [open an issue](https://github.com/Developer101x/opal-desk/issues) and include that text. It never holds a key, but it can name a public wallet address.

> does not answer right now. It limits how often one internet connection may ask. Try again in a few seconds, nothing is sent twice.

The public Solana endpoint refuses a connection that asks too often. That happens most easily when both traders sit behind the same internet connection, for example when you test with two wallets at home. The page waits and asks again by itself for up to half a minute before it shows this. Press the same button again.

> Try it again in a few seconds, nothing is sent twice.

Solana answered with an error. The number in the message names it. Press the same button again. If the same number comes back, [open an issue](https://github.com/Developer101x/opal-desk/issues) and include it.

SOL in your wallet pays network fees. It does not pay for the swap until you deposit it into your private balance. The page names the amount that is missing on your side. Devnet SOL is free at [faucet.solana.com](https://faucet.solana.com).

> Devnet does not give out this test token right now. Nothing was signed.

The free test tokens come from a faucet program on Devnet. The page tries the transaction before it asks your wallet, and Devnet refused it. Check that the wallet holds at least 0.002 Devnet SOL, and try again later.

> Devnet has not confirmed the test tokens yet. Read your balances again in a minute.

> Devnet refused the test tokens. Nothing arrived. Try again.

If the tokens did not arrive, take them again. The only cost is a network fee in Devnet SOL.

## Signing the swap

> Sign the current swap draft first.

The swap was prepared again, for example because the first draft expired. Sign the current one.

> This settlement step already exists.

That step was already stored, usually because of a second click or a second tab. Reload the room. It shows the next step.

> This swap is final. While your private balance is updating, the privacy service is catching up. Do not pay or deposit again.

Both sides see the same transaction signature. You can look it up in an explorer.

> The time to sign has passed. Nothing moved. The buyer can sign again in a moment.

The buyer signs first, then the seller within about 30 seconds. The page counts them down. Solana takes a signed transaction for 150 blocks only, and it halved its block time in 2026, so this was about a minute before. Have both wallets unlocked and both pages open before the buyer signs. A swap that ran out of time moved nothing, and the same room continues with a new signature.

## The service

> The room service did not answer. Try again.

A network problem between your browser and the service. Your room is unchanged.

> Opal Desk is paused by its operator. New rooms, offers, quotes and swap signatures are on hold.

The operator has paused new trading. Rooms stay readable. See the [incident runbook](mainnet/RUNBOOK.md) for what a pause covers.

## After a reload

You can reload at any step, or close the page and open the same link again. Press the main button to connect your wallet, and the room continues where it was. A deposit that was already sent is found again and not made twice. If the time to sign ran out meanwhile, the buyer signs again.

If a room still looks stuck, stop the swap as described below, or open a new room with the same person. What you deposited stays in your private balance and can pay for that swap.

## A swap that does not happen

To stop a swap, open “Stop this swap” in the room and press “Cancel and take my deposit back”. That ends it for both sides. Your private balance goes back to your public wallet after you confirm the amount.

> This swap was cancelled. Nothing was exchanged. Open a new room to trade.

You or the other side stopped the swap. If you deposited for it, press “Take my deposit back” in that room.

> You signed this swap and it can still settle. Wait until the time to sign has passed, then cancel.

Your signature is valid for about 30 seconds. After that nothing can move any more, and you can cancel.

A room closes after 24 hours. A deposit you left in it stays in your private balance. It pays for your next swap, or you take it back from your next room in the same way.

## Still stuck

Open an issue with the bug form. Say which message you saw and at which step. Never paste a seed phrase, a private key or a full invitation link. For anything that could put funds or quotes at risk, report privately as described in [SECURITY.md](../SECURITY.md).
