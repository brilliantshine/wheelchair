#!/usr/bin/env python3
"""Move the `path:line` references in docs/guide/*.md from one commit's files to another's.

    python3 docs/plans/starting-branch/reports/T10-remap.py <from commit> <to commit>

Run from the repository root. Lines are matched with difflib. A reference whose cited lines
were changed or deleted is left as written and printed, with its old first and last line, for a
person to settle. The guide files are rewritten in place, so run it once per <from>: a second
run would move lines twice.
"""
import difflib
import pathlib
import re
import subprocess
import sys

REF = re.compile(r'`([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?`')


def lines_at(commit, path, cache={}):
    key = (commit, path)
    if key not in cache:
        shown = subprocess.run(['git', 'show', f'{commit}:{path}'], capture_output=True)
        cache[key] = shown.stdout.decode('utf-8', 'replace').split('\n') if shown.returncode == 0 else None
    return cache[key]


def line_map(old, new):
    """1-based old line -> 1-based new line, for the lines that did not change."""
    matcher = difflib.SequenceMatcher(None, old, new, autojunk=False)
    moved = {}
    for a, b, size in matcher.get_matching_blocks():
        for i in range(size):
            moved[a + i + 1] = b + i + 1
    return moved


def main(source, target):
    for commit in (source, target):
        subprocess.run(['git', 'rev-parse', '--verify', '-q', f'{commit}^{{commit}}'], check=True, capture_output=True)
    maps, unsettled, rewritten, kept = {}, [], 0, 0
    for doc in sorted(pathlib.Path('docs/guide').glob('*.md')):
        def replace(match):
            nonlocal rewritten, kept
            path, start, end = match.group(1), int(match.group(2)), match.group(3)
            old, new = lines_at(source, path), lines_at(target, path)
            if old is None or new is None:
                unsettled.append((doc, match.group(0), 'the file is missing at ' + (source if old is None else target)))
                return match.group(0)
            if path not in maps:
                maps[path] = line_map(old, new)
            wanted = range(start, int(end or start) + 1)
            found = [maps[path].get(n) for n in wanted]
            # A range stays a range only if all of it survived together.
            if not found or None in found or found[-1] - found[0] != len(found) - 1:
                said = ' | '.join(old[n - 1].strip()[:100] for n in sorted({start, int(end or start)}) if 0 < n <= len(old))
                unsettled.append((doc, match.group(0), f'cited lines were changed or deleted; they said: {said}'))
                return match.group(0)
            after = f'`{path}:{found[0]}' + (f'-{found[-1]}' if end else '') + '`'
            if after == match.group(0):
                kept += 1
            else:
                rewritten += 1
            return after

        text = doc.read_text(encoding='utf-8')
        moved = REF.sub(replace, text)
        if moved != text:
            doc.write_text(moved, encoding='utf-8')
    for doc, ref, why in unsettled:
        print(f'SETTLE {doc}: {ref}: {why}')
    print(f'rewritten {rewritten}, unchanged {kept}, to settle {len(unsettled)}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
