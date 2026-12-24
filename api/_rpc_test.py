"""The keyed JSON-RPC forwarder in api/rpc.py: the method allowlist, size and origin checks, and
that neither the provider key nor an upstream error text reaches the browser.

The forwarder is for mainnet, which is locked, so the tests hand it the mainnet table themselves.
No network: urllib's opener is replaced by a stand-in. api/_network_test.py holds the short
allowlist smoke check. Run with `python3 -I api/_rpc_test.py` or collect with pytest.
"""
import http.client
import json
import os
import sys
import urllib.error
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _network as n  # noqa: E402
import rpc  # noqa: E402
from _testkit import Upstream, drive, environ, patched, refuses_redirects, run_all  # noqa: E402

KEY = "rpc-test-key-not-a-secret"  # A marker, not a real key. No reply may ever contain it.
HOST = "desk.example"
ALLOWED = {"getGenesisHash", "getLatestBlockhash", "getBlockHeight", "getSlot", "isBlockhashValid",
           "getAccountInfo", "getMultipleAccounts", "getBalance", "getTokenAccountsByOwner",
           "getMinimumBalanceForRentExemption", "getSignatureStatuses", "simulateTransaction", "sendTransaction"}


def call(method="getSlot", **extra):
    return json.dumps(dict({"jsonrpc": "2.0", "id": 1, "method": method}, **extra)).encode()


def send(body, headers=None, upstream=None, env=None, content_length=True, net=n.NETWORKS["mainnet"]):
    """`net` None leaves the choice to the environment, as in a deployment."""
    upstream = upstream or Upstream(body=b'{"jsonrpc":"2.0","id":1,"result":5}')
    env = {"HELIUS_MAINNET_API_KEY": KEY} if env is None else env
    chosen = (lambda: net) if net else n.active_network
    with environ(**env), patched(rpc, build_opener=upstream.opener, active_network=chosen):
        reply = drive(rpc.handler, "/api/rpc", dict({"Host": HOST}, **(headers or {})), body, content_length)
    assert KEY.encode() not in reply.raw, "the provider key reached the client"
    assert reply.headers["content-type"] == "application/json" and reply.headers["cache-control"] == "no-store"
    return reply, upstream


def refused(status, body, **options):
    reply, upstream = send(body, **options)
    assert reply.status == status, (reply.status, body[:80])
    assert not upstream.requests, "a refused request was forwarded"
    return reply


# The allowlist

def test_the_allowlist_is_exactly_the_documented_methods():
    assert rpc.METHODS == ALLOWED, "the RPC allowlist changed: review every added method"
    assert isinstance(rpc.METHODS, frozenset), "the allowlist cannot be changed at run time"
    for method in sorted(ALLOWED):
        assert rpc.checked(call(method)) is not None, method
        assert rpc.checked(call(method, params=[])) is not None
        assert rpc.checked(call(method, params={})) is not None


def test_every_other_method_is_refused():
    others = [
        # Expensive scans and history
        "getProgramAccounts", "getLargestAccounts", "getTokenLargestAccounts", "getSupply", "getBlock", "getBlocks",
        "getBlocksWithLimit", "getTransaction", "getSignaturesForAddress", "getConfirmedBlock", "getBlockProduction",
        "getVoteAccounts", "getClusterNodes", "getLeaderSchedule", "getInflationReward", "getRecentPerformanceSamples",
        "getTokenAccountsByDelegate", "getTokenSupply", "getTokenAccountBalance", "getFeeForMessage", "getEpochInfo",
        "getHealth", "getVersion", "getIdentity", "getRecentPrioritizationFees", "getBlockTime", "getFirstAvailableBlock",
        # Faucet, subscriptions and the provider's own extensions
        "requestAirdrop", "accountSubscribe", "signatureSubscribe", "logsSubscribe", "getAsset", "getAssetsByOwner",
        "searchAssets", "getPriorityFeeEstimate", "getTransactionsForAddress", "getCompressedAccount",
        # Near misses of allowed names
        "", " ", "getbalance", "GetBalance", "GETBALANCE", "getBalance ", " getBalance", "getBalance\n", "getBalance\x00",
        "getBalance,getProgramAccounts", "getBalances", "getBalanc", "sendTransactions", "send_transaction",
        "sendTransaction;requestAirdrop", "getBalance​", "ｇetBalance", "__proto__", "constructor", "*"]
    for method in others:
        assert method not in ALLOWED
        assert rpc.checked(call(method)) is None, method
        refused(400, call(method))
    # No method, or one that is not text.
    for body in (b'{"jsonrpc":"2.0","id":1}', b'{"jsonrpc":"2.0","id":1,"method":null}',
                 b'{"jsonrpc":"2.0","id":1,"method":1}', b'{"jsonrpc":"2.0","id":1,"method":true}'):
        refused(400, body)


def test_a_method_that_is_a_list_or_object_is_refused():
    # Was a finding: an unhashable method raised TypeError in the set lookup. checked() now asks
    # for a string first, so these get the same 400 as every other bad request.
    for body in (b'{"jsonrpc":"2.0","id":1,"method":["getBalance"]}', b'{"jsonrpc":"2.0","id":1,"method":{}}'):
        assert rpc.checked(body) is None
        refused(400, body)

    for junk in (b"\xff\xfe\xfd", b'{"jsonrpc":"2.0","id":1,"method":"getSlot"', b"{'method':'getSlot'}",
                 b'{"jsonrpc":"2.0","id":1,"method":"getSlot",}', b"\x00"):
        assert rpc.checked(junk) is None, junk
        refused(400, junk)


def canonical(body):
    """What the forwarder sends for an accepted body: the checked object, serialised again."""
    return json.dumps(rpc.checked(body), separators=(",", ":")).encode()


def test_only_the_checked_request_is_forwarded():
    # Was a finding: the forwarder validated Python's reading of the body and then sent the original
    # bytes. A parser that keeps the first of two equal keys, or reads another encoding differently,
    # could have seen a different request. It now sends the checked object, serialised again.
    twice = b'{"jsonrpc":"2.0","id":1,"method":"requestAirdrop","params":["x",1],"method":"getSlot"}'
    assert rpc.checked(twice)["method"] == "getSlot"
    reply, upstream = send(twice)
    assert reply.status == 200
    sent = upstream.requests[0].data
    assert b"requestAirdrop" not in sent and json.loads(sent)["method"] == "getSlot"
    assert sent.count(b'"method"') == 1
    # A UTF-16 body is accepted by Python's parser. Upstream gets plain ASCII JSON.
    wide = call("getSlot").decode().encode("utf-16")
    reply, upstream = send(wide)
    assert reply.status == 200 and upstream.requests[0].data == canonical(call("getSlot"))
    upstream.requests[0].data.decode("ascii")
    # Unknown members still ride along, but only as Python read them.
    extra = call("getSlot", method2="requestAirdrop", batch=[1])
    assert send(extra)[1].requests[0].data == canonical(extra)
    # Large integers survive the round trip exactly.
    big = call("getBalance", params=[18446744073709551615])
    assert json.loads(send(big)[1].requests[0].data)["params"] == [18446744073709551615]


# The handler

def test_an_allowed_call_is_forwarded_once_with_the_key_kept_server_side():
    body = call("getBalance", params=["11111111111111111111111111111111"])
    headers = {"Origin": "https://" + HOST, "Cookie": "session=1", "Authorization": "Bearer abc",
               "X-Forwarded-For": "203.0.113.9", "Content-Type": "text/plain"}
    upstream = Upstream(status=200, body=b'{"jsonrpc":"2.0","id":1,"result":{"value":7}}',
                        headers={"Set-Cookie": "upstream=1", "X-Helius-Key": KEY})
    reply, upstream = send(body, headers=headers, upstream=upstream)
    assert reply.status == 200 and json.loads(reply.body)["result"] == {"value": 7}
    assert set(reply.headers) <= {"server", "date", "content-type", "cache-control"}, reply.headers
    (sent,) = upstream.requests
    url = urlsplit(sent.full_url)
    assert (url.scheme, url.netloc, url.path) == ("https", "mainnet.helius-rpc.com", "/")
    assert parse_qs(url.query) == {"api-key": [KEY]}
    assert sent.get_method() == "POST" and sent.data == canonical(body)
    assert {k.lower(): v for k, v in sent.headers.items()} == {"content-type": "application/json"}
    assert len(upstream.handlers) == 1 and isinstance(upstream.handlers[0], rpc.NoRedirect)


def test_redirects_are_not_followed():
    assert refuses_redirects(rpc.NoRedirect(), "https://mainnet.helius-rpc.com/?api-key=" + KEY)
    # In the handler a redirect answer is one more upstream failure.
    error = urllib.error.HTTPError("https://mainnet.helius-rpc.com/?api-key=" + KEY, 302, "Found", {"Location": "https://elsewhere.example/?k=" + KEY}, None)
    reply, _ = send(call(), upstream=Upstream(error=error))
    assert reply.status == 502 and "location" not in reply.headers and b"elsewhere" not in reply.raw


def test_upstream_failures_never_show_the_key_or_the_upstream_text():
    url = "https://mainnet.helius-rpc.com/?api-key=" + KEY
    errors = [(urllib.error.HTTPError(url, 429, "slow down " + KEY, {}, None), 429),
              (urllib.error.HTTPError(url, 401, "invalid api key " + KEY, {}, None), 502),
              (urllib.error.HTTPError(url, 403, "forbidden", {}, None), 502),
              (urllib.error.HTTPError(url, 500, "boom", {}, None), 502),
              (urllib.error.URLError("no route to " + url), 502),
              (TimeoutError("timed out reading " + url), 502),
              (ConnectionResetError("reset by " + url), 502),
              (http.client.RemoteDisconnected("closed " + url), 502)]
    for error, status in errors:
        reply, upstream = send(call(), upstream=Upstream(error=error))
        assert reply.status == status, (error, reply.status)
        assert reply.body == b'{"error":"RPC unavailable."}'
        assert b"helius" not in reply.raw and len(upstream.requests) == 1, "one attempt, no retry"


def test_cross_origin_browsers_are_refused():
    for origin in ("https://elsewhere.example", "https://" + HOST + ".elsewhere.example", "https://x." + HOST,
                   "https://" + HOST + ":8443", "https://user@" + HOST, "null", "https://", HOST, "file://"):
        reply = refused(403, call(), headers={"Origin": origin})
        assert reply.body == b'{"error":"Origin unavailable."}'
    for origin in ("https://" + HOST, "http://" + HOST):
        assert send(call(), headers={"Origin": origin})[0].status == 200
    # Without an Origin header the request passes: the check stops other sites' pages, not scripts.
    # The forwarder has no caller authentication of its own.
    assert send(call())[0].status == 200


def test_body_size_limits():
    assert rpc.MAX_BODY == 64 * 1024
    pad = lambda size: call("sendTransaction", params=["A" * (size - len(call("sendTransaction", params=[""])))])  # noqa: E731
    assert len(pad(rpc.MAX_BODY)) == rpc.MAX_BODY
    assert send(pad(rpc.MAX_BODY))[0].status == 200
    reply = refused(413, pad(rpc.MAX_BODY + 1))
    assert reply.body == b'{"error":"Invalid request size."}'
    for value in ("0", "-1", "65537", "99999999999999", "abc", "1.5", ""):
        refused(413, call(), content_length=value)
    refused(413, call(), content_length=None)
    refused(413, b"")
    # A Content-Length shorter than the body: only that many bytes are read, checked and sent.
    body = call()
    reply, upstream = send(body + b',{"method":"requestAirdrop"}', content_length=str(len(body)))
    assert reply.status == 200 and upstream.requests[0].data == canonical(body)
    refused(400, body, content_length=str(len(body) - 1))


def test_a_large_upstream_answer_is_cut_at_four_megabytes():
    reply, _ = send(call(), upstream=Upstream(body=b"a" * (5 * 1024 * 1024)))
    assert len(reply.body) == 4 * 1024 * 1024


def test_locked_or_unconfigured_deployments_forward_nothing():
    assert n.MAINNET_RELEASE_APPROVED is False
    keys = {"HELIUS_DEVNET_API_KEY": KEY, "HELIUS_MAINNET_API_KEY": KEY}
    for env in ({"OPAL_NETWORK": "mainnet"}, {"OPAL_NETWORK": "mainnet", "OPAL_MAINNET_RELEASE": "approved-real-funds"},
                {"OPAL_NETWORK": "testnet"}, {"OPAL_NETWORK": ""}):
        reply = refused(503, call(), env=dict(env, **keys), net=None)
        assert reply.body == b'{"error":"Network not enabled."}'
    for env in ({}, {"HELIUS_MAINNET_API_KEY": ""}, {"HELIUS_DEVNET_API_KEY": KEY}):
        reply = refused(503, call(), env=env)
        assert reply.body == b'{"error":"RPC not configured."}'
    # The method check comes first, so a refused method learns nothing about the deployment.
    assert refused(400, call("requestAirdrop"), env={"OPAL_NETWORK": "mainnet"}, net=None).body == b'{"error":"Method not available."}'


def test_devnet_forwards_nothing_because_no_page_asks_it_to():
    # Was a finding: nothing on Devnet uses the forwarder, but it answered every script on the internet
    # with the key and the quota that the swaps need.
    for env in ({}, {"OPAL_NETWORK": "devnet"}):
        for method in ("getSlot", "sendTransaction"):
            reply = refused(404, call(method), env=dict(env, HELIUS_DEVNET_API_KEY=KEY), net=None)
            assert reply.body == b'{"error":"Not used on Devnet. Ask a public Devnet endpoint."}'


if __name__ == "__main__":
    run_all(globals())
