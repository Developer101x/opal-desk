"""Wallet keys as the service accepts them.

The leading underscore keeps this helper from being routed as its own function.

Ed25519 has eight points of small order. Used as a public key, one of them makes a fixed signature
verify for every message, so "this wallet signed" would hold for a wallet nobody holds. They are
refused before any signature is checked. The list is the seven encodings of those points with the
sign bit cleared, two of them non-canonical (y = p and y = p + 1). api/_keys_test.py derives the
same list from the curve equation.
"""
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

SMALL_ORDER = frozenset(bytes.fromhex(text) for text in (
    "0000000000000000000000000000000000000000000000000000000000000000",  # y = 0, order 4
    "0100000000000000000000000000000000000000000000000000000000000000",  # y = 1, the neutral point
    "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05",  # order 8
    "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a",  # order 8
    "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",  # y = p - 1, order 2
    "edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",  # y = p, reads as 0
    "eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",  # y = p + 1, reads as 1
))


def small_order(raw):
    """True for a 32-byte key that encodes a point of small order, with either sign bit."""
    return len(raw) == 32 and raw[:31] + bytes([raw[31] & 0x7F]) in SMALL_ORDER


def wallet_key(raw):
    """The public key for 32 raw bytes. Raises ValueError for a key no wallet can hold."""
    if len(raw) != 32 or small_order(raw):
        raise ValueError("Not a wallet key")
    return Ed25519PublicKey.from_public_bytes(raw)
