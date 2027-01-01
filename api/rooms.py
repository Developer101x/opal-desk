"""Capability-authorized, encrypted RFQs. No wallet custody or settlement."""
import secrets
import time
from cryptography.exceptions import InvalidSignature
import hashlib
import json
import os
import re
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlencode, urlsplit
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import psycopg
from psycopg.rows import dict_row

import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _network import active_network, helius_key  # noqa: E402
from _keys import wallet_key  # noqa: E402


class Problem(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


# The Privacy Rings program has the same ID on Devnet and mainnet (helius.dev/docs/privacy/addresses).
SHIELDED_POOL = "ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW"


def settlement_network():
    net = active_network()
    api_key = helius_key(net)
    if not api_key:
        return {"network": "unconfigured"}
    endpoint = net["helius"] + "/?" + urlencode({"api-key": api_key})
    requests = [
        {"id": 1, "method": "getGenesisHash"},
        {"id": 2, "method": "getAccountInfo", "params": [SHIELDED_POOL,
            {"commitment": "confirmed", "encoding": "base64", "dataSlice": {"offset": 0, "length": 0}}]}
    ]
    body = json.dumps([dict(item, jsonrpc="2.0") for item in requests]).encode()
    request = Request(endpoint, data=body, headers={"Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=5) as response:
            by_id = {r["id"]: r["result"] for r in json.load(response)}
        account = by_id[2]["value"]
        if by_id[1] == net["genesis"] and account and account["executable"] is True:
            return privacy_services(api_key, net)
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return {"network": "unverified"}


# The real TECH token on Solana mainnet. Only its public market price is read, as a reference
# for pricing test blocks. Nothing is sent to or signed for mainnet.
REFERENCE_MINTS = {"tech": "7tbuLDPa5RFZcZDPRrJG3PaaDw2g5LEpiawkHhPDtech",
    "bopzop": "2woXqTQ8GwzwRvheTKYpuJGHFfufxNm4sPDSg6UWyfoX", "mermail": "B7e4nEFFZcPj5i1E3pg8HNfm4LFucAUNVQZ82Yd3tech"}
_reference = {}


def reserve(pair, side):
    """One side of a pool's liquidity as a positive number, or None."""
    amount = (pair.get("liquidity") or {}).get(side)
    if isinstance(amount, bool) or not isinstance(amount, (int, float)) or not 0 < amount < 1e18:
        return None  # Also refuses NaN and infinity: every comparison with NaN is false.
    return float(amount)


def reference_price(coin):
    REFERENCE_MINT = REFERENCE_MINTS.get(coin) if isinstance(coin, str) else None
    if not REFERENCE_MINT:
        raise Problem(400, "Unknown coin.")
    cached = _reference.get(coin)
    if cached and time.time() - cached["at"] < 60:
        return cached
    request = Request("https://api.dexscreener.com/latest/dex/tokens/" + REFERENCE_MINT,
        headers={"Accept": "application/json", "User-Agent": "Mozilla/5.0 (compatible; price-reader)"})
    try:
        with urlopen(request, timeout=6) as response:
            pairs = json.load(response).get("pairs") or []
        pairs = [p for p in pairs if p.get("chainId") == "solana" and p["baseToken"]["address"] == REFERENCE_MINT
            and p["quoteToken"]["symbol"] == "SOL" and re.fullmatch(r"[0-9]{1,9}(\.[0-9]{1,18})?", str(p.get("priceNative", "")))]
        best = max(pairs, key=lambda p: float((p.get("liquidity") or {}).get("usd") or 0))
        value = {"price": str(best["priceNative"]), "dex": re.sub(r"[^a-z0-9 -]", "", str(best["dexId"]).lower())[:24],
            "liquidityUsd": int(float((best.get("liquidity") or {}).get("usd") or 0)), "at": int(time.time()),
            "mint": REFERENCE_MINT, "source": "DexScreener",
            # What the pool holds on each side. The site estimates from it what a block would move
            # the pool's price. None when the feed does not say.
            "reserveToken": reserve(best, "base"), "reserveSol": reserve(best, "quote")}
    except (OSError, ValueError, KeyError, TypeError, AttributeError, OverflowError):
        raise Problem(503, "Reference price unavailable.")
    _reference[coin] = value
    return value


def settlement_status(signatures):
    net = active_network()
    api_key = helius_key(net)
    if not api_key:
        raise Problem(503, net["label"] + " lookup unavailable. Please retry.")
    endpoint = net["helius"] + "/?" + urlencode({"api-key": api_key})
    requests = [{"jsonrpc": "2.0", "id": 1, "method": "getGenesisHash"},
        {"jsonrpc": "2.0", "id": 2, "method": "getSignatureStatuses",
            "params": [signatures, {"searchTransactionHistory": True}]}]
    request = Request(endpoint, data=json.dumps(requests).encode(), headers={"Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=8) as response:
            by_id = {r["id"]: r["result"] for r in json.load(response)}
        if by_id[1] != net["genesis"]:
            raise ValueError
        value = by_id[2]["value"]
        if not isinstance(value, list) or len(value) != len(signatures):
            raise ValueError
        return {"value": [None if item is None else {"slot": item["slot"], "err": item["err"],
            "confirmationStatus": item["confirmationStatus"]} for item in value]}
    except (OSError, ValueError, KeyError, TypeError):
        raise Problem(503, net["label"] + " lookup unavailable. Please retry.")


# Swaps that finalized on Devnet before the service kept a list, checked by hand on chain:
# two signers, the Privacy Rings program, no error. Signature and block time only.
SEED_SETTLED = [
    ("5BT3otZNCvBqVPHCARCXmmoFBNXMRXmSdGgoZYZKntsoWCSrghkAnprxwYRB1VL17yqb3eJykHW5Za2qp7zCHjru", 1797207490),
    ("32nX8WuYzkMjYciddt5UmTTUaWm8RiBz5YLVKLp3sb1hRG5pu67oSjVTMfn6nT26yB4nDaDhcPBpgo27NS1knV3j", 1797266162),
    ("vmgEyRVEyyQN9HktKnGXw8C3AKiA1rXbwx4VWqsja3d2AXAvFCPFrYKUPhpbr2DjRnJtd5KVwbhzP3HkwPzBcFP", 1797333705),
    ("4wRBruDn5EHuGfiF8uQHpcBA3f45NVKQ5HDkpcLVJUCyceEX5Ztc2DeCssG1jy363QXvdwsc13iHiz37UhXdSJdN", 1797337941),
    ("3Pqc9tG2Km7FYq3Kt2jLK8Py9EJADirukr4w6TuGid5P36a6XYKuhu7zW9Qho9tJKNi8Ftqd3CDaEpJKqJYaRwP7", 1797340916),
    ("3NoXhjKJbcNShp6vqJmA4RHDqkGHk3M7t8XCbhLy5rCp9VNHhXCKnWNNM2Q3ascVhSYivuqzGsmp5aiNNXD67wy5", 1797341073),
    ("55eFRWJD8pLUJcNrpYBjfk2j6876YoA2EhNESpMXHvjV8AQLCDNaMmskCFTrMLzYiedbths1pBLUGwEojdkoNVzb", 1797341264),
]
_B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def base58_hex(text):
    number = 0
    for char in text:
        number = number * 58 + _B58.index(char)
    return number.to_bytes(32, "big").hex()


def settled_swap(signature, wallets):
    """Block time of a finalized swap signed by exactly these two wallets through the pool, else None."""
    net = active_network()
    api_key = helius_key(net)
    if not api_key:
        return None
    endpoint = net["helius"] + "/?" + urlencode({"api-key": api_key})
    body = {"jsonrpc": "2.0", "id": 1, "method": "getTransaction", "params": [signature,
        {"commitment": "finalized", "maxSupportedTransactionVersion": 1, "encoding": "json"}]}
    request = Request(endpoint, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=8) as response:
            result = json.load(response)["result"]
        message = result["transaction"]["message"]
        keys = message["accountKeys"]
        loaded = result["meta"].get("loadedAddresses") or {}
        signers = {base58_hex(key) for key in keys[:message["header"]["numRequiredSignatures"]]}
        every = keys + list(loaded.get("writable") or []) + list(loaded.get("readonly") or [])
        if result["meta"]["err"] is None and signers == set(wallets) and SHIELDED_POOL in every:
            return int(result["blockTime"])
    except (OSError, ValueError, KeyError, TypeError, OverflowError):
        pass
    return None


def privacy_services(api_key, net):
    # Fixed endpoint and public test address. Never forward room terms or wallet IDs.
    root = net["helius"] + "/v1/spr/"
    method = "getUserRecords"
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method,
                       "params": {"owners": ["11111111111111111111111111111111"]}}).encode()
    calls = {
        "indexer": Request(root + method + "?" + urlencode({"api-key": api_key}),
                           data=body, headers={"Content-Type": "application/json"}),
        "prover": Request(root + "attestation?" + urlencode({"api-key": api_key,
                                                             "nonce": secrets.token_hex(32)}))
    }
    states = {}
    for service, request in calls.items():
        try:
            with urlopen(request, timeout=5) as response:
                data = json.loads(response.read(256 * 1024))
            if service == "indexer":
                valid = isinstance(data.get("result", {}).get("records"), list)
            else:
                # The signing client must independently verify evidence against the network's signed TEE policy.
                valid = bool(data.get("evidence") and data.get("hpke_public_key"))
            states[service] = "reachable" if valid else "unexpected response"
        except HTTPError as exc:
            states[service] = "HTTP " + str(exc.code)
        except (OSError, ValueError, TypeError, AttributeError):
            states[service] = "unavailable"
    return {"network": "pool_verified", **states}


def field(data, name, pattern):
    value = data.get(name)
    if not isinstance(value, str) or not re.fullmatch(pattern, value):
        raise Problem(400, "Invalid " + name)
    return value


def verified_wallet(data, host, payload):
    wallet = field(data, "wallet", r"[a-f0-9]{64}")
    stamp = field(data, "timestamp", r"[0-9]{10}")
    signature = field(data, "signature", r"[a-f0-9]{128}")
    if abs(time.time() - int(stamp)) > 120:
        raise Problem(403, "Signature expired. Sign again.")
    commitment = hashlib.sha256(payload.encode()).hexdigest()
    message = "\n".join([active_network()["quote_domain"],host,data["id"],
                         data["action"],wallet,stamp,commitment])
    try:
        wallet_key(bytes.fromhex(wallet)).verify(bytes.fromhex(signature),message.encode())
    except (InvalidSignature, ValueError):  # ValueError: a key no wallet can hold (api/_keys.py)
        raise Problem(403, "Wallet signature could not be verified.")
    early = active_network()["early_access_wallets"]
    if early is None or (early and wallet not in {base58_hex(address) for address in early}):
        raise Problem(403, "Opal Desk on mainnet is in early access. This wallet is not on the list yet.")
    return wallet


# Kill switch. While paused, the service opens no rooms, takes no offers, quotes or acceptances and
# stores no new swap parts. Reading a room, declining, cancelling a swap, chain lookups and the relay
# keep working, so a wallet can still see its room and withdraw. Flipped without a redeploy by a
# row in opal_service_flags (docs/mainnet/RUNBOOK.md) or by OPAL_PAUSE=1 in the deployment.
PAUSED_MESSAGE = ("Opal Desk is paused by its operator. New rooms, offers, quotes and swap signatures are on hold. "
                  "Nothing moved. Your private balance stays with your wallet.")
FLAG_TTL = 10  # seconds a function instance keeps the flag before reading it again
_flags = {"at": None, "paused": False}


def paused(db):
    """True while the operator has paused new trading. Read per request, cached for FLAG_TTL seconds."""
    if os.environ.get("OPAL_PAUSE", "").strip().lower() in ("1", "true", "yes"):
        return True
    now = time.monotonic()
    if _flags["at"] is not None and now - _flags["at"] < FLAG_TTL:
        return _flags["paused"]
    row = db.execute("SELECT enabled FROM opal_service_flags WHERE name='pause'").fetchone()
    _flags.update(at=now, paused=bool(row and row["enabled"]))
    return _flags["paused"]


def refuse_if_paused(db):
    if paused(db):
        raise Problem(503, PAUSED_MESSAGE)


# A taker who walks away must not keep a public offer off the board for the rest of its day. A taken
# offer is open to another wallet again when it was not agreed, has no offer of its taker waiting for
# a decision, and its taker neither took it nor sent an offer in the last ten minutes.
CLAIM_HOLD = "10 minutes"
ABANDONED = """(o.claimed AND NOT COALESCE(r.accepted,false)
    AND COALESCE(o.claimed_at,'-infinity') < now()-interval '%s'
    AND (r.deadline IS NULL OR r.deadline <= now() OR COALESCE(r.declined = r.revision,false)))""" % CLAIM_HOLD


def run(db, data, auth, host):
    action = data.get("action")
    if action == "offers":
        if paused(db):
            return {"offers": [], "paused": True}
        rows = db.execute("""SELECT o.room,o.side,o.qty,o.coin FROM opal_offers o
            JOIN opal_rooms r ON r.id=o.room WHERE r.expires>now() AND (o.claimed=false OR """ + ABANDONED + """)
            ORDER BY r.expires DESC LIMIT 100""").fetchall()
        return {"offers":rows}
    if action == "settled":
        # Public chain data only: signature and time. No wallets, coins or amounts are stored.
        rows = db.execute("SELECT signature,settled FROM opal_settled ORDER BY settled DESC LIMIT 100").fetchall()
        seen = {r["signature"] for r in rows}
        swaps = [{"signature":r["signature"],"at":r["settled"]} for r in rows]
        if active_network()["name"] == "devnet":  # The seed list holds Devnet signatures only.
            swaps += [{"signature":s,"at":t} for s,t in SEED_SETTLED if s not in seen]
        swaps.sort(key=lambda swap: -swap["at"])
        return {"swaps":swaps[:100]}
    room = field(data, "id", r"[a-f0-9]{32}")
    if action in ("claim", "create"):
        refuse_if_paused(db)
    if action == "claim":
        if not re.fullmatch(r"Bearer [a-f0-9]{64}",auth):
            raise Problem(403,"Missing claimant credential.")
        guest = hashlib.sha256(auth[7:].encode()).hexdigest()
        trader = verified_wallet(data,host,guest)
        offer = db.execute("""SELECT o.*,s.creator,s.trader,r.guest_hash,""" + ABANDONED + """ AS abandoned FROM opal_offers o
            JOIN opal_rooms r ON o.room=r.id JOIN opal_signers s ON s.room=r.id
            WHERE r.id=%s AND r.expires>now() FOR UPDATE""",(room,)).fetchone()
        if not offer or trader==offer["creator"]:
            raise Problem(403,"A separate wallet must take an open offer.")
        if offer["claimed"] and (guest!=offer["guest_hash"] or trader!=offer["trader"]):
            if not offer["abandoned"]:
                raise Problem(409,"Another trader already took this offer.")
            # The seat changes hands. Whatever the trader who left had offered goes with them, under
            # a new revision, so a tab that still shows it can decide nothing.
            db.execute("""UPDATE opal_rooms SET quote=NULL, deadline=NULL, declined=NULL,
                revision=revision+1 WHERE id=%s""",(room,))
        db.execute("UPDATE opal_offers SET claimed=true, claimed_at=now() WHERE room=%s",(room,))
        db.execute("UPDATE opal_signers SET trader=%s WHERE room=%s",(trader,room))
        db.execute("UPDATE opal_rooms SET guest_hash=%s WHERE id=%s",(guest,room))
        return {"key":offer["room_key"]}
    if action == "create":
        owner = field(data, "owner", r"[a-f0-9]{64}")
        guest = field(data, "guest", r"[a-f0-9]{64}")
        terms = field(data, "terms", r"[A-Za-z0-9_-]{40,1600}")
        listing = ""
        if data.get("public") is True:
            side = field(data,"side",r"Buy|Sell")
            places = active_network()["token_decimals"]
            qty = field(data,"qty",r"(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,%d})?" % places)
            # Exact check in base units (the network's token decimals). No floating point.
            whole, _, fraction = qty.partition(".")
            if int(whole + fraction.ljust(places, "0")) <= 0:
                raise Problem(400,"Enter a positive quantity.")
            room_key = field(data,"roomKey",r"[A-Za-z0-9_-]{43}")
            listing = "|public|" + side + "|" + qty + "|" + room_key
            # The coin is part of what the creator signs. Requests without one are TECH, as before.
            coin = "tech"
            if data.get("coin") is not None:
                coin = field(data,"coin",r"tech|bopzop|mermail|digitaldon")
                listing += "|" + coin
            # A coin without a confirmed mint on this network is listed on the page but not offered.
            if coin not in active_network()["coins"]:
                raise Problem(400,"This coin cannot be offered on " + active_network()["label"] + " yet.")
        creator = verified_wallet(data, host, terms + owner + guest + listing)
        if owner == guest:
            raise Problem(400, "Use independent credentials.")
        db.execute("SELECT pg_advisory_xact_lock(724019)")
        db.execute("DELETE FROM opal_rooms WHERE expires <= now()")
        if db.execute("SELECT count(*) AS n FROM opal_rooms").fetchone()["n"] >= 5000:
            raise Problem(429, "Room capacity reached.")
        added = db.execute("""INSERT INTO opal_rooms(id,owner_hash,guest_hash,terms)
           VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING RETURNING id""",
           (room, owner, guest, terms)).fetchone()
        if not added:
            raise Problem(409, "Room already exists.")
        db.execute("INSERT INTO opal_signers(room,creator) VALUES (%s,%s)", (room,creator))
        if listing:
            db.execute("INSERT INTO opal_offers(room,side,qty,room_key,coin) VALUES(%s,%s,%s,%s,%s)",(room,side,qty,room_key,coin))
        return {"created": True}
    if not re.fullmatch(r"Bearer [a-f0-9]{64}", auth):
        raise Problem(403, "Room unavailable.")
    digest = hashlib.sha256(auth[7:].encode()).hexdigest()
    row = db.execute("""SELECT *, deadline > now() AS fresh, now() AS now FROM opal_rooms
        WHERE id=%s AND expires > now() AND %s IN(owner_hash,guest_hash) FOR UPDATE""",
        (room, digest)).fetchone()
    if not row:
        raise Problem(403, "Room unavailable.")
    owner = digest == row["owner_hash"]
    signers = db.execute("SELECT creator,trader FROM opal_signers WHERE room=%s",(room,)).fetchone()
    # Every quote is a new revision. A decision names the revision and the exact ciphertext it is
    # about, so a stale tab cannot accept or decline an offer that expired or was replaced.
    declined = row["declined"] is not None and row["declined"] == row["revision"]
    if action == "quote" and not owner:
        if row["accepted"]:
            raise Problem(409, "This offer was already accepted. Reload the room.")
        if row["fresh"] and not declined:
            raise Problem(409, "Your current offer is still open. Wait for the decision or until it expires.")
        refuse_if_paused(db)
        quote = field(data, "quote", r"[A-Za-z0-9_-]{40,1600}")
        if quote == row["quote"]:
            raise Problem(409, "This offer was already sent.")
        if signers:
            trader = verified_wallet(data, host, quote)
            if trader == signers["creator"] or signers["trader"] not in (None,trader):
                raise Problem(403, "Use the original, separate trader wallet.")
            db.execute("UPDATE opal_signers SET trader=%s WHERE room=%s", (trader,room))
        # An offer from the taker of a public offer shows that they are still there.
        db.execute("UPDATE opal_offers SET claimed_at=now() WHERE room=%s AND claimed", (room,))
        db.execute("""UPDATE opal_rooms SET quote=%s, deadline=now()+interval '5 minutes',
            revision=revision+1, declined=NULL WHERE id=%s""", (quote, room))
        return {"quoted": True, "revision": row["revision"] + 1}
    if action in ("accept", "decline") and owner:
        same = row["quote"] is not None and row["quote"] == data.get("quote") and (
            "revision" not in data or data["revision"] == row["revision"])
        if not same:
            raise Problem(409, "This offer was replaced. Reload to see the current one.")
        # A repeated click or a retry returns the decision that already stands.
        if row["accepted"]:
            if action == "accept":
                return {"accepted": True, "revision": row["revision"]}
            raise Problem(409, "You already accepted this offer.")
        if declined:
            if action == "decline":
                return {"declined": True, "revision": row["revision"]}
            raise Problem(409, "You already declined this offer. Wait for a new one.")
        if not row["fresh"]:
            raise Problem(409, "This offer expired. Nothing was agreed.")
        if signers and verified_wallet(data,host,row["quote"]) != signers["creator"]:
            raise Problem(403, "Use the wallet that created this room.")
        if action == "accept":
            refuse_if_paused(db)  # A decline still goes through: it stops a deal.
            db.execute("UPDATE opal_rooms SET accepted=true WHERE id=%s", (room,))
            return {"accepted": True, "revision": row["revision"]}
        db.execute("UPDATE opal_rooms SET declined=revision WHERE id=%s", (room,))
        return {"declined": True, "revision": row["revision"]}
    if action in ("swap_read", "swap_publish"):
        if not row["accepted"] or not signers or not signers["trader"]:
            raise Problem(409, "Accept the quote first.")
        role = "owner" if owner else "guest"
        if action == "swap_publish":
            # "signature/N" is a re-signed swap draft after an expired blockhash. Rounds open in
            # order. The payments ("leg") stay fixed for the room, so only one round can settle.
            # "cancel" ends the swap for both sides, so each wallet can take its deposit back.
            phase = field(data, "phase", r"leg|receipt|cancel|signature(?:/(?:[1-9]|1[0-9]))?")
            payload = field(data, "payload", r"[A-Za-z0-9_-]{40,64000}")
            if phase != "cancel":
                refuse_if_paused(db)  # A cancellation still goes through: like a decline, it stops a deal.
                if swap_cancelled(db, room):
                    raise Problem(409, "This swap was cancelled. Nothing was exchanged. Open a new room to trade.")
            if "/" in phase:
                earlier = int(phase[10:]) - 1
                if not db.execute("SELECT 1 FROM opal_swap_parts WHERE room=%s AND phase=%s",
                        (room, "signature/%d" % earlier if earlier else "signature")).fetchone():
                    raise Problem(409, "Sign the current swap draft first.")
            db.execute("""INSERT INTO opal_swap_parts VALUES (%s,%s,%s,%s)
                ON CONFLICT DO NOTHING""", (room,role,phase,payload))
            existing = db.execute("SELECT payload FROM opal_swap_parts WHERE room=%s AND role=%s AND phase=%s",
                (room,role,phase)).fetchone()
            if existing["payload"] != payload:
                raise Problem(409, "This settlement step already exists.")
        parts = db.execute("SELECT role,phase,payload FROM opal_swap_parts WHERE room=%s",(room,)).fetchall()
        return {"parts":parts, "owner":signers["creator"], "guest":signers["trader"]}
    if action == "settlement_network":
        if not row["accepted"] or not signers or not signers["trader"]:
            raise Problem(409, "Accept a wallet-signed quote first.")
        db.commit()  # Release the room lock before contacting the RPC.
        return settlement_network()
    if action == "settlement_status":
        # Public chain data: whether swap signatures of this room reached Devnet. Asked through the
        # service because the public endpoint rate limits history searches from browsers.
        if not row["accepted"] or not signers or not signers["trader"]:
            raise Problem(409, "Accept a wallet-signed quote first.")
        signatures = field(data, "signatures", r"[1-9A-HJ-NP-Za-km-z]{64,90}(?:,[1-9A-HJ-NP-Za-km-z]{64,90}){0,19}").split(",")
        db.commit()  # Release the room lock before contacting the RPC.
        result = settlement_status(signatures)
        # The first finalized swap of a room goes on the public list, once it is checked on chain
        # that exactly this room's two wallets signed it through the pool.
        done = [s for s, item in zip(signatures, result["value"])
            if item and item["err"] is None and item["confirmationStatus"] == "finalized"]
        if done and not db.execute("SELECT 1 FROM opal_settled WHERE room=%s", (room,)).fetchone():
            when = settled_swap(done[0], (signers["creator"], signers["trader"]))
            if when:
                db.execute("""INSERT INTO opal_settled(signature,room,settled) VALUES(%s,%s,%s)
                    ON CONFLICT DO NOTHING""", (done[0], room, when))
        return result
    if action != "read":
        raise Problem(403, "Action unavailable for this link.")
    return {"ownWallet": (signers["creator" if owner else "trader"] if signers and row["accepted"] else None),
            "terms":row["terms"], "quote":row["quote"], "accepted":row["accepted"],
            "fresh":bool(row["fresh"]) and not declined, "declined":declined, "revision":row["revision"],
            "seated":bool(signers and signers["trader"]), "cancelled":bool(row["accepted"]) and swap_cancelled(db, room),
            "now":row["now"].isoformat(),
            "role":"owner" if owner else "guest", "paused":paused(db),
            "deadline":row["deadline"].isoformat() if row["deadline"] else None,
            "expires":row["expires"].isoformat()}


def swap_cancelled(db, room):
    """Whether one side ended the accepted swap."""
    return bool(db.execute("SELECT 1 FROM opal_swap_parts WHERE room=%s AND phase='cancel'", (room,)).fetchone())


# Created on first use. A table that exists keeps its rows, and later columns are added to it.
TABLES = """
CREATE TABLE IF NOT EXISTS opal_rooms(
    id text PRIMARY KEY, owner_hash text NOT NULL, guest_hash text NOT NULL,
    terms text NOT NULL, quote text, deadline timestamptz, accepted boolean DEFAULT false,
    expires timestamptz NOT NULL DEFAULT (now()+interval '24 hours'));
ALTER TABLE opal_rooms ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 0;
ALTER TABLE opal_rooms ADD COLUMN IF NOT EXISTS declined integer;
CREATE TABLE IF NOT EXISTS opal_signers(room text PRIMARY KEY
    REFERENCES opal_rooms(id) ON DELETE CASCADE, creator text NOT NULL, trader text);
CREATE TABLE IF NOT EXISTS opal_offers(room text PRIMARY KEY
    REFERENCES opal_rooms(id) ON DELETE CASCADE, side text NOT NULL, qty text NOT NULL,
    room_key text NOT NULL, claimed boolean NOT NULL DEFAULT false);
ALTER TABLE opal_offers ADD COLUMN IF NOT EXISTS coin text NOT NULL DEFAULT 'tech';
ALTER TABLE opal_offers ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
CREATE TABLE IF NOT EXISTS opal_swap_parts(room text REFERENCES opal_rooms(id) ON DELETE CASCADE,
    role text NOT NULL, phase text NOT NULL, payload text NOT NULL, PRIMARY KEY(room,role,phase));
CREATE TABLE IF NOT EXISTS opal_settled(signature text PRIMARY KEY,
    room text UNIQUE NOT NULL, settled bigint NOT NULL);
CREATE TABLE IF NOT EXISTS opal_service_flags(name text PRIMARY KEY,
    enabled boolean NOT NULL DEFAULT false, note text, updated timestamptz NOT NULL DEFAULT now());
"""
# The newest column of each table: when these exist, there is nothing to do.
COLUMNS = {"opal_rooms.revision", "opal_rooms.declined", "opal_signers.trader", "opal_offers.coin", "opal_offers.claimed_at",
           "opal_swap_parts.payload", "opal_settled.settled", "opal_service_flags.enabled"}
MIGRATED = False


def incomplete(db):
    have = {r["name"] for r in db.execute("""SELECT table_name || '.' || column_name AS name
        FROM information_schema.columns WHERE table_schema=current_schema()""").fetchall()}
    return not COLUMNS <= have


def migrate(db):
    """Creates what is missing, looked up once per function instance: every statement is a round trip."""
    global MIGRATED
    if MIGRATED:
        return
    if incomplete(db):
        db.execute("SELECT pg_advisory_xact_lock(724018)")
        if incomplete(db):  # Unless another instance did it while this one waited for the lock.
            db.execute(TABLES)
        db.commit()  # Saved on its own: a request that is refused further down rolls back.
    MIGRATED = True


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        global MIGRATED
        try:
            origin = self.headers.get("Origin")
            if origin and urlsplit(origin).netloc != self.headers.get("Host"):
                raise Problem(403, "Origin unavailable.")
            size = int(self.headers.get("Content-Length", 0))
            swap_path = urlsplit(self.path).query == "flow=swap"
            if not 0 < size <= (65536 if swap_path else 4096):
                raise Problem(413, "Invalid request size.")
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise Problem(400, "Invalid request.")
            if (data.get("action") in ("swap_publish","swap_read")) != swap_path:
                raise Problem(400, "Invalid action for this endpoint.")
            if data.get("action") == "reference_price":  # A public price. It leaves an idle database asleep.
                result = reference_price(data.get("coin", "tech"))
            else:
                with psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=6, row_factory=dict_row) as db:
                    migrate(db)
                    result = run(db, data, self.headers.get("Authorization", ""), self.headers.get("Host",""))
            status = 200
        except Problem as exc:
            status, result = exc.status, {"error":str(exc)}
        except (ValueError, UnicodeError):
            status, result = 400, {"error":"Invalid request."}
        except Exception as exc:
            print("Room service error", type(exc).__name__)
            MIGRATED = False  # Look at the tables again: the database may have been replaced.
            status, result = 503, {"error":"Room service unavailable. Please retry."}
        self.send_response(status)
        self.send_header("Content-Type","application/json")
        self.send_header("Cache-Control","private, no-store")
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())
