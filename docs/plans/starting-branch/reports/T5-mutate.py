#!/usr/bin/env python3
"""Temporary: breaks each behaviour once and reports which tests fail."""
import pathlib, subprocess, re

LIB = 'machine/lib/base-switch.js'
SVC = 'machine/service.js'
mutations = [
    ('replay keeps old base commits', LIB, "'-p', rec.common, '-m'", "'-p', rec.base, '-m'"),
    ('no marker check', LIB, "if (marked.length) return", "if (false) return"),
    ('abort keeps no edits', LIB, "await here('update-ref', backup('after'), kept);", "await here('update-ref', backup('after'), head);"),
    ('contained not detected', LIB, "if (await tree('HEAD') === await tree(rec.base)) return restore('contained');", ""),
    ('lease dropped', LIB, "`--force-with-lease=${ref}:${rec.remote_tip || ''}`", "'--force'"),
    ('lost reply not read back', LIB, "if (now.sha !== input.commit) {", "if (true) {"),
    ('no remote-ahead refusal', LIB, "return refused('remote_ahead'", "if (0) return refused('remote_ahead'"),
    ('no dirty refusal', LIB, "if (await dirty()) return refused('uncommitted'", "if (0) return refused('uncommitted'"),
    ('no live-session refusal', LIB, "if (others.length ||", "if (false &&"),
    ('offline ignored', LIB, "input.offline_ok === true", "false"),
    ('records not saved', LIB, "await service.persistSessions();", ""),
    ('every member moved', LIB, "filter(repo => repo.alias === key)", "filter(repo => true)"),
    ('resume redoes from scratch', LIB, "if (rec) return resume();", ""),
    ('push allowed while pending', SVC, "['push', 'pr'].includes(input.operation) && require('./lib/base-switch')", "false && require('./lib/base-switch')"),
    ('helpers allowed', LIB, "open(service, id).some(rec => !MOVED.includes(rec.step))", "false"),
    ('rounds allowed', LIB, "if (pending(service, id)) throw", "if (false) throw"),
]
for name, path, old, new in mutations:
    file = pathlib.Path(path)
    original = file.read_text()
    assert original.count(old) >= 1, name
    file.write_text(original.replace(old, new, 1))
    out = subprocess.run(['node', '--test', '--test-reporter=tap', 'machine/test/base-switch.test.js'], capture_output=True, text=True, timeout=300).stdout
    file.write_text(original)
    failed = [n for n in re.findall(r'^not ok \d+ - (.*)$', out, re.M) if 'multi-repo base' not in n]
    print(f'{name}: {len(failed)} failed: {failed[:3]}', flush=True)
