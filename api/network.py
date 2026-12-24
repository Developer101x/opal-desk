"""Tells the room page which Solana network this deployment serves, as a classic script.

desk.html loads /api/network before room.js. The page and the settlement bundle then take
every network-dependent value from that one name. Mainnet reports "mainnet" even while it is
locked, so the page shows real-funds wording and the bundle refuses with a clear message.

It also names the time. A wallet signs with the time of the service, because the clock of a
device can be minutes off and api/rooms.py accepts a signature for two minutes only.
"""
import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _network import NETWORKS  # noqa: E402


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        name = os.environ.get("OPAL_NETWORK", "devnet")
        if name not in NETWORKS:
            name = "devnet"
        body = ("window.OPAL_NETWORK=%s;\nwindow.OPAL_SKEW=%d-Date.now();\n" % (json.dumps(name), time.time() * 1000)).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)
