#!/usr/bin/env python3
# Run after T11-apply.py, from the repository root. Stage 5 (machine/API.md), the stage 0 queue key,
# and one test fix: an imported checkout only accepts a 12-hex thread id.
import pathlib


def sub(f, old, new):
    p = pathlib.Path(f)
    s = p.read_text()
    assert s.count(old) == 1, (f, old, s.count(old))
    p.write_text(s.replace(old, new))


sub('machine/service.js', "this.inRepoQueue(input.project, () => branches.create(input.project, input))",
    "this.inRepoQueue(path.resolve(input.project), () => branches.create(input.project, input))")

T = 'machine/test/char-service-branches.test.js'
sub(T, "refs/heads/wc/two');", "refs/heads/wc/123456789abc');")
sub(T, "await f.start('two', { default_branch: 'dev', from_remote_branch", "await f.start('123456789abc', { default_branch: 'dev', from_remote_branch")

A = 'machine/API.md'
sub(A, "and return it as `default_branch`.",
    "and return it as `default_branch`. The optional `base_branch` (`multi_repo.repos[].base_branch` per member) is a chosen starting branch, and `default_branch` (`multi_repo.repos[].default_branch`) is the recorded one, which wins; neither replaces `base`. A new checkout cut from a sent branch first fetches it by name. Every start reports the sent branch as `default_branch`, or the detected default when none was sent, plus `repository_default`, per member in `repos`; the saved `multi_repo` carries each member's `default_branch`. A branch GitHub does not have fails the start with `422` `{error, code: \"base_missing\", branch, alias?}`, an unreachable remote with `code: \"unreachable\"`, and nothing is left behind.")
sub(A, "`commit` requires `paths`. A sub-lead commit",
    "`commit` requires `paths`. `pr` adds `--base <the session's default_branch>` (the member's with `repo`); a `--base` or `-B` naming another branch is `400`, and naming the same one is accepted. `pr`, and `fetch` without `args` after its ordinary fetch, fetch that branch by name and answer `ok: false` with the reason in `stderr` when GitHub lacks it or cannot be reached. A sub-lead commit")
