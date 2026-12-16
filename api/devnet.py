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
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _network import active_network, helius_key  # noqa: E402

READS = {"getUserRecords", "getEncryptedUtxosByTags", "getShieldedTransactionsByTags", "getShieldedTransactionsByNullifiers", "getShieldedTransactionsBySignature", "getMerkleProofs", "getNonInclusionProofs"}
HEADERS = ("Content-Type", "Spr-Tee", "Spr-Tee-Enc", "Spr-Tee-Ciphertext", "X-Sync", "X-Async")

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

class handler(BaseHTTPRequestHandler):
    def do_POST(self):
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
            wallet = Ed25519PublicKey.from_public_bytes(key.to_bytes(32,"big"))
            session = self.headers.get("X-Opal-Session","")
            if session:
                # A room wallet signs one grant for a short-lived session key, which then signs each request.
                expires = self.headers["X-Opal-Expires"]
                if not room or not re.fullmatch(r"[a-f0-9]{64}",session) or not re.fullmatch(r"[0-9]{10}",expires) or not 0 < int(expires)-time.time() <= 3700:
                    raise ValueError()
                grant = "\n".join((net["relay_grant"], room, owner, session, expires)).encode()
                wallet.verify(bytes.fromhex(self.headers["X-Opal-Grant"]),grant)
                Ed25519PublicKey.from_public_bytes(bytes.fromhex(session)).verify(bytes.fromhex(self.headers["X-Opal-Sig"]),msg)
            else:
                wallet.verify(bytes.fromhex(self.headers["X-Opal-Sig"]),msg)
            if room:
                digest = hashlib.sha256(credential[7:].encode()).hexdigest()
                with psycopg.connect(os.environ["DATABASE_URL"],connect_timeout=5) as db:
                    match = db.execute("""SELECT 1 FROM opal_rooms r JOIN opal_signers s ON s.room=r.id
                        WHERE r.id=%s AND r.accepted AND r.expires>now() AND
                        ((r.owner_hash=%s AND s.creator=%s) OR (r.guest_hash=%s AND s.trader=%s))""",
                        (room,digest,key.to_bytes(32,"big").hex(),digest,key.to_bytes(32,"big").hex())).fetchone()
                    if not match:
                        raise ValueError()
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
