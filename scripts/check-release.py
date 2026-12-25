#!/usr/bin/env python3
"""Check that the version numbers in the repository agree with each other.

versions.json is what the README and llms.txt point to as the current state. It must not
drift from the files that decide that state:

- every component carries the version of the newest release in CHANGELOG.md
- the releases in CHANGELOG.md are in order, newest first, with real dates that are not
  in the future, and each version appears once
- the privacy SDK named in versions.json is the one pinned in settlement/package.json and
  installed by settlement/package-lock.json, and the pin is an exact version
- versions.json still says Devnet, with mainnet locked

Run with `python3 -I scripts/check-release.py`. An optional argument names another root
folder. OPAL_CHECK_TODAY=YYYY-MM-DD replaces today's date in tests.
"""
import datetime
import json
import os
import re
import sys

SDK = "@heliuslabs/spr"
RELEASE = re.compile(r"^## \[(\d+)\.(\d+)\.(\d+)\] - (\S+)\s*$", re.M)
HEADING = re.compile(r"^## (.*)$", re.M)
EXACT = re.compile(r"^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$")


def main():
    root = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

    def read(path):
        with open(os.path.join(root, path), encoding="utf-8") as f:
            return f.read()

    problems = []
    today = datetime.date.fromisoformat(os.environ["OPAL_CHECK_TODAY"]) if os.environ.get("OPAL_CHECK_TODAY") else datetime.datetime.now(datetime.timezone.utc).date() + datetime.timedelta(days=1)

    changelog = read("CHANGELOG.md")
    headings = HEADING.findall(changelog)
    if not headings or headings[0].strip() != "Unreleased":
        problems.append("CHANGELOG.md: the first section must be Unreleased")
    for heading in headings[1:]:
        if not RELEASE.match("## " + heading):
            problems.append("CHANGELOG.md: cannot read the release heading '## %s'" % heading)
    releases = []
    for major, minor, patch, day in RELEASE.findall(changelog):
        version = (int(major), int(minor), int(patch))
        name = "%d.%d.%d" % version
        try:
            date = datetime.date.fromisoformat(day)
        except ValueError:
            problems.append("CHANGELOG.md: %s has the date '%s', which is not a date" % (name, day))
            date = None
        if date and date > today:
            problems.append("CHANGELOG.md: %s is dated %s, which is in the future" % (name, day))
        if releases:
            last_version, last_name, last_date = releases[-1]
            if version == last_version:
                problems.append("CHANGELOG.md: %s appears twice" % name)
            elif version > last_version:
                problems.append("CHANGELOG.md: %s is listed below %s" % (name, last_name))
            if date and last_date and date > last_date:
                problems.append("CHANGELOG.md: %s is dated after %s, the release above it" % (name, last_name))
        releases.append((version, name, date))
    if not releases:
        problems.append("CHANGELOG.md: no release found")

    versions = json.loads(read("versions.json"))
    newest = releases[0][1] if releases else None
    components = versions.get("components") or {}
    if not components:
        problems.append("versions.json: no components")
    for component, entry in sorted(components.items()):
        if newest and entry.get("version") != newest:
            problems.append("versions.json: %s is at %s, but the newest release in CHANGELOG.md is %s" % (component, entry.get("version"), newest))
        path = entry.get("path", "")
        if not path or not os.path.isdir(os.path.join(root, path)):
            problems.append("versions.json: the path of %s does not exist: %s" % (component, path))
        bundle = entry.get("bundle")
        if bundle and not os.path.isfile(os.path.join(root, bundle)):
            problems.append("versions.json: the bundle of %s does not exist: %s" % (component, bundle))
    if versions.get("network") != "devnet":
        problems.append("versions.json: network must be devnet")
    if versions.get("mainnet") != "locked":
        problems.append("versions.json: mainnet must be locked")

    package = json.loads(read("settlement/package.json"))
    pinned = (package.get("dependencies") or {}).get(SDK)
    if not pinned or not EXACT.match(pinned):
        problems.append("settlement/package.json: %s must be pinned to one exact version, found %s" % (SDK, pinned))
    if versions.get("privacy_sdk") != "%s %s" % (SDK, pinned):
        problems.append("versions.json: privacy_sdk is '%s', but settlement/package.json pins %s" % (versions.get("privacy_sdk"), pinned))
    lock = json.loads(read("settlement/package-lock.json"))
    installed = ((lock.get("packages") or {}).get("node_modules/" + SDK) or {}).get("version")
    if installed != pinned:
        problems.append("settlement/package-lock.json: installs %s %s, but settlement/package.json pins %s" % (SDK, installed, pinned))

    for problem in problems:
        print(problem)
    print("release %s, %d problem(s)" % (newest, len(problems)))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
