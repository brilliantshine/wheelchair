#!/usr/bin/env python3
"""Run after R15-apply.py, from the repository root."""
import pathlib

path = pathlib.Path('viewer/test/protocol-rules.test.js')
text = path.read_text()
old = "    'abort, stay on the old base and ask the user', 'have the work redone with the file at another path']) assert.ok(section.includes(part), part);\n"
new = ("    'abort, stay on the old base and ask the user', 'have the work redone with the file at another path',\n"
       "    'holds that path with exactly the contents and mode that commit adds', 'abort the switch, push the edit and switch again',\n"
       "    'otherwise, or with no switch pending, ask the user']) assert.ok(section.includes(part), part);\n")
assert text.count(old) == 1
path.write_text(text.replace(old, new))
