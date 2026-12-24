#!/usr/bin/env python3
"""Check that the environment variables the room service reads are the ones the docs list.

The deployed functions are the files in api/ whose names do not end in _test.py. Every
variable they read must be in .env.example and in the table in docs/development.md, and
neither place may list a variable the code no longer reads. Two variables belong to a
mainnet release only. They are kept out of .env.example on purpose and must be described
under docs/mainnet/ instead. .env.example must not carry a value for a key or a database,
and must never set the mainnet release.

Run with `python3 -I scripts/check-env.py`. An optional argument names another root folder.
"""
import os
import re
import sys

EXAMPLE = ".env.example"
GUIDE = "docs/development.md"
MAINNET_DOCS = "docs/mainnet"
# Read by the code, but only a mainnet release sets them. See docs/mainnet/READINESS.md.
MAINNET_ONLY = {"OPAL_MAINNET_RELEASE", "HELIUS_MAINNET_API_KEY"}
# These must stay empty in .env.example.
NO_VALUE = re.compile(r"KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL|WALLETS")
READS = (
    re.compile(r"""os\.environ\.get\(\s*["']([A-Z][A-Z0-9_]*)["']"""),
    re.compile(r"""os\.environ\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]"""),
    re.compile(r"""os\.getenv\(\s*["']([A-Z][A-Z0-9_]*)["']"""),
    re.compile(r"""["']key_env["']\s*:\s*["']([A-Z][A-Z0-9_]*)["']"""),
)
ASSIGNMENT = re.compile(r"^\s*(#\s*)?([A-Z][A-Z0-9_]*)=(.*)$")


def read(root, path):
    with open(os.path.join(root, path), encoding="utf-8") as f:
        return f.read()


def variables_read(root):
    found = {}
    folder = os.path.join(root, "api")
    for name in sorted(os.listdir(folder)):
        if not name.endswith(".py") or name.endswith("_test.py") or name == "_testkit.py":
            continue
        text = read(root, os.path.join("api", name))
        for pattern in READS:
            for variable in pattern.findall(text):
                found.setdefault(variable, "api/" + name)
    return found


def example_entries(root):
    entries = {}
    for line in read(root, EXAMPLE).splitlines():
        match = ASSIGNMENT.match(line)
        if match:
            entries[match.group(2)] = (bool(match.group(1)), match.group(3).strip())
    return entries


def guide_table(root):
    return set(re.findall(r"^\|\s*`([A-Z][A-Z0-9_]*)`\s*\|", read(root, GUIDE), re.M))


def mainnet_text(root):
    folder = os.path.join(root, MAINNET_DOCS)
    if not os.path.isdir(folder):
        return ""
    return "\n".join(read(root, os.path.join(MAINNET_DOCS, name)) for name in sorted(os.listdir(folder)) if name.endswith(".md"))


def main():
    root = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    used = variables_read(root)
    example = example_entries(root)
    table = guide_table(root)
    mainnet = mainnet_text(root)
    problems = []

    for variable, where in sorted(used.items()):
        if variable in MAINNET_ONLY:
            if variable not in mainnet:
                problems.append("%s is read in %s but not described under %s/" % (variable, where, MAINNET_DOCS))
            continue
        if variable not in example:
            problems.append("%s is read in %s but missing from %s" % (variable, where, EXAMPLE))
        if variable not in table:
            problems.append("%s is read in %s but missing from the table in %s" % (variable, where, GUIDE))

    for variable in sorted(set(example) - set(used)):
        problems.append("%s is in %s but no function reads it" % (variable, EXAMPLE))
    for variable in sorted(table - set(used)):
        problems.append("%s is in the table in %s but no function reads it" % (variable, GUIDE))

    for variable, (commented, value) in sorted(example.items()):
        if variable in MAINNET_ONLY:
            problems.append("%s must not appear in %s: it belongs to a mainnet release only" % (variable, EXAMPLE))
        elif value and NO_VALUE.search(variable):
            problems.append("%s has a value in %s: leave it empty" % (variable, EXAMPLE))
        elif variable == "OPAL_NETWORK" and value not in ("", "devnet"):
            problems.append("OPAL_NETWORK in %s must be devnet or empty" % EXAMPLE)
        elif variable == "OPAL_PAUSE" and value and not commented:
            problems.append("OPAL_PAUSE must not be switched on in %s" % EXAMPLE)

    for problem in problems:
        print(problem)
    print("%d variable(s) read by the service, %d problem(s)" % (len(used), len(problems)))
    if not used:
        print("no environment variables found under api/")
        return 1
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
