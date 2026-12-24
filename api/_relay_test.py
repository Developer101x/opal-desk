"""The privacy relay in api/devnet.py: who may use it, what it forwards and what it never shows.

No network and no PostgreSQL: urllib's opener and psycopg.connect are replaced by stand-ins.
Run with `python3 -I api/_relay_test.py` or collect with pytest.
"""
import contextlib
import hashlib
import io
import os
import sys
import time
import urllib.error
import urllib.request
from urllib.parse import parse_qs, urlencode, urlsplit

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _network as n  # noqa: E402
import devnet  # noqa: E402
from _testkit import Upstream, b58encode, drive, environ, patched, refuses_redirects, run_all  # noqa: E402

KEY = "relay-test-key-not-a-secret"  # A marker, not a real key. No reply may ever contain it.
DEVNET, MAINNET = n.NETWORKS["devnet"], n.NETWORKS["mainnet"]
ROOM, CREDENTIAL = "ab" * 16, "cd" * 32
# Captured at import: the helpers below clear the environment for each test.
DATABASE_URL = os.environ.get("DATABASE_URL", "")


class Wallet:
    def __init__(self):
        self.key = Ed25519PrivateKey.generate()
        self.raw = self.key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        self.hex, self.address = self.raw.hex(), b58encode(self.raw)

    def sign(self, message):
        return self.key.sign(message)


class Seats:
    """Stands in for psycopg.connect. `seated` is the answer to the room-seat query.

    Also keeps the relay's request counts, as the opal_relay_use table would (`table` False
    stands for a database that has no such table yet).
    """

    def __init__(self, seated=True, error=None, table=True):
        self.seated, self.error, self.table, self.queries = seated, error, table, []
        self.used, self.row = {}, None

    def __call__(self, url, **options):
        if self.error:
            raise self.error
        return self

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, sql, params=None):
        self.queries.append((sql, params))
        if "to_regclass('opal_relay_use')" in sql:
            self.row = ("opal_relay_use" if self.table else None,)
        elif sql.startswith("INSERT INTO opal_relay_use"):
            self.used[params] = self.used.get(params, 0) + 1
            self.row = (self.used[params],)
        elif "FROM opal_rooms" in sql:
            self.row = (1,) if self.seated else None
        else:
            self.row = None
        return self

    def fetchone(self):
        return self.row

    @property
    def seat_queries(self):
        return [query for query in self.queries if "FROM opal_rooms" in query[0]]

    @property
    def counted(self):
        return sum(self.used.values())


def message(route, verb, body, nonce="", stamp=None, room="", net=DEVNET):
    stamp = str(int(time.time())) if stamp is None else str(stamp)
    text = "\n".join((net["relay_domain"], stamp, verb, route, nonce, hashlib.sha256(body).hexdigest())).encode()
    return stamp, (room.encode() + b"\n" + text if room else text)


def build(wallet, route="getUserRecords", verb="POST", body=b'{"owners":[]}', nonce="", stamp=None, room="",
          session=False, net=DEVNET, expires=None):
    """A correctly signed relay request as (path, headers, body). Tests then change one thing."""
    stamp, msg = message(route, verb, body, nonce, stamp, room, net)
    headers = {"X-Opal-Method": verb, "X-Opal-Time": stamp, "X-Opal-Owner": wallet.address,
               "Content-Type": "application/json"}
    if room:
        headers.update({"X-Opal-Room": room, "Authorization": "Bearer " + CREDENTIAL})
    if session:
        key = Wallet()
        expires = str(int(time.time()) + 3600 if expires is None else expires)
        grant = "\n".join((net["relay_grant"], room, wallet.address, key.hex, expires)).encode()
        headers.update({"X-Opal-Session": key.hex, "X-Opal-Expires": expires,
                        "X-Opal-Grant": wallet.sign(grant).hex(), "X-Opal-Sig": key.sign(msg).hex()})
    else:
        headers["X-Opal-Sig"] = wallet.sign(msg).hex()
    if route.startswith("prove"):
        headers["Spr-Tee-Enc"] = "enc"
    query = {"route": route}
    if nonce:
        query["nonce"] = nonce
    return "/api/devnet?" + urlencode(query), headers, body


def listed(wallet, net=DEVNET):
    """The network table with this test wallet as the only integration wallet."""
    return lambda: dict(net, integration_wallets=frozenset({wallet.address}))


def send(request, network=None, upstream=None, seats=None, env=None, content_length=True):
    """Runs one request through the handler. Returns (reply, upstream, seats)."""
    path, headers, body = request
    upstream = upstream or Upstream(body=b'{"result":"ok"}', headers={"Content-Type": "application/json"})
    seats = seats or Seats()
    env = {"HELIUS_DEVNET_API_KEY": KEY, "DATABASE_URL": "postgresql://not-used"} if env is None else env
    replaced = {"build_opener": upstream.opener}
    if network:
        replaced["active_network"] = network
    with environ(**env), patched(devnet, **replaced), patched(devnet.psycopg, connect=seats):
        reply = drive(devnet.handler, path, headers, body, content_length)
    assert KEY.encode() not in reply.raw, "the provider key reached the client"
    return reply, upstream, seats


def refused(request, **options):
    reply, upstream, _ = send(request, **options)
    assert reply.status == 403, reply.status
    assert not upstream.requests, "a refused request was forwarded"
    return reply


def changed(request, **headers):
    path, old, body = request
    new = dict(old, **{k.replace("_", "-"): v for k, v in headers.items() if v is not None})
    for name in [k.replace("_", "-") for k, v in headers.items() if v is None]:
        new.pop(name, None)
    return path, new, body


# Forwarding

def test_integration_wallet_request_is_forwarded_with_the_key_kept_server_side():
    wallet = Wallet()
    request = changed(build(wallet), Cookie="session=1", X_Forwarded_For="203.0.113.9", X_Sync="1")
    upstream = Upstream(body=b'{"result":[]}', headers={"Content-Type": "application/json", "Spr-Tee": "tee",
                                                        "Set-Cookie": "upstream=1", "Location": "https://elsewhere.example/"})
    reply, upstream, seats = send(request, network=listed(wallet), upstream=upstream)
    assert reply.status == 200 and reply.body == b'{"result":[]}'
    assert reply.headers["cache-control"] == "no-store"
    assert reply.headers["content-type"] == "application/json" and reply.headers["spr-tee"] == "tee"
    assert "set-cookie" not in reply.headers and "location" not in reply.headers
    assert not seats.seat_queries, "a room-less request asks for no seat"
    assert seats.counted == 1
    (sent,) = upstream.requests
    url = urlsplit(sent.full_url)
    assert (url.scheme, url.netloc, url.path) == ("https", "devnet.helius-rpc.com", "/v1/spr/getUserRecords")
    assert parse_qs(url.query) == {"api-key": [KEY]}
    assert sent.get_method() == "POST" and sent.data == request[2]
    forwarded = {k.lower() for k in sent.headers}
    assert forwarded == {"content-type", "x-sync"}, forwarded  # No credentials, signatures or cookies go upstream.


def test_the_opener_is_built_with_the_redirect_refusal():
    wallet = Wallet()
    _, upstream, _ = send(build(wallet), network=listed(wallet))
    assert len(upstream.handlers) == 1 and isinstance(upstream.handlers[0], devnet.NoRedirect)


def test_redirects_are_not_followed():
    # The real urllib opener with the relay's handler: a redirect answer becomes an error, so the
    # keyed URL and the request body are never sent to a Location the upstream names.
    assert refuses_redirects(devnet.NoRedirect(), "https://devnet.helius-rpc.com/v1/spr/getUserRecords?api-key=" + KEY)
    # The check itself notices a handler that follows.
    try:
        followed = refuses_redirects(urllib.request.HTTPRedirectHandler(), "https://devnet.helius-rpc.com/")
    except AssertionError:
        followed = False
    assert not followed


def test_upstream_errors_show_a_status_only():
    wallet = Wallet()
    for code in (302, 400, 401, 403, 429, 500, 503):
        error = urllib.error.HTTPError("https://devnet.helius-rpc.com/v1/spr/x?api-key=" + KEY, code,
                                       "bad key " + KEY, {"Location": "https://elsewhere.example/?api-key=" + KEY}, None)
        reply, upstream, _ = send(build(wallet), network=listed(wallet), upstream=Upstream(error=error))
        assert reply.status == code and len(upstream.requests) == 1
        assert "location" not in reply.headers
        assert b"elsewhere" not in reply.raw and b"helius" not in reply.raw


def test_a_connection_failure_is_a_502():
    # Was a finding: only HTTPError was caught, so a DNS failure, refused connection or timeout left
    # do_POST as an unhandled exception. The relay now answers 502, as api/rpc.py does.
    wallet = Wallet()
    for error in (urllib.error.URLError("connection refused"), TimeoutError("timed out")):
        reply, _, _ = send(build(wallet), network=listed(wallet), upstream=Upstream(error=error))
        assert reply.status == 502 and KEY.encode() not in reply.raw


def test_missing_provider_key_is_a_503_and_nothing_is_forwarded():
    wallet = Wallet()
    reply, upstream, _ = send(build(wallet), network=listed(wallet), env={"DATABASE_URL": "postgresql://not-used"})
    assert reply.status == 503 and not upstream.requests


def test_get_requests_carry_no_body_and_the_nonce_cannot_add_parameters():
    wallet = Wallet()
    nonce = "0f" * 32
    reply, upstream, _ = send(build(wallet, "attestation", "GET", b"", nonce), network=listed(wallet))
    assert reply.status == 200
    (sent,) = upstream.requests
    assert sent.get_method() == "GET" and sent.data is None
    assert urlsplit(sent.full_url).path == "/v1/spr/attestation"
    assert parse_qs(urlsplit(sent.full_url).query) == {"api-key": [KEY], "nonce": [nonce]}
    # On the other routes the nonce is free text. It is signed, and it is escaped on the way out,
    # so it cannot append a second api-key or another parameter to the upstream URL.
    tricky = "1&api-key=other&route=attestation#"
    reply, upstream, _ = send(build(wallet, nonce=tricky), network=listed(wallet))
    assert reply.status == 200
    query = urlsplit(upstream.requests[0].full_url)
    assert query.fragment == "" and parse_qs(query.query) == {"api-key": [KEY], "nonce": [tricky]}


# Routes

def test_every_read_route_is_post_only():
    wallet = Wallet()
    assert devnet.READS == {"getUserRecords", "getEncryptedUtxosByTags", "getShieldedTransactionsByTags",
                            "getShieldedTransactionsByNullifiers", "getShieldedTransactionsBySignature",
                            "getMerkleProofs", "getNonInclusionProofs"}, "the read allowlist changed: review it"
    for route in sorted(devnet.READS):
        reply, upstream, _ = send(build(wallet, route), network=listed(wallet))
        assert reply.status == 200 and upstream.requests[0].full_url.split("?")[0].endswith("/v1/spr/" + route)
        for verb in ("GET", "PUT", "DELETE", "PATCH", "HEAD", "post", ""):
            refused(build(wallet, route, verb), network=listed(wallet))


def test_routes_off_the_allowlist_are_refused_even_when_signed():
    wallet = Wallet()
    routes = ["getProgramAccounts", "sendTransaction", "getUserRecord", "getUserRecordsX", "getuserrecords",
              "getUserRecords/", "/getUserRecords", "getUserRecords?x=1", "getUserRecords#", " getUserRecords",
              "getUserRecords\n", "../getUserRecords", "..", "attestation/x", "attestation/../getUserRecords",
              "https://elsewhere.example/", "//elsewhere.example/v1/spr/getUserRecords", "@elsewhere.example",
              "prove", "prove/", "prove//a", "prove/../getUserRecords", "prove/a/../b", "prove/a/b/c/d",
              "prove/a b", "prove/a%2Fb", "prove/a?b", "prove/a\n", "prove/a.b", "PROVE/a", "xprove/a"]
    for route in routes:
        for verb in ("POST", "GET"):
            refused(build(wallet, route, verb), network=listed(wallet))
    # An empty or missing route is refused as well.
    path, headers, body = build(wallet)
    refused(("/api/devnet?route=", headers, body), network=listed(wallet))
    refused(("/api/devnet", headers, body), network=listed(wallet))


def test_prove_routes_need_the_enclave_header_and_at_most_three_segments():
    wallet = Wallet()
    for route in ("prove/transfer", "prove/a/b", "prove/a/b/c", "prove/A-b_9/x"):
        for verb in ("GET", "POST"):
            reply, upstream, _ = send(build(wallet, route, verb), network=listed(wallet))
            assert reply.status == 200, (route, verb)
            assert upstream.requests[0].headers["Spr-tee-enc"] == "enc"
        refused(changed(build(wallet, route), Spr_Tee_Enc=None), network=listed(wallet))
        for verb in ("PUT", "DELETE", "get"):
            refused(build(wallet, route, verb), network=listed(wallet))


def test_attestation_needs_get_and_a_64_hex_nonce():
    wallet = Wallet()
    for nonce in ("", "0f" * 31, "0f" * 33, "0F" * 32, "0g" * 32, "0f" * 32 + "\n"):
        refused(build(wallet, "attestation", "GET", b"", nonce), network=listed(wallet))
    refused(build(wallet, "attestation", "POST", b"", "0f" * 32), network=listed(wallet))


# Who may use the relay

def test_a_wallet_without_a_room_must_be_on_the_integration_list():
    stranger = Wallet()
    refused(build(stranger))  # The real Devnet table: a valid signature alone is not enough.
    assert all(len(w) in (43, 44) for w in DEVNET["integration_wallets"])
    # A listed address is matched as text, so another spelling of the same key is not on the list.
    listed_wallet = Wallet()
    alias = changed(build(listed_wallet), X_Opal_Owner="1" + listed_wallet.address)
    refused(alias, network=listed(listed_wallet))


def test_integration_wallets_exist_on_devnet_only():
    assert MAINNET["integration_wallets"] == frozenset()
    assert DEVNET["integration_wallets"], "Devnet keeps its disposable integration wallets"
    wallet = Wallet()
    # Even with both mainnet locks imagined open, a room-less request has no way in on mainnet:
    # neither signed for mainnet nor replayed from Devnet.
    for net in (MAINNET, DEVNET):
        refused(build(wallet, net=net), network=lambda: MAINNET, env={"HELIUS_MAINNET_API_KEY": KEY})
    for address in DEVNET["integration_wallets"]:
        request = changed(build(wallet, net=MAINNET), X_Opal_Owner=address)
        refused(request, network=lambda: MAINNET, env={"HELIUS_MAINNET_API_KEY": KEY})


def test_a_locked_or_unknown_network_refuses_everything():
    wallet = Wallet()
    assert n.MAINNET_RELEASE_APPROVED is False
    for env in ({"OPAL_NETWORK": "mainnet"}, {"OPAL_NETWORK": "mainnet", "OPAL_MAINNET_RELEASE": "approved-real-funds"},
                {"OPAL_NETWORK": "testnet"}, {"OPAL_NETWORK": ""}):
        env = dict(env, HELIUS_DEVNET_API_KEY=KEY, HELIUS_MAINNET_API_KEY=KEY)
        for net in (DEVNET, MAINNET):
            refused(build(wallet, net=net), env=env)
            refused(build(wallet, room=ROOM, net=net), env=env)


def test_a_devnet_signature_is_not_valid_for_the_mainnet_relay():
    wallet = Wallet()
    assert DEVNET["relay_domain"] != MAINNET["relay_domain"] and DEVNET["relay_grant"] != MAINNET["relay_grant"]
    refused(build(wallet, net=MAINNET), network=listed(wallet))
    refused(build(wallet, net=DEVNET), network=listed(wallet, MAINNET), env={"HELIUS_MAINNET_API_KEY": KEY})
    for session in (False, True):
        refused(build(wallet, room=ROOM, session=session, net=MAINNET))
        refused(build(wallet, room=ROOM, session=session, net=DEVNET), network=lambda: MAINNET,
                env={"HELIUS_MAINNET_API_KEY": KEY, "DATABASE_URL": "postgresql://not-used"})


def test_every_signed_field_is_bound():
    wallet, other = Wallet(), Wallet()
    net = listed(wallet)
    good = build(wallet)
    assert send(good, network=net)[0].status == 200
    path, headers, body = good
    refused((path, headers, body + b" "), network=net)  # another body
    refused((path.replace("getUserRecords", "getMerkleProofs"), headers, body), network=net)  # another route
    refused((path + "&nonce=1", headers, body), network=net)  # another nonce
    refused(changed(good, X_Opal_Time=str(int(headers["X-Opal-Time"]) + 1)), network=net)  # another time
    refused(changed(good, X_Opal_Sig=other.sign(message("getUserRecords", "POST", body)[1]).hex()), network=net)
    refused(changed(good, X_Opal_Sig="00" * 64), network=net)
    refused(changed(good, X_Opal_Sig=headers["X-Opal-Sig"][:-2]), network=net)
    refused(changed(good, X_Opal_Sig="zz" * 64), network=net)
    # A prove request signed as GET does not pass as POST.
    prove = build(wallet, "prove/transfer", "GET", b"")
    refused(changed(prove, X_Opal_Method="POST"), network=net)
    for missing in ("X_Opal_Method", "X_Opal_Time", "X_Opal_Owner", "X_Opal_Sig"):
        refused(changed(good, **{missing: None}), network=net)


def test_owner_must_be_a_base58_key_of_at_most_32_bytes():
    wallet = Wallet()
    good = build(wallet)
    for owner in ("", "0" + wallet.address[1:], "O" + wallet.address[1:], "l" + wallet.address[1:],
                  wallet.address + "1" * 3, "z" * 44, "z" * 45, wallet.hex, wallet.address + " ",
                  "1" * (45 - len(wallet.address)) + wallet.address):  # the same key, spelled with 45 characters
        request = changed(good, X_Opal_Owner=owner)
        refused(request, network=lambda owner=owner: dict(DEVNET, integration_wallets=frozenset({owner})))


# Time window and size

def test_requests_outside_the_time_window_are_refused():
    wallet = Wallet()
    now = int(time.time())
    for stamp in (now - 55, now + 55):
        assert send(build(wallet, stamp=stamp), network=listed(wallet))[0].status == 200
    for stamp in (now - 65, now + 65, now - 86400, 0, -now, "", "soon", "1e9", str(now) + ".5"):
        refused(build(wallet, stamp=stamp), network=listed(wallet))


def test_a_repeated_request_is_counted_against_the_wallet():
    # A signed request stays valid for 60 seconds and only the attestation route has a nonce, so a
    # captured request can be sent again. Each time it is counted against its wallet's minute, and
    # past the budget the relay answers 429 and forwards nothing.
    wallet, other = Wallet(), Wallet()
    net = lambda: dict(DEVNET, integration_wallets=frozenset({wallet.address, other.address}),  # noqa: E731
                       relay_requests_per_minute=3)
    request, seats, upstream = build(wallet), Seats(), Upstream(body=b"{}")
    for _ in range(3):
        assert send(request, network=net, seats=seats, upstream=upstream)[0].status == 200
    for again in (request, build(wallet, route="getMerkleProofs"), build(wallet, room=ROOM, session=True)):
        reply = send(again, network=net, seats=seats, upstream=upstream)[0]
        assert reply.status == 429 and reply.headers["retry-after"] == "60" and reply.body == b""
    assert len(upstream.requests) == 3
    # The budget is per wallet, and the table holds a hash, not the address.
    assert send(build(other), network=net, seats=seats, upstream=upstream)[0].status == 200
    stored = str(sorted(seats.used))
    assert wallet.hex not in stored and wallet.address not in stored
    assert hashlib.sha256(wallet.hex.encode()).hexdigest() in stored


def test_only_a_verified_request_is_counted():
    # Otherwise anyone could spend a wallet's budget by naming it.
    wallet = Wallet()
    good = build(wallet)
    seats = Seats()
    refused(changed(good, X_Opal_Sig="00" * 64), network=listed(wallet), seats=seats)
    refused(changed(good, X_Opal_Time=str(int(time.time()) - 300)), network=listed(wallet), seats=seats)
    assert not seats.queries
    unseated = Seats(seated=False)
    refused(build(wallet, room=ROOM), seats=unseated)
    assert unseated.counted == 0 and len(unseated.seat_queries) == 1


def test_keys_of_small_order_are_refused():
    # For such a key one fixed signature verifies for every message (api/_keys.py).
    for raw in (bytes.fromhex("01" + "00" * 31), bytes(32), bytes.fromhex("ec" + "ff" * 30 + "7f")):
        owner = b58encode(raw)
        path, headers, body = build(Wallet())
        forged = dict(headers, **{"X-Opal-Owner": owner, "X-Opal-Sig": (raw + bytes(32)).hex()})
        seats = Seats()
        refused((path, forged, body), network=lambda owner=owner: dict(DEVNET, integration_wallets=frozenset({owner})),
                seats=seats)
        assert not seats.queries
    # A session key of small order would let anyone sign for that session.
    wallet = Wallet()
    stamp, msg = message("getUserRecords", "POST", b"{}", room=ROOM)
    session, expires = "01" + "00" * 31, str(int(time.time()) + 3600)
    grant = "\n".join((DEVNET["relay_grant"], ROOM, wallet.address, session, expires)).encode()
    headers = {"X-Opal-Method": "POST", "X-Opal-Time": stamp, "X-Opal-Owner": wallet.address,
               "X-Opal-Room": ROOM, "Authorization": "Bearer " + CREDENTIAL, "X-Opal-Session": session,
               "X-Opal-Expires": expires, "X-Opal-Grant": wallet.sign(grant).hex(), "X-Opal-Sig": session + "00" * 32}
    refused(("/api/devnet?route=getUserRecords", headers, b"{}"))


def test_the_count_table_is_created_once_when_it_is_missing():
    wallet = Wallet()
    with patched(devnet, _budget_table=False):
        seats = Seats(table=False)
        assert send(build(wallet), network=listed(wallet), seats=seats)[0].status == 200
        assert [sql for sql, _ in seats.queries if sql.startswith("CREATE TABLE IF NOT EXISTS opal_relay_use")]
        again = Seats(table=False)
        assert send(build(wallet), network=listed(wallet), seats=again)[0].status == 200
        assert all("CREATE TABLE" not in sql and "to_regclass" not in sql for sql, _ in again.queries)


def test_a_database_failure_is_a_503_so_the_page_asks_again():
    # Was a 403, as if the wallet were not allowed. After a 503 the page asks again by itself.
    wallet = Wallet()
    down = Seats(error=devnet.psycopg.OperationalError("could not connect to db.internal as opal-marker"))
    with patched(devnet, _budget_table=True):
        with contextlib.redirect_stdout(io.StringIO()) as log:
            reply, upstream, _ = send(build(wallet), network=listed(wallet), seats=down)
        assert reply.status == 503 and not upstream.requests
        assert b"db.internal" not in reply.raw and b"opal-marker" not in reply.raw
        assert log.getvalue() == "Relay error OperationalError\n"  # The kind only: no address, no name.
        # The database that answers next may be a new one, without the count table.
        fresh = Seats(table=False)
        assert send(build(wallet), network=listed(wallet), seats=fresh)[0].status == 200
        assert [sql for sql, _ in fresh.queries if sql.startswith("CREATE TABLE IF NOT EXISTS opal_relay_use")]
    refused(build(wallet), network=listed(wallet), env={"HELIUS_DEVNET_API_KEY": KEY})  # No database configured.


def test_request_counts_against_postgresql():
    """The real statements, when a database is there (CI and local runs with DATABASE_URL)."""
    if not DATABASE_URL:
        return
    import psycopg
    wallet, second, third = (os.urandom(32).hex() for _ in range(3))
    hashed = {hashlib.sha256(name.encode()).hexdigest() for name in (wallet, second, third)}
    with patched(devnet, _budget_table=False), psycopg.connect(DATABASE_URL, connect_timeout=5) as db:
        assert [devnet.within_budget(db, wallet, 2) for _ in range(4)] == [True, True, False, False]
        assert devnet.within_budget(db, second, 2)
        minute = int(time.time()) // 60
        old, recent = "old-" + wallet, "recent-" + wallet
        db.execute("INSERT INTO opal_relay_use VALUES(%s,%s,9),(%s,%s,9)", (old, minute - 6, recent, minute - 5))
        assert devnet.within_budget(db, third, 2)  # A wallet's first request of a minute sweeps old rows.
        left = {row[0] for row in db.execute("SELECT wallet FROM opal_relay_use").fetchall()}
        assert old not in left and recent in left and hashed <= left and wallet not in left
        db.execute("DELETE FROM opal_relay_use WHERE wallet = ANY(%s)", (list(hashed) + [recent],))


def test_body_size_limits():
    wallet = Wallet()
    net = listed(wallet)
    good = build(wallet)
    for value in ("1000001", "99999999999", "-1", "abc", "1.5", ""):
        refused(good, network=net, content_length=value)
    largest = build(wallet, body=b"a" * 1000000)
    reply, upstream, _ = send(largest, network=net)
    assert reply.status == 200 and len(upstream.requests[0].data) == 1000000
    refused(build(wallet, body=b"a" * 1000001), network=net)
    # A Content-Length shorter than the body: only that many bytes are read, and they are what must be signed.
    path, headers, body = build(wallet, body=b'{"a":1}')
    refused((path, headers, body + b"tail"), network=net, content_length=str(len(body) + 1))
    reply, upstream, _ = send((path, headers, body + b"tail"), network=net, content_length=str(len(body)))
    assert reply.status == 200 and upstream.requests[0].data == body
    # No Content-Length means an empty body, which must be what was signed.
    refused(good, network=net, content_length=None)
    reply, upstream, _ = send(build(wallet, body=b""), network=net, content_length=None)
    assert reply.status == 200 and upstream.requests[0].data == b""


# Room seats

def test_a_room_wallet_needs_its_seat_in_an_accepted_room():
    wallet = Wallet()
    request = build(wallet, room=ROOM)
    reply, upstream, seats = send(request)
    assert reply.status == 200 and len(upstream.requests) == 1
    ((sql, params),) = seats.seat_queries
    digest = hashlib.sha256(CREDENTIAL.encode()).hexdigest()
    assert params == (ROOM, digest, wallet.hex, digest, wallet.hex)
    assert "r.accepted" in sql and "r.expires>now()" in sql
    assert "r.owner_hash=%s AND s.creator=%s" in sql and "r.guest_hash=%s AND s.trader=%s" in sql
    assert CREDENTIAL not in str(params), "only the hash of the credential is compared"
    # Nothing of the room credential or the signature goes upstream.
    assert {k.lower() for k in upstream.requests[0].headers} == {"content-type"}
    refused(request, seats=Seats(seated=False))
    reply = refused(request, seats=Seats(error=RuntimeError("could not connect to db.internal as opal-marker")))
    assert b"db.internal" not in reply.raw and b"opal-marker" not in reply.raw
    refused(request, env={"HELIUS_DEVNET_API_KEY": KEY})  # No DATABASE_URL: closed, not open.


def test_room_and_credential_formats():
    wallet = Wallet()
    for room in ("ab" * 15, "ab" * 17, "AB" * 16, "g" * 32, ROOM + "\n", "' OR 1=1 --".ljust(32, "a")):
        seats = Seats()
        refused(build(wallet, room=room), seats=seats)
        assert not seats.queries, "a malformed room id reached the database"
    good = build(wallet, room=ROOM)
    for credential in ("", CREDENTIAL, "Bearer " + CREDENTIAL[:-1], "Bearer " + CREDENTIAL + "0",
                       "Bearer " + CREDENTIAL.upper(), "bearer " + CREDENTIAL, "Basic " + CREDENTIAL,
                       "Bearer  " + CREDENTIAL):
        seats = Seats()
        path, headers, body = changed(good, Authorization=credential)
        refused((path, headers, body), seats=seats)
        assert not seats.queries


def test_a_room_signature_is_bound_to_its_room():
    wallet = Wallet()
    other_room = "ef" * 16
    # Signed for one room, sent for another.
    refused(changed(build(wallet, room=ROOM), X_Opal_Room=other_room))
    # Signed without a room, sent with one, and the reverse for a listed wallet.
    plain = build(wallet)
    refused(changed(plain, X_Opal_Room=ROOM, Authorization="Bearer " + CREDENTIAL))
    refused(changed(build(wallet, room=ROOM), X_Opal_Room=None), network=listed(wallet))
    # A wallet on the integration list still needs the seat once it names a room.
    refused(build(wallet, room=ROOM), network=listed(wallet), seats=Seats(seated=False))


def test_session_key_grant():
    wallet = Wallet()
    reply, upstream, seats = send(build(wallet, room=ROOM, session=True))
    assert reply.status == 200 and len(upstream.requests) == 1
    assert seats.queries[0][1][2] == wallet.hex, "the seat is the granting wallet's, not the session key's"
    now = int(time.time())
    for expires in (now - 5, now, now + 3800, now + 86400, "soon", str(now + 60) + "0", ""):
        refused(build(wallet, room=ROOM, session=True, expires=expires))
    assert send(build(wallet, room=ROOM, session=True, expires=now + 3650))[0].status == 200
    refused(build(wallet, room=ROOM, session=True), seats=Seats(seated=False))


def test_a_session_grant_is_bound_to_room_wallet_key_and_expiry():
    wallet, thief = Wallet(), Wallet()
    good = build(wallet, room=ROOM, session=True)
    headers = good[1]
    # The grant with a later expiry, another room, another session key or another wallet.
    refused(changed(good, X_Opal_Expires=str(int(headers["X-Opal-Expires"]) + 1)))
    other_room = "ef" * 16
    moved = build(wallet, room=other_room, session=True)
    refused(changed(moved, X_Opal_Grant=headers["X-Opal-Grant"], X_Opal_Session=headers["X-Opal-Session"],
                    X_Opal_Expires=headers["X-Opal-Expires"]))
    key = Wallet()
    stamp, msg = message("getUserRecords", "POST", good[2], room=ROOM)
    refused(changed(good, X_Opal_Time=stamp, X_Opal_Session=key.hex, X_Opal_Sig=key.sign(msg).hex()))
    refused(changed(good, X_Opal_Owner=thief.address))
    # The wallet's own signature in place of the session key's, a missing grant, malformed key.
    refused(changed(good, X_Opal_Time=stamp, X_Opal_Sig=wallet.sign(msg).hex()))
    refused(changed(good, X_Opal_Grant=None))
    refused(changed(good, X_Opal_Grant="00" * 64))
    refused(changed(good, X_Opal_Session=headers["X-Opal-Session"].upper()))
    refused(changed(good, X_Opal_Session=headers["X-Opal-Session"][:-2]))
    # A session is a room feature: without a room it is refused even for a listed wallet.
    roomless = changed(build(wallet, session=True), X_Opal_Room=None)
    refused(roomless, network=listed(wallet))
    # The request signature under a session covers the same fields.
    path, headers, body = good
    refused((path, headers, body + b" "))
    refused((path.replace("getUserRecords", "getMerkleProofs"), headers, body))


if __name__ == "__main__":
    run_all(globals())
