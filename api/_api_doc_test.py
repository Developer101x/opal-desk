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
