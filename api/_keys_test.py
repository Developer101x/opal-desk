"""Small-order keys in api/_keys.py, checked against the curve itself.

Run with `python3 -I api/_keys_test.py` or collect with pytest.
"""
import os
import sys

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _keys  # noqa: E402
from _testkit import run_all  # noqa: E402

# Ed25519: -x^2 + y^2 = 1 + d x^2 y^2 over the field of P elements.
P = 2**255 - 19
D = -121665 * pow(121666, -1, P) % P
ROOT_OF_MINUS_ONE = pow(2, (P - 1) // 4, P)
NEUTRAL = (0, 1)


def add(a, b):
    (x1, y1), (x2, y2) = a, b
    k = D * x1 * x2 * y1 * y2
    return ((x1 * y2 + x2 * y1) * pow(1 + k, -1, P) % P, (y1 * y2 + x1 * x2) * pow(1 - k, -1, P) % P)


def times_eight(point):
    for _ in range(3):
        point = add(point, point)
    return point


def decode(raw):
    """The point for 32 key bytes as a lenient verifier reads them, or None off the curve."""
    number = int.from_bytes(raw, "little")
    y, sign = (number & (2**255 - 1)) % P, number >> 255
    xx = (y * y - 1) * pow(D * y * y + 1, -1, P) % P
    x = pow(xx, (P + 3) // 8, P)
    if (x * x - xx) % P:
        x = x * ROOT_OF_MINUS_ONE % P
    if (x * x - xx) % P:
        return None
    return (P - x if x % 2 != sign else x) % P, y


def test_the_list_is_every_small_order_encoding():
    # The eight points of small order have five different y values. Derive them from the curve:
    # y = 1 and y = -1 (orders 1 and 2), y = 0 (order 4) and the two y of order 8.
    ys = {0, 1, P - 1}
    # A point (x, y) has order 8 when doubling it gives (+-sqrt(-1), 0), so its doubled y is 0:
    # y^2 + x^2 = 0 with -x^2 + y^2 = 1 + d x^2 y^2 gives d y^4 + 2 y^2 - 1 = 0.
    root = pow((1 + D) % P, (P + 3) // 8, P)
    if (root * root - (1 + D)) % P:
        root = root * ROOT_OF_MINUS_ONE % P
    assert (root * root - (1 + D)) % P == 0
    for sign in (1, -1):
        yy = (-1 + sign * root) * pow(D, -1, P) % P
        y = pow(yy, (P + 3) // 8, P)
        if (y * y - yy) % P:
            y = y * ROOT_OF_MINUS_ONE % P
        if (y * y - yy) % P == 0:
            ys |= {y, P - y}
    assert len(ys) == 5
    # Every 255-bit number that reads as one of these y values, canonical or not.
    encodings = {(y + extra).to_bytes(32, "little") for y in ys for extra in (0, P) if y + extra < 2**255}
    assert encodings == _keys.SMALL_ORDER
    for raw in encodings:
        for top in (0, 0x80):
            key = raw[:31] + bytes([raw[31] | top])
            assert _keys.small_order(key)
            point = decode(key)
            assert point is not None and times_eight(point) == NEUTRAL


def test_real_keys_are_not_of_small_order():
    for _ in range(200):
        raw = Ed25519PrivateKey.generate().public_key().public_bytes(
            serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        assert not _keys.small_order(raw)
        assert times_eight(decode(raw)) != NEUTRAL
        assert isinstance(_keys.wallet_key(raw), Ed25519PublicKey)
    # Flipping the sign bit of a real key gives another real point, not a refused one.
    assert not _keys.small_order(raw[:31] + bytes([raw[31] ^ 0x80]))


def test_small_order_and_misshapen_keys_are_refused():
    for raw in list(_keys.SMALL_ORDER) + [b"", b"\x01", b"\x01" * 31, b"\x01" * 33]:
        for top in ((0, 0x80) if len(raw) == 32 else (0,)):
            key = raw[:31] + bytes([raw[31] | top]) if len(raw) == 32 else raw
            try:
                _keys.wallet_key(key)
            except ValueError:
                continue
            raise AssertionError("accepted " + key.hex())


def test_why_they_are_refused():
    # Without the refusal, the neutral point verifies one fixed signature for every message.
    neutral = bytes.fromhex("01" + "00" * 31)
    key = Ed25519PublicKey.from_public_bytes(neutral)
    try:
        for message in (b"one", b"another"):
            key.verify(neutral + bytes(32), message)
    except InvalidSignature:
        return  # A library that refuses these itself. The list stays as a second check.


if __name__ == "__main__":
    run_all(dict(globals()))
