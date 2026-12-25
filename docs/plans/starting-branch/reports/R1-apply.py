#!/usr/bin/env python3
"""R1: gaps 1 to 5 of REMEDIATION-1. Run once from the repository root."""
import pathlib

files = {}


def replace(path, old, new):
    text = files.get(path)
    if text is None:
        text = pathlib.Path(path).read_text()
    count = text.count(old)
    assert count == 1, f'{path}: {count} matches for {old[:80]!r}'
    files[path] = text.replace(old, new)


def append(path, more):
    text = files.get(path)
    if text is None:
        text = pathlib.Path(path).read_text()
    files[path] = text + more


here = pathlib.Path(__file__).parent
for part in ('machine', 'hub', 'tests'):
    source = here / f'R1-apply-{part}.py'
    exec(compile(source.read_text(), str(source), 'exec'))
for path, text in files.items():
    pathlib.Path(path).write_text(text)
print('applied', ', '.join(files))
