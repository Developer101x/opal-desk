"""Authenticated Privacy Rings transport for room wallets. The network comes from api/_network.py."""
import psycopg
import hashlib
import os
import re
import time
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
from urllib.error import HTTPError
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _network import active_network, helius_key  # noqa: E402
from _keys import wallet_key  # noqa: E402

READS = {"getUserRecords", "getEncryptedUtxosByTags", "getShieldedTransactionsByTags", "getShieldedTransactionsByNullifiers", "getShieldedTransactionsBySignature", "getMerkleProofs", "getNonInclusionProofs"}
HEADERS = ("Content-Type", "Spr-Tee", "Spr-Tee-Enc", "Spr-Tee-Ciphertext", "X-Sync", "X-Async")

class OverBudget(Exception):
    pass


_budget_table = False


def within_budget(db, wallet, limit):
    """Counts one request against this wallet's minute. False once the minute's budget is spent.

    A signed request stays valid for 60 seconds, and its time stamp is in whole seconds, so two
    honest reads in the same second can be identical and a repeat cannot simply be refused. Each
    request is counted instead, which bounds
    what a captured request, or a wallet, can spend of the provider quota. Rows live five minutes
    and hold a hash of the wallet, the minute and the count.
    """
    global _budget_table
    if not _budget_table:
        if not db.execute("SELECT to_regclass('opal_relay_use')").fetchone()[0]:
            db.execute("SELECT pg_advisory_xact_lock(724025)")
            db.execute("""CREATE TABLE IF NOT EXISTS opal_relay_use(wallet text NOT NULL, minute bigint NOT NULL,
                requests integer NOT NULL, PRIMARY KEY(wallet,minute))""")
        _budget_table = True
    minute = int(time.time()) // 60
    used = db.execute("""INSERT INTO opal_relay_use AS u(wallet,minute,requests) VALUES(%s,%s,1)
        ON CONFLICT(wallet,minute) DO UPDATE SET requests=u.requests+1 RETURNING requests""",
        (hashlib.sha256(wallet.encode()).hexdigest(), minute)).fetchone()[0]
    if used == 1:
        db.execute("DELETE FROM opal_relay_use WHERE minute<%s", (minute - 5,))
    return used <= limit


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        global _budget_table
        try:
            net = active_network()
            params = parse_qs(urlsplit(self.path).query)
            route = params["route"][0]
            verb = self.headers["X-Opal-Method"]
            nonce = params.get("nonce", [""])[0]
            stamp = self.headers["X-Opal-Time"]
            owner = self.headers["X-Opal-Owner"]
            size = int(self.headers.get("Content-Length", 0))
            room = self.headers.get("X-Opal-Room","")
            credential = self.headers.get("Authorization","")
            if not room and owner not in net["integration_wallets"]:
                raise ValueError()
            if room and (not re.fullmatch(r"[a-f0-9]{32}",room) or not re.fullmatch(r"Bearer [a-f0-9]{64}",credential)):
                raise ValueError()
            if len(owner)>44 or abs(time.time()-int(stamp)) > 60 or not 0 <= size <= 1000000:
                raise ValueError()
            proof = re.fullmatch(r'prove/[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+){0,2}', route)
            if not ((route in READS and verb == "POST") or (route == "attestation" and verb == "GET" and re.fullmatch("[a-f0-9]{64}", nonce)) or (proof and verb in ("GET","POST") and self.headers.get("Spr-Tee-Enc"))):
                raise ValueError()
            body = self.rfile.read(size)
            msg = "\n".join((net["relay_domain"], stamp, verb, route, nonce, hashlib.sha256(body).hexdigest())).encode()
            if room:
                msg = room.encode()+b"\n"+msg
            key = 0
            for char in owner:
                key = key*58 + "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".index(char)
            wallet = wallet_key(key.to_bytes(32,"big"))  # Refuses small-order keys.
            session = self.headers.get("X-Opal-Session","")
            if session:
                # A room wallet signs one grant for a short-lived session key, which then signs each request.
                expires = self.headers["X-Opal-Expires"]
                if not room or not re.fullmatch(r"[a-f0-9]{64}",session) or not re.fullmatch(r"[0-9]{10}",expires) or not 0 < int(expires)-time.time() <= 3700:
                    raise ValueError()
                grant = "\n".join((net["relay_grant"], room, owner, session, expires)).encode()
                wallet.verify(bytes.fromhex(self.headers["X-Opal-Grant"]),grant)
                wallet_key(bytes.fromhex(session)).verify(bytes.fromhex(self.headers["X-Opal-Sig"]),msg)
            else:
                wallet.verify(bytes.fromhex(self.headers["X-Opal-Sig"]),msg)
            seat = key.to_bytes(32,"big").hex()
            with psycopg.connect(os.environ["DATABASE_URL"],connect_timeout=5) as db:
                if room:
                    digest = hashlib.sha256(credential[7:].encode()).hexdigest()
                    match = db.execute("""SELECT 1 FROM opal_rooms r JOIN opal_signers s ON s.room=r.id
                        WHERE r.id=%s AND r.accepted AND r.expires>now() AND
                        ((r.owner_hash=%s AND s.creator=%s) OR (r.guest_hash=%s AND s.trader=%s))""",
                        (room,digest,seat,digest,seat)).fetchone()
                    if not match:
                        raise ValueError()
                # Only a request that passed every check above is counted, so nobody else can
                # spend a wallet's budget.
                if not within_budget(db, seat, net["relay_requests_per_minute"]):
                    raise OverBudget()
        except OverBudget:
            self.send_response(429)
            self.send_header("Retry-After","60")
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            return
        except psycopg.Error as exc:  # Not the caller's fault. After a 503 the page asks again.
            print("Relay error", type(exc).__name__)
            _budget_table = False  # The database that answers next may be a new one.
            self.send_error(503)
            return
        except Exception:
            self.send_error(403)
            return
        api_key = helius_key(net)
        if not api_key:
            self.send_error(503)
            return
        query = {"api-key": api_key}
        if nonce:
            query["nonce"] = nonce
        req = Request(net["helius"] + "/v1/spr/" + route + "?" + urlencode(query), method=verb, data=body if verb == "POST" else None, headers={k:self.headers[k] for k in HEADERS if self.headers.get(k)})
        try:
            response = build_opener(NoRedirect()).open(req, timeout=50)
        except HTTPError as exc:
            self.send_error(exc.code)
            return
        except OSError:  # DNS failure, refused connection or timeout
            self.send_error(502)
            return
        with response:
            self.send_response(response.status)
            for k in ("Content-Type", "Spr-Tee"):
                if response.headers.get(k):
                    self.send_header(k,response.headers[k])
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            self.wfile.write(response.read())
