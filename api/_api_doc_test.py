"""docs/api.md must describe the room service as it is.

Every action api/rooms.py knows needs a heading there, and the reference must not keep an
action, an error status or a swap phase the code no longer has.
"""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        return f.read()


CODE = read("api/rooms.py")
DOC = read("docs/api.md")


def actions_in_code():
    found = set(re.findall(r'action\"?\)? [!=]= "([a-z_]+)"', CODE))
    for group in re.findall(r'action\"?\)? in \(([^)]*)\)', CODE):
        found.update(re.findall(r'"([a-z_]+)"', group))
    return found


def actions_in_doc():
    found = set()
    for heading in re.findall(r"^### (.*)$", DOC, re.M):
        found.update(re.findall(r"`([a-z_]+)`", heading))
    return found


def test_the_code_still_names_its_actions_the_way_this_test_reads_them():
    assert {"create", "claim", "quote", "accept", "decline", "read", "offers", "swap_publish"} <= actions_in_code()


def test_every_action_has_a_heading_and_no_heading_is_left_over():
    assert actions_in_doc() == actions_in_code()


def test_the_status_table_lists_exactly_the_statuses_the_service_sends():
    sent = set(re.findall(r"Problem\((\d{3})\b", CODE)) | set(re.findall(r"status, result = (\d{3}),", CODE))
    table = DOC.split("| Status | Meaning |", 1)[1].split("\n\n", 1)[0]
    assert set(re.findall(r"^\| (\d{3}) \|", table, re.M)) == sent


def test_the_phase_table_matches_the_pattern_the_service_accepts():
    pattern = re.search(r'field\(data, "phase", r"([^"]+)"\)', CODE).group(1)
    table = DOC.split("| Phase | What it is |", 1)[1].split("\n\n", 1)[0]
    phases = re.findall(r"`([a-z]+(?:/\d+)?)`", table)
    assert {"leg", "receipt", "cancel", "signature", "signature/1", "signature/19"} == set(phases)
    for phase in phases:
        assert re.fullmatch(pattern, phase), phase
    for phase in ("signature/0", "signature/20", "refund"):
        assert not re.fullmatch(pattern, phase), phase


def test_the_size_limits_and_lifetimes_are_the_ones_in_the_code():
    assert "65536 if swap_path else 4096" in CODE and "| 4 KiB |" in DOC and "| 64 KiB |" in DOC
    assert ">= 5000" in CODE and "5,000 rooms" in DOC
    assert "interval '24 hours'" in CODE and "lives for 24 hours" in DOC
    assert "interval '5 minutes'" in CODE and "open for five minutes" in DOC
    assert "> 120" in CODE and "within two minutes" in DOC


def test_the_signed_message_starts_with_the_devnet_quote_domain():
    domain = re.search(r'"quote_domain": "([^"]*Devnet[^"]*)"', read("api/_network.py")).group(1)
    assert "```\n" + domain + "\n<host of the service>\n<room id>\n<action>\n<wallet>\n<timestamp>\n" in DOC
    assert 'message = "\\n".join([active_network()["quote_domain"],host,data["id"],' in CODE


RELAY = read("api/devnet.py")
RPC = read("api/rpc.py")
NETWORK = read("api/_network.py")
OTHERS = DOC.split("## The other functions", 1)[1]


def test_the_relay_routes_are_the_ones_the_relay_forwards():
    reads = set(re.findall(r'"([A-Za-z]+)"', re.search(r"READS = \{([^}]*)\}", RELAY).group(1)))
    row = OTHERS.split("| Route | Upstream method | What it is |", 1)[1].split("\n\n", 1)[0]
    assert set(re.findall(r"`(get[A-Za-z]+)`", row)) == reads
    assert "`attestation`" in row and "`prove/…`" in row
    assert 'route == "attestation" and verb == "GET"' in RELAY and "prove/" in RELAY


def test_the_relay_headers_are_the_ones_the_relay_reads():
    read_by_code = set(re.findall(r'"(X-Opal-[A-Za-z]+)"', RELAY))
    assert read_by_code == set(re.findall(r"`(X-Opal-[A-Za-z]+)`", OTHERS))


def test_the_relay_messages_and_limits_are_the_ones_in_the_code():
    domain = re.search(r'"relay_domain": "(opal-devnet[^"]*)"', NETWORK).group(1)
    grant = re.search(r'"relay_grant": "([^"]*Devnet[^"]*)"', NETWORK).group(1)
    assert "```\n<room id>\n" + domain + "\n<X-Opal-Time>\n<upstream method>\n<route>\n" in OTHERS
    assert "```\n" + grant + "\n<room id>\n<wallet address>\n<session key, hex>\n<expiry, Unix seconds>\n```" in OTHERS
    assert 'msg = "\\n".join((net["relay_domain"], stamp, verb, route, nonce, hashlib.sha256(body).hexdigest()))' in RELAY
    assert 'grant = "\\n".join((net["relay_grant"], room, owner, session, expires))' in RELAY
    assert "> 60 or not 0 <= size <= 1000000" in RELAY and "within 60 seconds" in OTHERS and "1,000,000 bytes" in OTHERS
    assert "<= 3700" in RELAY and "3,700 seconds" in OTHERS
    assert '"relay_requests_per_minute": 600' in NETWORK and "600 requests a minute" in OTHERS
    table = OTHERS.split("| Status | Meaning |", 1)[1].split("\n\n", 1)[0]
    sent = set(re.findall(r"send_(?:error|response)\((\d{3})\)", RELAY))
    assert set(re.findall(r"^\| (\d{3}) \|", table, re.M)) == sent


def test_the_rpc_methods_are_the_allowlist():
    allowed = set(re.findall(r'"([A-Za-z]+)"', re.search(r"METHODS = frozenset\(\{([^}]*)\}\)", RPC).group(1)))
    section = OTHERS.split("### The RPC forwarder", 1)[1].split("###", 1)[0]
    listed = set(re.findall(r"`([a-z][A-Za-z]+)`", section)) - {"POST"}
    assert listed == allowed
    assert "MAX_BODY = 64 * 1024" in RPC and "64 KiB" in section
    assert "404" in section and "reply(404" in RPC


def test_the_network_script_sets_the_two_values_named():
    script = read("api/network.py")
    names = set(re.findall(r"window\.(OPAL_[A-Z]+)=", script))
    section = OTHERS.split("### The network script", 1)[1]
    assert names == set(re.findall(r"`window\.(OPAL_[A-Z]+)`", section)) == {"OPAL_NETWORK", "OPAL_SKEW"}
