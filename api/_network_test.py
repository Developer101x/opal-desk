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
for values in ({"OPAL_NETWORK": "mainnet"},
               {"OPAL_NETWORK": "mainnet", "OPAL_MAINNET_RELEASE": "approved-real-funds"},
               {"OPAL_NETWORK": "testnet"}):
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
