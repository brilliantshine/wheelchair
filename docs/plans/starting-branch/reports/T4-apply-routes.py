#!/usr/bin/env python3
"""viewer/app/routes.js is T13's file: the hub's round route must pass `base` on. Run from the repository root."""
import pathlib

p = pathlib.Path('viewer/app/routes.js')
s = p.read_text()
old = 'proof: body.proof, title: body.title, work: body.work, list: body.list }'
assert s.count(old) == 1, s.count(old)
p.write_text(s.replace(old, 'proof: body.proof, title: body.title, work: body.work, list: body.list, base: body.base }'))
print('routes.js round base applied')
