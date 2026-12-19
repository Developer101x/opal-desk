"""Network selection, the mainnet lock and the early-access list.

Run with `python3 -I api/_network_test.py` or collect with pytest. No network, no database.
Every test restores the environment it changes.
"""
import contextlib
import hashlib
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _network as n  # noqa: E402
import rooms  # noqa: E402
import rpc  # noqa: E402
from cryptography.hazmat.primitives import serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: E402

SETTINGS = ("OPAL_NETWORK", "OPAL_MAINNET_RELEASE", "OPAL_EARLY_ACCESS_WALLETS")
SAMPLE = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi"  # an arbitrary valid address, nobody's wallet


@contextlib.contextmanager
def env(**values):
    """The deployment settings for one check. Whatever was set before comes back afterwards."""
    before = {k: os.environ.get(k) for k in SETTINGS}
    for k in SETTINGS:
        os.environ.pop(k, None)
    os.environ.update(values)
    try:
        yield
    finally:
        for k, v in before.items():
            os.environ.pop(k, None)
            if v is not None:
                os.environ[k] = v


@contextlib.contextmanager
def release_flag(value):
    """Pretends the code flag has this value, in memory only. The file is never changed."""
    real = n.MAINNET_RELEASE_APPROVED
    n.MAINNET_RELEASE_APPROVED = value
    try:
        yield
    finally:
        n.MAINNET_RELEASE_APPROVED = real


def locked(**values):
    with env(**values):
        try:
            n.active_network()
        except n.NetworkLocked:
            return True
    return False


def test_devnet_is_the_default():
    with env():
        net = n.active_network()
    assert net["name"] == "devnet"
    assert net["genesis"] == "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"
    assert net["quote_domain"] == "Opal Desk | Devnet quote only | No transfer"
    assert net["early_access_wallets"] == frozenset(), "Devnet is open to every wallet"


def test_the_committed_code_flag_is_off():
    assert n.MAINNET_RELEASE_APPROVED is False


def test_mainnet_and_unknown_networks_are_locked():
    assert locked(OPAL_NETWORK="testnet")
    assert locked(OPAL_NETWORK="")
    with release_flag(False):
        assert locked(OPAL_NETWORK="mainnet")
        # The deployment setting alone is not enough.
        assert locked(OPAL_NETWORK="mainnet", OPAL_MAINNET_RELEASE="approved-real-funds",
                      OPAL_EARLY_ACCESS_WALLETS=SAMPLE)


def test_mainnet_needs_both_locks_and_an_early_access_list():
    with release_flag(True):
        # The code flag alone is not enough either.
        assert locked(OPAL_NETWORK="mainnet", OPAL_EARLY_ACCESS_WALLETS=SAMPLE)
        assert locked(OPAL_NETWORK="mainnet", OPAL_MAINNET_RELEASE="yes", OPAL_EARLY_ACCESS_WALLETS=SAMPLE)
        # Both locks open but no list: still locked.
        assert locked(OPAL_NETWORK="mainnet", OPAL_MAINNET_RELEASE="approved-real-funds")
        assert locked(OPAL_NETWORK="mainnet", OPAL_MAINNET_RELEASE="approved-real-funds",
                      OPAL_EARLY_ACCESS_WALLETS=" , ")
        with env(OPAL_NETWORK="mainnet", OPAL_MAINNET_RELEASE="approved-real-funds",
                 OPAL_EARLY_ACCESS_WALLETS=SAMPLE):
            net = n.active_network()
        assert net["name"] == "mainnet" and net["early_access_wallets"] == frozenset({SAMPLE})
        # Reading the setting never writes it into the shared table.
        assert n.NETWORKS["mainnet"]["early_access_wallets"] is None


def test_the_networks_share_no_signed_message_prefix_or_endpoint():
    d, m = n.NETWORKS["devnet"], n.NETWORKS["mainnet"]
    for key in ("genesis", "helius", "key_env", "relay_domain", "relay_grant", "quote_domain"):
        assert d[key] != m[key], key
    assert not m["integration_wallets"], "no room-less relay access on mainnet"


def test_rpc_allowlist():
    assert rpc.checked(b'{"jsonrpc":"2.0","id":1,"method":"getGenesisHash"}')
    assert rpc.checked(b'{"jsonrpc":"2.0","id":1,"method":"sendTransaction","params":["AA==",{"encoding":"base64"}]}')
    for body in (b'{"jsonrpc":"2.0","id":1,"method":"getProgramAccounts","params":[]}',
                 b'[{"jsonrpc":"2.0","id":1,"method":"getGenesisHash"}]',
                 b'{"jsonrpc":"2.0","id":1,"method":"requestAirdrop","params":[]}', b'not json'):
        assert rpc.checked(body) is None, body


def test_early_access_list_comes_from_the_deployment():
    assert n.NETWORKS["mainnet"]["early_access_wallets"] is None
    assert not n.NETWORKS["devnet"]["early_access_wallets"]
    for value, expected in (("", None), ("  ", None), (" , ", None), (SAMPLE, {SAMPLE}),
                            (SAMPLE + " , " + SAMPLE, {SAMPLE}), ("open", set())):
        with env(OPAL_EARLY_ACCESS_WALLETS=value):
            try:
                got = n.early_access_from_env()
                assert expected is not None and got == frozenset(expected), value
            except n.NetworkLocked:
                assert expected is None, value
    assert len(rooms.base58_hex(SAMPLE)) == 64


def test_early_access_is_enforced_after_the_signature_check():
    key = Ed25519PrivateKey.generate()
    wallet = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw).hex()
    stamp = str(int(time.time()))
    data = {"id": "a" * 32, "action": "quote", "wallet": wallet, "timestamp": stamp}
    mainnet = n.NETWORKS["mainnet"]
    message = "\n".join([mainnet["quote_domain"], "h", data["id"], "quote", wallet, stamp,
                         hashlib.sha256(b"p").hexdigest()])
    data["signature"] = key.sign(message.encode()).hex()
    real = rooms.active_network
    try:
        # The bare table entry (list not read yet) admits nobody, and neither does someone else's list.
        for listed in (mainnet, dict(mainnet, early_access_wallets=frozenset({SAMPLE}))):
            rooms.active_network = lambda listed=listed: listed
            try:
                rooms.verified_wallet(data, "h", "p")
                raise AssertionError("a wallet outside early access was accepted")
            except rooms.Problem as exc:
                assert exc.status == 403 and "early access" in str(exc)
        rooms.active_network = lambda: dict(mainnet, early_access_wallets=frozenset())
        assert rooms.verified_wallet(data, "h", "p") == wallet
    finally:
        rooms.active_network = real


if __name__ == "__main__":
    for name, test in sorted(globals().items()):
        if name.startswith("test_"):
            test()
            print("ok", name)
