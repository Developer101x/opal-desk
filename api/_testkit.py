"""Shared helpers for the handler tests in this folder. No network, no database.

The leading underscore keeps this file from being routed as a function, and the name keeps pytest
from collecting it. Used by _relay_test.py, _rpc_test.py and _rooms_unit_test.py.
"""
import contextlib
import email.message
import http.client
import io
import os
import urllib.error
import urllib.request

B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58encode(raw):
    """Canonical base58, as wallets print a 32-byte address."""
    number, text = int.from_bytes(raw, "big"), ""
    while number:
        number, digit = divmod(number, 58)
        text = B58[digit] + text
    return "1" * (len(raw) - len(raw.lstrip(b"\0"))) + text


@contextlib.contextmanager
def environ(**values):
    """Sets exactly these OPAL_/HELIUS_/DATABASE_ variables for the block and restores the rest after.

    Every test states its environment: api/_network_test.py leaves OPAL_NETWORK set when pytest
    imports it during collection.
    """
    watched = [k for k in os.environ if k.startswith(("OPAL_", "HELIUS_", "DATABASE_"))]
    before = {k: os.environ.pop(k) for k in watched}
    os.environ.update(values)
    try:
        yield
    finally:
        for k in [k for k in os.environ if k.startswith(("OPAL_", "HELIUS_", "DATABASE_"))]:
            del os.environ[k]
        os.environ.update(before)


@contextlib.contextmanager
def patched(module, **replacements):
    """Replaces module attributes for the block."""
    before = {name: getattr(module, name) for name in replacements}
    for name, value in replacements.items():
        setattr(module, name, value)
    try:
        yield
    finally:
        for name, value in before.items():
            setattr(module, name, value)


class Reply:
    def __init__(self, raw):
        head, _, self.body = raw.partition(b"\r\n\r\n")
        lines = head.split(b"\r\n")
        self.status = int(lines[0].split()[1])
        self.headers = {}
        for line in lines[1:]:
            name, _, value = line.decode("latin-1").partition(": ")
            self.headers[name.lower()] = value
        self.raw = raw


def drive(handler_class, path, headers, body=b"", content_length=True, method="POST"):
    """Runs one request through a BaseHTTPRequestHandler without a socket and returns the parsed reply.

    `content_length` True sets the header from the body. Pass a string to send that value, or
    None to send none.
    """
    lines = ["%s: %s" % item for item in headers.items()]
    if content_length is True:
        lines.append("Content-Length: %d" % len(body))
    elif content_length is not None:
        lines.append("Content-Length: %s" % content_length)
    request = handler_class.__new__(handler_class)
    request.path = path
    request.command = method
    request.request_version = "HTTP/1.1"
    request.requestline = "%s %s HTTP/1.1" % (method, path)
    request.client_address = ("127.0.0.1", 0)
    request.headers = http.client.parse_headers(io.BytesIO(("\r\n".join(lines) + "\r\n\r\n").encode("latin-1")))
    request.rfile = io.BytesIO(body)
    request.wfile = io.BytesIO()
    request.log_message = lambda *args: None
    getattr(request, "do_" + method)()
    return Reply(request.wfile.getvalue())


class Upstream:
    """Stands in for urllib's opener or urlopen. Records every request and never touches a socket."""

    def __init__(self, status=200, body=b"{}", headers=None, error=None):
        self.status, self.body, self.headers, self.error = status, body, headers or {}, error
        self.requests = []
        self.handlers = None

    def opener(self, *handlers):
        """Replacement for urllib.request.build_opener."""
        self.handlers = handlers
        return self

    def open(self, request, timeout=None):
        self.requests.append(request)
        if self.error is not None:
            raise self.error
        return Response(self.status, self.body, self.headers)

    def __call__(self, request, timeout=None):
        """Replacement for urllib.request.urlopen."""
        return self.open(request, timeout)


class Response:
    def __init__(self, status, body, headers):
        self.status, self.headers, self._body = status, headers, io.BytesIO(body)

    def read(self, amount=-1):
        return self._body.read(amount)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def refuses_redirects(handler, url):
    """True when urllib's real opener with this redirect handler turns every redirect into an error.

    Nothing is sent: the answer is injected, and a followed redirect would land in Offline.
    """
    class Offline(urllib.request.HTTPSHandler, urllib.request.HTTPHandler):
        def http_open(self, request):
            raise AssertionError("followed a redirect to " + request.full_url)
        https_open = http_open

    opener = urllib.request.build_opener(handler, Offline())
    request = urllib.request.Request(url, data=b"{}")
    request.timeout = 5  # As OpenerDirector.open sets it.
    for code in (301, 302, 303, 307, 308):
        headers = email.message.Message()
        headers["Location"] = "https://elsewhere.example/"
        try:
            opener.error("http", request, io.BytesIO(), code, "Moved", headers)
        except urllib.error.HTTPError as exc:
            if exc.code != code:
                return False
        else:
            return False
    return True


def run_all(namespace):
    """The `python3 -I file` entry point: runs every test_ function and prints one ok line each."""
    for name, test in sorted(namespace.items()):
        if name.startswith("test_") and callable(test):
            test()
            print("ok", name)
