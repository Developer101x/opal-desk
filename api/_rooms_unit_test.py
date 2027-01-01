"""Pure logic in api/rooms.py: field patterns, wallet-signed actions, base58, the reference price,
the settled-swap check and the handler's origin and size checks.

No network and no PostgreSQL: urlopen and the database are stand-ins. Room states against a real
database are in settlement/rooms_api_test.py, the kill switch in api/_kill_switch_test.py.
Run with `python3 -I api/_rooms_unit_test.py` or collect with pytest.
"""
import contextlib
import hashlib
import io
import json
import os
import re
import sys
import time
import urllib.error
from datetime import datetime

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _network as n  # noqa: E402
import rooms  # noqa: E402
from _testkit import Upstream, b58encode, drive, environ, patched, run_all  # noqa: E402

KEY = "rooms-test-key-not-a-secret"  # A marker, not a real key.
HOST = "desk.example"
DEVNET, MAINNET = n.NETWORKS["devnet"], n.NETWORKS["mainnet"]
ROOM = "ab" * 16
TERMS = "T" * 40


class Wallet:
    def __init__(self):
        self.key = Ed25519PrivateKey.generate()
        self.raw = self.key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        self.hex, self.address = self.raw.hex(), b58encode(self.raw)


def signed(wallet, payload, action="quote", room=ROOM, host=HOST, stamp=None, net=DEVNET, **extra):
    """The request fields of a wallet-signed action over `payload`."""
    stamp = str(int(time.time())) if stamp is None else str(stamp)
    commitment = hashlib.sha256(payload.encode()).hexdigest()
    text = "\n".join([net["quote_domain"], host, room, action, wallet.hex, stamp, commitment])
    return dict({"id": room, "action": action, "wallet": wallet.hex, "timestamp": stamp,
                 "signature": wallet.key.sign(text.encode()).hex()}, **extra)


def problem(status, call, text=""):
    try:
        call()
    except rooms.Problem as exc:
        assert exc.status == status and text in str(exc), (exc.status, str(exc))
        return str(exc)
    raise AssertionError("expected a refusal with status %d" % status)


def on(net):
    return patched(rooms, active_network=lambda: net)


class Rows:
    def __init__(self, rows):
        self.rows = rows

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return self.rows


class Db:
    """Answers statements by a piece of their text. Records every statement and its parameters."""

    def __init__(self, answers=None):
        self.answers, self.log, self.committed = answers or {}, [], 0

    def execute(self, sql, params=None):
        self.log.append((sql, params))
        for piece, rows in self.answers.items():
            if piece in sql:
                return Rows(rows)
        return Rows([])

    def commit(self):
        self.committed += 1

    def __call__(self, url, **options):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def writes(self):
        return [s for s, _ in self.log if s.lstrip().startswith(("INSERT", "UPDATE", "DELETE"))]


# field()

def test_field_wants_text_that_matches_completely():
    assert rooms.field({"id": ROOM}, "id", r"[a-f0-9]{32}") == ROOM
    for value in (ROOM + "\n", "\n" + ROOM, ROOM + " ", ROOM[:-1], ROOM + "a", ROOM.upper(), "", ROOM + "\x00"):
        problem(400, lambda: rooms.field({"id": value}, "id", r"[a-f0-9]{32}"), "Invalid id")
    # Values that are not text never reach the pattern.
    for value in (None, 1, 1.5, True, [ROOM], {"a": ROOM}, ROOM.encode()):
        problem(400, lambda: rooms.field({"id": value}, "id", r"[a-f0-9]{32}"), "Invalid id")
    problem(400, lambda: rooms.field({}, "id", r".*"), "Invalid id")


def create(wallet, **changes):
    """A signed public listing. `changes` are applied after signing unless they are signed fields."""
    data = {"owner": "a" * 64, "guest": "b" * 64, "terms": TERMS, "public": True, "side": "Sell", "qty": "1.5",
            "roomKey": "k" * 43, "coin": "tech"}
    data.update(changes)
    listing = "|public|%s|%s|%s" % (data["side"], data["qty"], data["roomKey"])
    if data.get("coin") is not None:
        listing += "|%s" % (data["coin"],)
    if data.get("public") is not True:
        listing = ""
    payload = "%s%s%s%s" % (data["terms"], data["owner"], data["guest"], listing)
    return signed(wallet, payload, "create", **data)


def opened(data, net=DEVNET):
    """Runs a create against an empty stand-in database. Returns the database."""
    db = Db({"count(*)": [{"n": 0}], "INSERT INTO opal_rooms": [{"id": ROOM}]})
    rooms._flags.update(at=None, paused=False)
    with environ(), on(net):
        assert rooms.run(db, data, "", HOST) == {"created": True}
    return db


def not_opened(status, data, text="", net=DEVNET):
    db = Db({"count(*)": [{"n": 0}], "INSERT INTO opal_rooms": [{"id": ROOM}]})
    rooms._flags.update(at=None, paused=False)
    with environ(), on(net):
        problem(status, lambda: rooms.run(db, data, "", HOST), text)
    assert not db.writes(), "a refused create wrote to the database"


def test_create_checks_each_field_before_anything_is_stored():
    wallet = Wallet()
    db = opened(create(wallet))
    offer = [p for s, p in db.log if "INSERT INTO opal_offers" in s]
    assert offer == [(ROOM, "Sell", "1.5", "k" * 43, "tech")]
    assert [p for s, p in db.log if "INSERT INTO opal_signers" in s] == [(ROOM, wallet.hex)]
    for name, values in {
        "id": ["ab" * 15, "AB" * 16, ROOM + "\n", "", None, 5],
        "owner": ["a" * 63, "a" * 65, "A" * 64, "g" * 64, None],
        "guest": ["b" * 63, "B" * 64, "", None],
        "terms": ["T" * 39, "T" * 1601, "T" * 39 + "+", "T" * 39 + "=", "T" * 40 + "\n", "T" * 39 + " ", None, ["T" * 40]],
        "side": ["sell", "SELL", "Buy ", "Hold", "", None, "Buy|Sell"],
        "roomKey": ["k" * 42, "k" * 44, "k" * 42 + "+", "k" * 42 + "/", "k" * 42 + "=", None],
        "coin": ["TECH", "sol", "tech ", "", "tech|x", 1, ["tech"]],
    }.items():
        for value in values:
            data = create(wallet, **{name: value})
            data["id" if name == "id" else name] = value
            not_opened(400, data, "Invalid " + name)
    assert opened(create(wallet, terms="T" * 1600)) and opened(create(wallet, terms="aZ09_-" * 10))
    for coin in ("tech", "bopzop", "mermail", "digitaldon"):
        opened(create(wallet, coin=coin))
    not_opened(400, create(wallet, owner="c" * 64, guest="c" * 64), "independent credentials")


def test_a_coin_without_a_mint_on_the_network_cannot_be_offered():
    # DigitalDon has a Devnet test token but no confirmed real mint, so the page offers it on
    # Devnet only. The service holds the same line for a request that does not come from the page.
    wallet = Wallet()
    open_mainnet = dict(MAINNET, early_access_wallets=frozenset())
    for coin in ("tech", "bopzop", "mermail"):
        opened(signed_on(open_mainnet, wallet, coin=coin), net=open_mainnet)
    not_opened(400, signed_on(open_mainnet, wallet, coin="digitaldon"), "cannot be offered on mainnet", net=open_mainnet)
    # A request without a coin is TECH, on both networks.
    opened(signed_on(open_mainnet, wallet, coin=None), net=open_mainnet)
    # The refusal comes before the wallet check: it says nothing about who is on the early-access list.
    closed = dict(MAINNET, early_access_wallets=frozenset({Wallet().address}))
    not_opened(400, signed_on(closed, wallet, coin="digitaldon"), "cannot be offered on mainnet", net=closed)


def signed_on(net, wallet, **changes):
    """create() signed for another network's quote prefix."""
    data = create(wallet, **changes)
    listing = "|public|%s|%s|%s" % (data["side"], data["qty"], data["roomKey"])
    if data.get("coin") is not None:
        listing += "|%s" % (data["coin"],)
    payload = "%s%s%s%s" % (data["terms"], data["owner"], data["guest"], listing)
    return signed(wallet, payload, "create", net=net, **{k: v for k, v in data.items()
                  if k not in ("id", "action", "wallet", "timestamp", "signature")})


def test_listing_quantity_is_exact_for_six_and_nine_decimals():
    wallet = Wallet()
    assert DEVNET["token_decimals"] == 6 and MAINNET["token_decimals"] == 9
    mainnet = dict(MAINNET, early_access_wallets=frozenset())
    for net, places in ((DEVNET, 6), (mainnet, 9)):
        smallest = "0." + "0" * (places - 1) + "1"
        for qty in ("1", "0.5", "1000", "999999999999", "999999999999." + "9" * places, smallest, "10.0", "1." + "0" * places):
            db = opened(create(wallet, qty=qty, net=net), net)
            assert [p[2] for s, p in db.log if "INSERT INTO opal_offers" in s] == [qty], "stored as typed, not as a float"
        too_fine = "0." + "0" * places + "1"
        for qty in (too_fine, "1." + "1" * (places + 1), "1234567890123", "01", "00.5", "007", ".5", "5.", ".", "",
                    "1e3", "1E3", "1e-3", "0x10", "-1", "+1", "−1", "1,5", "1 000", "1_000", " 1", "1 ", "1\n",
                    "١", "１", "NaN", "Infinity", "1.5.0", None, 1, 1.5):
            not_opened(400, create(wallet, qty=qty, net=net), "Invalid qty", net)
        for qty in ("0", "0.0", "0." + "0" * places):
            not_opened(400, create(wallet, qty=qty, net=net), "positive quantity", net)
    # Seven to nine decimals are a mainnet precision only.
    not_opened(400, create(wallet, qty="0.0000001"), "Invalid qty", DEVNET)
    opened(create(wallet, qty="0.0000001", net=mainnet), mainnet)


def test_the_creator_signature_covers_the_whole_listing():
    wallet = Wallet()
    good = create(wallet)
    opened(dict(good))
    for name, value in (("side", "Buy"), ("qty", "15"), ("qty", "1.50"), ("roomKey", "j" * 43), ("coin", "bopzop"),
                        ("coin", None), ("terms", "U" * 40), ("owner", "c" * 64), ("guest", "c" * 63 + "d"),
                        ("id", "cd" * 16), ("public", False), ("public", None)):
        not_opened(403, dict(good, **{name: value}), "could not be verified")
    # A private room signed without a listing cannot be turned into a public offer afterwards.
    private = create(wallet, public=False)
    db = opened(dict(private))
    assert not [s for s, _ in db.log if "opal_offers" in s]
    not_opened(403, dict(private, public=True), "could not be verified")
    # `public` counts only when it is exactly true.
    for value in (1, "true", "yes", [True]):
        db = opened(dict(private, public=value))
        assert not [s for s, _ in db.log if "opal_offers" in s]


# verified_wallet()

def test_wallet_signature_is_accepted_only_inside_two_minutes():
    wallet = Wallet()
    now = int(time.time())
    with environ():
        for stamp in (now, now - 110, now + 110):
            assert rooms.verified_wallet(signed(wallet, "p", stamp=stamp), HOST, "p") == wallet.hex
        for stamp in (now - 130, now + 130, now - 86400, now + 86400):
            problem(403, lambda: rooms.verified_wallet(signed(wallet, "p", stamp=stamp), HOST, "p"), "expired")
        for stamp in ("0", "123456789", str(now) + "0", "-" + str(now)[1:], " " + str(now)[1:], str(now) + "\n",
                      "1e9" + "0" * 7, None, now):
            data = dict(signed(wallet, "p"), timestamp=stamp)
            problem(400, lambda: rooms.verified_wallet(data, HOST, "p"), "Invalid timestamp")


def test_wallet_signature_is_bound_to_host_network_room_action_wallet_and_payload():
    wallet, other = Wallet(), Wallet()
    with environ():
        good = signed(wallet, "payload")
        assert rooms.verified_wallet(good, HOST, "payload") == wallet.hex
        refusal = "could not be verified"
        problem(403, lambda: rooms.verified_wallet(good, "elsewhere.example", "payload"), refusal)
        problem(403, lambda: rooms.verified_wallet(good, HOST + ":443", "payload"), refusal)
        problem(403, lambda: rooms.verified_wallet(good, HOST.upper(), "payload"), refusal)
        problem(403, lambda: rooms.verified_wallet(good, "", "payload"), refusal)
        problem(403, lambda: rooms.verified_wallet(good, HOST, "payload "), refusal)
        problem(403, lambda: rooms.verified_wallet(good, HOST, ""), refusal)
        problem(403, lambda: rooms.verified_wallet(dict(good, id="cd" * 16), HOST, "payload"), refusal)
        problem(403, lambda: rooms.verified_wallet(dict(good, action="accept"), HOST, "payload"), refusal)
        problem(403, lambda: rooms.verified_wallet(dict(good, wallet=other.hex), HOST, "payload"), refusal)
        later = dict(good, timestamp=str(int(good["timestamp"]) + 1))
        problem(403, lambda: rooms.verified_wallet(later, HOST, "payload"), refusal)
        # Signed with the mainnet prefix, or signed for another host: not valid here.
        problem(403, lambda: rooms.verified_wallet(signed(wallet, "payload", net=MAINNET), HOST, "payload"), refusal)
        problem(403, lambda: rooms.verified_wallet(signed(wallet, "payload", host="elsewhere.example"), HOST, "payload"), refusal)
    # And a Devnet signature is not valid once the service runs with the mainnet prefix.
    with on(dict(MAINNET, early_access_wallets=frozenset())):
        problem(403, lambda: rooms.verified_wallet(signed(wallet, "payload"), HOST, "payload"), "could not be verified")
        assert rooms.verified_wallet(signed(wallet, "payload", net=MAINNET), HOST, "payload") == wallet.hex
    assert DEVNET["quote_domain"] != MAINNET["quote_domain"]


def test_bad_signatures_and_malformed_fields():
    wallet, other = Wallet(), Wallet()
    with environ():
        good = signed(wallet, "p")
        forged = dict(good, signature=signed(other, "p")["signature"])
        problem(403, lambda: rooms.verified_wallet(forged, HOST, "p"), "could not be verified")
        flipped = dict(good, signature=("0" if good["signature"][0] != "0" else "1") + good["signature"][1:])
        problem(403, lambda: rooms.verified_wallet(flipped, HOST, "p"), "could not be verified")
        problem(403, lambda: rooms.verified_wallet(dict(good, signature="00" * 64), HOST, "p"), "could not be verified")
        problem(403, lambda: rooms.verified_wallet(dict(good, wallet="ff" * 32), HOST, "p"), "could not be verified")
        for name, values in {"wallet": [wallet.hex.upper(), wallet.hex[:-2], wallet.hex + "00", wallet.address, None],
                             "signature": [good["signature"].upper(), good["signature"][:-2], good["signature"] + "00", "", None]}.items():
            for value in values:
                problem(400, lambda: rooms.verified_wallet(dict(good, **{name: value}), HOST, "p"), "Invalid " + name)


def test_a_key_of_small_order_is_refused():
    # The neutral point of the curve (01 00 .. 00) is a public key for which one fixed signature
    # verifies for EVERY message, so "a wallet signed this" would hold for a wallet nobody holds.
    # api/_keys.py refuses every such key before the signature is looked at.
    neutral = "01" + "00" * 31
    for wallet in (neutral, "00" * 32, "01" + "00" * 30 + "80", "ec" + "ff" * 30 + "7f",
                   "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05"):
        for net in (DEVNET, dict(MAINNET, early_access_wallets=frozenset())):
            with on(net):
                for payload, action in (("anything", "create"), ("something else", "quote")):
                    data = {"id": ROOM, "action": action, "wallet": wallet, "timestamp": str(int(time.time())),
                            "signature": wallet + "00" * 32}
                    problem(403, lambda: rooms.verified_wallet(data, HOST, payload), "could not be verified")


def test_early_access_list_is_checked_after_the_signature():
    member, outsider = Wallet(), Wallet()
    net = dict(MAINNET, early_access_wallets=frozenset({member.address}))
    with on(net):
        assert rooms.verified_wallet(signed(member, "p", net=MAINNET), HOST, "p") == member.hex
        problem(403, lambda: rooms.verified_wallet(signed(outsider, "p", net=MAINNET), HOST, "p"), "early access")
        # Naming a listed wallet without its signature fails as a bad signature, not as a list answer.
        claimed = dict(signed(outsider, "p", net=MAINNET), wallet=member.hex)
        problem(403, lambda: rooms.verified_wallet(claimed, HOST, "p"), "could not be verified")
    # The table holds no addresses: the list comes from the deployment. Until it is read, nobody is in.
    assert MAINNET["early_access_wallets"] is None
    with on(MAINNET):
        problem(403, lambda: rooms.verified_wallet(signed(outsider, "p", net=MAINNET), HOST, "p"), "early access")
        problem(403, lambda: rooms.verified_wallet(signed(member, "p", net=MAINNET), HOST, "p"), "early access")
    # Every wallet-signed action goes through the list: a create by an outsider opens nothing.
    not_opened(403, create(outsider, net=MAINNET), "early access", MAINNET)
    assert DEVNET["early_access_wallets"] == frozenset(), "Devnet is open to every wallet"


# base58_hex()

def test_base58_hex():
    assert rooms.base58_hex("11111111111111111111111111111111") == "00" * 32
    assert rooms.base58_hex("So11111111111111111111111111111111111111112") == \
        "069b8857feab8184fb687f634618c035dac439dc1aeb3b5598a0f00000000001"
    for _ in range(20):
        wallet = Wallet()
        assert rooms.base58_hex(wallet.address) == wallet.hex
    for raw in (bytes(32), bytes(31) + b"\x01", b"\x00\x00" + b"\x07" * 30, b"\xff" * 32):
        assert rooms.base58_hex(b58encode(raw)) == raw.hex()
    for text in ("0" * 32, "O" * 32, "I" * 32, "l" * 32, "abc def", "abc+", "ä" * 32):
        try:
            rooms.base58_hex(text)
        except ValueError:
            continue
        raise AssertionError("not base58: %r" % text)
    for text in ("z" * 44, "2" + "1" * 44):
        try:
            rooms.base58_hex(text)
        except OverflowError:
            continue
        raise AssertionError("more than 32 bytes: %r" % text)
    # Not canonical: extra leading ones and short text read as the same number. The early-access
    # check compares decoded keys, so this cannot add a wallet to the list.
    wallet = Wallet()
    assert rooms.base58_hex("111" + wallet.address) == wallet.hex
    assert rooms.base58_hex("") == "00" * 32 and rooms.base58_hex("2") == "00" * 31 + "01"
    for address in DEVNET["integration_wallets"]:
        assert b58encode(bytes.fromhex(rooms.base58_hex(address))) == address, "listed addresses are canonical"


# reference_price()

MINT = rooms.REFERENCE_MINTS["tech"]


def pair(**changes):
    value = {"chainId": "solana", "dexId": "raydium", "baseToken": {"address": MINT, "symbol": "TECH"},
             "quoteToken": {"address": "So11111111111111111111111111111111111111112", "symbol": "SOL"},
             "priceNative": "0.000035", "liquidity": {"usd": 1000}}
    value.update(changes)
    return value


def price(pairs=None, coin="tech", raw=None, error=None):
    """reference_price with DexScreener's answer replaced. Returns (result, upstream)."""
    body = raw if raw is not None else json.dumps({"pairs": pairs}).encode()
    upstream = Upstream(body=body, error=error)
    rooms._reference.clear()
    try:
        with environ(), patched(rooms, urlopen=upstream):
            return rooms.reference_price(coin), upstream
    finally:
        rooms._reference.clear()


def no_price(**options):
    try:
        price(**options)
    except rooms.Problem as exc:
        assert exc.status == 503 and str(exc) == "Reference price unavailable.", exc
        return
    raise AssertionError("expected no reference price")


def test_reference_price_reads_the_deepest_valid_sol_pair():
    result, upstream = price([pair(priceNative="0.00001", liquidity={"usd": 10}),
                              pair(priceNative="0.00003", liquidity={"usd": 5000.9}, dexId="Meteora"),
                              pair(priceNative="0.00002", liquidity={"usd": 300})])
    assert result["price"] == "0.00003" and result["dex"] == "meteora" and result["liquidityUsd"] == 5000
    assert result["mint"] == MINT and result["source"] == "DexScreener" and abs(result["at"] - time.time()) < 5
    assert set(result) == {"price", "dex", "liquidityUsd", "at", "mint", "source", "reserveToken", "reserveSol"}
    assert result["reserveToken"] is None and result["reserveSol"] is None  # this feed answer names no reserves
    (request,) = upstream.requests
    assert request.full_url == "https://api.dexscreener.com/latest/dex/tokens/" + MINT
    assert request.data is None and request.get_method() == "GET"
    assert "Authorization" not in request.headers and "api-key" not in request.full_url
    for coin, mint in rooms.REFERENCE_MINTS.items():
        result, upstream = price([pair(baseToken={"address": mint})], coin=coin)
        assert result["mint"] == mint and upstream.requests[0].full_url.endswith("/" + mint)


def test_reference_price_passes_on_the_reserves_of_the_pool_when_they_are_plain_numbers():
    result, _ = price([pair(liquidity={"usd": 5000, "base": 120000000, "quote": 4200.5})])
    assert result["reserveToken"] == 120000000.0 and result["reserveSol"] == 4200.5
    for bad in (0, -5, "4200", None, True, [1], float("nan"), float("inf"), 1e19):
        result, _ = price(raw=json.dumps({"pairs": [pair(liquidity={"usd": 5000, "base": bad, "quote": 7})]}).encode())
        assert result["reserveToken"] is None and result["reserveSol"] == 7.0, bad
    result, _ = price([pair(liquidity=None)])
    assert result["reserveToken"] is None and result["reserveSol"] is None and result["liquidityUsd"] == 0


def test_reference_price_ignores_other_chains_tokens_and_quote_currencies():
    best = pair(priceNative="0.5", liquidity={"usd": 1})
    rich = {"usd": 10**12}
    others = [pair(chainId="ethereum", liquidity=rich), pair(chainId="Solana", liquidity=rich),
              pair(chainId=None, liquidity=rich), pair(chainId="solana ", liquidity=rich),
              pair(baseToken={"address": rooms.REFERENCE_MINTS["bopzop"]}, liquidity=rich),
              pair(baseToken={"address": MINT.lower()}, liquidity=rich),
              pair(baseToken={"address": "So11111111111111111111111111111111111111112"},
                   quoteToken={"address": MINT, "symbol": "SOL"}, liquidity=rich),
              pair(quoteToken={"symbol": "USDC"}, liquidity=rich), pair(quoteToken={"symbol": "sol"}, liquidity=rich),
              pair(quoteToken={"symbol": "WSOL"}, liquidity=rich), pair(quoteToken={"symbol": "SOL "}, liquidity=rich),
              pair(quoteToken={"symbol": None}, liquidity=rich)]
    for other in others:
        result, _ = price([other, best])
        assert result["price"] == "0.5" and result["liquidityUsd"] == 1, other
        no_price(pairs=[other])


def test_reference_price_ignores_prices_that_are_not_plain_decimals():
    best = pair(priceNative="0.5", liquidity={"usd": 1})
    rich = {"usd": 10**12}
    for text in ("", "abc", "1e-5", "1E5", "-1", "+1", "1.", ".5", "1,5", "1 ", " 1", "1\n", "0x10", "NaN", "Infinity",
                 "1234567890", "0." + "1" * 19, "1.2.3", None, 1e-07, -1, True, [1], {"a": 1}):
        result, _ = price([pair(priceNative=text, liquidity=rich), best])
        assert result["price"] == "0.5", text
    result, _ = price([{k: v for k, v in pair(liquidity=rich).items() if k != "priceNative"}, best])
    assert result["price"] == "0.5"
    for text in ("0", "0.000000000000000001", "123456789." + "9" * 18, "35"):
        assert price([pair(priceNative=text)])[0]["price"] == text
    # A JSON number that Python prints as a plain decimal passes and is returned as text.
    assert price([pair(priceNative=0.25)])[0]["price"] == "0.25"
    # Was a finding: the price pattern used \d, which also matches digits of other scripts.
    # Only ASCII digits pass now, so such a pair is skipped like any other malformed price.
    no_price(pairs=[pair(priceNative="٣٥")])
    assert price([pair(priceNative="٣٥"), pair(priceNative="0.5")])[0]["price"] == "0.5"


def test_reference_price_fails_closed_on_malformed_answers():
    for pairs in ([], None, {}, "", 0, False):
        no_price(pairs=pairs)
    for raw in (b"", b"not json", b"<html>busy</html>", b"{", b'{"pairs":', b"{}",
                b'{"pair":[]}', b"\xff\xfe"):
        no_price(raw=raw)
    # One malformed Solana pair spoils the whole answer, even next to a good one: no guess is made.
    good = pair()
    for bad in ({k: v for k, v in pair().items() if k != "baseToken"}, pair(baseToken=None), pair(baseToken="x"),
                {k: v for k, v in pair().items() if k != "quoteToken"}, pair(quoteToken={}), pair(quoteToken=None),
                pair(baseToken={"symbol": "TECH"})):
        no_price(pairs=[bad, good])
    for liquidity in ({"usd": "a lot"}, {"usd": [1]}, {"usd": {"a": 1}}, {"usd": "nan"}):
        no_price(pairs=[pair(liquidity=liquidity)])
    for error in (urllib.error.HTTPError("https://api.dexscreener.com/x", 429, "slow", {}, None),
                  urllib.error.HTTPError("https://api.dexscreener.com/x", 500, "boom", {}, None),
                  urllib.error.URLError("unreachable"), TimeoutError("timed out"), ConnectionResetError("reset")):
        no_price(error=error)
    # Missing or empty liquidity counts as zero and still gives a price.
    for liquidity in (None, {}, {"usd": None}, {"usd": 0}, {"usd": "12.9"}):
        result, _ = price([pair(liquidity=liquidity)])
        assert result["liquidityUsd"] == (12 if liquidity == {"usd": "12.9"} else 0)
    result, _ = price([{k: v for k, v in pair().items() if k != "liquidity"}])
    assert result["liquidityUsd"] == 0


def test_every_malformed_answer_is_a_clean_refusal():
    # Was a finding: a top-level JSON value, a pair or liquidity entry that is not an object, an
    # infinite liquidity and a `coin` that is not text escaped as other exception types. They now
    # get the same answers as every other bad input.
    for options in ({"raw": b"[]"}, {"raw": b"null"}, {"raw": b"5"}, {"raw": b'[{"pairs":[]}]'},
                    {"pairs": [1]}, {"pairs": "text"}, {"pairs": [pair(liquidity=5)]},
                    {"pairs": [pair(liquidity=[1])]}, {"pairs": ["x", pair()]},
                    {"raw": b'{"pairs":[' + json.dumps(pair()).encode().replace(b"1000", b"Infinity") + b"]}"},
                    {"pairs": [pair(liquidity={"usd": "inf"})]}):
        no_price(**options)
    for coin in (["tech"], {}, 5, None, True):
        problem(400, lambda: rooms.reference_price(coin), "Unknown coin")
    # Through the handler the client sees that clear answer too.
    body = json.dumps({"action": "reference_price", "coin": ["tech"]}).encode()
    reply, _ = post(body)
    assert reply.status == 400 and json.loads(reply.body) == {"error": "Unknown coin."}


def test_reference_price_text_fields_are_cleaned():
    result, _ = price([pair(dexId="<script>alert(1)</script>")])
    assert result["dex"] == "scriptalert1script"
    result, _ = price([pair(dexId="Ray\"'&dium V4 - CLMM; DROP TABLE x" + "a" * 50)])
    assert result["dex"] == "raydium v4 - clmm drop t" and len(result["dex"]) == 24
    for dex in (None, 5, ["a"], ""):
        assert set(price([pair(dexId=dex)])[0]["dex"]) <= set("abcdefghijklmnopqrstuvwxyz0123456789 -")
    try:
        price([{k: v for k, v in pair().items() if k != "dexId"}])
    except rooms.Problem as exc:
        assert exc.status == 503
    else:
        raise AssertionError("a pair without a dexId gave a price")
    # Extra members of the answer are not passed on.
    result, _ = price([pair(url="https://elsewhere.example/", info={"websites": ["x"]}, priceUsd="1")])
    assert set(result) == {"price", "dex", "liquidityUsd", "at", "mint", "source", "reserveToken", "reserveSol"}


def test_reference_price_unknown_coin_and_cache():
    for coin in ("sol", "TECH", "", "tech ", "digitaldon", None, 5):
        upstream = Upstream()
        with patched(rooms, urlopen=upstream):
            problem(400, lambda: rooms.reference_price(coin), "Unknown coin.")
        assert not upstream.requests, "an unknown coin caused a lookup"
    rooms._reference.clear()
    first, second = Upstream(body=json.dumps({"pairs": [pair()]}).encode()), Upstream(body=json.dumps({"pairs": [pair(priceNative="9")]}).encode())
    try:
        with patched(rooms, urlopen=first):
            assert rooms.reference_price("tech")["price"] == "0.000035"
        with patched(rooms, urlopen=second):
            assert rooms.reference_price("tech")["price"] == "0.000035" and not second.requests, "served from the cache"
            # The cache is per coin: another coin is looked up, and a TECH pair is no price for it.
            problem(503, lambda: rooms.reference_price("bopzop"), "Reference price unavailable.")
            assert len(second.requests) == 1 and second.requests[0].full_url.endswith(rooms.REFERENCE_MINTS["bopzop"])
            rooms._reference["tech"]["at"] -= 61
            assert rooms.reference_price("tech")["price"] == "9" and len(second.requests) == 2
        # A failed lookup neither caches the failure nor serves a value older than a minute.
        rooms._reference["tech"]["at"] -= 61
        with patched(rooms, urlopen=Upstream(error=TimeoutError())):
            problem(503, lambda: rooms.reference_price("tech"), "Reference price unavailable.")
        with patched(rooms, urlopen=first):
            assert rooms.reference_price("tech")["price"] == "0.000035"
    finally:
        rooms._reference.clear()


# Chain lookups

def rpc_answer(*results):
    return json.dumps([{"jsonrpc": "2.0", "id": i + 1, "result": r} for i, r in enumerate(results)]).encode()


def test_settlement_status_passes_on_three_fields_and_checks_the_genesis():
    signature = "5" * 88
    item = {"slot": 9, "err": None, "confirmationStatus": "finalized", "confirmations": None, "status": {"Ok": None}}
    upstream = Upstream(body=rpc_answer(DEVNET["genesis"], {"context": {"slot": 1}, "value": [item, None]}))
    with environ(HELIUS_DEVNET_API_KEY=KEY), patched(rooms, urlopen=upstream):
        result = rooms.settlement_status([signature, signature])
    assert result == {"value": [{"slot": 9, "err": None, "confirmationStatus": "finalized"}, None]}
    (request,) = upstream.requests
    assert request.full_url == DEVNET["helius"] + "/?api-key=" + KEY
    assert [call["method"] for call in json.loads(request.data)] == ["getGenesisHash", "getSignatureStatuses"]
    for body in (rpc_answer(MAINNET["genesis"], {"value": [item]}), rpc_answer(DEVNET["genesis"], {"value": [item, item]}),
                 rpc_answer(DEVNET["genesis"], {"value": []}), rpc_answer(DEVNET["genesis"], {"value": None}),
                 rpc_answer(DEVNET["genesis"], {"value": [{"slot": 9}]}), rpc_answer(DEVNET["genesis"]), b"[]", b"{}",
                 b"not json", b'{"error":"invalid api key ' + KEY.encode() + b'"}'):
        with environ(HELIUS_DEVNET_API_KEY=KEY), patched(rooms, urlopen=Upstream(body=body)):
            text = problem(503, lambda: rooms.settlement_status([signature]), "Devnet lookup unavailable")
            assert KEY not in text
    error = urllib.error.HTTPError(DEVNET["helius"] + "/?api-key=" + KEY, 401, "bad key " + KEY, {}, None)
    with environ(HELIUS_DEVNET_API_KEY=KEY), patched(rooms, urlopen=Upstream(error=error)):
        assert KEY not in problem(503, lambda: rooms.settlement_status([signature]), "Devnet lookup unavailable")
    upstream = Upstream()
    with environ(), patched(rooms, urlopen=upstream):
        problem(503, lambda: rooms.settlement_status([signature]), "Devnet lookup unavailable")
    assert not upstream.requests, "no key, no lookup"


def transaction(signers, extra=(), err=None, required=None, loaded=None, block_time=1797000000):
    keys = [w.address for w in signers] + list(extra)
    return {"blockTime": block_time, "meta": {"err": err, "loadedAddresses": loaded},
            "transaction": {"message": {"accountKeys": keys, "header": {
                "numRequiredSignatures": len(signers) if required is None else required}}}}


def settled(result, wallets):
    upstream = Upstream(body=json.dumps({"jsonrpc": "2.0", "id": 1, "result": result}).encode())
    with environ(HELIUS_DEVNET_API_KEY=KEY), patched(rooms, urlopen=upstream):
        when = rooms.settled_swap("5" * 88, wallets)
    assert json.loads(upstream.requests[0].data)["params"][1]["commitment"] == "finalized"
    return when


def test_settled_swap_needs_exactly_the_two_room_wallets_and_the_pool():
    buyer, seller, third = Wallet(), Wallet(), Wallet()
    pool, other = rooms.SHIELDED_POOL, "11111111111111111111111111111111"
    room = (seller.hex, buyer.hex)
    assert settled(transaction([buyer, seller], [pool]), room) == 1797000000
    assert settled(transaction([seller, buyer], [other, pool]), room) == 1797000000, "signer order is free"
    assert settled(transaction([buyer, seller], [other], loaded={"writable": [], "readonly": [pool]}), room) == 1797000000
    assert settled(transaction([buyer, seller], [other], loaded={"writable": [pool]}), room) == 1797000000
    refusals = [
        transaction([buyer, seller], [other]),  # the pool is not touched
        transaction([buyer, seller], [pool], err={"InstructionError": [0, "Custom"]}),  # it failed
        transaction([buyer], [seller.address, pool]),  # only one of them signed
        transaction([buyer, seller, third], [pool]),  # a third signer
        transaction([buyer, third], [pool]), transaction([third, seller], [pool]),  # another wallet
        transaction([buyer, buyer], [pool]),  # one wallet twice
        transaction([buyer, seller], [pool], required=1), transaction([buyer, seller], [pool], required=0),
        transaction([buyer, seller], [pool], block_time=None), None, {}, "text", [],
    ]
    for result in refusals:
        assert settled(result, room) is None, result
    # The pool counts as an account of the transaction, not as text somewhere in the answer.
    hidden = transaction([buyer, seller], [other])
    hidden["meta"]["logMessages"] = ["Program %s invoke [1]" % pool]
    assert settled(hidden, room) is None
    # Another room's wallets, and a lookup without a key.
    assert settled(transaction([buyer, seller], [pool]), (seller.hex, third.hex)) is None
    upstream = Upstream()
    with environ(), patched(rooms, urlopen=upstream):
        assert rooms.settled_swap("5" * 88, room) is None and not upstream.requests
    for error in (urllib.error.URLError("x"), TimeoutError(), urllib.error.HTTPError("u", 500, "m", {}, None)):
        with environ(HELIUS_DEVNET_API_KEY=KEY), patched(rooms, urlopen=Upstream(error=error)):
            assert rooms.settled_swap("5" * 88, room) is None


# The handler

def post(body, headers=None, path="/api/rooms", db=None, content_length=True, connect=None):
    """One POST through the handler with a stand-in database. Returns (reply, db)."""
    db = db or Db({"to_regclass": [{"name": "exists"}], "information_schema": [{"x": 1}], "opal_service_flags": [],
                  "FROM opal_offers": [{"room": ROOM, "side": "Sell", "qty": "1", "coin": "tech"}]})
    rooms._flags.update(at=None, paused=False)
    with environ(DATABASE_URL="postgresql://not-used"), patched(rooms, MIGRATED=True), \
            patched(rooms.psycopg, connect=connect or db):
        reply = drive(rooms.handler, path, dict({"Host": HOST}, **(headers or {})), body, content_length)
    assert reply.headers["content-type"] == "application/json"
    assert reply.headers["cache-control"] == "private, no-store"
    return reply, db


OFFERS = json.dumps({"action": "offers"}).encode()


def test_handler_answers_a_plain_request():
    reply, db = post(OFFERS)
    assert reply.status == 200 and json.loads(reply.body) == {"offers": [{"room": ROOM, "side": "Sell", "qty": "1", "coin": "tech"}]}
    assert not db.writes()


def asked(db):
    """The tables the statements of a request read or wrote, in order."""
    return [re.search(r"(?:FROM|INTO|UPDATE) +(\w+)", sql).group(1) for sql, _ in db.log]


def test_a_warm_service_asks_the_database_only_for_what_the_request_needs():
    # Every statement is a round trip to the database, and a swap waits for several requests in a row.
    # Which tables exist is looked up once per function instance, not on every request.
    assert asked(post(OFFERS)[1]) == ["opal_service_flags", "opal_offers"]
    token = "c" * 64
    row = {"owner_hash": hashlib.sha256(token.encode()).hexdigest(), "terms": TERMS, "quote": "Q" * 40, "accepted": True,
           "fresh": True, "declined": None, "revision": 1, "now": datetime.now(), "deadline": None, "expires": datetime.now()}
    room = {"FROM opal_rooms": [row], "FROM opal_signers": [{"creator": "c" * 64, "trader": "t" * 64}]}
    auth = {"Authorization": "Bearer " + token}
    reply, db = post(json.dumps({"action": "read", "id": ROOM}).encode(), auth, db=Db(room))
    assert reply.status == 200 and asked(db) == ["opal_rooms", "opal_signers", "opal_swap_parts", "opal_service_flags"]
    reply, db = post(json.dumps({"action": "swap_read", "id": ROOM}).encode(), auth, "/api/rooms?flow=swap", Db(room))
    assert reply.status == 200 and asked(db) == ["opal_rooms", "opal_signers", "opal_swap_parts"]


def test_the_reference_price_does_not_wake_the_database():
    # Every open room page asks for it once a minute. A database that sleeps when idle would never sleep.
    def never(url, **options):
        raise AssertionError("connected to the database")
    price = {"price": "0.0001", "dex": "raydium"}
    with patched(rooms, reference_price=lambda coin: dict(price, coin=coin)):
        reply, _ = post(json.dumps({"action": "reference_price", "coin": "bopzop"}).encode(), connect=never)
        assert reply.status == 200 and json.loads(reply.body) == dict(price, coin="bopzop")
        reply, _ = post(json.dumps({"action": "reference_price"}).encode(), connect=never)
        assert reply.status == 200 and json.loads(reply.body)["coin"] == "tech"
    reply, _ = post(json.dumps({"action": "reference_price", "coin": "unknown"}).encode(), connect=never)
    assert reply.status == 400 and json.loads(reply.body) == {"error": "Unknown coin."}


def test_a_new_instance_looks_once_which_tables_exist():
    columns = [{"name": name} for name in rooms.COLUMNS]
    db = Db({"information_schema": columns})
    with patched(rooms, MIGRATED=False):
        rooms.migrate(db)
        assert len(db.log) == 1 and not db.committed, "nothing is missing: one question, no change"
        rooms.migrate(db)
        assert len(db.log) == 1, "the answer is kept"
    for missing in columns:
        db = Db({"information_schema": [c for c in columns if c != missing]})
        with patched(rooms, MIGRATED=False):
            rooms.migrate(db)
        text = " ".join(sql for sql, _ in db.log)
        table, column = missing["name"].split(".")
        assert re.search(r"CREATE TABLE IF NOT EXISTS %s\b" % table, text) and column in text, missing
        assert db.committed == 1, "saved on its own, also when the request is refused further down"


def test_an_instance_that_waited_for_another_one_leaves_the_new_tables_alone():
    # Changing them again would lock out, or deadlock with, the requests the first instance already answers.
    class Meanwhile(Db):
        def execute(self, sql, params=None):
            if "pg_advisory_xact_lock" in sql:
                self.answers = {"information_schema": [{"name": name} for name in rooms.COLUMNS]}
            return super().execute(sql, params)
    db = Meanwhile()
    with patched(rooms, MIGRATED=False):
        rooms.migrate(db)
        assert rooms.MIGRATED is True
    assert not [sql for sql, _ in db.log if "CREATE" in sql or "ALTER" in sql]


def test_an_unexpected_error_makes_the_next_request_look_at_the_tables_again():
    def failing(url, **options):
        raise RuntimeError("relation does not exist")
    with patched(rooms, MIGRATED=True), contextlib.redirect_stdout(io.StringIO()):
        with environ(DATABASE_URL="postgresql://not-used"), patched(rooms.psycopg, connect=failing):
            assert drive(rooms.handler, "/api/rooms", {"Host": HOST}, OFFERS).status == 503
        assert rooms.MIGRATED is False


def test_handler_refuses_other_origins_before_touching_the_database():
    for origin in ("https://elsewhere.example", "https://" + HOST + ".elsewhere.example", "https://x." + HOST,
                   "https://" + HOST + ":8443", "https://user@" + HOST, "null", "https://", HOST):
        reply, db = post(OFFERS, headers={"Origin": origin})
        assert reply.status == 403 and json.loads(reply.body) == {"error": "Origin unavailable."}, origin
        assert not db.log
    for origin in ("https://" + HOST, "http://" + HOST):
        assert post(OFFERS, headers={"Origin": origin})[0].status == 200
    assert post(OFFERS)[0].status == 200, "no Origin header: not a browser on another site"


def test_handler_body_size_limits():
    def sized(size, **data):
        empty = len(json.dumps(dict(data, pad="")))
        return json.dumps(dict(data, pad="a" * (size - empty))).encode()

    def pad(size):
        return sized(size, action="offers")

    assert len(pad(4096)) == 4096
    assert post(pad(4096))[0].status == 200
    for body, path in ((pad(4097), "/api/rooms"), (pad(65536), "/api/rooms"), (pad(65537), "/api/rooms?flow=swap"),
                       # Only the exact query selects the larger swap limit.
                       (pad(4097), "/api/rooms?flow=swap&x=1"), (pad(4097), "/api/rooms?x=1&flow=swap"),
                       (pad(4097), "/api/rooms?flow=Swap"), (pad(4097), "/api/rooms?flow=")):
        reply, db = post(body, path=path)
        assert reply.status == 413 and json.loads(reply.body) == {"error": "Invalid request size."}, path
        assert not db.log
    for value in ("0", "-1", "99999999999"):
        reply, db = post(OFFERS, content_length=value)
        assert reply.status == 413 and not db.log
    reply, db = post(OFFERS, content_length=None)
    assert reply.status == 413 and not db.log
    for value in ("abc", "1.5", ""):
        reply, db = post(OFFERS, content_length=value)
        assert reply.status == 400 and json.loads(reply.body) == {"error": "Invalid request."} and not db.log
    # The swap endpoint takes up to 64 KiB, for swap actions only.
    swap = sized(65536, action="swap_read", id=ROOM)
    assert len(swap) == 65536
    reply, db = post(swap, path="/api/rooms?flow=swap")
    assert reply.status == 403 and json.loads(reply.body) == {"error": "Room unavailable."}, "read, then refused for the missing credential"


def test_handler_refuses_malformed_bodies_and_mixed_endpoints():
    for body in (b"not json", b"{", b"\xff\xfe\x00", b"[]", b'[{"action":"offers"}]', b'"offers"', b"5", b"null", b"true"):
        reply, db = post(body)
        assert reply.status == 400 and not db.log, body
    reply, db = post(OFFERS, path="/api/rooms?flow=swap")
    assert reply.status == 400 and json.loads(reply.body) == {"error": "Invalid action for this endpoint."} and not db.log
    for action in ("swap_publish", "swap_read"):
        reply, db = post(json.dumps({"action": action, "id": ROOM}).encode())
        assert reply.status == 400 and not db.log
    # Without a room credential nothing but the public lists and the price can be read.
    for action in ("read", "quote", "accept", "decline", "settlement_network", "settlement_status", "unknown", None, 5):
        for auth in ({}, {"Authorization": "Bearer short"}, {"Authorization": "Basic " + "a" * 64},
                     {"Authorization": "Bearer " + "A" * 64}):
            reply, db = post(json.dumps({"action": action, "id": ROOM}).encode(), headers=auth)
            assert reply.status == 403 and json.loads(reply.body) == {"error": "Room unavailable."}, action
            assert not db.writes()
    reply, _ = post(json.dumps({"action": "read", "id": "../" + ROOM}).encode())
    assert reply.status == 400 and json.loads(reply.body) == {"error": "Invalid id"}


def test_handler_hides_internal_errors():
    def failing(url, **options):
        raise RuntimeError("connection to db.internal failed for user opal-marker")
    printed = io.StringIO()
    with contextlib.redirect_stdout(printed):
        reply, _ = post(OFFERS, connect=failing)
    assert reply.status == 503 and json.loads(reply.body) == {"error": "Room service unavailable. Please retry."}
    assert b"opal-marker" not in reply.raw and b"db.internal" not in reply.raw
    assert printed.getvalue() == "Room service error RuntimeError\n", "the log names the error type only"


def test_status_signatures_are_checked_before_any_lookup():
    seat = "c" * 64
    row = {"owner_hash": hashlib.sha256(seat.encode()).hexdigest(), "guest_hash": "g" * 64, "quote": "Q" * 40,
           "revision": 1, "declined": None, "accepted": True, "fresh": True}
    upstream = Upstream()
    good = "5" * 88
    for signatures in ("", "5" * 63, "5" * 91, "0" * 88, "O" * 88, "l" * 88, good + ",", "," + good, good + " ," + good,
                       ",".join([good] * 21), good + "\n", [good], None):
        db = Db({"FROM opal_rooms": [row], "FROM opal_signers": [{"creator": "c" * 64, "trader": "t" * 64}]})
        with environ(HELIUS_DEVNET_API_KEY=KEY), patched(rooms, urlopen=upstream):
            problem(400, lambda: rooms.run(db, {"action": "settlement_status", "id": ROOM, "signatures": signatures},
                                           "Bearer " + seat, HOST), "Invalid signatures")
        assert not upstream.requests and not db.committed


if __name__ == "__main__":
    run_all(globals())
