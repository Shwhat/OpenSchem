"""Give every update its own numbered section in the release notes. Run it in a build, before the app is bundled.

A pull request adds its section as "## Short title", without a number. This writes the version and date of the merge that
brought it, in the same count as tools/version.py, and adds a short section for merges that brought none. A merge that
brought several gets one section, with each title as a smaller heading in it.
With a file name, the result goes there and the source stays as it is. Without one, the source file is changed.
"""
from pathlib import Path
from subprocess import run
import json
import os
import re
import sys

NOTES = "ui/about/13-release-notes.md"
VERSION = "package.json"
VERSION_LINE = '^ *"version":'
QUIET = "- Behind the scenes only. Nothing changes for you."

root = Path(__file__).resolve().parents[1]


def git(*command):
    result = run(["git", *command], cwd=root, check=True, capture_output=True, encoding="utf-8", env={**os.environ, "TZ": "UTC"})
    return result.stdout.strip()


def base_version(commit):
    return tuple(int(part) for part in json.loads(git("show", f"{commit}:{VERSION}"))["version"].split("."))


def updates_after(newest):
    """The merges to main after version `newest`, newest first, as {commit: (version, date)}."""
    if git("rev-parse", "--is-shallow-repository") == "true":
        raise ValueError("The release notes need the full history. Check out with fetch-depth: 0.")
    # --first-parent follows main itself, so commits inside a merged branch do not count.
    log = git("log", "--first-parent", "--date=format-local:%Y-%m-%d", "--format=%H %cd").splitlines()
    steps = set(git("log", "--first-parent", "-m", "--format=%H", f"-G{VERSION_LINE}", "--", VERSION).split())
    found, waiting = {}, []
    for line in log:
        commit, date = line.split()
        waiting.append((commit, date))
        if commit not in steps:
            continue
        major, minor, _ = base_version(commit)
        for distance, (commit, date) in enumerate(reversed(waiting)):
            found[commit] = ((major, minor, distance), date)
        waiting = []
        if (major, minor, 0) <= newest:
            break
    return {commit: found[commit] for commit in (line.split()[0] for line in log) if found.get(commit, ((0, 0, 0),))[0] > newest}


def numbered(text):
    top, *sections = re.split(r"(?m)^(?=## )", text)
    typed = next((i for i, section in enumerate(sections) if re.match(r"## \d+\.\d+\.\d+ \(", section)), None)
    if typed is None:
        raise ValueError("The release notes need at least one section with a full version number.")
    new, old = sections[:typed], sections[typed:]
    if any(not re.match(r"## \d+\.\d+\.\d+ \(", section) for section in old):
        raise ValueError("A section without a number must stand above every section with one.")
    updates = updates_after(tuple(int(part) for part in re.match(r"## (\d+)\.(\d+)\.(\d+)", old[0]).groups()))
    unmerged, merged = [], {}
    for section in new:
        title = section.splitlines()[0][3:].strip()
        if sum(other.splitlines()[0][3:].strip() == title for other in new) > 1:
            raise ValueError(f'Two sections are called "{title}".')
        # The first merge that has the heading, also when the file had another number in its name then.
        pattern = "^## " + re.sub(r"([][\\.*^$+?(){}|])", r"\\\1", title) + "$"
        brought = [commit for commit in git("log", "--first-parent", "-m", "--format=%H", "-E", f"-G{pattern}", "--",
                                            ":(glob)" + re.sub(r"\d+-(?=[^/]*$)", "*", NOTES)).split() if commit in updates]
        if brought:
            merged.setdefault(brought[-1], []).append((title, section.split("\n", 1)[1]))
        else:
            unmerged.append(section)
    out = unmerged
    for commit, (version, date) in updates.items():
        heading = "## " + ".".join(map(str, version)) + f" ({date})"
        if commit not in merged:
            out.append(f"{heading}\n\n{QUIET}\n\n")
        elif len(merged[commit]) == 1:
            title, body = merged[commit][0]
            out.append(f"{heading}: {title}\n{body}")
        else:
            out.append(f"{heading}\n\n" + "".join(f"### {title}\n{body}" for title, body in merged[commit]))
    return top + "".join(out + old)


if __name__ == "__main__":
    try:
        result = numbered((root / NOTES).read_text(encoding="utf-8"))
        Path(sys.argv[1] if len(sys.argv) > 1 else root / NOTES).write_text(result, encoding="utf-8", newline="\n")
    except ValueError as error:
        sys.exit(str(error))
