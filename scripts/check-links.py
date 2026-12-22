#!/usr/bin/env python3
"""Check that relative links in Markdown files point at files and headings that exist.

Run with `python3 -I scripts/check-links.py` from anywhere. An optional first argument names
another checkout. Web links are not fetched.

A link such as `docs/privacy.md#on-chain` or `#run-it` is also checked against the headings of
the page it points at, using the same rule GitHub uses to build heading anchors.
"""
import os
import re
import sys

ROOT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP = {".git", "node_modules", ".vercel"}
LINK = re.compile(r"\]\(([^)\s]+)\)|(?:src|href)=\"([^\"]+)\"")
FENCE = re.compile(r"```.*?```", re.S)


def anchors(text):
    """The anchors GitHub gives the headings of a Markdown page."""
    found, seen = set(), {}
    for line in FENCE.sub("", text).splitlines():
        match = re.match(r"\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$", line) or re.match(r"\s*<h[1-6][^>]*>(.*?)</h[1-6]>", line)
        if not match:
            continue
        title = re.sub(r"<[^>]+>", "", match.group(1))               # inline HTML
        title = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", title)       # links keep their text
        title = re.sub(r"[`*]", "", title)
        slug = re.sub(r"[^\w\- ]", "", title.strip().lower()).replace(" ", "-")
        count = seen.get(slug, 0)
        seen[slug] = count + 1
        found.add(slug if count == 0 else "%s-%d" % (slug, count))
    # Explicit anchors: <a name="x"> or any id="x".
    found.update(re.findall(r"(?:name|id)=\"([^\"]+)\"", text))
    return found


def main():
    broken, pages = [], {}

    def page_anchors(path):
        if path not in pages:
            with open(path, encoding="utf-8") as f:
                pages[path] = anchors(f.read())
        return pages[path]

    for folder, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP]
        for name in files:
            if not name.endswith(".md"):
                continue
            path = os.path.join(folder, name)
            with open(path, encoding="utf-8") as f:
                text = FENCE.sub("", f.read())
            for match in LINK.finditer(text):
                link = match.group(1) or match.group(2)
                if re.match(r"^[a-z][a-z0-9+.-]*:", link):
                    continue
                target, _, fragment = link.partition("#")
                if target:
                    base = ROOT if target.startswith("/") else folder
                    file = os.path.normpath(os.path.join(base, target.lstrip("/")))
                    if not os.path.exists(file):
                        broken.append((os.path.relpath(path, ROOT), link, "no such file"))
                        continue
                else:
                    file = path
                if fragment and file.endswith(".md") and fragment.lower() not in page_anchors(file):
                    broken.append((os.path.relpath(path, ROOT), link, "no such heading"))

    for source, link, why in broken:
        print("broken link in %s: %s (%s)" % (source, link, why))
    print("%d broken link(s)" % len(broken))
    return 1 if broken else 0


if __name__ == "__main__":
    sys.exit(main())
