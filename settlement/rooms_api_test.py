"""State, permission and revision tests for api/rooms.py against a disposable local room API.

Start `python settlement/local-rooms-api.py` with a throwaway DATABASE_URL, then run
`python settlement/rooms_api_test.py` with the same DATABASE_URL (OPAL_LOCAL_ROOMS overrides the address).
"""
import hashlib, json, os, secrets, time, urllib.error, urllib.request
import psycopg
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization

BASE = os.environ.get("OPAL_LOCAL_ROOMS", "http://127.0.0.1:8787"); HOST = BASE.split("//")[1]
assert HOST.startswith(("127.0.0.1", "localhost")), "These tests only run against a local room API."
sha = lambda text: hashlib.sha256(text.encode()).hexdigest()
blob = lambda: secrets.token_urlsafe(48)  # stands in for an encrypted payload

class Wallet:
    def __init__(self):
        self.key = Ed25519PrivateKey.generate()
        self.hex = self.key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw).hex()
    def proof(self, room, action, payload):
        stamp = str(int(time.time()))
        message = "\n".join(["Opal Desk | Devnet quote only | No transfer", HOST, room, action, self.hex, stamp, sha(payload)])
        return {"wallet": self.hex, "timestamp": stamp, "signature": self.key.sign(message.encode()).hex()}

def call(action, room, token=None, **extra):
    body = json.dumps({"id": room, "action": action, **extra}).encode()
    headers = {"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})}
    path = "/api/rooms?flow=swap" if action.startswith("swap_") else "/api/rooms"
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE + path, body, headers), timeout=20) as r: return r.status, json.load(r)
    except urllib.error.HTTPError as e: return e.code, json.load(e)

def room():
    r = type("Room", (), {})(); r.id = secrets.token_hex(16); r.owner_token = secrets.token_hex(32); r.guest_token = secrets.token_hex(32)
    r.owner = Wallet(); r.guest = Wallet(); terms = blob()
    status, _ = call("create", r.id, owner=sha(r.owner_token), guest=sha(r.guest_token), terms=terms,
                     **r.owner.proof(r.id, "create", terms + sha(r.owner_token) + sha(r.guest_token)))
    assert status == 200; return r
def quote(r, wallet=None, token=None):
    q = blob(); return q, call("quote", r.id, token or r.guest_token, quote=q, **(wallet or r.guest).proof(r.id, "quote", q))
def decide(r, action, q, revision, wallet=None, token=None):
    return call(action, r.id, token or r.owner_token, quote=q, revision=revision, **(wallet or r.owner).proof(r.id, action, q))
read = lambda r, token: call("read", r.id, token)[1]
def expire(r):
    with psycopg.connect(os.environ["DATABASE_URL"]) as db: db.execute("UPDATE opal_rooms SET deadline=now()-interval '1 second' WHERE id=%s", (r.id,))

done = []
def case(fn): fn(); done.append(fn.__name__); print("ok", fn.__name__.replace("_", " "))

# Runs first: on a new database, as in CI, this is the very first request the service gets.
@case
def a_refused_first_request_leaves_a_new_database_usable():
    assert call("read", "z" * 22, "0" * 64)[0] == 400
    r = room(); status, body = call("read", r.id, r.guest_token)
    assert status == 200, body

@case
def reading_an_invitation_does_not_take_the_seat():
    r = room(); first = read(r, r.guest_token)
    assert first["role"] == "guest" and first["seated"] is False and first["revision"] == 0 and first["quote"] is None
    assert read(r, r.guest_token)["seated"] is False
    assert call("read", r.id, secrets.token_hex(32))[0] == 403 and call("read", r.id)[0] == 403

@case
def accept_locks_the_exact_revision_and_repeats_are_harmless():
    r = room(); q, (status, sent) = quote(r); assert status == 200 and sent["revision"] == 1
    seen = read(r, r.owner_token); assert seen["fresh"] and seen["revision"] == 1 and seen["quote"] == q and not seen["declined"]
    assert decide(r, "accept", q, 1) == (200, {"accepted": True, "revision": 1})
    assert decide(r, "accept", q, 1)[0] == 200, "a double click returns the same outcome"
    assert decide(r, "decline", q, 1)[0] == 409, "an accepted offer cannot be declined afterwards"
    assert quote(r)[1][0] == 409, "no new offer after acceptance"
    for token in (r.owner_token, r.guest_token):
        state = read(r, token); assert state["accepted"] and not state["declined"] and state["quote"] == q

@case
def decline_reaches_the_buyer_and_a_revised_offer_can_be_accepted():
    r = room(); q1, _ = quote(r)
    assert decide(r, "decline", q1, 1) == (200, {"declined": True, "revision": 1})
    assert decide(r, "decline", q1, 1)[0] == 200, "repeated decline is the same decline"
    assert decide(r, "accept", q1, 1)[0] == 409, "a declined offer cannot be accepted"
    state = read(r, r.guest_token); assert state["declined"] and not state["fresh"] and not state["accepted"] and state["revision"] == 1
    q2, (status, sent) = quote(r); assert status == 200 and sent["revision"] == 2, "the buyer may revise right after a decline"
    state = read(r, r.owner_token); assert state["fresh"] and not state["declined"] and state["revision"] == 2
    assert decide(r, "accept", q1, 1)[0] == 409 and decide(r, "accept", q1, 2)[0] == 409 and decide(r, "accept", q2, 1)[0] == 409, "stale tab"
    assert decide(r, "accept", q2, 2)[0] == 200 and read(r, r.guest_token)["accepted"]

@case
def an_open_offer_cannot_be_replaced_until_decided_or_expired():
    r = room(); q1, _ = quote(r); assert quote(r)[1][0] == 409
    expire(r); state = read(r, r.owner_token); assert not state["fresh"] and not state["accepted"]
    assert decide(r, "accept", q1, 1)[0] == 409 and decide(r, "decline", q1, 1)[0] == 409, "expired offers take no decision"
    q2, (status, sent) = quote(r); assert status == 200 and sent["revision"] == 2
    assert decide(r, "accept", q1, 1)[0] == 409, "the expired offer stays unusable from a stale tab"
    assert decide(r, "accept", q2, 2)[0] == 200

@case
def roles_and_wallets_are_enforced():
    r = room(); stranger = Wallet(); q, _ = quote(r)
    assert decide(r, "accept", q, 1, token=r.guest_token)[0] == 403, "the guest link cannot accept"
    assert decide(r, "decline", q, 1, token=r.guest_token)[0] == 403, "the guest link cannot decline"
    assert decide(r, "accept", q, 1, wallet=stranger)[0] == 403 and decide(r, "accept", q, 1, wallet=r.guest)[0] == 403, "only the creator wallet decides"
    assert not read(r, r.owner_token)["accepted"]
    forged = dict(r.owner.proof(r.id, "decline", q)); assert call("accept", r.id, r.owner_token, quote=q, revision=1, **forged)[0] == 403, "a decline signature is not an acceptance"
    assert quote(r, token=r.owner_token)[1][0] == 403, "the owner link cannot quote"
    assert decide(r, "decline", q, 1)[0] == 200
    assert quote(r, wallet=stranger)[1][0] == 403, "the seat stays with the first trader wallet"
    assert quote(r, wallet=r.owner)[1][0] == 403, "the creator cannot trade with themself"
    other = room(); assert quote(other, wallet=other.owner)[1][0] == 403
    stale = dict(r.guest.proof(r.id, "quote", "x")); stale["timestamp"] = str(int(time.time()) - 600)
    assert call("quote", r.id, r.guest_token, quote=blob(), **stale)[0] == 403

@case
def public_quantities_are_checked_exactly():
    def listed(qty):
        r = secrets.token_hex(16); o, g, terms, key, w = secrets.token_hex(32), secrets.token_hex(32), blob(), secrets.token_urlsafe(32), Wallet()
        return call("create", r, owner=sha(o), guest=sha(g), terms=terms, public=True, side="Sell", qty=qty, roomKey=key,
                    **w.proof(r, "create", terms + sha(o) + sha(g) + "|public|Sell|" + qty + "|" + key))[0]
    assert listed("1000") == 200 and listed("0.000001") == 200
    assert listed("0") == 400 and listed("0.000000") == 400 and listed("0.0000001") == 400 and listed("1,000") == 400 and listed("1e3") == 400

def offered():
    r = type("Offer", (), {})(); r.id = secrets.token_hex(16); r.owner_token = secrets.token_hex(32); r.owner = Wallet(); r.key = secrets.token_urlsafe(32)
    g, terms = secrets.token_hex(32), blob()
    assert call("create", r.id, owner=sha(r.owner_token), guest=sha(g), terms=terms, public=True, side="Sell", qty="1000", roomKey=r.key,
                **r.owner.proof(r.id, "create", terms + sha(r.owner_token) + sha(g) + "|public|Sell|1000|" + r.key))[0] == 200
    return r
def claim(r, wallet, token): return call("claim", r.id, token, **wallet.proof(r.id, "claim", sha(token)))
listed = lambda r: any(o["room"] == r.id for o in call("offers", "0" * 32)[1]["offers"])
def idle(r, minutes=11):
    with psycopg.connect(os.environ["DATABASE_URL"]) as db: db.execute("UPDATE opal_offers SET claimed_at=now()-make_interval(mins => %s) WHERE room=%s", (minutes, r.id))

@case
def a_taken_offer_leaves_the_board_and_keeps_its_one_trader():
    r = offered(); assert listed(r)
    first, first_token, second, second_token = Wallet(), secrets.token_hex(32), Wallet(), secrets.token_hex(32)
    assert claim(r, r.owner, secrets.token_hex(32))[0] == 403, "the creator cannot take its own offer"
    assert claim(r, first, first_token) == (200, {"key": r.key}) and not listed(r)
    assert claim(r, first, first_token) == (200, {"key": r.key}), "the first claimant gets the key again"
    assert claim(r, second, second_token)[0] == 409, "a taken offer stays with its trader"
    idle(r, 9); assert not listed(r) and claim(r, second, second_token)[0] == 409, "and for ten minutes nobody else gets it"

@case
def an_offer_whose_taker_walked_away_goes_back_on_the_board():
    r = offered(); gone, gone_token, next_, next_token = Wallet(), secrets.token_hex(32), Wallet(), secrets.token_hex(32)
    assert claim(r, gone, gone_token)[0] == 200
    q = blob(); assert call("quote", r.id, gone_token, quote=q, **gone.proof(r.id, "quote", q))[0] == 200
    idle(r); assert not listed(r) and claim(r, next_, next_token)[0] == 409, "an offer that waits for the seller's decision keeps its trader"
    expire(r); idle(r); assert listed(r), "ten minutes without an open offer from the taker: listed again"
    assert claim(r, next_, next_token) == (200, {"key": r.key}) and not listed(r)
    assert call("read", r.id, gone_token)[0] == 403, "the trader who left has no seat any more"
    seen = read(r, r.owner_token); assert seen["quote"] is None and seen["revision"] == 2 and seen["seated"], "the old offer went with its trader"
    assert decide(r, "accept", q, 1)[0] == 409, "and can no longer be accepted"
    q2 = blob(); assert call("quote", r.id, next_token, quote=q2, **next_.proof(r.id, "quote", q2)) == (200, {"quoted": True, "revision": 3})
    assert decide(r, "accept", q2, 3)[0] == 200
    idle(r); assert not listed(r) and claim(r, Wallet(), secrets.token_hex(32))[0] == 409, "an agreed swap is never given to someone else"

@case
def a_cancelled_swap_takes_no_more_parts_from_either_side():
    r = room(); q, _ = quote(r)
    assert call("swap_publish", r.id, r.owner_token, phase="cancel", payload=blob())[0] == 409, "there is no swap before acceptance"
    assert decide(r, "accept", q, 1)[0] == 200
    assert call("swap_publish", r.id, r.owner_token, phase="leg", payload=blob())[0] == 200
    assert call("read", r.id, r.guest_token)[1]["cancelled"] is False
    mark = blob(); assert call("swap_publish", r.id, r.guest_token, phase="cancel", payload=mark)[0] == 200
    for token in (r.owner_token, r.guest_token):
        for phase in ("leg", "signature"):
            status, body = call("swap_publish", r.id, token, phase=phase, payload=blob())
            assert status == 409 and body["error"].startswith("This swap was cancelled."), (phase, status, body)
        parts = {(p["role"], p["phase"], p["payload"] == mark) for p in call("swap_read", r.id, token)[1]["parts"]}
        assert parts == {("owner", "leg", False), ("guest", "cancel", True)}, "both sides read the cancellation"
        assert call("read", r.id, token)[1]["cancelled"] is True, "also before they connect a wallet"
    assert call("swap_publish", r.id, r.guest_token, phase="cancel", payload=mark)[0] == 200, "a retry is harmless"
    assert call("swap_publish", r.id, r.owner_token, phase="cancel", payload=blob())[0] == 200, "the other side can cancel as well"

def set_pause(on):
    with psycopg.connect(os.environ["DATABASE_URL"]) as db:
        db.execute("""INSERT INTO opal_service_flags(name,enabled,note) VALUES('pause',%s,'rooms_api_test')
            ON CONFLICT (name) DO UPDATE SET enabled=excluded.enabled, note=excluded.note, updated=now()""", (on,))
def until(check, seconds=20):
    end = time.time() + seconds  # the service caches the flag for a few seconds
    while not check():
        assert time.time() < end, "the service did not pick up the pause flag"
        time.sleep(0.5)

@case
def the_kill_switch_stops_new_trading_but_rooms_stay_readable():
    accepted = room(); q, _ = quote(accepted); assert decide(accepted, "accept", q, 1)[0] == 200
    leaving = room(); q3, _ = quote(leaving); assert decide(leaving, "accept", q3, 1)[0] == 200
    pending = room(); q2, _ = quote(pending)
    asking = room()
    try:
        set_pause(True)
        until(lambda: call("offers", "0" * 32)[1].get("paused") is True)
        probe = secrets.token_hex(16); o, g, terms = secrets.token_hex(32), secrets.token_hex(32), blob()
        status, body = call("create", probe, owner=sha(o), guest=sha(g), terms=terms, **Wallet().proof(probe, "create", terms + sha(o) + sha(g)))
        assert status == 503 and "paused" in body["error"], "no new rooms"
        assert quote(asking)[1][0] == 503, "no new quotes"
        assert decide(pending, "accept", q2, 1)[0] == 503 and not read(pending, pending.owner_token)["accepted"], "no new acceptances"
        assert decide(accepted, "accept", q, 1)[0] == 200, "a decision that already stands is still reported"
        part = blob()
        assert call("swap_publish", accepted.id, accepted.guest_token, phase="signature", payload=part)[0] == 503, "no new swap signatures"
        assert call("swap_publish", accepted.id, accepted.guest_token, phase="leg", payload=part)[0] == 503, "no new payments"
        status, parts = call("swap_read", accepted.id, accepted.owner_token); assert status == 200 and parts["parts"] == []
        state = read(accepted, accepted.guest_token); assert state["accepted"] and state["paused"] is True, "rooms stay readable"
        assert decide(pending, "decline", q2, 1)[0] == 200, "a seller can still decline"
        assert call("swap_publish", leaving.id, leaving.owner_token, phase="cancel", payload=blob())[0] == 200, "a wallet can still cancel and take its deposit back"
    finally:
        set_pause(False)
    until(lambda: call("offers", "0" * 32)[1].get("paused") is None)
    assert read(accepted, accepted.owner_token)["paused"] is False
    assert call("swap_publish", accepted.id, accepted.guest_token, phase="leg", payload=blob())[0] == 200, "swap parts are stored again"
    room()

print(len(done), "room API tests passed")
