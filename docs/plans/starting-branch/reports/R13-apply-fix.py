#!/usr/bin/env python3
"""R13: run from the repository root, after R13-apply.py and R13-apply-tests.py."""
import pathlib


def sub(path, old, new, count=1):
    file = pathlib.Path(path)
    text = file.read_text()
    found = text.count(old)
    assert found == count, f'{path}: {found} of {count}: {old[:80]!r}'
    file.write_text(text.replace(old, new))


T = 'machine/test/base-switch.test.js'
# A published file is on the branch it was published to; a new round's branch does not hold it.
sub(T, "keep both lists, and a published file stays in the change'", "keep both lists, and only a branch that holds a published file commits it'")
sub(T, "  const leftOut = async f => {\n", "  const leftOut = async (f, holds) => {\n")
sub(T, "assert.ok(result.stdout.includes(`${LEFT_OUT}.env, other.key. `), result.stdout + result.stderr);\n    assert.deepEqual(changed(f), ['new.txt', 'shared.cfg']);",
    "assert.ok(result.stdout.includes(`${LEFT_OUT}.env, other.key${holds ? '' : ', shared.cfg'}. `), result.stdout + result.stderr);\n    assert.deepEqual(changed(f), holds ? ['new.txt', 'shared.cfg'] : ['new.txt']);")
sub(T, "await leftOut(first);", "await leftOut(first, false);")
sub(T, "await leftOut(second);", "await leftOut(second, true);")

sub('machine/API.md', "A file on the list stays on disk through everything, is never in a commit or a ref",
    "A file on the list that the thread's branch does not hold when the switch begins stays on disk through everything, is never in a commit or a ref")
