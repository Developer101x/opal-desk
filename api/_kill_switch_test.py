"""Kill switch in api/rooms.py, against an in-memory stand-in for the database. No network, no PostgreSQL.

Run with `python3 -I api/_kill_switch_test.py` or collect with pytest.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rooms  # noqa: E402


class Result:
    def __init__(self, rows):
        self.rows = rows

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return self.rows


class FakeDb:
    """Answers the few queries the paths under test make. Records every statement."""

    def __init__(self, pause=False, room=None):
        self.pause = pause
        self.room = room
        self.sql = []

    def execute(self, sql, params=None):
        self.sql.append(sql)
        if "opal_service_flags" in sql:
            return Result([{"enabled": self.pause}] if self.pause is not None else [])
        if "FROM opal_rooms" in sql and "FOR UPDATE" in sql:
            return Result([self.room] if self.room else [])
        if "FROM opal_signers" in sql:
            return Result([])  # A room from before wallet signatures: no signer row.
        if "FROM opal_offers" in sql:
            return Result([{"room": "a" * 32, "side": "Sell", "qty": "1", "coin": "tech"}])
        return Result([])

    def writes(self):
        return [s for s in self.sql if s.lstrip().startswith(("INSERT", "UPDATE", "DELETE"))]


def fresh_cache():
    rooms._flags.update(at=None, paused=False)
    os.environ.pop("OPAL_PAUSE", None)


def room_row(**changes):
    row = {"owner_hash": "o" * 64, "guest_hash": "g" * 64, "quote": "Q" * 40, "revision": 1, "declined": None,
           "accepted": False, "fresh": True, "deadline": None, "now": None, "expires": None, "terms": "T" * 40}
    row.update(changes)
    return row


def call(db, action, token="a", **extra):
    return rooms.run(db, dict({"id": "a" * 32, "action": action}, **extra), "Bearer " + token * 64, "h")


def expect_paused(fn):
    try:
        fn()
    except rooms.Problem as exc:
        assert exc.status == 503 and "paused" in str(exc), exc
        return
    raise AssertionError("expected the paused refusal")


def test_flag_row_pauses_and_env_overrides():
    fresh_cache()
    assert rooms.paused(FakeDb(pause=None)) is False, "no row means not paused"
    fresh_cache()
    assert rooms.paused(FakeDb(pause=True)) is True
    fresh_cache()
    os.environ["OPAL_PAUSE"] = "1"
    try:
        db = FakeDb(pause=False)
        assert rooms.paused(db) is True and not db.sql, "the env override needs no database read"
    finally:
        fresh_cache()


def test_flag_is_cached_for_a_short_time():
    fresh_cache()
    assert rooms.paused(FakeDb(pause=True)) is True
    db = FakeDb(pause=False)
    assert rooms.paused(db) is True and not db.sql, "within the TTL the cached value stands"
    rooms._flags["at"] -= rooms.FLAG_TTL + 1
    assert rooms.paused(db) is False and db.sql, "after the TTL the flag is read again"
    fresh_cache()


def test_paused_service_opens_no_room_and_lists_no_offer():
    fresh_cache()
    db = FakeDb(pause=True)
    expect_paused(lambda: call(db, "create"))
    expect_paused(lambda: call(db, "claim"))
    assert not db.writes()
    assert call(db, "offers") == {"offers": [], "paused": True}
    fresh_cache()
    assert call(FakeDb(pause=False), "offers")["offers"], "offers list again once unpaused"


def test_paused_service_takes_no_quote_or_acceptance_but_still_declines():
    fresh_cache()
    db = FakeDb(pause=True, room=room_row(owner_hash=rooms.hashlib.sha256(("a" * 64).encode()).hexdigest(),
                                          guest_hash=rooms.hashlib.sha256(("b" * 64).encode()).hexdigest(),
                                          fresh=False))
    expect_paused(lambda: call(db, "quote", token="b", quote="N" * 40))
    db.room["fresh"] = True
    expect_paused(lambda: call(db, "accept", quote="Q" * 40, revision=1))
    assert not db.writes()
    assert call(db, "decline", quote="Q" * 40, revision=1) == {"declined": True, "revision": 1}
    db.room.update(accepted=True)
    assert call(db, "accept", quote="Q" * 40, revision=1) == {"accepted": True, "revision": 1}, \
        "a repeated accept returns the decision that already stands"


def test_paused_service_stores_no_swap_part_but_reads_them():
    fresh_cache()
    db = FakeDb(pause=True, room=room_row(owner_hash=rooms.hashlib.sha256(("a" * 64).encode()).hexdigest(),
                                          accepted=True))
    real = db.execute

    def with_signers(sql, params=None):
        if "FROM opal_signers" in sql:
            db.sql.append(sql)
            return Result([{"creator": "c" * 64, "trader": "t" * 64}])
        return real(sql, params)
    db.execute = with_signers
    for phase in ("leg", "signature", "signature/1"):
        expect_paused(lambda: call(db, "swap_publish", phase=phase, payload="P" * 40))
    assert not [s for s in db.sql if "INSERT INTO opal_swap_parts" in s]
    assert call(db, "swap_read")["owner"] == "c" * 64
    fresh_cache()


if __name__ == "__main__":
    for test in [v for k, v in sorted(globals().items()) if k.startswith("test_")]:
        test()
        print("ok", test.__name__)
