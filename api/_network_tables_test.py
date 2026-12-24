"""The network tables in api/_network.py, settlement/network.mjs and public/room.js agree.

Run with `python3 -I api/_network_tables_test.py` or collect with pytest. Reads the files as text only.
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import _network as n  # noqa: E402

ROOT = os.path.dirname(HERE)


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        return f.read()


def mjs_block(name):
    """The text of one network entry in settlement/network.mjs."""
    text = read("settlement/network.mjs")
    match = re.search(r"\n  %s: Object\.freeze\(\{(.*?)\n  \}\)," % name, text, re.S)
    assert match, name
    return match.group(1)


def mjs_string(block, key):
    match = re.search(r"\n\s+%s: '([^']*)'," % key, block)
    return match.group(1) if match else None


def mjs_lamports(block):
    match = re.search(r"\n\s+maxLamports: ([0-9_]+)n,", block)
    return int(match.group(1).replace("_", "")) if match else None


def test_signed_message_prefixes_and_genesis_match():
    pairs = {"genesis": "genesis", "relay_domain": "relayDomain", "relay_grant": "relayGrant",
             "quote_domain": "quoteDomain"}
    for name in ("devnet", "mainnet"):
        block = mjs_block(name)
        for py_key, js_key in pairs.items():
            assert n.NETWORKS[name][py_key] == mjs_string(block, js_key), (name, py_key)


def test_trade_size_cap_matches_on_every_side():
    assert n.NETWORKS["devnet"]["max_lamports"] is None
    assert n.NETWORKS["mainnet"]["max_lamports"] == 10_000_000
    for name in ("devnet", "mainnet"):
        assert mjs_lamports(mjs_block(name)) == n.NETWORKS[name]["max_lamports"], name
    room = read("public/room.js")
    page = dict(re.findall(r"\{name:'(devnet|mainnet)',[^}]*maxLamports:(null|[0-9]+n)\}", room))
    assert page == {"mainnet": "%dn" % n.NETWORKS["mainnet"]["max_lamports"], "devnet": "null"}, page


def test_coins_match_the_page():
    # A public offer may name a coin only where the page has a mint for it on that network.
    room = read("public/room.js")
    coins = re.findall(r"\{id:'([a-z0-9-]+)',(legacy:true,)?[^}]*devnet:('[^']+'|null),(?:faucet:'[^']+',)?mainnet:('[^']+'|null)\}", room)
    assert len(coins) == 5, coins
    listed = [(coin, devnet, mainnet.strip("'")) for coin, legacy, devnet, mainnet in coins if not legacy]
    assert n.NETWORKS["devnet"]["coins"] == {coin for coin, devnet, _ in listed if devnet != "null"}
    assert n.NETWORKS["mainnet"]["coins"] == {coin for coin, _, mainnet in listed if mainnet != "null"}
    # Each test token that can be offered has a faucet of its own. A shared one would mint the wrong token.
    faucets = re.findall(r"devnet:'[^']+',faucet:'([^']+)'", room)
    assert len(faucets) == len(set(faucets)) == len(n.NETWORKS["devnet"]["coins"]), faucets
    # The reference price reads the same real mints the page names.
    sys.path.insert(0, HERE)
    import rooms
    assert rooms.REFERENCE_MINTS == {coin: mainnet for coin, _, mainnet in listed if mainnet != "null"}


def test_the_rpc_forwarder_is_open_only_where_the_page_uses_it():
    page = dict(re.findall(r"\{name:'(devnet|mainnet)',[^}]*rpc:'([^']+)'", read("public/room.js")))
    for name in ("devnet", "mainnet"):
        used = page[name] == "/api/rpc"
        assert (mjs_string(mjs_block(name), "rpcUrl") == "/api/rpc") is used, name
        assert n.NETWORKS[name]["rpc_forwarder"] is used, name


def test_release_flags_are_in_step():
    js = "true" if n.MAINNET_RELEASE_APPROVED else "false"
    assert "export const MAINNET_RELEASE_APPROVED = %s;" % js in read("settlement/network.mjs")


if __name__ == "__main__":
    for test in [v for k, v in sorted(globals().items()) if k.startswith("test_")]:
        test()
        print("ok", test.__name__)
