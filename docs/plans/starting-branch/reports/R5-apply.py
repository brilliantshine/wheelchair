#!/usr/bin/env python3
"""R5: run once from the repository root. Every old text must occur exactly once."""
from pathlib import Path
import runpy


def edit(path, *pairs):
    file = Path(path)
    text = file.read_text()
    for old, new in pairs:
        assert text.count(old) == 1, (path, text.count(old), old[:90])
        text = text.replace(old, new)
    file.write_text(text)


here = Path(__file__).parent
for part in ('R5-apply-1-machine.py', 'R5-apply-2-hub.py', 'R5-apply-3-tests.py', 'R5-apply-4-hub-tests.py'):
    runpy.run_path(str(here / part), init_globals={'edit': edit})
