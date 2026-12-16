#!/usr/bin/env python3
"""Check that relative links in Markdown files point at files that exist.

Run with `python3 -I scripts/check-links.py` from anywhere. Web links are not fetched.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP = {".git", "node_modules", ".vercel"}
LINK = re.compile(r"\]\(([^)\s]+)\)|(?:src|href)=\"([^\"]+)\"")

broken = []
for folder, dirs, files in os.walk(ROOT):
    dirs[:] = [d for d in dirs if d not in SKIP]
    for name in files:
        if not name.endswith(".md"):
            continue
        path = os.path.join(folder, name)
        with open(path, encoding="utf-8") as f:
            text = re.sub(r"```.*?```", "", f.read(), flags=re.S)
        for match in LINK.finditer(text):
            target = (match.group(1) or match.group(2)).split("#")[0]
            if not target or re.match(r"^[a-z][a-z0-9+.-]*:", target):
                continue
            base = ROOT if target.startswith("/") else folder
            if not os.path.exists(os.path.normpath(os.path.join(base, target.lstrip("/")))):
                broken.append((os.path.relpath(path, ROOT), target))

for source, target in broken:
    print("broken link in %s: %s" % (source, target))
print("%d broken link(s)" % len(broken))
sys.exit(1 if broken else 0)
