"""Solana JSON-RPC for the room page and settlement bundle, through the deployment's keyed Helius endpoint.

Mainnet needs this: the public endpoint rate limits browsers and is not meant for production.
On Devnet the page asks the public endpoint, so there the forwarder stays shut.
Only the methods Opal and the Privacy Rings SDK use are forwarded, one request at a time.
The Helius key never reaches the browser.
"""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _network import active_network, helius_key  # noqa: E402

METHODS = frozenset({
    "getGenesisHash", "getLatestBlockhash", "getBlockHeight", "getSlot", "isBlockhashValid",
    "getAccountInfo", "getMultipleAccounts", "getBalance", "getTokenAccountsByOwner",
    "getMinimumBalanceForRentExemption", "getSignatureStatuses",
    "simulateTransaction", "sendTransaction",
})
MAX_BODY = 64 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def checked(body):
    """The request if it is one allowed JSON-RPC call, else None."""
    try:
        data = json.loads(body)
    except (ValueError, UnicodeError):
        return None
    if not isinstance(data, dict) or data.get("jsonrpc") != "2.0":
        return None
    if not isinstance(data.get("method"), str) or data["method"] not in METHODS:
        return None
    if not isinstance(data.get("params", []), (list, dict)):
        return None
    if not isinstance(data.get("id"), (int, str, type(None))):
        return None
    return data


class handler(BaseHTTPRequestHandler):
    def reply(self, status, payload):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        origin = self.headers.get("Origin")
        if origin and urlsplit(origin).netloc != self.headers.get("Host"):
            return self.reply(403, b'{"error":"Origin unavailable."}')
        try:
            size = int(self.headers.get("Content-Length", 0))
        except ValueError:
            size = -1
        if not 0 < size <= MAX_BODY:
            return self.reply(413, b'{"error":"Invalid request size."}')
        body = self.rfile.read(size)
        call = checked(body)
        if call is None:
            return self.reply(400, b'{"error":"Method not available."}')
        # Forward what was checked, not the bytes received: a body with a repeated key or another
        # encoding could otherwise read differently upstream than it did here.
        body = json.dumps(call, separators=(",", ":")).encode()
        try:
            net = active_network()
        except Exception:
            return self.reply(503, b'{"error":"Network not enabled."}')
        if not net["rpc_forwarder"]:
            return self.reply(404, b'{"error":"Not used on Devnet. Ask a public Devnet endpoint."}')
        api_key = helius_key(net)
        if not api_key:
            return self.reply(503, b'{"error":"RPC not configured."}')
        request = Request(net["helius"] + "/?" + urlencode({"api-key": api_key}), data=body,
                          headers={"Content-Type": "application/json"}, method="POST")
        try:
            with build_opener(NoRedirect()).open(request, timeout=25) as response:
                return self.reply(response.status, response.read(4 * 1024 * 1024))
        except HTTPError as exc:
            return self.reply(429 if exc.code == 429 else 502, b'{"error":"RPC unavailable."}')
        except OSError:
            return self.reply(502, b'{"error":"RPC unavailable."}')
