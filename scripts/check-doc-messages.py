#!/usr/bin/env python3
"""Check that every message quoted in docs/troubleshooting.md is still shown by the code.

A line that starts with "> " in that file is a message the page or the room service shows.
Each one must appear word for word in one of the SOURCES below, so the guide cannot drift from
what users see. Run with `python3 -I scripts/check-doc-messages.py`. An optional argument names
another root folder.
"""
import os
import re
import sys

ROOT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GUIDE = "docs/troubleshooting.md"
SOURCES = ("public/room.js", "api/rooms.py", "settlement/browser-room.mjs", "settlement/refusal.mjs", "settlement/patient-fetch.mjs",
           "settlement/test-tokens.mjs")


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        return f.read()


def main():
    # Python sources split long messages across adjacent string literals. Join them before searching.
    code = "\n".join(read(path) for path in SOURCES)
    # The continuation line can be indented by any amount.
    joined = re.sub(r'"[ \t]*\n[ \t]*"', "", code).replace('" "', "")
    quoted = [line[2:].strip() for line in read(GUIDE).splitlines() if line.startswith("> ")]
    missing = [text for text in quoted if text not in code and text not in joined]
    for text in missing:
        print("not in the code any more: %s" % text)
    print("%d quoted message(s), %d missing" % (len(quoted), len(missing)))
    if not quoted:
        print("no quoted messages found in " + GUIDE)
        return 1
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
