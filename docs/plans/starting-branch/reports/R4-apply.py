#!/usr/bin/env python3
"""R4: run from the repository root. Applies R4-apply-*.py; each old text must occur exactly once."""
import glob, os, sys

edits = {}
def edit(path, old, new):
    edits.setdefault(path, []).append((old, new))

for part in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'R4-apply-*.py'))):
    with open(part, encoding='utf-8') as handle:
        exec(compile(handle.read(), part, 'exec'), {'edit': edit})

result = {}
for path, pairs in edits.items():
    with open(path, encoding='utf-8') as handle:
        text = handle.read()
    for old, new in pairs:
        count = text.count(old)
        if count != 1:
            sys.exit(f'{path}: expected one match, found {count}: {old[:80]!r}')
        text = text.replace(old, new)
    result[path] = text
for path, text in result.items():
    with open(path, 'w', encoding='utf-8') as handle:
        handle.write(text)
print('applied', ', '.join(result))
