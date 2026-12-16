"""Run with: python3 -I api/_network_test.py"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _network as n

def env(**values):
    for k in ("OPAL_NETWORK", "OPAL_MAINNET_RELEASE"):
        os.environ.pop(k, None)
    os.environ.update(values)

env()
assert n.active_network()["genesis"] == "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"
assert n.active_network()["quote_domain"] == "Opal Desk | Devnet quote only | No transfer"
locked = [{"OPAL_NETWORK": "mainnet"}, {"OPAL_NETWORK": "testnet"}]
if not n.MAINNET_RELEASE_APPROVED:
    locked.append({"OPAL_NETWORK": "mainnet", "OPAL_MAINNET_RELEASE": "approved-real-funds"})
else:  # Team test build: mainnet runs only with the deployment's release setting.
    env(OPAL_NETWORK="mainnet", OPAL_MAINNET_RELEASE="approved-real-funds")
    assert n.active_network()["name"] == "mainnet"
for values in locked:
    env(**values)
    try:
        n.active_network()
        raise SystemExit("expected a locked network for %r" % values)
    except n.NetworkLocked:
        pass
assert not n.NETWORKS["mainnet"]["integration_wallets"]
d, m = n.NETWORKS["devnet"], n.NETWORKS["mainnet"]
for key in ("genesis", "helius", "key_env", "relay_domain", "relay_grant", "quote_domain"):
    assert d[key] != m[key], key
print("network config ok")

import rpc
assert rpc.checked(b'{"jsonrpc":"2.0","id":1,"method":"getGenesisHash"}')
assert rpc.checked(b'{"jsonrpc":"2.0","id":1,"method":"sendTransaction","params":["AA==",{"encoding":"base64"}]}')
for body in (b'{"jsonrpc":"2.0","id":1,"method":"getProgramAccounts","params":[]}',
             b'[{"jsonrpc":"2.0","id":1,"method":"getGenesisHash"}]',
             b'{"jsonrpc":"2.0","id":1,"method":"requestAirdrop","params":[]}', b'not json'):
    assert rpc.checked(body) is None, body
print("rpc allowlist ok")

# The early-access list comes from the deployment, not from the repository.
assert n.NETWORKS["mainnet"]["early_access_wallets"] is None
assert not n.NETWORKS["devnet"]["early_access_wallets"]
SAMPLE = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi"  # an arbitrary valid address, nobody's wallet
for value, expected in (("", None), ("  ", None), (" , ", None), (SAMPLE, {SAMPLE}),
                        (SAMPLE + " , " + SAMPLE, {SAMPLE}), ("open", set())):
    os.environ["OPAL_EARLY_ACCESS_WALLETS"] = value
    try:
        got = n.early_access_from_env()
        assert expected is not None and got == frozenset(expected), value
    except n.NetworkLocked:
        assert expected is None, value
os.environ.pop("OPAL_EARLY_ACCESS_WALLETS")
import rooms
assert len(rooms.base58_hex(SAMPLE)) == 64
print("early access ok")

# Early access is enforced after the signature check, with mainnet's config patched in.
import hashlib, time
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization
key = Ed25519PrivateKey.generate()
wallet = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw).hex()
stamp = str(int(time.time()))
data = {"id": "a" * 32, "action": "quote", "wallet": wallet, "timestamp": stamp}
real = rooms.active_network
try:
    # The bare table entry (list not read yet) admits nobody.
    rooms.active_network = lambda: n.NETWORKS["mainnet"]
    message = "\n".join([n.NETWORKS["mainnet"]["quote_domain"], "h", data["id"], "quote", wallet, stamp, hashlib.sha256(b"p").hexdigest()])
    data["signature"] = key.sign(message.encode()).hex()
    try:
        rooms.verified_wallet(data, "h", "p")
        raise SystemExit("a wallet outside early access was accepted")
    except rooms.Problem as exc:
        assert exc.status == 403 and "early access" in str(exc)
    rooms.active_network = lambda: dict(n.NETWORKS["mainnet"], early_access_wallets=frozenset())
    assert rooms.verified_wallet(data, "h", "p") == wallet
finally:
    rooms.active_network = real
print("early access enforced")
