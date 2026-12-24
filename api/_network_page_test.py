"""api/network.py tells the room page which network it is on and what time the service has.

No network and no PostgreSQL. Run with `python3 -I api/_network_page_test.py` or collect with pytest.
"""
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import network  # noqa: E402
from _testkit import drive, environ, run_all  # noqa: E402


def test_the_page_learns_the_network_and_the_time_of_the_service():
    for setting, name in (("devnet", "devnet"), ("mainnet", "mainnet"), ("testnet", "devnet")):
        with environ(OPAL_NETWORK=setting):
            reply = drive(network.handler, "/api/network", {}, method="GET")
        assert reply.status == 200
        assert reply.headers["content-type"].startswith("text/javascript") and reply.headers["cache-control"] == "no-store"
        first, second = reply.body.decode().splitlines()
        assert first == 'window.OPAL_NETWORK="%s";' % name
        # How far the clock of the device is behind, worked out where the script runs.
        told = re.fullmatch(r"window\.OPAL_SKEW=([0-9]{13})-Date\.now\(\);", second)
        assert told and abs(int(told[1]) / 1000 - time.time()) < 5, second


if __name__ == "__main__":
    run_all(globals())
