#!/usr/bin/env python3
"""The two T4 changes outside its ownership boundary. Run from the repository root.

1. viewer/app/routes.js (T13's file): the hub's round route must pass `base` on.
2. viewer/test/app-private-secret-card.test.js: its fake machine must report the hub's version, since a
   round start now refuses an out-of-date machine (Spec S5).
"""
import pathlib


def rep(path, old, new):
    p = pathlib.Path(path)
    s = p.read_text()
    assert s.count(old) == 1, (path, old, s.count(old))
    p.write_text(s.replace(old, new))


rep('viewer/app/routes.js', 'proof: body.proof, title: body.title, work: body.work, list: body.list }',
    'proof: body.proof, title: body.title, work: body.work, list: body.list, base: body.base }')
rep('viewer/test/app-private-secret-card.test.js', "      if (route === '/v1/status') return { thread_rounds: 1 };\n",
    "      if (route === '/v1/status') return { thread_rounds: 1, version: (hub.codeVersion ||= 'v') };\n")
print('outside-boundary changes applied')
