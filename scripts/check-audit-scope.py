#!/usr/bin/env python3
"""Check that the security review brief names every file that runs for a trader.

docs/mainnet/AUDIT-SCOPE.md has a table of the code a reviewer is asked to read. A new
function or module must not ship outside that table by accident. This check collects

- every file in api/ that is deployed or imported by a deployed function
  (all .py files there except tests and the test kit)
- every script desk.html loads, and what those scripts load as a worker or a module
- every module that settlement/browser-room.mjs bundles from this repository

and fails when one of them is not named in the "In scope" section, or when that section
names a file that does not exist. A file counts as named when its path or, for a file
listed next to its neighbours, its file name stands there in backticks.

Run with `python3 -I scripts/check-audit-scope.py`. An optional argument names another
root folder. The script also prints the current line counts for the table.
"""
import os
import re
import sys

BRIEF = "docs/mainnet/AUDIT-SCOPE.md"
PAGE = "public/desk.html"
BUNDLE_ENTRY = "settlement/browser-room.mjs"
BUNDLE = "public/devnet-room.mjs"
SECTION = re.compile(r"^## In scope\s*$(.*?)(?=^## )", re.M | re.S)
RELATIVE_IMPORT = re.compile(r"""(?:from|import)\s*\(?\s*['"](\.{1,2}/[^'"]+)['"]""")
SCRIPT = re.compile(r"""<script[^>]*\ssrc=["']([^"'?#]+)""")
LOADED = re.compile(r"""(?:new Worker|import)\(\s*['"](/[^'"?#]+)['"]""")


def main():
    root = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

    def exists(path):
        return os.path.isfile(os.path.join(root, path))

    def read(path):
        with open(os.path.join(root, path), encoding="utf-8") as f:
            return f.read()

    def served(url):
        # /api/name is the function api/name.py, everything else is a file in public/.
        return "api/%s.py" % url[5:] if url.startswith("/api/") else "public" + url

    needed = {}

    def need(path, why):
        if path != BUNDLE and not path.startswith("settlement/node_modules/"):
            needed.setdefault(path, why)

    for name in sorted(os.listdir(os.path.join(root, "api"))):
        if name.endswith(".py") and not name.endswith("_test.py") and name != "_testkit.py":
            need("api/" + name, "a function or its helper")

    queue = [served(url) for url in SCRIPT.findall(read(PAGE)) if url.startswith("/")]
    for path in queue:
        need(path, "loaded by " + PAGE)
    while queue:
        path = queue.pop()
        if not exists(path) or path.endswith(".py"):
            continue
        for url in LOADED.findall(read(path)):
            target = served(url)
            if target not in needed and target != BUNDLE:
                need(target, "loaded by " + path)
                queue.append(target)

    queue = [BUNDLE_ENTRY]
    need(BUNDLE_ENTRY, "the bundle's entry")
    seen = {BUNDLE_ENTRY}
    while queue:
        path = queue.pop()
        if not exists(path):
            continue
        for target in RELATIVE_IMPORT.findall(read(path)):
            target = os.path.normpath(os.path.join(os.path.dirname(path), target)).replace(os.sep, "/")
            if target not in seen and not target.startswith("settlement/node_modules/"):
                seen.add(target)
                need(target, "bundled through " + path)
                queue.append(target)

    brief = read(BRIEF)
    section = SECTION.search(brief)
    if not section:
        print("%s: no 'In scope' section" % BRIEF)
        return 1
    named = set(re.findall(r"`([^`\s]+)`", section.group(1)))
    problems = []
    for path, why in sorted(needed.items()):
        if not exists(path):
            problems.append("%s (%s) does not exist" % (path, why))
        elif path not in named and os.path.basename(path) not in named:
            problems.append("%s is not in the scope table of %s (%s)" % (path, BRIEF, why))
    for name in sorted(named):
        if re.search(r"\.(py|mjs|js|html)$", name) and "/" in name and not exists(name):
            problems.append("%s names %s, which does not exist" % (BRIEF, name))

    total = 0
    for path in sorted(needed):
        if exists(path):
            lines = read(path).count("\n")
            total += lines
            print("%5d  %s" % (lines, path))
    print("%5d  lines in %d file(s)" % (total, len(needed)))
    for problem in problems:
        print(problem)
    print("%d problem(s)" % len(problems))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
