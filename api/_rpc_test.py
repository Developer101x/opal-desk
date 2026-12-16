"""The keyed JSON-RPC forwarder in api/rpc.py: the method allowlist, size and origin checks, and
that neither the provider key nor an upstream error text reaches the browser.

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


def send(body, headers=None, upstream=None, env=None, content_length=True):
    upstream = upstream or Upstream(body=b'{"jsonrpc":"2.0","id":1,"result":5}')
    env = {"HELIUS_DEVNET_API_KEY": KEY} if env is None else env
    with environ(**env), patched(rpc, build_opener=upstream.opener):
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


def test_a_method_that_is_a_list_or_object_is_not_handled():
    # FINDING (low): api/rpc.py:38 tests `data.get("method") not in METHODS`. A JSON array or object
    # there is unhashable, so the set lookup raises TypeError, which checked() and do_POST do not
    # catch. The request is not forwarded, but the function ends in an unhandled exception (a
    # platform 500 and a traceback in the logs) instead of the 400 every other bad request gets.
    for body in (b'{"jsonrpc":"2.0","id":1,"method":["getBalance"]}', b'{"jsonrpc":"2.0","id":1,"method":{}}'):
        upstream = Upstream()
        try:
            send(body, upstream=upstream)
        except TypeError:
            assert not upstream.requests
        else:
            raise AssertionError("rpc.py now answers this cleanly: update this test to expect 400")


def test_batches_and_non_objects_are_refused():
    one = call("getSlot").decode()
    for body in ("[%s]" % one, "[%s,%s]" % (one, one), "[]", "[[%s]]" % one, '"getSlot"', "1", "null", "true",
                 "{}", '{"batch":[%s]}' % one, one + one, one + "\n" + one, one + ",", "not json", "", " "):
        assert rpc.checked(body.encode()) is None, body
        if body:
            refused(400, body.encode())
    # A long batch, the cheapest way to multiply one request's cost upstream.
    refused(400, ("[" + ",".join([one] * 500) + "]").encode())


def test_envelope_fields_are_checked():
    for version in ("1.0", "2", "", None, 2, 2.0, ["2.0"]):
        assert rpc.checked(call(jsonrpc=version)) is None, version
    assert rpc.checked(b'{"id":1,"method":"getSlot"}') is None, "jsonrpc is required"
    for params in ("x", 1, 1.5, True, None):
        assert rpc.checked(call(params=params)) is None, params
    for request_id in (1.5, [1], {"a": 1}):
        assert rpc.checked(call(id=request_id)) is None, request_id
    for request_id in (0, -1, 2**70, "abc", "", None, True):
        assert rpc.checked(call(id=request_id)) is not None, request_id
    assert rpc.checked(b'{"jsonrpc":"2.0","method":"getSlot"}') is not None, "a notification without an id passes"
    for junk in (b"\xff\xfe\xfd", b'{"jsonrpc":"2.0","id":1,"method":"getSlot"', b"{'method':'getSlot'}",
                 b'{"jsonrpc":"2.0","id":1,"method":"getSlot",}', b"\x00"):
        assert rpc.checked(junk) is None, junk
        refused(400, junk)


def test_the_checked_request_and_the_forwarded_bytes_can_differ():
    # FINDING (low to medium): api/rpc.py:66-76 validates Python's reading of the body and then
    # forwards the original bytes, not the validated object. Python keeps the LAST of two equal
    # keys. A JSON parser that keeps the first one, or that reads another encoding differently,
    # sees another request than the one that passed the allowlist. Whether the upstream RPC is such
    # a parser cannot be checked without the network, so this test only pins what is sent.
    # Forwarding json.dumps(checked(body)) would close the gap whatever the upstream does.
    twice = b'{"jsonrpc":"2.0","id":1,"method":"requestAirdrop","params":["x",1],"method":"getSlot"}'
    assert rpc.checked(twice)["method"] == "getSlot"
    reply, upstream = send(twice)
    assert reply.status == 200
    assert upstream.requests[0].data == twice and b"requestAirdrop" in upstream.requests[0].data
    # The same for a body that is not UTF-8: Python detects UTF-16 and accepts it.
    wide = call("getSlot").decode().encode("utf-16")
    assert rpc.checked(wide) is not None
    reply, upstream = send(wide)
    assert reply.status == 200 and upstream.requests[0].data == wide
    # Unknown members ride along as well.
    extra = call("getSlot", method2="requestAirdrop", batch=[1])
    assert send(extra)[1].requests[0].data == extra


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
    assert (url.scheme, url.netloc, url.path) == ("https", "devnet.helius-rpc.com", "/")
    assert parse_qs(url.query) == {"api-key": [KEY]}
    assert sent.get_method() == "POST" and sent.data == body
    assert {k.lower(): v for k, v in sent.headers.items()} == {"content-type": "application/json"}
    assert len(upstream.handlers) == 1 and isinstance(upstream.handlers[0], rpc.NoRedirect)


def test_redirects_are_not_followed():
    assert refuses_redirects(rpc.NoRedirect(), "https://devnet.helius-rpc.com/?api-key=" + KEY)
    # In the handler a redirect answer is one more upstream failure.
    error = urllib.error.HTTPError("https://devnet.helius-rpc.com/?api-key=" + KEY, 302, "Found", {"Location": "https://elsewhere.example/?k=" + KEY}, None)
    reply, _ = send(call(), upstream=Upstream(error=error))
    assert reply.status == 502 and "location" not in reply.headers and b"elsewhere" not in reply.raw


def test_upstream_failures_never_show_the_key_or_the_upstream_text():
    url = "https://devnet.helius-rpc.com/?api-key=" + KEY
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
    assert reply.status == 200 and upstream.requests[0].data == body
    refused(400, body, content_length=str(len(body) - 1))


def test_a_large_upstream_answer_is_cut_at_four_megabytes():
    reply, _ = send(call(), upstream=Upstream(body=b"a" * (5 * 1024 * 1024)))
    assert len(reply.body) == 4 * 1024 * 1024


def test_locked_or_unconfigured_deployments_forward_nothing():
    assert n.MAINNET_RELEASE_APPROVED is False
    keys = {"HELIUS_DEVNET_API_KEY": KEY, "HELIUS_MAINNET_API_KEY": KEY}
    for env in ({"OPAL_NETWORK": "mainnet"}, {"OPAL_NETWORK": "mainnet", "OPAL_MAINNET_RELEASE": "approved-real-funds"},
                {"OPAL_NETWORK": "testnet"}, {"OPAL_NETWORK": ""}):
        reply = refused(503, call(), env=dict(env, **keys))
        assert reply.body == b'{"error":"Network not enabled."}'
    for env in ({}, {"HELIUS_DEVNET_API_KEY": ""}, {"HELIUS_MAINNET_API_KEY": KEY}):
        reply = refused(503, call(), env=env)
        assert reply.body == b'{"error":"RPC not configured."}'
    # The method check comes first, so a refused method learns nothing about the deployment.
    assert refused(400, call("requestAirdrop"), env={"OPAL_NETWORK": "mainnet"}).body == b'{"error":"Method not available."}'


if __name__ == "__main__":
    run_all(globals())
