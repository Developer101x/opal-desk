"""Serve api/rooms.py on localhost for tests of unreleased room API changes.

Needs DATABASE_URL for any disposable PostgreSQL and the packages in requirements.txt.
The browser resume test mirrors room actions to it when OPAL_LOCAL_ROOMS is set.
"""
import importlib.util, sys
from http.server import HTTPServer
from pathlib import Path

spec = importlib.util.spec_from_file_location("rooms", Path(__file__).resolve().parent.parent / "api" / "rooms.py")
rooms = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rooms)
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8787
print("Room API on http://127.0.0.1:%d" % port, flush=True)
HTTPServer(("127.0.0.1", port), rooms.handler).serve_forever()
