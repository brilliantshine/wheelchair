# T1: split machine service

The splitter and manifest generate the reduced entrypoint and method and plain modules from the specified base. All S1 item assignments remain in their specified files; no item changed files. No moved-code bug was found. The screenshot list is empty.

The full machine suite failed once in the out-of-boundary `machine/test/screen.test.js` openbox readiness fixture under load; its isolated rerun passed. The designated ESLint directory contained 8.57.1, which rejects this repository's suppression flags; the successful code check below used a temporary ESLint 9.39.5 installation. Pyflakes was unavailable and skipped.

Decisions not settled by the brief:
- `split.js`: use eslint-scope's unresolved references to derive imports and retain only referenced names from destructured requires.
- `split.js`: make the default output root relative to the script, so invocation from another directory works.
- `split.js`: reject a gate spanning more than its one required statement.
- `install.js`: use `Object.hasOwn` for descriptor and duplicate checks, and include source class and member in refusal messages.
- `routes.js`: initialize `planningGitInput` explicitly to `undefined` in the shared context.
- Validation: use a temporary compatible ESLint installation, and rerun the unrelated screen test alone after the full-suite failure.
- Refusal proofs: use a scratch copy of the scripts and a fake `git show` executable serving separately altered source files; the output directory remained empty.

## Validation output

The two generator runs and `git status --short` were run after commit 116e0499e. The status output was empty.

### `WHEELCHAIR_LINT_MODULES=/home/collin/.npm/_npx/33bebada849c89f8/node_modules node docs/plans/split-machine-service/split.js --base 6f25a05755ea52d8dfaad79ad7d024495d552aef (first run)`

```text
275 methods, 44 functions, 45 constants
Manifest covers all methods, functions and constants
```

### `Same command (second run)`

```text
275 methods, 44 functions, 45 constants
Manifest covers all methods, functions and constants
```

### `git status --short`

```text
```

### `WHEELCHAIR_LINT_MODULES=$TMPDIR/wheelchair-t1-lint/node_modules node test-support/code-checks.js`

```text
warning: 235 files exceed 500 lines
warning: machine/lib/service/submit.js:1 file has 578 lines (new file; aim for 500)
warning: 260 functions exceed 100 own lines
warning: machine/lib/service/routes-agent.js:53 function routeAgentCards has 132 own lines (new function; aim for 100)
warning: skipped pyflakes: pyflakes is not installed
code checks: passed
```

### `node --test machine/test/multi-repo-workspace.test.js machine/test/planning-sub-lead.test.js machine/test/board-relay.test.js machine/test/switch-http.test.js`

```text
TAP version 13
# Subtest: board relay authenticates, fences special agents, and relays once
ok 1 - board relay authenticates, fences special agents, and relays once
  ---
  duration_ms: 119.982585
  type: 'test'
  ...
# Subtest: multi-repo validation, scan and changed-repo HTTP routes
ok 2 - multi-repo validation, scan and changed-repo HTTP routes
  ---
  duration_ms: 340.657896
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=102 outcome=failure
# Subtest: workspace starts, rollback, adoption, git boundary, replacement and cleanup
ok 3 - workspace starts, rollback, adoption, git boundary, replacement and cleanup
  ---
  duration_ms: 779.874353
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=97 outcome=failure
# Subtest: adoption fills a missing member and retry keeps an existing branch
ok 4 - adoption fills a missing member and retry keeps an existing branch
  ---
  duration_ms: 427.277906
  type: 'test'
  ...
# Subtest: worker cleanup resumes after a dirty member prevents removal
ok 5 - worker cleanup resumes after a dirty member prevents removal
  ---
  duration_ms: 434.281425
  type: 'test'
  ...
# Subtest: archive commits changed repos and retains a rebase for a later retry
ok 6 - archive commits changed repos and retains a rebase for a later retry
  ---
  duration_ms: 314.994064
  type: 'test'
  ...
# Subtest: confirmed archive handles each member checkout on its own
ok 7 - confirmed archive handles each member checkout on its own
  ---
  duration_ms: 360.071782
  type: 'test'
  ...
# Subtest: single-repo git refuses a repo selector
ok 8 - single-repo git refuses a repo selector
  ---
  duration_ms: 131.100731
  type: 'test'
  ...
# Subtest: default aliases are sanitized and deduplicated, and paths must be valid
ok 9 - default aliases are sanitized and deduplicated, and paths must be valid
  ---
  duration_ms: 153.923489
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: failed and cancelled starts clean worktrees and fatal verifier stop removes each member
ok 10 - failed and cancelled starts clean worktrees and fatal verifier stop removes each member
  ---
  duration_ms: 303.103885
  type: 'test'
  ...
# Subtest: file and image copies accept both recorded member worktrees
ok 11 - file and image copies accept both recorded member worktrees
  ---
  duration_ms: 211.546
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=93 outcome=terminal-refusal
# Subtest: tmux launch failure rolls back every newly created checkout
ok 12 - tmux launch failure rolls back every newly created checkout
  ---
  duration_ms: 280.79333
  type: 'test'
  ...
# Subtest: live account switch rebuilds a missing member checkout
ok 13 - live account switch rebuilds a missing member checkout
  ---
  duration_ms: 246.146851
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=59 outcome=terminal-refusal
# Subtest: second-repository fetch failure rolls back the first repository
ok 14 - second-repository fetch failure rolls back the first repository
  ---
  duration_ms: 157.690367
  type: 'test'
  ...
# Subtest: per-repo git commits only in the selected member
ok 15 - per-repo git commits only in the selected member
  ---
  duration_ms: 193.648594
  type: 'test'
  ...
# Subtest: archive keeps a worktree whose WIP commit fails
ok 16 - archive keeps a worktree whose WIP commit fails
  ---
  duration_ms: 222.364952
  type: 'test'
  ...
# Subtest: project lead clones reconcile additions, removals and repointed aliases
ok 17 - project lead clones reconcile additions, removals and repointed aliases
  ---
  duration_ms: 406.290556
  type: 'test'
  ...
# Subtest: multi-repo agent refuses Windows bridge and routes tool discovery to primary
ok 18 - multi-repo agent refuses Windows bridge and routes tool discovery to primary
  ---
  duration_ms: 167.852569
  type: 'test'
  ...
# Subtest: multi-repo connectors use filtered primary MCP servers with primary cwd
ok 19 - multi-repo connectors use filtered primary MCP servers with primary cwd
  ---
  duration_ms: 2.530486
  type: 'test'
  ...
# Subtest: launch loads primary tools and reports secondary and Windows tools
ok 20 - launch loads primary tools and reports secondary and Windows tools
  ---
  duration_ms: 174.462855
  type: 'test'
  ...
# Subtest: thread branch rename handles multi-repo retries (12, 13, 14, 15)
ok 21 - thread branch rename handles multi-repo retries (12, 13, 14, 15)
  ---
  duration_ms: 478.941577
  type: 'test'
  ...
# Subtest: multi-repo starts use named base and ID-only fallback
ok 22 - multi-repo starts use named base and ID-only fallback
  ---
  duration_ms: 459.489466
  type: 'test'
  ...
# Subtest: members start from their own base and the records keep it
ok 23 - members start from their own base and the records keep it
  ---
  duration_ms: 308.542711
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=64 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=13 outcome=terminal-refusal
# Subtest: a missing base fails the start by name and leaves nothing behind
ok 24 - a missing base fails the start by name and leaves nothing behind
  ---
  duration_ms: 179.371444
  type: 'test'
  ...
# Subtest: git pr aims at the base, refuses another, and fetch reports a missing base
ok 25 - git pr aims at the base, refuses another, and fetch reports a missing base
  ---
  duration_ms: 425.021309
  type: 'test'
  ...
# Subtest: a lead start with no base is cut from the default the remote has now
ok 26 - a lead start with no base is cut from the default the remote has now
  ---
  duration_ms: 178.284919
  type: 'test'
  ...
# Subtest: each member of a multi-repo lead start follows its own remote default
ok 27 - each member of a multi-repo lead start follows its own remote default
  ---
  duration_ms: 226.021207
  type: 'test'
  ...
# wc-000000000001-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000001-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000001-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000001-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: native replacements take checkout ownership and merge and remove it in every build mode
    # Subtest: single unbound
    ok 1 - single unbound
      ---
      duration_ms: 157.06173
      type: 'test'
      ...
# wc-000000000002-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000002-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000002-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000002-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: single standalone
    ok 2 - single standalone
      ---
      duration_ms: 157.643315
      type: 'test'
      ...
# wc-000000000003-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000003-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000003-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000003-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: single comparison
    ok 3 - single comparison
      ---
      duration_ms: 157.920898
      type: 'test'
      ...
# wc-000000000004-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000004-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000004-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000004-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: group unbound
    ok 4 - group unbound
      ---
      duration_ms: 370.414466
      type: 'test'
      ...
# wc-000000000005-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000005-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000005-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000005-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: group standalone
    ok 5 - group standalone
      ---
      duration_ms: 369.173473
      type: 'test'
      ...
# wc-000000000006-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000006-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000006-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000006-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: group comparison
    ok 6 - group comparison
      ---
      duration_ms: 379.467427
      type: 'test'
      ...
    1..6
ok 28 - native replacements take checkout ownership and merge and remove it in every build mode
  ---
  duration_ms: 1689.801257
  type: 'test'
  ...
# wc-00000000000a-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000000a-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000000a-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: native replacement refuses unowned or changed checkouts before provisioning
    # Subtest: live worker
    ok 1 - live worker
      ---
      duration_ms: 2.05795
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: different branch
    ok 2 - different branch
      ---
      duration_ms: 1.532521
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: different thread
    ok 3 - different thread
      ---
      duration_ms: 1.702337
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: worktree marked removed
    ok 4 - worktree marked removed
      ---
      duration_ms: 1.304985
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
    # Subtest: never recorded
    ok 5 - never recorded
      ---
      duration_ms: 1.286529
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: verifier record on the same checkout
    ok 6 - verifier record on the same checkout
      ---
      duration_ms: 1.289084
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: different saved group
    ok 7 - different saved group
      ---
      duration_ms: 1.306297
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
    # Subtest: different saved member path
    ok 8 - different saved member path
      ---
      duration_ms: 1.561967
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=15 outcome=terminal-refusal
    # Subtest: missing member is never recreated
    ok 9 - missing member is never recreated
      ---
      duration_ms: 23.15716
      type: 'test'
      ...
    1..9
ok 29 - native replacement refuses unowned or changed checkouts before provisioning
  ---
  duration_ms: 346.760271
  type: 'test'
  ...
# wc-000000000015-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000015-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000015-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000015-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=23 outcome=failure
# Subtest: native role receipt recovery transfers checkout ownership after a restart
    # Subtest: unbound
    ok 1 - unbound
      ---
      duration_ms: 113.575237
      type: 'test'
      ...
# wc-000000000016-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000016-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000016-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000016-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=replacement elapsed_ms=65 outcome=failure
    # Subtest: comparison
    ok 2 - comparison
      ---
      duration_ms: 294.516983
      type: 'test'
      ...
    1..2
ok 30 - native role receipt recovery transfers checkout ownership after a restart
  ---
  duration_ms: 504.480021
  type: 'test'
  ...
# wc-00000000001e-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000001e-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000001e-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000001e-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=replacement elapsed_ms=67 outcome=failure
# Subtest: a refused native role receipt leaves ownership with the stopped worker
ok 31 - a refused native role receipt leaves ownership with the stopped worker
  ---
  duration_ms: 374.295291
  type: 'test'
  ...
# Subtest: terminal replacements keep checkout ownership with the original in one repo and transfer it in a group
    # Subtest: single
    ok 1 - single
      ---
      duration_ms: 64.334571
      type: 'test'
      ...
    # Subtest: group
    ok 2 - group
      ---
      duration_ms: 141.114235
      type: 'test'
      ...
    1..2
ok 32 - terminal replacements keep checkout ownership with the original in one repo and transfer it in a group
  ---
  duration_ms: 304.607476
  type: 'test'
  ...
# Subtest: a native worker without a command grant can still use an existing single checkout
ok 33 - a native worker without a command grant can still use an existing single checkout
  ---
  duration_ms: 180.072187
  type: 'test'
  ...
# wc-group-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-group-same: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-group-new-base: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: stopped native group lead reuses its workspace across a base change
ok 34 - stopped native group lead reuses its workspace across a base change
  ---
  duration_ms: 308.703105
  type: 'test'
  ...
# wc-group-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: stopped native group lead refuses an absent or changed saved workspace before provisioning
    # Subtest: no matching record
    ok 1 - no matching record
      ---
      duration_ms: 1.957967
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: changed group
    ok 2 - changed group
      ---
      duration_ms: 1.396039
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=15 outcome=terminal-refusal
    # Subtest: different branch
    ok 3 - different branch
      ---
      duration_ms: 26.521046
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=13 outcome=terminal-refusal
    # Subtest: missing member stays missing
    ok 4 - missing member stays missing
      ---
      duration_ms: 14.946322
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=14 outcome=terminal-refusal
    # Subtest: another repository on the right branch
    ok 5 - another repository on the right branch
      ---
      duration_ms: 32.042952
      type: 'test'
      ...
    # Subtest: direct flags still allow the terminal restart
    ok 6 - direct flags still allow the terminal restart
      ---
      duration_ms: 67.424672
      type: 'test'
      ...
    1..6
ok 35 - stopped native group lead refuses an absent or changed saved workspace before provisioning
  ---
  duration_ms: 317.606271
  type: 'test'
  ...
# wc-000000000033-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000033-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000033-shell: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: shell authority follows the saved grant and each group checkout
ok 36 - shell authority follows the saved grant and each group checkout
  ---
  duration_ms: 429.5677
  type: 'test'
  ...
# wc-000000000034-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000034-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000034-shell-route: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: researcher and drafter authorize shell without gaining git writes
ok 37 - researcher and drafter authorize shell without gaining git writes
  ---
  duration_ms: 200.426687
  type: 'test'
  ...
# wc-000000000035-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000035-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000035-image: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000035-other-image: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: granted sessions read their group images and temporary images without widening card sources
ok 38 - granted sessions read their group images and temporary images without widening card sources
  ---
  duration_ms: 406.832469
  type: 'test'
  ...
# wc-000000000036-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000036-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000036-verifier-pin: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: verifier shell reports launch pin and current commit in single and group checkouts
    # Subtest: single
    ok 1 - single
      ---
      duration_ms: 108.145867
      type: 'test'
      ...
# wc-000000000037-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000037-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000037-verifier-pin: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: group
    ok 2 - group
      ---
      duration_ms: 268.308926
      type: 'test'
      ...
    1..2
ok 39 - verifier shell reports launch pin and current commit in single and group checkouts
  ---
  duration_ms: 472.390267
  type: 'test'
  ...
# wc-000000000038-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000038-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000038-refusals: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: shell refuses changed records, builds and repositories
ok 40 - shell refuses changed records, builds and repositories
  ---
  duration_ms: 343.576869
  type: 'test'
  ...
# wc-000000000039-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000039-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000003a-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000003a-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000039-own-a: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000003a-own-b: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: two threads on one group authorize only their own workspace
ok 41 - two threads on one group authorize only their own workspace
  ---
  duration_ms: 583.871744
  type: 'test'
  ...
# wc-group-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: native group loads only the primary repository servers from its checkout
ok 42 - native group loads only the primary repository servers from its checkout
  ---
  duration_ms: 189.623765
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: terminal group lead restarts natively only in its saved workspace
    # Subtest: refuses changed group
    ok 1 - refuses changed group
      ---
      duration_ms: 2.128765
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: refuses changed folder
    ok 2 - refuses changed folder
      ---
      duration_ms: 1.299453
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: refuses changed branch
    ok 3 - refuses changed branch
      ---
      duration_ms: 1.175967
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=35 outcome=terminal-refusal
    # Subtest: refuses a missing member without creating it
    ok 4 - refuses a missing member without creating it
      ---
      duration_ms: 50.404057
      type: 'test'
      ...
# wc-group-handover: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: accepts an unpinned handover candidate
    ok 5 - accepts an unpinned handover candidate
      ---
      duration_ms: 55.719638
      type: 'test'
      ...
# wc-group-live: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: accepts a pinned live restart
    ok 6 - accepts a pinned live restart
      ---
      duration_ms: 50.436009
      type: 'test'
      ...
    1..6
ok 43 - terminal group lead restarts natively only in its saved workspace
  ---
  duration_ms: 340.100657
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=66 outcome=terminal-refusal
# Subtest: terminal assistant and project leads restart with their original special identity
ok 44 - terminal assistant and project leads restart with their original special identity
  ---
  duration_ms: 299.389861
  type: 'test'
  ...
# Subtest: group project lead uses native special tools after restart and starts a researcher
ok 45 - group project lead uses native special tools after restart and starts a researcher
  ---
  duration_ms: 1152.043675
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# wc-crashed-next: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: crashed terminal group lead restarts only when tmux confirms it absent
ok 46 - crashed terminal group lead restarts only when tmux confirms it absent
  ---
  duration_ms: 248.968359
  type: 'test'
  ...
# wc-plan-1-adopt: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: native group restart adopts only a matching terminal lead plan and preserves it across handover
    # Subtest: adopts a committed group plan
    ok 1 - adopts a committed group plan
      ---
      duration_ms: 183.565609
      type: 'test'
      ...
# wc-plan-2-idea: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: adopts an idea without a plan
    ok 2 - adopts an idea without a plan
      ---
      duration_ms: 168.399375
      type: 'test'
      ...
# wc-plan-3-handover: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-plan-mapper: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: a live handover passes the plan to its mapper
    ok 3 - a live handover passes the plan to its mapper
      ---
      duration_ms: 225.655941
      type: 'test'
      ...
# wc-plan-4-dropped: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-plan-4-later: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: a dropped handover leaves its assignment for a later start
    ok 4 - a dropped handover leaves its assignment for a later start
      ---
      duration_ms: 241.712795
      type: 'test'
      ...
    # Subtest: unadoptable plan logs and does not stop the lead
    ok 5 - unadoptable plan logs and does not stop the lead
      ---
      duration_ms: 151.475236
      type: 'test'
      ...
# wc-plan-6-other-assignment: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-plan-7-assigned: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-plan-7-changed-assignment: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=54 outcome=terminal-refusal
    # Subtest: a saved assignment from another checkout refuses the restart
    ok 6 - a saved assignment from another checkout refuses the restart
      ---
      duration_ms: 403.746914
      type: 'test'
      ...
# wc-plan-8-other: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: wc-plan-8-other: existing plan could not be adopted
    # Subtest: a live lead gives no plan to a start that is not its handover
    ok 7 - a live lead gives no plan to a start that is not its handover
      ---
      duration_ms: 156.192098
      type: 'test'
      ...
    1..7
ok 47 - native group restart adopts only a matching terminal lead plan and preserves it across handover
  ---
  duration_ms: 1629.516116
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43867
# Subtest: real-machine fixture tracks terminal lead liveness through start and stop
ok 48 - real-machine fixture tracks terminal lead liveness through start and stop
  ---
  duration_ms: 289.482205
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44023
# machine service listening on 127.0.0.1:40375
# Subtest: real-machine tmux fixtures keep sessions in separate roots
ok 49 - real-machine tmux fixtures keep sessions in separate roots
  ---
  duration_ms: 321.95419
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43709
# Subtest: planning input admits only a confirmed, saved plan of this thread
ok 50 - planning input admits only a confirmed, saved plan of this thread
  ---
  duration_ms: 412.438237
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38823
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-2 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# machine service listening on 127.0.0.1:40629
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# Subtest: a single-repo drafter starts detached at the input, may only report, and leaves nothing behind
ok 51 - a single-repo drafter starts detached at the input, may only report, and leaves nothing behind
  ---
  duration_ms: 402.02777
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45673
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=95 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=51 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-9 elapsed_ms=1 outcome=terminal-refusal
# Subtest: cancelling a start in flight retires it, and a replay joins it
ok 52 - cancelling a start in flight retires it, and a replay joins it
  ---
  duration_ms: 329.265664
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34227
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=38 outcome=terminal-refusal
# machine service listening on 127.0.0.1:41317
# Subtest: a plain stop, a failed launch and an interrupted start all clean up
ok 53 - a plain stop, a failed launch and an interrupted start all clean up
  ---
  duration_ms: 446.769281
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34691
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=69 outcome=terminal-refusal
# Subtest: a multi-repo drafter pins every repository at the admitted revisions
ok 54 - a multi-repo drafter pins every repository at the admitted revisions
  ---
  duration_ms: 614.037449
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33245
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=88 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-2 elapsed_ms=0 outcome=terminal-refusal
# Subtest: archiving settles a start in flight and refuses later ones
ok 55 - archiving settles a start in flight and refuses later ones
  ---
  duration_ms: 301.429443
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38653
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=88 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-2 elapsed_ms=0 outcome=terminal-refusal
# Subtest: a confirmed Archive retires a draft start in flight, removes its disposable checkout and refuses later ones
ok 56 - a confirmed Archive retires a draft start in flight, removes its disposable checkout and refuses later ones
  ---
  duration_ms: 337.957052
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46281
# machine service listening on 127.0.0.1:43029
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# Subtest: native drafter reports against a pinned checkout and retires after machine restart
ok 57 - native drafter reports against a pinned checkout and retires after machine restart
  ---
  duration_ms: 662.481665
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40759
# Subtest: protected switch lookup waits for durable readiness and retries a failed write
ok 58 - protected switch lookup waits for durable readiness and retries a failed write
  ---
  duration_ms: 352.707952
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37531
# Subtest: overlapping protected switch posts with the same ID admit one respawn
ok 59 - overlapping protected switch posts with the same ID admit one respawn
  ---
  duration_ms: 244.327482
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33485
# Subtest: HTTP switch validates requests, holds hooks, and deduplicates running and completed requests
ok 60 - HTTP switch validates requests, holds hooks, and deduplicates running and completed requests
  ---
  duration_ms: 208.556845
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39925
# machine service listening on 127.0.0.1:43279
# machine service listening on 127.0.0.1:44957
# Subtest: real launch preparation copies and resumes both providers without new worktrees or first messages
ok 61 - real launch preparation copies and resumes both providers without new worktrees or first messages
  ---
  duration_ms: 769.006396
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41661
# machine service listening on 127.0.0.1:46769
# machine service listening on 127.0.0.1:45747
# machine service listening on 127.0.0.1:39271
# Subtest: failure before respawn restores the record, emits failure and deduplicates failed requests
ok 62 - failure before respawn restores the record, emits failure and deduplicates failed requests
  ---
  duration_ms: 656.376409
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36147
# machine service listening on 127.0.0.1:46239
# machine service listening on 127.0.0.1:34527
# Subtest: failed relaunches use fatal stop cleanup and plain starts retain readiness behavior
ok 63 - failed relaunches use fatal stop cleanup and plain starts retain readiness behavior
  ---
  duration_ms: 448.512054
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34837
# machine service listening on 127.0.0.1:36523
# machine service listening on 127.0.0.1:40465
# Subtest: relaunch timeout wins over first-run prompts while recent relaunches and plain starts answer them
ok 64 - relaunch timeout wins over first-run prompts while recent relaunches and plain starts answer them
  ---
  duration_ms: 500.824965
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34103
# machine service listening on 127.0.0.1:40729
# machine service listening on 127.0.0.1:42127
# machine service listening on 127.0.0.1:32941
# machine service listening on 127.0.0.1:40709
# Subtest: protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
ok 65 - protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
  ---
  duration_ms: 1108.900028
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45663
# machine service listening on 127.0.0.1:45897
# Subtest: Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
ok 66 - Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
  ---
  duration_ms: 528.026886
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44113
# machine service listening on 127.0.0.1:36203
# machine service listening on 127.0.0.1:43413
# Subtest: protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
ok 67 - protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
  ---
  duration_ms: 408.757309
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43797
# machine service listening on 127.0.0.1:46311
# machine service listening on 127.0.0.1:35651
# machine: injected post-respawn disk write error
# Subtest: protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
ok 68 - protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
  ---
  duration_ms: 472.958866
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34899
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","trace_id":"79e0a36c-34b7-430c-b7f7-7591318d1a4c","bridge_started_at":"2026-12-29T04:09:24.278Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:09:24.287Z","receipt_source":"direct"}
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","delivery_id":"81d4b7d6-d988-4f11-9876-c656a652c00f","trace_id":"79e0a36c-34b7-430c-b7f7-7591318d1a4c","bridge_started_at":"2026-12-29T04:09:24.278Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:09:24.289Z","receipt_source":"raw-spool"}
# Subtest: ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
ok 69 - ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
  ---
  duration_ms: 260.27373
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39781
# Subtest: protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
ok 70 - protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
  ---
  duration_ms: 196.782167
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45425
# machine service listening on 127.0.0.1:34909
# machine service listening on 127.0.0.1:37439
# Subtest: restart from durable acceptance before launch and again after durable readiness
ok 71 - restart from durable acceptance before launch and again after durable readiness
  ---
  duration_ms: 308.424524
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43489
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=4 outcome=failure
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 72 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 59.296574
  type: 'test'
  ...
1..72
# tests 112
# suites 0
# pass 112
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19232.620773
```

### `node --test machine/test/harness-install.test.js machine/test/native-providers.test.js`

```text
TAP version 13
# Subtest: detached install routes persist through service restart and validate
ok 1 - detached install routes persist through service restart and validate
  ---
  duration_ms: 820.488135
  type: 'test'
  ...
# Subtest: full node version comparison
ok 2 - full node version comparison
  ---
  duration_ms: 0.228528
  type: 'test'
  ...
# Subtest: Codex from its own installer is managed and updates itself, other installs keep the npm recipe
ok 3 - Codex from its own installer is managed and updates itself, other installs keep the npm recipe
  ---
  duration_ms: 278.980119
  type: 'test'
  ...
# Subtest: slow Kimi CLI lookup is stopped by the install limit
ok 4 - slow Kimi CLI lookup is stopped by the install limit
  ---
  duration_ms: 272.636124
  type: 'test'
  ...
# Subtest: missing step program reports exit code 1
ok 5 - missing step program reports exit code 1
  ---
  duration_ms: 65.084689
  type: 'test'
  ...
# Subtest: npm recipe checks PATH Node 20.19.0
ok 6 - npm recipe checks PATH Node 20.19.0
  ---
  duration_ms: 61.097938
  type: 'test'
  ...
# Subtest: npm recipe checks PATH Node 22.19.0
ok 7 - npm recipe checks PATH Node 22.19.0
  ---
  duration_ms: 63.54278
  type: 'test'
  ...
# Subtest: npm recipe checks PATH Node invalid
ok 8 - npm recipe checks PATH Node invalid
  ---
  duration_ms: 61.416059
  type: 'test'
  ...
# Subtest: failure explanations use the full log and recipe reason
ok 9 - failure explanations use the full log and recipe reason
  ---
  duration_ms: 600.733919
  type: 'test'
  ...
# Subtest: cancel and timeout stop recipe groups, including after restart
ok 10 - cancel and timeout stop recipe groups, including after restart
  ---
  duration_ms: 3067.46846
  type: 'test'
  ...
# Subtest: kimi matches ACP terminal evidence and declines unsupported requests
ok 11 - kimi matches ACP terminal evidence and declines unsupported requests
  ---
  duration_ms: 16.997379
  type: 'test'
  ...
# Subtest: agy matches ACP terminal evidence and declines unsupported requests
ok 12 - agy matches ACP terminal evidence and declines unsupported requests
  ---
  duration_ms: 3.518482
  type: 'test'
  ...
# Subtest: Pi preserves streaming corrections and distinguishes handled input from a running turn
ok 13 - Pi preserves streaming corrections and distinguishes handled input from a running turn
  ---
  duration_ms: 2.417359
  type: 'test'
  ...
# Subtest: Claude requires matching UUIDs and handles two echoes before one result
ok 14 - Claude requires matching UUIDs and handles two echoes before one result
  ---
  duration_ms: 3.269013
  type: 'test'
  ...
# Subtest: kimi ACP scopes one-time approvals in auto
ok 15 - kimi ACP scopes one-time approvals in auto
  ---
  duration_ms: 1.778223
  type: 'test'
  ...
# Subtest: kimi ACP scopes one-time approvals in bypass
ok 16 - kimi ACP scopes one-time approvals in bypass
  ---
  duration_ms: 0.504758
  type: 'test'
  ...
# Subtest: agy ACP scopes one-time approvals in auto
ok 17 - agy ACP scopes one-time approvals in auto
  ---
  duration_ms: 0.554203
  type: 'test'
  ...
# Subtest: agy ACP scopes one-time approvals in bypass
ok 18 - agy ACP scopes one-time approvals in bypass
  ---
  duration_ms: 0.456797
  type: 'test'
  ...
# Subtest: kimi separates progress before a tool from the final streamed answer
ok 19 - kimi separates progress before a tool from the final streamed answer
  ---
  duration_ms: 0.813732
  type: 'test'
  ...
# Subtest: agy separates progress before a tool from the final streamed answer
ok 20 - agy separates progress before a tool from the final streamed answer
  ---
  duration_ms: 0.701006
  type: 'test'
  ...
# Subtest: Pi leaves the default thinking level to the CLI and checks explicit levels at startup and resume
ok 21 - Pi leaves the default thinking level to the CLI and checks explicit levels at startup and resume
  ---
  duration_ms: 0.637724
  type: 'test'
  ...
# Subtest: Claude binds typed authentication failures to one failed turn and ignores error prose
ok 22 - Claude binds typed authentication failures to one failed turn and ignores error prose
  ---
  duration_ms: 0.449382
  type: 'test'
  ...
# Subtest: kimi scratch profiles bind the selected role to scoped tools without enabling writes or special roles
ok 23 - kimi scratch profiles bind the selected role to scoped tools without enabling writes or special roles
  ---
  duration_ms: 15.550912
  type: 'test'
  ...
# Subtest: agy scratch profiles bind the selected role to scoped tools without enabling writes or special roles
ok 24 - agy scratch profiles bind the selected role to scoped tools without enabling writes or special roles
  ---
  duration_ms: 5.70629
  type: 'test'
  ...
# Subtest: pi scratch profiles bind the selected role to scoped tools without enabling writes or special roles
ok 25 - pi scratch profiles bind the selected role to scoped tools without enabling writes or special roles
  ---
  duration_ms: 6.54487
  type: 'test'
  ...
# Subtest: claude scratch profiles bind the selected role to scoped tools without enabling writes or special roles
ok 26 - claude scratch profiles bind the selected role to scoped tools without enabling writes or special roles
  ---
  duration_ms: 6.386385
  type: 'test'
  ...
# Subtest: machine native pilot parses local options and refuses ambiguous scopes
ok 27 - machine native pilot parses local options and refuses ambiguous scopes
  ---
  duration_ms: 112.668954
  type: 'test'
  ...
# Subtest: multi-repository planning requires the complete local group and matching native parent
ok 28 - multi-repository planning requires the complete local group and matching native parent
  ---
  duration_ms: 4.742851
  type: 'test'
  ...
# Subtest: Antigravity requires the exact model and effort advertised by ACP
ok 29 - Antigravity requires the exact model and effort advertised by ACP
  ---
  duration_ms: 0.89113
  type: 'test'
  ...
# Subtest: Kimi waits for the exact ACP config option before accepting a pinned model
ok 30 - Kimi waits for the exact ACP config option before accepting a pinned model
  ---
  duration_ms: 0.798252
  type: 'test'
  ...
# Subtest: native Antigravity uses the exact local ACP transcript and rejects a linked file
ok 31 - native Antigravity uses the exact local ACP transcript and rejects a linked file
  ---
  duration_ms: 2.998044
  type: 'test'
  ...
# Subtest: Pi only offers the original handoff tools during a private handoff
ok 32 - Pi only offers the original handoff tools during a private handoff
  ---
  duration_ms: 4.060422
  type: 'test'
  ...
# Subtest: strict enrollment follows native parents and keeps other projects outside the pilot
ok 33 - strict enrollment follows native parents and keeps other projects outside the pilot
  ---
  duration_ms: 0.335544
  type: 'test'
  ...
# Subtest: the document pilot grants only role-specific paths and a single local plan
ok 34 - the document pilot grants only role-specific paths and a single local plan
  ---
  duration_ms: 0.851845
  type: 'test'
  ...
# Subtest: enrolled projects stay separate across native starts, descendants and restart discovery
ok 35 - enrolled projects stay separate across native starts, descendants and restart discovery
  ---
  duration_ms: 7.008188
  type: 'test'
  ...
# Subtest: installed runtime ignores old blocks and preserves explicit startup options
ok 36 - installed runtime ignores old blocks and preserves explicit startup options
  ---
  duration_ms: 0.514929
  type: 'test'
  ...
# Subtest: automatic Wheelchair calls cover scoped reads and internal receipts only
ok 37 - automatic Wheelchair calls cover scoped reads and internal receipts only
  ---
  duration_ms: 0.164005
  type: 'test'
  ...
# Subtest: a detached ACP runner can finish a routine request after the machine upgrades
ok 38 - a detached ACP runner can finish a routine request after the machine upgrades
  ---
  duration_ms: 1.839209
  type: 'test'
  ...
# Subtest: special roles do not bypass planning or guarded admission
ok 39 - special roles do not bypass planning or guarded admission
  ---
  duration_ms: 0.216786
  type: 'test'
  ...
# Subtest: special restarts require the marked kind and project of an exact native source
ok 40 - special restarts require the marked kind and project of an exact native source
  ---
  duration_ms: 15.238443
  type: 'test'
  ...
# Subtest: native adapters accept newer same-major CLI versions and reject older or next-major versions
ok 41 - native adapters accept newer same-major CLI versions and reject older or next-major versions
  ---
  duration_ms: 1.874066
  type: 'test'
  ...
# Subtest: agy and kimi ACP observe unscoped, scoped, post-refusal text and cancelled stopReason accurately
ok 42 - agy and kimi ACP observe unscoped, scoped, post-refusal text and cancelled stopReason accurately
  ---
  duration_ms: 1.522471
  type: 'test'
  ...
# Subtest: Claude reports active assistant text without changing events
ok 43 - Claude reports active assistant text without changing events
  ---
  duration_ms: 0.674916
  type: 'test'
  ...
# Subtest: Codex reports active agent messages without changing events
ok 44 - Codex reports active agent messages without changing events
  ---
  duration_ms: 0.721104
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39125
# Subtest: claude refreshed version reaches native launch
ok 45 - claude refreshed version reaches native launch
  ---
  duration_ms: 676.788713
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40723
# Subtest: kimi refreshed version reaches native launch
ok 46 - kimi refreshed version reaches native launch
  ---
  duration_ms: 495.708534
  type: 'test'
  ...
# Subtest: a group that differs only in its bases keeps native lead, helper, worker and verifier selection
ok 47 - a group that differs only in its bases keeps native lead, helper, worker and verifier selection
  ---
  duration_ms: 2.712435
  type: 'test'
  ...
# Subtest: the worker edit tool accepts a group that differs only in its bases and no other group
ok 48 - the worker edit tool accepts a group that differs only in its bases and no other group
  ---
  duration_ms: 116.958255
  type: 'test'
  ...
# Subtest: a live multi-repository lead keeps its documents when a base changes, and not when a path does
ok 49 - a live multi-repository lead keeps its documents when a base changes, and not when a path does
  ---
  duration_ms: 90.84831
  type: 'test'
  ...
# Subtest: command access follows enrollment, modes, and terminal access
ok 50 - command access follows enrollment, modes, and terminal access
  ---
  duration_ms: 0.608117
  type: 'test'
  ...
# Subtest: enrolled groups admit granted builds and bind each checkout to the parent
ok 51 - enrolled groups admit granted builds and bind each checkout to the parent
  ---
  duration_ms: 2.21455
  type: 'test'
  ...
# Subtest: installed runtime ignores legacy sandbox and group settings on every platform
ok 52 - installed runtime ignores legacy sandbox and group settings on every platform
  ---
  duration_ms: 0.097437
  type: 'test'
  ...
# Subtest: registered group leads remain discoverable without a member list
ok 53 - registered group leads remain discoverable without a member list
  ---
  duration_ms: 3.265276
  type: 'test'
  ...
# Subtest: disabling build merges preserves comparison sub-lead admission by provider
ok 54 - disabling build merges preserves comparison sub-lead admission by provider
  ---
  duration_ms: 0.429034
  type: 'test'
  ...
# Subtest: Pi terminal reviewer arguments remain unchanged without native runtime
ok 55 - Pi terminal reviewer arguments remain unchanged without native runtime
  ---
  duration_ms: 4.781596
  type: 'test'
  ...
# Subtest: native adapters own exactly the granted file and web tools
ok 56 - native adapters own exactly the granted file and web tools
  ---
  duration_ms: 0.214392
  type: 'test'
  ...
# Subtest: Claude and Pi launch with exactly their granted tools and preserve ungranted arguments
ok 57 - Claude and Pi launch with exactly their granted tools and preserve ungranted arguments
  ---
  duration_ms: 1.39671
  type: 'test'
  ...
# Subtest: kimi approves exact recorded own tools and refuses other names
ok 58 - kimi approves exact recorded own tools and refuses other names
  ---
  duration_ms: 0.616483
  type: 'test'
  ...
# Subtest: kimi own tool permissions require the matching active call exactly once
ok 59 - kimi own tool permissions require the matching active call exactly once
  ---
  duration_ms: 0.287672
  type: 'test'
  ...
# Subtest: kimi refuses own tools without a grant
ok 60 - kimi refuses own tools without a grant
  ---
  duration_ms: 0.1873
  type: 'test'
  ...
# Subtest: kimi releases finished calls and keeps an open call
ok 61 - kimi releases finished calls and keeps an open call
  ---
  duration_ms: 3.727954
  type: 'test'
  ...
# Subtest: kimi completed update delivers the user-approved Wheelchair tool receipt
ok 62 - kimi completed update delivers the user-approved Wheelchair tool receipt
  ---
  duration_ms: 0.293584
  type: 'test'
  ...
# Subtest: kimi names own tools correctly for manual review
ok 63 - kimi names own tools correctly for manual review
  ---
  duration_ms: 0.20837
  type: 'test'
  ...
# Subtest: agy approves exact recorded own tools and refuses other names
ok 64 - agy approves exact recorded own tools and refuses other names
  ---
  duration_ms: 0.314484
  type: 'test'
  ...
# Subtest: agy own tool permissions require the matching active call exactly once
ok 65 - agy own tool permissions require the matching active call exactly once
  ---
  duration_ms: 0.197118
  type: 'test'
  ...
# Subtest: agy refuses own tools without a grant
ok 66 - agy refuses own tools without a grant
  ---
  duration_ms: 0.149426
  type: 'test'
  ...
# Subtest: agy releases finished calls and keeps an open call
ok 67 - agy releases finished calls and keeps an open call
  ---
  duration_ms: 3.734988
  type: 'test'
  ...
# Subtest: agy completed update delivers the user-approved Wheelchair tool receipt
ok 68 - agy completed update delivers the user-approved Wheelchair tool receipt
  ---
  duration_ms: 0.246273
  type: 'test'
  ...
# Subtest: agy names own tools correctly for manual review
ok 69 - agy names own tools correctly for manual review
  ---
  duration_ms: 0.199212
  type: 'test'
  ...
# Subtest: Claude passes the saved compaction limit for new and resumed conversations
ok 70 - Claude passes the saved compaction limit for new and resumed conversations
  ---
  duration_ms: 0.366062
  type: 'test'
  ...
# Subtest: Codex combines compaction with existing thread configuration
ok 71 - Codex combines compaction with existing thread configuration
  ---
  duration_ms: 0.956956
  type: 'test'
  ...
# Subtest: Claude sends project servers by descriptor and grants their resources
ok 72 - Claude sends project servers by descriptor and grants their resources
  ---
  duration_ms: 0.42732
  type: 'test'
  ...
# Subtest: Codex includes project servers in both start and resume configuration
ok 73 - Codex includes project servers in both start and resume configuration
  ---
  duration_ms: 0.214803
  type: 'test'
  ...
# Subtest: Antigravity delivers and approves only recorded project server calls
ok 74 - Antigravity delivers and approves only recorded project server calls
  ---
  duration_ms: 0.931036
  type: 'test'
  ...
# Subtest: Antigravity labels refused project calls safely
ok 75 - Antigravity labels refused project calls safely
  ---
  duration_ms: 0.368437
  type: 'test'
  ...
# Subtest: Codex merges native project servers with worker sandbox configuration
ok 76 - Codex merges native project servers with worker sandbox configuration
  ---
  duration_ms: 0.167271
  type: 'test'
  ...
# Subtest: Kimi keeps its existing refusal label for ACP calls
ok 77 - Kimi keeps its existing refusal label for ACP calls
  ---
  duration_ms: 0.227647
  type: 'test'
  ...
# Subtest: native start discovery follows project enrollment and provider grants
ok 78 - native start discovery follows project enrollment and provider grants
  ---
  duration_ms: 4.340279
  type: 'test'
  ...
# Subtest: start availability and preflight share settings across roles and grants
ok 79 - start availability and preflight share settings across roles and grants
  ---
  duration_ms: 41.089702
  type: 'test'
  ...
# Subtest: Kimi ACP advertises and maps report steering without ending the prompt
ok 80 - Kimi ACP advertises and maps report steering without ending the prompt
  ---
  duration_ms: 1.357215
  type: 'test'
  ...
# Subtest: installed transport follows the switch for leads and the recorded starter for helpers
ok 81 - installed transport follows the switch for leads and the recorded starter for helpers
  ---
  duration_ms: 3.298891
  type: 'test'
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:35759
# Subtest: transport route authenticates and saves before changing the active setting
ok 82 - transport route authenticates and saves before changing the active setting
  ---
  duration_ms: 160.15992
  type: 'test'
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:34361
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: real starts keep their chosen transport across a switch and fence older native leads
ok 83 - real starts keep their chosen transport across a switch and fence older native leads
  ---
  duration_ms: 597.040391
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34509
# wc-bb11cc22dd33-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: a machine with no legacy block starts a lead without a terminal
ok 84 - a machine with no legacy block starts a lead without a terminal
  ---
  duration_ms: 287.011159
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35319
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: a terminal lead waits for an earlier native start and a retry joins it
ok 85 - a terminal lead waits for an earlier native start and a retry joins it
  ---
  duration_ms: 165.080572
  type: 'test'
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:42599
# Subtest: explicit native startup options override the switch and retain optional terminal fallback
ok 86 - explicit native startup options override the switch and retain optional terminal fallback
  ---
  duration_ms: 247.227463
  type: 'test'
  ...
# Subtest: Claude helper frames count as activity but never alter the lead turn
ok 87 - Claude helper frames count as activity but never alter the lead turn
  ---
  duration_ms: 0.90164
  type: 'test'
  ...
# Subtest: Kimi binds a renamed helper to its first title and original arguments
ok 88 - Kimi binds a renamed helper to its first title and original arguments
  ---
  duration_ms: 0.43243
  type: 'test'
  ...
# Subtest: Antigravity approves only its exact helper name
ok 89 - Antigravity approves only its exact helper name
  ---
  duration_ms: 0.338329
  type: 'test'
  ...
# Subtest: Codex stops active and late helpers when the lead interrupts
ok 90 - Codex stops active and late helpers when the lead interrupts
  ---
  duration_ms: 0.712487
  type: 'test'
  ...
# Subtest: Codex stops active and late helpers when the lead completeds
ok 91 - Codex stops active and late helpers when the lead completeds
  ---
  duration_ms: 0.199102
  type: 'test'
  ...
# Subtest: Pi reviewer and assistant keep their existing tool profiles
ok 92 - Pi reviewer and assistant keep their existing tool profiles
  ---
  duration_ms: 0.555666
  type: 'test'
  ...
# Subtest: ACP personal server permissions use passed names and exact doubled suffixes
ok 93 - ACP personal server permissions use passed names and exact doubled suffixes
  ---
  duration_ms: 1.708198
  type: 'test'
  ...
# Subtest: Pi offers MCP and codemode only to full access and disables MCP for reviewers
ok 94 - Pi offers MCP and codemode only to full access and disables MCP for reviewers
  ---
  duration_ms: 0.65094
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40049
# Subtest: native mapper and reviewer launch with personal servers but no project servers
ok 95 - native mapper and reviewer launch with personal servers but no project servers
  ---
  duration_ms: 1136.601266
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37031
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=44 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=43 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=47 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=46 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=126 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=35 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=36 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=2 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=8 outcome=terminal-refusal
# Subtest: agents that can load personal servers start with the service environment, without their own sign-in variables
ok 96 - agents that can load personal servers start with the service environment, without their own sign-in variables
  ---
  duration_ms: 531.276487
  type: 'test'
  ...
# Subtest: Antigravity compacts once at the limit after emitting its reply and before settling
ok 97 - Antigravity compacts once at the limit after emitting its reply and before settling
  ---
  duration_ms: 0.737736
  type: 'test'
  ...
# Subtest: Antigravity skips compaction without a qualifying completed turn or limit
ok 98 - Antigravity skips compaction without a qualifying completed turn or limit
  ---
  duration_ms: 1.052269
  type: 'test'
  ...
# Subtest: Antigravity suppresses compaction updates and refuses its permissions
ok 99 - Antigravity suppresses compaction updates and refuses its permissions
  ---
  duration_ms: 0.275529
  type: 'test'
  ...
# Subtest: Interrupt during compaction cancels once and keeps the original completed result
ok 100 - Interrupt during compaction cancels once and keeps the original completed result
  ---
  duration_ms: 0.197569
  type: 'test'
  ...
# Subtest: Antigravity ignores failed or unusual compaction replies and accepts the next turn
ok 101 - Antigravity ignores failed or unusual compaction replies and accepts the next turn
  ---
  duration_ms: 0.323381
  type: 'test'
  ...
# Subtest: Compaction timeout cancels, settles after grace and ignores a late reply
ok 102 - Compaction timeout cancels, settles after grace and ignores a late reply
  ---
  duration_ms: 0.351995
  type: 'test'
  ...
# Subtest: Kimi never compacts with an Antigravity compaction limit
ok 103 - Kimi never compacts with an Antigravity compaction limit
  ---
  duration_ms: 0.17216
  type: 'test'
  ...
1..103
# tests 103
# suites 0
# pass 103
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5352.877948
```

### `bash machine/test/run.sh`

```text
TAP version 13
# Subtest: exhausted windows and expired resets choose a future reset
ok 1 - exhausted windows and expired resets choose a future reset
  ---
  duration_ms: 1.223177
  type: 'test'
  ...
# Subtest: adapters seed account files and locate transcripts
ok 2 - adapters seed account files and locate transcripts
  ---
  duration_ms: 6.50299
  type: 'test'
  ...
# Subtest: Codex rollout fixture maps windows by their lengths
ok 3 - Codex rollout fixture maps windows by their lengths
  ---
  duration_ms: 0.659385
  type: 'test'
  ...
# Subtest: Claude failure hooks and status line survive an offline service
ok 4 - Claude failure hooks and status line survive an offline service
  ---
  duration_ms: 89.435016
  type: 'test'
  ...
# Subtest: captured login screens parse wrapped URLs and device codes
ok 5 - captured login screens parse wrapped URLs and device codes
  ---
  duration_ms: 0.73496
  type: 'test'
  ...
# Subtest: seed links instruction files and preserves existing Codex configuration
ok 6 - seed links instruction files and preserves existing Codex configuration
  ---
  duration_ms: 0.612214
  type: 'test'
  ...
# Subtest: Codex maps both quota windows and reached flag
ok 7 - Codex maps both quota windows and reached flag
  ---
  duration_ms: 0.202468
  type: 'test'
  ...
# Subtest: Antigravity screens, hooks, binding and command
ok 8 - Antigravity screens, hooks, binding and command
  ---
  duration_ms: 2.958688
  type: 'test'
  ...
# Subtest: Antigravity hooks merge atomically and reject invalid JSON
ok 9 - Antigravity hooks merge atomically and reject invalid JSON
  ---
  duration_ms: 1.481173
  type: 'test'
  ...
# Subtest: Antigravity hook spools using the session environment
ok 10 - Antigravity hook spools using the session environment
  ---
  duration_ms: 223.73595
  type: 'test'
  ...
# Subtest: Claude idle usage parses windows, resets and rollover
ok 11 - Claude idle usage parses windows, resets and rollover
  ---
  duration_ms: 16.628651
  type: 'test'
  ...
# Subtest: Codex idle usage maps rate limit response
ok 12 - Codex idle usage maps rate limit response
  ---
  duration_ms: 0.488839
  type: 'test'
  ...
# Subtest: Antigravity usage parses Gemini model limits and ignores epoch resets
ok 13 - Antigravity usage parses Gemini model limits and ignores epoch resets
  ---
  duration_ms: 0.395489
  type: 'test'
  ...
# Subtest: Antigravity sign-in evidence survives restart and advances only on distinct positive transitions
ok 14 - Antigravity sign-in evidence survives restart and advances only on distinct positive transitions
  ---
  duration_ms: 1.28201
  type: 'test'
  ...
# Subtest: authenticated split usage and catalog routes retain legacy response and probe generation
ok 15 - authenticated split usage and catalog routes retain legacy response and probe generation
  ---
  duration_ms: 142.97508
  type: 'test'
  ...
# Subtest: machine login challenge survives restart and completed login advances generation once
ok 16 - machine login challenge survives restart and completed login advances generation once
  ---
  duration_ms: 22.875638
  type: 'test'
  ...
# Subtest: adapters report only loaded project entries and classify original transports
ok 17 - adapters report only loaded project entries and classify original transports
  ---
  duration_ms: 10.874518
  type: 'test'
  ...
# Subtest: Codex reports no loaded entries when its override budget is exceeded
ok 18 - Codex reports no loaded entries when its override budget is exceeded
  ---
  duration_ms: 0.761391
  type: 'test'
  ...
# Subtest: fresh Antigravity start sends fixed model and effort to tmux while retaining requested effort
ok 19 - fresh Antigravity start sends fixed model and effort to tmux while retaining requested effort
  ---
  duration_ms: 48.409799
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=attempt-one elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-one elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-one elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-one elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-one elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-two elapsed_ms=0 outcome=terminal-refusal
# Subtest: service round trip fences stale admissions, retains accepted receipt, and retires safely
ok 20 - service round trip fences stale admissions, retains accepted receipt, and retires safely
  ---
  duration_ms: 398.426403
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: a catalog-named opaque model that disappears is refused as unavailable before any process, then admitted when it returns
ok 21 - a catalog-named opaque model that disappears is refused as unavailable before any process, then admitted when it returns
  ---
  duration_ms: 46.39868
  type: 'test'
  ...
# Subtest: a held model listing leaves the machine responsive to another HTTP request
ok 22 - a held model listing leaves the machine responsive to another HTTP request
  ---
  duration_ms: 73.589458
  type: 'test'
  ...
# Subtest: read-only status probes preserve signed-out results and reject an obsolete observation
ok 23 - read-only status probes preserve signed-out results and reject an obsolete observation
  ---
  duration_ms: 32.647181
  type: 'test'
  ...
# Subtest: split pools preserve valid sibling windows and distinguish absence and invalidity
ok 24 - split pools preserve valid sibling windows and distinguish absence and invalidity
  ---
  duration_ms: 1.519365
  type: 'test'
  ...
# Subtest: catalog uses authoritative refresh contract and preserves known empty
ok 25 - catalog uses authoritative refresh contract and preserves known empty
  ---
  duration_ms: 15.079137
  type: 'test'
  ...
# Subtest: split probe executes once and returns both pools while legacy shape remains
ok 26 - split probe executes once and returns both pools while legacy shape remains
  ---
  duration_ms: 6.312403
  type: 'test'
  ...
# Subtest: paste cleanup and failed Enter preserve ownership
ok 27 - paste cleanup and failed Enter preserve ownership
  ---
  duration_ms: 26.417054
  type: 'test'
  ...
# Subtest: working footer, transcript and turn hook confirm acceptance
ok 28 - working footer, transcript and turn hook confirm acceptance
  ---
  duration_ms: 13.038781
  type: 'test'
  ...
# Subtest: pending paste retries Enter and resumes only matching text
ok 29 - pending paste retries Enter and resumes only matching text
  ---
  duration_ms: 10.540948
  type: 'test'
  ...
# Subtest: dropped retry, exhaustion, inconclusive and idempotency
ok 30 - dropped retry, exhaustion, inconclusive and idempotency
  ---
  duration_ms: 12.672259
  type: 'test'
  ...
# machine: session did not accept submitted message
# Subtest: readiness serializes, retains startup prompt and recovers from stuck
ok 31 - readiness serializes, retains startup prompt and recovers from stuck
  ---
  duration_ms: 10.696025
  type: 'test'
  ...
# Subtest: a turn that starts after a dropped verdict counts as delivered and is never pasted twice
ok 32 - a turn that starts after a dropped verdict counts as delivered and is never pasted twice
  ---
  duration_ms: 656.066816
  type: 'test'
  ...
# Subtest: busy shortcut and serialized queue survive failures
ok 33 - busy shortcut and serialized queue survive failures
  ---
  duration_ms: 7.849092
  type: 'test'
  ...
# Subtest: raw Enter tracks only a nonempty input
ok 34 - raw Enter tracks only a nonempty input
  ---
  duration_ms: 5.334908
  type: 'test'
  ...
# Subtest: idle recovery claims a finished turn and ignores duplicate stop
ok 35 - idle recovery claims a finished turn and ignores duplicate stop
  ---
  duration_ms: 8.239983
  type: 'test'
  ...
# Subtest: idle timer resets for busy, drafts, prompts, submits and incomplete turns
ok 36 - idle timer resets for busy, drafts, prompts, submits and incomplete turns
  ---
  duration_ms: 7.313935
  type: 'test'
  ...
# Subtest: scrollback working text and unrecognized baselines do not imply acceptance
ok 37 - scrollback working text and unrecognized baselines do not imply acceptance
  ---
  duration_ms: 17.033938
  type: 'test'
  ...
# Subtest: unreadable and shrinking bound transcripts return inconclusive
ok 38 - unreadable and shrinking bound transcripts return inconclusive
  ---
  duration_ms: 9.57805
  type: 'test'
  ...
# Subtest: unbound role scrollback accepts and submit HTTP route resumes pending Enter
ok 39 - unbound role scrollback accepts and submit HTTP route resumes pending Enter
  ---
  duration_ms: 61.221845
  type: 'test'
  ...
# Subtest: mid-turn busy pending text retries Enter without another paste
ok 40 - mid-turn busy pending text retries Enter without another paste
  ---
  duration_ms: 9.625542
  type: 'test'
  ...
# Subtest: mid-turn Stop with pending composer retries Enter (bound)
ok 41 - mid-turn Stop with pending composer retries Enter (bound)
  ---
  duration_ms: 6.472079
  type: 'test'
  ...
# Subtest: mid-turn Stop with pending composer retries Enter (unbound)
ok 42 - mid-turn Stop with pending composer retries Enter (unbound)
  ---
  duration_ms: 7.558264
  type: 'test'
  ...
# Subtest: mid-turn Stop with dropped composer re-pastes
ok 43 - mid-turn Stop with dropped composer re-pastes
  ---
  duration_ms: 7.629481
  type: 'test'
  ...
# Subtest: failed retry Enter retains ownership for the next mid-turn submit
ok 44 - failed retry Enter retains ownership for the next mid-turn submit
  ---
  duration_ms: 7.135614
  type: 'test'
  ...
# Subtest: busy normal submit and raw Enter preserve existing behavior
ok 45 - busy normal submit and raw Enter preserve existing behavior
  ---
  duration_ms: 5.858682
  type: 'test'
  ...
# Subtest: exact post-baseline input is submit evidence
ok 46 - exact post-baseline input is submit evidence
  ---
  duration_ms: 41.991181
  type: 'test'
  ...
# Subtest: accepted delivery without the exact input carries no evidence
ok 47 - accepted delivery without the exact input carries no evidence
  ---
  duration_ms: 70.636512
  type: 'test'
  ...
# Subtest: duplicate replays evidence only for the same id and text
ok 48 - duplicate replays evidence only for the same id and text
  ---
  duration_ms: 12.932878
  type: 'test'
  ...
# Subtest: legacy proof remains separate from enrolled lead input
ok 49 - legacy proof remains separate from enrolled lead input
  ---
  duration_ms: 6.745795
  type: 'test'
  ...
# Subtest: agy leadInputComposer and observeTerminalState cover idle, draft, pasteIndicator, and permission prompt
ok 50 - agy leadInputComposer and observeTerminalState cover idle, draft, pasteIndicator, and permission prompt
  ---
  duration_ms: 0.727406
  type: 'test'
  ...
# Subtest: Antigravity receipt evidence compares the complete message including quoted wrapper tags
ok 51 - Antigravity receipt evidence compares the complete message including quoted wrapper tags
  ---
  duration_ms: 5.873891
  type: 'test'
  ...
# Subtest: agy leadInputBoundary, leadInputEvidence (with text_fingerprint), leadInputTurn, and leadInputCompletion
ok 52 - agy leadInputBoundary, leadInputEvidence (with text_fingerprint), leadInputTurn, and leadInputCompletion
  ---
  duration_ms: 1.961915
  type: 'test'
  ...
# Subtest: idle initialize correlates Antigravity after launch binding
ok 53 - idle initialize correlates Antigravity after launch binding
  ---
  duration_ms: 0.699342
  type: 'test'
  ...
# Subtest: agy leadInputCompletion defers Stop with continuationActive false while pane is working and completes once idle footer is shown
ok 54 - agy leadInputCompletion defers Stop with continuationActive false while pane is working and completes once idle footer is shown
  ---
  duration_ms: 0.72936
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-1330559961f2.slice
# machine service listening on 127.0.0.1:46637
# machine: screen startup cleanup failed: wcscreen-1330559961f2.slice
# machine service listening on 127.0.0.1:33337
# Subtest: stopped initialization uses the staged full Stop echo only with a complete matching turn
ok 55 - stopped initialization uses the staged full Stop echo only with a complete matching turn
  ---
  duration_ms: 182.249748
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-36813e5007d0.slice
# machine service listening on 127.0.0.1:45881
# machine: screen startup cleanup failed: wcscreen-36813e5007d0.slice
# machine service listening on 127.0.0.1:34865
# Subtest: archived result recovery requires an exact final turn, a stopped pane and no outstanding Stop
ok 56 - archived result recovery requires an exact final turn, a stopped pane and no outstanding Stop
  ---
  duration_ms: 56.34145
  type: 'test'
  ...
# Subtest: aside turns use isolated CLI commands and persist their outcomes
ok 57 - aside turns use isolated CLI commands and persist their outcomes
  ---
  duration_ms: 3242.18992
  type: 'test'
  ...
# Subtest: recovery kills matching and marker-only process groups before failing
ok 58 - recovery kills matching and marker-only process groups before failing
  ---
  duration_ms: 2.632161
  type: 'test'
  ...
# Subtest: recovery kills real detached groups, including a marker-only process
ok 59 - recovery kills real detached groups, including a marker-only process
  ---
  duration_ms: 197.078233
  type: 'test'
  ...
# Subtest: hub authentication, validation and aside routes
ok 60 - hub authentication, validation and aside routes
  ---
  duration_ms: 60.465403
  type: 'test'
  ...
# Subtest: stopping an unknown turn persists a tombstone and prevents a later start
ok 61 - stopping an unknown turn persists a tombstone and prevents a later start
  ---
  duration_ms: 34.24661
  type: 'test'
  ...
# Subtest: ps process backend matches exact markers and handles failures
ok 62 - ps process backend matches exact markers and handles failures
  ---
  duration_ms: 2.82406
  type: 'test'
  ...
# Subtest: Pi asides validate, fork, resume, settle and redact
ok 63 - Pi asides validate, fork, resume, settle and redact
  ---
  duration_ms: 951.693257
  type: 'test'
  ...
# Subtest: aside service redacts raw output and adapter results
ok 64 - aside service redacts raw output and adapter results
  ---
  duration_ms: 68.876303
  type: 'test'
  ...
# Subtest: Antigravity asides resolve launch, fork, resume and classify failures
ok 65 - Antigravity asides resolve launch, fork, resume and classify failures
  ---
  duration_ms: 446.711337
  type: 'test'
  ...
# Subtest: admission and retirement preserve compact identities across acknowledgement and restart
ok 66 - admission and retirement preserve compact identities across acknowledgement and restart
  ---
  duration_ms: 3.490468
  type: 'test'
  ...
# Subtest: failed retirement and admission writes cannot publish success
ok 67 - failed retirement and admission writes cannot publish success
  ---
  duration_ms: 2.192077
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44649
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: assistant start uses its own folder and prompt, and switch requires the matching session
ok 68 - assistant start uses its own folder and prompt, and switch requires the matching session
  ---
  duration_ms: 252.084943
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37453
# Subtest: assistant relay forwards once, preserves refusals, and waits beyond five seconds
ok 69 - assistant relay forwards once, preserves refusals, and waits beyond five seconds
  ---
  duration_ms: 6266.035705
  type: 'test'
  ...
# Subtest: dev to main leaves out the other commits of dev
ok 70 - dev to main leaves out the other commits of dev
  ---
  duration_ms: 331.69295
  type: 'test'
  ...
# Subtest: an old base deleted on GitHub is read from its last fetched copy
ok 71 - an old base deleted on GitHub is read from its last fetched copy
  ---
  duration_ms: 194.797247
  type: 'test'
  ...
# Subtest: old-base merges, a worker merge and a conflict fix keep exactly the change of the thread
ok 72 - old-base merges, a worker merge and a conflict fix keep exactly the change of the thread
  ---
  duration_ms: 313.435493
  type: 'test'
  ...
# Subtest: a conflict is reported, leftover markers are refused and continue commits the resolution
ok 73 - a conflict is reported, leftover markers are refused and continue commits the resolution
  ---
  duration_ms: 340.005632
  type: 'test'
  ...
# Subtest: abort after a conflict leaves branch, base and files as before
ok 74 - abort after a conflict leaves branch, base and files as before
  ---
  duration_ms: 346.758259
  type: 'test'
  ...
# Subtest: a change the new base already has is reported as contained and the thread is restored
ok 75 - a change the new base already has is reported as contained and the thread is restored
  ---
  duration_ms: 633.714459
  type: 'test'
  ...
# Subtest: a process killed after any git command resumes start to the same result
ok 76 - a process killed after any git command resumes start to the same result
  ---
  duration_ms: 7891.165023
  type: 'test'
  ...
# Subtest: a process killed after each saved step resumes to the same result
ok 77 - a process killed after each saved step resumes to the same result
  ---
  duration_ms: 2352.060781
  type: 'test'
  ...
# Subtest: a commit pushed by someone else after phase 1 is not overwritten
ok 78 - a commit pushed by someone else after phase 1 is not overwritten
  ---
  duration_ms: 430.4067
  type: 'test'
  ...
# Subtest: abort after new commits and uncommitted edits keeps both at after
ok 79 - abort after new commits and uncommitted edits keeps both at after
  ---
  duration_ms: 769.505834
  type: 'test'
  ...
# Subtest: a lost push reply is read back
ok 80 - a lost push reply is read back
  ---
  duration_ms: 601.44533
  type: 'test'
  ...
# Subtest: check answers what push and abort would, and changes nothing
ok 81 - check answers what push and abort would, and changes nothing
  ---
  duration_ms: 793.914753
  type: 'test'
  ...
# Subtest: the push sends only the branch, whatever push.followTags says
ok 82 - the push sends only the branch, whatever push.followTags says
  ---
  duration_ms: 258.755133
  type: 'test'
  ...
# Subtest: an invalid branch name is answered as invalid
ok 83 - an invalid branch name is answered as invalid
  ---
  duration_ms: 35.205208
  type: 'test'
  ...
# Subtest: start refuses uncommitted changes and changes nothing
ok 84 - start refuses uncommitted changes and changes nothing
  ---
  duration_ms: 72.355479
  type: 'test'
  ...
# Subtest: start refuses a merge and changes nothing
ok 85 - start refuses a merge and changes nothing
  ---
  duration_ms: 91.268241
  type: 'test'
  ...
# Subtest: start refuses a cherry-pick and changes nothing
ok 86 - start refuses a cherry-pick and changes nothing
  ---
  duration_ms: 90.276047
  type: 'test'
  ...
# Subtest: start refuses a revert and changes nothing
ok 87 - start refuses a revert and changes nothing
  ---
  duration_ms: 88.322779
  type: 'test'
  ...
# Subtest: start refuses a rebase and changes nothing
ok 88 - start refuses a rebase and changes nothing
  ---
  duration_ms: 98.508444
  type: 'test'
  ...
# Subtest: start refuses remote commits this checkout lacks and changes nothing
ok 89 - start refuses remote commits this checkout lacks and changes nothing
  ---
  duration_ms: 194.757184
  type: 'test'
  ...
# Subtest: start refuses a missing base and changes nothing
ok 90 - start refuses a missing base and changes nothing
  ---
  duration_ms: 85.802383
  type: 'test'
  ...
# Subtest: start refuses a hidden base and changes nothing
ok 91 - start refuses a hidden base and changes nothing
  ---
  duration_ms: 51.242473
  type: 'test'
  ...
# Subtest: start refuses the same base and changes nothing
ok 92 - start refuses the same base and changes nothing
  ---
  duration_ms: 51.932957
  type: 'test'
  ...
# Subtest: start refuses another live session and changes nothing
ok 93 - start refuses another live session and changes nothing
  ---
  duration_ms: 52.363093
  type: 'test'
  ...
# Subtest: start refuses a git operation under way and changes nothing
ok 94 - start refuses a git operation under way and changes nothing
  ---
  duration_ms: 51.772359
  type: 'test'
  ...
# Subtest: a never-pushed branch and a branch with no change of its own
ok 95 - a never-pushed branch and a branch with no change of its own
  ---
  duration_ms: 146.638867
  type: 'test'
  ...
# Subtest: while a switch is pending, push, pr, helper starts and round starts are refused
ok 96 - while a switch is pending, push, pr, helper starts and round starts are refused
  ---
  duration_ms: 360.272853
  type: 'test'
  ...
# Subtest: in a multi-repo thread only the named member moves
ok 97 - in a multi-repo thread only the named member moves
  ---
  duration_ms: 228.486138
  type: 'test'
  ...
# Subtest: abort with offline_ok works with the remote gone
ok 98 - abort with offline_ok works with the remote gone
  ---
  duration_ms: 400.644495
  type: 'test'
  ...
# Subtest: table, --continue: what is committed, left on disk and named
ok 99 - table, --continue: what is committed, left on disk and named
  ---
  duration_ms: 489.944698
  type: 'test'
  ...
# Subtest: table, --abort from a conflict: what is saved at after and left on disk
ok 100 - table, --abort from a conflict: what is saved at after and left on disk
  ---
  duration_ms: 1686.09036
  type: 'test'
  ...
# Subtest: table, --abort after a clean move: what is saved at after and left on disk
ok 101 - table, --abort after a clean move: what is saved at after and left on disk
  ---
  duration_ms: 1533.3229
  type: 'test'
  ...
# Subtest: table, --finish: what refuses it, and what the pushed branch holds
ok 102 - table, --finish: what refuses it, and what the pushed branch holds
  ---
  duration_ms: 603.931211
  type: 'test'
  ...
# Subtest: a change the new base already has leaves the ignored files on disk and counts no new work
ok 103 - a change the new base already has leaves the ignored files on disk and counts no new work
  ---
  duration_ms: 399.835889
  type: 'test'
  ...
# Subtest: a file made while resolving is left uncommitted and named, also on a repeat
ok 104 - a file made while resolving is left uncommitted and named, also on a repeat
  ---
  duration_ms: 290.439141
  type: 'test'
  ...
# Subtest: an ignored name with pattern characters and a space is that one file only
ok 105 - an ignored name with pattern characters and a space is that one file only
  ---
  duration_ms: 511.065794
  type: 'test'
  ...
# Subtest: an abort counts a change that is only staged, and leaves a new ignored file added by force on disk, out of the backup
ok 106 - an abort counts a change that is only staged, and leaves a new ignored file added by force on disk, out of the backup
  ---
  duration_ms: 718.862236
  type: 'test'
  ...
# Subtest: an abort with unmerged paths keeps a staged and edited file in both versions
ok 107 - an abort with unmerged paths keeps a staged and edited file in both versions
  ---
  duration_ms: 391.645852
  type: 'test'
  ...
# Subtest: an abort killed after any git command resumes and keeps the same after
ok 108 - an abort killed after any git command resumes and keeps the same after
  ---
  duration_ms: 49753.178378
  type: 'test'
  ...
# Subtest: the excludes file of the user still applies beside the saved list
ok 109 - the excludes file of the user still applies beside the saved list
  ---
  duration_ms: 443.648188
  type: 'test'
  ...
# Subtest: committing a folder or a pattern after a switch leaves out and names what was ignored before it
ok 110 - committing a folder or a pattern after a switch leaves out and names what was ignored before it
  ---
  duration_ms: 3875.266408
  type: 'test'
  ...
# Subtest: a listed file staged by hand is taken out of a folder commit, and named
ok 111 - a listed file staged by hand is taken out of a folder commit, and named
  ---
  duration_ms: 1184.612205
  type: 'test'
  ...
# Subtest: a listed file staged by hand during a conflict is left out by --continue
ok 112 - a listed file staged by hand during a conflict is left out by --continue
  ---
  duration_ms: 573.54649
  type: 'test'
  ...
# Subtest: a folder commit while stopped on conflicts keeps listed files out of every commit
ok 113 - a folder commit while stopped on conflicts keeps listed files out of every commit
  ---
  duration_ms: 681.317245
  type: 'test'
  ...
# Subtest: check and push refuse commits that add a listed file, also once it is removed again
ok 114 - check and push refuse commits that add a listed file, also once it is removed again
  ---
  duration_ms: 455.258301
  type: 'test'
  ...
# Subtest: a rename to a listed name and a file a merge alone adds are refused, and so is git failing to tell
ok 115 - a rename to a listed name and a file a merge alone adds are refused, and so is git failing to tell
  ---
  duration_ms: 1019.340177
  type: 'test'
  ...
# Subtest: a publish refused while the switch is pending says to abort and switch again, which gets the push through
ok 116 - a publish refused while the switch is pending says to abort and switch again, which gets the push through
  ---
  duration_ms: 729.663471
  type: 'test'
  ...
# Subtest: the refusal names each file with a commit that adds it, ten at most
ok 117 - the refusal names each file with a commit that adds it, ten at most
  ---
  duration_ms: 400.030576
  type: 'test'
  ...
# Subtest: a new round after a finished switch saves real work and leaves what was ignored before it on disk
ok 118 - a new round after a finished switch saves real work and leaves what was ignored before it on disk
  ---
  duration_ms: 442.123375
  type: 'test'
  ...
# Subtest: a new round with nothing unsaved but what was ignored before the switch makes no saved commit
ok 119 - a new round with nothing unsaved but what was ignored before the switch makes no saved commit
  ---
  duration_ms: 379.06142
  type: 'test'
  ...
# Subtest: after a finished switch, git push refuses such commits from every session and branch
ok 120 - after a finished switch, git push refuses such commits from every session and branch
  ---
  duration_ms: 444.326802
  type: 'test'
  ...
# Subtest: both handoff pushes refuse such a commit and push nothing
ok 121 - both handoff pushes refuse such a commit and push nothing
  ---
  duration_ms: 302.416249
  type: 'test'
  ...
# Subtest: nothing is refused for what the new base gained, without a switch; an undone switch keeps its protection
ok 122 - nothing is refused for what the new base gained, without a switch; an undone switch keeps its protection
  ---
  duration_ms: 886.251324
  type: 'test'
  ...
# Subtest: without a switch a folder is committed as before, and after an aborted one it still leaves out what was ignored
ok 123 - without a switch a folder is committed as before, and after an aborted one it still leaves out what was ignored
  ---
  duration_ms: 523.069246
  type: 'test'
  ...
# Subtest: a second switch is not refused for what was ignored before the first, and commits none of it
ok 124 - a second switch is not refused for what was ignored before the first, and commits none of it
  ---
  duration_ms: 1300.078439
  type: 'test'
  ...
# Subtest: a second switch that is aborted keeps the list of the first
ok 125 - a second switch that is aborted keeps the list of the first
  ---
  duration_ms: 698.824108
  type: 'test'
  ...
# Subtest: the document tool of a live native lead accepts the moved single-repo base
ok 126 - the document tool of a live native lead accepts the moved single-repo base
  ---
  duration_ms: 314.309688
  type: 'test'
  ...
# Subtest: the document tool of a live native lead accepts the moved multi-repo base
ok 127 - the document tool of a live native lead accepts the moved multi-repo base
  ---
  duration_ms: 319.502041
  type: 'test'
  ...
# Subtest: a round start on a named base, or on a new project default, keeps what was ignored before it out of commits and pushes
ok 128 - a round start on a named base, or on a new project default, keeps what was ignored before it out of commits and pushes
  ---
  duration_ms: 1014.461603
  type: 'test'
  ...
# Subtest: after a round that changed the base, a raw commit of a listed file is refused by push, both handoff pushes and pr
ok 129 - after a round that changed the base, a raw commit of a listed file is refused by push, both handoff pushes and pr
  ---
  duration_ms: 374.906953
  type: 'test'
  ...
# Subtest: a round after a switch and a switch after a round keep both lists, and only a branch that holds a published file commits it
ok 130 - a round after a switch and a switch after a round keep both lists, and only a branch that holds a published file commits it
  ---
  duration_ms: 1234.139815
  type: 'test'
  ...
# Subtest: only the repository that changes base gets a list
ok 131 - only the repository that changes base gets a list
  ---
  duration_ms: 395.038001
  type: 'test'
  ...
# Subtest: a round refused by a later repository keeps the earlier list in force
ok 132 - a round refused by a later repository keeps the earlier list in force
  ---
  duration_ms: 552.762686
  type: 'test'
  ...
# Subtest: after archive, a push of the WIP commit from a reopened checkout is refused
ok 133 - after archive, a push of the WIP commit from a reopened checkout is refused
  ---
  duration_ms: 260.778298
  type: 'test'
  ...
# Subtest: a round stopped after the list was saved, or after the checkout moved, keeps the first list
ok 134 - a round stopped after the list was saved, or after the checkout moved, keeps the first list
  ---
  duration_ms: 813.678067
  type: 'test'
  ...
# Subtest: a round on the same base saves no list, so a file no longer ignored on purpose is committed
ok 135 - a round on the same base saves no list, so a file no longer ignored on purpose is committed
  ---
  duration_ms: 280.193684
  type: 'test'
  ...
# Subtest: after a round, no switch is pending, and a push and a new switch go ahead
ok 136 - after a round, no switch is pending, and a push and a new switch go ahead
  ---
  duration_ms: 567.486617
  type: 'test'
  ...
# Subtest: a folder that only held ignored files is listed file by file, after a switch or a round
ok 137 - a folder that only held ignored files is listed file by file, after a switch or a round
  ---
  duration_ms: 776.8456
  type: 'test'
  ...
# Subtest: naming a file ignored before the move that HEAD does not hold refuses the whole commit
ok 138 - naming a file ignored before the move that HEAD does not hold refuses the whole commit
  ---
  duration_ms: 721.824554
  type: 'test'
  ...
# Subtest: a folder commit leaves out and names what was ignored before the move, in every checkout of the thread
ok 139 - a folder commit leaves out and names what was ignored before the move, in every checkout of the thread
  ---
  duration_ms: 786.959003
  type: 'test'
  ...
# Subtest: a listed file HEAD holds is edited and deleted like any other, by name and by folder, and pushed
ok 140 - a listed file HEAD holds is edited and deleted like any other, by name and by folder, and pushed
  ---
  duration_ms: 648.389843
  type: 'test'
  ...
# Subtest: a published file that was deleted gives a private file at its path no permission
ok 141 - a published file that was deleted gives a private file at its path no permission
  ---
  duration_ms: 4973.269934
  type: 'test'
  ...
# Subtest: a worker merge that would bring in a listed file is refused before anything happens, also once the worker removed it
ok 142 - a worker merge that would bring in a listed file is refused before anything happens, also once the worker removed it
  ---
  duration_ms: 1258.208321
  type: 'test'
  ...
# Subtest: merging the thread's own base, which tracks a file under a listed folder, goes through and is pushed
ok 143 - merging the thread's own base, which tracks a file under a listed folder, goes through and is pushed
  ---
  duration_ms: 453.540277
  type: 'test'
  ...
# Subtest: a cherry-pick that would bring in a listed file is refused: one commit, a range, with -m, and from origin
ok 144 - a cherry-pick that would bring in a listed file is refused: one commit, a range, with -m, and from origin
  ---
  duration_ms: 1118.966681
  type: 'test'
  ...
# Subtest: a revert that would bring a listed file back is refused
ok 145 - a revert that would bring a listed file back is refused
  ---
  duration_ms: 499.001366
  type: 'test'
  ...
# Subtest: going on with or giving up a merge or pick is never refused
ok 146 - going on with or giving up a merge or pick is never refused
  ---
  duration_ms: 679.754155
  type: 'test'
  ...
# Subtest: every way of publishing refuses a raw commit of a listed file, while the switch is pending and after it
ok 147 - every way of publishing refuses a raw commit of a listed file, while the switch is pending and after it
  ---
  duration_ms: 482.731747
  type: 'test'
  ...
# Subtest: an edited or stale copy of the branch on GitHub gives no permission
ok 148 - an edited or stale copy of the branch on GitHub gives no permission
  ---
  duration_ms: 855.188126
  type: 'test'
  ...
# Subtest: GitHub is asked only when a listed file was found, and a push is refused when it cannot be read
ok 149 - GitHub is asked only when a listed file was found, and a push is refused when it cannot be read
  ---
  duration_ms: 394.881419
  type: 'test'
  ...
# Subtest: a worker edits a listed file its HEAD holds, and the merge and the push go through
ok 150 - a worker edits a listed file its HEAD holds, and the merge and the push go through
  ---
  duration_ms: 546.658678
  type: 'test'
  ...
# Subtest: a published file is edited, pushed and carried through a further switch
ok 151 - a published file is edited, pushed and carried through a further switch
  ---
  duration_ms: 709.493766
  type: 'test'
  ...
# Subtest: a switch that stops on conflicts keeps a published file in the change, and --abort leaves it
ok 152 - a switch that stops on conflicts keeps a published file in the change, and --abort leaves it
  ---
  duration_ms: 1596.069093
  type: 'test'
  ...
# Subtest: a base that tracks an ignored file is refused by git, and a file tracked before the move stays in the change
ok 153 - a base that tracks an ignored file is refused by git, and a file tracked before the move stays in the change
  ---
  duration_ms: 726.217052
  type: 'test'
  ...
# Subtest: names saved in a journal by an earlier version give no permission
ok 154 - names saved in a journal by an earlier version give no permission
  ---
  duration_ms: 446.845876
  type: 'test'
  ...
# Subtest: in a stopped merge of the base, private contents at a path the thread deleted are not committed
ok 155 - in a stopped merge of the base, private contents at a path the thread deleted are not committed
  ---
  duration_ms: 1903.229311
  type: 'test'
  ...
# Subtest: in a stopped merge of a worker's branch, private contents at a deleted published path are not committed
ok 156 - in a stopped merge of a worker's branch, private contents at a deleted published path are not committed
  ---
  duration_ms: 1213.3793
  type: 'test'
  ...
# Subtest: a refused commit in a stopped cherry-pick leaves nothing private staged, and --continue commits none
ok 157 - a refused commit in a stopped cherry-pick leaves nothing private staged, and --continue commits none
  ---
  duration_ms: 1325.087852
  type: 'test'
  ...
# Subtest: a private file staged by hand stops --continue and every commit while stopped, but not --abort
ok 158 - a private file staged by hand stops --continue and every commit while stopped, but not --abort
  ---
  duration_ms: 1522.638927
  type: 'test'
  ...
# Subtest: private contents at a file only HEAD holds, deleted by the other side, are not committed
ok 159 - private contents at a file only HEAD holds, deleted by the other side, are not committed
  ---
  duration_ms: 1507.646786
  type: 'test'
  ...
# Subtest: a stopped switch does not commit private contents at a path the thread deleted, and finishes without them
ok 160 - a stopped switch does not commit private contents at a path the thread deleted, and finishes without them
  ---
  duration_ms: 1018.728035
  type: 'test'
  ...
# Subtest: switch --continue refuses a private file staged by hand, and changes nothing
ok 161 - switch --continue refuses a private file staged by hand, and changes nothing
  ---
  duration_ms: 783.147156
  type: 'test'
  ...
# Subtest: in a merge stopped during a pending switch, the private file stays out of the finishing push
ok 162 - in a merge stopped during a pending switch, the private file stays out of the finishing push
  ---
  duration_ms: 1001.401306
  type: 'test'
  ...
# Subtest: the push check alone refuses a raw merge commit holding contents of neither side
ok 163 - the push check alone refuses a raw merge commit holding contents of neither side
  ---
  duration_ms: 2153.445507
  type: 'test'
  ...
# Subtest: a revert whose result deletes a file HEAD holds keeps private contents out of its commit
ok 164 - a revert whose result deletes a file HEAD holds keeps private contents out of its commit
  ---
  duration_ms: 583.886336
  type: 'test'
  ...
# Subtest: a merge of the base that brings a new listed file goes through, clean or stopped on another file
ok 165 - a merge of the base that brings a new listed file goes through, clean or stopped on another file
  ---
  duration_ms: 870.787312
  type: 'test'
  ...
# Subtest: the one side's exact contents and mode are committed, by folder and by name; another mode is not
ok 166 - the one side's exact contents and mode are committed, by folder and by name; another mode is not
  ---
  duration_ms: 1759.213424
  type: 'test'
  ...
# Subtest: a file both sides hold is edited while resolving, and again after the merge
ok 167 - a file both sides hold is edited while resolving, and again after the merge
  ---
  duration_ms: 1052.022717
  type: 'test'
  ...
# Subtest: an abort backup holds no private file, and neither push --mirror nor a push of it by name is allowed
ok 168 - an abort backup holds no private file, and neither push --mirror nor a push of it by name is allowed
  ---
  duration_ms: 1588.055997
  type: 'test'
  ...
# Subtest: push --mirror is refused also with no listed file in any unpublished commit
ok 169 - push --mirror is refused also with no listed file in any unpublished commit
  ---
  duration_ms: 390.598777
  type: 'test'
  ...
# Subtest: the WIP commit of Archive is refused for other contents at a path GitHub's branch holds
ok 170 - the WIP commit of Archive is refused for other contents at a path GitHub's branch holds
  ---
  duration_ms: 409.465397
  type: 'test'
  ...
# Subtest: a raw merge adding private contents at a path GitHub's branch holds is refused by every way of publishing
ok 171 - a raw merge adding private contents at a path GitHub's branch holds is refused by every way of publishing
  ---
  duration_ms: 1528.342253
  type: 'test'
  ...
# Subtest: a published file carried through a switch unchanged is pushed, and so are later edits of it
ok 172 - a published file carried through a switch unchanged is pushed, and so are later edits of it
  ---
  duration_ms: 853.807611
  type: 'test'
  ...
# Subtest: an unpushed edit of a published file stops the finish until it is pushed and the switch is done again
ok 173 - an unpushed edit of a published file stops the finish until it is pushed and the switch is done again
  ---
  duration_ms: 2283.666851
  type: 'test'
  ...
# Subtest: a merge over an unpushed deletion of a published file is refused by the push, without the commit rule
ok 174 - a merge over an unpushed deletion of a published file is refused by the push, without the commit rule
  ---
  duration_ms: 565.280395
  type: 'test'
  ...
# Subtest: after a removal staged by merge --squash, cherry-pick -n or revert -n, a private file at that path is not committed
ok 175 - after a removal staged by merge --squash, cherry-pick -n or revert -n, a private file at that path is not committed
  ---
  duration_ms: 6072.434848
  type: 'test'
  ...
# Subtest: a listed file HEAD holds is edited and deleted after a commit a hook rejected
ok 176 - a listed file HEAD holds is edited and deleted after a commit a hook rejected
  ---
  duration_ms: 665.944868
  type: 'test'
  ...
# Subtest: with files protected, a push of any other form is refused and the remote is unchanged
ok 177 - with files protected, a push of any other form is refused and the remote is unchanged
  ---
  duration_ms: 1229.674278
  type: 'test'
  ...
# Subtest: with files protected, a push naming no refspec is refused, whatever git would be configured to send
ok 178 - with files protected, a push naming no refspec is refused, whatever git would be configured to send
  ---
  duration_ms: 488.091741
  type: 'test'
  ...
# Subtest: with files protected, the named push goes through with each allowed option, in every checkout
ok 179 - with files protected, the named push goes through with each allowed option, in every checkout
  ---
  duration_ms: 663.570278
  type: 'test'
  ...
# Subtest: in a thread with several repositories the refusal names --repo, and the named push goes through
ok 180 - in a thread with several repositories the refusal names --repo, and the named push goes through
  ---
  duration_ms: 361.848773
  type: 'test'
  ...
# Subtest: a thread with no protected files pushes with --tags and with no refspec
ok 181 - a thread with no protected files pushes with --tags and with no refspec
  ---
  duration_ms: 110.191429
  type: 'test'
  ...
# Subtest: an undone switch copies private contents out of git, and no way of bringing the backup back publishes them
ok 182 - an undone switch copies private contents out of git, and no way of bringing the backup back publishes them
  ---
  duration_ms: 918.278635
  type: 'test'
  ...
# Subtest: a staged version that differs from the disk is kept beside it, and neither is in the backup or its parent
ok 183 - a staged version that differs from the disk is kept beside it, and neither is in the backup or its parent
  ---
  duration_ms: 620.906396
  type: 'test'
  ...
# Subtest: a private link is copied as a link and its target is not read
ok 184 - a private link is copied as a link and its target is not read
  ---
  duration_ms: 575.121406
  type: 'test'
  ...
# Subtest: private contents at a file the thread held and the new base lacks are copied, and the backup keeps HEAD
ok 185 - private contents at a file the thread held and the new base lacks are copied, and the backup keeps HEAD
  ---
  duration_ms: 728.159234
  type: 'test'
  ...
# Subtest: a file the new base takes in again with a ! rule is copied, not saved in the backup
ok 186 - a file the new base takes in again with a ! rule is copied, not saved in the backup
  ---
  duration_ms: 509.217573
  type: 'test'
  ...
# Subtest: a contained switch reports the copies, and again on a repeat
ok 187 - a contained switch reports the copies, and again on a repeat
  ---
  duration_ms: 456.6868
  type: 'test'
  ...
# Subtest: a replay that failed reports the copies, and again on a repeat
ok 188 - a replay that failed reports the copies, and again on a repeat
  ---
  duration_ms: 475.094029
  type: 'test'
  ...
# Subtest: a file both sides hold stays in the backup with its conflict text
ok 189 - a file both sides hold stays in the backup with its conflict text
  ---
  duration_ms: 547.576863
  type: 'test'
  ...
# Subtest: a protected file committed after the move is not pulled out of the backup
ok 190 - a protected file committed after the move is not pulled out of the backup
  ---
  duration_ms: 464.516051
  type: 'test'
  ...
# Subtest: an abort stopped at any step and repeated loses no version and answers the same
ok 191 - an abort stopped at any step and repeated loses no version and answers the same
  ---
  duration_ms: 1917.598792
  type: 'test'
  ...
# Subtest: a copy that cannot be written refuses the abort with nothing changed
ok 192 - a copy that cannot be written refuses the abort with nothing changed
  ---
  duration_ms: 548.136183
  type: 'test'
  ...
# Subtest: a switch does not start over the WIP commit of Archive holding a private file
ok 193 - a switch does not start over the WIP commit of Archive holding a private file
  ---
  duration_ms: 663.912075
  type: 'test'
  ...
# Subtest: a switch does not start over the WIP commit of Archive holding a private file, also when the new base edited it
ok 194 - a switch does not start over the WIP commit of Archive holding a private file, also when the new base edited it
  ---
  duration_ms: 681.712018
  type: 'test'
  ...
# Subtest: a switch does not start over a raw commit holding a private file
ok 195 - a switch does not start over a raw commit holding a private file
  ---
  duration_ms: 622.814088
  type: 'test'
  ...
# Subtest: a resumed switch that has moved nothing is asked again, and a refusal leaves nothing pending
ok 196 - a resumed switch that has moved nothing is asked again, and a refusal leaves nothing pending
  ---
  duration_ms: 685.10168
  type: 'test'
  ...
# Subtest: a switch with ordinary unpublished edits and deletions of protected files the branch holds starts and finishes
ok 197 - a switch with ordinary unpublished edits and deletions of protected files the branch holds starts and finishes
  ---
  duration_ms: 761.865378
  type: 'test'
  ...
# Subtest: a file committed and then untracked and ignored does not stop the finish
ok 198 - a file committed and then untracked and ignored does not stop the finish
  ---
  duration_ms: 327.027344
  type: 'test'
  ...
# Subtest: Archive's commit is not picked or squashed onto a branch that holds the path
ok 199 - Archive's commit is not picked or squashed onto a branch that holds the path
  ---
  duration_ms: 1065.441353
  type: 'test'
  ...
# Subtest: a pick that would conflict is refused before it starts, so there is nothing to continue
ok 200 - a pick that would conflict is refused before it starts, so there is nothing to continue
  ---
  duration_ms: 724.924677
  type: 'test'
  ...
# Subtest: a worker's archived commit is not picked by the lead
ok 201 - a worker's archived commit is not picked by the lead
  ---
  duration_ms: 555.717224
  type: 'test'
  ...
# Subtest: a revert, or a pick or revert of a merge's side, does not bring the private contents back
ok 202 - a revert, or a pick or revert of a merge's side, does not bring the private contents back
  ---
  duration_ms: 1067.459723
  type: 'test'
  ...
# Subtest: a commit that only changes a private file an earlier unpublished commit added is not brought in
ok 203 - a commit that only changes a private file an earlier unpublished commit added is not brought in
  ---
  duration_ms: 762.79733
  type: 'test'
  ...
# Subtest: contents and mode equal to what HEAD has pass a pick, a squash merge and a revert; another mode does not
ok 204 - contents and mode equal to what HEAD has pass a pick, a squash merge and a revert; another mode does not
  ---
  duration_ms: 1608.792742
  type: 'test'
  ...
# Subtest: an ordinary merge, squash merge, pick and revert of an edit of a tracked protected file go through and are pushed
ok 205 - an ordinary merge, squash merge, pick and revert of an edit of a tracked protected file go through and are pushed
  ---
  duration_ms: 1740.363143
  type: 'test'
  ...
# Subtest: a pick or revert must name its commits, and --skip and --quit still work
ok 206 - a pick or revert must name its commits, and --skip and --quit still work
  ---
  duration_ms: 906.355211
  type: 'test'
  ...
# Subtest: a push of HEAD or of the branch name sends the checked-out branch, whatever ref looks like it
ok 207 - a push of HEAD or of the branch name sends the checked-out branch, whatever ref looks like it
  ---
  duration_ms: 3617.600598
  type: 'test'
  ...
# Subtest: merging FETCH_HEAD is checked for every fetched commit, and git picks and merges what was checked
ok 208 - merging FETCH_HEAD is checked for every fetched commit, and git picks and merges what was checked
  ---
  duration_ms: 845.166843
  type: 'test'
  ...
# Subtest: a replace ref over the commit that adds a listed file hides it from no check
ok 209 - a replace ref over the commit that adds a listed file hides it from no check
  ---
  duration_ms: 622.178073
  type: 'test'
  ...
# Subtest: a thread with no protected files pushes, picks and merges with the arguments as given
ok 210 - a thread with no protected files pushes, picks and merges with the arguments as given
  ---
  duration_ms: 143.003922
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-c884dd50aafc-0123456789ab.slice
# Subtest: Archive copies a protected file out of git, and no way of bringing its commit over sends it
ok 211 - Archive copies a protected file out of git, and no way of bringing its commit over sends it
  ---
  duration_ms: 458.35695
  type: 'test'
  ...
# Subtest: Archive keeps protected files out of git after a new round, in a worker checkout and in one repository of several
ok 212 - Archive keeps protected files out of git after a new round, in a worker checkout and in one repository of several
  ---
  duration_ms: 936.341697
  type: 'test'
  ...
# Subtest: Archive keeps both copies of the same path in the lead's and a worker's checkout
ok 213 - Archive keeps both copies of the same path in the lead's and a worker's checkout
  ---
  duration_ms: 338.936907
  type: 'test'
  ...
# Subtest: Archive copies a staged version that differs, a link and a file in a protected folder
ok 214 - Archive copies a staged version that differs, a link and a file in a protected folder
  ---
  duration_ms: 293.49566
  type: 'test'
  ...
# Subtest: Archive mid-merge commits a protected file that equals a side and copies one that does not
ok 215 - Archive mid-merge commits a protected file that equals a side and copies one that does not
  ---
  duration_ms: 369.122944
  type: 'test'
  ...
# Subtest: Archive makes no commit when protected files are the only change
ok 216 - Archive makes no commit when protected files are the only change
  ---
  duration_ms: 266.298196
  type: 'test'
  ...
# Subtest: a copy Archive cannot write keeps the checkout as it was, and the next try succeeds
ok 217 - a copy Archive cannot write keeps the checkout as it was, and the next try succeeds
  ---
  duration_ms: 342.580107
  type: 'test'
  ...
# Subtest: an Archive stopped at any point and repeated ends the same
ok 218 - an Archive stopped at any point and repeated ends the same
  ---
  duration_ms: 969.35176
  type: 'test'
  ...
# Subtest: a protected file changed while Archive is stopped keeps both versions and is not removed uncopied
ok 219 - a protected file changed while Archive is stopped keeps both versions and is not removed uncopied
  ---
  duration_ms: 356.363152
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-b2f3e9de9546-0123456789ab.slice
# Subtest: a thread that never moved is archived as before, with no copies and no new field
ok 220 - a thread that never moved is archived as before, with no copies and no new field
  ---
  duration_ms: 167.18663
  type: 'test'
  ...
# Subtest: a confirmed Archive completes with the copies in a field of their own
ok 221 - a confirmed Archive completes with the copies in a field of their own
  ---
  duration_ms: 391.961233
  type: 'test'
  ...
# Subtest: a file only the new base ignores stays out of a folder commit and a push after the switch is undone
ok 222 - a file only the new base ignores stays out of a folder commit and a push after the switch is undone
  ---
  duration_ms: 1146.209342
  type: 'test'
  ...
# Subtest: the list of an undone switch belongs to the member that switched
ok 223 - the list of an undone switch belongs to the member that switched
  ---
  duration_ms: 522.060653
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-ec191c563d05-0123456789ab.slice
# Subtest: the same file after an earlier finished switch, and through Archive, reaches nothing
ok 224 - the same file after an earlier finished switch, and through Archive, reaches nothing
  ---
  duration_ms: 665.582005
  type: 'test'
  ...
# Subtest: what an undone switch kept at after cannot be brought back or sent, by a pick, a merge, a squash merge or a second switch
ok 225 - what an undone switch kept at after cannot be brought back or sent, by a pick, a merge, a squash merge or a second switch
  ---
  duration_ms: 1857.533396
  type: 'test'
  ...
# Subtest: the way a refused finish advises works from start to finish, and names the file and the kept commit
ok 226 - the way a refused finish advises works from start to finish, and names the file and the kept commit
  ---
  duration_ms: 767.452751
  type: 'test'
  ...
# Subtest: an abort with nothing protected in the kept work answers as before, and the kept commit can be picked and pushed
ok 227 - an abort with nothing protected in the kept work answers as before, and the kept commit can be picked and pushed
  ---
  duration_ms: 495.329872
  type: 'test'
  ...
# Subtest: a plain abort leaves the files, status and refs as they were, and a file the old side tracks is an ordinary file
ok 228 - a plain abort leaves the files, status and refs as they were, and a file the old side tracks is an ordinary file
  ---
  duration_ms: 1302.380256
  type: 'test'
  ...
# Subtest: in a folder the new base ignores and the old side tracks files in, the other files stay protected after an abort
ok 229 - in a folder the new base ignores and the old side tracks files in, the other files stay protected after an abort
  ---
  duration_ms: 582.64484
  type: 'test'
  ...
# Subtest: a switch whose checkout is refused moved nothing and leaves no list
ok 230 - a switch whose checkout is refused moved nothing and leaves no list
  ---
  duration_ms: 479.118094
  type: 'test'
  ...
# Subtest: an abort stopped at each saved step and repeated ends with the same list
ok 231 - an abort stopped at each saved step and repeated ends with the same list
  ---
  duration_ms: 2196.499057
  type: 'test'
  ...
# Subtest: a switch refused before it moved leaves no list, and a push of any form is accepted as before
ok 232 - a switch refused before it moved leaves no list, and a push of any form is accepted as before
  ---
  duration_ms: 157.528697
  type: 'test'
  ...
# Subtest: signed commits with log.showSignature, and UTF-16 log encodings, are refused by every way of publishing, and clean ones push
ok 233 - signed commits with log.showSignature, and UTF-16 log encodings, are refused by every way of publishing, and clean ones push
  ---
  duration_ms: 5134.289135
  type: 'test'
  ...
# Subtest: settings that change what git prints or does change nothing the checks decide
ok 234 - settings that change what git prints or does change nothing the checks decide
  ---
  duration_ms: 14574.282657
  type: 'test'
  ...
# Subtest: a plain merge stays a plain merge while files are protected, and honours branch.<name>.mergeOptions when none are
ok 235 - a plain merge stays a plain merge while files are protected, and honours branch.<name>.mergeOptions when none are
  ---
  duration_ms: 1923.677671
  type: 'test'
  ...
# Subtest: with files protected, a merge takes only listed options, spelled in full, and a value is a value
ok 236 - with files protected, a merge takes only listed options, spelled in full, and a value is a value
  ---
  duration_ms: 942.980335
  type: 'test'
  ...
# Subtest: with files protected, every revision a merge or pick names must resolve, and git runs with what was checked
ok 237 - with files protected, every revision a merge or pick names must resolve, and git runs with what was checked
  ---
  duration_ms: 659.436465
  type: 'test'
  ...
# Subtest: a reader that cannot read git output refuses, whatever is wrong with it
ok 238 - a reader that cannot read git output refuses, whatever is wrong with it
  ---
  duration_ms: 1703.511832
  type: 'test'
  ...
# Subtest: the readers of a pick and of a squash merge refuse output they cannot read
ok 239 - the readers of a pick and of a squash merge refuse output they cannot read
  ---
  duration_ms: 496.778149
  type: 'test'
  ...
# Subtest: a failing git command in each check is a refusal
ok 240 - a failing git command in each check is a refusal
  ---
  duration_ms: 1013.146453
  type: 'test'
  ...
# Subtest: a thread without protected files runs git with the arguments as given
ok 241 - a thread without protected files runs git with the arguments as given
  ---
  duration_ms: 165.899643
  type: 'test'
  ...
# Subtest: a native worker merge is checked as the merge command is, and runs without mergeOptions
ok 242 - a native worker merge is checked as the merge command is, and runs without mergeOptions
  ---
  duration_ms: 415.73755
  type: 'test'
  ...
# Subtest: a new file only the old base ignores stays on disk, is copied and named, and reaches no commit
ok 243 - a new file only the old base ignores stays on disk, is copied and named, and reaches no commit
  ---
  duration_ms: 843.824574
  type: 'test'
  ...
# Subtest: the other work of such a switch comes back by pick, merge and squash merge and is pushed without the private file
ok 244 - the other work of such a switch comes back by pick, merge and squash merge and is pushed without the private file
  ---
  duration_ms: 716.144301
  type: 'test'
  ...
# Subtest: a private file staged by hand or committed during the switch stays on disk, and its commit is not brought back
ok 245 - a private file staged by hand or committed during the switch stays on disk, and its commit is not brought back
  ---
  duration_ms: 631.580323
  type: 'test'
  ...
# Subtest: the old rules are read by git: nested files, a whole folder, and names with a space or a newline
ok 246 - the old rules are read by git: nested files, a whole folder, and names with a space or a newline
  ---
  duration_ms: 607.137536
  type: 'test'
  ...
# Subtest: an uncommitted edit of a path the new base tracks and the old one ignores is only in the copy, and its deletion is ordinary work
ok 247 - an uncommitted edit of a path the new base tracks and the old one ignores is only in the copy, and its deletion is ordinary work
  ---
  duration_ms: 1186.273586
  type: 'test'
  ...
# Subtest: a switch that ends contained after conflicts, or is undone during them or for one repository, keeps private files out too
ok 248 - a switch that ends contained after conflicts, or is undone during them or for one repository, keeps private files out too
  ---
  duration_ms: 1871.826626
  type: 'test'
  ...
# Subtest: an abort with private files stopped at any saved step or after any command ends with the same list and answer
ok 249 - an abort with private files stopped at any saved step or after any command ends with the same list and answer
  ---
  duration_ms: 34289.011262
  type: 'test'
  ...
# Subtest: old rules that cannot be read, or a copy that cannot be written, refuse the abort with nothing changed
ok 250 - old rules that cannot be read, or a copy that cannot be written, refuse the abort with nothing changed
  ---
  duration_ms: 704.527256
  type: 'test'
  ...
# Subtest: private contents at a path the old branch tracks and the new base ignores are only in the copy
ok 251 - private contents at a path the old branch tracks and the new base ignores are only in the copy
  ---
  duration_ms: 956.824027
  type: 'test'
  ...
# Subtest: a path the old branch tracks that the new base does not ignore, or that is in the index, stays in the backup
ok 252 - a path the old branch tracks that the new base does not ignore, or that is in the index, stays in the backup
  ---
  duration_ms: 762.583439
  type: 'test'
  ...
# Subtest: a folder the old base ignores as a whole protects new files in it, after a switch or a round
ok 253 - a folder the old base ignores as a whole protects new files in it, after a switch or a round
  ---
  duration_ms: 1309.75898
  type: 'test'
  ...
# Subtest: a file the old tip tracks in such a folder is edited, deleted, carried along and pushed like any other
ok 254 - a file the old tip tracks in such a folder is edited, deleted, carried along and pushed like any other
  ---
  duration_ms: 1048.14476
  type: 'test'
  ...
# Subtest: a folder no rule names stays listed file by file
ok 255 - a folder no rule names stays listed file by file
  ---
  duration_ms: 266.857978
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-2b89169d06ac-0123456789ab.slice
# Subtest: the folder and its tracked files carry through a second switch, an abort, a round and Archive
ok 256 - the folder and its tracked files carry through a second switch, an abort, a round and Archive
  ---
  duration_ms: 943.382313
  type: 'test'
  ...
# Subtest: where both bases ignore the same files a switch, an abort and a folder commit answer as before
ok 257 - where both bases ignore the same files a switch, an abort and a folder commit answer as before
  ---
  duration_ms: 448.754069
  type: 'test'
  ...
# Subtest: a file the new base gained and the thread merged leaves with an abort, and the next switch or round starts
ok 258 - a file the new base gained and the thread merged leaves with an abort, and the next switch or round starts
  ---
  duration_ms: 2275.177561
  type: 'test'
  ...
# Subtest: a file that a merge of another published branch brought leaves with an abort too
ok 259 - a file that a merge of another published branch brought leaves with an abort too
  ---
  duration_ms: 466.225438
  type: 'test'
  ...
# Subtest: private text over a merged file, on disk or staged, is only in the copy
ok 260 - private text over a merged file, on disk or staged, is only in the copy
  ---
  duration_ms: 4689.596595
  type: 'test'
  ...
# Subtest: private text over a file the new base tracked from the start is only in the copy, and the other work comes back
ok 261 - private text over a file the new base tracked from the start is only in the copy, and the other work comes back
  ---
  duration_ms: 1776.745114
  type: 'test'
  ...
# Subtest: a file the thread committed where the new base has one is named, not brought back, and lost by no abort
ok 262 - a file the thread committed where the new base has one is named, not brought back, and lost by no abort
  ---
  duration_ms: 2177.032888
  type: 'test'
  ...
# Subtest: a private file in the ignored folder stays beside a file the merge brought there, which leaves
ok 263 - a private file in the ignored folder stays beside a file the merge brought there, which leaves
  ---
  duration_ms: 1277.843532
  type: 'test'
  ...
# Subtest: a merge of the new base left stopped on conflicts takes its files with an abort, and copies none of them
ok 264 - a merge of the new base left stopped on conflicts takes its files with an abort, and copies none of them
  ---
  duration_ms: 629.224325
  type: 'test'
  ...
# Subtest: an edit of a merged file committed during the switch stays in the kept commit
ok 265 - an edit of a merged file committed during the switch stays in the kept commit
  ---
  duration_ms: 466.545586
  type: 'test'
  ...
# Subtest: an abort with merged and private files stopped at any saved step or after any command ends the same way
ok 266 - an abort with merged and private files stopped at any saved step or after any command ends the same way
  ---
  duration_ms: 48960.51564
  type: 'test'
  ...
# Subtest: an abort finishes with more files to keep than a command line can name
ok 267 - an abort finishes with more files to keep than a command line can name
  ---
  duration_ms: 1445.218065
  type: 'test'
  ...
# Subtest: files with names that patterns and lists could misread stay on disk, also where the new base takes them in again
ok 268 - files with names that patterns and lists could misread stay on disk, also where the new base takes them in again
  ---
  duration_ms: 888.280467
  type: 'test'
  ...
# Subtest: board relay authenticates, fences special agents, and relays once
ok 269 - board relay authenticates, fences special agents, and relays once
  ---
  duration_ms: 102.605931
  type: 'test'
  ...
# Subtest: catalog exposes fresh JSON-safe Unity metadata
ok 270 - catalog exposes fresh JSON-safe Unity metadata
  ---
  duration_ms: 2.076966
  type: 'test'
  ...
# Subtest: preparation validates id
ok 271 - preparation validates id
  ---
  duration_ms: 0.57854
  type: 'test'
  ...
# Subtest: Unity preparation adapts shared results and fetch messages
ok 272 - Unity preparation adapts shared results and fetch messages
  ---
  duration_ms: 0.449713
  type: 'test'
  ...
# Subtest: static preparation clones the entry
ok 273 - static preparation clones the entry
  ---
  duration_ms: 0.168453
  type: 'test'
  ...
# Subtest: Godot catalog and preparation use the pinned package
ok 274 - Godot catalog and preparation use the pinned package
  ---
  duration_ms: 0.31787
  type: 'test'
  ...
# Subtest: hook transports stdin for Claude, Pi and Antigravity with its environment session
ok 275 - hook transports stdin for Claude, Pi and Antigravity with its environment session
  ---
  duration_ms: 260.57793
  type: 'test'
  ...
# Subtest: Codex hook takes the last argument while stdin remains open
ok 276 - Codex hook takes the last argument while stdin remains open
  ---
  duration_ms: 113.836182
  type: 'test'
  ...
# Subtest: bridge attaches allowlisted hook_timing for Codex agent-turn-complete and Claude Stop and StopFailure
ok 277 - bridge attaches allowlisted hook_timing for Codex agent-turn-complete and Claude Stop and StopFailure
  ---
  duration_ms: 407.775312
  type: 'test'
  ...
# Subtest: bridge captures bridge_started_at before delayed stdin buffering and omits invalid optional metadata
ok 278 - bridge captures bridge_started_at before delayed stdin buffering and omits invalid optional metadata
  ---
  duration_ms: 271.559794
  type: 'test'
  ...
# Subtest: timing sanitizer and log formatter exclude malicious fields and invalid optional IDs
ok 279 - timing sanitizer and log formatter exclude malicious fields and invalid optional IDs
  ---
  duration_ms: 2.300996
  type: 'test'
  ...
# Subtest: async trace logger writes asynchronously to fd and drops on closed fd without throwing
ok 280 - async trace logger writes asynchronously to fd and drops on closed fd without throwing
  ---
  duration_ms: 1.753525
  type: 'test'
  ...
# Subtest: standalone Linux bridge completes live delivery and raw spooling while logger is still blocked
ok 281 - standalone Linux bridge completes live delivery and raw spooling while logger is still blocked
  ---
  duration_ms: 5421.603814
  type: 'test'
  ...
# Subtest: claude leadInputComposer, observeTerminalState, absent/file boundary, and queued_command attribution
ok 282 - claude leadInputComposer, observeTerminalState, absent/file boundary, and queued_command attribution
  ---
  duration_ms: 21.429343
  type: 'test'
  ...
# Subtest: structured Stop spools raw input privately without forwarding
ok 283 - structured Stop spools raw input privately without forwarding
  ---
  duration_ms: 49.78165
  type: 'test'
  ...
# Subtest: structured Stop failure exits cleanly and records a sanitized diagnostic
ok 284 - structured Stop failure exits cleanly and records a sanitized diagnostic
  ---
  duration_ms: 48.846506
  type: 'test'
  ...
# Subtest: branch creation waits for the repository queue
ok 285 - branch creation waits for the repository queue
  ---
  duration_ms: 58.515351
  type: 'test'
  ...
# Subtest: unknown cli reports the registry choices
ok 286 - unknown cli reports the registry choices
  ---
  duration_ms: 5.979164
  type: 'test'
  ...
# Subtest: recovery classifies panes and retries only Pi fatal stops on the recovery path
ok 287 - recovery classifies panes and retries only Pi fatal stops on the recovery path
  ---
  duration_ms: 14.72622
  type: 'test'
  ...
# Subtest: poll retries Pi fatal stops while other tools do not enter the Pi loop
ok 288 - poll retries Pi fatal stops while other tools do not enter the Pi loop
  ---
  duration_ms: 4.491209
  type: 'test'
  ...
# Subtest: pane capture joins wrapped lines only for Pi
ok 289 - pane capture joins wrapped lines only for Pi
  ---
  duration_ms: 4.20519
  type: 'test'
  ...
# Subtest: usage-source hook records Claude and Codex and ignores the other tools
ok 290 - usage-source hook records Claude and Codex and ignores the other tools
  ---
  duration_ms: 7.26392
  type: 'test'
  ...
# Subtest: login state responses scrub keys for every tool
ok 291 - login state responses scrub keys for every tool
  ---
  duration_ms: 19.575545
  type: 'test'
  ...
# Subtest: launch version gates apply to Pi and Kimi and preserve their exact errors
ok 292 - launch version gates apply to Pi and Kimi and preserve their exact errors
  ---
  duration_ms: 38.528917
  type: 'test'
  ...
# Subtest: preflight passes account CODEX_HOME only for a directory and maps exit status
ok 293 - preflight passes account CODEX_HOME only for a directory and maps exit status
  ---
  duration_ms: 52.851402
  type: 'test'
  ...
# Subtest: launch preparation selects project keys and dropped MCP settings per tool
ok 294 - launch preparation selects project keys and dropped MCP settings per tool
  ---
  duration_ms: 154.3874
  type: 'test'
  ...
# Subtest: transcript copy redacts Pi lines and preserves lines for the other tools
ok 295 - transcript copy redacts Pi lines and preserves lines for the other tools
  ---
  duration_ms: 10.975942
  type: 'test'
  ...
# Subtest: status version checks retain per-tool results and version messages
ok 296 - status version checks retain per-tool results and version messages
  ---
  duration_ms: 31.708468
  type: 'test'
  ...
# Subtest: login starts each tool with its own executable and working directory
ok 297 - login starts each tool with its own executable and working directory
  ---
  duration_ms: 12.83468
  type: 'test'
  ...
# Subtest: round refuses while a merge waits in the Windows check
ok 298 - round refuses while a merge waits in the Windows check
  ---
  duration_ms: 10.549965
  type: 'test'
  ...
# Subtest: round journal fences writes and helper starts across service restart
ok 299 - round journal fences writes and helper starts across service restart
  ---
  duration_ms: 29.986834
  type: 'test'
  ...
# Subtest: uncontended start reserves synchronously and waits for a held thread lock
ok 300 - uncontended start reserves synchronously and waits for a held thread lock
  ---
  duration_ms: 5.134974
  type: 'test'
  ...
# Subtest: a chosen base starts at its latest commit and no choice starts from the default
ok 301 - a chosen base starts at its latest commit and no choice starts from the default
  ---
  duration_ms: 149.786972
  type: 'test'
  ...
# Subtest: a deleted base is missing despite a stale copy, and an unreachable remote is not
ok 302 - a deleted base is missing despite a stale copy, and an unreachable remote is not
  ---
  duration_ms: 99.613699
  type: 'test'
  ...
# Subtest: every return path reports the recorded base after the default changes
ok 303 - every return path reports the recorded base after the default changes
  ---
  duration_ms: 236.89398
  type: 'test'
  ...
# Subtest: a lead start with the new default picked by name reports it as the repository default
ok 304 - a lead start with the new default picked by name reports it as the repository default
  ---
  duration_ms: 121.428992
  type: 'test'
  ...
# Subtest: a lead continuing a published branch reports the default GitHub has now
ok 305 - a lead continuing a published branch reports the default GitHub has now
  ---
  duration_ms: 130.582778
  type: 'test'
  ...
# Subtest: workers, verifiers, planning and a reused checkout read the clone default and never list the remote
ok 306 - workers, verifiers, planning and a reused checkout read the clone default and never list the remote
  ---
  duration_ms: 187.560268
  type: 'test'
  ...
# Subtest: the clone default is used when GitHub names none, and an unreachable remote still fails the start
ok 307 - the clone default is used when GitHub names none, and an unreachable remote still fails the start
  ---
  duration_ms: 131.27134
  type: 'test'
  ...
# Subtest: code submission uses exact targets, cleans buffers on success and failure, and checks only Pi prompts
ok 308 - code submission uses exact targets, cleans buffers on success and failure, and checks only Pi prompts
  ---
  duration_ms: 58.112828
  type: 'test'
  ...
# Subtest: real tmux has no wheelchair buffers after success, paste failure or Enter failure
ok 309 - real tmux has no wheelchair buffers after success, paste failure or Enter failure
  ---
  duration_ms: 93.07995
  type: 'test'
  ...
# Subtest: onTurnEnded extracts model_evidence independently of usage_offset and recovers source_effort
ok 310 - onTurnEnded extracts model_evidence independently of usage_offset and recovers source_effort
  ---
  duration_ms: 6.89976
  type: 'test'
  ...
# Subtest: onTurnEnded handles hooks without turn-id only when newly read context is unambiguous and respects pane_baseline
ok 311 - onTurnEnded handles hooks without turn-id only when newly read context is unambiguous and respects pane_baseline
  ---
  duration_ms: 1.795015
  type: 'test'
  ...
# Subtest: submissionBoundary and correlation handle new turn, delayed hook, steering, unbound startup, and turn_aborted
ok 312 - submissionBoundary and correlation handle new turn, delayed hook, steering, unbound startup, and turn_aborted
  ---
  duration_ms: 4.655024
  type: 'test'
  ...
# Subtest: usageFrom, onTurnEnded, and parseUsage classify ordinary, reserve, and bucketless readings
ok 313 - usageFrom, onTurnEnded, and parseUsage classify ordinary, reserve, and bucketless readings
  ---
  duration_ms: 1.935154
  type: 'test'
  ...
# Subtest: command passes explicit model and effort on resume
ok 314 - command passes explicit model and effort on resume
  ---
  duration_ms: 0.957798
  type: 'test'
  ...
# Subtest: onTurnEnded ignores pre-baseline source quota on replacement pane while keeping sourceView and later destination quota
ok 315 - onTurnEnded ignores pre-baseline source quota on replacement pane while keeping sourceView and later destination quota
  ---
  duration_ms: 2.520666
  type: 'test'
  ...
# Subtest: Codex leadInputComposer distinguishes empty, verified draft, pasteIndicator, clipped, and overlay panes
ok 316 - Codex leadInputComposer distinguishes empty, verified draft, pasteIndicator, clipped, and overlay panes
  ---
  duration_ms: 2.437748
  type: 'test'
  ...
# Subtest: Codex leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion handle acceptance, same-turn Send now, abort, and negatives
ok 317 - Codex leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion handle acceptance, same-turn Send now, abort, and negatives
  ---
  duration_ms: 4.185121
  type: 'test'
  ...
# Subtest: Codex observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
ok 318 - Codex observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
  ---
  duration_ms: 2.800544
  type: 'test'
  ...
# Subtest: Codex leadInputEvidence rejects unbound explicit UserMessage rows, thread/file mismatches, and later unrelated duplicates
ok 319 - Codex leadInputEvidence rejects unbound explicit UserMessage rows, thread/file mismatches, and later unrelated duplicates
  ---
  duration_ms: 1.98558
  type: 'test'
  ...
# Subtest: idle initialize binds first Codex role turn to an unbound receipt
ok 320 - idle initialize binds first Codex role turn to an unbound receipt
  ---
  duration_ms: 1.373035
  type: 'test'
  ...
# Subtest: Codex model picker: every selected row and the wrapped forms are a recognised modal with no composer
ok 321 - Codex model picker: every selected row and the wrapped forms are a recognised modal with no composer
  ---
  duration_ms: 1.736773
  type: 'test'
  ...
# Subtest: Codex model picker: partial pictures block input but never offer a key
ok 322 - Codex model picker: partial pictures block input but never offer a key
  ---
  duration_ms: 1.571295
  type: 'test'
  ...
# Subtest: Codex model picker: scrollback mentions, a live composer and long pastes are not the picker
ok 323 - Codex model picker: scrollback mentions, a live composer and long pastes are not the picker
  ---
  duration_ms: 0.821015
  type: 'test'
  ...
# Subtest: (1) bound matched success in observed rollout shape
ok 324 - (1) bound matched success in observed rollout shape
  ---
  duration_ms: 70.67259
  type: 'test'
  ...
# Subtest: (2) open or newer turn declines recovery
ok 325 - (2) open or newer turn declines recovery
  ---
  duration_ms: 25.409691
  type: 'test'
  ...
# Subtest: (3) failed/interrupted or partial evidence declines recovery
ok 326 - (3) failed/interrupted or partial evidence declines recovery
  ---
  duration_ms: 38.536171
  type: 'test'
  ...
# Subtest: (4) missing baseline still acknowledges ordinary submit without generation
ok 327 - (4) missing baseline still acknowledges ordinary submit without generation
  ---
  duration_ms: 14.291064
  type: 'test'
  ...
# Subtest: (5) dropped app input then different terminal input declines recovery
ok 328 - (5) dropped app input then different terminal input declines recovery
  ---
  duration_ms: 14.457534
  type: 'test'
  ...
# Subtest: (6) confirmed empty Enter while enrolled returns noop:true and retains generation
ok 329 - (6) confirmed empty Enter while enrolled returns noop:true and retains generation
  ---
  duration_ms: 24.817165
  type: 'test'
  ...
# Subtest: (7) long incremental scan including record spanning one scan budget
ok 330 - (7) long incremental scan including record spanning one scan budget
  ---
  duration_ms: 17.295069
  type: 'test'
  ...
# Subtest: (8) legacy submit invalidates enrolled generation
ok 331 - (8) legacy submit invalidates enrolled generation
  ---
  duration_ms: 18.409217
  type: 'test'
  ...
# Subtest: (9) genuine hook first attaches top-level generation including guarded send
ok 332 - (9) genuine hook first attaches top-level generation including guarded send
  ---
  duration_ms: 20.845794
  type: 'test'
  ...
# Subtest: a genuine hook for another provider turn cannot claim a generation by matching text alone
ok 333 - a genuine hook for another provider turn cannot claim a generation by matching text alone
  ---
  duration_ms: 14.438577
  type: 'test'
  ...
# Subtest: (10) old genuine duplicate after inferred while newer active leaves seq/activity unchanged
ok 334 - (10) old genuine duplicate after inferred while newer active leaves seq/activity unchanged
  ---
  duration_ms: 23.641287
  type: 'test'
  ...
# Subtest: (11) machine restart returns same prepared ID, seq and limit reading after overlapping write
ok 335 - (11) machine restart returns same prepared ID, seq and limit reading after overlapping write
  ---
  duration_ms: 21.021701
  type: 'test'
  ...
# Subtest: (12) replay after new terminal start, guard stale/blocked before submit, and same-ID duplicate before guard
ok 336 - (12) replay after new terminal start, guard stale/blocked before submit, and same-ID duplicate before guard
  ---
  duration_ms: 23.427066
  type: 'test'
  ...
# Subtest: (13) ineligible sessions return 501 and ordinary events of another session flow
ok 337 - (13) ineligible sessions return 501 and ordinary events of another session flow
  ---
  duration_ms: 9.636683
  type: 'test'
  ...
# Subtest: (14) metadata-only diagnostics on rejected rollout or pane observation
ok 338 - (14) metadata-only diagnostics on rejected rollout or pane observation
  ---
  duration_ms: 12.658722
  type: 'test'
  ...
# Subtest: (15) guard precheck requires caughtUp, bound file identity, and ready pane
ok 339 - (15) guard precheck requires caughtUp, bound file identity, and ready pane
  ---
  duration_ms: 20.466164
  type: 'test'
  ...
# Subtest: (16) transient read failure preserves scan progress
ok 340 - (16) transient read failure preserves scan progress
  ---
  duration_ms: 15.302646
  type: 'test'
  ...
# Subtest: (17) distinct start after first unmatched candidate invalidates recovery
ok 341 - (17) distinct start after first unmatched candidate invalidates recovery
  ---
  duration_ms: 13.498454
  type: 'test'
  ...
# Subtest: (18) failed durable publication does not return unpersisted prepared completion on retry
ok 342 - (18) failed durable publication does not return unpersisted prepared completion on retry
  ---
  duration_ms: 15.933937
  type: 'test'
  ...
# Subtest: (19) empty Enter classifies noop while busy with empty composer, not with draft or overlay
ok 343 - (19) empty Enter classifies noop while busy with empty composer, not with draft or overlay
  ---
  duration_ms: 15.453756
  type: 'test'
  ...
# Subtest: (20) concurrent first enrollments share one persisted HMAC key across restart
ok 344 - (20) concurrent first enrollments share one persisted HMAC key across restart
  ---
  duration_ms: 24.209699
  type: 'test'
  ...
# Subtest: (21) pre-submit guard survives temporary read obstacle and refuses without next enrollment
ok 345 - (21) pre-submit guard survives temporary read obstacle and refuses without next enrollment
  ---
  duration_ms: 21.236112
  type: 'test'
  ...
# Subtest: (22) managed submit and duplicate include turn_end_seq, and preparation advances usage_offset
ok 346 - (22) managed submit and duplicate include turn_end_seq, and preparation advances usage_offset
  ---
  duration_ms: 21.257994
  type: 'test'
  ...
# Subtest: (23) dense synthetic rollout reads at most budget per poll and completes
ok 347 - (23) dense synthetic rollout reads at most budget per poll and completes
  ---
  duration_ms: 26.781954
  type: 'test'
  ...
# Subtest: (24) restart mid-record drops buffered pieces, resumes from saved complete-row offset, and completes
ok 348 - (24) restart mid-record drops buffered pieces, resumes from saved complete-row offset, and completes
  ---
  duration_ms: 25.764933
  type: 'test'
  ...
# Subtest: (25) managedTurn helpers accept exact ownedDraft when retrying Enter-only and reject mismatched drafts
ok 349 - (25) managedTurn helpers accept exact ownedDraft when retrying Enter-only and reject mismatched drafts
  ---
  duration_ms: 0.884417
  type: 'test'
  ...
# Subtest: structured abort retains the attributed generation for the real Stop
ok 350 - structured abort retains the attributed generation for the real Stop
  ---
  duration_ms: 16.34674
  type: 'test'
  ...
# Subtest: structured scanner prepares an interruption only for the matching enrolled receipt
ok 351 - structured scanner prepares an interruption only for the matching enrolled receipt
  ---
  duration_ms: 0.754918
  type: 'test'
  ...
# Subtest: structured Stop-first success at quota prepares one verified completion
ok 352 - structured Stop-first success at quota prepares one verified completion
  ---
  duration_ms: 19.089102
  type: 'test'
  ...
# Subtest: structured Stop-first ordinary limit prepares one verified completion
ok 353 - structured Stop-first ordinary limit prepares one verified completion
  ---
  duration_ms: 15.551393
  type: 'test'
  ...
# Subtest: structured Stop-first windowless bucketless limit prepares one verified completion
ok 354 - structured Stop-first windowless bucketless limit prepares one verified completion
  ---
  duration_ms: 17.650872
  type: 'test'
  ...
# Subtest: structured scanner-first success at quota prepares one verified completion
ok 355 - structured scanner-first success at quota prepares one verified completion
  ---
  duration_ms: 17.403076
  type: 'test'
  ...
# Subtest: structured scanner-first ordinary limit prepares one verified completion
ok 356 - structured scanner-first ordinary limit prepares one verified completion
  ---
  duration_ms: 16.666433
  type: 'test'
  ...
# Subtest: structured scanner-first windowless bucketless limit prepares one verified completion
ok 357 - structured scanner-first windowless bucketless limit prepares one verified completion
  ---
  duration_ms: 17.849553
  type: 'test'
  ...
# Subtest: a structured startup limit guards Continue before pasting a lead's draft
ok 358 - a structured startup limit guards Continue before pasting a lead's draft
  ---
  duration_ms: 15.798207
  type: 'test'
  ...
# Subtest: a structured startup limit guards Continue before pasting a worker's draft
ok 359 - a structured startup limit guards Continue before pasting a worker's draft
  ---
  duration_ms: 13.797126
  type: 'test'
  ...
# Subtest: enrolled structured receipt recovers a missed successful Stop
ok 360 - enrolled structured receipt recovers a missed successful Stop
  ---
  duration_ms: 36.427554
  type: 'test'
  ...
# Subtest: enrolled structured receipt recovers a missed interrupted Stop
ok 361 - enrolled structured receipt recovers a missed interrupted Stop
  ---
  duration_ms: 16.676662
  type: 'test'
  ...
# Subtest: real immediate script completes at its matching output
ok 362 - real immediate script completes at its matching output
  ---
  duration_ms: 19.41612
  type: 'test'
  ...
# Subtest: real yielded cell finishes on wait
ok 363 - real yielded cell finishes on wait
  ---
  duration_ms: 0.952879
  type: 'test'
  ...
# Subtest: real mixed scripts start operations and cut short yielded steps
ok 364 - real mixed scripts start operations and cut short yielded steps
  ---
  duration_ms: 0.853948
  type: 'test'
  ...
# Subtest: real poll chain ends yielded operation with exit 1
ok 365 - real poll chain ends yielded operation with exit 1
  ---
  duration_ms: 0.584582
  type: 'test'
  ...
# Subtest: real token count uses last usage and context window
ok 366 - real token count uses last usage and context window
  ---
  duration_ms: 0.267874
  type: 'test'
  ...
# Subtest: script targets, polls, state round trip and failure
ok 367 - script targets, polls, state round trip and failure
  ---
  duration_ms: 0.493878
  type: 'test'
  ...
# Subtest: script headers control completion and failure, not error words in the body
ok 368 - script headers control completion and failure, not error words in the body
  ---
  duration_ms: 0.373036
  type: 'test'
  ...
# Subtest: consultation activity hides the whole enclosing command
ok 369 - consultation activity hides the whole enclosing command
  ---
  duration_ms: 0.155137
  type: 'test'
  ...
# Subtest: consultation transcript keeps yielded cell and shell polls private across intervening calls
ok 370 - consultation transcript keeps yielded cell and shell polls private across intervening calls
  ---
  duration_ms: 3.330842
  type: 'test'
  ...
# Subtest: wrapped Codex consultation polls and nested tagged results stay private before clipping
ok 371 - wrapped Codex consultation polls and nested tagged results stay private before clipping
  ---
  duration_ms: 0.968678
  type: 'test'
  ...
# Subtest: consultation CLI builds the two target forms and reply without changing ordinary actions
ok 372 - consultation CLI builds the two target forms and reply without changing ordinary actions
  ---
  duration_ms: 2.760737
  type: 'test'
  ...
# Subtest: the next Stop on a long rollout reaches the event spool in one poll
ok 373 - the next Stop on a long rollout reaches the event spool in one poll
  ---
  duration_ms: 33.666776
  type: 'test'
  ...
# Subtest: offline polling advances another pane and retains a pending Stop across restart
ok 374 - offline polling advances another pane and retains a pending Stop across restart
  ---
  duration_ms: 15.009834
  type: 'test'
  ...
# Subtest: duplicate raw Stop after preparation and restart reuses original identity and evidence
ok 375 - duplicate raw Stop after preparation and restart reuses original identity and evidence
  ---
  duration_ms: 13.7366
  type: 'test'
  ...
# Subtest: non-success receipt lookup and same-ID retry recover acceptance without another paste while relay is paused
ok 376 - non-success receipt lookup and same-ID retry recover acceptance without another paste while relay is paused
  ---
  duration_ms: 11.53205
  type: 'test'
  ...
# Subtest: structured intake persists another pane while outbound relay is stalled
ok 377 - structured intake persists another pane while outbound relay is stalled
  ---
  duration_ms: 5032.953004
  type: 'test'
  ...
# Subtest: restart replays the prepared payload before retiring a matching raw item
ok 378 - restart replays the prepared payload before retiring a matching raw item
  ---
  duration_ms: 22.614937
  type: 'test'
  ...
# Subtest: a verified first Stop binds the pane even after a newer turn has started
ok 379 - a verified first Stop binds the pane even after a newer turn has started
  ---
  duration_ms: 13.050143
  type: 'test'
  ...
# Subtest: an older Stop does not advance submit evidence while the new paste is being checked
ok 380 - an older Stop does not advance submit evidence while the new paste is being checked
  ---
  duration_ms: 10.352126
  type: 'test'
  ...
# Subtest: binding the first Stop preserves another pending observation on the same rollout
ok 381 - binding the first Stop preserves another pending observation on the same rollout
  ---
  duration_ms: 37.575597
  type: 'test'
  ...
# Subtest: an in-flight receipt lookup preserves a concurrent terminal acknowledgement
ok 382 - an in-flight receipt lookup preserves a concurrent terminal acknowledgement
  ---
  duration_ms: 8.331578
  type: 'test'
  ...
# Subtest: validates IDs and first binding, claimed paths and pane identity
ok 383 - validates IDs and first binding, claimed paths and pane identity
  ---
  duration_ms: 5.226399
  type: 'test'
  ...
# Subtest: pending continuation, partial row, terminal errors, interruption and adjacent turn
ok 384 - pending continuation, partial row, terminal errors, interruption and adjacent turn
  ---
  duration_ms: 2.083318
  type: 'test'
  ...
# Subtest: ordinary exhaustion selects correct reset and ignores other turns and buckets
ok 385 - ordinary exhaustion selects correct reset and ignores other turns and buckets
  ---
  duration_ms: 2.445303
  type: 'test'
  ...
# Subtest: only exact ordinary or truly bucketless quota evidence reaches placement
ok 386 - only exact ordinary or truly bucketless quota evidence reaches placement
  ---
  duration_ms: 2.844358
  type: 'test'
  ...
# Subtest: empty reached answer and interrupted limit resume; cursor cannot change turns
ok 387 - empty reached answer and interrupted limit resume; cursor cannot change turns
  ---
  duration_ms: 1.425515
  type: 'test'
  ...
# Subtest: continued turn uses the rollout reading time after the first Stop
ok 388 - continued turn uses the rollout reading time after the first Stop
  ---
  duration_ms: 0.615891
  type: 'test'
  ...
# Subtest: large complete rows advance in bounded passes and escaped paths are rejected
ok 389 - large complete rows advance in bounded passes and escaped paths are rejected
  ---
  duration_ms: 3.61115
  type: 'test'
  ...
# Subtest: successive Stops reuse the verified log boundary and still read the latest turn
ok 390 - successive Stops reuse the verified log boundary and still read the latest turn
  ---
  duration_ms: 5.729595
  type: 'test'
  ...
# Subtest: a rewritten log with the same inode does not reuse its old Stop boundary
ok 391 - a rewritten log with the same inode does not reuse its old Stop boundary
  ---
  duration_ms: 5.702673
  type: 'test'
  ...
# Subtest: only the hook review overlay is dismissed before readiness
ok 392 - only the hook review overlay is dismissed before readiness
  ---
  duration_ms: 1.454041
  type: 'test'
  ...
# Subtest: a structured start waits for the loaded composer even if the splash shows the prompt
ok 393 - a structured start waits for the loaded composer even if the splash shows the prompt
  ---
  duration_ms: 0.597617
  type: 'test'
  ...
# Subtest: effective policy gates structured and older legacy launches, and unreadable policy fails closed
ok 394 - effective policy gates structured and older legacy launches, and unreadable policy fails closed
  ---
  duration_ms: 729.490257
  type: 'test'
  ...
# Subtest: 1 runs in cwd and captures output
ok 395 - 1 runs in cwd and captures output
  ---
  duration_ms: 78.578741
  type: 'test'
  ...
# Subtest: 2 finished ids prevent another spawn
ok 396 - 2 finished ids prevent another spawn
  ---
  duration_ms: 70.543372
  type: 'test'
  ...
# Subtest: 3 running ids prevent another spawn
ok 397 - 3 running ids prevent another spawn
  ---
  duration_ms: 368.895448
  type: 'test'
  ...
# Subtest: 3a dedupe precedes validation for finished and running ids
ok 398 - 3a dedupe precedes validation for finished and running ids
  ---
  duration_ms: 437.503586
  type: 'test'
  ...
# Subtest: 4 invalid inputs and cwd refuse without spawning
ok 399 - 4 invalid inputs and cwd refuse without spawning
  ---
  duration_ms: 1.477585
  type: 'test'
  ...
# Subtest: 4a rejects oversized, NUL-containing, and empty-id requests without tracking
ok 400 - 4a rejects oversized, NUL-containing, and empty-id requests without tracking
  ---
  duration_ms: 0.705825
  type: 'test'
  ...
# Subtest: 4b missing process group does not throw
ok 401 - 4b missing process group does not throw
  ---
  duration_ms: 0.146351
  type: 'test'
  ...
# Subtest: 5 stdin is closed
ok 402 - 5 stdin is closed
  ---
  duration_ms: 67.058194
  type: 'test'
  ...
# Subtest: 6 filters wheelchair environment
ok 403 - 6 filters wheelchair environment
  ---
  duration_ms: 68.703752
  type: 'test'
  ...
# Subtest: 7 output retains first and last 32 KiB
ok 404 - 7 output retains first and last 32 KiB
  ---
  duration_ms: 144.325509
  type: 'test'
  ...
# Subtest: 8 timeout reports partial output
ok 405 - 8 timeout reports partial output
  ---
  duration_ms: 157.205877
  type: 'test'
  ...
# Subtest: 9 shell exit cleans background process before recording
ok 406 - 9 shell exit cleans background process before recording
  ---
  duration_ms: 109.453991
  type: 'test'
  ...
# Subtest: 10 reload kills group and records restart failure
ok 407 - 10 reload kills group and records restart failure
  ---
  duration_ms: 67.135021
  type: 'test'
  ...
# Subtest: 11 delivery retries 500 and completes on 200 or 409
ok 408 - 11 delivery retries 500 and completes on 200 or 409
  ---
  duration_ms: 190.364126
  type: 'test'
  ...
# Subtest: 12 tracking file has mode 600
ok 409 - 12 tracking file has mode 600
  ---
  duration_ms: 74.315731
  type: 'test'
  ...
# Subtest: 13 records a non-zero shell exit
ok 410 - 13 records a non-zero shell exit
  ---
  duration_ms: 70.027131
  type: 'test'
  ...
# Subtest: 14 records a signal exit as 128 plus the signal number
ok 411 - 14 records a signal exit as 128 plus the signal number
  ---
  duration_ms: 68.502927
  type: 'test'
  ...
# Subtest: live output advances only after delivery and terminal output cleans up
ok 412 - live output advances only after delivery and terminal output cleans up
  ---
  duration_ms: 114.484645
  type: 'test'
  ...
# Subtest: live output retains only the first and last 32 KiB
ok 413 - live output retains only the first and last 32 KiB
  ---
  duration_ms: 95.251085
  type: 'test'
  ...
# Subtest: live output retries errors and 409 with the latest snapshot
ok 414 - live output retries errors and 409 with the latest snapshot
  ---
  duration_ms: 113.85702
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-0a7bf06b73b3.slice
# machine service listening on 127.0.0.1:37163
# Subtest: service route uses hub authorization and reports validation
ok 415 - service route uses hub authorization and reports validation
  ---
  duration_ms: 136.738019
  type: 'test'
  ...
# Subtest: interrupted response rejects and the next command delivery succeeds
ok 416 - interrupted response rejects and the next command delivery succeeds
  ---
  duration_ms: 149.629728
  type: 'test'
  ...
# Subtest: stdout and stderr retain write order
ok 417 - stdout and stderr retain write order
  ---
  duration_ms: 69.91723
  type: 'test'
  ...
# Subtest: timeout retains the original SIGKILL deadline when cleanup is delayed
ok 418 - timeout retains the original SIGKILL deadline when cleanup is delayed
  ---
  duration_ms: 1731.472742
  type: 'test'
  ...
# Subtest: a dropped response releases tick for a later delivery
ok 419 - a dropped response releases tick for a later delivery
  ---
  duration_ms: 114.092662
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-6edb6198b8b4.slice
# machine service listening on 127.0.0.1:43593
# Subtest: decline persists an unseen id and prevents a later start
ok 420 - decline persists an unseen id and prevents a later start
  ---
  duration_ms: 43.634865
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-448436c1b0f8.slice
# machine service listening on 127.0.0.1:39297
# Subtest: decline preserves running and finished results
ok 421 - decline preserves running and finished results
  ---
  duration_ms: 420.35827
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-2f6e99bfa3f3.slice
# machine service listening on 127.0.0.1:33099
# Subtest: decline validates id and thread id
ok 422 - decline validates id and thread id
  ---
  duration_ms: 51.979297
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-55856f5d054e.slice
# machine service listening on 127.0.0.1:39763
# machine: screen teardown failed: wcscreen-55856f5d054e-thread.slice
# Subtest: archive refuses a running command without mutation, then succeeds without a command write
ok 423 - archive refuses a running command without mutation, then succeeds without a command write
  ---
  duration_ms: 557.261676
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-9ebab6fcc2ab.slice
# machine service listening on 127.0.0.1:46421
# machine: screen teardown failed: wcscreen-9ebab6fcc2ab-retained.slice
# Subtest: completed archive with a retained checkout refuses a later start
ok 424 - completed archive with a retained checkout refuses a later start
  ---
  duration_ms: 93.858261
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-47f11fbe327c.slice
# machine service listening on 127.0.0.1:45291
# machine: screen teardown failed: wcscreen-47f11fbe327c-aside-order.slice
# Subtest: archive stops aside turns only after command check passes and before touching sessions
ok 425 - archive stops aside turns only after command check passes and before touching sessions
  ---
  duration_ms: 553.225629
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-532b6fc9ade2.slice
# machine service listening on 127.0.0.1:45427
# Subtest: aside turn stopped while initial save is pending does not launch run
ok 426 - aside turn stopped while initial save is pending does not launch run
  ---
  duration_ms: 39.141391
  type: 'test'
  ...
# Subtest: cancel kills the process group once and retains truncated partial output
ok 427 - cancel kills the process group once and retains truncated partial output
  ---
  duration_ms: 287.637532
  type: 'test'
  ...
# Subtest: cancel wins even when SIGTERM handler exits zero
ok 428 - cancel wins even when SIGTERM handler exits zero
  ---
  duration_ms: 101.093236
  type: 'test'
  ...
# Subtest: cancel before timeout wins and clears the timeout
ok 429 - cancel before timeout wins and clears the timeout
  ---
  duration_ms: 539.835403
  type: 'test'
  ...
# Subtest: timeout before cancel wins and rejects cancellation
ok 430 - timeout before cancel wins and rejects cancellation
  ---
  duration_ms: 3522.994829
  type: 'test'
  ...
# Subtest: silent cancellation delivers a running tick without new bytes
ok 431 - silent cancellation delivers a running tick without new bytes
  ---
  duration_ms: 377.484151
  type: 'test'
  ...
# Subtest: restart with persisted cancellation delivers tick and recovers cancelled
ok 432 - restart with persisted cancellation delivers tick and recovers cancelled
  ---
  duration_ms: 21.695914
  type: 'test'
  ...
# Subtest: cancel during restart cleanup persists and recovers cancelled
ok 433 - cancel during restart cleanup persists and recovers cancelled
  ---
  duration_ms: 22.09488
  type: 'test'
  ...
# Subtest: cancel validates requests and reconciles terminal entries and history
ok 434 - cancel validates requests and reconciles terminal entries and history
  ---
  duration_ms: 271.509488
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-4dec85c13f02.slice
# machine service listening on 127.0.0.1:41505
# Subtest: cancel HTTP route requires hub authorization and returns 200 400 and 409
ok 435 - cancel HTTP route requires hub authorization and returns 200 400 and 409
  ---
  duration_ms: 104.625184
  type: 'test'
  ...
# Subtest: a confirmed Archive fence serializes behind admitted starts, cancels by ledger and group, and refuses later starts
ok 436 - a confirmed Archive fence serializes behind admitted starts, cancels by ledger and group, and refuses later starts
  ---
  duration_ms: 82.394382
  type: 'test'
  ...
# Subtest: complete ordered cohort includes evidence and no-evidence reports without leaking entries
ok 437 - complete ordered cohort includes evidence and no-evidence reports without leaking entries
  ---
  duration_ms: 3.284633
  type: 'test'
  ...
# Subtest: missing slot, mismatched round metadata, ambiguous or unbound reports are refused
ok 438 - missing slot, mismatched round metadata, ambiguous or unbound reports are refused
  ---
  duration_ms: 1.524987
  type: 'test'
  ...
# Subtest: replacement must identify its predecessor and have its own bound result
ok 439 - replacement must identify its predecessor and have its own bound result
  ---
  duration_ms: 0.664946
  type: 'test'
  ...
# Subtest: same revision does not combine rounds; only older uncheckpointed round may be abandoned
ok 440 - same revision does not combine rounds; only older uncheckpointed round may be abandoned
  ---
  duration_ms: 1.19846
  type: 'test'
  ...
# Subtest: wrong run, wrong starter, stopped or older sharer and private result scope are refused
ok 441 - wrong run, wrong starter, stopped or older sharer and private result scope are refused
  ---
  duration_ms: 0.676689
  type: 'test'
  ...
# Subtest: stable worker identity, payload conflicts, selections and snapshot isolation
ok 442 - stable worker identity, payload conflicts, selections and snapshot isolation
  ---
  duration_ms: 15.635625
  type: 'test'
  ...
# Subtest: verifier selected report, legacy hold disposition, expiry and no evidence
ok 443 - verifier selected report, legacy hold disposition, expiry and no evidence
  ---
  duration_ms: 12.004978
  type: 'test'
  ...
# Subtest: one checkpoint records whole roster while copy remains pending and excludes late results
ok 444 - one checkpoint records whole roster while copy remains pending and excludes late results
  ---
  duration_ms: 5.908939
  type: 'test'
  ...
# Subtest: copy reconciles interrupted staging and rename with stable basename after restart
ok 445 - copy reconciles interrupted staging and rename with stable basename after restart
  ---
  duration_ms: 215.152986
  type: 'test'
  ...
# Subtest: ready sibling relays independently and exact sealed bytes retry with durable terminal receipts
ok 446 - ready sibling relays independently and exact sealed bytes retry with durable terminal receipts
  ---
  duration_ms: 5.70105
  type: 'test'
  ...
# Subtest: cleanup survives restart and partial removal, rechecking exact target
ok 447 - cleanup survives restart and partial removal, rechecking exact target
  ---
  duration_ms: 4.473014
  type: 'test'
  ...
# Subtest: parser retains screenshot when optional data are malformed and filters observations
ok 448 - parser retains screenshot when optional data are malformed and filters observations
  ---
  duration_ms: 0.544194
  type: 'test'
  ...
# Subtest: blocked copy does not delay a ready sibling and abandonment releases its hold
ok 449 - blocked copy does not delay a ready sibling and abandonment releases its hold
  ---
  duration_ms: 5.356308
  type: 'test'
  ...
# Subtest: cleanup cannot accept a removed receipt for a different target
ok 450 - cleanup cannot accept a removed receipt for a different target
  ---
  duration_ms: 1.019126
  type: 'test'
  ...
# Subtest: a stalled source does not stop another report from reaching transport
ok 451 - a stalled source does not stop another report from reaching transport
  ---
  duration_ms: 6.260754
  type: 'test'
  ...
# Subtest: seal contains exact public fields and stores the hub receipt after a lost acknowledgement
ok 452 - seal contains exact public fields and stores the hub receipt after a lost acknowledgement
  ---
  duration_ms: 10.237756
  type: 'test'
  ...
# Subtest: custody reads through the authorized descriptor and refuses a sibling alias
ok 453 - custody reads through the authorized descriptor and refuses a sibling alias
  ---
  duration_ms: 5.642047
  type: 'test'
  ...
# Subtest: unused holds end at sharing and abandoned attempts keep late evidence private after restart
ok 454 - unused holds end at sharing and abandoned attempts keep late evidence private after restart
  ---
  duration_ms: 1.955923
  type: 'test'
  ...
# Subtest: historical late registration keeps its receipt and cannot enter a checkpoint
ok 455 - historical late registration keeps its receipt and cannot enter a checkpoint
  ---
  duration_ms: 1.403734
  type: 'test'
  ...
# Subtest: historical duplicate of an abandoned receipt remains accepted and private
ok 456 - historical duplicate of an abandoned receipt remains accepted and private
  ---
  duration_ms: 1.285627
  type: 'test'
  ...
# Subtest: deferred cleanup holds all worker revisions while one capture remains pending
ok 457 - deferred cleanup holds all worker revisions while one capture remains pending
  ---
  duration_ms: 2.720611
  type: 'test'
  ...
# Subtest: direct capture keeps bounded labels, exact mockups and a safe refused half
ok 458 - direct capture keeps bounded labels, exact mockups and a safe refused half
  ---
  duration_ms: 5.151285
  type: 'test'
  ...
# Subtest: mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice
ok 459 - mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice
  ---
  duration_ms: 0.326386
  type: 'test'
  ...
# Subtest: normalizes optional public text for unsealed persisted choices without changing checkpoint identity
ok 460 - normalizes optional public text for unsealed persisted choices without changing checkpoint identity
  ---
  duration_ms: 7.303555
  type: 'test'
  ...
# Subtest: recovery custody holds Archive across restart until exact registered sources are copied or missing
ok 461 - recovery custody holds Archive across restart until exact registered sources are copied or missing
  ---
  duration_ms: 15.377409
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-0cbbf3ea4435.slice
# machine service listening on 127.0.0.1:44935
# Subtest: authenticated exact mockup reads distinguish absence, unsafe sources and retryable failures
ok 462 - authenticated exact mockup reads distinguish absence, unsafe sources and retryable failures
  ---
  duration_ms: 256.092218
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42279
# machine service listening on 127.0.0.1:44223
# Subtest: C1 Confirm Archive keeps unjournaled upload and screen sources across machine restart
ok 463 - C1 Confirm Archive keeps unjournaled upload and screen sources across machine restart
  ---
  duration_ms: 130.931797
  type: 'test'
  ...
# Subtest: custody omitSlot records idempotent v2 omissions, refuses conflicts and abandons late intake
ok 464 - custody omitSlot records idempotent v2 omissions, refuses conflicts and abandons late intake
  ---
  duration_ms: 17.107249
  type: 'test'
  ...
# Subtest: authority enforces exact sanctioned omission, retains slot_count=2 and rejects malformed/foreign omissions
ok 465 - authority enforces exact sanctioned omission, retains slot_count=2 and rejects malformed/foreign omissions
  ---
  duration_ms: 4.746699
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-116cbbaad188.slice
# machine service listening on 127.0.0.1:44321
# machine: screen startup cleanup failed: wcscreen-116cbbaad188.slice
# machine service listening on 127.0.0.1:43067
# Subtest: MachineService POST /v1/comparisons/omit covers both fallback cases, replay, late report refusal, slot-2 block and checkpoints
ok 466 - MachineService POST /v1/comparisons/omit covers both fallback cases, replay, late report refusal, slot-2 block and checkpoints
  ---
  duration_ms: 288.155027
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46571
# machine: launch hop=machine-start action=start attempt=logical-attempt elapsed_ms=4 outcome=terminal-refusal
# Subtest: retiring a guarded dispatch keeps the comparison attempt stable
ok 467 - retiring a guarded dispatch keeps the comparison attempt stable
  ---
  duration_ms: 253.314438
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38251
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=other elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-1 elapsed_ms=1 outcome=terminal-refusal
# Subtest: guarded launch version, identity, private receipts and legacy recovery
ok 468 - guarded launch version, identity, private receipts and legacy recovery
  ---
  duration_ms: 371.847781
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33717
# machine service listening on 127.0.0.1:35707
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=0 outcome=terminal-refusal
# Subtest: a matching tmux pane recovers the persisted exact launch on restart
ok 469 - a matching tmux pane recovers the persisted exact launch on restart
  ---
  duration_ms: 231.500656
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46501
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=19 outcome=failure
# machine service listening on 127.0.0.1:34733
# machine: tmux list-sessions failed: tmux unavailable
# machine: tmux list-sessions failed: tmux unavailable
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=7 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=6 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=6 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=another-attempt elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=1 outcome=terminal-refusal
# Subtest: restart reconciles an interrupted prepared marker without duplicating launch
ok 470 - restart reconciles an interrupted prepared marker without duplicating launch
  ---
  duration_ms: 294.499792
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34271
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=45 outcome=failure
# machine service listening on 127.0.0.1:37069
# machine: tmux list-sessions failed: tmux unavailable
# machine: tmux list-sessions failed: tmux unavailable
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=6 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=13 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=6 outcome=terminal-refusal
# Subtest: restart reconciles an interrupted starting marker without duplicating launch
ok 471 - restart reconciles an interrupted starting marker without duplicating launch
  ---
  duration_ms: 292.522657
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37371
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=36 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=attempt-restart elapsed_ms=0 outcome=terminal-refusal
# Subtest: stop cancels a guarded launch that is still preparing
ok 472 - stop cancels a guarded launch that is still preparing
  ---
  duration_ms: 116.549066
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46825
# machine: launch hop=machine-start action=start attempt=another-attempt elapsed_ms=56 outcome=terminal-refusal
# Subtest: a failed scope that entered tmux never falls back to a second invocation
ok 473 - a failed scope that entered tmux never falls back to a second invocation
  ---
  duration_ms: 193.47713
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42057
# machine: launch hop=machine-start action=start attempt=duplicate elapsed_ms=12 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=unpinned elapsed_ms=0 outcome=terminal-refusal
# Subtest: planned verifier launch pins a detached checkout and refuses conflicting slots
ok 474 - planned verifier launch pins a detached checkout and refuses conflicting slots
  ---
  duration_ms: 234.598631
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39815
# machine: tmux list-sessions failed: tmux unavailable
# machine: rejected events spool 001798517398805-00000000-f444a970-f8e6-4626-b83f-b39ac9ff6267.json: hub refused (401)
# Subtest: checked worker HTTP result recovers a lost acknowledgement from its private journal
ok 475 - checked worker HTTP result recovers a lost acknowledgement from its private journal
  ---
  duration_ms: 201.641036
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35529
# machine: tmux list-sessions failed: tmux unavailable
# machine: launch hop=machine-start action=start attempt=refused-attempt elapsed_ms=65 outcome=terminal-refusal
# machine service listening on 127.0.0.1:33449
# Subtest: authenticated recovery stops the exact predecessor and retains replacement receipts across restart
ok 476 - authenticated recovery stops the exact predecessor and retains replacement receipts across restart
  ---
  duration_ms: 737.00456
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38811
# Subtest: a stopped planned verifier keeps its TMPDIR screenshot past cleanup grace before intake
ok 477 - a stopped planned verifier keeps its TMPDIR screenshot past cleanup grace before intake
  ---
  duration_ms: 368.033088
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37035
# machine: launch hop=machine-forward action=start attempt=bounded elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=bounded elapsed_ms=113 outcome=dribble-timeout
# Subtest: launch relay bounds a dribbling reply and carries one clamped deadline
ok 478 - launch relay bounds a dribbling reply and carries one clamped deadline
  ---
  duration_ms: 198.00064
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34507
# machine: launch hop=machine-start action=start attempt=exact elapsed_ms=1 outcome=terminal-refusal
# Subtest: exact caller receipt and replay preserve one admitted launch
ok 479 - exact caller receipt and replay preserve one admitted launch
  ---
  duration_ms: 190.422027
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46865
# Subtest: partial launch request expires at its caller deadline
ok 480 - partial launch request expires at its caller deadline
  ---
  duration_ms: 213.507656
  type: 'test'
  ...
# Subtest: verifier gate survives process and ledger restarts and fences delayed runners
ok 481 - verifier gate survives process and ledger restarts and fences delayed runners
  ---
  duration_ms: 156.994781
  type: 'test'
  ...
# wc-comparison-tools: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: Claude launches comparison roles with shells and pins verifiers and drafters
ok 482 - Claude launches comparison roles with shells and pins verifiers and drafters
  ---
  duration_ms: 1932.749003
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-786313348e73.slice
# machine service listening on 127.0.0.1:43783
# machine: screen startup cleanup failed: wcscreen-786313348e73.slice
# machine service listening on 127.0.0.1:43751
# Subtest: authenticated routes use saved reporter roster, real preparation, checkpoint proof and restart relay
ok 483 - authenticated routes use saved reporter roster, real preparation, checkpoint proof and restart relay
  ---
  duration_ms: 337.948469
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-ec98f40de958.slice
# machine service listening on 127.0.0.1:36423
# Subtest: hub repair evidence uses the active primary checkout and committed task table
ok 484 - hub repair evidence uses the active primary checkout and committed task table
  ---
  duration_ms: 8975.932572
  type: 'test'
  ...
# Subtest: native verifier shares only its exact starter’s revision folder
ok 485 - native verifier shares only its exact starter’s revision folder
  ---
  duration_ms: 10.283482
  type: 'test'
  ...
# Subtest: authenticated live build and authoritative exact ordered roster
ok 486 - authenticated live build and authoritative exact ordered roster
  ---
  duration_ms: 4.124655
  type: 'test'
  ...
# Subtest: verifier roster binds ordered results, round, slot, pass, revision and replacement
ok 487 - verifier roster binds ordered results, round, slot, pass, revision and replacement
  ---
  duration_ms: 1.965862
  type: 'test'
  ...
# Subtest: local checkpoint retains choices, captures and exact retry without relay or copy
ok 488 - local checkpoint retains choices, captures and exact retry without relay or copy
  ---
  duration_ms: 3.04364
  type: 'test'
  ...
# Subtest: intake distinguishes explicit legacy list and same-entry correction
ok 489 - intake distinguishes explicit legacy list and same-entry correction
  ---
  duration_ms: 1.812708
  type: 'test'
  ...
# Subtest: report preparation survives restart and seals a withdrawn mockup in the real journal
ok 490 - report preparation survives restart and seals a withdrawn mockup in the real journal
  ---
  duration_ms: 18.982958
  type: 'test'
  ...
# Subtest: status empty request filters authorized reports and only returns allowlisted fields
ok 491 - status empty request filters authorized reports and only returns allowlisted fields
  ---
  duration_ms: 0.987254
  type: 'test'
  ...
# Subtest: selection uses authority, exact full revisions, worker reservation and accepted binding
ok 492 - selection uses authority, exact full revisions, worker reservation and accepted binding
  ---
  duration_ms: 1.771188
  type: 'test'
  ...
# Subtest: opened descriptor must match durable capture identity and not protected source
ok 493 - opened descriptor must match durable capture identity and not protected source
  ---
  duration_ms: 7.59816
  type: 'test'
  ...
# Subtest: native publication holds missing evidence for repair, persists approved pairing and replays after restart
ok 494 - native publication holds missing evidence for repair, persists approved pairing and replays after restart
  ---
  duration_ms: 23.919091
  type: 'test'
  ...
# Subtest: deferred cleanup recovers a real Git removal before bookkeeping and rechecks every member
ok 495 - deferred cleanup recovers a real Git removal before bookkeeping and rechecks every member
  ---
  duration_ms: 236.767283
  type: 'test'
  ...
# Subtest: real journal reserves stable delivery before relay and binds only the exact accepted response
ok 496 - real journal reserves stable delivery before relay and binds only the exact accepted response
  ---
  duration_ms: 67.003478
  type: 'test'
  ...
# Subtest: only checked commits and explicitly aliased recorded worktrees are accepted
ok 497 - only checked commits and explicitly aliased recorded worktrees are accepted
  ---
  duration_ms: 50.830603
  type: 'test'
  ...
# Subtest: legacy committed lists preserve order and ambiguous reports remain held
ok 498 - legacy committed lists preserve order and ambiguous reports remain held
  ---
  duration_ms: 96.945707
  type: 'test'
  ...
# Subtest: worker session and task authority cannot be supplied by result body
ok 499 - worker session and task authority cannot be supplied by result body
  ---
  duration_ms: 15.818385
  type: 'test'
  ...
# Subtest: checkpoint proof requires bound roster and immutable sealed wire without source paths
ok 500 - checkpoint proof requires bound roster and immutable sealed wire without source paths
  ---
  duration_ms: 27.449706
  type: 'test'
  ...
# Subtest: S4 observeTerminalState: permission prompt/overlay sets focus !== composer for all four connectors
ok 501 - S4 observeTerminalState: permission prompt/overlay sets focus !== composer for all four connectors
  ---
  duration_ms: 29.539427
  type: 'test'
  ...
# Subtest: S4 observeTerminalState: working indicator sets run.active === true for all four connectors
ok 502 - S4 observeTerminalState: working indicator sets run.active === true for all four connectors
  ---
  duration_ms: 1.226724
  type: 'test'
  ...
# Subtest: S4 observeTerminalState: pasted multiline soft-wrapped draft reports empty === false and non-empty draft_text
ok 503 - S4 observeTerminalState: pasted multiline soft-wrapped draft reports empty === false and non-empty draft_text
  ---
  duration_ms: 1.554874
  type: 'test'
  ...
# Subtest: S4 observeTerminalState: Codex and Kimi composer ending in ellipsis preserves visible draft_text
ok 504 - S4 observeTerminalState: Codex and Kimi composer ending in ellipsis preserves visible draft_text
  ---
  duration_ms: 0.410247
  type: 'test'
  ...
# Subtest: S4 observeTerminalState: Codex model picker sets focus !== composer
ok 505 - S4 observeTerminalState: Codex model picker sets focus !== composer
  ---
  duration_ms: 0.733618
  type: 'test'
  ...
# Subtest: S4 Decision 15: Antigravity feedback survey is an overlay and only the exact survey returns dismissOverlayKeys ["0"]
ok 506 - S4 Decision 15: Antigravity feedback survey is an overlay and only the exact survey returns dismissOverlayKeys ["0"]
  ---
  duration_ms: 1.222335
  type: 'test'
  ...
# Subtest: S4 observeTerminalState: Codex scrolled narrow composer strips right-margin scroll arrows so own-paste does not contradict
ok 507 - S4 observeTerminalState: Codex scrolled narrow composer strips right-margin scroll arrows so own-paste does not contradict
  ---
  duration_ms: 0.795787
  type: 'test'
  ...
# Subtest: S4 observeTerminalState: Antigravity scrolled narrow composer strips "↑ N more lines" so own-paste does not contradict
ok 508 - S4 observeTerminalState: Antigravity scrolled narrow composer strips "↑ N more lines" so own-paste does not contradict
  ---
  duration_ms: 0.365301
  type: 'test'
  ...
# Subtest: S4 observeTerminalState: Kimi [paste \#1 +18 lines] chip reports paste_indicator and does not contradict
ok 509 - S4 observeTerminalState: Kimi [paste \#1 +18 lines] chip reports paste_indicator and does not contradict
  ---
  duration_ms: 0.327809
  type: 'test'
  ...
# Subtest: agent hook route suppresses only Kimi and forwards every other CLI
ok 510 - agent hook route suppresses only Kimi and forwards every other CLI
  ---
  duration_ms: 86.66556
  type: 'test'
  ...
# Subtest: Pi aside launches with complete fork and resume argument lists
ok 511 - Pi aside launches with complete fork and resume argument lists
  ---
  duration_ms: 179.335031
  type: 'test'
  ...
# Subtest: Codex researcher follows codex_mode (unrestricted bypasses sandbox, sandboxed stays read-only)
ok 512 - Codex researcher follows codex_mode (unrestricted bypasses sandbox, sandboxed stays read-only)
  ---
  duration_ms: 1.152782
  type: 'test'
  ...
# Subtest: Pi redacts failure messages thrown before launch and returned by the assistant
ok 513 - Pi redacts failure messages thrown before launch and returned by the assistant
  ---
  duration_ms: 89.436417
  type: 'test'
  ...
# Subtest: aside provider eligibility and model validation
ok 514 - aside provider eligibility and model validation
  ---
  duration_ms: 1.642001
  type: 'test'
  ...
# Subtest: recipes and Node requirements for all providers
ok 515 - recipes and Node requirements for all providers
  ---
  duration_ms: 0.300486
  type: 'test'
  ...
# Subtest: step classification uses Claude names only for Claude
ok 516 - step classification uses Claude names only for Claude
  ---
  duration_ms: 1.239408
  type: 'test'
  ...
# Subtest: install jobs use provider binaries, versions, cleanup and sensitivity
ok 517 - install jobs use provider binaries, versions, cleanup and sensitivity
  ---
  duration_ms: 1658.347959
  type: 'test'
  ...
# Subtest: Node version errors use each npm provider label
ok 518 - Node version errors use each npm provider label
  ---
  duration_ms: 300.116847
  type: 'test'
  ...
# Subtest: failed Claude and Codex recipes do not run cleanup or sensitivity
ok 519 - failed Claude and Codex recipes do not run cleanup or sensitivity
  ---
  duration_ms: 341.211578
  type: 'test'
  ...
# Subtest: project checks name Codex-only skip and command-line budget warnings
ok 520 - project checks name Codex-only skip and command-line budget warnings
  ---
  duration_ms: 9.748306
  type: 'test'
  ...
# Subtest: project tool launch warnings are specific to each CLI
ok 521 - project tool launch warnings are specific to each CLI
  ---
  duration_ms: 796.993333
  type: 'test'
  ...
# Subtest: Windows bridge denies sandboxed Codex and reports status for new and recovered sessions
ok 522 - Windows bridge denies sandboxed Codex and reports status for new and recovered sessions
  ---
  duration_ms: 9.071087
  type: 'test'
  ...
# Subtest: session and login panes scrub OpenRouter keys for all five tools
ok 523 - session and login panes scrub OpenRouter keys for all five tools
  ---
  duration_ms: 17.086209
  type: 'test'
  ...
# Subtest: usage endpoint allowlist and default account checks distinguish all tools
ok 524 - usage endpoint allowlist and default account checks distinguish all tools
  ---
  duration_ms: 10.987284
  type: 'test'
  ...
# Subtest: Unity launch guidance restricts only sandboxed Codex across all five CLIs
ok 525 - Unity launch guidance restricts only sandboxed Codex across all five CLIs
  ---
  duration_ms: 0.527653
  type: 'test'
  ...
# Subtest: Kimi and Pi run keyed tools through the machine
ok 526 - Kimi and Pi run keyed tools through the machine
  ---
  duration_ms: 10.151509
  type: 'test'
  ...
# Subtest: registry, manifests and connector halves satisfy the contract
ok 527 - registry, manifests and connector halves satisfy the contract
  ---
  duration_ms: 51.636661
  type: 'test'
  ...
# Subtest: connector files do not require another connector folder
ok 528 - connector files do not require another connector folder
  ---
  duration_ms: 2.168622
  type: 'test'
  ...
# Subtest: contract rejects missing and inconsistent members and fields
ok 529 - contract rejects missing and inconsistent members and fields
  ---
  duration_ms: 12.342885
  type: 'test'
  ...
# Subtest: submit hooks are paired and idle turn state is a function
ok 530 - submit hooks are paired and idle turn state is a function
  ---
  duration_ms: 0.650448
  type: 'test'
  ...
# Subtest: provider snapshot remains unchanged
ok 531 - provider snapshot remains unchanged
  ---
  duration_ms: 0.575835
  type: 'test'
  ...
# Subtest: runtime compaction contract and settings are validated
ok 532 - runtime compaction contract and settings are validated
  ---
  duration_ms: 1.699331
  type: 'test'
  ...
# Subtest: login.isolatedNamedCredentials is validated and exposed only for isolated connectors
ok 533 - login.isolatedNamedCredentials is validated and exposed only for isolated connectors
  ---
  duration_ms: 0.412862
  type: 'test'
  ...
# Subtest: leadInput group and observeTerminalState are optional and validated consistently
ok 534 - leadInput group and observeTerminalState are optional and validated consistently
  ---
  duration_ms: 0.594751
  type: 'test'
  ...
# Subtest: split usage capability requires a probe and pool names
ok 535 - split usage capability requires a probe and pool names
  ---
  duration_ms: 0.838299
  type: 'test'
  ...
# Subtest: all four non-Pi connectors export messageStartRecoverDraftMismatch === true
ok 536 - all four non-Pi connectors export messageStartRecoverDraftMismatch === true
  ---
  duration_ms: 0.169084
  type: 'test'
  ...
# Subtest: steeredTurns is an optional boolean
ok 537 - steeredTurns is an optional boolean
  ---
  duration_ms: 0.374579
  type: 'test'
  ...
# Subtest: terminal access and native own tools are optional functions
ok 538 - terminal access and native own tools are optional functions
  ---
  duration_ms: 0.274948
  type: 'test'
  ...
# Subtest: native server contract validates adapters, environment prefixes and versions
ok 539 - native server contract validates adapters, environment prefixes and versions
  ---
  duration_ms: 0.246202
  type: 'test'
  ...
# Subtest: native program versions distinguish definite problems from unreadable observations
ok 540 - native program versions distinguish definite problems from unreadable observations
  ---
  duration_ms: 4.264143
  type: 'test'
  ...
# Subtest: real model pin round trip for every connector
ok 541 - real model pin round trip for every connector
  ---
  duration_ms: 9609.187409
  type: 'test'
  ...
# Subtest: sixth connector round trip
ok 542 - sixth connector round trip
  ---
  duration_ms: 2242.663119
  type: 'test'
  ...
# Subtest: sixth connector with none defaults round trip
ok 543 - sixth connector with none defaults round trip
  ---
  duration_ms: 2639.029755
  type: 'test'
  ...
# Subtest: model round trip rejects invalid sixth connector: capital model
ok 544 - model round trip rejects invalid sixth connector: capital model
  ---
  duration_ms: 567.511624
  type: 'test'
  ...
# Subtest: model round trip rejects invalid sixth connector: unlisted effort
ok 545 - model round trip rejects invalid sixth connector: unlisted effort
  ---
  duration_ms: 591.977983
  type: 'test'
  ...
# Subtest: model round trip rejects invalid sixth connector: extra effort
ok 546 - model round trip rejects invalid sixth connector: extra effort
  ---
  duration_ms: 2088.632626
  type: 'test'
  ...
# Subtest: model round trip rejects invalid sixth connector: unanchored format
ok 547 - model round trip rejects invalid sixth connector: unanchored format
  ---
  duration_ms: 2007.921649
  type: 'test'
  ...
# Subtest: model round trip rejects invalid sixth connector: missing light
ok 548 - model round trip rejects invalid sixth connector: missing light
  ---
  duration_ms: 35.982208
  type: 'test'
  ...
# Subtest: model round trip rejects invalid sixth connector: sub-lead override
ok 549 - model round trip rejects invalid sixth connector: sub-lead override
  ---
  duration_ms: 373.706268
  type: 'test'
  ...
# Subtest: real Codex sandbox confines keyed script tool
ok 550 - real Codex sandbox confines keyed script tool
  ---
  duration_ms: 195.512875
  type: 'test'
  ...
# Subtest: real Codex sandbox confines keyed server tool
ok 551 - real Codex sandbox confines keyed server tool
  ---
  duration_ms: 168.684741
  type: 'test'
  ...
# Subtest: claude launches a script bridge and standalone server without .mcp.json
ok 552 - claude launches a script bridge and standalone server without .mcp.json
  ---
  duration_ms: 53.508672
  type: 'test'
  ...
# Subtest: codex launches a script bridge and standalone server without .mcp.json
ok 553 - codex launches a script bridge and standalone server without .mcp.json
  ---
  duration_ms: 65.209185
  type: 'test'
  ...
# Subtest: agy launches a script bridge and standalone server without .mcp.json
ok 554 - agy launches a script bridge and standalone server without .mcp.json
  ---
  duration_ms: 98.663083
  type: 'test'
  ...
# Subtest: all invalid folder tools are reported without .mcp.json and clear on a clean start
ok 555 - all invalid folder tools are reported without .mcp.json and clear on a clean start
  ---
  duration_ms: 90.656208
  type: 'test'
  ...
# wc-test-1: project tools: tool wheelchair-tools: left out on Codex: over Codex's launch size limit
# Subtest: Codex keeps .mcp.json entries when folder entries exceed the launch budget
ok 556 - Codex keeps .mcp.json entries when folder entries exceed the launch budget
  ---
  duration_ms: 61.366721
  type: 'test'
  ...
# wc-test-2: project tools: existing: skipped on Codex: .mcp.json is too large to pass on the command line
# Subtest: Codex retains Linux wheelchair-private-tools when .mcp.json is near or over its launch budget
ok 557 - Codex retains Linux wheelchair-private-tools when .mcp.json is near or over its launch budget
  ---
  duration_ms: 89.726843
  type: 'test'
  ...
# Subtest: sandboxed Codex registers folder entries with its account home
ok 558 - sandboxed Codex registers folder entries with its account home
  ---
  duration_ms: 45.864353
  type: 'test'
  ...
# machine: failed to start PowerShell (spawn /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe ENOENT); WSL_INTEROP=(unset); check that interop is enabled in /etc/wsl.conf, then run wsl --shutdown from Windows and reopen WSL
# machine: failed to start PowerShell (spawn /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe ENOENT); WSL_INTEROP=(unset); check that interop is enabled in /etc/wsl.conf, then run wsl --shutdown from Windows and reopen WSL
# Subtest: sandboxed Codex skips Windows executables on WSL
ok 559 - sandboxed Codex skips Windows executables on WSL
  ---
  duration_ms: 59.273014
  type: 'test'
  ...
# Subtest: reviewers and mappers get no folder tools
ok 560 - reviewers and mappers get no folder tools
  ---
  duration_ms: 89.817207
  type: 'test'
  ...
# Subtest: .mcp.json entries win over a folder server and the script bridge
ok 561 - .mcp.json entries win over a folder server and the script bridge
  ---
  duration_ms: 49.285126
  type: 'test'
  ...
# wc-test-1: project tools: server tools don't work on Kimi Code: server
# wc-test-2: project tools: server tools don't work on Pi: server
# wc-test-3: project tools: server tools don't work on Kimi Code: server
# wc-test-3: project tools: server tools don't work on Kimi Code: server
# wc-test-4: project tools: server tools don't work on Pi: server
# wc-test-4: project tools: server tools don't work on Pi: server
# Subtest: shell instructions apply to Kimi and Pi and are not rewritten on resume
ok 562 - shell instructions apply to Kimi and Pi and are not rewritten on resume
  ---
  duration_ms: 136.929304
  type: 'test'
  ...
# Subtest: resume and account switch reuse the saved commit and offer edited project tools
ok 563 - resume and account switch reuse the saved commit and offer edited project tools
  ---
  duration_ms: 2231.803668
  type: 'test'
  ...
# Subtest: copy cleanup preserves live, recovered and starting pins and drops ended records
ok 564 - copy cleanup preserves live, recovered and starting pins and drops ended records
  ---
  duration_ms: 1328.773442
  type: 'test'
  ...
# Subtest: the shared project's own thread skips the shared copy and uses its worktree
ok 565 - the shared project's own thread skips the shared copy and uses its worktree
  ---
  duration_ms: 804.137032
  type: 'test'
  ...
# Subtest: a project tool hides a shared tool with the same name
ok 566 - a project tool hides a shared tool with the same name
  ---
  duration_ms: 718.851941
  type: 'test'
  ...
# Subtest: Codex orders shared and project servers by name after the bridge
ok 567 - Codex orders shared and project servers by name after the bridge
  ---
  duration_ms: 711.12405
  type: 'test'
  ...
# Subtest: the shared refresh deadline kills a stalled git ls-remote and launch completes
ok 568 - the shared refresh deadline kills a stalled git ls-remote and launch completes
  ---
  duration_ms: 608.113587
  type: 'test'
  ...
# Subtest: the shared refresh deadline kills a stalled git fetch and launch completes
ok 569 - the shared refresh deadline kills a stalled git fetch and launch completes
  ---
  duration_ms: 660.333043
  type: 'test'
  ...
# wc-test-3: shared tools: tar failed: fixture-extraction-failed
# Subtest: a partial copy never publishes and launch uses the newest complete copy if present
ok 570 - a partial copy never publishes and launch uses the newest complete copy if present
  ---
  duration_ms: 1955.901792
  type: 'test'
  ...
# Subtest: two concurrent starts share one refresh and a later refresh advances the pointer
ok 571 - two concurrent starts share one refresh and a later refresh advances the pointer
  ---
  duration_ms: 1983.125896
  type: 'test'
  ...
# Subtest: agent tools endpoint and wc tool list use the session pin
ok 572 - agent tools endpoint and wc tool list use the session pin
  ---
  duration_ms: 894.959674
  type: 'test'
  ...
# Subtest: shell-only sessions report keyed tools and include the starting clause
ok 573 - shell-only sessions report keyed tools and include the starting clause
  ---
  duration_ms: 76.373226
  type: 'test'
  ...
# Subtest: keyed discovery omits missing keys and keeps secrets out of launch artifacts
ok 574 - keyed discovery omits missing keys and keeps secrets out of launch artifacts
  ---
  duration_ms: 103.466005
  type: 'test'
  ...
# Subtest: shared project uses shared store and missing shared tool identifies its source
ok 575 - shared project uses shared store and missing shared tool identifies its source
  ---
  duration_ms: 860.660143
  type: 'test'
  ...
# wc-test-3: project tools: server tools don't work on Kimi Code: bad, good
# wc-test-4: project tools: server tools don't work on Pi: bad, good
# Subtest: keyed server discovery checks keys and keeps values out of entries
ok 576 - keyed server discovery checks keys and keeps values out of entries
  ---
  duration_ms: 156.479225
  type: 'test'
  ...
# wc-test-3: project tools: server tools don't work on Kimi Code: srv
# Subtest: agent routes report key status and sandbox restriction without values
ok 577 - agent routes report key status and sandbox restriction without values
  ---
  duration_ms: 166.208576
  type: 'test'
  ...
# Subtest: shell-only keyed lines survive other sessions and disappear after end
ok 578 - shell-only keyed lines survive other sessions and disappear after end
  ---
  duration_ms: 126.580491
  type: 'test'
  ...
# Subtest: starting prompt excludes keyed clause for keyless or hidden shared scripts
ok 579 - starting prompt excludes keyed clause for keyless or hidden shared scripts
  ---
  duration_ms: 1325.25396
  type: 'test'
  ...
# Subtest: worker on its own worktree reports its missing project and shared keys
ok 580 - worker on its own worktree reports its missing project and shared keys
  ---
  duration_ms: 829.858702
  type: 'test'
  ...
# Subtest: keyed launcher reads the store, redacts output and detects changed keys
ok 581 - keyed launcher reads the store, redacts output and detects changed keys
  ---
  duration_ms: 225.62943
  type: 'test'
  ...
# Subtest: keyed launcher refuses child-process debugging and missing values
ok 582 - keyed launcher refuses child-process debugging and missing values
  ---
  duration_ms: 131.097018
  type: 'test'
  ...
# Subtest: held server request waits for the end of the client line before injection
ok 583 - held server request waits for the end of the client line before injection
  ---
  duration_ms: 164.04918
  type: 'test'
  ...
# Subtest: keyed server receives env without exposing it in arguments
ok 584 - keyed server receives env without exposing it in arguments
  ---
  duration_ms: 158.516083
  type: 'test'
  ...
# Subtest: keyless entry refuses a server that gained keys
ok 585 - keyless entry refuses a server that gained keys
  ---
  duration_ms: 66.602205
  type: 'test'
  ...
# Subtest: keyed client can wait for each reply before sending the next
ok 586 - keyed client can wait for each reply before sending the next
  ---
  duration_ms: 158.507838
  type: 'test'
  ...
# Subtest: stderr redacts a key across the piece edge and preserves long ordinary lines
ok 587 - stderr redacts a key across the piece edge and preserves long ordinary lines
  ---
  duration_ms: 157.835296
  type: 'test'
  ...
# Subtest: server output is fully delivered after stdin closes
ok 588 - server output is fully delivered after stdin closes
  ---
  duration_ms: 184.339035
  type: 'test'
  ...
# Subtest: server exit with inherited stdout held open has a post-exit deadline
ok 589 - server exit with inherited stdout held open has a post-exit deadline
  ---
  duration_ms: 311.530368
  type: 'test'
  ...
# Subtest: closed server stdin does not prevent output or client shutdown
ok 590 - closed server stdin does not prevent output or client shutdown
  ---
  duration_ms: 303.3969
  type: 'test'
  ...
# Subtest: paused client receives final server reply past the stop grace window
ok 591 - paused client receives final server reply past the stop grace window
  ---
  duration_ms: 1252.007604
  type: 'test'
  ...
# Subtest: oversized lines use only a complete id before the cutoff
ok 592 - oversized lines use only a complete id before the cutoff
  ---
  duration_ms: 423.39098
  type: 'test'
  ...
# Subtest: server exit during paused output still delivers every reply after resume
ok 593 - server exit during paused output still delivers every reply after resume
  ---
  duration_ms: 374.04637
  type: 'test'
  ...
# Subtest: closing the client stdout kills a blocked server group
ok 594 - closing the client stdout kills a blocked server group
  ---
  duration_ms: 177.372066
  type: 'test'
  ...
# Subtest: 2 MiB client request reaches a server that delays reading
ok 595 - 2 MiB client request reaches a server that delays reading
  ---
  duration_ms: 343.038437
  type: 'test'
  ...
# Subtest: keyless launcher still spawns with inherited stderr
ok 596 - keyless launcher still spawns with inherited stderr
  ---
  duration_ms: 96.678029
  type: 'test'
  ...
# Subtest: launcher preserves clean bytes and handles keys in replies and notifications
ok 597 - launcher preserves clean bytes and handles keys in replies and notifications
  ---
  duration_ms: 252.09301
  type: 'test'
  ...
# Subtest: launcher holds escaped slashes and server methods and sends the request error to the server
ok 598 - launcher holds escaped slashes and server methods and sends the request error to the server
  ---
  duration_ms: 247.033952
  type: 'test'
  ...
# Subtest: launcher holds escaped-only and escape-overlapping matches
ok 599 - launcher holds escaped-only and escape-overlapping matches
  ---
  duration_ms: 238.514823
  type: 'test'
  ...
# Subtest: launcher retains matches in early and late detection batches
ok 600 - launcher retains matches in early and late detection batches
  ---
  duration_ms: 246.582666
  type: 'test'
  ...
# Subtest: launcher reports an oversized server request to that server
ok 601 - launcher reports an oversized server request to that server
  ---
  duration_ms: 337.800255
  type: 'test'
  ...
# Subtest: launcher passes an 8 MiB base64 reply with absent keys within five seconds
ok 602 - launcher passes an 8 MiB base64 reply with absent keys within five seconds
  ---
  duration_ms: 285.996157
  type: 'test'
  ...
# Subtest: folder Godot tool reaches every MCP connector and its prompt
ok 603 - folder Godot tool reaches every MCP connector and its prompt
  ---
  duration_ms: 176.503678
  type: 'test'
  ...
# Subtest: claude real launch guards Godot while preserving Unity behavior
ok 604 - claude real launch guards Godot while preserving Unity behavior
  ---
  duration_ms: 46.915939
  type: 'test'
  ...
# Subtest: codex real launch guards Godot while preserving Unity behavior
ok 605 - codex real launch guards Godot while preserving Unity behavior
  ---
  duration_ms: 132.166919
  type: 'test'
  ...
# Subtest: agy real launch guards Godot while preserving Unity behavior
ok 606 - agy real launch guards Godot while preserving Unity behavior
  ---
  duration_ms: 274.833677
  type: 'test'
  ...
# Subtest: non-WSL launch survives multiple projects and guards the server
ok 607 - non-WSL launch survives multiple projects and guards the server
  ---
  duration_ms: 126.738583
  type: 'test'
  ...
# Subtest: WSL multi-repo withholds project and folder Godot servers
ok 608 - WSL multi-repo withholds project and folder Godot servers
  ---
  duration_ms: 91.058224
  type: 'test'
  ...
# Subtest: WSL folder launch starts the Godot guard ahead of the server
ok 609 - WSL folder launch starts the Godot guard ahead of the server
  ---
  duration_ms: 452.58619
  type: 'test'
  ...
# Subtest: Codex has no Godot limit for an ordinary folder server
ok 610 - Codex has no Godot limit for an ordinary folder server
  ---
  duration_ms: 360.168507
  type: 'test'
  ...
# Subtest: non-Godot HTTP arguments leave launch command environment and prompt unchanged
ok 611 - non-Godot HTTP arguments leave launch command environment and prompt unchanged
  ---
  duration_ms: 125.449469
  type: 'test'
  ...
# wc-test-1: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Pi yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Pi yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Pi yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Pi yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Pi yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Pi yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Pi yet; this agent runs without them
# wc-test-1: project tools: project tools aren't supported on Pi yet; this agent runs without them
# Subtest: terminal launches match the captured preparation fixture
ok 612 - terminal launches match the captured preparation fixture
  ---
  duration_ms: 10700.627419
  type: 'test'
  ...
# Subtest: terminal launches without the key wrapper when the session-env file cannot be written
ok 613 - terminal launches without the key wrapper when the session-env file cannot be written
  ---
  duration_ms: 137.356725
  type: 'test'
  ...
# Subtest: native preparation bridges keyed Claude scripts but leaves Kimi and Pi shell-only
ok 614 - native preparation bridges keyed Claude scripts but leaves Kimi and Pi shell-only
  ---
  duration_ms: 91.497024
  type: 'test'
  ...
# Subtest: keyEnv filters surviving servers while holding back references from every entry and writes no files
ok 615 - keyEnv filters surviving servers while holding back references from every entry and writes no files
  ---
  duration_ms: 103.568899
  type: 'test'
  ...
# Subtest: removedNames selects only set session and adapter sign-in names
ok 616 - removedNames selects only set session and adapter sign-in names
  ---
  duration_ms: 0.504428
  type: 'test'
  ...
# Subtest: ready shares the explicit or default deadline with Windows preparation
ok 617 - ready shares the explicit or default deadline with Windows preparation
  ---
  duration_ms: 56.257664
  type: 'test'
  ...
# Subtest: group preparation reads only the primary repository servers
ok 618 - group preparation reads only the primary repository servers
  ---
  duration_ms: 49.179671
  type: 'test'
  ...
# Subtest: bridge schema, call, environment and changed description
ok 619 - bridge schema, call, environment and changed description
  ---
  duration_ms: 155.485593
  type: 'test'
  ...
# Subtest: runner errors, stderr tail and output cap
ok 620 - runner errors, stderr tail and output cap
  ---
  duration_ms: 158.156788
  type: 'test'
  ...
# Subtest: handshake lists tools and times out on silent server
ok 621 - handshake lists tools and times out on silent server
  ---
  duration_ms: 328.717828
  type: 'test'
  ...
# Subtest: timeout kills the script process group
ok 622 - timeout kills the script process group
  ---
  duration_ms: 323.274814
  type: 'test'
  ...
# Subtest: runner keyless abort kills only its own process group
ok 623 - runner keyless abort kills only its own process group
  ---
  duration_ms: 193.086717
  type: 'test'
  ...
# Subtest: runner keyless already aborted signal starts nothing
ok 624 - runner keyless already aborted signal starts nothing
  ---
  duration_ms: 1.57377
  type: 'test'
  ...
# Subtest: runner keyed abort kills only its own process group
ok 625 - runner keyed abort kills only its own process group
  ---
  duration_ms: 190.412525
  type: 'test'
  ...
# Subtest: runner keyed already aborted signal starts nothing
ok 626 - runner keyed already aborted signal starts nothing
  ---
  duration_ms: 1.315013
  type: 'test'
  ...
# Subtest: bridge stdin stops tool group
ok 627 - bridge stdin stops tool group
  ---
  duration_ms: 204.174373
  type: 'test'
  ...
# Subtest: bridge signal stops tool group
ok 628 - bridge signal stops tool group
  ---
  duration_ms: 206.203337
  type: 'test'
  ...
# Subtest: launcher stdin close stops server group
ok 629 - launcher stdin close stops server group
  ---
  duration_ms: 204.840942
  type: 'test'
  ...
# Subtest: bridge reports exit code and stderr
ok 630 - bridge reports exit code and stderr
  ---
  duration_ms: 140.973252
  type: 'test'
  ...
# Subtest: handshake deadline kills server descendants
ok 631 - handshake deadline kills server descendants
  ---
  duration_ms: 285.568526
  type: 'test'
  ...
# Subtest: launcher SIGTERM stops server group
ok 632 - launcher SIGTERM stops server group
  ---
  duration_ms: 204.797608
  type: 'test'
  ...
# Subtest: launcher errors and required project directory
ok 633 - launcher errors and required project directory
  ---
  duration_ms: 341.336822
  type: 'test'
  ...
# Subtest: launcher drains output and propagates child exit
ok 634 - launcher drains output and propagates child exit
  ---
  duration_ms: 168.907858
  type: 'test'
  ...
# Subtest: keyless launcher waits for stdout flush and handles EPIPE
ok 635 - keyless launcher waits for stdout flush and handles EPIPE
  ---
  duration_ms: 4.015856
  type: 'test'
  ...
# Subtest: keyed launcher drains output and propagates child exit
ok 636 - keyed launcher drains output and propagates child exit
  ---
  duration_ms: 198.783318
  type: 'test'
  ...
# Subtest: launcher serves MCP round trip and stdio methods
ok 637 - launcher serves MCP round trip and stdio methods
  ---
  duration_ms: 116.237505
  type: 'test'
  ...
# Subtest: parallel bridge calls complete
ok 638 - parallel bridge calls complete
  ---
  duration_ms: 373.078834
  type: 'test'
  ...
# Subtest: exited script cannot leave pipes open
ok 639 - exited script cannot leave pipes open
  ---
  duration_ms: 243.334449
  type: 'test'
  ...
# Subtest: timeout stays active while exited script leaves pipes open
ok 640 - timeout stays active while exited script leaves pipes open
  ---
  duration_ms: 276.881545
  type: 'test'
  ...
# Subtest: SIGKILL follows timeout when script ignores SIGTERM
ok 641 - SIGKILL follows timeout when script ignores SIGTERM
  ---
  duration_ms: 586.339641
  type: 'test'
  ...
# Subtest: launcher waits for stdout after child exit
ok 642 - launcher waits for stdout after child exit
  ---
  duration_ms: 366.030987
  type: 'test'
  ...
# Subtest: handshake returns cancelled for an already aborted signal without starting
ok 643 - handshake returns cancelled for an already aborted signal without starting
  ---
  duration_ms: 0.826066
  type: 'test'
  ...
# Subtest: handshake abort stops an unresponsive server and its grandchild
ok 644 - handshake abort stops an unresponsive server and its grandchild
  ---
  duration_ms: 76.971506
  type: 'test'
  ...
# Subtest: handshake abort discards a partial initialize response
ok 645 - handshake abort discards a partial initialize response
  ---
  duration_ms: 76.455796
  type: 'test'
  ...
# Subtest: bridge runs a shared copy without writing in its tool folder
ok 646 - bridge runs a shared copy without writing in its tool folder
  ---
  duration_ms: 744.267096
  type: 'test'
  ...
# Subtest: keyed bridge reads shared keys on every call and binds names
ok 647 - keyed bridge reads shared keys on every call and binds names
  ---
  duration_ms: 223.478245
  type: 'test'
  ...
# Subtest: project bridge overrides inherited key and reads project store on each call
ok 648 - project bridge overrides inherited key and reads project store on each call
  ---
  duration_ms: 239.769636
  type: 'test'
  ...
# Subtest: old bridge arguments refuse newly declared keys but preserve keyless edits
ok 649 - old bridge arguments refuse newly declared keys but preserve keyless edits
  ---
  duration_ms: 147.214388
  type: 'test'
  ...
# Subtest: bridge refuses keyed calls with Node child process debugging but runs keyless calls
ok 650 - bridge refuses keyed calls with Node child process debugging but runs keyless calls
  ---
  duration_ms: 149.682013
  type: 'test'
  ...
# Subtest: description validation and normalization
ok 651 - description validation and normalization
  ---
  duration_ms: 2.298311
  type: 'test'
  ...
# Subtest: directory reading, collision, programs and entries
ok 652 - directory reading, collision, programs and entries
  ---
  duration_ms: 17.248599
  type: 'test'
  ...
# Subtest: required and invalid fields have distinct reasons; argv elements and limits
ok 653 - required and invalid fields have distinct reasons; argv elements and limits
  ---
  duration_ms: 0.288724
  type: 'test'
  ...
# Subtest: valid JSON size boundary
ok 654 - valid JSON size boundary
  ---
  duration_ms: 2.243606
  type: 'test'
  ...
# Subtest: entry shapes and input schema
ok 655 - entry shapes and input schema
  ---
  duration_ms: 0.597847
  type: 'test'
  ...
# Subtest: missing server program, real PATH, and non-executable relative program
ok 656 - missing server program, real PATH, and non-executable relative program
  ---
  duration_ms: 1.951786
  type: 'test'
  ...
# Subtest: non-directory tools path and per-tool read errors
ok 657 - non-directory tools path and per-tool read errors
  ---
  duration_ms: 1.325624
  type: 'test'
  ...
# Subtest: key declarations and store choice
ok 658 - key declarations and store choice
  ---
  duration_ms: 0.783734
  type: 'test'
  ...
# Subtest: keyed bridge arguments carry names and store only
ok 659 - keyed bridge arguments carry names and store only
  ---
  duration_ms: 0.306589
  type: 'test'
  ...
# Subtest: HTTP server schema and entries
ok 660 - HTTP server schema and entries
  ---
  duration_ms: 1.529716
  type: 'test'
  ...
# Subtest: HTTP discovery does not look for a program
ok 661 - HTTP discovery does not look for a program
  ---
  duration_ms: 3.778992
  type: 'test'
  ...
# Subtest: refusal rules reach the guard and only allowed requests reach the server
ok 662 - refusal rules reach the guard and only allowed requests reach the server
  ---
  duration_ms: 66.508157
  type: 'test'
  ...
# Subtest: filters lines, preserves bytes and ids, and passes child environment
ok 663 - filters lines, preserves bytes and ids, and passes child environment
  ---
  duration_ms: 62.802495
  type: 'test'
  ...
# Subtest: child exit, start failure, closed input and signal
ok 664 - child exit, start failure, closed input and signal
  ---
  duration_ms: 227.361929
  type: 'test'
  ...
# Subtest: large overlapping calls and replies remain complete
ok 665 - large overlapping calls and replies remain complete
  ---
  duration_ms: 65.042795
  type: 'test'
  ...
# Subtest: refusal waits for a partial server line, including at child end
ok 666 - refusal waits for a partial server line, including at child end
  ---
  duration_ms: 68.349671
  type: 'test'
  ...
# Subtest: shutdown escalates to kill with injected times
ok 667 - shutdown escalates to kill with injected times
  ---
  duration_ms: 105.042883
  type: 'test'
  ...
# Subtest: refusal follows a large partial line before the next server line
ok 668 - refusal follows a large partial line before the next server line
  ---
  duration_ms: 69.573248
  type: 'test'
  ...
# Subtest: closed input stops the server while the output reader is stalled
ok 669 - closed input stops the server while the output reader is stalled
  ---
  duration_ms: 79.632483
  type: 'test'
  ...
# Subtest: shutdown exits when a grandchild holds the output pipe
ok 670 - shutdown exits when a grandchild holds the output pipe
  ---
  duration_ms: 69.181998
  type: 'test'
  ...
# Subtest: detached install routes persist through service restart and validate
ok 671 - detached install routes persist through service restart and validate
  ---
  duration_ms: 1443.149568
  type: 'test'
  ...
# Subtest: full node version comparison
ok 672 - full node version comparison
  ---
  duration_ms: 0.287611
  type: 'test'
  ...
# Subtest: Codex from its own installer is managed and updates itself, other installs keep the npm recipe
ok 673 - Codex from its own installer is managed and updates itself, other installs keep the npm recipe
  ---
  duration_ms: 1392.488758
  type: 'test'
  ...
# Subtest: slow Kimi CLI lookup is stopped by the install limit
ok 674 - slow Kimi CLI lookup is stopped by the install limit
  ---
  duration_ms: 319.072035
  type: 'test'
  ...
# Subtest: missing step program reports exit code 1
ok 675 - missing step program reports exit code 1
  ---
  duration_ms: 142.104763
  type: 'test'
  ...
# Subtest: npm recipe checks PATH Node 20.19.0
ok 676 - npm recipe checks PATH Node 20.19.0
  ---
  duration_ms: 138.612922
  type: 'test'
  ...
# Subtest: npm recipe checks PATH Node 22.19.0
ok 677 - npm recipe checks PATH Node 22.19.0
  ---
  duration_ms: 229.558133
  type: 'test'
  ...
# Subtest: npm recipe checks PATH Node invalid
ok 678 - npm recipe checks PATH Node invalid
  ---
  duration_ms: 139.358382
  type: 'test'
  ...
# Subtest: failure explanations use the full log and recipe reason
ok 679 - failure explanations use the full log and recipe reason
  ---
  duration_ms: 705.765542
  type: 'test'
  ...
# Subtest: cancel and timeout stop recipe groups, including after restart
ok 680 - cancel and timeout stop recipe groups, including after restart
  ---
  duration_ms: 3788.397855
  type: 'test'
  ...
# Subtest: literal shell lookup matches Codex thread UUID and turn UUID with distractors and private data
ok 681 - literal shell lookup matches Codex thread UUID and turn UUID with distractors and private data
  ---
  duration_ms: 35.822842
  type: 'test'
  ...
# Subtest: literal shell lookup supports decimal turn ID, quoted paths with spaces, and leap-day UTC timestamps
ok 682 - literal shell lookup supports decimal turn ID, quoted paths with spaces, and leap-day UTC timestamps
  ---
  duration_ms: 32.198718
  type: 'test'
  ...
# Subtest: lookup validates Codex thread UUID vs turn UUID or decimal string and rejects invalid inputs
ok 683 - lookup validates Codex thread UUID vs turn UUID or decimal string and rejects invalid inputs
  ---
  duration_ms: 283.964324
  type: 'test'
  ...
# Subtest: lookup rejects wrong, missing, invalid, or conflicting session_meta and ambiguous matches
ok 684 - lookup rejects wrong, missing, invalid, or conflicting session_meta and ambiguous matches
  ---
  duration_ms: 228.209022
  type: 'test'
  ...
# Subtest: lookup rejects dates normalized by Date.parse, invalid timestamps, malformed rows alongside valid candidate, and missing files
ok 685 - lookup rejects dates normalized by Date.parse, invalid timestamps, malformed rows alongside valid candidate, and missing files
  ---
  duration_ms: 460.592485
  type: 'test'
  ...
# Subtest: SSE delivers multiline events before EOF
ok 686 - SSE delivers multiline events before EOF
  ---
  duration_ms: 18.465516
  type: 'test'
  ...
# Subtest: redirects are refused
ok 687 - redirects are refused
  ---
  duration_ms: 4.479756
  type: 'test'
  ...
# Subtest: HTTP handshake negotiates, lists and deletes session
ok 688 - HTTP handshake negotiates, lists and deletes session
  ---
  duration_ms: 6.306853
  type: 'test'
  ...
# Subtest: HTTP handshake answers a ping during initialization
ok 689 - HTTP handshake answers a ping during initialization
  ---
  duration_ms: 6.293358
  type: 'test'
  ...
# Subtest: proxy answers a ping during 404 recovery initialization
ok 690 - proxy answers a ping during 404 recovery initialization
  ---
  duration_ms: 99.947404
  type: 'test'
  ...
# Subtest: dropped initialization deletes its session on shutdown
ok 691 - dropped initialization deletes its session on shutdown
  ---
  duration_ms: 81.520624
  type: 'test'
  ...
# Subtest: dropped initialization deletes its session on recover
ok 692 - dropped initialization deletes its session on recover
  ---
  duration_ms: 89.328717
  type: 'test'
  ...
# Subtest: proxy injects keys, redacts replies, recovers one expired session and deletes on shutdown
ok 693 - proxy injects keys, redacts replies, recovers one expired session and deletes on shutdown
  ---
  duration_ms: 298.399825
  type: 'test'
  ...
# Subtest: oversized JSON is reported with its prefix
ok 694 - oversized JSON is reported with its prefix
  ---
  duration_ms: 3160.723082
  type: 'test'
  ...
# Subtest: proxy refuses Node network debugging
ok 695 - proxy refuses Node network debugging
  ---
  duration_ms: 71.851139
  type: 'test'
  ...
# Subtest: failed initialized notification gates queued calls and the next call recovers
ok 696 - failed initialized notification gates queued calls and the next call recovers
  ---
  duration_ms: 215.434858
  type: 'test'
  ...
# Subtest: proxy forwards client replies to server requests on an open SSE stream
ok 697 - proxy forwards client replies to server requests on an open SSE stream
  ---
  duration_ms: 98.743914
  type: 'test'
  ...
# Subtest: initialization deadline aborts late replies
ok 698 - initialization deadline aborts late replies
  ---
  duration_ms: 1010.166872
  type: 'test'
  ...
# Subtest: handshake handles null JSON and deletes the session
ok 699 - handshake handles null JSON and deletes the session
  ---
  duration_ms: 4.670842
  type: 'test'
  ...
# Subtest: request rejects errors thrown by message callbacks
ok 700 - request rejects errors thrown by message callbacks
  ---
  duration_ms: 1.825994
  type: 'test'
  ...
# Subtest: proxy forwards a client reply during initialization
ok 701 - proxy forwards a client reply during initialization
  ---
  duration_ms: 84.447781
  type: 'test'
  ...
# Subtest: Codex stays idle across a ticking clock and repeats after five minutes
ok 702 - Codex stays idle across a ticking clock and repeats after five minutes
  ---
  duration_ms: 6.259892
  type: 'test'
  ...
# Subtest: working, growing log and actual input reset the quiet window
ok 703 - working, growing log and actual input reset the quiet window
  ---
  duration_ms: 14.730948
  type: 'test'
  ...
# Subtest: blocked screens repeat their reason; Claude without run and Pi without observer are idle
ok 704 - blocked screens repeat their reason; Claude without run and Pi without observer are idle
  ---
  duration_ms: 23.566413
  type: 'test'
  ...
# Subtest: Codex idle: one verdict at five minutes, repeats with fresh delivery IDs, no end sequence change, no keys
ok 705 - Codex idle: one verdict at five minutes, repeats with fresh delivery IDs, no end sequence change, no keys
  ---
  duration_ms: 29.785677
  type: 'test'
  ...
# Subtest: a working Codex pane produces no idle verdict however long it works
ok 706 - a working Codex pane produces no idle verdict however long it works
  ---
  duration_ms: 11.119588
  type: 'test'
  ...
# Subtest: transcript growth delays the service verdict
ok 707 - transcript growth delays the service verdict
  ---
  duration_ms: 7.205066
  type: 'test'
  ...
# Subtest: blocked screens spool a repeating idle-blocked verdict and send no key
ok 708 - blocked screens spool a repeating idle-blocked verdict and send no key
  ---
  duration_ms: 9.310748
  type: 'test'
  ...
# Subtest: a key reaching the pane resets activity; a failed key does not
ok 709 - a key reaching the pane resets activity; a failed key does not
  ---
  duration_ms: 27.226025
  type: 'test'
  ...
# Subtest: a key or pane change during the sample suppresses the verdict
ok 710 - a key or pane change during the sample suppresses the verdict
  ---
  duration_ms: 9.736073
  type: 'test'
  ...
# Subtest: all enrolled adapters accept verified stable idle without a terminal record
ok 711 - all enrolled adapters accept verified stable idle without a terminal record
  ---
  duration_ms: 6.154481
  type: 'test'
  ...
# Subtest: accepted enrolled receipt is routed through implicit backstop while pending receipt is skipped
ok 712 - accepted enrolled receipt is routed through implicit backstop while pending receipt is skipped
  ---
  duration_ms: 14.583454
  type: 'test'
  ...
# Subtest: the Antigravity idle backstop completes an accepted receipt through the real hook
ok 713 - the Antigravity idle backstop completes an accepted receipt through the real hook
  ---
  duration_ms: 17.747857
  type: 'test'
  ...
# Subtest: a ready idle verdict carries the count used by runtime compaction
ok 714 - a ready idle verdict carries the count used by runtime compaction
  ---
  duration_ms: 7.206118
  type: 'test'
  ...
# Subtest: Claude: an earlier-turn Stop is dropped once, then the newer turn's Stop is forwarded, on the same working pane
ok 715 - Claude: an earlier-turn Stop is dropped once, then the newer turn's Stop is forwarded, on the same working pane
  ---
  duration_ms: 7.853981
  type: 'test'
  ...
# Subtest: Claude: a Stop without positive earlier-turn attribution is forwarded
ok 716 - Claude: a Stop without positive earlier-turn attribution is forwarded
  ---
  duration_ms: 14.561844
  type: 'test'
  ...
# Subtest: Codex bare end is ignored by the connector; with genuine evidence the late end is dropped once and the real end forwarded
ok 717 - Codex bare end is ignored by the connector; with genuine evidence the late end is dropped once and the real end forwarded
  ---
  duration_ms: 6.685288
  type: 'test'
  ...
# Subtest: pollReadiness idle-finished path and the periodic verdict coexist in order
ok 718 - pollReadiness idle-finished path and the periodic verdict coexist in order
  ---
  duration_ms: 19.134598
  type: 'test'
  ...
# Subtest: readiness polling captures a pane only every sample interval
ok 719 - readiness polling captures a pane only every sample interval
  ---
  duration_ms: 5.614694
  type: 'test'
  ...
# Subtest: input landing during the verdict spool leaves the first-verdict marking undone
ok 720 - input landing during the verdict spool leaves the first-verdict marking undone
  ---
  duration_ms: 6.027326
  type: 'test'
  ...
# Subtest: tracker repeats every five minutes and an input restarts the window
ok 721 - tracker repeats every five minutes and an input restarts the window
  ---
  duration_ms: 0.502244
  type: 'test'
  ...
# Subtest: Codex model picker blocks idle with the model_picker reason, full, partial or on any selected row
ok 722 - Codex model picker blocks idle with the model_picker reason, full, partial or on any selected row
  ---
  duration_ms: 2.398653
  type: 'test'
  ...
# Subtest: idle sampler safely dismisses a complete picker only without a typing lease
ok 723 - idle sampler safely dismisses a complete picker only without a typing lease
  ---
  duration_ms: 26.013668
  type: 'test'
  ...
# Subtest: Codex lead with turn_active false transitions from blocked prompt to ready screen and emits idle after quiet window
ok 724 - Codex lead with turn_active false transitions from blocked prompt to ready screen and emits idle after quiet window
  ---
  duration_ms: 10.988276
  type: 'test'
  ...
# Subtest: a confirmed missing worker stops producing idle events without silencing its live peer
ok 725 - a confirmed missing worker stops producing idle events without silencing its live peer
  ---
  duration_ms: 7.695066
  type: 'test'
  ...
# Subtest: sessionList reports transcript progress but not spinner redraws
ok 726 - sessionList reports transcript progress but not spinner redraws
  ---
  duration_ms: 7.428224
  type: 'test'
  ...
# Subtest: terminal roster records activity at first sight and on screen, run and transcript activity
ok 727 - terminal roster records activity at first sight and on screen, run and transcript activity
  ---
  duration_ms: 6.247078
  type: 'test'
  ...
# Subtest: Enter redraws every five seconds preserve activity evidence without agent output
ok 728 - Enter redraws every five seconds preserve activity evidence without agent output
  ---
  duration_ms: 39.604249
  type: 'test'
  ...
# Subtest: Enter redraws every five seconds preserve activity evidence with agent output
ok 729 - Enter redraws every five seconds preserve activity evidence with agent output
  ---
  duration_ms: 41.829819
  type: 'test'
  ...
# Subtest: a person pressing a raw key moves terminal roster activity without a redraw
ok 730 - a person pressing a raw key moves terminal roster activity without a redraw
  ---
  duration_ms: 12.577425
  type: 'test'
  ...
# Subtest: failed pane and known transcript reads remove activity and restart the terminal window
ok 731 - failed pane and known transcript reads remove activity and restart the terminal window
  ---
  duration_ms: 6.182384
  type: 'test'
  ...
# Subtest: terminal activity expires after 30 seconds and service restart opens a fresh window
ok 732 - terminal activity expires after 30 seconds and service restart opens a fresh window
  ---
  duration_ms: 9.338268
  type: 'test'
  ...
# Subtest: monitor keeps terminal evidence fresh during a locked submission and compaction
ok 733 - monitor keeps terminal evidence fresh during a locked submission and compaction
  ---
  duration_ms: 7.386073
  type: 'test'
  ...
# Subtest: terminal activity reads the Kimi transcript without binding the live session
ok 734 - terminal activity reads the Kimi transcript without binding the live session
  ---
  duration_ms: 8.649639
  type: 'test'
  ...
# Subtest: a browser Typing batch moves roster activity while machine paste and Enter redraws do not
ok 735 - a browser Typing batch moves roster activity while machine paste and Enter redraws do not
  ---
  duration_ms: 97.504646
  type: 'test'
  ...
# Subtest: Codex source binds direct spawned children and replays their runs
ok 736 - Codex source binds direct spawned children and replays their runs
  ---
  duration_ms: 2.18352
  type: 'test'
  ...
# Subtest: Codex prunes invalid and old date directories with a one-day allowance
ok 737 - Codex prunes invalid and old date directories with a one-day allowance
  ---
  duration_ms: 0.394376
  type: 'test'
  ...
# Subtest: Kimi source anchors its bound main wire and accepts compatible child lifecycle
ok 738 - Kimi source anchors its bound main wire and accepts compatible child lifecycle
  ---
  duration_ms: 0.857836
  type: 'test'
  ...
# Subtest: Claude per-session hooks post sanitized child lifecycle with the existing authenticated bridge
ok 739 - Claude per-session hooks post sanitized child lifecycle with the existing authenticated bridge
  ---
  duration_ms: 226.234362
  type: 'test'
  ...
# Subtest: Codex poll follows overlapping children after the parent turn, isolates sources and resumes its cursor after restart
ok 740 - Codex poll follows overlapping children after the parent turn, isolates sources and resumes its cursor after restart
  ---
  duration_ms: 31.519463
  type: 'test'
  ...
# Subtest: Kimi polls its compatible bound sibling wires and reports anchor loss during a live parent session
ok 741 - Kimi polls its compatible bound sibling wires and reports anchor loss during a live parent session
  ---
  duration_ms: 18.818272
  type: 'test'
  ...
# Subtest: a chunk boundary inside an oversized rollout row never makes its suffix an event
ok 742 - a chunk boundary inside an oversized rollout row never makes its suffix an event
  ---
  duration_ms: 13.279102
  type: 'test'
  ...
# Subtest: cut edges and all overlapping matches
ok 743 - cut edges and all overlapping matches
  ---
  duration_ms: 3.065662
  type: 'test'
  ...
# Subtest: split chunks, final cut and stderr normal end
ok 744 - split chunks, final cut and stderr normal end
  ---
  duration_ms: 218.556127
  type: 'test'
  ...
# Subtest: capture boundary, stderr window and keyless output
ok 745 - capture boundary, stderr window and keyless output
  ---
  duration_ms: 505.8466
  type: 'test'
  ...
# Subtest: timeout and forced pipe close trim open ends
ok 746 - timeout and forced pipe close trim open ends
  ---
  duration_ms: 4363.235016
  type: 'test'
  ...
# Subtest: debug diagnostics refuse keyed runs only
ok 747 - debug diagnostics refuse keyed runs only
  ---
  duration_ms: 597.712099
  type: 'test'
  ...
# Subtest: launch errors expose only the error code
ok 748 - launch errors expose only the error code
  ---
  duration_ms: 9.101265
  type: 'test'
  ...
# Subtest: each escape form and mixed-case hex
ok 749 - each escape form and mixed-case hex
  ---
  duration_ms: 1.705472
  type: 'test'
  ...
# Subtest: nested and mixed escapes, up to three layers
ok 750 - nested and mixed escapes, up to three layers
  ---
  duration_ms: 1.079241
  type: 'test'
  ...
# Subtest: spelling starts inside escape-like text and overlaps plain keys
ok 751 - spelling starts inside escape-like text and overlaps plain keys
  ---
  duration_ms: 0.635068
  type: 'test'
  ...
# Subtest: unrelated escape bytes and keyless captures pass through
ok 752 - unrelated escape bytes and keyless captures pass through
  ---
  duration_ms: 85.885909
  type: 'test'
  ...
# Subtest: cut edges keep nearby text and remove the longest partial spelling
ok 753 - cut edges keep nearby text and remove the longest partial spelling
  ---
  duration_ms: 6.041584
  type: 'test'
  ...
# Subtest: a maximum-width escaped character can cross a ring boundary
ok 754 - a maximum-width escaped character can cross a ring boundary
  ---
  duration_ms: 8.461126
  type: 'test'
  ...
# Subtest: fallback finds unchecked runs and plain keys before trimming
ok 755 - fallback finds unchecked runs and plain keys before trimming
  ---
  duration_ms: 0.445365
  type: 'test'
  ...
# Subtest: escaped runner timeout hides open stdout and stderr key fragments
ok 756 - escaped runner timeout hides open stdout and stderr key fragments
  ---
  duration_ms: 309.125281
  type: 'test'
  ...
# 64 KiB stderr runner: 131.0 ms
# Subtest: escaped runner 64 KiB stderr starts inside a three-layer spelling
ok 757 - escaped runner 64 KiB stderr starts inside a three-layer spelling
  ---
  duration_ms: 132.238145
  type: 'test'
  ...
# (o) redaction: 69.6 ms CPU, 32.9 ms wall
# (a) redaction: 85.7 ms CPU, 56.0 ms wall
# (b) redaction: 568.7 ms CPU, 351.2 ms wall
# (c) redaction: 137.2 ms CPU, 107.7 ms wall
# (d) redaction: 137.7 ms CPU, 98.9 ms wall
# Subtest: escaped runner redacts percent-encoded stdout and JSON stderr
ok 758 - escaped runner redacts percent-encoded stdout and JSON stderr
  ---
  duration_ms: 76.010238
  type: 'test'
  ...
# Subtest: (o) ordinary JSON with two-layer spellings
ok 759 - (o) ordinary JSON with two-layer spellings
  ---
  duration_ms: 34.307154
  type: 'test'
  ...
# Subtest: (a) escape-heavy noise
ok 760 - (a) escape-heavy noise
  ---
  duration_ms: 59.098445
  type: 'test'
  ...
# Subtest: (b) repeated late failures
ok 761 - (b) repeated late failures
  ---
  duration_ms: 351.76868
  type: 'test'
  ...
# Subtest: (c) noise with 20 keys and three-layer spellings
ok 762 - (c) noise with 20 keys and three-layer spellings
  ---
  duration_ms: 114.671717
  type: 'test'
  ...
# Subtest: (d) JSON with three-layer spellings and both cut edges
ok 763 - (d) JSON with three-layer spellings and both cut edges
  ---
  duration_ms: 107.496598
  type: 'test'
  ...
# Subtest: key ranges use the same search and UTF-8 byte offsets as redaction
ok 764 - key ranges use the same search and UTF-8 byte offsets as redaction
  ---
  duration_ms: 1.040757
  type: 'test'
  ...
# Subtest: binding rejects a role message quoted after ordinary prompt text
ok 765 - binding rejects a role message quoted after ordinary prompt text
  ---
  duration_ms: 8.440736
  type: 'test'
  ...
# Subtest: binding joins role message text parts before checking its session line
ok 766 - binding joins role message text parts before checking its session line
  ---
  duration_ms: 2.91804
  type: 'test'
  ...
# Subtest: binding is shared and selects each session marker, ignoring subagents
ok 767 - binding is shared and selects each session marker, ignoring subagents
  ---
  duration_ms: 3.741751
  type: 'test'
  ...
# Subtest: turn zero and all outcomes are mapped, persisted and not repeated
ok 768 - turn zero and all outcomes are mapped, persisted and not repeated
  ---
  duration_ms: 2.963857
  type: 'test'
  ...
# Subtest: incompatible marker and missing binding stop with a reason
ok 769 - incompatible marker and missing binding stop with a reason
  ---
  duration_ms: 3.379906
  type: 'test'
  ...
# Subtest: protocol versions must be well formed and respect the full minimum
ok 770 - protocol versions must be well formed and respect the full minimum
  ---
  duration_ms: 5.568335
  type: 'test'
  ...
# Subtest: fatal stop refuses input and waits for confirmed absence
ok 771 - fatal stop refuses input and waits for confirmed absence
  ---
  duration_ms: 3.646317
  type: 'test'
  ...
# Subtest: unrelated incompatible logs are ignored and truncation stops a bound session
ok 772 - unrelated incompatible logs are ignored and truncation stops a bound session
  ---
  duration_ms: 1.808771
  type: 'test'
  ...
# Subtest: spool gate holds later turns until the previous event drains
ok 773 - spool gate holds later turns until the previous event drains
  ---
  duration_ms: 4.671585
  type: 'test'
  ...
# Subtest: offset stays behind an unhandled turn when the spool drains after breaking
ok 774 - offset stays behind an unhandled turn when the spool drains after breaking
  ---
  duration_ms: 2.106602
  type: 'test'
  ...
# Subtest: copier refuses replaced or shortened Kimi logs
ok 775 - copier refuses replaced or shortened Kimi logs
  ---
  duration_ms: 4.904291
  type: 'test'
  ...
# Subtest: chat binds before polling and simultaneous chat and polling share identity
ok 776 - chat binds before polling and simultaneous chat and polling share identity
  ---
  duration_ms: 3.456352
  type: 'test'
  ...
# Subtest: persisted offsets catch up after restart and a crash before saving replays the turn
ok 777 - persisted offsets catch up after restart and a crash before saving replays the turn
  ---
  duration_ms: 21.307317
  type: 'test'
  ...
# Subtest: missing log requires continuous failures and delivery failures never start the clock
ok 778 - missing log requires continuous failures and delivery failures never start the clock
  ---
  duration_ms: 4.960238
  type: 'test'
  ...
# Subtest: persistence errors after a successful log read do not start the missing clock
ok 779 - persistence errors after a successful log read do not start the missing clock
  ---
  duration_ms: 1.603487
  type: 'test'
  ...
# Subtest: copier does not open source after fatal and ignores swapped opened file
ok 780 - copier does not open source after fatal and ignores swapped opened file
  ---
  duration_ms: 1.173382
  type: 'test'
  ...
# Subtest: recovery stops Kimi while leaving Claude and marker-priority panes alone
ok 781 - recovery stops Kimi while leaving Claude and marker-priority panes alone
  ---
  duration_ms: 2.281288
  type: 'test'
  ...
# Subtest: outage spools one turn at a time and drains in order even when the clock moves backwards
ok 782 - outage spools one turn at a time and drains in order even when the clock moves backwards
  ---
  duration_ms: 34.422684
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b487b2592af7.slice
# machine service listening on 127.0.0.1:39527
# machine: screen teardown failed: wcscreen-b487b2592af7-abc.slice
# Subtest: HTTP pending stop, archive and hook preserve pending session and its worktree
ok 783 - HTTP pending stop, archive and hook preserve pending session and its worktree
  ---
  duration_ms: 158.90617
  type: 'test'
  ...
# Subtest: sign-in refuses when no Kimi binary is installed
ok 784 - sign-in refuses when no Kimi binary is installed
  ---
  duration_ms: 3.416807
  type: 'test'
  ...
# Subtest: duplicate turn ends in one read hand off once
ok 785 - duplicate turn ends in one read hand off once
  ---
  duration_ms: 5.468744
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-11581a6c7d7c.slice
# machine service listening on 127.0.0.1:37121
# Subtest: HTTP start retry and listing keep Kimi binding state private
ok 786 - HTTP start retry and listing keep Kimi binding state private
  ---
  duration_ms: 72.817813
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-d5237420011d-archive.slice
# Subtest: fatal verifier stop and archive remove created worktrees, while worker stop keeps its checkout
ok 787 - fatal verifier stop and archive remove created worktrees, while worker stop keeps its checkout
  ---
  duration_ms: 92.731936
  type: 'test'
  ...
# Subtest: unchanged Kimi copy does not read source content or persist
ok 788 - unchanged Kimi copy does not read source content or persist
  ---
  duration_ms: 3.620928
  type: 'test'
  ...
# Subtest: Kimi leadInputComposer, leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion distinguish verified evidence from uncertain signals
ok 789 - Kimi leadInputComposer, leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion distinguish verified evidence from uncertain signals
  ---
  duration_ms: 6.406003
  type: 'test'
  ...
# Subtest: Kimi stop before binding and ordered polled completion
ok 790 - Kimi stop before binding and ordered polled completion
  ---
  duration_ms: 1.765087
  type: 'test'
  ...
# Subtest: Kimi observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
ok 791 - Kimi observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
  ---
  duration_ms: 1.925535
  type: 'test'
  ...
# machine: simulated crash before poller return
# Subtest: Kimi turnPoller prepares stable source_id with connectorCursor, survives crash/replay, and discovers stopped session completions by exact name
ok 792 - Kimi turnPoller prepares stable source_id with connectorCursor, survives crash/replay, and discovers stopped session completions by exact name
  ---
  duration_ms: 5.705037
  type: 'test'
  ...
# Subtest: idle initialize binds the first Kimi role prompt and its session marker
ok 793 - idle initialize binds the first Kimi role prompt and its session marker
  ---
  duration_ms: 1.680345
  type: 'test'
  ...
# Subtest: native Kimi binds only its ACP session and never runs the legacy turn poller
ok 794 - native Kimi binds only its ACP session and never runs the legacy turn poller
  ---
  duration_ms: 1.340533
  type: 'test'
  ...
# Subtest: Kimi config, authentication, region, and effort
ok 795 - Kimi config, authentication, region, and effort
  ---
  duration_ms: 10.177169
  type: 'test'
  ...
# Subtest: Kimi authentication requires regular credential files
ok 796 - Kimi authentication requires regular credential files
  ---
  duration_ms: 1.029215
  type: 'test'
  ...
# Subtest: Kimi prompts and role message
ok 797 - Kimi prompts and role message
  ---
  duration_ms: 0.91192
  type: 'test'
  ...
# Subtest: Kimi recognizes and answers the project trust dialog at startup
ok 798 - Kimi recognizes and answers the project trust dialog at startup
  ---
  duration_ms: 0.499709
  type: 'test'
  ...
# Subtest: Kimi login results persist and require successful exit
ok 799 - Kimi login results persist and require successful exit
  ---
  duration_ms: 1.830863
  type: 'test'
  ...
# Subtest: version floor follows the resolved binary and its mtime
ok 800 - version floor follows the resolved binary and its mtime
  ---
  duration_ms: 36.304716
  type: 'test'
  ...
# Subtest: config reader rejects untrusted files and ignores service oauth
ok 801 - config reader rejects untrusted files and ignores service oauth
  ---
  duration_ms: 1.039024
  type: 'test'
  ...
# Subtest: config reader skips multiline arrays before the managed oauth table
ok 802 - config reader skips multiline arrays before the managed oauth table
  ---
  duration_ms: 0.672741
  type: 'test'
  ...
# Subtest: config reader tracks nested brackets outside quoted strings and comments
ok 803 - config reader tracks nested brackets outside quoted strings and comments
  ---
  duration_ms: 0.896971
  type: 'test'
  ...
# Subtest: config reader treats single-quoted literal strings like quoted text
ok 804 - config reader treats single-quoted literal strings like quoted text
  ---
  duration_ms: 0.969771
  type: 'test'
  ...
# Subtest: China or absent oauth host prevents eligibility despite authentication
ok 805 - China or absent oauth host prevents eligibility despite authentication
  ---
  duration_ms: 0.711175
  type: 'test'
  ...
# Subtest: launch keeps model default effort and exact role message
ok 806 - launch keeps model default effort and exact role message
  ---
  duration_ms: 12.171776
  type: 'test'
  ...
# Subtest: ready requires prompt and footer without trust screen
ok 807 - ready requires prompt and footer without trust screen
  ---
  duration_ms: 0.644327
  type: 'test'
  ...
# Subtest: login state distinguishes exit and liveness cases
ok 808 - login state distinguishes exit and liveness cases
  ---
  duration_ms: 1.242014
  type: 'test'
  ...
# Subtest: recovery recognizes Kimi footer and prompt
ok 809 - recovery recognizes Kimi footer and prompt
  ---
  duration_ms: 1.597535
  type: 'test'
  ...
# Subtest: effective login home and executable fallback use absolute paths
ok 810 - effective login home and executable fallback use absolute paths
  ---
  duration_ms: 5.0443
  type: 'test'
  ...
# Subtest: new login clears previous result and uses exact target
ok 811 - new login clears previous result and uses exact target
  ---
  duration_ms: 7.114411
  type: 'test'
  ...
# Subtest: version cache checks semver and invalidates when mtime changes
ok 812 - version cache checks semver and invalidates when mtime changes
  ---
  duration_ms: 146.722411
  type: 'test'
  ...
# Subtest: launch rechecks the executable after worktree creation and uses that path
ok 813 - launch rechecks the executable after worktree creation and uses that path
  ---
  duration_ms: 42.683517
  type: 'test'
  ...
# Subtest: version timeout and nonzero exit make authenticated Kimi accounts ineligible
ok 814 - version timeout and nonzero exit make authenticated Kimi accounts ineligible
  ---
  duration_ms: 181.797988
  type: 'test'
  ...
# Subtest: seed writes account metadata without copying credentials
ok 815 - seed writes account metadata without copying credentials
  ---
  duration_ms: 0.81284
  type: 'test'
  ...
# Subtest: service launch and login include absolute home and executable
ok 816 - service launch and login include absolute home and executable
  ---
  duration_ms: 40.895385
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-0290f45d7b29.slice
# machine service listening on 127.0.0.1:35523
# Subtest: service login endpoints use exact targets for prefix sibling and stale requests
ok 817 - service login endpoints use exact targets for prefix sibling and stale requests
  ---
  duration_ms: 118.939166
  type: 'test'
  ...
# machine: tmux list-sessions failed: exit 1
# Subtest: status lists multiple Kimi accounts and version problem suppresses account problems
ok 818 - status lists multiple Kimi accounts and version problem suppresses account problems
  ---
  duration_ms: 46.682001
  type: 'test'
  ...
# Subtest: China-region login succeeds and result remains after pane disappears
ok 819 - China-region login succeeds and result remains after pane disappears
  ---
  duration_ms: 0.596284
  type: 'test'
  ...
# Subtest: start allocates the name passed to the role message
ok 820 - start allocates the name passed to the role message
  ---
  duration_ms: 0.373607
  type: 'test'
  ...
# Subtest: service command leaves named account model effort at its default
ok 821 - service command leaves named account model effort at its default
  ---
  duration_ms: 3.042398
  type: 'test'
  ...
# Subtest: fake tmux login polls cover exit markers and liveness
ok 822 - fake tmux login polls cover exit markers and liveness
  ---
  duration_ms: 29.723657
  type: 'test'
  ...
# Subtest: array tables, unsupported effort and unrelated credentials are ignored
ok 823 - array tables, unsupported effort and unrelated credentials are ignored
  ---
  duration_ms: 3.852473
  type: 'test'
  ...
# Subtest: missing executable refuses Kimi login
ok 824 - missing executable refuses Kimi login
  ---
  duration_ms: 4.987862
  type: 'test'
  ...
# Subtest: approval panels require ordered bottom lines and no input box
ok 825 - approval panels require ordered bottom lines and no input box
  ---
  duration_ms: 0.986143
  type: 'test'
  ...
# Subtest: readiness polling opens one Kimi permission hold and clears it on input
ok 826 - readiness polling opens one Kimi permission hold and clears it on input
  ---
  duration_ms: 389.355868
  type: 'test'
  ...
# Subtest: recovery prioritizes anchored Kimi markers over reply text
ok 827 - recovery prioritizes anchored Kimi markers over reply text
  ---
  duration_ms: 0.962267
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-f120169e1982.slice
# machine service listening on 127.0.0.1:36369
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=3015 outcome=success
# Subtest: HTTP status stays responsive while a slow version check runs and launch awaits it
ok 828 - HTTP status stays responsive while a slow version check runs and launch awaits it
  ---
  duration_ms: 3260.586447
  type: 'test'
  ...
# Subtest: config comments preserve hashes and escapes inside quoted values
ok 829 - config comments preserve hashes and escapes inside quoted values
  ---
  duration_ms: 1.061537
  type: 'test'
  ...
# Subtest: usage probe reads without changing Kimi files
ok 830 - usage probe reads without changing Kimi files
  ---
  duration_ms: 78.548399
  type: 'test'
  ...
# Subtest: Kimi tool_observation distinguishes missing, pending, ready, outdated, failed and malformed
ok 831 - Kimi tool_observation distinguishes missing, pending, ready, outdated, failed and malformed
  ---
  duration_ms: 224.014367
  type: 'test'
  ...
# Subtest: existing Kimi configurations leave login evidence unknown
ok 832 - existing Kimi configurations leave login evidence unknown
  ---
  duration_ms: 1.074461
  type: 'test'
  ...
# Subtest: Kimi version and tool observations reject malformed results
ok 833 - Kimi version and tool observations reject malformed results
  ---
  duration_ms: 14.350498
  type: 'test'
  ...
# Subtest: Kimi requires strict semver only for explicit version evidence
ok 834 - Kimi requires strict semver only for explicit version evidence
  ---
  duration_ms: 0.497354
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-8de003c0a459.slice
# machine service listening on 127.0.0.1:45379
# Subtest: a protocol probe before enrollment preserves the legacy turn and limit hook path
ok 835 - a protocol probe before enrollment preserves the legacy turn and limit hook path
  ---
  duration_ms: 132.105291
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-03e38d7b5c2a.slice
# machine service listening on 127.0.0.1:40385
# Subtest: pane & keys integration: same-pane metadata, GET /v1/sessions redaction, compaction approval, unscoped legacy prompt invalidation, and archive lock
ok 836 - pane & keys integration: same-pane metadata, GET /v1/sessions redaction, compaction approval, unscoped legacy prompt invalidation, and archive lock
  ---
  duration_ms: 1954.765852
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-9274679e8d23.slice
# machine service listening on 127.0.0.1:40017
# machine: screen startup cleanup failed: wcscreen-9274679e8d23.slice
# machine service listening on 127.0.0.1:34289
# Subtest: receipt draft/recall source-of-truth, runtime interrupt stale/modal/successor refusals, restart recovery, and queued recall
ok 837 - receipt draft/recall source-of-truth, runtime interrupt stale/modal/successor refusals, restart recovery, and queued recall
  ---
  duration_ms: 141.832287
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-7ab1974a654f.slice
# machine service listening on 127.0.0.1:39017
# Subtest: enrolled completion atomic snapshot, delayed predecessor non-invalidation, multi-receipt run, and pending-source replay
ok 838 - enrolled completion atomic snapshot, delayed predecessor non-invalidation, multi-receipt run, and pending-source replay
  ---
  duration_ms: 95.743454
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a49505bddf2f.slice
# machine service listening on 127.0.0.1:37365
# Subtest: stop and discovered-loss reconciliation: Kimi wire log atomic stop, no_completion_due vs unknown, and periodic revisit without queue
ok 839 - stop and discovered-loss reconciliation: Kimi wire log atomic stop, no_completion_due vs unknown, and periodic revisit without queue
  ---
  duration_ms: 133.404093
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-65ce6dfbe2c8.slice
# machine service listening on 127.0.0.1:45501
# Subtest: real Codex rollout: same-turn Send now, ownedDraft Enter-only ordinary retry retaining generation, and matched abort
ok 840 - real Codex rollout: same-turn Send now, ownedDraft Enter-only ordinary retry retaining generation, and matched abort
  ---
  duration_ms: 234.155829
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-73d7e9a39ced.slice
# machine service listening on 127.0.0.1:44549
# Subtest: consultation retry matches exact numeric deadline and never persists consultation text
ok 841 - consultation retry matches exact numeric deadline and never persists consultation text
  ---
  duration_ms: 189.718126
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-e748a32b64a3.slice
# machine service listening on 127.0.0.1:38815
# machine: screen startup cleanup failed: wcscreen-e748a32b64a3.slice
# machine service listening on 127.0.0.1:41113
# machine: screen startup cleanup failed: wcscreen-e748a32b64a3.slice
# machine service listening on 127.0.0.1:43757
# Subtest: new legacy clear survives restart and enrollment waits for applied acknowledgement
ok 842 - new legacy clear survives restart and enrollment waits for applied acknowledgement
  ---
  duration_ms: 720.089379
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-93e96d709103.slice
# machine service listening on 127.0.0.1:33909
# Subtest: staged older legacy clear lets newer open and other events progress, and enrollment waits for superseded replay and exact newer clear apply
ok 843 - staged older legacy clear lets newer open and other events progress, and enrollment waits for superseded replay and exact newer clear apply
  ---
  duration_ms: 695.887426
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-6e31f51d45fa.slice
# machine service listening on 127.0.0.1:35383
# machine: screen startup cleanup failed: wcscreen-6e31f51d45fa.slice
# machine service listening on 127.0.0.1:39881
# machine: screen startup cleanup failed: wcscreen-6e31f51d45fa.slice
# machine service listening on 127.0.0.1:45149
# Subtest: 422 refused tracked legacy clear stays durably replayable across restart until identical envelope is applied, and pre-upgrade untracked clear stays compatible
ok 844 - 422 refused tracked legacy clear stays durably replayable across restart until identical envelope is applied, and pre-upgrade untracked clear stays compatible
  ---
  duration_ms: 836.931027
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-86c167add057.slice
# machine service listening on 127.0.0.1:33599
# Subtest: activated idle Codex lead enrolls and submits first initialization envelope
ok 845 - activated idle Codex lead enrolls and submits first initialization envelope
  ---
  duration_ms: 420.30877
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-7e2ee629159b.slice
# machine service listening on 127.0.0.1:45099
# machine: screen startup cleanup failed: wcscreen-26f316f1a5b5.slice
# machine service listening on 127.0.0.1:38747
# Subtest: ordinary submit recaptures the live pane synchronously before paste and refuses a picker that appears during receipt persistence
ok 846 - ordinary submit recaptures the live pane synchronously before paste and refuses a picker that appears during receipt persistence
  ---
  duration_ms: 654.267007
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-cbb3995b1fac.slice
# machine service listening on 127.0.0.1:38305
# Subtest: Agents history displays Back on its rendered row and validates Escape against the live picker
ok 847 - Agents history displays Back on its rendered row and validates Escape against the live picker
  ---
  duration_ms: 413.658448
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-9900904f7780.slice
# machine service listening on 127.0.0.1:38393
# Subtest: first post-paste observation blocks a picker and keeps the draft buffered with no Enter, then Enter-only retry obeys the live picker
ok 848 - first post-paste observation blocks a picker and keeps the draft buffered with no Enter, then Enter-only retry obeys the live picker
  ---
  duration_ms: 418.786999
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-798c65282d8b.slice
# machine service listening on 127.0.0.1:37729
# machine: screen startup cleanup failed: wcscreen-a1ff9079039a.slice
# machine service listening on 127.0.0.1:43859
# Subtest: a failed or interrupted Enter stays pending and evidence-only through same-receipt retry until positive evidence
ok 849 - a failed or interrupted Enter stays pending and evidence-only through same-receipt retry until positive evidence
  ---
  duration_ms: 696.713758
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-0a2b28c22ef3.slice
# machine service listening on 127.0.0.1:32955
# Subtest: ordinary composer, long paste, compaction, permission, switching, pane generation and Archive guards are unchanged at the final paste checkpoint
ok 850 - ordinary composer, long paste, compaction, permission, switching, pane generation and Archive guards are unchanged at the final paste checkpoint
  ---
  duration_ms: 524.390472
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d7b77621dd3b.slice
# machine service listening on 127.0.0.1:34083
# machine: screen startup cleanup failed: wcscreen-5d561743b253.slice
# machine service listening on 127.0.0.1:45697
# machine: screen startup cleanup failed: wcscreen-05504d7db2b9.slice
# machine service listening on 127.0.0.1:39029
# machine: screen startup cleanup failed: wcscreen-a04f6491ffc7.slice
# machine service listening on 127.0.0.1:37377
# machine: screen startup cleanup failed: wcscreen-3af69e91e2fd.slice
# machine service listening on 127.0.0.1:34431
# Subtest: ordinary Enter refuses a stale pane identity, an unrecognized surface, an emptied composer and an altered buffered draft with no keypress
ok 851 - ordinary Enter refuses a stale pane identity, an unrecognized surface, an emptied composer and an altered buffered draft with no keypress
  ---
  duration_ms: 1339.35509
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-c8b125bb2d71.slice
# machine service listening on 127.0.0.1:35787
# Subtest: a stale generation that appears during the persisted Enter write-ahead leaves the new pane untouched
ok 852 - a stale generation that appears during the persisted Enter write-ahead leaves the new pane untouched
  ---
  duration_ms: 188.614405
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-26b458acbd77.slice
# machine service listening on 127.0.0.1:37135
# Subtest: the final Archive check sits after the pane recapture and immediately before the paste
ok 853 - the final Archive check sits after the pane recapture and immediately before the paste
  ---
  duration_ms: 175.168824
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-c42bdb88489a.slice
# machine service listening on 127.0.0.1:43913
# machine: screen startup cleanup failed: wcscreen-cc30b4406071.slice
# machine service listening on 127.0.0.1:33509
# Subtest: an unrecognized surface that appears during the awaited persistence also refuses the paste
ok 854 - an unrecognized surface that appears during the awaited persistence also refuses the paste
  ---
  duration_ms: 386.902433
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-c012c97ec6af.slice
# machine service listening on 127.0.0.1:33849
# Subtest: S3-1: fresh lead paste with multiline + soft-wrapped box sends Enter
ok 855 - S3-1: fresh lead paste with multiline + soft-wrapped box sends Enter
  ---
  duration_ms: 135.233804
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-564f33dd230a.slice
# machine service listening on 127.0.0.1:37943
# Subtest: S3-2: slow echo sends Enter after landed; no echo returns buffered/paste_unconfirmed with no Enter
ok 856 - S3-2: slow echo sends Enter after landed; no echo returns buffered/paste_unconfirmed with no Enter
  ---
  duration_ms: 267.034771
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-404ea8909fda.slice
# machine service listening on 127.0.0.1:37287
# Subtest: S3-3: busy (working) pane before paste is deferred with no keys and no alert; later settled pastes
ok 857 - S3-3: busy (working) pane before paste is deferred with no keys and no alert; later settled pastes
  ---
  duration_ms: 155.450209
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-61d897fefad4.slice
# machine service listening on 127.0.0.1:43355
# Subtest: S3-4: send_now on working pane with empty focused box pastes (exemption); with overlay defers
ok 858 - S3-4: send_now on working pane with empty focused box pastes (exemption); with overlay defers
  ---
  duration_ms: 260.961375
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-485023ab7f09.slice
# machine service listening on 127.0.0.1:38793
# Subtest: S3-5 & S3-6 & S3-11: buffered receipt continuation with wrapped/collapsed text, typing stamp change, foreign text, and client activity
ok 859 - S3-5 & S3-6 & S3-11: buffered receipt continuation with wrapped/collapsed text, typing stamp change, foreign text, and client activity
  ---
  duration_ms: 288.130051
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a38949d4e4bc.slice
# machine service listening on 127.0.0.1:43105
# machine: screen startup cleanup failed: wcscreen-a38949d4e4bc.slice
# machine service listening on 127.0.0.1:35261
# Subtest: S3-7: buffered receipt after simulated machine restart continues with durable paste_record
ok 860 - S3-7: buffered receipt after simulated machine restart continues with durable paste_record
  ---
  duration_ms: 488.854706
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-1299464b7318.slice
# machine service listening on 127.0.0.1:44077
# Subtest: S3-8: submitConsultation retry with wrapped box + continuity sends Enter; with foreign text refuses
ok 861 - S3-8: submitConsultation retry with wrapped box + continuity sends Enter; with foreign text refuses
  ---
  duration_ms: 290.627292
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-bc484cc18e44.slice
# machine service listening on 127.0.0.1:36001
# Subtest: S3-9: takeover lease holds Enter, then the owned draft submits once when the lease ends
ok 862 - S3-9: takeover lease holds Enter, then the owned draft submits once when the lease ends
  ---
  duration_ms: 225.497373
  type: 'test'
  ...
# Subtest: S3-10: browser Enter on unedited owned draft continues with write-ahead; editing key -> owned_draft_protected; non-owned -> browser_draft_submission_disabled
ok 863 - S3-10: browser Enter on unedited owned draft continues with write-ahead; editing key -> owned_draft_protected; non-owned -> browser_draft_submission_disabled
  ---
  duration_ms: 10.889626
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-2dc215b57cbf.slice
# machine service listening on 127.0.0.1:34955
# Subtest: S3-12: final Enter recheck blocks changed text after client activity even when leadInputEnterEvidenceOnly is false
ok 864 - S3-12: final Enter recheck blocks changed text after client activity even when leadInputEnterEvidenceOnly is false
  ---
  duration_ms: 139.612446
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-78dd1205307a.slice
# machine service listening on 127.0.0.1:38325
# Subtest: S3-13: submitConsultation paste that has not landed yet records pendingConsultations and retries Enter-only
ok 865 - S3-13: submitConsultation paste that has not landed yet records pendingConsultations and retries Enter-only
  ---
  duration_ms: 184.405741
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-78b3c7cd9f32.slice
# machine service listening on 127.0.0.1:46547
# machine: screen startup cleanup failed: wcscreen-70581c9c7679.slice
# machine service listening on 127.0.0.1:39743
# machine: screen startup cleanup failed: wcscreen-cc9f8bb086ab.slice
# machine service listening on 127.0.0.1:39887
# machine: screen startup cleanup failed: wcscreen-d61fc54b78a7.slice
# machine service listening on 127.0.0.1:41995
# Subtest: buffered lead retries use owned paste despite unavailable evidence, missing boundary, unknown footer, and literal chip text
ok 866 - buffered lead retries use owned paste despite unavailable evidence, missing boundary, unknown footer, and literal chip text
  ---
  duration_ms: 1071.29869
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-207083fef40c.slice
# machine service listening on 127.0.0.1:43921
# Subtest: buffered lead retry keeps overlay, prompt, typing and proven-start fences
ok 867 - buffered lead retry keeps overlay, prompt, typing and proven-start fences
  ---
  duration_ms: 303.652064
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-f7ca707b2058.slice
# machine service listening on 127.0.0.1:41689
# Subtest: enrollment, Pi/non-lead exclusion, legacy prompt gate, and legacy write fencing
ok 868 - enrollment, Pi/non-lead exclusion, legacy prompt gate, and legacy write fencing
  ---
  duration_ms: 1003.420497
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-9ec387d1c863.slice
# machine service listening on 127.0.0.1:40787
# Subtest: receipts: command refusal, buffered Enter-only retry, send_now->ordinary retry, and finalize fence
ok 869 - receipts: command refusal, buffered Enter-only retry, send_now->ordinary retry, and finalize fence
  ---
  duration_ms: 527.223521
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a75e09954348.slice
# machine service listening on 127.0.0.1:44351
# Subtest: atomic completion prepare, replay, continued-stop retirement, and limit expiry anchor
ok 870 - atomic completion prepare, replay, continued-stop retirement, and limit expiry anchor
  ---
  duration_ms: 286.492005
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-2dacd0c4dcce.slice
# machine service listening on 127.0.0.1:46041
# Subtest: archive, switch, compact, and consultation admission guards + discovered stop
ok 871 - archive, switch, compact, and consultation admission guards + discovered stop
  ---
  duration_ms: 476.155535
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-ccec81ae15f7.slice
# machine service listening on 127.0.0.1:38159
# machine: screen startup cleanup failed: wcscreen-ccec81ae15f7.slice
# machine service listening on 127.0.0.1:36627
# Subtest: stop serialization with in-flight writer, stale compaction fence, archive upload race, and restart recovery
ok 872 - stop serialization with in-flight writer, stale compaction fence, archive upload race, and restart recovery
  ---
  duration_ms: 585.278472
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-952f9a912286.slice
# machine service listening on 127.0.0.1:44501
# machine: screen startup cleanup failed: wcscreen-952f9a912286.slice
# machine service listening on 127.0.0.1:45993
# Subtest: Codex adapter route acceptance with simulated rollout UserMessage and restart, plus paste_possible and pre-Enter/Enter-failure guards
ok 873 - Codex adapter route acceptance with simulated rollout UserMessage and restart, plus paste_possible and pre-Enter/Enter-failure guards
  ---
  duration_ms: 652.33053
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-0ee57eda9833.slice
# machine service listening on 127.0.0.1:37609
# Subtest: enrolled stop admission: failed/unknown kill and live fatal pane stay 202 pending without cleanup; confirmed stop preserves staged replay
ok 874 - enrolled stop admission: failed/unknown kill and live fatal pane stay 202 pending without cleanup; confirmed stop preserves staged replay
  ---
  duration_ms: 229.383679
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-5dfcc2ca8f86.slice
# machine service listening on 127.0.0.1:33723
# Subtest: R6-B: GET /v1/lead-input/:name/receipts/:id exposes no_completion_due only for accepted ended stop evidence without completion
ok 875 - R6-B: GET /v1/lead-input/:name/receipts/:id exposes no_completion_due only for accepted ended stop evidence without completion
  ---
  duration_ms: 271.996288
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-9e9ed120749d.slice
# machine service listening on 127.0.0.1:41847
# Subtest: R7-A: persisted stopped/end_reason label must not finalize accepted receipt or buffered draft when exact pane is live or unknown
ok 876 - R7-A: persisted stopped/end_reason label must not finalize accepted receipt or buffered draft when exact pane is live or unknown
  ---
  duration_ms: 321.954424
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d36a8615641c.slice
# machine service listening on 127.0.0.1:44279
# machine: screen startup cleanup failed: wcscreen-d36a8615641c.slice
# machine service listening on 127.0.0.1:34931
# machine: screen teardown failed: wcscreen-d36a8615641c-thread-r7b.slice
# Subtest: R7-B: lookup before spontaneous pane-loss sweep preserves no_completion_due across MachineService + Hub restart and settles genuine spooled completion
ok 877 - R7-B: lookup before spontaneous pane-loss sweep preserves no_completion_due across MachineService + Hub restart and settles genuine spooled completion
  ---
  duration_ms: 3614.599442
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-9162dc81a45b.slice
# machine service listening on 127.0.0.1:46683
# machine: screen teardown failed: wcscreen-9162dc81a45b-t.slice
# Subtest: historical stopped lead holds settle from receipts before a restarted lead can drain its queue
    # Subtest: no completion
    ok 1 - no completion
      ---
      duration_ms: 3456.31193
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-fc02c6b3e611.slice
# machine service listening on 127.0.0.1:42167
# machine: screen teardown failed: wcscreen-fc02c6b3e611-t.slice
    # Subtest: missing receipt
    ok 2 - missing receipt
      ---
      duration_ms: 2323.772349
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-6179c57925f9.slice
# machine service listening on 127.0.0.1:45249
# machine: screen teardown failed: wcscreen-6179c57925f9-t.slice
    # Subtest: spooled completion
    ok 3 - spooled completion
      ---
      duration_ms: 2106.578016
      type: 'test'
      ...
    1..3
ok 878 - historical stopped lead holds settle from receipts before a restarted lead can drain its queue
  ---
  duration_ms: 7887.9894
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-cc6b35bfcad6.slice
# machine service listening on 127.0.0.1:45889
# Subtest: confirmed Archive freezes input without sending buffers, stops under the session locks and keeps unsettled receipts
ok 879 - confirmed Archive freezes input without sending buffers, stops under the session locks and keeps unsettled receipts
  ---
  duration_ms: 185.425993
  type: 'test'
  ...
# Subtest: Claude receipt evidence accepts a tab expanded to four spaces and no other whitespace change
ok 880 - Claude receipt evidence accepts a tab expanded to four spaces and no other whitespace change
  ---
  duration_ms: 27.533134
  type: 'test'
  ...
# Subtest: Claude receipt evidence treats exact and expanded candidates as competing, across queue and human phases
ok 881 - Claude receipt evidence treats exact and expanded candidates as competing, across queue and human phases
  ---
  duration_ms: 21.037178
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b4e4c6219aa6.slice
# machine service listening on 127.0.0.1:41853
# Subtest: an enrolled Claude receipt left pending by a tab-expanded transcript settles on lookup without new pane input
ok 882 - an enrolled Claude receipt left pending by a tab-expanded transcript settles on lookup without new pane input
  ---
  duration_ms: 207.084693
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-9d16539b1ac0.slice
# machine service listening on 127.0.0.1:39977
# transfer evidence target wc-t-lead: [["write-held",14],["verification-held",54],["manual-key",56],["write-held",71],["later-accepted",83],["manual-during-lookup",94]]
# Subtest: manual transfer waits for enrolled write but not its held verification, and fences later matching evidence
ok 883 - manual transfer waits for enrolled write but not its held verification, and fences later matching evidence
  ---
  duration_ms: 177.125735
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-47fa6d002f3b.slice
# machine service listening on 127.0.0.1:41035
# Subtest: receipt turn and structured Stop observations release locks and discard retired attempts
ok 884 - receipt turn and structured Stop observations release locks and discard retired attempts
  ---
  duration_ms: 107.068554
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a2ae814954a8.slice
# machine service listening on 127.0.0.1:42851
# Subtest: Codex first verified initialize Stop binds the rollout and completes the saved receipt
    # Subtest: direct hook
    ok 1 - direct hook
      ---
      duration_ms: 197.528156
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-f49709392446.slice
# machine service listening on 127.0.0.1:35411
    # Subtest: raw spool
    ok 2 - raw spool
      ---
      duration_ms: 225.216125
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-4c7927c3bc2f.slice
# machine service listening on 127.0.0.1:35851
    # Subtest: raw spool during Stop
    ok 3 - raw spool during Stop
      ---
      duration_ms: 268.636906
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-6e78b2e65e81.slice
# machine service listening on 127.0.0.1:36047
    # Subtest: live locked revisit
    ok 4 - live locked revisit
      ---
      duration_ms: 334.998255
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-619ee9375a7e.slice
# machine service listening on 127.0.0.1:46179
    # Subtest: transfer during hook observation
    ok 5 - transfer during hook observation
      ---
      duration_ms: 351.298283
      type: 'test'
      ...
    1..5
ok 885 - Codex first verified initialize Stop binds the rollout and completes the saved receipt
  ---
  duration_ms: 1379.515602
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-de4e92da9304.slice
# machine service listening on 127.0.0.1:42719
# Subtest: targeted Kimi Stop polling reconciles the first initialize receipt under the caller lock
ok 886 - targeted Kimi Stop polling reconciles the first initialize receipt under the caller lock
  ---
  duration_ms: 293.645714
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-4ebc73493d69.slice
# machine service listening on 127.0.0.1:37459
# Subtest: enrolled follow_update on /submit enforces authority fence, normalizes receipt, and reopens after exact turn end
ok 887 - enrolled follow_update on /submit enforces authority fence, normalizes receipt, and reopens after exact turn end
  ---
  duration_ms: 571.779782
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-eed5b6389e31.slice
# machine service listening on 127.0.0.1:43053
# Subtest: enrolled follow_update rejects incompatible session and allows retry after no_effect
ok 888 - enrolled follow_update rejects incompatible session and allows retry after no_effect
  ---
  duration_ms: 235.092446
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-6ff1bffc1e07.slice
# machine service listening on 127.0.0.1:36495
# Subtest: enrolled follow update settles only its bound discarded queue before recovery stop admission
ok 889 - enrolled follow update settles only its bound discarded queue before recovery stop admission
  ---
  duration_ms: 487.795485
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-c02a3c038a7c.slice
# machine service listening on 127.0.0.1:34065
# Subtest: first scan settles a linked discard and cancels Resume chat without stopping
ok 890 - first scan settles a linked discard and cancels Resume chat without stopping
  ---
  duration_ms: 345.964256
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d3adff75c83c.slice
# machine service listening on 127.0.0.1:42267
# Subtest: initial follow update keeps malformed discard evidence uncertain until exact proof
ok 891 - initial follow update keeps malformed discard evidence uncertain until exact proof
  ---
  duration_ms: 263.46569
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-7be21ff78137.slice
# machine service listening on 127.0.0.1:34033
# machine: screen startup cleanup failed: wcscreen-7be21ff78137.slice
# machine service listening on 127.0.0.1:46219
# Subtest: Claude Send now same-run steering uses intended_turn_id across restart and avoids fake tmux acceptance
ok 892 - Claude Send now same-run steering uses intended_turn_id across restart and avoids fake tmux acceptance
  ---
  duration_ms: 799.707167
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-07e4c8aa6242.slice
# machine service listening on 127.0.0.1:33109
# machine: screen startup cleanup failed: wcscreen-07e4c8aa6242.slice
# machine service listening on 127.0.0.1:45779
# Subtest: Claude reconciles a stored queued receipt from an inline model request and settles it with the running turn
ok 893 - Claude reconciles a stored queued receipt from an inline model request and settles it with the running turn
  ---
  duration_ms: 367.55223
  type: 'test'
  ...
# Subtest: Claude separates intended_turn_id from known later receiver, refuses competing identical human entries and conflicting IDs, and distinguishes ambiguous vs positive discard
ok 894 - Claude separates intended_turn_id from known later receiver, refuses competing identical human entries and conflicting IDs, and distinguishes ambiguous vs positive discard
  ---
  duration_ms: 12.695261
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-18bf823e126e.slice
# machine service listening on 127.0.0.1:43587
# Subtest: Codex original intended active rollout with proven same-turn input retains matched provider turn and original generation
ok 895 - Codex original intended active rollout with proven same-turn input retains matched provider turn and original generation
  ---
  duration_ms: 263.559116
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-99b630587845.slice
# machine service listening on 127.0.0.1:43025
# machine: screen startup cleanup failed: wcscreen-8eba7fa2544c.slice
# machine service listening on 127.0.0.1:37237
# Subtest: Antigravity active same-turn acceptance, unread prior completion before Send now, and intermediate tool call with draft ambiguity
ok 896 - Antigravity active same-turn acceptance, unread prior completion before Send now, and intermediate tool call with draft ambiguity
  ---
  duration_ms: 340.777201
  type: 'test'
  ...
# Subtest: Antigravity does not accept a matching input with a conflicting steering target
ok 897 - Antigravity does not accept a matching input with a conflicting steering target
  ---
  duration_ms: 7.132146
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-2f9144525af0.slice
# machine service listening on 127.0.0.1:43733
# Subtest: Claude leadInputTurn compares row indices in res.rows space when metadata/assistant precede original and same-run steer follows
ok 898 - Claude leadInputTurn compares row indices in res.rows space when metadata/assistant precede original and same-run steer follows
  ---
  duration_ms: 338.865844
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-e5cfc1f34117.slice
# machine service listening on 127.0.0.1:35191
# machine: screen startup cleanup failed: wcscreen-e5cfc1f34117.slice
# machine service listening on 127.0.0.1:42579
# Subtest: Antigravity leadInputTurn requires binding/coordinates, distinguishes same-turn vs known successor vs uncorrelated USER_INPUT, and enforces pre-paste/pre-Enter guards
ok 899 - Antigravity leadInputTurn requires binding/coordinates, distinguishes same-turn vs known successor vs uncorrelated USER_INPUT, and enforces pre-paste/pre-Enter guards
  ---
  duration_ms: 357.065996
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b17df903486a.slice
# machine service listening on 127.0.0.1:46553
# machine: screen startup cleanup failed: wcscreen-37374c2fdc90.slice
# machine service listening on 127.0.0.1:36257
# Subtest: Send now refuses a picker that appears during receipt persistence with no pane input
ok 900 - Send now refuses a picker that appears during receipt persistence with no pane input
  ---
  duration_ms: 285.497142
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-8d417d735c03.slice
# machine service listening on 127.0.0.1:34417
# Subtest: Send now recaptures after the awaited turn check and never presses Enter on a picker, including the Enter-only retry
ok 901 - Send now recaptures after the awaited turn check and never presses Enter on a picker, including the Enter-only retry
  ---
  duration_ms: 199.232429
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-f1e122b40eb6.slice
# machine service listening on 127.0.0.1:34303
# Subtest: Send now failed Enter with a still-visible draft stays pending and evidence-only until positive evidence
ok 902 - Send now failed Enter with a still-visible draft stays pending and evidence-only until positive evidence
  ---
  duration_ms: 143.119634
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d5c67d4aa517.slice
# machine service listening on 127.0.0.1:46249
# machine: screen startup cleanup failed: wcscreen-c6b15c516d5a.slice
# machine service listening on 127.0.0.1:36081
# machine: screen startup cleanup failed: wcscreen-4542ecd91312.slice
# machine service listening on 127.0.0.1:37353
# machine: screen startup cleanup failed: wcscreen-d6124d8ad87f.slice
# machine service listening on 127.0.0.1:44397
# Subtest: Send now refuses a stale pane instance or generation that appears during the awaited final turn check or the Enter write-ahead
ok 903 - Send now refuses a stale pane instance or generation that appears during the awaited final turn check or the Enter write-ahead
  ---
  duration_ms: 605.999657
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-2329c31f8e5b.slice
# machine service listening on 127.0.0.1:42497
# machine: screen startup cleanup failed: wcscreen-0935a66fb20c.slice
# machine service listening on 127.0.0.1:46139
# Subtest: Send now refuses an unrecognized surface or an emptied composer that replaces the earlier valid composer across the awaited turn check
ok 904 - Send now refuses an unrecognized surface or an emptied composer that replaces the earlier valid composer across the awaited turn check
  ---
  duration_ms: 330.088628
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-8f9680ccec7a.slice
# machine service listening on 127.0.0.1:45407
# machine: screen startup cleanup failed: wcscreen-b7f81592cd18.slice
# machine service listening on 127.0.0.1:37613
# machine: screen startup cleanup failed: wcscreen-c107daedc661.slice
# machine service listening on 127.0.0.1:35695
# machine: screen startup cleanup failed: wcscreen-7d1a7e65eb35.slice
# machine service listening on 127.0.0.1:45017
# Subtest: Send now buffered retry refuses an altered draft after the awaited turn check and accepts the exact owned draft, with or without a draft digest
ok 905 - Send now buffered retry refuses an altered draft after the awaited turn check and accepts the exact owned draft, with or without a draft digest
  ---
  duration_ms: 753.283689
  type: 'test'
  ...
# Subtest: Claude binds follow-update discard evidence to the main session on first and saved scans
ok 906 - Claude binds follow-update discard evidence to the main session on first and saved scans
  ---
  duration_ms: 7.152895
  type: 'test'
  ...
# Subtest: initial and replacement permission opens persist epoch and replay across restart without ready frame
ok 907 - initial and replacement permission opens persist epoch and replay across restart without ready frame
  ---
  duration_ms: 10.204943
  type: 'test'
  ...
# Subtest: exact selected action mismatch, offscreen action, and prompt ID mismatch send zero keys
ok 908 - exact selected action mismatch, offscreen action, and prompt ID mismatch send zero keys
  ---
  duration_ms: 3.652068
  type: 'test'
  ...
# Subtest: stale displayed run on interrupt sends zero keys
ok 909 - stale displayed run on interrupt sends zero keys
  ---
  duration_ms: 0.810676
  type: 'test'
  ...
# Subtest: persistence reveals newer run or permission dialog before key and sends zero keys
ok 910 - persistence reveals newer run or permission dialog before key and sends zero keys
  ---
  duration_ms: 2.624275
  type: 'test'
  ...
# Subtest: immediate Claude recall denied from possible_enter and queued_in_provider until consumed
ok 911 - immediate Claude recall denied from possible_enter and queued_in_provider until consumed
  ---
  duration_ms: 2.280847
  type: 'test'
  ...
# Subtest: pending-only interrupt authorized while pending, denied once a run starts
ok 912 - pending-only interrupt authorized while pending, denied once a run starts
  ---
  duration_ms: 1.171067
  type: 'test'
  ...
# Subtest: Antigravity clear with verified restored draft and hidden idle footer survives crash without repeat key
ok 913 - Antigravity clear with verified restored draft and hidden idle footer survives crash without repeat key
  ---
  duration_ms: 3.341522
  type: 'test'
  ...
# Subtest: key returns after durability independent of stalled relay
ok 914 - key returns after durability independent of stalled relay
  ---
  duration_ms: 22.259815
  type: 'test'
  ...
# Subtest: guarded no-op, owned draft edit protection, and unowned draft submission guidance
ok 915 - guarded no-op, owned draft edit protection, and unowned draft submission guidance
  ---
  duration_ms: 3.473385
  type: 'test'
  ...
# Subtest: unscoped prompt notification cannot gain an epoch without positive observation, and public metadata omits prompt text
ok 916 - unscoped prompt notification cannot gain an epoch without positive observation, and public metadata omits prompt text
  ---
  duration_ms: 5.516797
  type: 'test'
  ...
# Subtest: reconcileInterruption settles on confirmed interruption or attributed successor only
ok 917 - reconcileInterruption settles on confirmed interruption or attributed successor only
  ---
  duration_ms: 3.179802
  type: 'test'
  ...
# Subtest: public metadata maps shared receipt_turn_id to interrupt.turn_id and exposes action_visible
ok 918 - public metadata maps shared receipt_turn_id to interrupt.turn_id and exposes action_visible
  ---
  duration_ms: 1.055235
  type: 'test'
  ...
# Subtest: permission action revalidates fresh pane after durable save and refuses transition during persistence
ok 919 - permission action revalidates fresh pane after durable save and refuses transition during persistence
  ---
  duration_ms: 24.594213
  type: 'test'
  ...
# Subtest: Archive refuses an already-prepared terminal permission reply
ok 920 - Archive refuses an already-prepared terminal permission reply
  ---
  duration_ms: 1.79314
  type: 'test'
  ...
# Subtest: Archive refuses an already-prepared terminal interrupt
ok 921 - Archive refuses an already-prepared terminal interrupt
  ---
  duration_ms: 0.652442
  type: 'test'
  ...
# Subtest: compaction allows positively matched permission response while keeping unrelated keys blocked
ok 922 - compaction allows positively matched permission response while keeping unrelated keys blocked
  ---
  duration_ms: 5.171364
  type: 'test'
  ...
# Subtest: runtime interrupt rejects unknown focus, ignores stale run fallback, prevents repeat key after crash, and captures latest pane after provider check
ok 923 - runtime interrupt rejects unknown focus, ignores stale run fallback, prevents repeat key after crash, and captures latest pane after provider check
  ---
  duration_ms: 2.603917
  type: 'test'
  ...
# Subtest: owned draft fails closed for Space, paste/control variants, and multi-char aliases; prompt actions require scope
ok 924 - owned draft fails closed for Space, paste/control variants, and multi-char aliases; prompt actions require scope
  ---
  duration_ms: 26.443042
  type: 'test'
  ...
# Subtest: provider action-aware key validation and two epochs on same turn implicit clear
ok 925 - provider action-aware key validation and two epochs on same turn implicit clear
  ---
  duration_ms: 7.737737
  type: 'test'
  ...
# Subtest: spool handoff ignores post-spool failure only when spool carries matching delivery_id, enrollment_id, and epoch
ok 926 - spool handoff ignores post-spool failure only when spool carries matching delivery_id, enrollment_id, and epoch
  ---
  duration_ms: 2.1261
  type: 'test'
  ...
# Subtest: connector promptEvidence permits guarded key, retained draft survives restart visibility, and locked methods never re-enter held locks
ok 927 - connector promptEvidence permits guarded key, retained draft survives restart visibility, and locked methods never re-enter held locks
  ---
  duration_ms: 2.317797
  type: 'test'
  ...
# Subtest: the model picker is a scoped Back action that never reaches the hub permission-card path
ok 928 - the model picker is a scoped Back action that never reaches the hub permission-card path
  ---
  duration_ms: 7.343351
  type: 'test'
  ...
# Subtest: Back refuses stale, mismatched, offscreen, unscoped, other-generation, Archive and non-Escape input with zero keys
ok 929 - Back refuses stale, mismatched, offscreen, unscoped, other-generation, Archive and non-Escape input with zero keys
  ---
  duration_ms: 10.138536
  type: 'test'
  ...
# Subtest: a partly drawn picker blocks automated input and offers no key
ok 930 - a partly drawn picker blocks automated input and offers no key
  ---
  duration_ms: 5.536063
  type: 'test'
  ...
# Subtest: both lead input gates report the picker as blocked, with no composer, and a ready composer still passes
ok 931 - both lead input gates report the picker as blocked, with no composer, and a ready composer still passes
  ---
  duration_ms: 2.099088
  type: 'test'
  ...
# Subtest: an actual Codex permission prompt keeps its card, epoch and key behaviour
ok 932 - an actual Codex permission prompt keeps its card, epoch and key behaviour
  ---
  duration_ms: 7.012276
  type: 'test'
  ...
# Subtest: a partly drawn picker takes no unscoped key of any kind and offers no scoped one
ok 933 - a partly drawn picker takes no unscoped key of any kind and offers no scoped one
  ---
  duration_ms: 5.076051
  type: 'test'
  ...
# Subtest: wrapped footer: Back is the row that exposes "esc back", and an unprovable row authorizes nothing
ok 934 - wrapped footer: Back is the row that exposes "esc back", and an unprovable row authorizes nothing
  ---
  duration_ms: 2.772019
  type: 'test'
  ...
# Subtest: a picker that changes while the final observation is being saved gets no key
ok 935 - a picker that changes while the final observation is being saved gets no key
  ---
  duration_ms: 6.243301
  type: 'test'
  ...
# Subtest: a picker that replaces a tracked permission prompt leaves its card to the ordinary clear, with no picker events
ok 936 - a picker that replaces a tracked permission prompt leaves its card to the ordinary clear, with no picker events
  ---
  duration_ms: 2.092956
  type: 'test'
  ...
# Subtest: a permission prompt covered by a picker settles through the matched clear, and returns without a second card
ok 937 - a permission prompt covered by a picker settles through the matched clear, and returns without a second card
  ---
  duration_ms: 1.931496
  type: 'test'
  ...
# Subtest: a different permission prompt replacing a picker supersedes the prompt the picker covered
ok 938 - a different permission prompt replacing a picker supersedes the prompt the picker covered
  ---
  duration_ms: 1.226814
  type: 'test'
  ...
# Subtest: a real permission prompt after a picker with nothing before it is an ordinary card with no superseded id
ok 939 - a real permission prompt after a picker with nothing before it is an ordinary card with no superseded id
  ---
  duration_ms: 1.703278
  type: 'test'
  ...
# Subtest: manual typing route fences ownership, transports literal batches, and preserves takeover across restart
ok 940 - manual typing route fences ownership, transports literal batches, and preserves takeover across restart
  ---
  duration_ms: 294.972636
  type: 'test'
  ...
# Subtest: manual batch refuses invalid input and rechecks lifecycle before every write
ok 941 - manual batch refuses invalid input and rechecks lifecycle before every write
  ---
  duration_ms: 1.301007
  type: 'test'
  ...
# Subtest: real isolated tmux preserves literal bytes and keeps a split batch on its original pane
ok 942 - real isolated tmux preserves literal bytes and keeps a split batch on its original pane
  ---
  duration_ms: 369.01741
  type: 'test'
  ...
# Subtest: manual scoped action rechecks its ownership fence immediately before the key
ok 943 - manual scoped action rechecks its ownership fence immediately before the key
  ---
  duration_ms: 2.372553
  type: 'test'
  ...
# Subtest: same ID replay survives restart and ack retires identities
ok 944 - same ID replay survives restart and ack retires identities
  ---
  duration_ms: 176.619876
  type: 'test'
  ...
# Subtest: clock counts only consecutive fresh non-working samples and scans before expiry
ok 945 - clock counts only consecutive fresh non-working samples and scans before expiry
  ---
  duration_ms: 162.850464
  type: 'test'
  ...
# Subtest: expiry, stable verdict recovery and prior proof beat unsafe boundary
ok 946 - expiry, stable verdict recovery and prior proof beat unsafe boundary
  ---
  duration_ms: 171.881314
  type: 'test'
  ...
# Subtest: unsafe screens, exact drafts, collapsed paste and ambiguous Enter are fenced
ok 947 - unsafe screens, exact drafts, collapsed paste and ambiguous Enter are fenced
  ---
  duration_ms: 1160.914163
  type: 'test'
  ...
# Subtest: unavailable, provider queue, stop and unverified never permit unsafe retry
ok 948 - unavailable, provider queue, stop and unverified never permit unsafe retry
  ---
  duration_ms: 3317.841928
  type: 'test'
  ...
# Subtest: a blocked Codex draft keeps the screen and transcript guards on retry and after stop
ok 949 - a blocked Codex draft keeps the screen and transcript guards on retry and after stop
  ---
  duration_ms: 18.233889
  type: 'test'
  ...
# Subtest: crash around intent is reconciled without repeating keys
ok 950 - crash around intent is reconciled without repeating keys
  ---
  duration_ms: 2.7722
  type: 'test'
  ...
# Subtest: refused IDs persist and post-intent guard never sends Enter
ok 951 - refused IDs persist and post-intent guard never sends Enter
  ---
  duration_ms: 3.644333
  type: 'test'
  ...
# Subtest: evidence binds absent transcript and saved positive proof wins later unavailable scan
ok 952 - evidence binds absent transcript and saved positive proof wins later unavailable scan
  ---
  duration_ms: 160.52972
  type: 'test'
  ...
# Subtest: the original connector scope is retained for evidence after pane replacement
ok 953 - the original connector scope is retained for evidence after pane replacement
  ---
  duration_ms: 154.832918
  type: 'test'
  ...
# Subtest: S3: manual Enter after foreign_text settles started once with zero retry keys
ok 954 - S3: manual Enter after foreign_text settles started once with zero retry keys
  ---
  duration_ms: 4.229075
  type: 'test'
  ...
# Subtest: S3: manual Enter after not_ready with no_keys false settles started once with zero retry keys
ok 955 - S3: manual Enter after not_ready with no_keys false settles started once with zero retry keys
  ---
  duration_ms: 5.321591
  type: 'test'
  ...
# Subtest: S3: manual Enter after interrupted_before_enter across recover() and paste_uncertain settles started once
ok 956 - S3: manual Enter after interrupted_before_enter across recover() and paste_uncertain settles started once
  ---
  duration_ms: 3.752841
  type: 'test'
  ...
# Subtest: S3: authorized user retry scans previous possible pastes and settles once with zero retry keys
ok 957 - S3: authorized user retry scans previous possible pastes and settles once with zero retry keys
  ---
  duration_ms: 2.52733
  type: 'test'
  ...
# Subtest: S3: untouched attempt (no_keys true) never acquires proof through pre-Enter recovery
ok 958 - S3: untouched attempt (no_keys true) never acquires proof through pre-Enter recovery
  ---
  duration_ms: 1.737905
  type: 'test'
  ...
# Subtest: S3: replaced pane does not acquire pre-Enter proof from old pane or settle another queue entry
ok 959 - S3: replaced pane does not acquire pre-Enter proof from old pane or settle another queue entry
  ---
  duration_ms: 159.667615
  type: 'test'
  ...
# Subtest: S3: unavailable transcript or missing boundary on recoverable pre-Enter attempt withholds retry
ok 960 - S3: unavailable transcript or missing boundary on recoverable pre-Enter attempt withholds retry
  ---
  duration_ms: 3011.844238
  type: 'test'
  ...
# Subtest: S3: provider_queued on previous potentially pasted attempt retains message and withholds retry
ok 961 - S3: provider_queued on previous potentially pasted attempt retains message and withholds retry
  ---
  duration_ms: 6.467721
  type: 'test'
  ...
# Subtest: S3: complete bound scan with no_match permits authorized retry within composer checks
ok 962 - S3: complete bound scan with no_match permits authorized retry within composer checks
  ---
  duration_ms: 178.439686
  type: 'test'
  ...
# Subtest: S3: non-opt-in connector (canRecoverDraft false) does not acquire pre-Enter proof
ok 963 - S3: non-opt-in connector (canRecoverDraft false) does not acquire pre-Enter proof
  ---
  duration_ms: 170.628498
  type: 'test'
  ...
# Subtest: S3 regression 1: replacement pane with inaccessible possible paste withholds retry
ok 964 - S3 regression 1: replacement pane with inaccessible possible paste withholds retry
  ---
  duration_ms: 4.278369
  type: 'test'
  ...
# Subtest: S3 regression 2: untouched original attempt permits retry on replacement pane
ok 965 - S3 regression 2: untouched original attempt permits retry on replacement pane
  ---
  duration_ms: 162.897653
  type: 'test'
  ...
# Subtest: S3 regression 3: non-opt-in connector permits retry after possible paste
ok 966 - S3 regression 3: non-opt-in connector permits retry after possible paste
  ---
  duration_ms: 170.722016
  type: 'test'
  ...
# Subtest: codex: complete bounded evidence survives pane replacement and rejects damage
ok 967 - codex: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 15.830246
  type: 'test'
  ...
# Subtest: agy: complete bounded evidence survives pane replacement and rejects damage
ok 968 - agy: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 3.899142
  type: 'test'
  ...
# Subtest: kimi: complete bounded evidence survives pane replacement and rejects damage
ok 969 - kimi: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 8.28008
  type: 'test'
  ...
# Subtest: claude: complete bounded evidence survives pane replacement and rejects damage
ok 970 - claude: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 3.867992
  type: 'test'
  ...
# Subtest: Claude: exact queue admission, consumption and tab mismatch
ok 971 - Claude: exact queue admission, consumption and tab mismatch
  ---
  duration_ms: 3.139324
  type: 'test'
  ...
# Subtest: Claude: validated absence binds a later transcript
ok 972 - Claude: validated absence binds a later transcript
  ---
  duration_ms: 11.594247
  type: 'test'
  ...
# Subtest: watch contract excludes Pi and rejects invalid UTF-8 and replacement
ok 973 - watch contract excludes Pi and rejects invalid UTF-8 and replacement
  ---
  duration_ms: 1.097476
  type: 'test'
  ...
# Subtest: S3 regression 4: service withholds replacement retry after old-pane manual start
ok 974 - S3 regression 4: service withholds replacement retry after old-pane manual start
  ---
  duration_ms: 116.784929
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-5cf8b2eeed72.slice
# machine service listening on 127.0.0.1:40329
# Subtest: 1. Multiline + soft-wrapped payload whose box text matches neither draft nor wrappedPaste -> Enter sent, started
ok 975 - 1. Multiline + soft-wrapped payload whose box text matches neither draft nor wrappedPaste -> Enter sent, started
  ---
  duration_ms: 456.812239
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-c88293f496d1.slice
# machine service listening on 127.0.0.1:38511
# Subtest: 2. Truncated ellipsis box -> Enter sent
ok 976 - 2. Truncated ellipsis box -> Enter sent
  ---
  duration_ms: 258.029694
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-5a1d59389818.slice
# machine service listening on 127.0.0.1:43311
# Subtest: 3. Slow echo (400 ms) -> Enter sent after landed; never echoes -> paste_unconfirmed, no Enter, no_keys false, action paste
ok 977 - 3. Slow echo (400 ms) -> Enter sent after landed; never echoes -> paste_unconfirmed, no Enter, no_keys false, action paste
  ---
  duration_ms: 2244.661259
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-cfdc4f171f14.slice
# machine service listening on 127.0.0.1:41071
# Subtest: 4. Busy screen before paste -> not_ready, no keys, then a fresh attempt pastes
ok 978 - 4. Busy screen before paste -> not_ready, no keys, then a fresh attempt pastes
  ---
  duration_ms: 239.09548
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-5d32df36db40.slice
# machine service listening on 127.0.0.1:36833
# Subtest: 5. Typing stamp changed between paste and Enter -> typed, no Enter
ok 979 - 5. Typing stamp changed between paste and Enter -> typed, no Enter
  ---
  duration_ms: 85.301094
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-264b6d0dd90f.slice
# machine service listening on 127.0.0.1:44721
# Subtest: 6. Client activity increased after paste with matching text -> Enter
ok 980 - 6. Client activity increased after paste with matching text -> Enter
  ---
  duration_ms: 256.952886
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-80e15d663489.slice
# machine service listening on 127.0.0.1:33975
# Subtest: 7. Different rendering after paste with intact continuity -> Enter
ok 981 - 7. Different rendering after paste with intact continuity -> Enter
  ---
  duration_ms: 314.178105
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-c5011ac71402.slice
# machine service listening on 127.0.0.1:36251
# Subtest: 8. Automatic attempt with box holding paste and continuity -> Enter-only (action enter_only); allow.enter_only false -> budget_exhausted
ok 982 - 8. Automatic attempt with box holding paste and continuity -> Enter-only (action enter_only); allow.enter_only false -> budget_exhausted
  ---
  duration_ms: 517.030887
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-762b340d5247.slice
# machine service listening on 127.0.0.1:45935
# Subtest: 9. Automatic attempt with box empty and no start -> re-paste (action paste); allow.paste false -> budget_exhausted
ok 983 - 9. Automatic attempt with box empty and no start -> re-paste (action paste); allow.paste false -> budget_exhausted
  ---
  duration_ms: 457.493833
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-3d2ee24269de.slice
# machine service listening on 127.0.0.1:44045
# Subtest: 10. Automatic attempt after client activity with different text -> foreign_text, no keys
ok 984 - 10. Automatic attempt after client activity with different text -> foreign_text, no keys
  ---
  duration_ms: 322.105737
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-214240eb2066.slice
# machine service listening on 127.0.0.1:39485
# Subtest: Client activity permits only the same recorded paste chip
ok 985 - Client activity permits only the same recorded paste chip
  ---
  duration_ms: 259.900671
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b857389d21db.slice
# machine service listening on 127.0.0.1:38741
# machine: screen startup cleanup failed: wcscreen-02e1d4b67e2b.slice
# machine service listening on 127.0.0.1:34703
# machine: screen startup cleanup failed: wcscreen-9c4e85cce3ab.slice
# machine service listening on 127.0.0.1:42691
# Subtest: Authored ellipsis and paste chip strings submit after client activity
ok 986 - Authored ellipsis and paste chip strings submit after client activity
  ---
  duration_ms: 1105.419911
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-341a5528b843.slice
# machine service listening on 127.0.0.1:35665
# Subtest: 11. Takeover lease live at Enter -> held_takeover; later scan finds start -> started; lease gone with no start -> takeover_ended
ok 987 - 11. Takeover lease live at Enter -> held_takeover; later scan finds start -> started; lease gone with no start -> takeover_ended
  ---
  duration_ms: 313.804687
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-0c42c5436969.slice
# machine service listening on 127.0.0.1:36993
# Subtest: 12. recover() on pasted-not-entered attempt: continuity holds -> paste_pending; pane changed -> interrupted_before_enter
ok 988 - 12. recover() on pasted-not-entered attempt: continuity holds -> paste_pending; pane changed -> interrupted_before_enter
  ---
  duration_ms: 278.706327
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-6fdc9509ab48.slice
# machine service listening on 127.0.0.1:43425
# Subtest: 14. Replay of an attempt with a different allow -> identity conflict
ok 989 - 14. Replay of an attempt with a different allow -> identity conflict
  ---
  duration_ms: 459.362496
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-ed7fa5b79192.slice
# machine service listening on 127.0.0.1:46159
# Subtest: 15. Paste lands after land timeout -> paste_unconfirmed; next automatic attempt -> enter_only continuation
ok 990 - 15. Paste lands after land timeout -> paste_unconfirmed; next automatic attempt -> enter_only continuation
  ---
  duration_ms: 511.663947
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a7469cbd582e.slice
# machine service listening on 127.0.0.1:43371
# Subtest: 16. Retry mid-submit typing_paused error -> held_takeover (never screen_unavailable); later scan finds start or takeover_ended
ok 991 - 16. Retry mid-submit typing_paused error -> held_takeover (never screen_unavailable); later scan finds start or takeover_ended
  ---
  duration_ms: 1005.079794
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-1d42f482cd2a.slice
# machine service listening on 127.0.0.1:41029
# Subtest: 17. Idle non-empty user draft before paste returns draft_not_empty (no_keys), while busy pane returns not_ready
ok 992 - 17. Idle non-empty user draft before paste returns draft_not_empty (no_keys), while busy pane returns not_ready
  ---
  duration_ms: 186.876805
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-8f85d1913442.slice
# machine service listening on 127.0.0.1:45461
# Subtest: Codex reconciles a completed turn from saved draft mismatches without sending keys
ok 993 - Codex reconciles a completed turn from saved draft mismatches without sending keys
  ---
  duration_ms: 165.661388
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-57d3889ad549.slice
# machine service listening on 127.0.0.1:43469
# Subtest: Codex retries a retained matching draft above the status line without pasting again
ok 994 - Codex retries a retained matching draft above the status line without pasting again
  ---
  duration_ms: 101.987454
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-7c94e06a0a0f.slice
# machine service listening on 127.0.0.1:45019
# Subtest: Codex sends the owned draft once with an unknown footer row still visible
ok 995 - Codex sends the owned draft once with an unknown footer row still visible
  ---
  duration_ms: 242.327793
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-43c66e421acc.slice
# machine service listening on 127.0.0.1:45719
# Subtest: Codex submits a freshly pasted designer message wrapped above a warning
ok 996 - Codex submits a freshly pasted designer message wrapped above a warning
  ---
  duration_ms: 584.081173
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-fc6795f564ec.slice
# machine service listening on 127.0.0.1:44517
# Subtest: authenticated watch opens matching evidence, survives transport receipts and retires idempotently
ok 997 - authenticated watch opens matching evidence, survives transport receipts and retires idempotently
  ---
  duration_ms: 268.746457
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-30e4dd89342c.slice
# machine service listening on 127.0.0.1:46183
# Subtest: stopped instance lookup is read-only and a successor generation receives no keys
ok 998 - stopped instance lookup is read-only and a successor generation receives no keys
  ---
  duration_ms: 263.451987
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-616ee76dc717.slice
# machine service listening on 127.0.0.1:34221
# Subtest: manual typing pauses watched writes and a takeover requires a user retry
ok 999 - manual typing pauses watched writes and a takeover requires a user retry
  ---
  duration_ms: 420.23622
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-194de8e8b850.slice
# machine service listening on 127.0.0.1:38509
# Subtest: a pending legacy write keeps its ID and pauses new watched keys
ok 1000 - a pending legacy write keeps its ID and pauses new watched keys
  ---
  duration_ms: 249.604966
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-18729a2db0f5.slice
# machine service listening on 127.0.0.1:42717
# Subtest: Codex submits fresh paste with prompt wording inside focused composer and refuses genuine or post-paste prompts
ok 1001 - Codex submits fresh paste with prompt wording inside focused composer and refuses genuine or post-paste prompts
  ---
  duration_ms: 677.385001
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-1523af89a07d.slice
# machine service listening on 127.0.0.1:46351
# Subtest: Check Once Built \#1: Codex retained draft with box-drawing divider and suffix permits Enter with intact continuity
ok 1002 - Check Once Built \#1: Codex retained draft with box-drawing divider and suffix permits Enter with intact continuity
  ---
  duration_ms: 1453.732319
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-f423b17837ac.slice
# machine service listening on 127.0.0.1:40397
# Subtest: T7 case 1: retained divider and footer-like sentence remain draft with and without status
ok 1003 - T7 case 1: retained divider and footer-like sentence remain draft with and without status
  ---
  duration_ms: 839.806518
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-8a184f8f78ff.slice
# machine service listening on 127.0.0.1:40881
# Subtest: T7 case 2: retained warning above model status remains draft
ok 1004 - T7 case 2: retained warning above model status remains draft
  ---
  duration_ms: 716.353263
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-5e2dc29ad6e4.slice
# machine service listening on 127.0.0.1:44437
# Subtest: T7 case 3: retained context row above model status remains draft
ok 1005 - T7 case 3: retained context row above model status remains draft
  ---
  duration_ms: 617.666414
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-71aa7d09d571.slice
# machine service listening on 127.0.0.1:42339
# Subtest: T7 case 4: retained bare divider without model status remains draft
ok 1006 - T7 case 4: retained bare divider without model status remains draft
  ---
  duration_ms: 766.819179
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-44622c86b80d.slice
# machine service listening on 127.0.0.1:35339
# Subtest: Codex retained draft keeps an indented prompt glyph after a divider
ok 1007 - Codex retained draft keeps an indented prompt glyph after a divider
  ---
  duration_ms: 746.970261
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-5a0d5635187b.slice
# machine service listening on 127.0.0.1:46157
# Subtest: Codex does not paste over a blank first composer row with text below it
ok 1008 - Codex does not paste over a blank first composer row with text below it
  ---
  duration_ms: 342.898182
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a04a81eef122.slice
# machine service listening on 127.0.0.1:41791
# machine: screen startup cleanup failed: wcscreen-cdcd4685fe2d.slice
# machine service listening on 127.0.0.1:40927
# Subtest: Claude checks transcript proof after a paste with different rendering
ok 1009 - Claude checks transcript proof after a paste with different rendering
  ---
  duration_ms: 706.883248
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-843d323ebfa4.slice
# machine service listening on 127.0.0.1:46867
# Subtest: Codex permits Enter for owned drafts and refuses prompts and pane changes
ok 1010 - Codex permits Enter for owned drafts and refuses prompts and pane changes
  ---
  duration_ms: 1093.673841
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-168092fa7f1a.slice
# machine service listening on 127.0.0.1:34809
# machine: screen startup cleanup failed: wcscreen-d9a487fa1261.slice
# machine service listening on 127.0.0.1:46675
# machine: screen startup cleanup failed: wcscreen-6b8924ed37e5.slice
# machine service listening on 127.0.0.1:33287
# machine: screen startup cleanup failed: wcscreen-c56f111d4336.slice
# machine service listening on 127.0.0.1:39721
# machine: screen startup cleanup failed: wcscreen-f675bbaa28e0.slice
# machine service listening on 127.0.0.1:38981
# machine: screen startup cleanup failed: wcscreen-8c4cbdef7895.slice
# machine service listening on 127.0.0.1:42515
# machine: screen startup cleanup failed: wcscreen-e1de5e2a8217.slice
# machine service listening on 127.0.0.1:41457
# machine: screen startup cleanup failed: wcscreen-1c9d83814401.slice
# machine service listening on 127.0.0.1:38919
# machine: screen startup cleanup failed: wcscreen-a58a46351125.slice
# machine service listening on 127.0.0.1:37095
# machine: screen startup cleanup failed: wcscreen-41dbd492f3a8.slice
# machine service listening on 127.0.0.1:45181
# machine: screen startup cleanup failed: wcscreen-c34a8ea5a976.slice
# machine service listening on 127.0.0.1:33501
# machine: screen startup cleanup failed: wcscreen-e2077e5f193d.slice
# machine service listening on 127.0.0.1:39287
# machine: screen startup cleanup failed: wcscreen-f2c4e115855d.slice
# machine service listening on 127.0.0.1:42023
# machine: screen startup cleanup failed: wcscreen-36ff97bb8f9e.slice
# machine service listening on 127.0.0.1:34413
# machine: screen startup cleanup failed: wcscreen-6c64980c3d7b.slice
# machine service listening on 127.0.0.1:43659
# machine: screen startup cleanup failed: wcscreen-27fab529c9c5.slice
# machine service listening on 127.0.0.1:37783
# machine: screen startup cleanup failed: wcscreen-f20cd9580631.slice
# machine service listening on 127.0.0.1:37627
# machine: screen startup cleanup failed: wcscreen-e96c729236ee.slice
# machine service listening on 127.0.0.1:36709
# machine: screen startup cleanup failed: wcscreen-35dcd799bba5.slice
# machine service listening on 127.0.0.1:46639
# machine: screen startup cleanup failed: wcscreen-5d96d8c690bf.slice
# machine service listening on 127.0.0.1:39695
# Subtest: S1 watched-route provider matrix covers Codex, Claude, Agy, and Kimi layouts and transcript proof
ok 1011 - S1 watched-route provider matrix covers Codex, Claude, Agy, and Kimi layouts and transcript proof
  ---
  duration_ms: 5185.250016
  type: 'test'
  ...
# Subtest: Owned draft gets one Enter and one delivery with unreadable evidence or a missing boundary
ok 1012 - Owned draft gets one Enter and one delivery with unreadable evidence or a missing boundary
  ---
  duration_ms: 3.097904
  type: 'test'
  ...
# Subtest: No boundary leaves an unreadable or overlaid composer watching until it is known empty
ok 1013 - No boundary leaves an unreadable or overlaid composer watching until it is known empty
  ---
  duration_ms: 7.445757
  type: 'test'
  ...
# Subtest: Unreadable evidence with an empty box blocks re-paste and expires only after the watch window
ok 1014 - Unreadable evidence with an empty box blocks re-paste and expires only after the watch window
  ---
  duration_ms: 1.646539
  type: 'test'
  ...
# Subtest: A proven start wins over an apparently retained owned draft
ok 1015 - A proven start wins over an apparently retained owned draft
  ---
  duration_ms: 1.126552
  type: 'test'
  ...
# Subtest: paste refusal reports custody on the reply, verdict and recovery
ok 1016 - paste refusal reports custody on the reply, verdict and recovery
  ---
  duration_ms: 1.697327
  type: 'test'
  ...
# Subtest: Recovery locates the paste after interruption before the landed observation
ok 1017 - Recovery locates the paste after interruption before the landed observation
  ---
  duration_ms: 4.236309
  type: 'test'
  ...
# Subtest: A typing lease acquired after client activity holds Enter until release
ok 1018 - A typing lease acquired after client activity holds Enter until release
  ---
  duration_ms: 1.859097
  type: 'test'
  ...
# Subtest: After Enter a delayed redraw clears at 450 ms without a second Enter
ok 1019 - After Enter a delayed redraw clears at 450 ms without a second Enter
  ---
  duration_ms: 3.697195
  type: 'test'
  ...
# Subtest: ignored Enter is pending immediately, while a working agent suppresses it
ok 1020 - ignored Enter is pending immediately, while a working agent suppresses it
  ---
  duration_ms: 3.629464
  type: 'test'
  ...
# Subtest: boundary retries use a transiently available boundary
ok 1021 - boundary retries use a transiently available boundary
  ---
  duration_ms: 4.686953
  type: 'test'
  ...
# Subtest: multi-repo validation, scan and changed-repo HTTP routes
ok 1022 - multi-repo validation, scan and changed-repo HTTP routes
  ---
  duration_ms: 1533.414258
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=314 outcome=failure
# Subtest: workspace starts, rollback, adoption, git boundary, replacement and cleanup
ok 1023 - workspace starts, rollback, adoption, git boundary, replacement and cleanup
  ---
  duration_ms: 1704.158553
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=106 outcome=failure
# Subtest: adoption fills a missing member and retry keeps an existing branch
ok 1024 - adoption fills a missing member and retry keeps an existing branch
  ---
  duration_ms: 453.597089
  type: 'test'
  ...
# Subtest: worker cleanup resumes after a dirty member prevents removal
ok 1025 - worker cleanup resumes after a dirty member prevents removal
  ---
  duration_ms: 566.868903
  type: 'test'
  ...
# Subtest: archive commits changed repos and retains a rebase for a later retry
ok 1026 - archive commits changed repos and retains a rebase for a later retry
  ---
  duration_ms: 531.542766
  type: 'test'
  ...
# Subtest: confirmed archive handles each member checkout on its own
ok 1027 - confirmed archive handles each member checkout on its own
  ---
  duration_ms: 689.964519
  type: 'test'
  ...
# Subtest: single-repo git refuses a repo selector
ok 1028 - single-repo git refuses a repo selector
  ---
  duration_ms: 217.170563
  type: 'test'
  ...
# Subtest: default aliases are sanitized and deduplicated, and paths must be valid
ok 1029 - default aliases are sanitized and deduplicated, and paths must be valid
  ---
  duration_ms: 239.620512
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: failed and cancelled starts clean worktrees and fatal verifier stop removes each member
ok 1030 - failed and cancelled starts clean worktrees and fatal verifier stop removes each member
  ---
  duration_ms: 505.567041
  type: 'test'
  ...
# Subtest: file and image copies accept both recorded member worktrees
ok 1031 - file and image copies accept both recorded member worktrees
  ---
  duration_ms: 382.700325
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=183 outcome=terminal-refusal
# Subtest: tmux launch failure rolls back every newly created checkout
ok 1032 - tmux launch failure rolls back every newly created checkout
  ---
  duration_ms: 562.184051
  type: 'test'
  ...
# Subtest: live account switch rebuilds a missing member checkout
ok 1033 - live account switch rebuilds a missing member checkout
  ---
  duration_ms: 535.483315
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=147 outcome=terminal-refusal
# Subtest: second-repository fetch failure rolls back the first repository
ok 1034 - second-repository fetch failure rolls back the first repository
  ---
  duration_ms: 418.128687
  type: 'test'
  ...
# Subtest: per-repo git commits only in the selected member
ok 1035 - per-repo git commits only in the selected member
  ---
  duration_ms: 425.935936
  type: 'test'
  ...
# Subtest: archive keeps a worktree whose WIP commit fails
ok 1036 - archive keeps a worktree whose WIP commit fails
  ---
  duration_ms: 342.987068
  type: 'test'
  ...
# Subtest: project lead clones reconcile additions, removals and repointed aliases
ok 1037 - project lead clones reconcile additions, removals and repointed aliases
  ---
  duration_ms: 534.494896
  type: 'test'
  ...
# Subtest: multi-repo agent refuses Windows bridge and routes tool discovery to primary
ok 1038 - multi-repo agent refuses Windows bridge and routes tool discovery to primary
  ---
  duration_ms: 208.78995
  type: 'test'
  ...
# Subtest: multi-repo connectors use filtered primary MCP servers with primary cwd
ok 1039 - multi-repo connectors use filtered primary MCP servers with primary cwd
  ---
  duration_ms: 2.774213
  type: 'test'
  ...
# Subtest: launch loads primary tools and reports secondary and Windows tools
ok 1040 - launch loads primary tools and reports secondary and Windows tools
  ---
  duration_ms: 205.330342
  type: 'test'
  ...
# Subtest: thread branch rename handles multi-repo retries (12, 13, 14, 15)
ok 1041 - thread branch rename handles multi-repo retries (12, 13, 14, 15)
  ---
  duration_ms: 866.659155
  type: 'test'
  ...
# Subtest: multi-repo starts use named base and ID-only fallback
ok 1042 - multi-repo starts use named base and ID-only fallback
  ---
  duration_ms: 567.717625
  type: 'test'
  ...
# Subtest: members start from their own base and the records keep it
ok 1043 - members start from their own base and the records keep it
  ---
  duration_ms: 395.176461
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=83 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=17 outcome=terminal-refusal
# Subtest: a missing base fails the start by name and leaves nothing behind
ok 1044 - a missing base fails the start by name and leaves nothing behind
  ---
  duration_ms: 244.874431
  type: 'test'
  ...
# Subtest: git pr aims at the base, refuses another, and fetch reports a missing base
ok 1045 - git pr aims at the base, refuses another, and fetch reports a missing base
  ---
  duration_ms: 586.199508
  type: 'test'
  ...
# Subtest: a lead start with no base is cut from the default the remote has now
ok 1046 - a lead start with no base is cut from the default the remote has now
  ---
  duration_ms: 232.89307
  type: 'test'
  ...
# Subtest: each member of a multi-repo lead start follows its own remote default
ok 1047 - each member of a multi-repo lead start follows its own remote default
  ---
  duration_ms: 330.593374
  type: 'test'
  ...
# wc-000000000001-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000001-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000001-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000001-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: native replacements take checkout ownership and merge and remove it in every build mode
    # Subtest: single unbound
    ok 1 - single unbound
      ---
      duration_ms: 236.745502
      type: 'test'
      ...
# wc-000000000002-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000002-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000002-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000002-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: single standalone
    ok 2 - single standalone
      ---
      duration_ms: 291.324822
      type: 'test'
      ...
# wc-000000000003-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000003-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000003-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000003-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: single comparison
    ok 3 - single comparison
      ---
      duration_ms: 260.123702
      type: 'test'
      ...
# wc-000000000004-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000004-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000004-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000004-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: group unbound
    ok 4 - group unbound
      ---
      duration_ms: 528.929482
      type: 'test'
      ...
# wc-000000000005-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000005-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000005-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000005-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: group standalone
    ok 5 - group standalone
      ---
      duration_ms: 473.401081
      type: 'test'
      ...
# wc-000000000006-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000006-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000006-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000006-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: group comparison
    ok 6 - group comparison
      ---
      duration_ms: 581.070111
      type: 'test'
      ...
    1..6
ok 1048 - native replacements take checkout ownership and merge and remove it in every build mode
  ---
  duration_ms: 2502.277754
  type: 'test'
  ...
# wc-00000000000a-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000000a-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000000a-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=2 outcome=terminal-refusal
# Subtest: native replacement refuses unowned or changed checkouts before provisioning
    # Subtest: live worker
    ok 1 - live worker
      ---
      duration_ms: 5.925651
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
    # Subtest: different branch
    ok 2 - different branch
      ---
      duration_ms: 5.502278
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=2 outcome=terminal-refusal
    # Subtest: different thread
    ok 3 - different thread
      ---
      duration_ms: 5.225527
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
    # Subtest: worktree marked removed
    ok 4 - worktree marked removed
      ---
      duration_ms: 4.28926
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
    # Subtest: never recorded
    ok 5 - never recorded
      ---
      duration_ms: 4.010726
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
    # Subtest: verifier record on the same checkout
    ok 6 - verifier record on the same checkout
      ---
      duration_ms: 4.696121
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
    # Subtest: different saved group
    ok 7 - different saved group
      ---
      duration_ms: 4.589416
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=2 outcome=terminal-refusal
    # Subtest: different saved member path
    ok 8 - different saved member path
      ---
      duration_ms: 7.573032
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=32 outcome=terminal-refusal
    # Subtest: missing member is never recreated
    ok 9 - missing member is never recreated
      ---
      duration_ms: 43.465855
      type: 'test'
      ...
    1..9
ok 1049 - native replacement refuses unowned or changed checkouts before provisioning
  ---
  duration_ms: 701.643234
  type: 'test'
  ...
# wc-000000000015-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000015-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000015-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000015-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=53 outcome=failure
# Subtest: native role receipt recovery transfers checkout ownership after a restart
    # Subtest: unbound
    ok 1 - unbound
      ---
      duration_ms: 216.25888
      type: 'test'
      ...
# wc-000000000016-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000016-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000016-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000016-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=replacement elapsed_ms=132 outcome=failure
    # Subtest: comparison
    ok 2 - comparison
      ---
      duration_ms: 584.279809
      type: 'test'
      ...
    1..2
ok 1050 - native role receipt recovery transfers checkout ownership after a restart
  ---
  duration_ms: 963.837937
  type: 'test'
  ...
# wc-00000000001e-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000001e-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000001e-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000001e-replacement: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=replacement elapsed_ms=102 outcome=failure
# Subtest: a refused native role receipt leaves ownership with the stopped worker
ok 1051 - a refused native role receipt leaves ownership with the stopped worker
  ---
  duration_ms: 591.996475
  type: 'test'
  ...
# Subtest: terminal replacements keep checkout ownership with the original in one repo and transfer it in a group
    # Subtest: single
    ok 1 - single
      ---
      duration_ms: 97.508625
      type: 'test'
      ...
    # Subtest: group
    ok 2 - group
      ---
      duration_ms: 249.725747
      type: 'test'
      ...
    1..2
ok 1052 - terminal replacements keep checkout ownership with the original in one repo and transfer it in a group
  ---
  duration_ms: 485.738211
  type: 'test'
  ...
# Subtest: a native worker without a command grant can still use an existing single checkout
ok 1053 - a native worker without a command grant can still use an existing single checkout
  ---
  duration_ms: 274.980638
  type: 'test'
  ...
# wc-group-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-group-same: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-group-new-base: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: stopped native group lead reuses its workspace across a base change
ok 1054 - stopped native group lead reuses its workspace across a base change
  ---
  duration_ms: 451.529539
  type: 'test'
  ...
# wc-group-original: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: stopped native group lead refuses an absent or changed saved workspace before provisioning
    # Subtest: no matching record
    ok 1 - no matching record
      ---
      duration_ms: 3.249014
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: changed group
    ok 2 - changed group
      ---
      duration_ms: 2.633453
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=26 outcome=terminal-refusal
    # Subtest: different branch
    ok 3 - different branch
      ---
      duration_ms: 43.079564
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=23 outcome=terminal-refusal
    # Subtest: missing member stays missing
    ok 4 - missing member stays missing
      ---
      duration_ms: 26.130831
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=22 outcome=terminal-refusal
    # Subtest: another repository on the right branch
    ok 5 - another repository on the right branch
      ---
      duration_ms: 44.763965
      type: 'test'
      ...
    # Subtest: direct flags still allow the terminal restart
    ok 6 - direct flags still allow the terminal restart
      ---
      duration_ms: 93.606607
      type: 'test'
      ...
    1..6
ok 1055 - stopped native group lead refuses an absent or changed saved workspace before provisioning
  ---
  duration_ms: 456.287488
  type: 'test'
  ...
# wc-000000000033-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000033-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000033-shell: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: shell authority follows the saved grant and each group checkout
ok 1056 - shell authority follows the saved grant and each group checkout
  ---
  duration_ms: 526.595339
  type: 'test'
  ...
# wc-000000000034-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000034-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000034-shell-route: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: researcher and drafter authorize shell without gaining git writes
ok 1057 - researcher and drafter authorize shell without gaining git writes
  ---
  duration_ms: 240.783678
  type: 'test'
  ...
# wc-000000000035-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000035-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000035-image: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000035-other-image: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: granted sessions read their group images and temporary images without widening card sources
ok 1058 - granted sessions read their group images and temporary images without widening card sources
  ---
  duration_ms: 509.053177
  type: 'test'
  ...
# wc-000000000036-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000036-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000036-verifier-pin: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: verifier shell reports launch pin and current commit in single and group checkouts
    # Subtest: single
    ok 1 - single
      ---
      duration_ms: 138.986384
      type: 'test'
      ...
# wc-000000000037-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000037-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000037-verifier-pin: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: group
    ok 2 - group
      ---
      duration_ms: 318.578033
      type: 'test'
      ...
    1..2
ok 1059 - verifier shell reports launch pin and current commit in single and group checkouts
  ---
  duration_ms: 571.672684
  type: 'test'
  ...
# wc-000000000038-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000038-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000038-refusals: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: shell refuses changed records, builds and repositories
ok 1060 - shell refuses changed records, builds and repositories
  ---
  duration_ms: 401.014746
  type: 'test'
  ...
# wc-000000000039-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000039-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000003a-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000003a-sub: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-000000000039-own-a: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-00000000003a-own-b: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: two threads on one group authorize only their own workspace
ok 1061 - two threads on one group authorize only their own workspace
  ---
  duration_ms: 664.129563
  type: 'test'
  ...
# wc-group-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: native group loads only the primary repository servers from its checkout
ok 1062 - native group loads only the primary repository servers from its checkout
  ---
  duration_ms: 278.926808
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: terminal group lead restarts natively only in its saved workspace
    # Subtest: refuses changed group
    ok 1 - refuses changed group
      ---
      duration_ms: 2.72562
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: refuses changed folder
    ok 2 - refuses changed folder
      ---
      duration_ms: 2.075723
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: refuses changed branch
    ok 3 - refuses changed branch
      ---
      duration_ms: 1.987604
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=39 outcome=terminal-refusal
    # Subtest: refuses a missing member without creating it
    ok 4 - refuses a missing member without creating it
      ---
      duration_ms: 53.852685
      type: 'test'
      ...
# wc-group-handover: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: accepts an unpinned handover candidate
    ok 5 - accepts an unpinned handover candidate
      ---
      duration_ms: 64.843414
      type: 'test'
      ...
# wc-group-live: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: accepts a pinned live restart
    ok 6 - accepts a pinned live restart
      ---
      duration_ms: 65.415703
      type: 'test'
      ...
    1..6
ok 1063 - terminal group lead restarts natively only in its saved workspace
  ---
  duration_ms: 414.7598
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=73 outcome=terminal-refusal
# Subtest: terminal assistant and project leads restart with their original special identity
ok 1064 - terminal assistant and project leads restart with their original special identity
  ---
  duration_ms: 337.582419
  type: 'test'
  ...
# Subtest: group project lead uses native special tools after restart and starts a researcher
ok 1065 - group project lead uses native special tools after restart and starts a researcher
  ---
  duration_ms: 1423.867138
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# wc-crashed-next: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: crashed terminal group lead restarts only when tmux confirms it absent
ok 1066 - crashed terminal group lead restarts only when tmux confirms it absent
  ---
  duration_ms: 292.229323
  type: 'test'
  ...
# wc-plan-1-adopt: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: native group restart adopts only a matching terminal lead plan and preserves it across handover
    # Subtest: adopts a committed group plan
    ok 1 - adopts a committed group plan
      ---
      duration_ms: 212.91004
      type: 'test'
      ...
# wc-plan-2-idea: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: adopts an idea without a plan
    ok 2 - adopts an idea without a plan
      ---
      duration_ms: 198.762603
      type: 'test'
      ...
# wc-plan-3-handover: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-plan-mapper: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: a live handover passes the plan to its mapper
    ok 3 - a live handover passes the plan to its mapper
      ---
      duration_ms: 258.725173
      type: 'test'
      ...
# wc-plan-4-dropped: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-plan-4-later: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
    # Subtest: a dropped handover leaves its assignment for a later start
    ok 4 - a dropped handover leaves its assignment for a later start
      ---
      duration_ms: 269.895095
      type: 'test'
      ...
    # Subtest: unadoptable plan logs and does not stop the lead
    ok 5 - unadoptable plan logs and does not stop the lead
      ---
      duration_ms: 191.647191
      type: 'test'
      ...
# wc-plan-6-other-assignment: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-plan-7-assigned: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-plan-7-changed-assignment: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=62 outcome=terminal-refusal
    # Subtest: a saved assignment from another checkout refuses the restart
    ok 6 - a saved assignment from another checkout refuses the restart
      ---
      duration_ms: 461.684709
      type: 'test'
      ...
# wc-plan-8-other: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: wc-plan-8-other: existing plan could not be adopted
    # Subtest: a live lead gives no plan to a start that is not its handover
    ok 7 - a live lead gives no plan to a start that is not its handover
      ---
      duration_ms: 189.538283
      type: 'test'
      ...
    1..7
ok 1067 - native group restart adopts only a matching terminal lead plan and preserves it across handover
  ---
  duration_ms: 1890.237454
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45601
# Subtest: real-machine fixture tracks terminal lead liveness through start and stop
ok 1068 - real-machine fixture tracks terminal lead liveness through start and stop
  ---
  duration_ms: 356.642659
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33379
# machine service listening on 127.0.0.1:41337
# Subtest: real-machine tmux fixtures keep sessions in separate roots
ok 1069 - real-machine tmux fixtures keep sessions in separate roots
  ---
  duration_ms: 445.379811
  type: 'test'
  ...
# Subtest: detector recognizes name checks across lines
ok 1070 - detector recognizes name checks across lines
  ---
  duration_ms: 11.518072
  type: 'test'
  ...
# Subtest: tool names do not dispatch outside connectors
ok 1071 - tool names do not dispatch outside connectors
  ---
  duration_ms: 836.26304
  type: 'test'
  ...
# Subtest: kimi matches ACP terminal evidence and declines unsupported requests
ok 1072 - kimi matches ACP terminal evidence and declines unsupported requests
  ---
  duration_ms: 24.292083
  type: 'test'
  ...
# Subtest: agy matches ACP terminal evidence and declines unsupported requests
ok 1073 - agy matches ACP terminal evidence and declines unsupported requests
  ---
  duration_ms: 5.89399
  type: 'test'
  ...
# Subtest: Pi preserves streaming corrections and distinguishes handled input from a running turn
ok 1074 - Pi preserves streaming corrections and distinguishes handled input from a running turn
  ---
  duration_ms: 4.153821
  type: 'test'
  ...
# Subtest: Claude requires matching UUIDs and handles two echoes before one result
ok 1075 - Claude requires matching UUIDs and handles two echoes before one result
  ---
  duration_ms: 5.011046
  type: 'test'
  ...
# Subtest: kimi ACP scopes one-time approvals in auto
ok 1076 - kimi ACP scopes one-time approvals in auto
  ---
  duration_ms: 3.144093
  type: 'test'
  ...
# Subtest: kimi ACP scopes one-time approvals in bypass
ok 1077 - kimi ACP scopes one-time approvals in bypass
  ---
  duration_ms: 0.783844
  type: 'test'
  ...
# Subtest: agy ACP scopes one-time approvals in auto
ok 1078 - agy ACP scopes one-time approvals in auto
  ---
  duration_ms: 1.078309
  type: 'test'
  ...
# Subtest: agy ACP scopes one-time approvals in bypass
ok 1079 - agy ACP scopes one-time approvals in bypass
  ---
  duration_ms: 0.773815
  type: 'test'
  ...
# Subtest: kimi separates progress before a tool from the final streamed answer
ok 1080 - kimi separates progress before a tool from the final streamed answer
  ---
  duration_ms: 1.671357
  type: 'test'
  ...
# Subtest: agy separates progress before a tool from the final streamed answer
ok 1081 - agy separates progress before a tool from the final streamed answer
  ---
  duration_ms: 1.338939
  type: 'test'
  ...
# Subtest: Pi leaves the default thinking level to the CLI and checks explicit levels at startup and resume
ok 1082 - Pi leaves the default thinking level to the CLI and checks explicit levels at startup and resume
  ---
  duration_ms: 1.122644
  type: 'test'
  ...
# Subtest: Claude binds typed authentication failures to one failed turn and ignores error prose
ok 1083 - Claude binds typed authentication failures to one failed turn and ignores error prose
  ---
  duration_ms: 0.884888
  type: 'test'
  ...
# Subtest: kimi scratch profiles bind the selected role to scoped tools without enabling writes or special roles
ok 1084 - kimi scratch profiles bind the selected role to scoped tools without enabling writes or special roles
  ---
  duration_ms: 24.766213
  type: 'test'
  ...
# Subtest: agy scratch profiles bind the selected role to scoped tools without enabling writes or special roles
ok 1085 - agy scratch profiles bind the selected role to scoped tools without enabling writes or special roles
  ---
  duration_ms: 9.439854
  type: 'test'
  ...
# Subtest: pi scratch profiles bind the selected role to scoped tools without enabling writes or special roles
ok 1086 - pi scratch profiles bind the selected role to scoped tools without enabling writes or special roles
  ---
  duration_ms: 8.670097
  type: 'test'
  ...
# Subtest: claude scratch profiles bind the selected role to scoped tools without enabling writes or special roles
ok 1087 - claude scratch profiles bind the selected role to scoped tools without enabling writes or special roles
  ---
  duration_ms: 8.614169
  type: 'test'
  ...
# Subtest: machine native pilot parses local options and refuses ambiguous scopes
ok 1088 - machine native pilot parses local options and refuses ambiguous scopes
  ---
  duration_ms: 162.687719
  type: 'test'
  ...
# Subtest: multi-repository planning requires the complete local group and matching native parent
ok 1089 - multi-repository planning requires the complete local group and matching native parent
  ---
  duration_ms: 5.929337
  type: 'test'
  ...
# Subtest: Antigravity requires the exact model and effort advertised by ACP
ok 1090 - Antigravity requires the exact model and effort advertised by ACP
  ---
  duration_ms: 1.258916
  type: 'test'
  ...
# Subtest: Kimi waits for the exact ACP config option before accepting a pinned model
ok 1091 - Kimi waits for the exact ACP config option before accepting a pinned model
  ---
  duration_ms: 1.053141
  type: 'test'
  ...
# Subtest: native Antigravity uses the exact local ACP transcript and rejects a linked file
ok 1092 - native Antigravity uses the exact local ACP transcript and rejects a linked file
  ---
  duration_ms: 3.493804
  type: 'test'
  ...
# Subtest: Pi only offers the original handoff tools during a private handoff
ok 1093 - Pi only offers the original handoff tools during a private handoff
  ---
  duration_ms: 6.192864
  type: 'test'
  ...
# Subtest: strict enrollment follows native parents and keeps other projects outside the pilot
ok 1094 - strict enrollment follows native parents and keeps other projects outside the pilot
  ---
  duration_ms: 0.482415
  type: 'test'
  ...
# Subtest: the document pilot grants only role-specific paths and a single local plan
ok 1095 - the document pilot grants only role-specific paths and a single local plan
  ---
  duration_ms: 1.278703
  type: 'test'
  ...
# Subtest: enrolled projects stay separate across native starts, descendants and restart discovery
ok 1096 - enrolled projects stay separate across native starts, descendants and restart discovery
  ---
  duration_ms: 7.891994
  type: 'test'
  ...
# Subtest: installed runtime ignores old blocks and preserves explicit startup options
ok 1097 - installed runtime ignores old blocks and preserves explicit startup options
  ---
  duration_ms: 0.857185
  type: 'test'
  ...
# Subtest: automatic Wheelchair calls cover scoped reads and internal receipts only
ok 1098 - automatic Wheelchair calls cover scoped reads and internal receipts only
  ---
  duration_ms: 0.300056
  type: 'test'
  ...
# Subtest: a detached ACP runner can finish a routine request after the machine upgrades
ok 1099 - a detached ACP runner can finish a routine request after the machine upgrades
  ---
  duration_ms: 2.603566
  type: 'test'
  ...
# Subtest: special roles do not bypass planning or guarded admission
ok 1100 - special roles do not bypass planning or guarded admission
  ---
  duration_ms: 0.377785
  type: 'test'
  ...
# Subtest: special restarts require the marked kind and project of an exact native source
ok 1101 - special restarts require the marked kind and project of an exact native source
  ---
  duration_ms: 21.153561
  type: 'test'
  ...
# Subtest: native adapters accept newer same-major CLI versions and reject older or next-major versions
ok 1102 - native adapters accept newer same-major CLI versions and reject older or next-major versions
  ---
  duration_ms: 2.676025
  type: 'test'
  ...
# Subtest: agy and kimi ACP observe unscoped, scoped, post-refusal text and cancelled stopReason accurately
ok 1103 - agy and kimi ACP observe unscoped, scoped, post-refusal text and cancelled stopReason accurately
  ---
  duration_ms: 2.06349
  type: 'test'
  ...
# Subtest: Claude reports active assistant text without changing events
ok 1104 - Claude reports active assistant text without changing events
  ---
  duration_ms: 0.913974
  type: 'test'
  ...
# Subtest: Codex reports active agent messages without changing events
ok 1105 - Codex reports active agent messages without changing events
  ---
  duration_ms: 1.039254
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42885
# Subtest: claude refreshed version reaches native launch
ok 1106 - claude refreshed version reaches native launch
  ---
  duration_ms: 1170.248377
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37545
# Subtest: kimi refreshed version reaches native launch
ok 1107 - kimi refreshed version reaches native launch
  ---
  duration_ms: 1090.105691
  type: 'test'
  ...
# Subtest: a group that differs only in its bases keeps native lead, helper, worker and verifier selection
ok 1108 - a group that differs only in its bases keeps native lead, helper, worker and verifier selection
  ---
  duration_ms: 6.672654
  type: 'test'
  ...
# Subtest: the worker edit tool accepts a group that differs only in its bases and no other group
ok 1109 - the worker edit tool accepts a group that differs only in its bases and no other group
  ---
  duration_ms: 276.917841
  type: 'test'
  ...
# Subtest: a live multi-repository lead keeps its documents when a base changes, and not when a path does
ok 1110 - a live multi-repository lead keeps its documents when a base changes, and not when a path does
  ---
  duration_ms: 195.388136
  type: 'test'
  ...
# Subtest: command access follows enrollment, modes, and terminal access
ok 1111 - command access follows enrollment, modes, and terminal access
  ---
  duration_ms: 1.019326
  type: 'test'
  ...
# Subtest: enrolled groups admit granted builds and bind each checkout to the parent
ok 1112 - enrolled groups admit granted builds and bind each checkout to the parent
  ---
  duration_ms: 5.215307
  type: 'test'
  ...
# Subtest: installed runtime ignores legacy sandbox and group settings on every platform
ok 1113 - installed runtime ignores legacy sandbox and group settings on every platform
  ---
  duration_ms: 0.238638
  type: 'test'
  ...
# Subtest: registered group leads remain discoverable without a member list
ok 1114 - registered group leads remain discoverable without a member list
  ---
  duration_ms: 6.639891
  type: 'test'
  ...
# Subtest: disabling build merges preserves comparison sub-lead admission by provider
ok 1115 - disabling build merges preserves comparison sub-lead admission by provider
  ---
  duration_ms: 1.047389
  type: 'test'
  ...
# Subtest: Pi terminal reviewer arguments remain unchanged without native runtime
ok 1116 - Pi terminal reviewer arguments remain unchanged without native runtime
  ---
  duration_ms: 17.989921
  type: 'test'
  ...
# Subtest: native adapters own exactly the granted file and web tools
ok 1117 - native adapters own exactly the granted file and web tools
  ---
  duration_ms: 0.490942
  type: 'test'
  ...
# Subtest: Claude and Pi launch with exactly their granted tools and preserve ungranted arguments
ok 1118 - Claude and Pi launch with exactly their granted tools and preserve ungranted arguments
  ---
  duration_ms: 2.969638
  type: 'test'
  ...
# Subtest: kimi approves exact recorded own tools and refuses other names
ok 1119 - kimi approves exact recorded own tools and refuses other names
  ---
  duration_ms: 1.218949
  type: 'test'
  ...
# Subtest: kimi own tool permissions require the matching active call exactly once
ok 1120 - kimi own tool permissions require the matching active call exactly once
  ---
  duration_ms: 0.663133
  type: 'test'
  ...
# Subtest: kimi refuses own tools without a grant
ok 1121 - kimi refuses own tools without a grant
  ---
  duration_ms: 0.446106
  type: 'test'
  ...
# Subtest: kimi releases finished calls and keeps an open call
ok 1122 - kimi releases finished calls and keeps an open call
  ---
  duration_ms: 11.263223
  type: 'test'
  ...
# Subtest: kimi completed update delivers the user-approved Wheelchair tool receipt
ok 1123 - kimi completed update delivers the user-approved Wheelchair tool receipt
  ---
  duration_ms: 2.671216
  type: 'test'
  ...
# Subtest: kimi names own tools correctly for manual review
ok 1124 - kimi names own tools correctly for manual review
  ---
  duration_ms: 0.763655
  type: 'test'
  ...
# Subtest: agy approves exact recorded own tools and refuses other names
ok 1125 - agy approves exact recorded own tools and refuses other names
  ---
  duration_ms: 1.058541
  type: 'test'
  ...
# Subtest: agy own tool permissions require the matching active call exactly once
ok 1126 - agy own tool permissions require the matching active call exactly once
  ---
  duration_ms: 0.533524
  type: 'test'
  ...
# Subtest: agy refuses own tools without a grant
ok 1127 - agy refuses own tools without a grant
  ---
  duration_ms: 0.391621
  type: 'test'
  ...
# Subtest: agy releases finished calls and keeps an open call
ok 1128 - agy releases finished calls and keeps an open call
  ---
  duration_ms: 7.910048
  type: 'test'
  ...
# Subtest: agy completed update delivers the user-approved Wheelchair tool receipt
ok 1129 - agy completed update delivers the user-approved Wheelchair tool receipt
  ---
  duration_ms: 0.70365
  type: 'test'
  ...
# Subtest: agy names own tools correctly for manual review
ok 1130 - agy names own tools correctly for manual review
  ---
  duration_ms: 0.450404
  type: 'test'
  ...
# Subtest: Claude passes the saved compaction limit for new and resumed conversations
ok 1131 - Claude passes the saved compaction limit for new and resumed conversations
  ---
  duration_ms: 2.134696
  type: 'test'
  ...
# Subtest: Codex combines compaction with existing thread configuration
ok 1132 - Codex combines compaction with existing thread configuration
  ---
  duration_ms: 2.101773
  type: 'test'
  ...
# Subtest: Claude sends project servers by descriptor and grants their resources
ok 1133 - Claude sends project servers by descriptor and grants their resources
  ---
  duration_ms: 0.959932
  type: 'test'
  ...
# Subtest: Codex includes project servers in both start and resume configuration
ok 1134 - Codex includes project servers in both start and resume configuration
  ---
  duration_ms: 0.409366
  type: 'test'
  ...
# Subtest: Antigravity delivers and approves only recorded project server calls
ok 1135 - Antigravity delivers and approves only recorded project server calls
  ---
  duration_ms: 1.567138
  type: 'test'
  ...
# Subtest: Antigravity labels refused project calls safely
ok 1136 - Antigravity labels refused project calls safely
  ---
  duration_ms: 0.66689
  type: 'test'
  ...
# Subtest: Codex merges native project servers with worker sandbox configuration
ok 1137 - Codex merges native project servers with worker sandbox configuration
  ---
  duration_ms: 0.339992
  type: 'test'
  ...
# Subtest: Kimi keeps its existing refusal label for ACP calls
ok 1138 - Kimi keeps its existing refusal label for ACP calls
  ---
  duration_ms: 0.448882
  type: 'test'
  ...
# Subtest: native start discovery follows project enrollment and provider grants
ok 1139 - native start discovery follows project enrollment and provider grants
  ---
  duration_ms: 7.220816
  type: 'test'
  ...
# Subtest: start availability and preflight share settings across roles and grants
ok 1140 - start availability and preflight share settings across roles and grants
  ---
  duration_ms: 83.616991
  type: 'test'
  ...
# Subtest: Kimi ACP advertises and maps report steering without ending the prompt
ok 1141 - Kimi ACP advertises and maps report steering without ending the prompt
  ---
  duration_ms: 2.63669
  type: 'test'
  ...
# Subtest: installed transport follows the switch for leads and the recorded starter for helpers
ok 1142 - installed transport follows the switch for leads and the recorded starter for helpers
  ---
  duration_ms: 5.673136
  type: 'test'
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:38687
# Subtest: transport route authenticates and saves before changing the active setting
ok 1143 - transport route authenticates and saves before changing the active setting
  ---
  duration_ms: 339.970711
  type: 'test'
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:34895
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: stale launch
# Subtest: real starts keep their chosen transport across a switch and fence older native leads
ok 1144 - real starts keep their chosen transport across a switch and fence older native leads
  ---
  duration_ms: 1240.218023
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35983
# wc-bb11cc22dd33-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: a machine with no legacy block starts a lead without a terminal
ok 1145 - a machine with no legacy block starts a lead without a terminal
  ---
  duration_ms: 662.265282
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41001
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: a terminal lead waits for an earlier native start and a retry joins it
ok 1146 - a terminal lead waits for an earlier native start and a retry joins it
  ---
  duration_ms: 256.062973
  type: 'test'
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:38809
# Subtest: explicit native startup options override the switch and retain optional terminal fallback
ok 1147 - explicit native startup options override the switch and retain optional terminal fallback
  ---
  duration_ms: 353.606425
  type: 'test'
  ...
# Subtest: Claude helper frames count as activity but never alter the lead turn
ok 1148 - Claude helper frames count as activity but never alter the lead turn
  ---
  duration_ms: 1.216805
  type: 'test'
  ...
# Subtest: Kimi binds a renamed helper to its first title and original arguments
ok 1149 - Kimi binds a renamed helper to its first title and original arguments
  ---
  duration_ms: 0.408213
  type: 'test'
  ...
# Subtest: Antigravity approves only its exact helper name
ok 1150 - Antigravity approves only its exact helper name
  ---
  duration_ms: 0.351524
  type: 'test'
  ...
# Subtest: Codex stops active and late helpers when the lead interrupts
ok 1151 - Codex stops active and late helpers when the lead interrupts
  ---
  duration_ms: 0.620331
  type: 'test'
  ...
# Subtest: Codex stops active and late helpers when the lead completeds
ok 1152 - Codex stops active and late helpers when the lead completeds
  ---
  duration_ms: 0.171089
  type: 'test'
  ...
# Subtest: Pi reviewer and assistant keep their existing tool profiles
ok 1153 - Pi reviewer and assistant keep their existing tool profiles
  ---
  duration_ms: 0.580804
  type: 'test'
  ...
# Subtest: ACP personal server permissions use passed names and exact doubled suffixes
ok 1154 - ACP personal server permissions use passed names and exact doubled suffixes
  ---
  duration_ms: 1.697347
  type: 'test'
  ...
# Subtest: Pi offers MCP and codemode only to full access and disables MCP for reviewers
ok 1155 - Pi offers MCP and codemode only to full access and disables MCP for reviewers
  ---
  duration_ms: 0.638516
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34161
# Subtest: native mapper and reviewer launch with personal servers but no project servers
ok 1156 - native mapper and reviewer launch with personal servers but no project servers
  ---
  duration_ms: 1902.600492
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33761
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=41 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=41 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=50 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=50 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=164 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=36 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=40 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=3 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=10 outcome=terminal-refusal
# Subtest: agents that can load personal servers start with the service environment, without their own sign-in variables
ok 1157 - agents that can load personal servers start with the service environment, without their own sign-in variables
  ---
  duration_ms: 598.265162
  type: 'test'
  ...
# Subtest: Antigravity compacts once at the limit after emitting its reply and before settling
ok 1158 - Antigravity compacts once at the limit after emitting its reply and before settling
  ---
  duration_ms: 1.153674
  type: 'test'
  ...
# Subtest: Antigravity skips compaction without a qualifying completed turn or limit
ok 1159 - Antigravity skips compaction without a qualifying completed turn or limit
  ---
  duration_ms: 1.765428
  type: 'test'
  ...
# Subtest: Antigravity suppresses compaction updates and refuses its permissions
ok 1160 - Antigravity suppresses compaction updates and refuses its permissions
  ---
  duration_ms: 0.496522
  type: 'test'
  ...
# Subtest: Interrupt during compaction cancels once and keeps the original completed result
ok 1161 - Interrupt during compaction cancels once and keeps the original completed result
  ---
  duration_ms: 0.351354
  type: 'test'
  ...
# Subtest: Antigravity ignores failed or unusual compaction replies and accepts the next turn
ok 1162 - Antigravity ignores failed or unusual compaction replies and accepts the next turn
  ---
  duration_ms: 0.450013
  type: 'test'
  ...
# Subtest: Compaction timeout cancels, settles after grace and ignores a late reply
ok 1163 - Compaction timeout cancels, settles after grace and ignores a late reply
  ---
  duration_ms: 0.600162
  type: 'test'
  ...
# Subtest: Kimi never compacts with an Antigravity compaction limit
ok 1164 - Kimi never compacts with an Antigravity compaction limit
  ---
  duration_ms: 0.245822
  type: 'test'
  ...
# Subtest: native receipt finalization requires exact scope and a terminal journal refusal
ok 1165 - native receipt finalization requires exact scope and a terminal journal refusal
  ---
  duration_ms: 13.975276
  type: 'test'
  ...
# Subtest: a long temporary directory still permits private runner reconnection
ok 1166 - a long temporary directory still permits private runner reconnection
  ---
  duration_ms: 232.193572
  type: 'test'
  ...
# Subtest: a runner recreates its socket after a temp cleanup deletes it
ok 1167 - a runner recreates its socket after a temp cleanup deletes it
  ---
  duration_ms: 256.817252
  type: 'test'
  ...
# Subtest: one runner owns the CLI across reconnect, steering, replay and cancellation
ok 1168 - one runner owns the CLI across reconnect, steering, replay and cancellation
  ---
  duration_ms: 275.260592
  type: 'test'
  ...
# Subtest: runner handles invalid without inventing acceptance or losing completion
ok 1169 - runner handles invalid without inventing acceptance or losing completion
  ---
  duration_ms: 245.087253
  type: 'test'
  ...
# Subtest: runner handles oversize without inventing acceptance or losing completion
ok 1170 - runner handles oversize without inventing acceptance or losing completion
  ---
  duration_ms: 260.393614
  type: 'test'
  ...
# Subtest: runner handles crash without inventing acceptance or losing completion
ok 1171 - runner handles crash without inventing acceptance or losing completion
  ---
  duration_ms: 280.295263
  type: 'test'
  ...
# Subtest: runner handles early without inventing acceptance or losing completion
ok 1172 - runner handles early without inventing acceptance or losing completion
  ---
  duration_ms: 247.158166
  type: 'test'
  ...
# Subtest: journal write failure fences all subsequent CLI input and truncated evidence stays unknown
ok 1173 - journal write failure fences all subsequent CLI input and truncated evidence stays unknown
  ---
  duration_ms: 1.846003
  type: 'test'
  ...
# Subtest: native assistant replacement selects after confirmed stop of the discovered source
ok 1174 - native assistant replacement selects after confirmed stop of the discovered source
  ---
  duration_ms: 306.051656
  type: 'test'
  ...
# Subtest: native project-lead replacement selects after confirmed stop of the discovered source
ok 1175 - native project-lead replacement selects after confirmed stop of the discovered source
  ---
  duration_ms: 254.062675
  type: 'test'
  ...
# Subtest: a replacement machine recovers open pipes, retries failed persistence, and fences archive
ok 1176 - a replacement machine recovers open pipes, retries failed persistence, and fences archive
  ---
  duration_ms: 256.380594
  type: 'test'
  ...
# Subtest: saved cursor retries a lost runner acknowledgment even when no more events arrive
ok 1177 - saved cursor retries a lost runner acknowledgment even when no more events arrive
  ---
  duration_ms: 256.726817
  type: 'test'
  ...
# Subtest: archive admission waits out a racing launch and never treats missing ownership evidence as stopped
ok 1178 - archive admission waits out a racing launch and never treats missing ownership evidence as stopped
  ---
  duration_ms: 263.549278
  type: 'test'
  ...
# Subtest: runner killed with dispatch=false leaves ownership unknown and blocks duplicate launch
ok 1179 - runner killed with dispatch=false leaves ownership unknown and blocks duplicate launch
  ---
  duration_ms: 239.243068
  type: 'test'
  ...
# Subtest: runner killed with dispatch=true leaves ownership unknown and blocks duplicate launch
ok 1180 - runner killed with dispatch=true leaves ownership unknown and blocks duplicate launch
  ---
  duration_ms: 285.690514
  type: 'test'
  ...
# Subtest: stop remains pending until process exit
ok 1181 - stop remains pending until process exit
  ---
  duration_ms: 436.203138
  type: 'test'
  ...
# Subtest: permission responses are scoped, one-shot, and cannot reopen a completed turn
ok 1182 - permission responses are scoped, one-shot, and cannot reopen a completed turn
  ---
  duration_ms: 2.082656
  type: 'test'
  ...
# Subtest: damaged ownership fences its name without blocking startup or unrelated known threads
ok 1183 - damaged ownership fences its name without blocking startup or unrelated known threads
  ---
  duration_ms: 1.162851
  type: 'test'
  ...
# Subtest: App Server reviews are single-use, bound to one turn and never persist command text
ok 1184 - App Server reviews are single-use, bound to one turn and never persist command text
  ---
  duration_ms: 3.165965
  type: 'test'
  ...
# Subtest: ten concurrent native sessions keep making progress while one CLI never answers
ok 1185 - ten concurrent native sessions keep making progress while one CLI never answers
  ---
  duration_ms: 1199.321154
  type: 'test'
  ...
# {"submit":{"medianMs":21,"p95Ms":25},"steer":{"medianMs":12,"p95Ms":22},"loopMaxMs":11,"serviceRssMiB":88}
# Subtest: agent tools restrict their destinations, bind effects to call IDs and keep payloads private
ok 1186 - agent tools restrict their destinations, bind effects to call IDs and keep payloads private
  ---
  duration_ms: 64.647461
  type: 'test'
  ...
# Subtest: large handoff requires the private tail marker from the current instance and turn
ok 1187 - large handoff requires the private tail marker from the current instance and turn
  ---
  duration_ms: 9.607406
  type: 'test'
  ...
# Subtest: local inspection shows a stalled input after acknowledgement without leaking the input or receipt
ok 1188 - local inspection shows a stalled input after acknowledgement without leaking the input or receipt
  ---
  duration_ms: 262.754983
  type: 'test'
  ...
# Subtest: manual control waits for exclusive ownership and returns to the same conversation
ok 1189 - manual control waits for exclusive ownership and returns to the same conversation
  ---
  duration_ms: 2029.264933
  type: 'test'
  ...
# Subtest: local inventory excludes login and refuses unknown liveness or unresolved work
ok 1190 - local inventory excludes login and refuses unknown liveness or unresolved work
  ---
  duration_ms: 208.333013
  type: 'test'
  ...
# Subtest: only exact durable retirement separates an abandoned handoff from outstanding context
ok 1191 - only exact durable retirement separates an abandoned handoff from outstanding context
  ---
  duration_ms: 5.517066
  type: 'test'
  ...
# Subtest: machine drain counts keep native ownership separate from unknown legacy receipts
ok 1192 - machine drain counts keep native ownership separate from unknown legacy receipts
  ---
  duration_ms: 171.066374
  type: 'test'
  ...
# Subtest: inventory holds a settled turn until the machine durably relays it
ok 1193 - inventory holds a settled turn until the machine durably relays it
  ---
  duration_ms: 203.728057
  type: 'test'
  ...
# Subtest: only sub-leads can start workers and child result tools cannot change reporter identity
ok 1194 - only sub-leads can start workers and child result tools cannot change reporter identity
  ---
  duration_ms: 3.077466
  type: 'test'
  ...
# Subtest: a coordinator cannot open verification between member merges, even across turns
ok 1195 - a coordinator cannot open verification between member merges, even across turns
  ---
  duration_ms: 4.829347
  type: 'test'
  ...
# Subtest: approval requests stay with ordinary leads and cannot carry a decision or a forged receipt
ok 1196 - approval requests stay with ordinary leads and cannot carry a decision or a forged receipt
  ---
  duration_ms: 1.878675
  type: 'test'
  ...
# Subtest: approved native workers can only address their group and report a complete revision map
ok 1197 - approved native workers can only address their group and report a complete revision map
  ---
  duration_ms: 3.019083
  type: 'test'
  ...
# Subtest: paged handoffs reject other attempts, skip no Unicode characters and detect modification
ok 1198 - paged handoffs reject other attempts, skip no Unicode characters and detect modification
  ---
  duration_ms: 16.23363
  type: 'test'
  ...
# Subtest: native parser pauses inside one chunk, keeps the unread suffix and enforces byte limits
ok 1199 - native parser pauses inside one chunk, keeps the unread suffix and enforces byte limits
  ---
  duration_ms: 45.875409
  type: 'test'
  ...
# Subtest: journal backpressure preserves reserved space for failure and exit evidence
ok 1200 - journal backpressure preserves reserved space for failure and exit evidence
  ---
  duration_ms: 0.662642
  type: 'test'
  ...
# Subtest: slow initial evidence backs off without resubmitting the role or declaring a missed turn
ok 1201 - slow initial evidence backs off without resubmitting the role or declaring a missed turn
  ---
  duration_ms: 3132.851312
  type: 'test'
  ...
# Subtest: unchanged disconnected evidence is read once and a replacement file invalidates cached exit
ok 1202 - unchanged disconnected evidence is read once and a replacement file invalidates cached exit
  ---
  duration_ms: 6.253229
  type: 'test'
  ...
# Subtest: one late tool host delays process-group confirmation without treating probe failures as exit
ok 1203 - one late tool host delays process-group confirmation without treating probe failures as exit
  ---
  duration_ms: 100.712364
  type: 'test'
  ...
# Subtest: disk full during reservation prevents duplicate dispatch
ok 1204 - disk full during reservation prevents duplicate dispatch
  ---
  duration_ms: 0.941236
  type: 'test'
  ...
# Subtest: disk full during receipt prevents duplicate dispatch
ok 1205 - disk full during receipt prevents duplicate dispatch
  ---
  duration_ms: 0.425687
  type: 'test'
  ...
# Subtest: an isolated login terminal stays interactive across native launch, recovery and archive
ok 1206 - an isolated login terminal stays interactive across native launch, recovery and archive
  ---
  duration_ms: 308.072888
  type: 'test'
  ...
# Subtest: kimi native launch supplies role and brief through scoped context without machine file access
ok 1207 - kimi native launch supplies role and brief through scoped context without machine file access
  ---
  duration_ms: 368.38555
  type: 'test'
  ...
# Subtest: agy native launch supplies role and brief through scoped context without machine file access
ok 1208 - agy native launch supplies role and brief through scoped context without machine file access
  ---
  duration_ms: 384.121505
  type: 'test'
  ...
# Subtest: only completed, current final answers can become native reports and replay is bound to the launch
ok 1209 - only completed, current final answers can become native reports and replay is bound to the launch
  ---
  duration_ms: 4.203446
  type: 'test'
  ...
# Subtest: native follow authority survives reconnect and ends with its exact turn, delegated=false
ok 1210 - native follow authority survives reconnect and ends with its exact turn, delegated=false
  ---
  duration_ms: 286.903697
  type: 'test'
  ...
# Subtest: native follow authority survives reconnect and ends with its exact turn, delegated=true
ok 1211 - native follow authority survives reconnect and ends with its exact turn, delegated=true
  ---
  duration_ms: 246.1256
  type: 'test'
  ...
# Subtest: native project lead consultations check expiry and the active launch before dispatch
ok 1212 - native project lead consultations check expiry and the active launch before dispatch
  ---
  duration_ms: 244.480012
  type: 'test'
  ...
# Subtest: special lead tools enforce role, authority and identity before sending any request
ok 1213 - special lead tools enforce role, authority and identity before sending any request
  ---
  duration_ms: 15.919076
  type: 'test'
  ...
# Subtest: writable and unrestricted Codex sessions require exact checkout and policy evidence before accepting input
ok 1214 - writable and unrestricted Codex sessions require exact checkout and policy evidence before accepting input
  ---
  duration_ms: 4.899621
  type: 'test'
  ...
# Subtest: only the writable worker can commit explicit relative paths through the machine
ok 1215 - only the writable worker can commit explicit relative paths through the machine
  ---
  duration_ms: 6.705006
  type: 'test'
  ...
# Subtest: native succession locks input and restart requires confirmed exit from the matching runner
ok 1216 - native succession locks input and restart requires confirmed exit from the matching runner
  ---
  duration_ms: 264.202186
  type: 'test'
  ...
# Subtest: a replacement survives loss of the machine between runner spawn and session publication
ok 1217 - a replacement survives loss of the machine between runner spawn and session publication
  ---
  duration_ms: 233.865043
  type: 'test'
  ...
# Subtest: native-only retries cannot adopt an old terminal or join a mismatched start
ok 1218 - native-only retries cannot adopt an old terminal or join a mismatched start
  ---
  duration_ms: 16.107308
  type: 'test'
  ...
# Subtest: drain inventory distinguishes pane exit, outstanding legacy receipts and offline machines
ok 1219 - drain inventory distinguishes pane exit, outstanding legacy receipts and offline machines
  ---
  duration_ms: 8.642674
  type: 'test'
  ...
# Subtest: rollback preserves mixed ownership and does not dispatch a previously accepted ID twice
ok 1220 - rollback preserves mixed ownership and does not dispatch a previously accepted ID twice
  ---
  duration_ms: 353.468134
  type: 'test'
  ...
# Subtest: worker checkout stays reserved across machine restart, registry loss and runner disconnect
ok 1221 - worker checkout stays reserved across machine restart, registry loss and runner disconnect
  ---
  duration_ms: 225.37942
  type: 'test'
  ...
# Subtest: inventory checks offline stops and retained submissions even after session removal
ok 1222 - inventory checks offline stops and retained submissions even after session removal
  ---
  duration_ms: 4.263651
  type: 'test'
  ...
# Subtest: an interrupted build launch keeps cancellation across a lost stop response
ok 1223 - an interrupted build launch keeps cancellation across a lost stop response
  ---
  duration_ms: 1.704731
  type: 'test'
  ...
# Subtest: offline evidence distinguishes a full Stop echo from a shortened transcript without resolving input
ok 1224 - offline evidence distinguishes a full Stop echo from a shortened transcript without resolving input
  ---
  duration_ms: 78.604781
  type: 'test'
  ...
# Subtest: native retries join a slow role and a recovered launch waits for its own receipt before relaying
ok 1225 - native retries join a slow role and a recovered launch waits for its own receipt before relaying
  ---
  duration_ms: 36.814152
  type: 'test'
  ...
# Subtest: a fresh provider call ID cannot repeat a document commit against the same base in one turn
ok 1226 - a fresh provider call ID cannot repeat a document commit against the same base in one turn
  ---
  duration_ms: 4.51856
  type: 'test'
  ...
# Subtest: stream planning reads only its pinned Git objects and pages complete Unicode text
ok 1227 - stream planning reads only its pinned Git objects and pages complete Unicode text
  ---
  duration_ms: 191.288836
  type: 'test'
  ...
# Subtest: native helpers see committed sources only in the enrolled lead repositories
ok 1228 - native helpers see committed sources only in the enrolled lead repositories
  ---
  duration_ms: 228.799693
  type: 'test'
  ...
# Subtest: confirmed model refusal before the first native turn is terminal and sanitized
ok 1229 - confirmed model refusal before the first native turn is terminal and sanitized
  ---
  duration_ms: 198.162334
  type: 'test'
  ...
# Subtest: native child start distinguishes a confirmed refusal from unanswered delivery
ok 1230 - native child start distinguishes a confirmed refusal from unanswered delivery
  ---
  duration_ms: 4.656145
  type: 'test'
  ...
# Subtest: isolated verification requires a pinned detached checkout and a locally enrolled sandbox
ok 1231 - isolated verification requires a pinned detached checkout and a locally enrolled sandbox
  ---
  duration_ms: 405.581351
  type: 'test'
  ...
# Subtest: native sandbox worker commits only clean named files before report acceptance
ok 1232 - native sandbox worker commits only clean named files before report acceptance
  ---
  duration_ms: 385.741761
  type: 'test'
  ...
# Subtest: isolated checks use only the exact enrolled revisions across repositories
ok 1233 - isolated checks use only the exact enrolled revisions across repositories
  ---
  duration_ms: 167.319601
  type: 'test'
  ...
# Subtest: fleet drain checks live compatibility and does not trust missing counts or saved last-seen dates
ok 1234 - fleet drain checks live compatibility and does not trust missing counts or saved last-seen dates
  ---
  duration_ms: 37.262952
  type: 'test'
  ...
# machine: lead: existing plan could not be adopted
# machine: lead: existing plan could not be adopted
# Subtest: a migrated lead and replacement builder recover only their own committed legacy plan
ok 1235 - a migrated lead and replacement builder recover only their own committed legacy plan
  ---
  duration_ms: 76.15999
  type: 'test'
  ...
# Subtest: legacy unconfirmed launches need matching instance and durable refusal evidence
ok 1236 - legacy unconfirmed launches need matching instance and durable refusal evidence
  ---
  duration_ms: 3.218115
  type: 'test'
  ...
# Subtest: enrolled ordinary bypass sessions save a full or read command grant
ok 1237 - enrolled ordinary bypass sessions save a full or read command grant
  ---
  duration_ms: 0.659606
  type: 'test'
  ...
# Subtest: Codex without a grant sends its existing worker tools
ok 1238 - Codex without a grant sends its existing worker tools
  ---
  duration_ms: 0.318121
  type: 'test'
  ...
# Subtest: native command profiles register the role’s exact Wheelchair and own tools
ok 1239 - native command profiles register the role’s exact Wheelchair and own tools
  ---
  duration_ms: 17.292801
  type: 'test'
  ...
# Subtest: trusted shell runs once in the assigned checkout, bounds output, waits and cancels
ok 1240 - trusted shell runs once in the assigned checkout, bounds output, waits and cancels
  ---
  duration_ms: 169.707133
  type: 'test'
  ...
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: unrestricted Codex starts with a full shell grant and the service environment without the session token
ok 1241 - unrestricted Codex starts with a full shell grant and the service environment without the session token
  ---
  duration_ms: 185.442727
  type: 'test'
  ...
# Subtest: settled tool calls release capacity and pending writes release it when they finish
ok 1242 - settled tool calls release capacity and pending writes release it when they finish
  ---
  duration_ms: 1068.907683
  type: 'test'
  ...
# Subtest: dead package coordinator can reuse its own stopped lead checkout without live succession
ok 1243 - dead package coordinator can reuse its own stopped lead checkout without live succession
  ---
  duration_ms: 138.924476
  type: 'test'
  ...
# Subtest: coordinator activity exposes only timestamps and numeric progress until the command exits
ok 1244 - coordinator activity exposes only timestamps and numeric progress until the command exits
  ---
  duration_ms: 59.329334
  type: 'test'
  ...
# Subtest: a live command reaches the machine roster without a new transcript step
ok 1245 - a live command reaches the machine roster without a new transcript step
  ---
  duration_ms: 342.688087
  type: 'test'
  ...
# Subtest: Antigravity confirms slow user input without another submit after three seconds
ok 1246 - Antigravity confirms slow user input without another submit after three seconds
  ---
  duration_ms: 81.466813
  type: 'test'
  ...
# Subtest: wheelchair_session_start forwards optional round for reviewers only and gallery refusals return the hub error
ok 1247 - wheelchair_session_start forwards optional round for reviewers only and gallery refusals return the hub error
  ---
  duration_ms: 2.368896
  type: 'test'
  ...
# Subtest: wheelchair_mockups normalizes trailing .html extensions on artifact names
ok 1248 - wheelchair_mockups normalizes trailing .html extensions on artifact names
  ---
  duration_ms: 1.213148
  type: 'test'
  ...
# Subtest: stopThread signals a runner whose temp socket directory was deleted
ok 1249 - stopThread signals a runner whose temp socket directory was deleted
  ---
  duration_ms: 220.408109
  type: 'test'
  ...
# Subtest: stopped native runner finalizes session status on pump and allows stoppedLeadRestart
ok 1250 - stopped native runner finalizes session status on pump and allows stoppedLeadRestart
  ---
  duration_ms: 266.827631
  type: 'test'
  ...
# Subtest: stopped native runner resolves absent receipt as unsent and finalizeReceipt enforces launch identity
ok 1251 - stopped native runner resolves absent receipt as unsent and finalizeReceipt enforces launch identity
  ---
  duration_ms: 180.024809
  type: 'test'
  ...
# Subtest: wheelchair_read_attachment reads thread images, paged text and workspace images with strict scope across providers
ok 1252 - wheelchair_read_attachment reads thread images, paged text and workspace images with strict scope across providers
  ---
  duration_ms: 78.638215
  type: 'test'
  ...
# Subtest: native project-lead and assistant tools cover full wc.js action and parameter parity
ok 1253 - native project-lead and assistant tools cover full wc.js action and parameter parity
  ---
  duration_ms: 3.439861
  type: 'test'
  ...
# Subtest: special tool validation passes fixed reasons without reserving a call
ok 1254 - special tool validation passes fixed reasons without reserving a call
  ---
  duration_ms: 1.716383
  type: 'test'
  ...
# Subtest: native card, gallery recovery, lesson and comparison tools enforce card.js validation and role scope
ok 1255 - native card, gallery recovery, lesson and comparison tools enforce card.js validation and role scope
  ---
  duration_ms: 5.397647
  type: 'test'
  ...
# Subtest: native wc.js parity tools cover git, board, package, private_tool, project_tools, screen, win and planning_supersede
ok 1256 - native wc.js parity tools cover git, board, package, private_tool, project_tools, screen, win and planning_supersede
  ---
  duration_ms: 177.518089
  type: 'test'
  ...
# Subtest: agy ACP runner classifies refusal streaks, reset, deny, interrupt, context gate, non-retried turns and replay
ok 1257 - agy ACP runner classifies refusal streaks, reset, deny, interrupt, context gate, non-retried turns and replay
  ---
  duration_ms: 783.178599
  type: 'test'
  ...
# Preparing worktree (detached HEAD b1fbb39)
# Subtest: agy first-prompt steering names only admitted profile tools for immediate and delayed starts while Kimi is unchanged
ok 1258 - agy first-prompt steering names only admitted profile tools for immediate and delayed starts while Kimi is unchanged
  ---
  duration_ms: 1365.472547
  type: 'test'
  ...
# Subtest: protocol marks zero-output completed turns with emptyOutput and completion surfaces native_empty_output, native_missing_report, and Kimi refusal label
ok 1259 - protocol marks zero-output completed turns with emptyOutput and completion surfaces native_empty_output, native_missing_report, and Kimi refusal label
  ---
  duration_ms: 1.117394
  type: 'test'
  ...
# Subtest: standalone lead-started non-Codex verifier receives sandbox-verifier and wheelchair_check when sandbox is configured
ok 1260 - standalone lead-started non-Codex verifier receives sandbox-verifier and wheelchair_check when sandbox is configured
  ---
  duration_ms: 347.86619
  type: 'test'
  ...
# Subtest: steer acceptance is returned once after journaling and never after settlement
ok 1261 - steer acceptance is returned once after journaling and never after settlement
  ---
  duration_ms: 0.77125
  type: 'test'
  ...
# Subtest: reply-due follows disposition text, call start order, turn boundaries and the nudge limit
ok 1262 - reply-due follows disposition text, call start order, turn boundaries and the nudge limit
  ---
  duration_ms: 5.854413
  type: 'test'
  ...
# Subtest: text-reporting adapter signals one reminder for an accepted steer and none for a late receipt
ok 1263 - text-reporting adapter signals one reminder for an accepted steer and none for a late receipt
  ---
  duration_ms: 1.664694
  type: 'test'
  ...
# Subtest: reply-due bounds text by bytes and preserves structured tool results
ok 1264 - reply-due bounds text by bytes and preserves structured tool results
  ---
  duration_ms: 1.02107
  type: 'test'
  ...
# Subtest: a condensed reply answers the steer before it and not a later one
ok 1265 - a condensed reply answers the steer before it and not a later one
  ---
  duration_ms: 0.166209
  type: 'test'
  ...
# Subtest: parallel large dynamic tool replies queue across stdin backpressure instead of faulting the runner
ok 1266 - parallel large dynamic tool replies queue across stdin backpressure instead of faulting the runner
  ---
  duration_ms: 290.832461
  type: 'test'
  ...
# Subtest: native lead retains document, shell and restart access across a branch rename
ok 1267 - native lead retains document, shell and restart access across a branch rename
  ---
  duration_ms: 642.353774
  type: 'test'
  ...
# warning: could not open directory 'docs/plans/two/': No such file or directory
# Subtest: released plan permits a new round document
ok 1268 - released plan permits a new round document
  ---
  duration_ms: 280.223163
  type: 'test'
  ...
# Subtest: thread document scope follows the lead, not helpers or fixed plans
ok 1269 - thread document scope follows the lead, not helpers or fixed plans
  ---
  duration_ms: 2.259936
  type: 'test'
  ...
# Subtest: lead round tool posts its exact start request
ok 1270 - lead round tool posts its exact start request
  ---
  duration_ms: 2.016269
  type: 'test'
  ...
# Subtest: lead document instructions describe the round slug lifetime
ok 1271 - lead document instructions describe the round slug lifetime
  ---
  duration_ms: 0.288835
  type: 'test'
  ...
# Subtest: native agents see the base branch in the session list and send bases like shell commands
ok 1272 - native agents see the base branch in the session list and send bases like shell commands
  ---
  duration_ms: 2.169924
  type: 'test'
  ...
# Subtest: codex native roster counts provider frames but excludes submission acknowledgements and echoes
ok 1273 - codex native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 264.861837
  type: 'test'
  ...
# Subtest: claude native roster counts provider frames but excludes submission acknowledgements and echoes
ok 1274 - claude native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 282.213192
  type: 'test'
  ...
# Subtest: pi native roster counts provider frames but excludes submission acknowledgements and echoes
ok 1275 - pi native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 283.367797
  type: 'test'
  ...
# Subtest: kimi native roster counts provider frames but excludes submission acknowledgements and echoes
ok 1276 - kimi native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 280.865165
  type: 'test'
  ...
# Subtest: agy native roster counts provider frames but excludes submission acknowledgements and echoes
ok 1277 - agy native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 317.860552
  type: 'test'
  ...
# Subtest: a fresh legacy runner without a provider clock publishes neither timestamp
ok 1278 - a fresh legacy runner without a provider clock publishes neither timestamp
  ---
  duration_ms: 9.01587
  type: 'test'
  ...
# Subtest: report steer is journalled once and its flag participates in the payload hash
ok 1279 - report steer is journalled once and its flag participates in the payload hash
  ---
  duration_ms: 1.027652
  type: 'test'
  ...
# Subtest: report steer respects stale turn, handoff, permission and follow gates before writes
ok 1280 - report steer respects stale turn, handoff, permission and follow gates before writes
  ---
  duration_ms: 1.124147
  type: 'test'
  ...
# Subtest: lead admits non-user steering only with report true
ok 1281 - lead admits non-user steering only with report true
  ---
  duration_ms: 0.71887
  type: 'test'
  ...
# Subtest: an accepted report leaves the user reminder and its current count alone
ok 1282 - an accepted report leaves the user reminder and its current count alone
  ---
  duration_ms: 0.648574
  type: 'test'
  ...
# Subtest: Pi reviewer reads an attachment through its saved read grant and never receives the shell
ok 1283 - Pi reviewer reads an attachment through its saved read grant and never receives the shell
  ---
  duration_ms: 488.52028
  type: 'test'
  ...
# Subtest: a steer write wakes the first shell poll and every open wait while the job runs on
ok 1284 - a steer write wakes the first shell poll and every open wait while the job runs on
  ---
  duration_ms: 410.041553
  type: 'test'
  ...
# Subtest: a latched shell wake is consumed once and cleared at turn settlement
ok 1285 - a latched shell wake is consumed once and cleared at turn settlement
  ---
  duration_ms: 115.277369
  type: 'test'
  ...
# Subtest: stopping a shell job whose group Darwin refuses to signal does not crash the runner
ok 1286 - stopping a shell job whose group Darwin refuses to signal does not crash the runner
  ---
  duration_ms: 574.832238
  type: 'test'
  ...
# Subtest: repeated report notice keys do not wake again and new keys do
ok 1287 - repeated report notice keys do not wake again and new keys do
  ---
  duration_ms: 374.074407
  type: 'test'
  ...
# Subtest: a report notice arriving during an open shell wait appears in that result
ok 1288 - a report notice arriving during an open shell wait appears in that result
  ---
  duration_ms: 336.565193
  type: 'test'
  ...
# Subtest: report waiting line also works without reportsText and clears after settlement
ok 1289 - report waiting line also works without reportsText and clears after settlement
  ---
  duration_ms: 263.864952
  type: 'test'
  ...
# Subtest: Codex invalid-request steer refusal clears inflight and other failures stay uncertain
ok 1290 - Codex invalid-request steer refusal clears inflight and other failures stay uncertain
  ---
  duration_ms: 445.239109
  type: 'test'
  ...
# Subtest: lead receipt distinguishes live missing rows from old runner and saved journal answers
ok 1291 - lead receipt distinguishes live missing rows from old runner and saved journal answers
  ---
  duration_ms: 226.560261
  type: 'test'
  ...
# Subtest: Pi steer that starts a new run opens and settles a new runner turn
ok 1292 - Pi steer that starts a new run opens and settles a new runner turn
  ---
  duration_ms: 245.941781
  type: 'test'
  ...
# Subtest: Pi steer whose queued reply arrives late is accepted on the settled turn
ok 1293 - Pi steer whose queued reply arrives late is accepted on the settled turn
  ---
  duration_ms: 204.998989
  type: 'test'
  ...
# Subtest: Pi failed steer is refused on the active turn
ok 1294 - Pi failed steer is refused on the active turn
  ---
  duration_ms: 202.675199
  type: 'test'
  ...
# Subtest: report notice HTTP route requires hub authorization and exact launch and turn
ok 1295 - report notice HTTP route requires hub authorization and exact launch and turn
  ---
  duration_ms: 218.681722
  type: 'test'
  ...
# Subtest: runner capabilities advertise notices for all adapters and report steering only with steer
ok 1296 - runner capabilities advertise notices for all adapters and report steering only with steer
  ---
  duration_ms: 404.208096
  type: 'test'
  ...
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: native project tool eligibility follows role and full grant
ok 1297 - native project tool eligibility follows role and full grant
  ---
  duration_ms: 2487.072591
  type: 'test'
  ...
# wc-example-lead: project tools: project tool servers need Codex 0.180.0 or newer
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# wc-example-worker: project tools: project tool servers need Claude Code 2.1.358 or newer
# Subtest: old native provider versions keep their warnings after another provider starts
ok 1298 - old native provider versions keep their warnings after another provider starts
  ---
  duration_ms: 430.970587
  type: 'test'
  ...
# wc-example-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: native Claude bridge includes a keyed script
ok 1299 - native Claude bridge includes a keyed script
  ---
  duration_ms: 298.223658
  type: 'test'
  ...
# wc-example-lead: project tools: removed environment names: CODEX_FIXTURE_SIGNIN, CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: native launch prepares project servers and filters their inherited environment
ok 1300 - native launch prepares project servers and filters their inherited environment
  ---
  duration_ms: 247.110581
  type: 'test'
  ...
# Subtest: native Claude receives project servers on an unlinked descriptor
ok 1301 - native Claude receives project servers on an unlinked descriptor
  ---
  duration_ms: 409.092305
  type: 'test'
  ...
# wc-example-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# Subtest: native Codex resends the same project servers after manual control
ok 1302 - native Codex resends the same project servers after manual control
  ---
  duration_ms: 2057.001035
  type: 'test'
  ...
# wc-example-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: native Claude aliases a project server named wheelchair without displacing its own tools
ok 1303 - native Claude aliases a project server named wheelchair without displacing its own tools
  ---
  duration_ms: 429.902625
  type: 'test'
  ...
# wc-example-lead: project tools: tool rejected: left out because it references removed environment variable CLAUDE_FIXTURE_SIGNIN
# wc-example-lead: project tools: held back HELD_KEY: also used in a command, args or URL
# wc-example-lead: project tools: removed environment names: CLAUDE_FIXTURE_SIGNIN, WHEELCHAIR_SESSION_TOKEN
# Subtest: native server environment filters sign-in references and surviving keys
ok 1304 - native server environment filters sign-in references and surviving keys
  ---
  duration_ms: 525.376792
  type: 'test'
  ...
# wc-example-kimi: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# wc-example-pi: project tools: project tools aren't supported on Pi yet; this agent runs without them
# wc-example-pi: project tools: removed environment names: OPENROUTER_API_KEY, WHEELCHAIR_SESSION_TOKEN
# Subtest: Kimi and Pi retain warnings and expose pinned shared scripts through wc tool list
ok 1305 - Kimi and Pi retain warnings and expose pinned shared scripts through wc tool list
  ---
  duration_ms: 2129.296015
  type: 'test'
  ...
# wc-example-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: delayed native lead initialization includes tool lines and verifies the role digest
ok 1306 - delayed native lead initialization includes tool lines and verifies the role digest
  ---
  duration_ms: 373.171597
  type: 'test'
  ...
# wc-example-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# wc-example-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: Antigravity names only bridge scripts exceeding its direct-call limit
ok 1307 - Antigravity names only bridge scripts exceeding its direct-call limit
  ---
  duration_ms: 632.045526
  type: 'test'
  ...
# wc-example-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# wc-example-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: native Claude and Antigravity offer resource tools only with loaded servers
ok 1308 - native Claude and Antigravity offer resource tools only with loaded servers
  ---
  duration_ms: 1101.411529
  type: 'test'
  ...
# wc-example-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: ACP startup deadline extends only when a project server is sent
ok 1309 - ACP startup deadline extends only when a project server is sent
  ---
  duration_ms: 2715.545769
  type: 'test'
  ...
# Subtest: machine version refusals agree with adapter admission for each native provider
ok 1310 - machine version refusals agree with adapter admission for each native provider
  ---
  duration_ms: 82.14464
  type: 'test'
  ...
# Subtest: owner distinguishes stopped startup from an unconfirmed startup
ok 1311 - owner distinguishes stopped startup from an unconfirmed startup
  ---
  duration_ms: 32.945956
  type: 'test'
  ...
# Subtest: a definite build startup failure settles its saved receipt
ok 1312 - a definite build startup failure settles its saved receipt
  ---
  duration_ms: 8.970733
  type: 'test'
  ...
# Subtest: a replacement verifier stopped while starting keeps its retired receipt
ok 1313 - a replacement verifier stopped while starting keeps its retired receipt
  ---
  duration_ms: 8.883996
  type: 'test'
  ...
# Subtest: a replacement verifier stopped while starting keeps its starting receipt
ok 1314 - a replacement verifier stopped while starting keeps its starting receipt
  ---
  duration_ms: 7.906201
  type: 'test'
  ...
# Subtest: native tool reasons are filtered before truncation and uncertain writes are stable
ok 1315 - native tool reasons are filtered before truncation and uncertain writes are stable
  ---
  duration_ms: 4.493132
  type: 'test'
  ...
# Subtest: uncertain tool replies and disposition reminders preserve their evidence
ok 1316 - uncertain tool replies and disposition reminders preserve their evidence
  ---
  duration_ms: 27.630478
  type: 'test'
  ...
# Subtest: Codex MCP and Pi relay native tool failure text
ok 1317 - Codex MCP and Pi relay native tool failure text
  ---
  duration_ms: 132.784808
  type: 'test'
  ...
# Subtest: an unanswered steer releases its slot when its turn settles
ok 1318 - an unanswered steer releases its slot when its turn settles
  ---
  duration_ms: 0.846604
  type: 'test'
  ...
# Subtest: uncertain input receipt reports its own settled turn from the saved journal
ok 1319 - uncertain input receipt reports its own settled turn from the saved journal
  ---
  duration_ms: 8.59892
  type: 'test'
  ...
# Subtest: a silent Codex steer cannot block the prompt after that turn settles
ok 1320 - a silent Codex steer cannot block the prompt after that turn settles
  ---
  duration_ms: 249.444876
  type: 'test'
  ...
# Subtest: settle-start confirms a running native owner without a saved session in one call
ok 1321 - settle-start confirms a running native owner without a saved session in one call
  ---
  duration_ms: 385.815134
  type: 'test'
  ...
# Subtest: settle-start returns unknown promptly when a running native owner never confirms stop
ok 1322 - settle-start returns unknown promptly when a running native owner never confirms stop
  ---
  duration_ms: 335.061978
  type: 'test'
  ...
# Subtest: login shell adds interactive PATH before service entries
ok 1323 - login shell adds interactive PATH before service entries
  ---
  duration_ms: 145.867621
  type: 'test'
  ...
# Subtest: login output outside markers is ignored with and without newlines
ok 1324 - login output outside markers is ignored with and without newlines
  ---
  duration_ms: 287.972452
  type: 'test'
  ...
# Subtest: login read ends with the shell when a startup program keeps its output open
ok 1325 - login read ends with the shell when a startup program keeps its output open
  ---
  duration_ms: 140.786341
  type: 'test'
  ...
# Subtest: failed login keeps service and session environment and warns once without retry
ok 1326 - failed login keeps service and session environment and warns once without retry
  ---
  duration_ms: 170.625366
  type: 'test'
  ...
# Subtest: timed out login kills its process group and warns once
ok 1327 - timed out login kills its process group and warns once
  ---
  duration_ms: 1143.34458
  type: 'test'
  ...
# Subtest: login cannot see the session token and session values override startup files
ok 1328 - login cannot see the session token and session values override startup files
  ---
  duration_ms: 151.657039
  type: 'test'
  ...
# Subtest: concurrent first commands share one login read
ok 1329 - concurrent first commands share one login read
  ---
  duration_ms: 182.469011
  type: 'test'
  ...
# Subtest: old flat shell environment still runs commands
ok 1330 - old flat shell environment still runs commands
  ---
  duration_ms: 54.177677
  type: 'test'
  ...
# Subtest: zsh login reads interactive PATH
ok 1331 - zsh login reads interactive PATH # SKIP zsh is not installed
  ---
  duration_ms: 0.193511
  type: 'test'
  ...
# Subtest: cancelled login starts no command and a later turn reads again
ok 1332 - cancelled login starts no command and a later turn reads again
  ---
  duration_ms: 198.177813
  type: 'test'
  ...
# Subtest: bad login output uses the old environment without retry
ok 1333 - bad login output uses the old environment without retry
  ---
  duration_ms: 155.228312
  type: 'test'
  ...
# Subtest: overlapping commands survive a login shell startup output larger than a pipe buffer
ok 1334 - overlapping commands survive a login shell startup output larger than a pipe buffer
  ---
  duration_ms: 176.451865
  type: 'test'
  ...
# Subtest: session Windows environment overrides the login PATH last
ok 1335 - session Windows environment overrides the login PATH last
  ---
  duration_ms: 146.913337
  type: 'test'
  ...
# Subtest: fault and exit evidence in the machine session list survives a service restart
ok 1336 - fault and exit evidence in the machine session list survives a service restart
  ---
  duration_ms: 231.930757
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39535
# wc-modelcase-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=242 outcome=terminal-refusal
# wc-exitcase-lead: project tools: removed environment names: CODEX_HOME, WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=253 outcome=terminal-refusal
# Subtest: HTTP start returns native model and startup exit refusal codes
ok 1337 - HTTP start returns native model and startup exit refusal codes
  ---
  duration_ms: 656.657061
  type: 'test'
  ...
# Subtest: full-access descriptions name each AI helper and route skill commands through the shell
ok 1338 - full-access descriptions name each AI helper and route skill commands through the shell
  ---
  duration_ms: 0.83954
  type: 'test'
  ...
# Subtest: Claude disables background tasks only in the AI process environment
ok 1339 - Claude disables background tasks only in the AI process environment
  ---
  duration_ms: 378.805701
  type: 'test'
  ...
# Subtest: ACP agent death during compaction preserves the accepted receipt and reply evidence
ok 1340 - ACP agent death during compaction preserves the accepted receipt and reply evidence
  ---
  duration_ms: 209.682949
  type: 'test'
  ...
# Subtest: 1. contradicts: multiline payload that also soft-wraps returns false
ok 1341 - 1. contradicts: multiline payload that also soft-wraps returns false
  ---
  duration_ms: 1.334912
  type: 'test'
  ...
# Subtest: 2. contradicts: soft-wrapped long token returns false
ok 1342 - 2. contradicts: soft-wrapped long token returns false
  ---
  duration_ms: 0.299525
  type: 'test'
  ...
# Subtest: 3. contradicts: visible text ending in ellipsis returns false
ok 1343 - 3. contradicts: visible text ending in ellipsis returns false
  ---
  duration_ms: 0.298663
  type: 'test'
  ...
# Subtest: 4. contradicts: box showing only paste-marker chips returns false
ok 1344 - 4. contradicts: box showing only paste-marker chips returns false
  ---
  duration_ms: 0.245
  type: 'test'
  ...
# Subtest: 5. contradicts: foreign text and mixed own-plus-foreign text return true
ok 1345 - 5. contradicts: foreign text and mixed own-plus-foreign text return true
  ---
  duration_ms: 0.147483
  type: 'test'
  ...
# Subtest: contradicts cleans authored terminal markers on both sides
ok 1346 - contradicts cleans authored terminal markers on both sides
  ---
  duration_ms: 0.183732
  type: 'test'
  ...
# Subtest: 6. contradicts: null, empty, or undefined visible returns false
ok 1347 - 6. contradicts: null, empty, or undefined visible returns false
  ---
  duration_ms: 0.196457
  type: 'test'
  ...
# Subtest: 7. pasteLanded: slow echo, timeout, and flicker reset
ok 1348 - 7. pasteLanded: slow echo, timeout, and flicker reset
  ---
  duration_ms: 0.861122
  type: 'test'
  ...
# Subtest: 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
ok 1349 - 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
  ---
  duration_ms: 1.314222
  type: 'test'
  ...
# Subtest: 9. settled: working, draft present, overlay, full window ok, and mid-window working
ok 1350 - 9. settled: working, draft present, overlay, full window ok, and mid-window working
  ---
  duration_ms: 0.827708
  type: 'test'
  ...
# Subtest: 10. settled with sendNow: working ok in one read; overlay still fails
ok 1351 - 10. settled with sendNow: working ok in one read; overlay still fails
  ---
  duration_ms: 0.291921
  type: 'test'
  ...
# Subtest: 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
ok 1352 - 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
  ---
  duration_ms: 0.902812
  type: 'test'
  ...
# Subtest: 12. mayEnter: precedence order
ok 1353 - 12. mayEnter: precedence order
  ---
  duration_ms: 0.376533
  type: 'test'
  ...
# Subtest: 13. normalize: maps Claude-like observation and overlay observation correctly
ok 1354 - 13. normalize: maps Claude-like observation and overlay observation correctly
  ---
  duration_ms: 0.191658
  type: 'test'
  ...
# Subtest: 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
ok 1355 - 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
  ---
  duration_ms: 0.142624
  type: 'test'
  ...
# Subtest: 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
ok 1356 - 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
  ---
  duration_ms: 0.10931
  type: 'test'
  ...
# Subtest: client activity requires matching text or the recorded chip and no typing lease
ok 1357 - client activity requires matching text or the recorded chip and no typing lease
  ---
  duration_ms: 0.223018
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39835
# Subtest: package relay overwrites calling_session, passes status, and refuses unknown tokens
ok 1358 - package relay overwrites calling_session, passes status, and refuses unknown tokens
  ---
  duration_ms: 212.60428
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38681
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=5 outcome=terminal-refusal
# Subtest: package coordinator prompt layer is ordered and restricted to marked leads
ok 1359 - package coordinator prompt layer is ordered and restricted to marked leads
  ---
  duration_ms: 185.286661
  type: 'test'
  ...
# Subtest: exact pane targets isolate stopped Claude records and redact live Claude output
ok 1360 - exact pane targets isolate stopped Claude records and redact live Claude output
  ---
  duration_ms: 206.749364
  type: 'test'
  ...
# Subtest: reads each personal server file and Claude project and worktree entries
ok 1361 - reads each personal server file and Claude project and worktree entries
  ---
  duration_ms: 24.599324
  type: 'test'
  ...
# Subtest: bad personal files and entries name the source without disclosing values
ok 1362 - bad personal files and entries name the source without disclosing values
  ---
  duration_ms: 2.821274
  type: 'test'
  ...
# Subtest: personal project entries win over project and general entries, and reserved names stay reserved
ok 1363 - personal project entries win over project and general entries, and reserved names stay reserved
  ---
  duration_ms: 16.460646
  type: 'test'
  ...
# Subtest: ACP carries supported personal transports and names skipped transports without values
ok 1364 - ACP carries supported personal transports and names skipped transports without values
  ---
  duration_ms: 0.639878
  type: 'test'
  ...
# Subtest: every AI that Wheelchair passes personal servers to names its sign-in variables
ok 1365 - every AI that Wheelchair passes personal servers to names its sign-in variables
  ---
  duration_ms: 2.896628
  type: 'test'
  ...
# Subtest: each AI keeps its own remote format, switched-off servers and empty file
ok 1366 - each AI keeps its own remote format, switched-off servers and empty file
  ---
  duration_ms: 5.928727
  type: 'test'
  ...
# Subtest: ACP names and skips a server whose limits or settings it cannot pass
ok 1367 - ACP names and skips a server whose limits or settings it cannot pass
  ---
  duration_ms: 0.605221
  type: 'test'
  ...
# Subtest: Pi read-only guard resolves and confines paths for every read tool
ok 1368 - Pi read-only guard resolves and confines paths for every read tool
  ---
  duration_ms: 8.263737
  type: 'test'
  ...
# Subtest: Pi sign-in command, environment and dry-run screens
ok 1369 - Pi sign-in command, environment and dry-run screens
  ---
  duration_ms: 6.417234
  type: 'test'
  ...
# Subtest: Pi login state waits for exit and redacts joined pane
ok 1370 - Pi login state waits for exit and redacts joined pane
  ---
  duration_ms: 13.978663
  type: 'test'
  ...
# Subtest: fake Pi completes a sign-in in an isolated tmux server without touching prefix sibling
ok 1371 - fake Pi completes a sign-in in an isolated tmux server without touching prefix sibling
  ---
  duration_ms: 405.737477
  type: 'test'
  ...
# Subtest: Pi completion handles saved screen, exit marker and missing pane
ok 1372 - Pi completion handles saved screen, exit marker and missing pane
  ---
  duration_ms: 5.587732
  type: 'test'
  ...
# Subtest: joined wrapped Pi key is redacted from pane and state responses
ok 1373 - joined wrapped Pi key is redacted from pane and state responses
  ---
  duration_ms: 13.659932
  type: 'test'
  ...
# Subtest: Pi login prompt must be the last nonempty line
ok 1374 - Pi login prompt must be the last nonempty line
  ---
  duration_ms: 0.22909
  type: 'test'
  ...
# Subtest: Pi spend counts samples, local day boundaries, numeric strings and excludes invalid rows
ok 1375 - Pi spend counts samples, local day boundaries, numeric strings and excludes invalid rows
  ---
  duration_ms: 8.335444
  type: 'test'
  ...
# Subtest: spend route requires hub authorization and lists Pi accounts including signed out
ok 1376 - spend route requires hub authorization and lists Pi accounts including signed out
  ---
  duration_ms: 65.198347
  type: 'test'
  ...
# Subtest: Pi spend deduplicates copied fork entries per account
ok 1377 - Pi spend deduplicates copied fork entries per account
  ---
  duration_ms: 4.178178
  type: 'test'
  ...
# Subtest: Pi maps settled and tool events, redacting errors
ok 1378 - Pi maps settled and tool events, redacting errors
  ---
  duration_ms: 2.638563
  type: 'test'
  ...
# Subtest: real extension posts tool and turn events through hook.sh
ok 1379 - real extension posts tool and turn events through hook.sh
  ---
  duration_ms: 150.571266
  type: 'test'
  ...
# Subtest: service starts Pi, submits a turn, binds its transcript, and forwards extension events
ok 1380 - service starts Pi, submits a turn, binds its transcript, and forwards extension events
  ---
  duration_ms: 726.882139
  type: 'test'
  ...
# Subtest: offline hook spool redacts Pi error before writing and does not emit a limit
ok 1381 - offline hook spool redacts Pi error before writing and does not emit a limit
  ---
  duration_ms: 92.92496
  type: 'test'
  ...
# Subtest: rate limit error forwards failure without account cooldown
ok 1382 - rate limit error forwards failure without account cooldown
  ---
  duration_ms: 19.530106
  type: 'test'
  ...
# Subtest: aborted assistant entry ends interrupted
ok 1383 - aborted assistant entry ends interrupted
  ---
  duration_ms: 0.346295
  type: 'test'
  ...
# Subtest: Pi ignores hook transcript path and binds by session id
ok 1384 - Pi ignores hook transcript path and binds by session id
  ---
  duration_ms: 8.614821
  type: 'test'
  ...
# Subtest: aborted turn without a new assistant emits and forwards a null entry
ok 1385 - aborted turn without a new assistant emits and forwards a null entry
  ---
  duration_ms: 190.082823
  type: 'test'
  ...
# Subtest: missing Pi transcript does not hold a settled hook
ok 1386 - missing Pi transcript does not hold a settled hook
  ---
  duration_ms: 115.983917
  type: 'test'
  ...
# Subtest: Pi redacts every returned turn string and offline tool event
ok 1387 - Pi redacts every returned turn string and offline tool event
  ---
  duration_ms: 102.916923
  type: 'test'
  ...
# Subtest: Pi startup download delivers queued first message after readiness
ok 1388 - Pi startup download delivers queued first message after readiness
  ---
  duration_ms: 2407.896042
  type: 'test'
  ...
# Subtest: Pi startup download delivers queued first message with early readiness and Enter retry
ok 1389 - Pi startup download delivers queued first message with early readiness and Enter retry
  ---
  duration_ms: 1419.766041
  type: 'test'
  ...
# Subtest: Pi remains on the legacy delivery path without leadInput receipt helpers
ok 1390 - Pi remains on the legacy delivery path without leadInput receipt helpers
  ---
  duration_ms: 0.291179
  type: 'test'
  ...
# Subtest: Pi command writes an extension and applies reviewer and account settings
ok 1391 - Pi command writes an extension and applies reviewer and account settings
  ---
  duration_ms: 8.82318
  type: 'test'
  ...
# Subtest: Pi manual resumption requires the current focused empty editor
    # Subtest: offline empty editor
    ok 1 - offline empty editor
      ---
      duration_ms: 0.788413
      type: 'test'
      ...
    # Subtest: scrolled saved editor
    ok 2 - scrolled saved editor
      ---
      duration_ms: 0.470012
      type: 'test'
      ...
    # Subtest: auto-compaction disabled
    ok 3 - auto-compaction disabled
      ---
      duration_ms: 0.246804
      type: 'test'
      ...
    # Subtest: non-reasoning model
    ok 4 - non-reasoning model
      ---
      duration_ms: 0.184804
      type: 'test'
      ...
    # Subtest: unknown context usage and prefixed model
    ok 5 - unknown context usage and prefixed model
      ---
      duration_ms: 0.21911
      type: 'test'
      ...
    # Subtest: whitespace at Home
    ok 6 - whitespace at Home
      ---
      duration_ms: 0.152974
      type: 'test'
      ...
    # Subtest: visible single-line draft
    ok 7 - visible single-line draft
      ---
      duration_ms: 0.232315
      type: 'test'
      ...
    # Subtest: visible draft with cursor at Home
    ok 8 - visible draft with cursor at Home
      ---
      duration_ms: 0.245391
      type: 'test'
      ...
    # Subtest: blank-looking spaces with nonzero cursor
    ok 9 - blank-looking spaces with nonzero cursor
      ---
      duration_ms: 0.26535
      type: 'test'
      ...
    # Subtest: multiple blank editor rows
    ok 10 - multiple blank editor rows
      ---
      duration_ms: 0.194083
      type: 'test'
      ...
    # Subtest: multi-line draft
    ok 11 - multi-line draft
      ---
      duration_ms: 0.105733
      type: 'test'
      ...
    # Subtest: missing top rule
    ok 12 - missing top rule
      ---
      duration_ms: 0.084392
      type: 'test'
      ...
    # Subtest: missing bottom rule
    ok 13 - missing bottom rule
      ---
      duration_ms: 0.082889
      type: 'test'
      ...
    # Subtest: misaligned rules
    ok 14 - misaligned rules
      ---
      duration_ms: 0.133917
      type: 'test'
      ...
    # Subtest: busy border
    ok 15 - busy border
      ---
      duration_ms: 0.096364
      type: 'test'
      ...
    # Subtest: missing cwd
    ok 16 - missing cwd
      ---
      duration_ms: 0.084392
      type: 'test'
      ...
    # Subtest: missing model
    ok 17 - missing model
      ---
      duration_ms: 0.127164
      type: 'test'
      ...
    # Subtest: stale footer followed by overlay
    ok 18 - stale footer followed by overlay
      ---
      duration_ms: 0.091495
      type: 'test'
      ...
    # Subtest: overlay covers editor
    ok 19 - overlay covers editor
      ---
      duration_ms: 0.080895
      type: 'test'
      ...
    # Subtest: overlay covers footer
    ok 20 - overlay covers footer
      ---
      duration_ms: 0.09357
      type: 'test'
      ...
    # Subtest: cursor outside editor
    ok 21 - cursor outside editor
      ---
      duration_ms: 0.075645
      type: 'test'
      ...
    # Subtest: missing cursor
    ok 22 - missing cursor
      ---
      duration_ms: 0.059724
      type: 'test'
      ...
    # Subtest: missing mode
    ok 23 - missing mode
      ---
      duration_ms: 0.111844
      type: 'test'
      ...
    # Subtest: copy mode
    ok 24 - copy mode
      ---
      duration_ms: 0.056659
      type: 'test'
      ...
    # Subtest: height mismatch or history
    ok 25 - height mismatch or history
      ---
      duration_ms: 0.06246
      type: 'test'
      ...
    # Subtest: missing viewport
    ok 26 - missing viewport
      ---
      duration_ms: 0.088841
      type: 'test'
      ...
    # Subtest: missing screen
    ok 27 - missing screen
      ---
      duration_ms: 0.05746
      type: 'test'
      ...
    # Subtest: partial viewport
    ok 28 - partial viewport
      ---
      duration_ms: 0.068822
      type: 'test'
      ...
    1..28
ok 1392 - Pi manual resumption requires the current focused empty editor
  ---
  duration_ms: 7.289687
  type: 'test'
  ...
# Subtest: login status checks presence without returning credentials
ok 1393 - login status checks presence without returning credentials
  ---
  duration_ms: 0.455725
  type: 'test'
  ...
# Subtest: Pi binds by session id and redacts kept lines
ok 1394 - Pi binds by session id and redacts kept lines
  ---
  duration_ms: 20.573147
  type: 'test'
  ...
# Subtest: orphaned Pi pane is marked lost after restart
ok 1395 - orphaned Pi pane is marked lost after restart
  ---
  duration_ms: 13.458666
  type: 'test'
  ...
# Subtest: wrapped key is joined and redacted in agent pane
ok 1396 - wrapped key is joined and redacted in agent pane
  ---
  duration_ms: 5.166604
  type: 'test'
  ...
# Subtest: Pi argv carries --thinking only when the session has an effort
ok 1397 - Pi argv carries --thinking only when the session has an effort
  ---
  duration_ms: 6.469364
  type: 'test'
  ...
# Subtest: Pi role prompts and reviewer tools are passed in argv
ok 1398 - Pi role prompts and reviewer tools are passed in argv
  ---
  duration_ms: 16.03551
  type: 'test'
  ...
# Subtest: Pi busy input border is not ready
ok 1399 - Pi busy input border is not ready
  ---
  duration_ms: 0.346685
  type: 'test'
  ...
# Subtest: Pi ignores usage-like hook events
ok 1400 - Pi ignores usage-like hook events
  ---
  duration_ms: 8.542652
  type: 'test'
  ...
# Subtest: Pi login status ignores the environment key
ok 1401 - Pi login status ignores the environment key
  ---
  duration_ms: 0.421559
  type: 'test'
  ...
# Subtest: registered Pi session survives restart and forwards a later settled hook
ok 1402 - registered Pi session survives restart and forwards a later settled hook
  ---
  duration_ms: 39.199158
  type: 'test'
  ...
# Subtest: Pi waits for every startup download to complete
ok 1403 - Pi waits for every startup download to complete
  ---
  duration_ms: 0.392383
  type: 'test'
  ...
# Subtest: Pi version probe gates old versions and caches by executable mtime
ok 1404 - Pi version probe gates old versions and caches by executable mtime
  ---
  duration_ms: 64.275015
  type: 'test'
  ...
# Subtest: Pi failure notes use the persisted launch version and startup exits have a reason
ok 1405 - Pi failure notes use the persisted launch version and startup exits have a reason
  ---
  duration_ms: 29.300103
  type: 'test'
  ...
# Subtest: Pi launch records tested version across restart and allows newer version
ok 1406 - Pi launch records tested version across restart and allows newer version
  ---
  duration_ms: 83.514002
  type: 'test'
  ...
# Subtest: Pi warns that project tools, including Windows-side ones, are not loaded
ok 1407 - Pi warns that project tools, including Windows-side ones, are not loaded
  ---
  duration_ms: 7.732257
  type: 'test'
  ...
# Subtest: Pi login_observation and tool_observation distinguish signed_in, signed_out, ready, outdated, missing and unknown
ok 1408 - Pi login_observation and tool_observation distinguish signed_in, signed_out, ready, outdated, missing and unknown
  ---
  duration_ms: 48.837994
  type: 'test'
  ...
# Subtest: Pi omits explicit evidence for a leading-zero version while preserving legacy status
ok 1409 - Pi omits explicit evidence for a leading-zero version while preserving legacy status
  ---
  duration_ms: 0.329042
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-1c6abd0faef5.slice
# machine service listening on 127.0.0.1:45065
# Subtest: plan files use committed refs and enforce input and size limits
ok 1410 - plan files use committed refs and enforce input and size limits
  ---
  duration_ms: 547.220472
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-921a1fad5576.slice
# machine service listening on 127.0.0.1:38017
# Subtest: discover names every plan directory the branch added
ok 1411 - discover names every plan directory the branch added
  ---
  duration_ms: 203.429354
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-baca871a9651.slice
# machine service listening on 127.0.0.1:37677
# Subtest: plan files report the committed plan revision, which any PLAN.md change moves
ok 1412 - plan files report the committed plan revision, which any PLAN.md change moves
  ---
  duration_ms: 427.201552
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-7fa4b7014959.slice
# machine service listening on 127.0.0.1:40257
# machine: screen teardown failed: wcscreen-7fa4b7014959-thread.slice
# machine: screen teardown failed: wcscreen-7fa4b7014959-thread.slice
# machine: screen teardown failed: wcscreen-7fa4b7014959-failure.slice
# Subtest: archive keeps selected regular uploads, retries and reserves numbers
ok 1413 - archive keeps selected regular uploads, retries and reserves numbers
  ---
  duration_ms: 252.155301
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-f291d9d15d4f.slice
# machine service listening on 127.0.0.1:39157
# Subtest: mockup checks and reads enforce worktree, commit and branch boundaries
ok 1414 - mockup checks and reads enforce worktree, commit and branch boundaries
  ---
  duration_ms: 646.107231
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44947
# Subtest: planning input admits only a confirmed, saved plan of this thread
ok 1415 - planning input admits only a confirmed, saved plan of this thread
  ---
  duration_ms: 469.023651
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33013
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-2 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=1 outcome=terminal-refusal
# machine service listening on 127.0.0.1:35337
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# Subtest: a single-repo drafter starts detached at the input, may only report, and leaves nothing behind
ok 1416 - a single-repo drafter starts detached at the input, may only report, and leaves nothing behind
  ---
  duration_ms: 518.541609
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37715
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=107 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=62 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-9 elapsed_ms=1 outcome=terminal-refusal
# Subtest: cancelling a start in flight retires it, and a replay joins it
ok 1417 - cancelling a start in flight retires it, and a replay joins it
  ---
  duration_ms: 429.238588
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42137
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=53 outcome=terminal-refusal
# machine service listening on 127.0.0.1:38317
# Subtest: a plain stop, a failed launch and an interrupted start all clean up
ok 1418 - a plain stop, a failed launch and an interrupted start all clean up
  ---
  duration_ms: 679.368802
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36949
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=97 outcome=terminal-refusal
# Subtest: a multi-repo drafter pins every repository at the admitted revisions
ok 1419 - a multi-repo drafter pins every repository at the admitted revisions
  ---
  duration_ms: 884.78765
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38045
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=100 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-2 elapsed_ms=1 outcome=terminal-refusal
# Subtest: archiving settles a start in flight and refuses later ones
ok 1420 - archiving settles a start in flight and refuses later ones
  ---
  duration_ms: 377.869076
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44927
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=99 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=draft-2 elapsed_ms=0 outcome=terminal-refusal
# Subtest: a confirmed Archive retires a draft start in flight, removes its disposable checkout and refuses later ones
ok 1421 - a confirmed Archive retires a draft start in flight, removes its disposable checkout and refuses later ones
  ---
  duration_ms: 432.955228
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41881
# machine service listening on 127.0.0.1:39681
# machine: launch hop=machine-start action=start attempt=draft-1 elapsed_ms=0 outcome=terminal-refusal
# Subtest: native drafter reports against a pinned checkout and retires after machine restart
ok 1422 - native drafter reports against a pinned checkout and retires after machine restart
  ---
  duration_ms: 932.022975
  type: 'test'
  ...
# Subtest: proposal CLI guard accepts documented broker fields and rejects unsafe/credential-bearing payloads without duplicating schema
ok 1423 - proposal CLI guard accepts documented broker fields and rejects unsafe/credential-bearing payloads without duplicating schema
  ---
  duration_ms: 8.194153
  type: 'test'
  ...
# Subtest: CLI private-propose, private-list, and private-call work outside git checkout with actual broker schema and transport bounds
ok 1424 - CLI private-propose, private-list, and private-call work outside git checkout with actual broker schema and transport bounds
  ---
  duration_ms: 1755.663746
  type: 'test'
  ...
# Subtest: MCP private-tool-bridge exposes fixed list/call, discovers new approvals without restart, and preserves actual HTTP outcomes
ok 1425 - MCP private-tool-bridge exposes fixed list/call, discovers new approvals without restart, and preserves actual HTTP outcomes
  ---
  duration_ms: 88.700523
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=5096 outcome=success
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=10238 outcome=success
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=5067 outcome=success
# Subtest: machine service attaches wheelchair-private-tools in empty Linux projects, handles collisions, and skips non-Linux or non-tool roles
ok 1426 - machine service attaches wheelchair-private-tools in empty Linux projects, handles collisions, and skips non-Linux or non-tool roles
  ---
  duration_ms: 20653.582779
  type: 'test'
  ...
# Subtest: sandboxed Codex MCP bridge connects to protected Unix socket fixture for list and call
ok 1427 - sandboxed Codex MCP bridge connects to protected Unix socket fixture for list and call
  ---
  duration_ms: 149.720987
  type: 'test'
  ...
# Subtest: POST /v1/private-secret enforces hub-only auth, allowlisted outputs, metadata, credential rejection, and fail-closed behavior
ok 1428 - POST /v1/private-secret enforces hub-only auth, allowlisted outputs, metadata, credential rejection, and fail-closed behavior
  ---
  duration_ms: 162.099489
  type: 'test'
  ...
# Subtest: POST /v1/agent/cards enforces lead-only status-only private_secret schema, rejects credentials before spooling, and preserves stable delivery_id
ok 1429 - POST /v1/agent/cards enforces lead-only status-only private_secret schema, rejects credentials before spooling, and preserves stable delivery_id
  ---
  duration_ms: 160.085926
  type: 'test'
  ...
# Subtest: validateBrokerOutcome sanitizes refused reason_code and display metadata, and validateHubRequest rejects replaces_exposed_key
ok 1430 - validateBrokerOutcome sanitizes refused reason_code and display metadata, and validateHubRequest rejects replaces_exposed_key
  ---
  duration_ms: 0.626823
  type: 'test'
  ...
# Subtest: references, reservations and held-back names
ok 1431 - references, reservations and held-back names
  ---
  duration_ms: 3.495598
  type: 'test'
  ...
# Subtest: key store is private, revisioned and cleans failed temporary writes
ok 1432 - key store is private, revisioned and cleans failed temporary writes
  ---
  duration_ms: 11.49174
  type: 'test'
  ...
# Subtest: identity is shared by alias and git worktree
ok 1433 - identity is shared by alias and git worktree
  ---
  duration_ms: 30.628873
  type: 'test'
  ...
# Subtest: command timeout kills the child
ok 1434 - command timeout kills the child
  ---
  duration_ms: 103.461758
  type: 'test'
  ...
# wc-one-worker: project tools: held back HOLD: also used in a command, args or URL
# wc-two-worker: project tools: local: skipped on Codex: it uses ${...} that Codex cannot pass through
# wc-two-worker: project tools: held back HOLD: also used in a command, args or URL
# wc-four-worker: project tools: local: skipped on Antigravity: uses ${...} that Antigravity cannot pass through
# Subtest: session launcher passes only selected keys outside recorded commands
ok 1435 - session launcher passes only selected keys outside recorded commands
  ---
  duration_ms: 337.985022
  type: 'test'
  ...
# Subtest: launcher safely passes shell special names and removes the file
ok 1436 - launcher safely passes shell special names and removes the file
  ---
  duration_ms: 73.028641
  type: 'test'
  ...
# Subtest: launcher errors are fixed messages and remove the file
ok 1437 - launcher errors are fixed messages and remove the file
  ---
  duration_ms: 102.805077
  type: 'test'
  ...
# Subtest: an invalid executable cannot leak key values in startup errors
ok 1438 - an invalid executable cannot leak key values in startup errors
  ---
  duration_ms: 35.582277
  type: 'test'
  ...
# Subtest: nested and unbalanced substitutions hold back every referenced name
ok 1439 - nested and unbalanced substitutions hold back every referenced name
  ---
  duration_ms: 0.722115
  type: 'test'
  ...
# Subtest: an sse tool header key is a key reference
ok 1440 - an sse tool header key is a key reference
  ---
  duration_ms: 0.475302
  type: 'test'
  ...
# Subtest: folder tool value usability boundaries
ok 1441 - folder tool value usability boundaries
  ---
  duration_ms: 0.322319
  type: 'test'
  ...
# Subtest: listKeyValues includes unlisted stores and rejects invalid stores
ok 1442 - listKeyValues includes unlisted stores and rejects invalid stores
  ---
  duration_ms: 3.596021
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36961
# Subtest: 1. /v1/status and a new project-lead session report follow_update_protocol: 2
ok 1443 - 1. /v1/status and a new project-lead session report follow_update_protocol: 2
  ---
  duration_ms: 358.741471
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43261
# Subtest: 2. plain follow submit accepted on v1 and v2 sessions; delegated submit refused on v1 session
ok 1444 - 2. plain follow submit accepted on v1 and v2 sessions; delegated submit refused on v1 session
  ---
  duration_ms: 91.425702
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38475
# Subtest: 3. enrolled receipt stores follow_update_delegated, keeps it on retry, and returns 409 on conflict
ok 1445 - 3. enrolled receipt stores follow_update_delegated, keeps it on retry, and returns 409 on conflict
  ---
  duration_ms: 121.337879
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36401
# Subtest: 4. legacy receipt stores follow_update_delegated, keeps it on duplicate, and returns 409 on conflict
ok 1446 - 4. legacy receipt stores follow_update_delegated, keeps it on duplicate, and returns 409 on conflict
  ---
  duration_ms: 706.59579
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41753
# Subtest: 5. legacy delegated receipt with queued attachment stays read-only until transcript consumption
ok 1447 - 5. legacy delegated receipt with queued attachment stays read-only until transcript consumption
  ---
  duration_ms: 79.071647
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35045
# Subtest: 6. followUpdateFenceMode handles none, read-only variants, delegated, and synchronous settlement
ok 1448 - 6. followUpdateFenceMode handles none, read-only variants, delegated, and synchronous settlement
  ---
  duration_ms: 94.049346
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39879
# Subtest: 7. caller-supplied follow_update_submit_id is stripped in none/read-only and stamped in delegated mode
ok 1449 - 7. caller-supplied follow_update_submit_id is stripped in none/read-only and stamped in delegated mode
  ---
  duration_ms: 82.99267
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34199
# Subtest: 8. read-only allowlist permits delegations and memory, refuses message; delegated refuses consult-reply
ok 1450 - 8. read-only allowlist permits delegations and memory, refuses message; delegated refuses consult-reply
  ---
  duration_ms: 71.554933
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33783
# Subtest: 9. delegated cards relay question synchronously with stamped id, refuse file, and 503 without spooling when hub is down
ok 1451 - 9. delegated cards relay question synchronously with stamped id, refuse file, and 503 without spooling when hub is down
  ---
  duration_ms: 82.777237
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44069
# Subtest: 10. /v1/agent/session allows list in any mode, allows start with fence none, and blocks start/stop during follow-update turn
ok 1452 - 10. /v1/agent/session allows list in any mode, allows start with fence none, and blocks start/stop during follow-update turn
  ---
  duration_ms: 80.077847
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46215
# Subtest: 11. project_lead_helper agent may call only /v1/agent/hooks
ok 1453 - 11. project_lead_helper agent may call only /v1/agent/hooks
  ---
  duration_ms: 76.130854
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34609
# Subtest: 12. helper single-repo and multi-repo launch borrow project-lead folder with created_worktree: false and stop preserves it
ok 1454 - 12. helper single-repo and multi-repo launch borrow project-lead folder with created_worktree: false and stop preserves it
  ---
  duration_ms: 661.959398
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35817
# Subtest: 13. helper gets no project tools or .mcp.json
ok 1455 - 13. helper gets no project tools or .mcp.json
  ---
  duration_ms: 286.972856
  type: 'test'
  ...
# Subtest: 14. claude, pi, codex helper argv carry read-only flags; kimi and agy refuse with 400
ok 1456 - 14. claude, pi, codex helper argv carry read-only flags; kimi and agy refuse with 400
  ---
  duration_ms: 8.519487
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43373
# Subtest: schedule conflict fields relay unchanged to the agent
ok 1457 - schedule conflict fields relay unchanged to the agent
  ---
  duration_ms: 69.61476
  type: 'test'
  ...
# Subtest: native project-lead tools list wheelchair_card with exactly four kinds; other profiles do not gain it
ok 1458 - native project-lead tools list wheelchair_card with exactly four kinds; other profiles do not gain it
  ---
  duration_ms: 2.604948
  type: 'test'
  ...
# Subtest: native project-lead wheelchair_card rejects other kinds and machine-owned fields locally with no network request
ok 1459 - native project-lead wheelchair_card rejects other kinds and machine-owned fields locally with no network request
  ---
  duration_ms: 8.034958
  type: 'test'
  ...
# Subtest: native project-lead wheelchair_card reports posted, queued, resolved, retracted, already-recorded and unconfirmed only from the answer
ok 1460 - native project-lead wheelchair_card reports posted, queued, resolved, retracted, already-recorded and unconfirmed only from the answer
  ---
  duration_ms: 13.884341
  type: 'test'
  ...
# Subtest: native project-lead wheelchair_card answers unconfirmed, not a tool failure, when the relay cannot prove delivery
ok 1461 - native project-lead wheelchair_card answers unconfirmed, not a tool failure, when the relay cannot prove delivery
  ---
  duration_ms: 6.777715
  type: 'test'
  ...
# Subtest: native project-lead wheelchair_card reports unknown when the session shuts down mid-request
ok 1462 - native project-lead wheelchair_card reports unknown when the session shuts down mid-request
  ---
  duration_ms: 0.869759
  type: 'test'
  ...
# Subtest: an ordinary lead wheelchair_card answered 503 reports unknown
ok 1463 - an ordinary lead wheelchair_card answered 503 reports unknown
  ---
  duration_ms: 0.65656
  type: 'test'
  ...
# Subtest: native project-lead thread forwards thread-overview; assistant thread still forwards thread
ok 1464 - native project-lead thread forwards thread-overview; assistant thread still forwards thread
  ---
  duration_ms: 0.9902
  type: 'test'
  ...
# Subtest: native project-lead lists and forwards save-idea, board-move, board-group, edit-stub, memory-save and memory-correct
ok 1465 - native project-lead lists and forwards save-idea, board-move, board-group, edit-stub, memory-save and memory-correct
  ---
  duration_ms: 2.518071
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40699
# Subtest: native project-lead card posts a question in a delegated follow update with the stamped id, is refused read-only, and resolves in a later ordinary turn
ok 1466 - native project-lead card posts a question in a delegated follow update with the stamped id, is refused read-only, and resolves in a later ordinary turn
  ---
  duration_ms: 78.675896
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37109
# Subtest: thread-overview passes the project-lead relay in a delegated follow update and is refused for a helper, like thread
ok 1467 - thread-overview passes the project-lead relay in a delegated follow update and is refused for a helper, like thread
  ---
  duration_ms: 85.596537
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38641
# Subtest: thread-overview passes the project-lead relay in a read-only follow update, like thread
ok 1468 - thread-overview passes the project-lead relay in a read-only follow update, like thread
  ---
  duration_ms: 69.920717
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36663
# Subtest: agent authorization refusals preserve their reasons before reaching the hub
ok 1469 - agent authorization refusals preserve their reasons before reaching the hub
  ---
  duration_ms: 78.869298
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33339
# Subtest: project lead clone refreshes, contains local branches, and enforces its agent fence
ok 1470 - project lead clone refreshes, contains local branches, and enforces its agent fence
  ---
  duration_ms: 459.9652
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41657
# Subtest: new project lead conversation gets a fresh read-only copy and memory lookup prompt
ok 1471 - new project lead conversation gets a fresh read-only copy and memory lookup prompt
  ---
  duration_ms: 249.683373
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41487
# Subtest: refresh selects local defaults and current branch, and rejects an unborn repository
ok 1472 - refresh selects local defaults and current branch, and rejects an unborn repository
  ---
  duration_ms: 541.075337
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36893
# Subtest: refresh keeps the fetched upstream tip during an origin outage
ok 1473 - refresh keeps the fetched upstream tip during an origin outage
  ---
  duration_ms: 182.845461
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42937
# Subtest: default tip falls back to main
ok 1474 - default tip falls back to main
  ---
  duration_ms: 153.07694
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41495
# Subtest: default tip falls back to master
ok 1475 - default tip falls back to master
  ---
  duration_ms: 162.623359
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36311
# Subtest: default tip falls back to topic
ok 1476 - default tip falls back to topic
  ---
  duration_ms: 147.663442
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46253
# Subtest: upstream default wins over a different local default
ok 1477 - upstream default wins over a different local default
  ---
  duration_ms: 198.89647
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34107
# Subtest: origin HEAD chooses trunk over local main
ok 1478 - origin HEAD chooses trunk over local main
  ---
  duration_ms: 198.773905
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39001
# Subtest: start reuses and cleans clone and blocks pushing
ok 1479 - start reuses and cleans clone and blocks pushing
  ---
  duration_ms: 262.359495
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44759
# Subtest: start survives unreachable origin and missing remote default
ok 1480 - start survives unreachable origin and missing remote default
  ---
  duration_ms: 180.434215
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33843
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=40 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: start rejects unborn project and forbidden fields and root path
ok 1481 - start rejects unborn project and forbidden fields and root path
  ---
  duration_ms: 118.732088
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39011
# Subtest: project lead relay and agent fence use the authenticated session
ok 1482 - project lead relay and agent fence use the authenticated session
  ---
  duration_ms: 237.795631
  type: 'test'
  ...
# machine service listening on 127.0.0.1:32827
# machine: paste_unconfirmed
# Subtest: project lead records unrestricted Codex mode
ok 1483 - project lead records unrestricted Codex mode
  ---
  duration_ms: 294.998233
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44537
# Subtest: account switch relaunches in the clone without project tools
ok 1484 - account switch relaunches in the clone without project tools
  ---
  duration_ms: 305.510014
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40875
# Subtest: account switch accepts normalized project_dir when session recorded a trailing slash
ok 1485 - account switch accepts normalized project_dir when session recorded a trailing slash
  ---
  duration_ms: 208.191857
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39819
# Subtest: remote lacking the default branch uses the local default
ok 1486 - remote lacking the default branch uses the local default
  ---
  duration_ms: 198.08373
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43785
# Subtest: Claude project lead excludes project settings and MCP discovery
ok 1487 - Claude project lead excludes project settings and MCP discovery
  ---
  duration_ms: 184.081833
  type: 'test'
  ...
# Subtest: Codex project lead disables project config by marking the clone untrusted
ok 1488 - Codex project lead disables project config by marking the clone untrusted
  ---
  duration_ms: 0.413935
  type: 'test'
  ...
# Subtest: Pi project lead ignores project inputs
ok 1489 - Pi project lead ignores project inputs
  ---
  duration_ms: 6.116476
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38617
# Subtest: refresh applies exclusions to an older clone and keeps committed config readable through git
ok 1490 - refresh applies exclusions to an older clone and keeps committed config readable through git
  ---
  duration_ms: 164.484188
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35031
# Subtest: refresh keeps all ordinary files when there are no excluded paths
ok 1491 - refresh keeps all ordinary files when there are no excluded paths
  ---
  duration_ms: 150.547676
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43577
# Subtest: refresh removes modified and untracked excluded paths before detached checkout
ok 1492 - refresh removes modified and untracked excluded paths before detached checkout
  ---
  duration_ms: 177.283417
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37735
# Subtest: follow_update_protocol: 2 is advertised on status and pinned on project-lead start while hiding private fields
ok 1493 - follow_update_protocol: 2 is advertised on status and pinned on project-lead start while hiding private fields
  ---
  duration_ms: 277.977683
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33693
# Subtest: Pi legacy follow_update requires transcript receipt, enforces authority fence without spooling, and reopens after exact turn end
ok 1494 - Pi legacy follow_update requires transcript receipt, enforces authority fence without spooling, and reopens after exact turn end
  ---
  duration_ms: 326.296338
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37785
# Subtest: Pi legacy follow_update handles dropped input as no_effect and allows retry with same submit_id
ok 1495 - Pi legacy follow_update handles dropped input as no_effect and allows retry with same submit_id
  ---
  duration_ms: 190.658893
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33657
# Subtest: Pi legacy follow_update releases claim on write failure, ignores historical protected_submits, and preserves holds
ok 1496 - Pi legacy follow_update releases claim on write failure, ignores historical protected_submits, and preserves holds
  ---
  duration_ms: 210.152177
  type: 'test'
  ...
# Subtest: wc.js CLI supports project-lead follow, unfollow, follows, and follow-history with --generation and --operation
ok 1497 - wc.js CLI supports project-lead follow, unfollow, follows, and follow-history with --generation and --operation
  ---
  duration_ms: 2.461413
  type: 'test'
  ...
# Subtest: translates only transport fields into private plugin file descriptions
ok 1498 - translates only transport fields into private plugin file descriptions
  ---
  duration_ms: 2.816936
  type: 'test'
  ...
# Subtest: skips unsupported entries in precedence order without exposing values
ok 1499 - skips unsupported entries in precedence order without exposing values
  ---
  duration_ms: 0.722998
  type: 'test'
  ...
# Subtest: skips a reader-marked duplicate header without a plugin
ok 1500 - skips a reader-marked duplicate header without a plugin
  ---
  duration_ms: 0.309204
  type: 'test'
  ...
# Subtest: folder entries alone create the plugin and are loaded
ok 1501 - folder entries alone create the plugin and are loaded
  ---
  duration_ms: 0.640469
  type: 'test'
  ...
# Subtest: launch fix-up supplies argv and falls back on failure, timeout and malformed output
ok 1502 - launch fix-up supplies argv and falls back on failure, timeout and malformed output
  ---
  duration_ms: 1022.153584
  type: 'test'
  ...
# Subtest: native Antigravity translates project servers and filters removed names
ok 1503 - native Antigravity translates project servers and filters removed names
  ---
  duration_ms: 24.376595
  type: 'test'
  ...
# Subtest: missing project tools leave the existing command unchanged
ok 1504 - missing project tools leave the existing command unchanged
  ---
  duration_ms: 3.0804
  type: 'test'
  ...
# Subtest: Codex project overrides keep their order under both approved hook configurations
ok 1505 - Codex project overrides keep their order under both approved hook configurations
  ---
  duration_ms: 1.77729
  type: 'test'
  ...
# Subtest: translates stdio and http servers in order
ok 1506 - translates stdio and http servers in order
  ---
  duration_ms: 2.023633
  type: 'test'
  ...
# Subtest: reviewer receives neither overrides nor warnings
ok 1507 - reviewer receives neither overrides nor warnings
  ---
  duration_ms: 0.231354
  type: 'test'
  ...
# Subtest: unsupported expansions skip only their server
ok 1508 - unsupported expansions skip only their server
  ---
  duration_ms: 1.378605
  type: 'test'
  ...
# Subtest: invalid names and headers are warned in priority order on one line
ok 1509 - invalid names and headers are warned in priority order on one line
  ---
  duration_ms: 0.374459
  type: 'test'
  ...
# Subtest: never expands environment secrets into arguments or warnings
ok 1510 - never expands environment secrets into arguments or warnings
  ---
  duration_ms: 0.329883
  type: 'test'
  ...
# Subtest: an http entry with stray stdio-shaped keys does not stop its siblings
ok 1511 - an http entry with stray stdio-shaped keys does not stop its siblings
  ---
  duration_ms: 0.288944
  type: 'test'
  ...
# Subtest: control characters are escaped as TOML, not JSON
ok 1512 - control characters are escaped as TOML, not JSON
  ---
  duration_ms: 0.569683
  type: 'test'
  ...
# Subtest: overrides too large for one command-line argument are dropped as a whole
ok 1513 - overrides too large for one command-line argument are dropped as a whole
  ---
  duration_ms: 2.597024
  type: 'test'
  ...
# Subtest: headers translate by form and every override is redacted
ok 1514 - headers translate by form and every override is redacted
  ---
  duration_ms: 0.611844
  type: 'test'
  ...
# Subtest: header and transport skips follow priority
ok 1515 - header and transport skips follow priority
  ---
  duration_ms: 0.217217
  type: 'test'
  ...
# Subtest: budget counts UTF-8 bytes and names all dropped servers
ok 1516 - budget counts UTF-8 bytes and names all dropped servers
  ---
  duration_ms: 0.214712
  type: 'test'
  ...
# Subtest: skips a reader-marked duplicate header without overrides
ok 1517 - skips a reader-marked duplicate header without overrides
  ---
  duration_ms: 0.210704
  type: 'test'
  ...
# Subtest: exported Codex checks share the command rules
ok 1518 - exported Codex checks share the command rules
  ---
  duration_ms: 0.266943
  type: 'test'
  ...
# Subtest: Windows stdio tools pass the bridge environment on WSL
ok 1519 - Windows stdio tools pass the bridge environment on WSL
  ---
  duration_ms: 0.422631
  type: 'test'
  ...
# Subtest: folder entries respect sandbox, order, budget and validation
ok 1520 - folder entries respect sandbox, order, budget and validation
  ---
  duration_ms: 2.437908
  type: 'test'
  ...
# Subtest: keyless bridge retains legacy arguments and fits the same near-limit Codex budget
ok 1521 - keyless bridge retains legacy arguments and fits the same near-limit Codex budget
  ---
  duration_ms: 15.361075
  type: 'test'
  ...
# Subtest: sandbox options reach stdio folder entries but not HTTP entries
ok 1522 - sandbox options reach stdio folder entries but not HTTP entries
  ---
  duration_ms: 0.506823
  type: 'test'
  ...
# Subtest: researcher receives project overrides with read-only Codex
ok 1523 - researcher receives project overrides with read-only Codex
  ---
  duration_ms: 0.253416
  type: 'test'
  ...
# Subtest: machine-owned private-tools bridge uses separate bounded headroom without exempting unmarked declarations
ok 1524 - machine-owned private-tools bridge uses separate bounded headroom without exempting unmarked declarations
  ---
  duration_ms: 8.973008
  type: 'test'
  ...
# Subtest: Godot alone receives a longer startup timeout for project and folder servers
ok 1525 - Godot alone receives a longer startup timeout for project and folder servers
  ---
  duration_ms: 0.530909
  type: 'test'
  ...
# Subtest: Codex native retains large project configuration and filters removed names
ok 1526 - Codex native retains large project configuration and filters removed names
  ---
  duration_ms: 1.451385
  type: 'test'
  ...
# Subtest: native Codex folder warnings and group cwd match their launch context
ok 1527 - native Codex folder warnings and group cwd match their launch context
  ---
  duration_ms: 0.440194
  type: 'test'
  ...
# Subtest: native Codex keeps terminal Windows, Godot and script bridge settings
ok 1528 - native Codex keeps terminal Windows, Godot and script bridge settings
  ---
  duration_ms: 1.20881
  type: 'test'
  ...
# Subtest: reader accepts sse, validates headers and hashes file bytes
ok 1529 - reader accepts sse, validates headers and hashes file bytes
  ---
  duration_ms: 9.648403
  type: 'test'
  ...
# Subtest: missing file has null hash
ok 1530 - missing file has null hash
  ---
  duration_ms: 1.003696
  type: 'test'
  ...
# Subtest: marks duplicate header keys in kept header objects without marking other paths
ok 1531 - marks duplicate header keys in kept header objects without marking other paths
  ---
  duration_ms: 1.453959
  type: 'test'
  ...
# Subtest: only duplicate headers in the last occurrence at each level count
ok 1532 - only duplicate headers in the last occurrence at each level count
  ---
  duration_ms: 3.644764
  type: 'test'
  ...
# Subtest: deep nesting before or after servers does not stop duplicate detection
ok 1533 - deep nesting before or after servers does not stop duplicate detection
  ---
  duration_ms: 28.218266
  type: 'test'
  ...
# Subtest: omits Windows programs outside WSL without warnings
ok 1534 - omits Windows programs outside WSL without warnings
  ---
  duration_ms: 2.894664
  type: 'test'
  ...
# Subtest: Windows marks validate, deduplicate, and warn only on WSL kernel
ok 1535 - Windows marks validate, deduplicate, and warn only on WSL kernel
  ---
  duration_ms: 2.935002
  type: 'test'
  ...
# Subtest: missing file preserves both adapters and roles
ok 1536 - missing file preserves both adapters and roles
  ---
  duration_ms: 8.294166
  type: 'test'
  ...
# Subtest: valid servers enabled for worker and disabled for reviewer
ok 1537 - valid servers enabled for worker and disabled for reviewer
  ---
  duration_ms: 3.588486
  type: 'test'
  ...
# Subtest: broken documents leave settings unchanged
ok 1538 - broken documents leave settings unchanged
  ---
  duration_ms: 2.50672
  type: 'test'
  ...
# Subtest: invalid entries are disabled independently, including when all are invalid
ok 1539 - invalid entries are disabled independently, including when all are invalid
  ---
  duration_ms: 4.192726
  type: 'test'
  ...
# Subtest: non-regular and oversized files are rejected without opening
ok 1540 - non-regular and oversized files are rejected without opening
  ---
  duration_ms: 4.754734
  type: 'test'
  ...
# Subtest: service start logs warnings only for tool roles
ok 1541 - service start logs warnings only for tool roles
  ---
  duration_ms: 3686.969667
  type: 'test'
  ...
# Subtest: shared document and entry validators report the reader reasons
ok 1542 - shared document and entry validators report the reader reasons
  ---
  duration_ms: 0.455173
  type: 'test'
  ...
# Subtest: Claude adds folder entries alone and beside replacements only when tools are enabled
ok 1543 - Claude adds folder entries alone and beside replacements only when tools are enabled
  ---
  duration_ms: 0.915988
  type: 'test'
  ...
# Subtest: Kimi and Pi warn only for folder servers when tools are enabled
ok 1544 - Kimi and Pi warn only for folder servers when tools are enabled
  ---
  duration_ms: 28.373163
  type: 'test'
  ...
# Subtest: Kimi and Pi native server warnings match terminal warnings
ok 1545 - Kimi and Pi native server warnings match terminal warnings
  ---
  duration_ms: 1.144987
  type: 'test'
  ...
# Subtest: Claude native servers preserve names, filter removed references and enforce version floor
ok 1546 - Claude native servers preserve names, filter removed references and enforce version floor
  ---
  duration_ms: 2.013994
  type: 'test'
  ...
# Subtest: native version floors, defaults and group directories
ok 1547 - native version floors, defaults and group directories
  ---
  duration_ms: 3.041947
  type: 'test'
  ...
# Subtest: native and terminal translations agree on loaded rows and skips
ok 1548 - native and terminal translations agree on loaded rows and skips
  ---
  duration_ms: 10.606984
  type: 'test'
  ...
# Subtest: finds absolute, worktree-relative and PATH programs
ok 1549 - finds absolute, worktree-relative and PATH programs
  ---
  duration_ms: 3.108754
  type: 'test'
  ...
# Subtest: reports missing and non-executable files without exposing commands
ok 1550 - reports missing and non-executable files without exposing commands
  ---
  duration_ms: 0.58851
  type: 'test'
  ...
# Subtest: skips variable commands and non-stdio servers, and accepts null mcp
ok 1551 - skips variable commands and non-stdio servers, and accepts null mcp
  ---
  duration_ms: 0.301669
  type: 'test'
  ...
# Subtest: directories do not count on PATH or as relative commands
ok 1552 - directories do not count on PATH or as relative commands
  ---
  duration_ms: 0.394457
  type: 'test'
  ...
# Subtest: empty and relative PATH entries are based on the worktree
ok 1553 - empty and relative PATH entries are based on the worktree
  ---
  duration_ms: 0.486554
  type: 'test'
  ...
# Subtest: dot-dot after a symlink is resolved by the filesystem
ok 1554 - dot-dot after a symlink is resolved by the filesystem
  ---
  duration_ms: 1.187459
  type: 'test'
  ...
# Subtest: Windows programs respect mount, file type and WSL
ok 1555 - Windows programs respect mount, file type and WSL
  ---
  duration_ms: 0.762513
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-0c65113728e6.slice
# Subtest: project tools launch privately and stale Antigravity files are swept
ok 1556 - project tools launch privately and stale Antigravity files are swept
  ---
  duration_ms: 3778.464038
  type: 'test'
  ...
# Subtest: sweep protects the live underscore record over a stopped dot record
ok 1557 - sweep protects the live underscore record over a stopped dot record
  ---
  duration_ms: 6.964634
  type: 'test'
  ...
# Subtest: sweep protects the live dot record over a stopped underscore record
ok 1558 - sweep protects the live dot record over a stopped underscore record
  ---
  duration_ms: 6.927994
  type: 'test'
  ...
# Subtest: a refused start is retained only for the grace period
ok 1559 - a refused start is retained only for the grace period
  ---
  duration_ms: 8.221004
  type: 'test'
  ...
# Subtest: the newest non-stopped record wins a collision
ok 1560 - the newest non-stopped record wins a collision
  ---
  duration_ms: 7.51486
  type: 'test'
  ...
# Subtest: without records the exact spelling wins, or a lone rewritten name survives
ok 1561 - without records the exact spelling wins, or a lone rewritten name survives
  ---
  duration_ms: 12.310161
  type: 'test'
  ...
# Subtest: non-live entries respect grace and an unknown tmux state removes nothing
ok 1562 - non-live entries respect grace and an unknown tmux state removes nothing
  ---
  duration_ms: 7.348251
  type: 'test'
  ...
# Subtest: built-in and legacy Unity routes share preparation state
ok 1563 - built-in and legacy Unity routes share preparation state
  ---
  duration_ms: 72.040252
  type: 'test'
  ...
# Subtest: Godot built-in route prepares the pinned entry outside WSL
ok 1564 - Godot built-in route prepares the pinned entry outside WSL
  ---
  duration_ms: 16.43702
  type: 'test'
  ...
# Subtest: Godot location route validates and reports unsupported outside WSL
ok 1565 - Godot location route validates and reports unsupported outside WSL
  ---
  duration_ms: 22.137168
  type: 'test'
  ...
# Subtest: native warning rows retain version across starts and reload while terminal rows use command
ok 1566 - native warning rows retain version across starts and reload while terminal rows use command
  ---
  duration_ms: 17.682039
  type: 'test'
  ...
# Subtest: project tool state validates optional native version
ok 1567 - project tool state validates optional native version
  ---
  duration_ms: 0.715533
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a0dbe65b37b0.slice
# Subtest: service PATH drives program checks
ok 1568 - service PATH drives program checks
  ---
  duration_ms: 488.122152
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d4caf8bdee6f.slice
# wc-test-1: project tools: b: skipped on Codex: uses sse, which Codex does not support
# wc-test-2: project tools: x: skipped on Codex: uses sse, which Codex does not support
# wc-test-4: project tools: .mcp.json could not be read: "invalid JSON"
# wc-test-5: project tools: invalid: skipped: not a valid stdio, http or sse entry
# machine: screen startup cleanup failed: wcscreen-d4caf8bdee6f.slice
# Subtest: state ownership, invalid files, failure, reset, retry and persistence
ok 1569 - state ownership, invalid files, failure, reset, retry and persistence
  ---
  duration_ms: 2399.343045
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-6ad9bee660c1.slice
# machine: EISDIR: illegal operation on a directory, open '/tmp/wc-1000/3fe8d9819aab/wheelchair-test-run-3870829-ooep34/tools-state-xmLuI0/state/project-tools/thread.json.tmp'
# Subtest: startup sweeps temporary files and write failure does not prevent start
ok 1570 - startup sweeps temporary files and write failure does not prevent start
  ---
  duration_ms: 281.048622
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-03aa1bf1f990.slice
# wc-test-1: project tools: a: skipped on Antigravity: uses sse, which Antigravity does not support here
# machine: session terminal is not ready: overlay
# machine: session terminal is not ready: overlay
# wc-test-3: project tools: a: skipped on Antigravity: uses sse, which Antigravity does not support here
# machine: session terminal is not ready: overlay
# wc-test-5: project tools: a: skipped on Codex: uses sse, which Codex does not support
# machine: session terminal is not ready: overlay
# machine: session terminal is not ready: overlay
# Subtest: cross-CLI recomputation honors hashes and thread checkout ownership
ok 1571 - cross-CLI recomputation honors hashes and thread checkout ownership
  ---
  duration_ms: 1629.599226
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b011d8ed25c5.slice
# Subtest: missing thread directory is harmless and concurrent retry joins the same start
ok 1572 - missing thread directory is harmless and concurrent retry joins the same start
  ---
  duration_ms: 248.72593
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-074393f89a3a.slice
# wc-test-1: project tools: b: skipped on Codex: uses sse, which Codex does not support
# Subtest: verifier checkout cannot reset; deleting thread file resets
ok 1573 - verifier checkout cannot reset; deleting thread file resets
  ---
  duration_ms: 674.841237
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-07ccbfc0c596.slice
# Subtest: queued saves persist the latest state after overlapping updates
ok 1574 - queued saves persist the latest state after overlapping updates
  ---
  duration_ms: 64.641205
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-93e2f1b6678c.slice
# machine: screen startup cleanup failed: wcscreen-93e2f1b6678c.slice
# machine: screen startup cleanup failed: wcscreen-93e2f1b6678c.slice
# machine: screen startup cleanup failed: wcscreen-93e2f1b6678c.slice
# machine: screen startup cleanup failed: wcscreen-93e2f1b6678c.slice
# machine: screen startup cleanup failed: wcscreen-93e2f1b6678c.slice
# machine: screen startup cleanup failed: wcscreen-93e2f1b6678c.slice
# machine: screen startup cleanup failed: wcscreen-93e2f1b6678c.slice
# machine: screen startup cleanup failed: wcscreen-93e2f1b6678c.slice
# machine: screen startup cleanup failed: wcscreen-93e2f1b6678c.slice
# Subtest: invalid saved state falls back and valid saved state loads
ok 1575 - invalid saved state falls back and valid saved state loads
  ---
  duration_ms: 3427.432472
  type: 'test'
  ...
# Subtest: thread project-tools state does not replace the Settings project tools handler
ok 1576 - thread project-tools state does not replace the Settings project tools handler
  ---
  duration_ms: 6.920709
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-963a72cf2c06.slice
# Subtest: Linux machine private-tools bridge stays available when project-tools tracking resets
ok 1577 - Linux machine private-tools bridge stays available when project-tools tracking resets
  ---
  duration_ms: 187.536577
  type: 'test'
  ...
# Subtest: reading from remote default branch via a private ref with FETCH_HEAD and tags untouched
ok 1578 - reading from remote default branch via a private ref with FETCH_HEAD and tags untouched
  ---
  duration_ms: 144.97394
  type: 'test'
  ...
# Subtest: temp-worktree commit, new-branch push and PR; two saves make two PRs
ok 1579 - temp-worktree commit, new-branch push and PR; two saves make two PRs
  ---
  duration_ms: 343.355348
  type: 'test'
  ...
# Subtest: keys-only without a GitHub origin, key-only save and removal with revision checks
ok 1580 - keys-only without a GitHub origin, key-only save and removal with revision checks
  ---
  duration_ms: 90.791814
  type: 'test'
  ...
# Subtest: pr_failed with compare link
ok 1581 - pr_failed with compare link
  ---
  duration_ms: 191.576201
  type: 'test'
  ...
# Subtest: push refuses an existing branch name and keys remain saved
ok 1582 - push refuses an existing branch name and keys remain saved
  ---
  duration_ms: 183.985305
  type: 'test'
  ...
# Subtest: offline fetch returns failed with original key revision and keys; Read falls back
ok 1583 - offline fetch returns failed with original key revision and keys; Read falls back
  ---
  duration_ms: 132.001688
  type: 'test'
  ...
# Subtest: reserved names and conflicts created by edited tools are refused
ok 1584 - reserved names and conflicts created by edited tools are refused
  ---
  duration_ms: 121.252933
  type: 'test'
  ...
# Subtest: changed key revision and project identity are refused
ok 1585 - changed key revision and project identity are refused
  ---
  duration_ms: 101.039979
  type: 'test'
  ...
# Subtest: waiting tools PRs filtered by wc-tools and same repository; gh failure still lists tools
ok 1586 - waiting tools PRs filtered by wc-tools and same repository; gh failure still lists tools
  ---
  duration_ms: 117.249611
  type: 'test'
  ...
# Subtest: changed file refused, unrelated commit allowed, and key-only save never fetches
ok 1587 - changed file refused, unrelated commit allowed, and key-only save never fetches
  ---
  duration_ms: 258.562215
  type: 'test'
  ...
# Subtest: Start over replaces unreadable file and is refused on readable source
ok 1588 - Start over replaces unreadable file and is refused on readable source
  ---
  duration_ms: 230.851333
  type: 'test'
  ...
# Subtest: dropped Save still runs to the end
ok 1589 - dropped Save still runs to the end
  ---
  duration_ms: 179.982335
  type: 'test'
  ...
# Subtest: a failed key write leaves no temporary file
ok 1590 - a failed key write leaves no temporary file
  ---
  duration_ms: 90.413116
  type: 'test'
  ...
# Subtest: key store mode 600 and fresh key revision after a key write
ok 1591 - key store mode 600 and fresh key revision after a key write
  ---
  duration_ms: 98.663939
  type: 'test'
  ...
# Subtest: existing conflicts do not block editing unrelated fields
ok 1592 - existing conflicts do not block editing unrelated fields
  ---
  duration_ms: 215.827134
  type: 'test'
  ...
# Subtest: commit failure after keys stored returns updated revision and keys
ok 1593 - commit failure after keys stored returns updated revision and keys
  ---
  duration_ms: 184.958302
  type: 'test'
  ...
# Subtest: changed repository is refused
ok 1594 - changed repository is refused
  ---
  duration_ms: 142.184206
  type: 'test'
  ...
# Subtest: Start over replaces a symlink with a regular file
ok 1595 - Start over replaces a symlink with a regular file
  ---
  duration_ms: 286.673605
  type: 'test'
  ...
# Subtest: raw configured fetch and push URLs select the GitHub repository while Git applies insteadOf
ok 1596 - raw configured fetch and push URLs select the GitHub repository while Git applies insteadOf
  ---
  duration_ms: 148.787596
  type: 'test'
  ...
# Subtest: multiple configured push URLs use keys-only mode
ok 1597 - multiple configured push URLs use keys-only mode
  ---
  duration_ms: 97.856639
  type: 'test'
  ...
# Subtest: multiple configured origin URLs use keys-only mode
ok 1598 - multiple configured origin URLs use keys-only mode
  ---
  duration_ms: 61.979368
  type: 'test'
  ...
# Subtest: PR URL is the last HTTPS line in gh output
ok 1599 - PR URL is the last HTTPS line in gh output
  ---
  duration_ms: 162.518353
  type: 'test'
  ...
# Subtest: changed default branch refuses a tool save
ok 1600 - changed default branch refuses a tool save
  ---
  duration_ms: 134.454564
  type: 'test'
  ...
# Subtest: concurrent route saves on one project serialize PR creation
ok 1601 - concurrent route saves on one project serialize PR creation
  ---
  duration_ms: 2330.761083
  type: 'test'
  ...
# Subtest: alias and thread worktree share keys through routes
ok 1602 - alias and thread worktree share keys through routes
  ---
  duration_ms: 283.055391
  type: 'test'
  ...
# Subtest: failed worktree add after registration removes and prunes the temporary worktree
ok 1603 - failed worktree add after registration removes and prunes the temporary worktree
  ---
  duration_ms: 194.967887
  type: 'test'
  ...
# Subtest: special names work in checks and keys, and Start over requires an empty list
ok 1604 - special names work in checks and keys, and Start over requires an empty list
  ---
  duration_ms: 304.958037
  type: 'test'
  ...
# Subtest: checks expose per-tool eligible and held-back key names
ok 1605 - checks expose per-tool eligible and held-back key names
  ---
  duration_ms: 191.11815
  type: 'test'
  ...
# Subtest: save stages an ignored, untracked .mcp.json
ok 1606 - save stages an ignored, untracked .mcp.json
  ---
  duration_ms: 308.387097
  type: 'test'
  ...
# Subtest: unreadable key store gives complete failed save and remove replies
ok 1607 - unreadable key store gives complete failed save and remove replies
  ---
  duration_ms: 161.895779
  type: 'test'
  ...
# Subtest: malformed key stores never expose values in replies or launch logs
ok 1608 - malformed key stores never expose values in replies or launch logs
  ---
  duration_ms: 1176.985522
  type: 'test'
  ...
# Subtest: R7-1: compare_url encodes branch names but keeps slashes
ok 1609 - R7-1: compare_url encodes branch names but keeps slashes
  ---
  duration_ms: 303.541128
  type: 'test'
  ...
# Subtest: Windows marks read and save independently while preserving document keys
ok 1610 - Windows marks read and save independently while preserving document keys
  ---
  duration_ms: 607.86095
  type: 'test'
  ...
# Subtest: folder tools come from the default branch even with a different push destination
ok 1611 - folder tools come from the default branch even with a different push destination
  ---
  duration_ms: 166.641031
  type: 'test'
  ...
# Subtest: shared folder copy, collision, and refresh notes
ok 1612 - shared folder copy, collision, and refresh notes
  ---
  duration_ms: 556.557396
  type: 'test'
  ...
# Subtest: folder failures preserve editor and shared listing
ok 1613 - folder failures preserve editor and shared listing
  ---
  duration_ms: 148.828974
  type: 'test'
  ...
# Subtest: folder program checks use executable tree modes, absolute paths and PATH
ok 1614 - folder program checks use executable tree modes, absolute paths and PATH
  ---
  duration_ms: 226.478278
  type: 'test'
  ...
# Subtest: repo-only read does not fetch or list tools
ok 1615 - repo-only read does not fetch or list tools
  ---
  duration_ms: 54.658269
  type: 'test'
  ...
# Subtest: shared listing failure preserves project rows and keys-only editor
ok 1616 - shared listing failure preserves project rows and keys-only editor
  ---
  duration_ms: 134.692028
  type: 'test'
  ...
# Subtest: project listing failure keeps successfully discovered shared rows
ok 1617 - project listing failure keeps successfully discovered shared rows
  ---
  duration_ms: 92.388666
  type: 'test'
  ...
# Subtest: literal tool paths do not interpret wildcard folder names
ok 1618 - literal tool paths do not interpret wildcard folder names
  ---
  duration_ms: 126.497564
  type: 'test'
  ...
# Subtest: folder key status and key-only refresh use the selected store
ok 1619 - folder key status and key-only refresh use the selected store
  ---
  duration_ms: 443.578381
  type: 'test'
  ...
# Subtest: keyed server shows its key status on the Tools page
ok 1620 - keyed server shows its key status on the Tools page
  ---
  duration_ms: 179.265856
  type: 'test'
  ...
# Subtest: HTTP folder server in the Git tree is listed without a program
ok 1621 - HTTP folder server in the Git tree is listed without a program
  ---
  duration_ms: 136.218898
  type: 'test'
  ...
# Subtest: multiple missing project keys are named in order
ok 1622 - multiple missing project keys are named in order
  ---
  duration_ms: 123.142096
  type: 'test'
  ...
# Subtest: other project shared rows omit Settings suffix and hidden rows omit key fields
ok 1623 - other project shared rows omit Settings suffix and hidden rows omit key fields
  ---
  duration_ms: 129.743372
  type: 'test'
  ...
# Subtest: key writes return store info without network and never expose values
ok 1624 - key writes return store info without network and never expose values
  ---
  duration_ms: 185.033884
  type: 'test'
  ...
# Subtest: GitHub parsing and containment
ok 1625 - GitHub parsing and containment
  ---
  duration_ms: 2.675344
  type: 'test'
  ...
# Subtest: discovery, browse and destination stay contained
ok 1626 - discovery, browse and destination stay contained
  ---
  duration_ms: 20.815972
  type: 'test'
  ...
# Subtest: duplicate checks do not match a previous-only checkout to itself
ok 1627 - duplicate checks do not match a previous-only checkout to itself
  ---
  duration_ms: 3.896887
  type: 'test'
  ...
# Subtest: clone and init execute plain git and protect existing files
ok 1628 - clone and init execute plain git and protect existing files
  ---
  duration_ms: 9.334181
  type: 'test'
  ...
# Subtest: origin fallback and rollback on local failure
ok 1629 - origin fallback and rollback on local failure
  ---
  duration_ms: 4.979605
  type: 'test'
  ...
# Subtest: CLI shims verify clone and initialization commands
ok 1630 - CLI shims verify clone and initialization commands
  ---
  duration_ms: 786.262673
  type: 'test'
  ...
# Subtest: clone failures clean up and empty repositories are refused
ok 1631 - clone failures clean up and empty repositories are refused
  ---
  duration_ms: 9.810284
  type: 'test'
  ...
# Subtest: path validation and GitHub URL formats
ok 1632 - path validation and GitHub URL formats
  ---
  duration_ms: 4.398239
  type: 'test'
  ...
# Subtest: clone validates defaults and preserves empty destinations on failure
ok 1633 - clone validates defaults and preserves empty destinations on failure
  ---
  duration_ms: 7.547542
  type: 'test'
  ...
# Subtest: deadline terminates the process group and reports timeout
ok 1634 - deadline terminates the process group and reports timeout
  ---
  duration_ms: 1143.496026
  type: 'test'
  ...
# Subtest: scan respects depth, repository boundaries, hidden entries and symlinks
ok 1635 - scan respects depth, repository boundaries, hidden entries and symlinks
  ---
  duration_ms: 6.636475
  type: 'test'
  ...
# Subtest: scan revisits a directory reached earlier at the depth limit
ok 1636 - scan revisits a directory reached earlier at the depth limit
  ---
  duration_ms: 4.354315
  type: 'test'
  ...
# Subtest: browse stops listing at depth three and rejects deeper paths
ok 1637 - browse stops listing at depth three and rejects deeper paths
  ---
  duration_ms: 3.642529
  type: 'test'
  ...
# Subtest: duplicate index matches origins and excludes disconnected paths
ok 1638 - duplicate index matches origins and excludes disconnected paths
  ---
  duration_ms: 4.611438
  type: 'test'
  ...
# Subtest: init handles existing repos, collisions, rollback and push failure
ok 1639 - init handles existing repos, collisions, rollback and push failure
  ---
  duration_ms: 19.374115
  type: 'test'
  ...
# Subtest: clone prunes created parents and refuses an occupied different repository
ok 1640 - clone prunes created parents and refuses an occupied different repository
  ---
  duration_ms: 6.766604
  type: 'test'
  ...
# Subtest: branch listing reads default and hides wheelchair branches
ok 1641 - branch listing reads default and hides wheelchair branches
  ---
  duration_ms: 224.59733
  type: 'test'
  ...
# Subtest: fetchBase refreshes a branch and distinguishes deletion from offline
ok 1642 - fetchBase refreshes a branch and distinguishes deletion from offline
  ---
  duration_ms: 220.116442
  type: 'test'
  ...
# Subtest: create branches from default and selected source and reports refusals
ok 1643 - create branches from default and selected source and reports refusals
  ---
  duration_ms: 536.20728
  type: 'test'
  ...
# Subtest: create reads back a push whose reply was lost
ok 1644 - create reads back a push whose reply was lost
  ---
  duration_ms: 132.416613
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46283
# Subtest: branch routes require hub authorization and serve the repository
ok 1645 - branch routes require hub authorization and serve the repository
  ---
  duration_ms: 439.405125
  type: 'test'
  ...
# Subtest: omitted installer versionArgs defaults to --version while null skips
ok 1646 - omitted installer versionArgs defaults to --version while null skips
  ---
  duration_ms: 1.604299
  type: 'test'
  ...
# Subtest: prepareLaunch forwards launchContext keys without replacing service context
ok 1647 - prepareLaunch forwards launchContext keys without replacing service context
  ---
  duration_ms: 33.900247
  type: 'test'
  ...
# Subtest: versionCheck problem masks account even without resolveCli
ok 1648 - versionCheck problem masks account even without resolveCli
  ---
  duration_ms: 1855.031119
  type: 'test'
  ...
# Subtest: claude replaces replace and withholds withhold
ok 1649 - claude replaces replace and withholds withhold
  ---
  duration_ms: 2.122964
  type: 'test'
  ...
# Subtest: claude replaces __proto__ and withholds withhold
ok 1650 - claude replaces __proto__ and withholds withhold
  ---
  duration_ms: 0.367144
  type: 'test'
  ...
# Subtest: claude replaces replace and withholds __proto__
ok 1651 - claude replaces replace and withholds __proto__
  ---
  duration_ms: 0.297621
  type: 'test'
  ...
# Subtest: claude replaces constructor and withholds withhold
ok 1652 - claude replaces constructor and withholds withhold
  ---
  duration_ms: 0.204322
  type: 'test'
  ...
# Subtest: claude replaces replace and withholds constructor
ok 1653 - claude replaces replace and withholds constructor
  ---
  duration_ms: 0.262012
  type: 'test'
  ...
# Subtest: codex replaces replace and withholds withhold
ok 1654 - codex replaces replace and withholds withhold
  ---
  duration_ms: 0.996543
  type: 'test'
  ...
# Subtest: codex replaces __proto__ and withholds withhold
ok 1655 - codex replaces __proto__ and withholds withhold
  ---
  duration_ms: 0.298203
  type: 'test'
  ...
# Subtest: codex replaces replace and withholds __proto__
ok 1656 - codex replaces replace and withholds __proto__
  ---
  duration_ms: 0.418253
  type: 'test'
  ...
# Subtest: codex replaces constructor and withholds withhold
ok 1657 - codex replaces constructor and withholds withhold
  ---
  duration_ms: 0.764637
  type: 'test'
  ...
# Subtest: codex replaces replace and withholds constructor
ok 1658 - codex replaces replace and withholds constructor
  ---
  duration_ms: 0.643285
  type: 'test'
  ...
# Subtest: agy replaces replace and withholds withhold
ok 1659 - agy replaces replace and withholds withhold
  ---
  duration_ms: 0.633175
  type: 'test'
  ...
# Subtest: agy replaces __proto__ and withholds withhold
ok 1660 - agy replaces __proto__ and withholds withhold
  ---
  duration_ms: 0.138626
  type: 'test'
  ...
# Subtest: agy replaces replace and withholds __proto__
ok 1661 - agy replaces replace and withholds __proto__
  ---
  duration_ms: 0.224921
  type: 'test'
  ...
# Subtest: agy replaces constructor and withholds withhold
ok 1662 - agy replaces constructor and withholds withhold
  ---
  duration_ms: 0.153725
  type: 'test'
  ...
# Subtest: agy replaces replace and withholds constructor
ok 1663 - agy replaces replace and withholds constructor
  ---
  duration_ms: 0.128357
  type: 'test'
  ...
# Subtest: codex validates replacement and classifies original
ok 1664 - codex validates replacement and classifies original
  ---
  duration_ms: 0.934824
  type: 'test'
  ...
# Subtest: agy validates replacement and classifies original
ok 1665 - agy validates replacement and classifies original
  ---
  duration_ms: 0.236684
  type: 'test'
  ...
# Subtest: Claude with only withheld entries has no config and ignores replacements for non-tool roles
ok 1666 - Claude with only withheld entries has no config and ignores replacements for non-tool roles
  ---
  duration_ms: 0.451346
  type: 'test'
  ...
# Subtest: Codex uses original Windows classification for stdio replacement passthrough
ok 1667 - Codex uses original Windows classification for stdio replacement passthrough
  ---
  duration_ms: 0.362375
  type: 'test'
  ...
# Subtest: Claude preserves original Windows classification and JSON drops internal symbols
ok 1668 - Claude preserves original Windows classification and JSON drops internal symbols
  ---
  duration_ms: 0.237175
  type: 'test'
  ...
# Subtest: Godot guard replacement is not classified as wrapped across connectors
ok 1669 - Godot guard replacement is not classified as wrapped across connectors
  ---
  duration_ms: 0.592006
  type: 'test'
  ...
# Subtest: a tool with no replacement is not classified as wrapped
ok 1670 - a tool with no replacement is not classified as wrapped
  ---
  duration_ms: 0.332108
  type: 'test'
  ...
# Subtest: journal decodes strings and bytes and uses fixed arguments
ok 1671 - journal decodes strings and bytes and uses fixed arguments
  ---
  duration_ms: 8.690906
  type: 'test'
  ...
# Subtest: journal keeps long messages and counts invalid MESSAGE fields as dropped
ok 1672 - journal keeps long messages and counts invalid MESSAGE fields as dropped
  ---
  duration_ms: 0.929333
  type: 'test'
  ...
# Subtest: journal failure is unavailable
ok 1673 - journal failure is unavailable
  ---
  duration_ms: 0.34892
  type: 'test'
  ...
# Subtest: file tails omit partial first lines and missing files are unavailable
ok 1674 - file tails omit partial first lines and missing files are unavailable
  ---
  duration_ms: 5.481608
  type: 'test'
  ...
# Subtest: caps discard oversized and oldest lines with exact count
ok 1675 - caps discard oversized and oldest lines with exact count
  ---
  duration_ms: 0.972806
  type: 'test'
  ...
# Subtest: a hanging journal process is killed at the deadline
ok 1676 - a hanging journal process is killed at the deadline
  ---
  duration_ms: 157.045139
  type: 'test'
  ...
# Subtest: production caps keep newest whole lines and count all omissions
ok 1677 - production caps keep newest whole lines and count all omissions
  ---
  duration_ms: 13.368522
  type: 'test'
  ...
# Subtest: update tail respects 64 KiB and reports omitted lines
ok 1678 - update tail respects 64 KiB and reports omitted lines
  ---
  duration_ms: 1.769655
  type: 'test'
  ...
# Subtest: report filters saved project and shared keys before caps and returns byte ranges
ok 1679 - report filters saved project and shared keys before caps and returns byte ranges
  ---
  duration_ms: 8.31246
  type: 'test'
  ...
# Subtest: budget exhaustion marks text and log lines, including lines otherwise over the cap
ok 1680 - budget exhaustion marks text and log lines, including lines otherwise over the cap
  ---
  duration_ms: 2.142
  type: 'test'
  ...
# Subtest: invalid key store fails closed without a report
ok 1681 - invalid key store fails closed without a report
  ---
  duration_ms: 2.041086
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-943e05755f65.slice
# machine service listening on 127.0.0.1:35995
# Subtest: real service authenticates and validates report requests
ok 1682 - real service authenticates and validates report requests
  ---
  duration_ms: 385.461577
  type: 'test'
  ...
# Subtest: empty journal distinguishes a missing unit using systemctl
ok 1683 - empty journal distinguishes a missing unit using systemctl
  ---
  duration_ms: 0.693951
  type: 'test'
  ...
# Subtest: empty journal accepts a quiet existing unit and rejects a failed unit check
ok 1684 - empty journal accepts a quiet existing unit and rejects a failed unit check
  ---
  duration_ms: 0.492014
  type: 'test'
  ...
# Subtest: journal returns newest thousand lines and counts the extra entry
ok 1685 - journal returns newest thousand lines and counts the extra entry
  ---
  duration_ms: 14.521383
  type: 'test'
  ...
# Subtest: caps check newest lines first and stop at the first line that will not fit
ok 1686 - caps check newest lines first and stop at the first line that will not fit
  ---
  duration_ms: 0.930315
  type: 'test'
  ...
# Subtest: a deferred initialize Stop only persists transitions and still notices a new turn
ok 1687 - a deferred initialize Stop only persists transitions and still notices a new turn
  ---
  duration_ms: 4.104636
  type: 'test'
  ...
# Subtest: archive timer leaves drained attention records alone but retries pending or restarted work
ok 1688 - archive timer leaves drained attention records alone but retries pending or restarted work
  ---
  duration_ms: 1.052519
  type: 'test'
  ...
# Subtest: non-lead pane loss requires a fresh positive listing and the same launch
ok 1689 - non-lead pane loss requires a fresh positive listing and the same launch
  ---
  duration_ms: 0.871522
  type: 'test'
  ...
# Subtest: implicit transcript evidence ends at the last complete line even across a large partial row
ok 1690 - implicit transcript evidence ends at the last complete line even across a large partial row
  ---
  duration_ms: 11.586632
  type: 'test'
  ...
# Subtest: large Stop hooks retain launch and continuation evidence without prompt copies
ok 1691 - large Stop hooks retain launch and continuation evidence without prompt copies
  ---
  duration_ms: 0.780939
  type: 'test'
  ...
# Subtest: a slow periodic scan skips overlap and releases the guard on failure
ok 1692 - a slow periodic scan skips overlap and releases the guard on failure
  ---
  duration_ms: 0.393425
  type: 'test'
  ...
# Subtest: confirmed archive skips absent slices and still stops live or unverified orphans
ok 1693 - confirmed archive skips absent slices and still stops live or unverified orphans
  ---
  duration_ms: 0.751733
  type: 'test'
  ...
# Subtest: initial readiness is durable before returning even when the hub cannot take the thread lock
ok 1694 - initial readiness is durable before returning even when the hub cannot take the thread lock
  ---
  duration_ms: 18.259466
  type: 'test'
  ...
# Subtest: operation shapes and basic validation
ok 1695 - operation shapes and basic validation
  ---
  duration_ms: 3.35647
  type: 'test'
  ...
# Subtest: run separates literal environment and command
ok 1696 - run separates literal environment and command
  ---
  duration_ms: 0.49032
  type: 'test'
  ...
# Subtest: fixed key grammar and limits
ok 1697 - fixed key grammar and limits
  ---
  duration_ms: 0.934443
  type: 'test'
  ...
# Subtest: text is literal and limited
ok 1698 - text is literal and limited
  ---
  duration_ms: 0.331055
  type: 'test'
  ...
# Subtest: xwininfo root children and window details
ok 1699 - xwininfo root children and window details
  ---
  duration_ms: 0.903203
  type: 'test'
  ...
# Subtest: windows: viewable direct children, untitled, empty and vanished
ok 1700 - windows: viewable direct children, untitled, empty and vanished
  ---
  duration_ms: 56.87435
  type: 'test'
  ...
# Subtest: windowIds: skips a vanished middle child in strict mode
ok 1701 - windowIds: skips a vanished middle child in strict mode
  ---
  duration_ms: 20.349798
  type: 'test'
  ...
# Subtest: shot: full screen, clipped window, off screen and ffmpeg errors
ok 1702 - shot: full screen, clipped window, off screen and ffmpeg errors
  ---
  duration_ms: 22.211559
  type: 'test'
  ...
# Subtest: pointer: exact move click drag and release on failure
ok 1703 - pointer: exact move click drag and release on failure
  ---
  duration_ms: 251.821196
  type: 'test'
  ...
# Subtest: type: literal option and scaled timeout
ok 1704 - type: literal option and scaled timeout
  ---
  duration_ms: 6.773557
  type: 'test'
  ...
# Subtest: keys: taps, hold order and failed keydown releases
ok 1705 - keys: taps, hold order and failed keydown releases
  ---
  duration_ms: 116.397033
  type: 'test'
  ...
# Subtest: keys: deadline cuts tap, releases it, and stops further taps
ok 1706 - keys: deadline cuts tap, releases it, and stops further taps
  ---
  duration_ms: 106.849253
  type: 'test'
  ...
# Subtest: keys: failed and stalled first release locks input without starving others
ok 1707 - keys: failed and stalled first release locks input without starving others
  ---
  duration_ms: 624.789808
  type: 'test'
  ...
# Subtest: focus: exact argv and failure
ok 1708 - focus: exact argv and failure
  ---
  duration_ms: 9.472486
  type: 'test'
  ...
# Subtest: autofocus: baseline, first new window, none, failure and stalled probe
ok 1709 - autofocus: baseline, first new window, none, failure and stalled probe
  ---
  duration_ms: 174.459314
  type: 'test'
  ...
# Subtest: autofocus: skips a vanished sibling and focuses the new window
ok 1710 - autofocus: skips a vanished sibling and focuses the new window
  ---
  duration_ms: 24.349793
  type: 'test'
  ...
# Subtest: strict window probes reject unexpected errors
ok 1711 - strict window probes reject unexpected errors
  ---
  duration_ms: 25.014608
  type: 'test'
  ...
# Subtest: windowIds: deadline bounds a slow baseline
ok 1712 - windowIds: deadline bounds a slow baseline
  ---
  duration_ms: 502.459511
  type: 'test'
  ...
# Subtest: autofocus: phase includes time spent before the call
ok 1713 - autofocus: phase includes time spent before the call
  ---
  duration_ms: 202.313349
  type: 'test'
  ...
# Subtest: runTool: timeout kills process
ok 1714 - runTool: timeout kills process
  ---
  duration_ms: 52.691004
  type: 'test'
  ...
# Subtest: runTool: timeout ends with inherited stdout open
ok 1715 - runTool: timeout ends with inherited stdout open
  ---
  duration_ms: 102.841303
  type: 'test'
  ...
# Subtest: drag: second move hangs and mouseup returns
ok 1716 - drag: second move hangs and mouseup returns
  ---
  duration_ms: 206.007738
  type: 'test'
  ...
# Subtest: drag: second move and mouseup hang
ok 1717 - drag: second move and mouseup hang
  ---
  duration_ms: 302.30821
  type: 'test'
  ...
# Subtest: drag: first move failure does not press or release
ok 1718 - drag: first move failure does not press or release
  ---
  duration_ms: 3.794921
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d76bfe3f24aa.slice
# machine service listening on 127.0.0.1:39897
# Subtest: approval card reports missing screen tools and respects platform
ok 1719 - approval card reports missing screen tools and respects platform
  ---
  duration_ms: 186.096614
  type: 'test'
  ...
# Subtest: screen lifecycle and isolation
ok 1720 - screen lifecycle and isolation
  ---
  duration_ms: 772.031898
  type: 'test'
  ...
# Subtest: route rejects reviewer, invalid size and unavailable tmux
ok 1721 - route rejects reviewer, invalid size and unavailable tmux
  ---
  duration_ms: 57.924094
  type: 'test'
  ...
# Subtest: run rebuilds environment, sandbox and command validation
ok 1722 - run rebuilds environment, sandbox and command validation
  ---
  duration_ms: 431.960167
  type: 'test'
  ...
# Subtest: systemd versions and executable option-like commands
ok 1723 - systemd versions and executable option-like commands
  ---
  duration_ms: 368.804713
  type: 'test'
  ...
# Subtest: generation reservation and sweep preserve current slice
ok 1724 - generation reservation and sweep preserve current slice
  ---
  duration_ms: 382.53098
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-dda612147cc3-thread.slice
# machine: screen teardown timed out: wcscreen-dda612147cc3-thread.slice
# Subtest: archive tears down one thread slice and bumps each generation
ok 1725 - archive tears down one thread slice and bumps each generation
  ---
  duration_ms: 808.342287
  type: 'test'
  ...
# Subtest: startup clears its own parent and retains counters
ok 1726 - startup clears its own parent and retains counters
  ---
  duration_ms: 371.016276
  type: 'test'
  ...
# Subtest: missing tools and unavailable user bus
ok 1727 - missing tools and unavailable user bus
  ---
  duration_ms: 84.221915
  type: 'test'
  ...
# Subtest: screenshot numbers survive stop and startup
ok 1728 - screenshot numbers survive stop and startup
  ---
  duration_ms: 1041.174474
  type: 'test'
  ...
# Subtest: starting generation survives sweep and late registration is fenced
ok 1729 - starting generation survives sweep and late registration is fenced
  ---
  duration_ms: 717.196073
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-41e59148dfd1-thread.slice
# Subtest: immediate teardown shares its deadline when stop stalls
ok 1730 - immediate teardown shares its deadline when stop stalls
  ---
  duration_ms: 287.175963
  type: 'test'
  ...
# Subtest: run focus failure succeeds and a finished app is reported exited
ok 1731 - run focus failure succeeds and a finished app is reported exited
  ---
  duration_ms: 467.040485
  type: 'test'
  ...
# Subtest: archive removes screen files and keeps them with an unfinished rebase
ok 1732 - archive removes screen files and keeps them with an unfinished rebase
  ---
  duration_ms: 797.178821
  type: 'test'
  ...
# Subtest: archive keeps screen files when uploads cannot be removed
ok 1733 - archive keeps screen files when uploads cannot be removed
  ---
  duration_ms: 459.37168
  type: 'test'
  ...
# Subtest: session stop kills the screen before removing a verifier worktree
ok 1734 - session stop kills the screen before removing a verifier worktree
  ---
  duration_ms: 482.081404
  type: 'test'
  ...
# Subtest: failed key release locks input until screen stop
ok 1735 - failed key release locks input until screen stop
  ---
  duration_ms: 1230.444495
  type: 'test'
  ...
# Subtest: tmux disappearance kills the screen and dead Xvfb is treated as absent
ok 1736 - tmux disappearance kills the screen and dead Xvfb is treated as absent
  ---
  duration_ms: 780.905664
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-07bcb8d903c5.slice
# Subtest: startup bounds stalled systemctl and still clears durable state
ok 1737 - startup bounds stalled systemctl and still clears durable state
  ---
  duration_ms: 801.925705
  type: 'test'
  ...
# Subtest: focus failure after a new window opens still returns a successful run
ok 1738 - focus failure after a new window opens still returns a successful run
  ---
  duration_ms: 479.545516
  type: 'test'
  ...
# Subtest: graceful screen stop escalates after three seconds
ok 1739 - graceful screen stop escalates after three seconds
  ---
  duration_ms: 546.628272
  type: 'test'
  ...
# Subtest: screenTools reports missing tools in TOOLS order
ok 1740 - screenTools reports missing tools in TOOLS order
  ---
  duration_ms: 35.047158
  type: 'test'
  ...
# Subtest: screen cap refuses second session, permits reuse and releases on stop
ok 1741 - screen cap refuses second session, permits reuse and releases on stop
  ---
  duration_ms: 699.041439
  type: 'test'
  ...
# Subtest: simultaneous starts reserve exactly one screen
ok 1742 - simultaneous starts reserve exactly one screen
  ---
  duration_ms: 280.574132
  type: 'test'
  ...
# Subtest: first state write failure releases slot without spawning scope
ok 1743 - first state write failure releases slot without spawning scope
  ---
  duration_ms: 314.663942
  type: 'test'
  ...
# machine: write failed
# Subtest: final start write failure still removes cookie and signals slice
ok 1744 - final start write failure still removes cookie and signals slice
  ---
  duration_ms: 312.928682
  type: 'test'
  ...
# Subtest: screenshots prune oldest 50 and preserve other files and numbering
ok 1745 - screenshots prune oldest 50 and preserve other files and numbering
  ---
  duration_ms: 4036.977248
  type: 'test'
  ...
# machine: prune
# Subtest: pruning errors do not fail shots
ok 1746 - pruning errors do not fail shots
  ---
  duration_ms: 329.108847
  type: 'test'
  ...
# Subtest: app pid and pgid are saved and status exposes pid
ok 1747 - app pid and pgid are saved and status exposes pid
  ---
  duration_ms: 438.325258
  type: 'test'
  ...
# Subtest: launcher failure uses log reason and failed status ignores active scope
ok 1748 - launcher failure uses log reason and failed status ignores active scope
  ---
  duration_ms: 548.84494
  type: 'test'
  ...
# Subtest: launcher signal before hand-over fails
ok 1749 - launcher signal before hand-over fails
  ---
  duration_ms: 507.647811
  type: 'test'
  ...
# Subtest: handover timeout kills launcher and stops scope once with fixed reason
ok 1750 - handover timeout kills launcher and stops scope once with fixed reason
  ---
  duration_ms: 1086.703235
  type: 'test'
  ...
# Subtest: marker mode and app umask preserve service umask
ok 1751 - marker mode and app umask preserve service umask
  ---
  duration_ms: 436.776675
  type: 'test'
  ...
# Subtest: missing interpreter and fast failing app after handover succeed
ok 1752 - missing interpreter and fast failing app after handover succeed
  ---
  duration_ms: 658.622996
  type: 'test'
  ...
# machine: write failed
# machine: write failed
# machine: write failed
# Subtest: post-spawn and failed state write errors preserve handover outcome
ok 1753 - post-spawn and failed state write errors preserve handover outcome
  ---
  duration_ms: 816.21094
  type: 'test'
  ...
# Subtest: asynchronous spawn error retains null process ids
ok 1754 - asynchronous spawn error retains null process ids
  ---
  duration_ms: 583.835845
  type: 'test'
  ...
# Subtest: active scope followed by launcher exit without marker fails
ok 1755 - active scope followed by launcher exit without marker fails
  ---
  duration_ms: 796.18896
  type: 'test'
  ...
# Subtest: stopping during handover fences failure and stops app scope
ok 1756 - stopping during handover fences failure and stops app scope
  ---
  duration_ms: 975.315211
  type: 'test'
  ...
# Subtest: removed failure log falls back and archive does not recreate directory
ok 1757 - removed failure log falls back and archive does not recreate directory
  ---
  duration_ms: 727.877725
  type: 'test'
  ...
# Subtest: unreadable failure log uses launcher fallback reason
ok 1758 - unreadable failure log uses launcher fallback reason
  ---
  duration_ms: 515.350665
  type: 'test'
  ...
# Subtest: optional window manager detection requires both tools
ok 1759 - optional window manager detection requires both tools
  ---
  duration_ms: 42.261059
  type: 'test'
  ...
# Subtest: openbox starts with isolated click-only config and drives windows
not ok 1760 - openbox starts with isolated click-only config and drives windows
  ---
  duration_ms: 1063.200247
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-af428753ee88-w3/machine/test/screen.test.js:443:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of null (reading 'id')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-af428753ee88-w3/machine/test/screen.test.js:453:114)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is missing
ok 1761 - openbox falls back when config path is missing
  ---
  duration_ms: 615.387831
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is wrong
ok 1762 - openbox falls back when config path is wrong
  ---
  duration_ms: 660.275089
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: exited openbox leaves screen running
ok 1763 - exited openbox leaves screen running
  ---
  duration_ms: 581.897581
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: stopping session during openbox readiness fences the save
ok 1764 - stopping session during openbox readiness fences the save
  ---
  duration_ms: 1968.143196
  type: 'test'
  ...
# Subtest: disabled openbox preserves root listing and direct focus
ok 1765 - disabled openbox preserves root listing and direct focus
  ---
  duration_ms: 840.675799
  type: 'test'
  ...
# Subtest: openbox not on PATH keeps today's window handling
ok 1766 - openbox not on PATH keeps today's window handling # SKIP openbox installed on host
  ---
  duration_ms: 32.541209
  type: 'test'
  ...
# Subtest: screen launch wraps only sandboxed Codex for every CLI
ok 1767 - screen launch wraps only sandboxed Codex for every CLI
  ---
  duration_ms: 1356.817736
  type: 'test'
  ...
# Subtest: diagram sensitivity routes report, validate and serialize writes
ok 1768 - diagram sensitivity routes report, validate and serialize writes
  ---
  duration_ms: 1099.52976
  type: 'test'
  ...
# Subtest: clean bytes and raw value replacement
ok 1769 - clean bytes and raw value replacement
  ---
  duration_ms: 3.038139
  type: 'test'
  ...
# Subtest: keys nested inside a non-string top-level id are held back
ok 1770 - keys nested inside a non-string top-level id are held back
  ---
  duration_ms: 0.61474
  type: 'test'
  ...
# Subtest: escaped key and names are held with exact reply id
ok 1771 - escaped key and names are held with exact reply id
  ---
  duration_ms: 1.428802
  type: 'test'
  ...
# Subtest: server requests return their own id and redact parameters
ok 1772 - server requests return their own id and redact parameters
  ---
  duration_ms: 0.62517
  type: 'test'
  ...
# Subtest: escaped runs, budget and prefix classification
ok 1773 - escaped runs, budget and prefix classification
  ---
  duration_ms: 2.997582
  type: 'test'
  ...
# Subtest: reader reports decoded string ranges and complete members
ok 1774 - reader reports decoded string ranges and complete members
  ---
  duration_ms: 0.248527
  type: 'test'
  ...
# Subtest: reader decodes UTF-8 and escapes byte-for-byte
ok 1775 - reader decodes UTF-8 and escapes byte-for-byte
  ---
  duration_ms: 1.140609
  type: 'test'
  ...
# Subtest: reader decodes strings whose first escape is an escaped quote
ok 1776 - reader decodes strings whose first escape is an escaped quote
  ---
  duration_ms: 0.424715
  type: 'test'
  ...
# Subtest: escaped quote cannot truncate a percent-encoded key in a reply
ok 1777 - escaped quote cannot truncate a percent-encoded key in a reply
  ---
  duration_ms: 0.908694
  type: 'test'
  ...
# Subtest: large clean replies and long escape runs stay bounded
ok 1778 - large clean replies and long escape runs stay bounded
  ---
  duration_ms: 67.593218
  type: 'test'
  ...
# Subtest: many short escaped strings do not allocate the remainder of the line
ok 1779 - many short escaped strings do not allocate the remainder of the line
  ---
  duration_ms: 76.898292
  type: 'test'
  ...
# Subtest: large repeated URLs and pretty printed content pass unchanged
ok 1780 - large repeated URLs and pretty printed content pass unchanged
  ---
  duration_ms: 164.811891
  type: 'test'
  ...
# Subtest: budget exhaustion uses fresh checks for exact reply id
ok 1781 - budget exhaustion uses fresh checks for exact reply id
  ---
  duration_ms: 160.364999
  type: 'test'
  ...
# Subtest: many tokens with one echoed key can be replaced without excessive memory
ok 1782 - many tokens with one echoed key can be replaced without excessive memory
  ---
  duration_ms: 2177.619153
  type: 'test'
  ...
# Subtest: escaped keys remain found across batches
ok 1783 - escaped keys remain found across batches
  ---
  duration_ms: 17.873125
  type: 'test'
  ...
# Subtest: large batches with many long keys stay within memory budget
ok 1784 - large batches with many long keys stay within memory budget
  ---
  duration_ms: 18.820132
  type: 'test'
  ...
# Subtest: client input backpressure bounds the queued bytes for a 2 MiB request
ok 1785 - client input backpressure bounds the queued bytes for a 2 MiB request
  ---
  duration_ms: 84.861854
  type: 'test'
  ...
# Subtest: paused destination holds at most one checked reply in writable queue
ok 1786 - paused destination holds at most one checked reply in writable queue
  ---
  duration_ms: 125.944893
  type: 'test'
  ...
# Subtest: hard deadline expires while server stdout remains paused
ok 1787 - hard deadline expires while server stdout remains paused
  ---
  duration_ms: 151.365431
  type: 'test'
  ...
# Subtest: oversized stdout never holds more than 32 MiB of a line
ok 1788 - oversized stdout never holds more than 32 MiB of a line
  ---
  duration_ms: 84.658152
  type: 'test'
  ...
# Subtest: post-exit deadline excludes time stdout is paused
ok 1789 - post-exit deadline excludes time stdout is paused
  ---
  duration_ms: 221.827102
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39077
# Subtest: confirmed archive: status capability, stop observes only, preserve is a monotonic exact release
ok 1790 - confirmed archive: status capability, stop observes only, preserve is a monotonic exact release
  ---
  duration_ms: 566.678672
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36893
# Subtest: confirmed archive drains an admitted legacy handler, refuses a later one, and inspects custody when the legacy call left no marker
ok 1791 - confirmed archive drains an admitted legacy handler, refuses a later one, and inspects custody when the legacy call left no marker
  ---
  duration_ms: 636.442425
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34709
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=31 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: confirmed archive holds starts, uploads, keys, cards and commands at every boundary
ok 1792 - confirmed archive holds starts, uploads, keys, cards and commands at every boundary
  ---
  duration_ms: 263.456038
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34427
# Subtest: confirmed archive cancels admitted commands by ledger and process group and awaits their end
ok 1793 - confirmed archive cancels admitted commands by ledger and process group and awaits their end
  ---
  duration_ms: 228.123072
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38677
# Subtest: confirmed archive fence and progress survive a kill mid-stop, replay and reply loss
ok 1794 - confirmed archive fence and progress survive a kill mid-stop, replay and reply loss
  ---
  duration_ms: 424.97489
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40897
# machine: killed after commit
# Subtest: confirmed archive resumes a kill between the WIP commit and the removal without a second commit
ok 1795 - confirmed archive resumes a kill between the WIP commit and the removal without a second commit
  ---
  duration_ms: 425.228837
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42549
# Subtest: confirmed archive keeps unconfirmed stops pending while independent steps progress, including fatal stops and aside errors
ok 1796 - confirmed archive keeps unconfirmed stops pending while independent steps progress, including fatal stops and aside errors
  ---
  duration_ms: 327.290123
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40355
# Subtest: confirmed archive copies a fatally ended Kimi session's final record before the session is forgotten
ok 1797 - confirmed archive copies a fatally ended Kimi session's final record before the session is forgotten
  ---
  duration_ms: 246.75931
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38081
# Subtest: confirmed archive reports Windows sync held then failed and keeps both sides
ok 1798 - confirmed archive reports Windows sync held then failed and keeps both sides
  ---
  duration_ms: 387.434026
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37375
# Subtest: confirmed archive reports a legacy retirement without an engine as Unity
ok 1799 - confirmed archive reports a legacy retirement without an engine as Unity
  ---
  duration_ms: 307.362225
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44761
# Subtest: confirmed archive retains unsafe Git states with reasons and removes them once safe
ok 1800 - confirmed archive retains unsafe Git states with reasons and removes them once safe
  ---
  duration_ms: 1549.853407
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36071
# Subtest: confirmed archive preserves uploads: matching kept copies, conflicts, failures and verified retry
ok 1801 - confirmed archive preserves uploads: matching kept copies, conflicts, failures and verified retry
  ---
  duration_ms: 600.061732
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41753
# Subtest: handoff export push: exact versioned reply, drain order and per-attempt verdicts
ok 1802 - handoff export push: exact versioned reply, drain order and per-attempt verdicts
  ---
  duration_ms: 878.627432
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40097
# machine: rejected events spool 001798517504285-00000000-c1a204de-f3b5-41f0-92b8-5ac11a276719.json: unknown managed session
# Subtest: handoff reopen retires the exact confirmed fence only after the thread stopped, rejects replay of the old confirmation
ok 1803 - handoff reopen retires the exact confirmed fence only after the thread stopped, rejects replay of the old confirmation
  ---
  duration_ms: 488.215101
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34081
# Subtest: confirmed archive: preserve never creates an operation and releases only a durably confirmed, drained, exact stop
ok 1804 - confirmed archive: preserve never creates an operation and releases only a durably confirmed, drained, exact stop
  ---
  duration_ms: 588.402328
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35893
# Subtest: confirmed archive: a legacy cleanup admitted before a restart stays unresolved until the process table is clear, then reconciles surviving custody
ok 1805 - confirmed archive: a legacy cleanup admitted before a restart stays unresolved until the process table is clear, then reconciles surviving custody
  ---
  duration_ms: 518.527594
  type: 'test'
  ...
# Subtest: writer scanner names Git writers and recorded children from the process table and treats an unreadable table as unknown
ok 1806 - writer scanner names Git writers and recorded children from the process table and treats an unreadable table as unknown
  ---
  duration_ms: 10.158281
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36197
# Subtest: handoff claim-state and export push report drained only once a previous run's pushes are gone
ok 1807 - handoff claim-state and export push report drained only once a previous run's pushes are gone
  ---
  duration_ms: 450.427194
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35157
# Subtest: handoff export push tells a refused, landed and ambiguous push apart and handles verified absence
ok 1808 - handoff export push tells a refused, landed and ambiguous push apart and handles verified absence
  ---
  duration_ms: 625.157643
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38457
# Subtest: handoff reopen-check preflights the exact fence read-only, names every overlapping custody, and reopen revalidates
ok 1809 - handoff reopen-check preflights the exact fence read-only, names every overlapping custody, and reopen revalidates
  ---
  duration_ms: 575.268175
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41495
# Subtest: handoff after the confirmed fence accepts only reads, stops and ref association for the exact fence
ok 1810 - handoff after the confirmed fence accepts only reads, stops and ref association for the exact fence
  ---
  duration_ms: 425.027255
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40155
# Subtest: aside starts are attributable to a thread, fenced, tracked while admitted and stopped by exact evidence
ok 1811 - aside starts are attributable to a thread, fenced, tracked while admitted and stopped by exact evidence
  ---
  duration_ms: 366.442002
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40575
# Subtest: confirmed Archive drains a scoped handoff stop and refuses another cleanup after its fence
ok 1812 - confirmed Archive drains a scoped handoff stop and refuses another cleanup after its fence
  ---
  duration_ms: 219.42038
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39963
# Subtest: confirmed Archive drains an unscoped restart stop once and refuses every late retirement entry point
ok 1813 - confirmed Archive drains an unscoped restart stop once and refuses every late retirement entry point
  ---
  duration_ms: 262.559985
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35015
# Subtest: confirmed archive holds preservation while an admitted writer could still write, around each destructive step
ok 1814 - confirmed archive holds preservation while an admitted writer could still write, around each destructive step
  ---
  duration_ms: 368.128167
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33701
# Subtest: legacy archive ownership is on disk before its first mutation and leaves nothing behind when it is refused or finished
ok 1815 - legacy archive ownership is on disk before its first mutation and leaves nothing behind when it is refused or finished
  ---
  duration_ms: 312.470342
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45183
# Subtest: claim-commit and claim-push run under the old fence only with its exact identity and the next incarnation, after the reopen custody check
ok 1816 - claim-commit and claim-push run under the old fence only with its exact identity and the next incarnation, after the reopen custody check
  ---
  duration_ms: 467.949071
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38465
# Subtest: confirmed archive retains an unbound fatal Kimi session while discovery is inaccessible
ok 1817 - confirmed archive retains an unbound fatal Kimi session while discovery is inaccessible
  ---
  duration_ms: 172.93803
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33633
# Subtest: confirmed Archive retains Claude transcript custody while discovery is inaccessible
ok 1818 - confirmed Archive retains Claude transcript custody while discovery is inaccessible
  ---
  duration_ms: 179.801359
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40185
# Subtest: confirmed Archive retains the Codex session while transcript discovery is inaccessible
ok 1819 - confirmed Archive retains the Codex session while transcript discovery is inaccessible
  ---
  duration_ms: 189.804032
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37265
# Subtest: confirmed Archive reads remote checkout plan status before the machine removes it
ok 1820 - confirmed Archive reads remote checkout plan status before the machine removes it
  ---
  duration_ms: 598.823479
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41855
# machine service listening on 127.0.0.1:33863
# Subtest: staged tracked clear leaves event FIFO and survives a service restart until its original receipt
ok 1821 - staged tracked clear leaves event FIFO and survives a service restart until its original receipt
  ---
  duration_ms: 187.148019
  type: 'test'
  ...
# machine service listening on 127.0.0.1:32815
# Subtest: journal worker retries isolate threads and retain order within each thread
ok 1822 - journal worker retries isolate threads and retain order within each thread
  ---
  duration_ms: 84.682208
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46603
# Subtest: journal relay admits at most two threads, rotates fairly and gives a freed slot to the next thread at once
ok 1823 - journal relay admits at most two threads, rotates fairly and gives a freed slot to the next thread at once
  ---
  duration_ms: 344.191122
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41645
# Subtest: one journal pass schedules a bounded number of heads and leaves the rest for the next wake
ok 1824 - one journal pass schedules a bounded number of heads and leaves the rest for the next wake
  ---
  duration_ms: 85.828127
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44171
# Subtest: a pending journal result and ordinary cards of one thread send in stored order and a direct-only card is refused behind them
ok 1825 - a pending journal result and ordinary cards of one thread send in stored order and a direct-only card is refused behind them
  ---
  duration_ms: 250.273042
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41379
# machine service listening on 127.0.0.1:40653
# Subtest: real durable journal: B gets a bound receipt while A is stalled, and A replays its exact lost report once after a restart
ok 1826 - real durable journal: B gets a bound receipt while A is stalled, and A replays its exact lost report once after a restart
  ---
  duration_ms: 245.572333
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44349
# machine service listening on 127.0.0.1:34047
# Subtest: staged clear keeps its exact identity and generation, holds for an unrelated or missing open, and ends once after a lost reply and restart
ok 1827 - staged clear keeps its exact identity and generation, holds for an unrelated or missing open, and ends once after a lost reply and restart
  ---
  duration_ms: 150.891009
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36087
# Subtest: journal relay takes one report from each waiting thread before a long queue sends its second
ok 1828 - journal relay takes one report from each waiting thread before a long queue sends its second
  ---
  duration_ms: 72.757838
  type: 'test'
  ...
# Subtest: Codex original-turn reader requires exact raw source and ignores later answers
ok 1829 - Codex original-turn reader requires exact raw source and ignores later answers
  ---
  duration_ms: 7.640981
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36977
# machine: rejected events spool 001798517500789-cde3e690-c32e-4287-837f-cb8ebc6b941c.json: event ignored by the live hook handler
# machine: rejected events spool 001798517500814-ec7751b6-7e42-4e27-86ba-a38c7c4a5ef3.json: event ignored by the live hook handler
# machine service listening on 127.0.0.1:38237
# machine: rejected events spool 001798517500895-00000000-ce84b010-ccdc-4248-a34b-6bfe30ded0ba.json: event ignored by the live hook handler
# machine: rejected events spool 001798517500898-462fca81-2df5-4fed-a463-77cb10662a52.json: event ignored by the live hook handler
# Subtest: legacy verifier Stop preserves its original delivery across competing hooks and restart
ok 1830 - legacy verifier Stop preserves its original delivery across competing hooks and restart
  ---
  duration_ms: 426.946873
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41517
# hook_timing receipt {"stage":"receipt","session":"wc-exhaustedreport-verifier","trace_id":"d155e9f9-ae48-4cd7-a22c-d04947c4f20c","bridge_started_at":"2026-12-29T04:11:41.302Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:11:41.326Z","receipt_source":"direct"}
# hook_timing receipt {"stage":"receipt","session":"wc-exhaustedreport-verifier","delivery_id":"1ad71a47-6163-4a2b-9b4a-19d7ae783dd9","trace_id":"d155e9f9-ae48-4cd7-a22c-d04947c4f20c","bridge_started_at":"2026-12-29T04:11:41.302Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:11:41.351Z","receipt_source":"raw-spool"}
# hook_timing receipt {"stage":"receipt","session":"wc-exhaustedreport-verifier","delivery_id":"1ad71a47-6163-4a2b-9b4a-19d7ae783dd9","trace_id":"d155e9f9-ae48-4cd7-a22c-d04947c4f20c","bridge_started_at":"2026-12-29T04:11:41.302Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:11:41.362Z","receipt_source":"raw-spool"}
# hook_timing receipt {"stage":"receipt","session":"wc-exhaustedreport-verifier","delivery_id":"1ad71a47-6163-4a2b-9b4a-19d7ae783dd9","trace_id":"d155e9f9-ae48-4cd7-a22c-d04947c4f20c","bridge_started_at":"2026-12-29T04:11:41.302Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:11:41.371Z","receipt_source":"raw-spool"}
# hook_timing receipt {"stage":"receipt","session":"wc-exhaustedreport-verifier","delivery_id":"1ad71a47-6163-4a2b-9b4a-19d7ae783dd9","trace_id":"d155e9f9-ae48-4cd7-a22c-d04947c4f20c","bridge_started_at":"2026-12-29T04:11:41.302Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:11:41.381Z","receipt_source":"raw-spool"}
# hook_timing receipt {"stage":"receipt","session":"wc-exhaustedreport-verifier","delivery_id":"1ad71a47-6163-4a2b-9b4a-19d7ae783dd9","trace_id":"d155e9f9-ae48-4cd7-a22c-d04947c4f20c","bridge_started_at":"2026-12-29T04:11:41.302Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:11:41.457Z","receipt_source":"raw-spool"}
# machine service listening on 127.0.0.1:33089
# hook_timing receipt {"stage":"receipt","session":"wc-exhaustedreport-verifier","delivery_id":"1ad71a47-6163-4a2b-9b4a-19d7ae783dd9","trace_id":"d155e9f9-ae48-4cd7-a22c-d04947c4f20c","bridge_started_at":"2026-12-29T04:11:41.302Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:11:41.466Z","receipt_source":"raw-spool"}
# hook_timing receipt {"stage":"receipt","session":"wc-exhaustedreport-verifier","delivery_id":"1ad71a47-6163-4a2b-9b4a-19d7ae783dd9","trace_id":"d155e9f9-ae48-4cd7-a22c-d04947c4f20c","bridge_started_at":"2026-12-29T04:11:41.302Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:11:41.467Z","receipt_source":"raw-spool"}
# hook_timing receipt {"stage":"receipt","session":"wc-exhaustedreport-verifier","delivery_id":"1ad71a47-6163-4a2b-9b4a-19d7ae783dd9","trace_id":"d155e9f9-ae48-4cd7-a22c-d04947c4f20c","bridge_started_at":"2026-12-29T04:11:41.302Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:11:41.469Z","receipt_source":"raw-spool"}
# machine service listening on 127.0.0.1:33903
# Subtest: legacy verifier Stop exhaustion after a verifier stops relays one observation and retains exact lookup
ok 1831 - legacy verifier Stop exhaustion after a verifier stops relays one observation and retains exact lookup
  ---
  duration_ms: 556.452928
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41695
# Subtest: launch replies before a same-thread ready callback can acquire the hub lock
ok 1832 - launch replies before a same-thread ready callback can acquire the hub lock
  ---
  duration_ms: 126.069653
  type: 'test'
  ...
# Subtest: one event spool pass reads each large payload once for scheduling and once for dispatch
ok 1833 - one event spool pass reads each large payload once for scheduling and once for dispatch
  ---
  duration_ms: 148.616002
  type: 'test'
  ...
# {"files":28,"reads":56,"elapsedMs":68}
# Subtest: an event with changed ownership cannot use the earlier thread reservation
ok 1834 - an event with changed ownership cannot use the earlier thread reservation
  ---
  duration_ms: 8.538754
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33699
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: failed worker launch removes its newly created orphan worktree and branch
ok 1835 - failed worker launch removes its newly created orphan worktree and branch
  ---
  duration_ms: 231.380531
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40161
# Subtest: GET /v1/status advertises live_restart: 1
ok 1836 - GET /v1/status advertises live_restart: 1
  ---
  duration_ms: 217.248075
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41275
# Subtest: restart route refuses wrong thread, role, name, or attempt without kill
ok 1837 - restart route refuses wrong thread, role, name, or attempt without kill
  ---
  duration_ms: 212.839375
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37653
# Subtest: exact stop pending with terminal still running and unsuccessful stop preserves pending submit state
ok 1838 - exact stop pending with terminal still running and unsuccessful stop preserves pending submit state
  ---
  duration_ms: 151.870297
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33165
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=32 outcome=terminal-refusal
# Subtest: retire while starting and delayed launch after retirement
ok 1839 - retire while starting and delayed launch after retirement
  ---
  duration_ms: 157.025078
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45441
# Subtest: read-only inspect distinguishes preparation, running, and exit
ok 1840 - read-only inspect distinguishes preparation, running, and exit
  ---
  duration_ms: 122.971146
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-caf9dee74779.slice
# Subtest: restart-context submit ignores connector-discarded events and locks duplicate receipt to matching forwarded boundary
ok 1841 - restart-context submit ignores connector-discarded events and locks duplicate receipt to matching forwarded boundary
  ---
  duration_ms: 103.647708
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36615
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: retire fences launches immediately but awaits durable save across overlapping retire and inspect
ok 1842 - retire fences launches immediately but awaits durable save across overlapping retire and inspect
  ---
  duration_ms: 133.8341
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33795
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: failed first retire marker save keeps launch fenced, rejects overlapping/inspect confirmation, and succeeds on retry
ok 1843 - failed first retire marker save keeps launch fenced, rejects overlapping/inspect confirmation, and succeeds on retry
  ---
  duration_ms: 125.602807
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45323
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=7 outcome=terminal-refusal
# Subtest: ordinary untagged start retry and cancellation stay compatible while restart-tagged incarnations enforce identity
ok 1844 - ordinary untagged start retry and cancellation stay compatible while restart-tagged incarnations enforce identity
  ---
  duration_ms: 210.178218
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40131
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: stale retire waking after gated save refuses different in-flight or started incarnation and keeps original durable fence
ok 1845 - stale retire waking after gated save refuses different in-flight or started incarnation and keeps original durable fence
  ---
  duration_ms: 263.369281
  type: 'test'
  ...
# Subtest: codex hook-post subprocess preserves origin and hook_timing on direct POST and raw spool
ok 1846 - codex hook-post subprocess preserves origin and hook_timing on direct POST and raw spool
  ---
  duration_ms: 192.980419
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35187
# Subtest: raw and spooled hooks carry origin stamps, prove legacy baseline, and pass model_evidence, quota fields, and pane_generation
ok 1847 - raw and spooled hooks carry origin stamps, prove legacy baseline, and pass model_evidence, quota fields, and pane_generation
  ---
  duration_ms: 377.31544
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43779
# machine service listening on 127.0.0.1:44047
# Subtest: protected submission boundary persists across restart and GET /submit/:id observes abort without hook
ok 1848 - protected submission boundary persists across restart and GET /submit/:id observes abort without hook
  ---
  duration_ms: 953.23637
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39707
# Subtest: POST /v1/usage preserves quota_bucket and ordinary_allowed fields
ok 1849 - POST /v1/usage preserves quota_bucket and ordinary_allowed fields
  ---
  duration_ms: 109.138674
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37601
# Subtest: overlapping managed Send Now IDs reconcile independently and Enter-to-ack retry checks consumption
ok 1850 - overlapping managed Send Now IDs reconcile independently and Enter-to-ack retry checks consumption
  ---
  duration_ms: 1136.660601
  type: 'test'
  ...
# Subtest: a delayed old session write cannot roll back a durably ready protected switch
ok 1851 - a delayed old session write cannot roll back a durably ready protected switch
  ---
  duration_ms: 1002.974554
  type: 'test'
  ...
# Subtest: mock synchronization gate reports rejected and missing callbacks with operation diagnostics
ok 1852 - mock synchronization gate reports rejected and missing callbacks with operation diagnostics
  ---
  duration_ms: 60.410485
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44217
# Subtest: machine service and hub fixture close disposes a held active HTTP request
ok 1853 - machine service and hub fixture close disposes a held active HTTP request
  ---
  duration_ms: 75.175205
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42107
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=5 outcome=failure
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 1854 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 64.632166
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37931
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: succession idle candidate gates input and emits attempt readiness
ok 1855 - succession idle candidate gates input and emits attempt readiness
  ---
  duration_ms: 247.488417
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36361
# Subtest: confirmed Archive refuses succession activation while a prior stop drains
ok 1856 - confirmed Archive refuses succession activation while a prior stop drains
  ---
  duration_ms: 289.931275
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46111
# Subtest: confirmed Archive refuses succession activation waiting on the session lock
ok 1857 - confirmed Archive refuses succession activation waiting on the session lock
  ---
  duration_ms: 281.813489
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33905
# Subtest: confirmed Archive orders successor initialization without Archive
ok 1858 - confirmed Archive orders successor initialization without Archive
  ---
  duration_ms: 365.459408
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42173
# Subtest: confirmed Archive orders successor initialization before paste
ok 1859 - confirmed Archive orders successor initialization before paste
  ---
  duration_ms: 371.523302
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44201
# Subtest: confirmed Archive orders successor initialization before Enter
ok 1860 - confirmed Archive orders successor initialization before Enter
  ---
  duration_ms: 528.193659
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39219
# Subtest: confirmed Archive orders successor initialization after Enter
ok 1861 - confirmed Archive orders successor initialization after Enter
  ---
  duration_ms: 493.923922
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33383
# Subtest: confirmed Archive fences a legacy restart input after its protected boundary
ok 1862 - confirmed Archive fences a legacy restart input after its protected boundary
  ---
  duration_ms: 346.591052
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34863
# Subtest: ordinary legacy claude submit sends and replays normally
ok 1863 - ordinary legacy claude submit sends and replays normally
  ---
  duration_ms: 240.05849
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42271
# Subtest: ordinary legacy claude submit held across the confirmed Archive fence
ok 1864 - ordinary legacy claude submit held across the confirmed Archive fence
  ---
  duration_ms: 630.329042
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45675
# Subtest: ordinary legacy codex submit sends and replays normally
ok 1865 - ordinary legacy codex submit sends and replays normally
  ---
  duration_ms: 372.589597
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33629
# Subtest: ordinary legacy codex submit held across the confirmed Archive fence
ok 1866 - ordinary legacy codex submit held across the confirmed Archive fence
  ---
  duration_ms: 449.508006
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34975
# Subtest: confirmed Archive orders managed tmux input without fencing the detached login pane
ok 1867 - confirmed Archive orders managed tmux input without fencing the detached login pane
  ---
  duration_ms: 241.55962
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43847
# Subtest: a delayed Codex hook completes the sent receipt when Archive refuses the prepared duplicate text
ok 1868 - a delayed Codex hook completes the sent receipt when Archive refuses the prepared duplicate text
  ---
  duration_ms: 608.520374
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40703
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: succession fence and terminal abort survive repeated requests
ok 1869 - succession fence and terminal abort survive repeated requests
  ---
  duration_ms: 272.121801
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40115
# Subtest: background card delivery times out despite a streaming partial response
ok 1870 - background card delivery times out despite a streaming partial response
  ---
  duration_ms: 319.483928
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37731
# Subtest: spool schedules other threads and legacy files while preserving a stalled thread order
ok 1871 - spool schedules other threads and legacy files while preserving a stalled thread order
  ---
  duration_ms: 103.941911
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40813
# Subtest: direct card admission isolates threads and refuses a synchronous card behind its own head
ok 1872 - direct card admission isolates threads and refuses a synchronous card behind its own head
  ---
  duration_ms: 209.204316
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41439
# Subtest: succession fence counts an unacknowledged in-flight card and excludes another session
ok 1873 - succession fence counts an unacknowledged in-flight card and excludes another session
  ---
  duration_ms: 157.316324
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35571
# machine service listening on 127.0.0.1:32973
# Subtest: succession decisions survive closing and reopening the machine service
ok 1874 - succession decisions survive closing and reopening the machine service
  ---
  duration_ms: 271.082977
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42285
# Subtest: aborted idle start kills a pane that becomes ready late without emitting ready
ok 1875 - aborted idle start kills a pane that becomes ready late without emitting ready
  ---
  duration_ms: 126.824178
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34727
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=32 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: archive cancels a dispatched but unregistered gated launch before removing checkout
ok 1876 - archive cancels a dispatched but unregistered gated launch before removing checkout
  ---
  duration_ms: 115.122293
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36707
# Subtest: limit hooks remain deliverable for fenced and idle-start leads
ok 1877 - limit hooks remain deliverable for fenced and idle-start leads
  ---
  duration_ms: 183.92996
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35591
# Subtest: Codex idle start emits attempt readiness without a role turn
ok 1878 - Codex idle start emits attempt readiness without a role turn
  ---
  duration_ms: 161.734832
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36041
# Subtest: kept transcript tail proofs read only appended bytes and reject revisions
ok 1879 - kept transcript tail proofs read only appended bytes and reject revisions
  ---
  duration_ms: 140.31849
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33607
# Subtest: gallery relay is synchronous, lead-only and never spooled
ok 1880 - gallery relay is synchronous, lead-only and never spooled
  ---
  duration_ms: 272.738413
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b8574bf519d3.slice
# machine service listening on 127.0.0.1:33325
# machine: paste_unconfirmed
# Subtest: 13a. Legacy startup paste_unconfirmed stays pending and enters once landed on later checkReady (not stuck after 30s)
ok 1881 - 13a. Legacy startup paste_unconfirmed stays pending and enters once landed on later checkReady (not stuck after 30s)
  ---
  duration_ms: 137.52876
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-ee56793a84c9.slice
# machine service listening on 127.0.0.1:43237
# Subtest: 13b. Legacy Send now (midTurn) on a working pane with empty focused box pastes (sendNow exemption)
ok 1882 - 13b. Legacy Send now (midTurn) on a working pane with empty focused box pastes (sendNow exemption)
  ---
  duration_ms: 57.710895
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-e32ef0c173d3.slice
# machine service listening on 127.0.0.1:38059
# Subtest: 13c. Legacy submit on an unsettled (working) pane does not paste
ok 1883 - 13c. Legacy submit on an unsettled (working) pane does not paste
  ---
  duration_ms: 62.802204
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-ca3bdc37a518.slice
# machine service listening on 127.0.0.1:34303
# machine: paste_unconfirmed
# machine: paste_unconfirmed
# Subtest: 13d. Legacy startup dropped paste clears pending on empty focused re-check and re-pastes once
ok 1884 - 13d. Legacy startup dropped paste clears pending on empty focused re-check and re-pastes once
  ---
  duration_ms: 123.35412
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-4697d2ded309.slice
# machine service listening on 127.0.0.1:40541
# machine: paste_unconfirmed
# machine: paste_unconfirmed
# machine: paste_unconfirmed
# machine: paste_unconfirmed
# machine: paste_unconfirmed
# Subtest: 13e. Legacy startup pending paste suppresses stuck only for bounded grace, then marks stuck and does not re-paste a third time
ok 1885 - 13e. Legacy startup pending paste suppresses stuck only for bounded grace, then marks stuck and does not re-paste a third time
  ---
  duration_ms: 254.325227
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b662bf072182.slice
# machine service listening on 127.0.0.1:39131
# Subtest: 15. Decision 15: Antigravity exact feedback survey is auto-skipped with 0 before settled/delivery; non-exact stays not_ready
ok 1886 - 15. Decision 15: Antigravity exact feedback survey is auto-skipped with 0 before settled/delivery; non-exact stays not_ready
  ---
  duration_ms: 113.790681
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43375
# Subtest: submission and compaction HTTP routes preserve typing holds only
ok 1887 - submission and compaction HTTP routes preserve typing holds only
  ---
  duration_ms: 196.612236
  type: 'test'
  ...
# Subtest: legacy keys cannot bypass another view owning a lead or worker pane
ok 1888 - legacy keys cannot bypass another view owning a lead or worker pane
  ---
  duration_ms: 3.41376
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43207
# Subtest: manual Typing transfers the exact legacy worker write while verification waits
ok 1889 - manual Typing transfers the exact legacy worker write while verification waits
  ---
  duration_ms: 675.487056
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45895
# Subtest: manual Typing transfers the exact managed-turn write while verification waits
ok 1890 - manual Typing transfers the exact managed-turn write while verification waits
  ---
  duration_ms: 606.483493
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42841
# Subtest: compaction refuses an idle pane while legacy submit verification is held
ok 1891 - compaction refuses an idle pane while legacy submit verification is held
  ---
  duration_ms: 206.437679
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42997
# Subtest: legacy submit uses the Pi live composer seam after manual Typing
ok 1892 - legacy submit uses the Pi live composer seam after manual Typing
  ---
  duration_ms: 1237.416476
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38297
# Subtest: hub route refuses a session token
ok 1893 - hub route refuses a session token
  ---
  duration_ms: 65.136323
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38557
# Subtest: archive stops the thread sessions and not another thread
ok 1894 - archive stops the thread sessions and not another thread
  ---
  duration_ms: 258.489495
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33353
# Subtest: archive commits a dirty worktree and removes it while retaining its branch
ok 1895 - archive commits a dirty worktree and removes it while retaining its branch
  ---
  duration_ms: 266.944668
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46839
# Subtest: archive forgets sessions whose worktree was already removed
ok 1896 - archive forgets sessions whose worktree was already removed
  ---
  duration_ms: 210.123641
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41567
# Subtest: archive commits a worktree mid-merge as it stands
ok 1897 - archive commits a worktree mid-merge as it stands
  ---
  duration_ms: 301.852699
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35933
# Subtest: archive keeps and reports a worktree mid-rebase
ok 1898 - archive keeps and reports a worktree mid-rebase
  ---
  duration_ms: 240.875277
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36133
# Subtest: a retained rebase worktree is removed by archive after the rebase is aborted
ok 1899 - a retained rebase worktree is removed by archive after the rebase is aborted
  ---
  duration_ms: 358.652986
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34129
# Subtest: archive route refuses a session token
ok 1900 - archive route refuses a session token
  ---
  duration_ms: 113.303835
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40463
# Subtest: agent route refuses the machine secret
ok 1901 - agent route refuses the machine secret
  ---
  duration_ms: 110.120316
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35461
# Subtest: Claude command line has session, hooks, bypass permission, and appended role prompt
ok 1902 - Claude command line has session, hooks, bypass permission, and appended role prompt
  ---
  duration_ms: 124.176868
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38907
# Subtest: Codex command line has session-name notify and inline projects trust
ok 1903 - Codex command line has session-name notify and inline projects trust
  ---
  duration_ms: 221.55802
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41643
# machine service listening on 127.0.0.1:41101
# Subtest: Claude trust screens are confirmed only once Yes is shown selected
ok 1904 - Claude trust screens are confirmed only once Yes is shown selected
  ---
  duration_ms: 306.815601
  type: 'test'
  ...
# Subtest: Claude leaves wider trust grants and unknown layouts to the user
ok 1905 - Claude leaves wider trust grants and unknown layouts to the user
  ---
  duration_ms: 0.608397
  type: 'test'
  ...
# Subtest: every provider starts a thread agent with its worktree trusted
ok 1906 - every provider starts a thread agent with its worktree trusted
  ---
  duration_ms: 4.806602
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44065
# Subtest: startup keys and the first message wait while someone types in a starting terminal
ok 1907 - startup keys and the first message wait while someone types in a starting terminal
  ---
  duration_ms: 257.397981
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35805
# machine: terminal composer is not confirmed empty
# Subtest: a draft left after typing in a starting Pi terminal is never sent with the first message
ok 1908 - a draft left after typing in a starting Pi terminal is never sent with the first message
  ---
  duration_ms: 229.898644
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45327
# machine: paste_unconfirmed
# machine: session terminal is not ready: not_empty
# machine: session terminal is not ready: not_empty
# machine service listening on 127.0.0.1:35991
# machine: paste_unconfirmed
# machine: session terminal is not ready: not_empty
# machine: session terminal is not ready: not_empty
# Subtest: an unconfirmed first message never sends what someone typed while it was pending
ok 1909 - an unconfirmed first message never sends what someone typed while it was pending
  ---
  duration_ms: 605.678342
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38543
# machine service listening on 127.0.0.1:33901
# Subtest: Claude first-run theme picker and security notes are answered with Enter alone, and are not ready
ok 1910 - Claude first-run theme picker and security notes are answered with Enter alone, and are not ready
  ---
  duration_ms: 232.776025
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40023
# Subtest: session is stuck after 30 seconds then becomes ready
ok 1911 - session is stuck after 30 seconds then becomes ready
  ---
  duration_ms: 133.543019
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36577
# Subtest: submit is bracketed paste followed by one Enter
ok 1912 - submit is bracketed paste followed by one Enter
  ---
  duration_ms: 230.627764
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35673
# Subtest: raw keys add no Enter
ok 1913 - raw keys add no Enter
  ---
  duration_ms: 119.997808
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42797
# Subtest: hook posts a turn-ended event
ok 1914 - hook posts a turn-ended event
  ---
  duration_ms: 119.453284
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46059
# Subtest: hook posts a permission prompt
ok 1915 - hook posts a permission prompt
  ---
  duration_ms: 115.503445
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35787
# Subtest: hook ignores an idle prompt
ok 1916 - hook ignores an idle prompt
  ---
  duration_ms: 119.835698
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44381
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","delivery_id":"471f38f7-d674-4402-95a6-5538e0d6d51f","trace_id":"1142391b-e4fb-4fb6-ab6f-8d380630bcdd","bridge_started_at":"2026-12-29T04:11:51.987Z","provider":"claude","provider_event":"Stop","machine_received_at":"2026-12-29T04:11:52.127Z","receipt_source":"raw-spool"}
# machine service listening on 127.0.0.1:36143
# Subtest: down-service hook is rebound to its session and drained when service starts
ok 1917 - down-service hook is rebound to its session and drained when service starts
  ---
  duration_ms: 322.730838
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33405
# Subtest: Codex binding rejects title notify and requires literal role marker plus rollout
ok 1918 - Codex binding rejects title notify and requires literal role marker plus rollout
  ---
  duration_ms: 248.464237
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34659
# Subtest: transcript copy dedupes content after source shrinks
ok 1919 - transcript copy dedupes content after source shrinks
  ---
  duration_ms: 115.139677
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42065
# Subtest: card spool keeps order and retries until acknowledged
ok 1920 - card spool keeps order and retries until acknowledged
  ---
  duration_ms: 128.716007
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42787
# Subtest: a card stored before a hub 500 is queued and deduplicated on drain
ok 1921 - a card stored before a hub 500 is queued and deduplicated on drain
  ---
  duration_ms: 121.269498
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43917
# machine: rejected cards spool 001798517512934-a03ea013-3fdc-49d9-b87c-d312133d41dd.json: worker may not post idea
# Subtest: a refused card is returned to its worker, retained as rejected, and does not stop a following result
ok 1922 - a refused card is returned to its worker, retained as rejected, and does not stop a following result
  ---
  duration_ms: 159.996016
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36823
# machine: rejected cards spool 001798517513108-905cb5df-61cd-4707-8dd0-34df906c5fc6.json: worker may not post idea
# Subtest: a refused spooled card moves aside and the following card drains
ok 1923 - a refused spooled card moves aside and the following card drains
  ---
  duration_ms: 175.834597
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41841
# machine service listening on 127.0.0.1:41091
# Subtest: done is never spooled when the hub is unavailable or earlier cards are waiting
ok 1924 - done is never spooled when the hub is unavailable or earlier cards are waiting
  ---
  duration_ms: 232.73777
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35413
# machine service listening on 127.0.0.1:34027
# Subtest: permit is never spooled when the hub is unavailable or earlier cards are waiting
ok 1925 - permit is never spooled when the hub is unavailable or earlier cards are waiting
  ---
  duration_ms: 247.884334
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41595
# machine service listening on 127.0.0.1:41639
# Subtest: permit is relayed synchronously and returns the hub's answer
ok 1926 - permit is relayed synchronously and returns the hub's answer
  ---
  duration_ms: 395.404892
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37751
# machine service listening on 127.0.0.1:34549
# Subtest: post_verify is never spooled when the hub is unavailable or earlier cards are waiting
ok 1927 - post_verify is never spooled when the hub is unavailable or earlier cards are waiting
  ---
  duration_ms: 366.007454
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39171
# machine service listening on 127.0.0.1:39107
# Subtest: post_verify is relayed synchronously and returns the hub's exact answer
ok 1928 - post_verify is relayed synchronously and returns the hub's exact answer
  ---
  duration_ms: 420.233011
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35189
# machine service listening on 127.0.0.1:36021
# Subtest: resolve is never spooled when the hub is unavailable or earlier cards are waiting
ok 1929 - resolve is never spooled when the hub is unavailable or earlier cards are waiting
  ---
  duration_ms: 275.512244
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41273
# machine service listening on 127.0.0.1:39761
# Subtest: resolve is relayed synchronously and returns the hub's exact answer
ok 1930 - resolve is relayed synchronously and returns the hub's exact answer
  ---
  duration_ms: 342.396461
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40305
# machine service listening on 127.0.0.1:39491
# Subtest: package_done is never spooled when the hub is unavailable or earlier cards are waiting
ok 1931 - package_done is never spooled when the hub is unavailable or earlier cards are waiting
  ---
  duration_ms: 253.579741
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46441
# machine service listening on 127.0.0.1:44587
# Subtest: package_done is relayed synchronously and returns the hub's exact answer
ok 1932 - package_done is relayed synchronously and returns the hub's exact answer
  ---
  duration_ms: 391.020047
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37713
# machine service listening on 127.0.0.1:45325
# Subtest: disposition is never spooled when the hub is unavailable or earlier cards are waiting
ok 1933 - disposition is never spooled when the hub is unavailable or earlier cards are waiting
  ---
  duration_ms: 279.00259
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35389
# machine service listening on 127.0.0.1:34167
# Subtest: disposition is relayed synchronously and returns the hub's exact answer
ok 1934 - disposition is relayed synchronously and returns the hub's exact answer
  ---
  duration_ms: 427.518159
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36433
# machine: rejected events spool 001798517516927-00000000-0848d441-7f69-4421-86d7-48ea6e126e8c.json: hub refused (422)
# Subtest: done waits beyond ordinary card timeout for a hub refusal
ok 1935 - done waits beyond ordinary card timeout for a hub refusal
  ---
  duration_ms: 449.70052
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36093
# Subtest: concurrent card drains send each spooled card exactly once
ok 1936 - concurrent card drains send each spooled card exactly once
  ---
  duration_ms: 244.107927
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46781
# Subtest: status keeps the version read when the service was constructed
ok 1937 - status keeps the version read when the service was constructed
  ---
  duration_ms: 250.307481
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43675
# Subtest: two starts of one name at once launch one tmux session
ok 1938 - two starts of one name at once launch one tmux session
  ---
  duration_ms: 173.511659
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39899
# Subtest: a worktree starts from origin trunk and records trunk as its default branch
ok 1939 - a worktree starts from origin trunk and records trunk as its default branch
  ---
  duration_ms: 354.475214
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45691
# Subtest: a slow git fetch in a session start does not hold up a status check
ok 1940 - a slow git fetch in a session start does not hold up a status check
  ---
  duration_ms: 1028.886291
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40253
# Subtest: a slow systemd-run in a session start does not hold up a status check
ok 1941 - a slow systemd-run in a session start does not hold up a status check
  ---
  duration_ms: 947.046106
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38449
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=23 outcome=terminal-refusal
# Subtest: a worker start after an overlapping failed one skips the branch the other took
ok 1942 - a worker start after an overlapping failed one skips the branch the other took
  ---
  duration_ms: 329.842038
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38807
# Subtest: two worker starts in one thread overlapping in git get different branches
ok 1943 - two worker starts in one thread overlapping in git get different branches
  ---
  duration_ms: 582.828299
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44213
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=8 outcome=terminal-refusal
# Subtest: a worker restart reuses its worktree and branch, while a missing worktree is refused
ok 1944 - a worker restart reuses its worktree and branch, while a missing worktree is refused
  ---
  duration_ms: 389.789963
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42425
# Subtest: transcript copies wait for a complete JSONL line before advancing their offset
ok 1945 - transcript copies wait for a complete JSONL line before advancing their offset
  ---
  duration_ms: 122.526018
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41335
# Subtest: overlapping transcript copies append each new line once
ok 1946 - overlapping transcript copies append each new line once
  ---
  duration_ms: 120.499018
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42341
# Subtest: a live session serves its kept transcript copy after the source transcript disappears
ok 1947 - a live session serves its kept transcript copy after the source transcript disappears
  ---
  duration_ms: 122.478768
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43489
# Subtest: Claude trust is checked within a second instead of waiting for the two-second readiness poll
ok 1948 - Claude trust is checked within a second instead of waiting for the two-second readiness poll
  ---
  duration_ms: 580.558311
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45787
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=2 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=2 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=2 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=501 outcome=deadline
# Subtest: agent session forward retries then reports hub unavailable
ok 1949 - agent session forward retries then reports hub unavailable
  ---
  duration_ms: 622.933318
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34513
# Subtest: git refuses paths outside the calling worktree
ok 1950 - git refuses paths outside the calling worktree
  ---
  duration_ms: 118.021405
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41539
# Subtest: git commit completes a resolved merge and refuses remaining conflicts
ok 1951 - git commit completes a resolved merge and refuses remaining conflicts
  ---
  duration_ms: 266.30797
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35699
# Subtest: git commit refuses no paths
ok 1952 - git commit refuses no paths
  ---
  duration_ms: 120.598679
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34793
# Subtest: sub-lead plan commits publish build progress without a separate card post
ok 1953 - sub-lead plan commits publish build progress without a separate card post
  ---
  duration_ms: 496.197593
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44269
# Subtest: a verifier gets its own detached worktree at the lead's unpushed commit
ok 1954 - a verifier gets its own detached worktree at the lead's unpushed commit
  ---
  duration_ms: 294.103563
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40729
# Subtest: stopping a verifier removes its throwaway worktree even with untracked files
ok 1955 - stopping a verifier removes its throwaway worktree even with untracked files
  ---
  duration_ms: 296.069444
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39841
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=1 outcome=terminal-refusal
# Subtest: a hub refusal reaches the agent at once, without retries
ok 1956 - a hub refusal reaches the agent at once, without retries
  ---
  duration_ms: 109.657035
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45021
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=1 outcome=terminal-refusal
# Subtest: a hub refusal detail reaches the agent
ok 1957 - a hub refusal detail reaches the agent
  ---
  duration_ms: 125.990034
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39105
# Subtest: a commit with no message is refused rather than titled for the agent
ok 1958 - a commit with no message is refused rather than titled for the agent
  ---
  duration_ms: 180.449779
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34367
# Subtest: a thread branch made from origin/main tracks nothing
ok 1959 - a thread branch made from origin/main tracks nothing
  ---
  duration_ms: 182.32186
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38599
# Subtest: a new worktree links the clone's installed packages and git ignores the link
ok 1960 - a new worktree links the clone's installed packages and git ignores the link
  ---
  duration_ms: 210.448919
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41111
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=0 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=1 outcome=retryable-response
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=500 outcome=deadline
# Subtest: a hub 500 reaches the agent at once; a 502 is retried
ok 1961 - a hub 500 reaches the agent at once; a 502 is retried
  ---
  duration_ms: 616.534288
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40255
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=3 outcome=terminal-refusal
# Subtest: a refused start is a 400 with the reason
ok 1962 - a refused start is a 400 with the reason
  ---
  duration_ms: 65.818269
  type: 'test'
  ...
# Subtest: a Codex notify payload is posted as turn-ended, keeping its last message
ok 1963 - a Codex notify payload is posted as turn-ended, keeping its last message
  ---
  duration_ms: 91.755486
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35685
# Subtest: an archived session's kept transcript is still served; an unknown one is not
ok 1964 - an archived session's kept transcript is still served; an unknown one is not
  ---
  duration_ms: 264.333199
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45529
# Subtest: a stopped session is not reported stuck while it shuts down
ok 1965 - a stopped session is not reported stuck while it shuts down
  ---
  duration_ms: 112.606124
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33315
# Subtest: a relayed permission prompt is reported cleared when the pane shows input again
ok 1966 - a relayed permission prompt is reported cleared when the pane shows input again
  ---
  duration_ms: 164.02316
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44671
# Subtest: a Claude transcript is found by session id before any Stop hook
ok 1967 - a Claude transcript is found by session id before any Stop hook
  ---
  duration_ms: 133.762977
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44745
# Subtest: the spool is retried on a timer until the hub acknowledges
ok 1968 - the spool is retried on a timer until the hub acknowledges
  ---
  duration_ms: 151.885541
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33173
# machine: tmux list-sessions failed: server exited unexpectedly
# machine: tmux list-sessions failed: server exited unexpectedly
# machine: tmux list-sessions failed: error connecting to /tmp/tmux-1000/default (Permission denied)
# machine: tmux list-sessions failed: error connecting to /tmp/tmux-1000/default (Permission denied)
# Subtest: a failed tmux listing reports running as unknown, and "no server" as not running
ok 1969 - a failed tmux listing reports running as unknown, and "no server" as not running
  ---
  duration_ms: 184.634739
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35593
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=7 outcome=terminal-refusal
# machine: tmux list-sessions failed: server exited unexpectedly
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=8 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=7 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=7 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=7 outcome=terminal-refusal
# Subtest: a replacement worker is refused while another worker still runs in its worktree
ok 1970 - a replacement worker is refused while another worker still runs in its worktree
  ---
  duration_ms: 333.957962
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42763
# Subtest: status lists other tmux sessions read-only and typing into them is refused
ok 1971 - status lists other tmux sessions read-only and typing into them is refused
  ---
  duration_ms: 163.049662
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44481
# machine: tmux list-sessions failed: fake tmux connection failure
# machine: tmux list-sessions failed: fake tmux connection failure
# machine: tmux list-sessions failed: fake tmux connection failure
# Subtest: failed and unknown legacy helper stops preserve the original message-start chain
ok 1972 - failed and unknown legacy helper stops preserve the original message-start chain
  ---
  duration_ms: 859.805
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46375
# Subtest: a live wc-* tmux session missing from sessions.json is rebuilt and tokenless
ok 1973 - a live wc-* tmux session missing from sessions.json is rebuilt and tokenless
  ---
  duration_ms: 122.499165
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33811
# Subtest: pane history captures requested scrollback and rejects invalid values
ok 1974 - pane history captures requested scrollback and rejects invalid values
  ---
  duration_ms: 134.585375
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39179
# Subtest: worktree-remove: only a merged, finished worker of the same thread, called by a sub-lead
ok 1975 - worktree-remove: only a merged, finished worker of the same thread, called by a sub-lead
  ---
  duration_ms: 334.060879
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33737
# machine service listening on 127.0.0.1:40473
# Subtest: a Claude session gets the model the hub chose, and none when it chose none
ok 1976 - a Claude session gets the model the hub chose, and none when it chose none
  ---
  duration_ms: 254.610733
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40747
# Subtest: Claude login comes from claude auth status
ok 1977 - Claude login comes from claude auth status
  ---
  duration_ms: 129.461143
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35801
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=7 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=7 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=6 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=6 outcome=terminal-refusal
# Subtest: permission_mode: bypass by default and when named, auto maps to auto, anything else is refused
ok 1978 - permission_mode: bypass by default and when named, auto maps to auto, anything else is refused
  ---
  duration_ms: 271.177411
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37845
# Subtest: permission_mode does not change Codex
ok 1979 - permission_mode does not change Codex
  ---
  duration_ms: 219.379334
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34613
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: codex_mode: unrestricted by default for all roles, sandboxed isolates workers and keeps reviewers read-only, anything else is refused
ok 1980 - codex_mode: unrestricted by default for all roles, sandboxed isolates workers and keeps reviewers read-only, anything else is refused
  ---
  duration_ms: 700.618458
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40261
# Subtest: codex_mode does not change Claude
ok 1981 - codex_mode does not change Claude
  ---
  duration_ms: 109.556521
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44615
# Subtest: Codex effort is passed as model_reasoning_effort when set
ok 1982 - Codex effort is passed as model_reasoning_effort when set
  ---
  duration_ms: 220.771955
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44049
# Subtest: Codex without effort has no model_reasoning_effort setting
ok 1983 - Codex without effort has no model_reasoning_effort setting
  ---
  duration_ms: 225.857914
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43491
# Subtest: a bypass session is ready on the bypass status line, not on the auto one, and an auto session the reverse
ok 1984 - a bypass session is ready on the bypass status line, not on the auto one, and an auto session the reverse
  ---
  duration_ms: 226.532206
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40761
# Subtest: a Bypass Permissions confirmation is answered Down then Enter, and the session is not ready until it clears
ok 1985 - a Bypass Permissions confirmation is answered Down then Enter, and the session is not ready until it clears
  ---
  duration_ms: 148.363071
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45231
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=6 outcome=terminal-refusal
# Subtest: effort adds --effort for Claude and is refused when unknown
ok 1986 - effort adds --effort for Claude and is refused when unknown
  ---
  duration_ms: 381.94319
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33125
# session ledger append failed: EISDIR: illegal operation on a directory, open '/tmp/wc-1000/3fe8d9819aab/wheelchair-test-run-3897720-2Yh6oy/wheelchair-machine-test-HyJwOu/state/session-ledger.jsonl'
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=7 outcome=terminal-refusal
# Subtest: composed prompts, provider pointers, and ledger
ok 1987 - composed prompts, provider pointers, and ledger
  ---
  duration_ms: 533.699442
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46053
# machine service listening on 127.0.0.1:41347
# machine: session terminal is not ready: overlay
# Subtest: Codex and Antigravity first messages point to prompt files
ok 1988 - Codex and Antigravity first messages point to prompt files
  ---
  duration_ms: 526.248405
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40259
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=failure
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=failure
# Subtest: prompt failures precede worktree creation and permit retry
ok 1989 - prompt failures precede worktree creation and permit retry
  ---
  duration_ms: 193.974858
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33067
# Subtest: /v1/preview runs claude -p with the prompt on stdin and returns trimmed stdout
ok 1990 - /v1/preview runs claude -p with the prompt on stdin and returns trimmed stdout
  ---
  duration_ms: 83.262179
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36135
# Subtest: /v1/preview refuses a bad request, a session token, and reports a non-zero exit with the last stderr line
ok 1991 - /v1/preview refuses a bad request, a session token, and reports a non-zero exit with the last stderr line
  ---
  duration_ms: 108.212683
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44677
# Subtest: /v1/preview times out with 504 without blocking the service, and reports claude not installed with 503
ok 1992 - /v1/preview times out with 504 without blocking the service, and reports claude not installed with 503
  ---
  duration_ms: 396.154588
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42963
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=7 outcome=terminal-refusal
# Subtest: account starts bind the CLI environment, validate directories, and report account status
ok 1993 - account starts bind the CLI environment, validate directories, and report account status
  ---
  duration_ms: 387.232167
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37839
# Subtest: usage and failures are forwarded with account and limit time
ok 1994 - usage and failures are forwarded with account and limit time
  ---
  duration_ms: 135.742605
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44691
# Subtest: statusline posts a live reading and preflight accepts an account directory
ok 1995 - statusline posts a live reading and preflight accepts an account directory
  ---
  duration_ms: 392.501167
  type: 'test'
  ...
# Subtest: preflight preserves its wire shape for success, refusal and spawn failure
ok 1996 - preflight preserves its wire shape for success, refusal and spawn failure
  ---
  duration_ms: 464.85777
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46651
# Subtest: login sessions start, expose state, accept code and stay out of session recovery
ok 1997 - login sessions start, expose state, accept code and stay out of session recovery
  ---
  duration_ms: 267.862758
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46713
# Subtest: Claude login menu is answered once across repeated login state reads
ok 1998 - Claude login menu is answered once across repeated login state reads
  ---
  duration_ms: 122.168369
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43949
# Subtest: default Claude start preserves complete command and settings
ok 1999 - default Claude start preserves complete command and settings
  ---
  duration_ms: 124.851967
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43067
# Subtest: Codex account turn ends read only new rollout lines and report limits
ok 2000 - Codex account turn ends read only new rollout lines and report limits
  ---
  duration_ms: 161.359056
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41323
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","delivery_id":"81147e94-0715-4f34-aab6-3fd08a321998","trace_id":"f274a287-e129-48a3-bf88-c1d32267c2bf","bridge_started_at":"2026-12-29T04:12:16.174Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:12:16.327Z","receipt_source":"raw-spool"}
# machine service listening on 127.0.0.1:38185
# Subtest: spooled Codex turn end carries its limit reading on drain
ok 2001 - spooled Codex turn end carries its limit reading on drain
  ---
  duration_ms: 346.11869
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42139
# Subtest: Codex raw spool retries the same prepared reading
ok 2002 - Codex raw spool retries the same prepared reading
  ---
  duration_ms: 267.947972
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35427
# Subtest: Codex live hook retries the same prepared reading
ok 2003 - Codex live hook retries the same prepared reading
  ---
  duration_ms: 250.867389
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43759
# Subtest: /v1/projects lists git folders, expands ~, and checks paths
ok 2004 - /v1/projects lists git folders, expands ~, and checks paths
  ---
  duration_ms: 91.472221
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36065
# Subtest: a vouched upload is admitted without a lead session, but not for a closing or archived thread
ok 2005 - a vouched upload is admitted without a lead session, but not for a closing or archived thread
  ---
  duration_ms: 140.388939
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43329
# Subtest: uploads sanitize, stream, serve, and enforce admission and size
ok 2006 - uploads sanitize, stream, serve, and enforce admission and size
  ---
  duration_ms: 262.716573
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33961
# Subtest: image cards are validated and copied before spooling, including archive ordering
ok 2007 - image cards are validated and copied before spooling, including archive ordering
  ---
  duration_ms: 193.542246
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38233
# Subtest: file cards validate before copying and forward sanitized names and sizes
ok 2008 - file cards validate before copying and forward sanitized names and sizes
  ---
  duration_ms: 226.250956
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35403
# Subtest: archive cancels a paused upload before acquiring the lock
ok 2009 - archive cancels a paused upload before acquiring the lock
  ---
  duration_ms: 188.657103
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44435
# Subtest: a retained non-rebase session cannot post an image after archive
ok 2010 - a retained non-rebase session cannot post an image after archive
  ---
  duration_ms: 197.029607
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40011
# Subtest: Antigravity start, prompt polling, status and login completion
ok 2011 - Antigravity start, prompt polling, status and login completion
  ---
  duration_ms: 736.215641
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33211
# Subtest: idle usage probes isolate Claude and send only Codex rate-limit RPCs
ok 2012 - idle usage probes isolate Claude and send only Codex rate-limit RPCs
  ---
  duration_ms: 199.314341
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38433
# Subtest: idle usage timeout kills the child without blocking status
ok 2013 - idle usage timeout kills the child without blocking status
  ---
  duration_ms: 434.365541
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35121
# Subtest: step hooks reach the hub with session and thread unchanged
ok 2014 - step hooks reach the hub with session and thread unchanged
  ---
  duration_ms: 145.005686
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35069
# Subtest: hook-post sends both status events individually to the service
ok 2015 - hook-post sends both status events individually to the service
  ---
  duration_ms: 216.209407
  type: 'test'
  ...
# Subtest: Codex rollout reads persist complete lines, serialize reads, and flush before turn end
ok 2016 - Codex rollout reads persist complete lines, serialize reads, and flush before turn end
  ---
  duration_ms: 29.742959
  type: 'test'
  ...
# Subtest: Codex rollout reader tails bounded chunks, reads appends once, and resets after truncation
ok 2017 - Codex rollout reader tails bounded chunks, reads appends once, and resets after truncation
  ---
  duration_ms: 27.894091
  type: 'test'
  ...
# Subtest: spooled Codex turn end drains without blocking later Claude events
ok 2018 - spooled Codex turn end drains without blocking later Claude events
  ---
  duration_ms: 15.955484
  type: 'test'
  ...
# Subtest: an event timeout holds its own thread while another lead becomes ready
ok 2019 - an event timeout holds its own thread while another lead becomes ready
  ---
  duration_ms: 165.85473
  type: 'test'
  ...
# Subtest: live Codex turn end flushes every bounded chunk before the turn event
ok 2020 - live Codex turn end flushes every bounded chunk before the turn event
  ---
  duration_ms: 16.763294
  type: 'test'
  ...
# Subtest: handoff normalizes GitHub origins
ok 2021 - handoff normalizes GitHub origins
  ---
  duration_ms: 0.604449
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42469
# Subtest: handoff validates input, authorization, and waits for the archive lock
ok 2022 - handoff validates input, authorization, and waits for the archive lock
  ---
  duration_ms: 230.988725
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34441
# Subtest: handoff fetch checks exact remote ref and updates a single-branch clone
ok 2023 - handoff fetch checks exact remote ref and updates a single-branch clone
  ---
  duration_ms: 202.349544
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40849
# Subtest: handoff status, exact push, and inspect read committed state and ancestry
ok 2024 - handoff status, exact push, and inspect read committed state and ancestry
  ---
  duration_ms: 992.122103
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43295
# Subtest: handoff claims use exact leases, state checks, and safe revocation
ok 2025 - handoff claims use exact leases, state checks, and safe revocation
  ---
  duration_ms: 730.396321
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38979
# Subtest: handoff claim commits even when git on the machine has no name or email set
ok 2026 - handoff claim commits even when git on the machine has no name or email set
  ---
  duration_ms: 157.976173
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34475
# Subtest: handoff local branch operations guard divergence and report ownership
ok 2027 - handoff local branch operations guard divergence and report ownership
  ---
  duration_ms: 461.844282
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41141
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=62 outcome=terminal-refusal
# Subtest: handoff kills exact session names and cancels starts before tmux
ok 2028 - handoff kills exact session names and cancels starts before tmux
  ---
  duration_ms: 184.222613
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44661
# Subtest: archive ownership markers survive restart and reopening clears them
ok 2029 - archive ownership markers survive restart and reopening clears them
  ---
  duration_ms: 254.300061
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44025
# Subtest: a kept-open archive clears archiving and continues to accept uploads
ok 2030 - a kept-open archive clears archiving and continues to accept uploads
  ---
  duration_ms: 265.314626
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33559
# Subtest: imported worktree creates, advances, reuses, and rejects unsafe states
ok 2031 - imported worktree creates, advances, reuses, and rejects unsafe states
  ---
  duration_ms: 1008.342711
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41641
# Subtest: inspect accepts the thread checkout after archive and falls back to the local ref or supplied head
ok 2032 - inspect accepts the thread checkout after archive and falls back to the local ref or supplied head
  ---
  duration_ms: 543.860237
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44263
# Subtest: archive saves the in-progress marker before stopping and clears it on failure
ok 2033 - archive saves the in-progress marker before stopping and clears it on failure
  ---
  duration_ms: 193.230736
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33845
# Subtest: agents cannot set approval warnings
ok 2034 - agents cannot set approval warnings
  ---
  duration_ms: 213.606682
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44451
# Subtest: idle and unfinished transcript copies avoid kept reads and registry writes; failed saves retry
ok 2035 - idle and unfinished transcript copies avoid kept reads and registry writes; failed saves retry
  ---
  duration_ms: 151.899312
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36215
# Subtest: copier cuts a crash fragment before replaying a complete source row
ok 2036 - copier cuts a crash fragment before replaying a complete source row
  ---
  duration_ms: 150.37083
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44513
# Subtest: busy transcript copies reuse in-memory hashes and drop them when idle or stopped
ok 2037 - busy transcript copies reuse in-memory hashes and drop them when idle or stopped
  ---
  duration_ms: 158.851492
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41475
# Subtest: idle hash timer sweeps without a copy and is cleared on close
ok 2038 - idle hash timer sweeps without a copy and is cleared on close
  ---
  duration_ms: 83.080829
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33799
# Subtest: transcript stamps avoid all content reads on a match and detect replacement
ok 2039 - transcript stamps avoid all content reads on a match and detect replacement
  ---
  duration_ms: 169.045562
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34155
# Subtest: Kimi usage route protects credentials and reports usage failures
ok 2040 - Kimi usage route protects credentials and reports usage failures
  ---
  duration_ms: 98.266245
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39813
# Subtest: spooled receipt id becomes the drained hub card id
ok 2041 - spooled receipt id becomes the drained hub card id
  ---
  duration_ms: 170.623489
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35505
# Subtest: project setup routes require hub authorization and object bodies
ok 2042 - project setup routes require hub authorization and object bodies
  ---
  duration_ms: 101.953881
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38029
# Subtest: project setup HTTP routes run git and handle collisions and failures
ok 2043 - project setup HTTP routes run git and handle collisions and failures
  ---
  duration_ms: 3266.942239
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43981
# Subtest: researcher git and multi-repo Windows guards run before operations
ok 2044 - researcher git and multi-repo Windows guards run before operations
  ---
  duration_ms: 133.052099
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38023
# Subtest: Codex researcher receives project tools and follows codex_mode
ok 2045 - Codex researcher receives project tools and follows codex_mode
  ---
  duration_ms: 416.601439
  type: 'test'
  ...
# Subtest: submit route replays mid-turn sequence and preserves normal responses
ok 2046 - submit route replays mid-turn sequence and preserves normal responses
  ---
  duration_ms: 19.024242
  type: 'test'
  ...
# Subtest: turn hooks reserve sequences before asynchronous preparation and persist them
ok 2047 - turn hooks reserve sequences before asynchronous preparation and persist them
  ---
  duration_ms: 11.63823
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36249
# Subtest: verifier prompt renders scratch, comparison clone and isolated server guidance
ok 2048 - verifier prompt renders scratch, comparison clone and isolated server guidance
  ---
  duration_ms: 132.001954
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42627
# Subtest: direct hook receipt is captured after authentication and before body buffering with authoritative allowlist
ok 2049 - direct hook receipt is captured after authentication and before body buffering with authoritative allowlist
  ---
  duration_ms: 407.732862
  type: 'test'
  ...
# Subtest: switching session still emits receipt for validated incoming eligible hook
ok 2050 - switching session still emits receipt for validated incoming eligible hook
  ---
  duration_ms: 7.26015
  type: 'test'
  ...
# Subtest: raw offline receipt shares trace_id with lost live post under different delivery_ids
ok 2051 - raw offline receipt shares trace_id with lost live post under different delivery_ids
  ---
  duration_ms: 10.739205
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-6db4a2dfc875.slice
# Subtest: machine startup raw replay records raw-spool receipt once and skips already-prepared entries
ok 2052 - machine startup raw replay records raw-spool receipt once and skips already-prepared entries
  ---
  duration_ms: 104.90366
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40001
# Subtest: async trace logger bounds queue under stalled sink, drops on error, and never blocks hook delivery
ok 2053 - async trace logger bounds queue under stalled sink, drops on error, and never blocks hook delivery
  ---
  duration_ms: 159.661043
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35467
# machine service listening on 127.0.0.1:40657
# Subtest: legacy, partial, mismatched, invalid-calendar, internal, and compact-ended hooks emit no fabricated timing
ok 2054 - legacy, partial, mismatched, invalid-calendar, internal, and compact-ended hooks emit no fabricated timing
  ---
  duration_ms: 382.253826
  type: 'test'
  ...
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# Subtest: status reports explicit login_observation, tool_observation and account_inventory without seeding
ok 2055 - status reports explicit login_observation, tool_observation and account_inventory without seeding
  ---
  duration_ms: 922.621925
  type: 'test'
  ...
# Subtest: version observations require complete strict semver for each CLI format
ok 2056 - version observations require complete strict semver for each CLI format
  ---
  duration_ms: 0.983186
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40449
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1000 outcome=success
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=2000 outcome=success
# Subtest: launch routes wait for their provider install, with a bounded limit
ok 2057 - launch routes wait for their provider install, with a bounded limit
  ---
  duration_ms: 4092.77543
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46597
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=62 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=55 outcome=terminal-refusal
# Subtest: failed lead start rolls back its newly created branch and worktree so restart succeeds
ok 2058 - failed lead start rolls back its newly created branch and worktree so restart succeeds
  ---
  duration_ms: 554.495663
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41065
# Subtest: thread branch rename preserves work and completes a lost reply (1, 2)
ok 2059 - thread branch rename preserves work and completes a lost reply (1, 2)
  ---
  duration_ms: 379.442427
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45229
# Subtest: thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)
ok 2060 - thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)
  ---
  duration_ms: 1212.457005
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38667
# Subtest: thread branch rename kills a hanging remote and frees locks (6)
ok 2061 - thread branch rename kills a hanging remote and frees locks (6)
  ---
  duration_ms: 1706.652724
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41403
# Subtest: thread round route is hub authorized and advertised
ok 2062 - thread round route is hub authorized and advertised
  ---
  duration_ms: 209.586534
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46347
# Subtest: round relay permits only a thread lead and forwards its request
ok 2063 - round relay permits only a thread lead and forwards its request
  ---
  duration_ms: 146.067068
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40603
# Subtest: native start availability appears identically in both status paths
ok 2064 - native start availability appears identically in both status paths
  ---
  duration_ms: 577.740759
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36957
# Subtest: settle-start waits, validates ownership, and needs confirmed stop
ok 2065 - settle-start waits, validates ownership, and needs confirmed stop
  ---
  duration_ms: 167.267004
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46803
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=1 outcome=terminal-refusal
# machine: rejected events spool 001798517561820-00000000-c6442858-53c9-463c-9643-225d4b2d55d1.json: fixed refusal
# machine service listening on 127.0.0.1:34643
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=2 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=2 outcome=terminal-refusal
# machine service listening on 127.0.0.1:36743
# machine: launch hop=machine-forward action=start attempt=a elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=b elapsed_ms=1 outcome=terminal-refusal
# Subtest: marked hub refusals survive session forwarding and synchronous cards
ok 2066 - marked hub refusals survive session forwarding and synchronous cards
  ---
  duration_ms: 474.941168
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44015
# Subtest: settle-start stops a saved terminal lead through the real stop path
ok 2067 - settle-start stops a saved terminal lead through the real stop path
  ---
  duration_ms: 152.136655
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39253
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=44 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: adapter settings refusal returns a definite reason over HTTP before owner reservation
ok 2068 - adapter settings refusal returns a definite reason over HTTP before owner reservation
  ---
  duration_ms: 175.129149
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42033
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=46 outcome=terminal-refusal
# Subtest: reusing a lead checkout preserves uncommitted work when the replacement fails
ok 2069 - reusing a lead checkout preserves uncommitted work when the replacement fails
  ---
  duration_ms: 294.721241
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36219
# Subtest: a lead checkout on another branch or used by a live session is refused intact
ok 2070 - a lead checkout on another branch or used by a live session is refused intact
  ---
  duration_ms: 322.777351
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42753
# Subtest: a lead branch without its checkout is not reused
ok 2071 - a lead branch without its checkout is not reused
  ---
  duration_ms: 229.555638
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34749
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=80 outcome=terminal-refusal
# Subtest: reused lead checkout remains owned when replacement fails after its session is saved
ok 2072 - reused lead checkout remains owned when replacement fails after its session is saved
  ---
  duration_ms: 358.535911
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42747
# Subtest: archive finds a reused lead checkout exactly once with or without the original session record
    # Subtest: owned
    ok 1 - owned
      ---
      duration_ms: 464.59175
      type: 'test'
      ...
# machine service listening on 127.0.0.1:36803
    # Subtest: unowned
    ok 2 - unowned
      ---
      duration_ms: 437.909714
      type: 'test'
      ...
# machine service listening on 127.0.0.1:42385
    # Subtest: absent
    ok 3 - absent
      ---
      duration_ms: 409.322124
      type: 'test'
      ...
    1..3
ok 2073 - archive finds a reused lead checkout exactly once with or without the original session record
  ---
  duration_ms: 1312.939148
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42791
# Subtest: a lead checkout owned by another thread or repository is refused intact
ok 2074 - a lead checkout owned by another thread or repository is refused intact
  ---
  duration_ms: 288.476006
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46423
# Subtest: a lead checkout is not reused while another session in its thread is starting
ok 2075 - a lead checkout is not reused while another session in its thread is starting
  ---
  duration_ms: 285.252
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36777
# Subtest: lead checkout reuse requires same-thread native owners to be confirmed stopped
ok 2076 - lead checkout reuse requires same-thread native owners to be confirmed stopped
  ---
  duration_ms: 487.283155
  type: 'test'
  ...
# Subtest: a stale compact request cannot touch a terminal for a native session
ok 2077 - a stale compact request cannot touch a terminal for a native session
  ---
  duration_ms: 19.514904
  type: 'test'
  ...
# Subtest: adapter context and compaction state
ok 2078 - adapter context and compaction state
  ---
  duration_ms: 11.898401
  type: 'test'
  ...
# Subtest: idle gate and failed paste clear the composer
ok 2079 - idle gate and failed paste clear the composer
  ---
  duration_ms: 7.016743
  type: 'test'
  ...
# Subtest: accepted compaction holds input and completes only on idle checkpoint
ok 2080 - accepted compaction holds input and completes only on idle checkpoint
  ---
  duration_ms: 47.963251
  type: 'test'
  ...
# Subtest: failure replay cancels busy pane and holds until idle; idle replay returns event
ok 2081 - failure replay cancels busy pane and holds until idle; idle replay returns event
  ---
  duration_ms: 46.927203
  type: 'test'
  ...
# Subtest: recovery ends a dead pane and timeout waits for idle
ok 2082 - recovery ends a dead pane and timeout waits for idle
  ---
  duration_ms: 27.221662
  type: 'test'
  ...
# Subtest: compaction saved before typing stamps can clean only on an untouched pane
ok 2083 - compaction saved before typing stamps can clean only on an untouched pane
  ---
  duration_ms: 5.774591
  type: 'test'
  ...
# compaction contention pane =wc-test:@1.%2 order load-buffer:-@1 paste-buffer:wc-test@1 send-keys:Enter@1 write-held@1 release-write@31 verify-held@31 send-keys:manual@32 manual-complete@32 verify-released@43; elapsed 74ms
# Subtest: manual ownership waits for compaction write but not verification or cleanup
ok 2084 - manual ownership waits for compaction write but not verification or cleanup
  ---
  duration_ms: 79.635121
  type: 'test'
  ...
# Subtest: released manual ownership cannot revive an old compaction retry or cleanup
ok 2085 - released manual ownership cannot revive an old compaction retry or cleanup
  ---
  duration_ms: 48.954643
  type: 'test'
  ...
# Subtest: subsequent compaction owns cleanup after a prior takeover
ok 2086 - subsequent compaction owns cleanup after a prior takeover
  ---
  duration_ms: 6.156283
  type: 'test'
  ...
# Subtest: launch flags and redaction preserve the configured limit
ok 2087 - launch flags and redaction preserve the configured limit
  ---
  duration_ms: 1.735971
  type: 'test'
  ...
# Subtest: start validates and preserves launch limits
ok 2088 - start validates and preserves launch limits
  ---
  duration_ms: 9.729038
  type: 'test'
  ...
# Subtest: inconclusive verification keeps the guard and a hook stops retries
ok 2089 - inconclusive verification keeps the guard and a hook stops retries
  ---
  duration_ms: 6.163155
  type: 'test'
  ...
# machine: rejected events spool 000.json: event ignored by the live hook handler
# Subtest: offline hook preparation precedes recovery and retains cancellation
ok 2090 - offline hook preparation precedes recovery and retains cancellation
  ---
  duration_ms: 8.144878
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34261
# Subtest: startup delivers spooled events only after the transcript endpoint listens
ok 2091 - startup delivers spooled events only after the transcript endpoint listens
  ---
  duration_ms: 82.424213
  type: 'test'
  ...
# Subtest: account switch passes the original limit to the resumed launch
ok 2092 - account switch passes the original limit to the resumed launch
  ---
  duration_ms: 14.518859
  type: 'test'
  ...
# Subtest: stopping during compaction releases the hub lock before the callback
ok 2093 - stopping during compaction releases the hub lock before the callback
  ---
  duration_ms: 70.584906
  type: 'test'
  ...
# Subtest: shared keys validate, revise, remove and never return values
ok 2094 - shared keys validate, revise, remove and never return values
  ---
  duration_ms: 11.136909
  type: 'test'
  ...
# Subtest: shared declarations fetch a missing copy and report refresh failure
ok 2095 - shared declarations fetch a missing copy and report refresh failure
  ---
  duration_ms: 7.393406
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d422c3585da0.slice
# machine service listening on 127.0.0.1:34511
# Subtest: service serializes simultaneous shared key saves
ok 2096 - service serializes simultaneous shared key saves
  ---
  duration_ms: 210.902545
  type: 'test'
  ...
# Subtest: missing shared project reports the exact note
ok 2097 - missing shared project reports the exact note
  ---
  duration_ms: 5.070549
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b55fd9fe99dc.slice
# machine service listening on 127.0.0.1:41701
# Subtest: service releases shared write lock before slow listing
ok 2098 - service releases shared write lock before slow listing
  ---
  duration_ms: 96.288726
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-0c5799d28b3e.slice
# machine service listening on 127.0.0.1:36069
# Subtest: project key status service route returns all four fields
ok 2099 - project key status service route returns all four fields
  ---
  duration_ms: 154.762103
  type: 'test'
  ...
# Subtest: private revisioned shared store and safe errors
ok 2100 - private revisioned shared store and safe errors
  ---
  duration_ms: 9.815153
  type: 'test'
  ...
# Subtest: finds first matching repository and skips missing and unrelated candidates
ok 2101 - finds first matching repository and skips missing and unrelated candidates
  ---
  duration_ms: 469.636254
  type: 'test'
  ...
# Subtest: refresh preserves clone, publishes read-only copies, records outcomes and cleans old copies
ok 2102 - refresh preserves clone, publishes read-only copies, records outcomes and cleans old copies
  ---
  duration_ms: 2279.535312
  type: 'test'
  ...
# Subtest: refresh renames a writable copy, as macOS requires, then locks it
ok 2103 - refresh renames a writable copy, as macOS requires, then locks it
  ---
  duration_ms: 1109.016333
  type: 'test'
  ...
# Subtest: concurrent refreshes share one fetch, and deadline kills a stalled process
ok 2104 - concurrent refreshes share one fetch, and deadline kills a stalled process
  ---
  duration_ms: 3829.961105
  type: 'test'
  ...
# Subtest: failed copy extraction leaves pointer and no temporary folder
ok 2105 - failed copy extraction leaves pointer and no temporary folder
  ---
  duration_ms: 1135.796088
  type: 'test'
  ...
# Subtest: a waiting caller has its own deadline and stale temporary copies are removed
ok 2106 - a waiting caller has its own deadline and stale temporary copies are removed
  ---
  duration_ms: 3945.85709
  type: 'test'
  ...
# Subtest: a commit without tools produces an empty copy
ok 2107 - a commit without tools produces an empty copy
  ---
  duration_ms: 506.343317
  type: 'test'
  ...
# Subtest: failed fetch removes private refs and stale locks, and disables automatic maintenance
ok 2108 - failed fetch removes private refs and stale locks, and disables automatic maintenance
  ---
  duration_ms: 446.600996
  type: 'test'
  ...
# Subtest: cleanup cannot remove a copy before its refresh publishes the pointer
ok 2109 - cleanup cannot remove a copy before its refresh publishes the pointer
  ---
  duration_ms: 1125.088662
  type: 'test'
  ...
# Subtest: origin lookup honors insteadOf and identity errors are clear
ok 2110 - origin lookup honors insteadOf and identity errors are clear
  ---
  duration_ms: 157.943644
  type: 'test'
  ...
# Subtest: a waiter does not overwrite a newer recorded outcome
ok 2111 - a waiter does not overwrite a newer recorded outcome
  ---
  duration_ms: 2928.048047
  type: 'test'
  ...
# Subtest: refresh failure messages name the step and fit on one short line
ok 2112 - refresh failure messages name the step and fit on one short line
  ---
  duration_ms: 202.327664
  type: 'test'
  ...
# Subtest: a copy publication failure names its step
ok 2113 - a copy publication failure names its step
  ---
  duration_ms: 564.016982
  type: 'test'
  ...
# Subtest: bridge stages completion durably before POST, captures immutable source_evidence, and unlinks only on non-deferred 2xx or 4xx
ok 2114 - bridge stages completion durably before POST, captures immutable source_evidence, and unlinks only on non-deferred 2xx or 4xx
  ---
  duration_ms: 422.448772
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-dd0b16347a76.slice
# machine service listening on 127.0.0.1:37017
# Subtest: bridge stages and replays two identical Antigravity prompts where the first carries a limit
ok 2115 - bridge stages and replays two identical Antigravity prompts where the first carries a limit
  ---
  duration_ms: 386.47177
  type: 'test'
  ...
# Subtest: bridge stages and replays Claude continued Stop followed by terminal StopFailure
ok 2116 - bridge stages and replays Claude continued Stop followed by terminal StopFailure
  ---
  duration_ms: 252.299685
  type: 'test'
  ...
# Subtest: staged predecessor evidence survives restart with an active successor
ok 2117 - staged predecessor evidence survives restart with an active successor
  ---
  duration_ms: 127.770682
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-c0c1690eedf7.slice
# hook_timing receipt {"stage":"receipt","session":"wc-claude-flush","delivery_id":"72f4d1e9-131c-4622-8dbc-6182fdada075","trace_id":"aa065798-fc2e-459f-8624-0c297ca46cb0","bridge_started_at":"2026-12-29T04:11:56.230Z","provider":"claude","provider_event":"Stop","machine_received_at":"2026-12-29T04:11:56.366Z","receipt_source":"raw-spool"}
# machine service listening on 127.0.0.1:35339
# Subtest: Claude Stop accepts final transcript rows flushed after the hook snapshot
ok 2118 - Claude Stop accepts final transcript rows flushed after the hook snapshot
  ---
  duration_ms: 180.552509
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-345217acc0ea.slice
# machine service listening on 127.0.0.1:37145
# hook_timing receipt {"stage":"receipt","session":"wc-claude-recover","delivery_id":"7bac1e0f-7075-4ee2-84d7-6eb89c641b2f","trace_id":"faf65aed-29cd-4d21-873a-2b7b45ff901c","bridge_started_at":"2026-12-29T04:11:56.491Z","provider":"claude","provider_event":"Stop","machine_received_at":"2026-12-29T04:11:56.589Z","receipt_source":"raw-spool"}
# machine: rejected events spool 001798517516574-7bac1e0f-7075-4ee2-84d7-6eb89c641b2f.json: event ignored by the live hook handler
# Subtest: Claude recovers an ended receipt after a missed Stop
ok 2119 - Claude recovers an ended receipt after a missed Stop
  ---
  duration_ms: 213.113977
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-91db83f25d02.slice
# hook_timing receipt {"stage":"receipt","session":"wc-claude-recover","delivery_id":"ee1f4719-0325-4cc0-b2cb-b8e3f9d403f1","trace_id":"0b71d43d-575f-4121-877c-23939c50a17f","bridge_started_at":"2026-12-29T04:11:56.631Z","provider":"claude","provider_event":"Stop","machine_received_at":"2026-12-29T04:11:56.790Z","receipt_source":"raw-spool"}
# machine: rejected events spool 001798517516717-ee1f4719-0325-4cc0-b2cb-b8e3f9d403f1.json: event ignored by the live hook handler
# machine service listening on 127.0.0.1:36185
# hook_timing receipt {"stage":"receipt","session":"wc-claude-recover","delivery_id":"521c37c7-41a0-4c49-90be-b409013f7f76","trace_id":"6fb1c640-9c55-41c8-83ee-ac0dc4db93fb","bridge_started_at":"2026-12-29T04:11:56.846Z","provider":"claude","provider_event":"Stop","machine_received_at":"2026-12-29T04:11:56.955Z","receipt_source":"raw-spool"}
# machine: rejected events spool 001798517516941-521c37c7-41a0-4c49-90be-b409013f7f76.json: event ignored by the live hook handler
# Subtest: Claude recovers an ended receipt after a rejected Stop
ok 2120 - Claude recovers an ended receipt after a rejected Stop
  ---
  duration_ms: 365.884718
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-2a554f9587a3.slice
# hook_timing receipt {"stage":"receipt","session":"wc-claude-int","delivery_id":"7b864657-eac3-4a2a-83fc-ed36d7e82319","trace_id":"2f6581d2-0a31-4d2b-998f-0a0c127d122b","bridge_started_at":"2026-12-29T04:11:57.001Z","provider":"claude","provider_event":"Stop","machine_received_at":"2026-12-29T04:11:57.158Z","receipt_source":"raw-spool"}
# machine: rejected events spool 001798517517086-7b864657-eac3-4a2a-83fc-ed36d7e82319.json: event ignored by the live hook handler
# machine service listening on 127.0.0.1:43693
# machine: screen startup cleanup failed: wcscreen-2a554f9587a3.slice
# machine service listening on 127.0.0.1:38093
# hook_timing receipt {"stage":"receipt","session":"wc-claude-int","delivery_id":"a6ee82a9-6909-4203-b265-6db02b96457f","trace_id":"6be9e20a-623e-4552-8c27-07b1d376c13d","bridge_started_at":"2026-12-29T04:11:57.297Z","provider":"claude","provider_event":"StopFailure","machine_received_at":"2026-12-29T04:11:57.414Z","receipt_source":"raw-spool"}
# Subtest: integrated MachineService replays Claude stop_hook_active=false continued Stop with zero completion/limit until later rate-limited StopFailure
ok 2121 - integrated MachineService replays Claude stop_hook_active=false continued Stop with zero completion/limit until later rate-limited StopFailure
  ---
  duration_ms: 467.252888
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-bb05641f3657.slice
# hook_timing receipt {"stage":"receipt","session":"wc-pred-succ","delivery_id":"a1ee5daf-e3a7-4eda-90c1-4f07ed21f3fe","trace_id":"7946851c-3b99-4474-ac64-94db49cc18c5","bridge_started_at":"2026-12-29T04:11:57.466Z","provider":"claude","provider_event":"StopFailure","machine_received_at":"2026-12-29T04:11:57.650Z","receipt_source":"raw-spool"}
# machine service listening on 127.0.0.1:45211
# Subtest: integrated MachineService matches predecessor StopFailure without clearing active successor
ok 2122 - integrated MachineService matches predecessor StopFailure without clearing active successor
  ---
  duration_ms: 248.322413
  type: 'test'
  ...
# Subtest: negative cases: unverified source, ordinary Stop without terminal evidence, replaced transcript, and wrong-account snapshot remain pending or excluded
ok 2123 - negative cases: unverified source, ordinary Stop without terminal evidence, replaced transcript, and wrong-account snapshot remain pending or excluded
  ---
  duration_ms: 159.667264
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-03e1d88f3b4c.slice
# machine service listening on 127.0.0.1:33321
# hook_timing receipt {"stage":"receipt","session":"wc-interrupt","delivery_id":"afddf1c1-a821-4199-b958-aa56c12c1322","trace_id":"30d009bd-6cd7-43f2-8684-5a6498087549","bridge_started_at":"2026-12-29T04:11:57.936Z","provider":"claude","provider_event":"StopFailure","machine_received_at":"2026-12-29T04:11:58.061Z","receipt_source":"raw-spool"}
# Subtest: interrupt reconciliation admits a staged predecessor limit before fallback and preserves the successor
ok 2124 - interrupt reconciliation admits a staged predecessor limit before fallback and preserves the successor
  ---
  duration_ms: 252.231162
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b0040d6a18ff.slice
# machine service listening on 127.0.0.1:45157
# machine: screen startup cleanup failed: wcscreen-4a792e62e48e.slice
# machine service listening on 127.0.0.1:43465
# Subtest: interrupt fallback recognizes a queued successor and holds an ambiguous genuine hook
ok 2125 - interrupt fallback recognizes a queued successor and holds an ambiguous genuine hook
  ---
  duration_ms: 173.921074
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a0c7c01b0d9e.slice
# machine service listening on 127.0.0.1:34029
# Subtest: Antigravity idle reconciliation admits the staged failure before inferring completion
ok 2126 - Antigravity idle reconciliation admits the staged failure before inferring completion
  ---
  duration_ms: 254.506848
  type: 'test'
  ...
# Subtest: steps flush at turn end without onTurnEnded
ok 2127 - steps flush at turn end without onTurnEnded
  ---
  duration_ms: 3.409011
  type: 'test'
  ...
# Subtest: classifies both CLI tool tables and labels and keys
ok 2128 - classifies both CLI tool tables and labels and keys
  ---
  duration_ms: 20.431994
  type: 'test'
  ...
# Subtest: Claude step hooks omit raw input and map ends
ok 2129 - Claude step hooks omit raw input and map ends
  ---
  duration_ms: 0.650198
  type: 'test'
  ...
# Subtest: statusline independently throttles and spools both events
ok 2130 - statusline independently throttles and spools both events
  ---
  duration_ms: 336.971929
  type: 'test'
  ...
# Subtest: empty commands, command arrays and empty patches have useful labels and keys
ok 2131 - empty commands, command arrays and empty patches have useful labels and keys
  ---
  duration_ms: 0.35451
  type: 'test'
  ...
# Subtest: follow-through bookkeeping is marked before a long label can cut it off
ok 2132 - follow-through bookkeeping is marked before a long label can cut it off
  ---
  duration_ms: 1.212868
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38763
# machine service listening on 127.0.0.1:38763
# Subtest: sudo registration, delivery, recovery and cancel preserve outcomes
ok 2133 - sudo registration, delivery, recovery and cancel preserve outcomes
  ---
  duration_ms: 253.156697
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34671
# Subtest: confirmed archive cancels sudo requests by thread ownership, never by guess, and waits for a running one
ok 2134 - confirmed archive cancels sudo requests by thread ownership, never by guess, and waits for a running one
  ---
  duration_ms: 164.222423
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44415
# Subtest: confirmed archive links old sudo requests through the hub index and the unsent card spool, keeps custody while a known one is unconfirmed, and never guesses
ok 2135 - confirmed archive links old sudo requests through the hub index and the unsent card spool, keeps custody while a known one is unconfirmed, and never guesses
  ---
  duration_ms: 232.069347
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40085
# Subtest: archive releases custody for previously recorded sudo requests once hub reports them settled
ok 2136 - archive releases custody for previously recorded sudo requests once hub reports them settled
  ---
  duration_ms: 113.552951
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38173
# Subtest: protected switch lookup waits for durable readiness and retries a failed write
ok 2137 - protected switch lookup waits for durable readiness and retries a failed write
  ---
  duration_ms: 405.723745
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34217
# Subtest: overlapping protected switch posts with the same ID admit one respawn
ok 2138 - overlapping protected switch posts with the same ID admit one respawn
  ---
  duration_ms: 268.617152
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40341
# Subtest: HTTP switch validates requests, holds hooks, and deduplicates running and completed requests
ok 2139 - HTTP switch validates requests, holds hooks, and deduplicates running and completed requests
  ---
  duration_ms: 190.497499
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39019
# machine service listening on 127.0.0.1:43197
# machine service listening on 127.0.0.1:45131
# Subtest: real launch preparation copies and resumes both providers without new worktrees or first messages
ok 2140 - real launch preparation copies and resumes both providers without new worktrees or first messages
  ---
  duration_ms: 687.514072
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35931
# machine service listening on 127.0.0.1:42431
# machine service listening on 127.0.0.1:38325
# machine service listening on 127.0.0.1:42715
# Subtest: failure before respawn restores the record, emits failure and deduplicates failed requests
ok 2141 - failure before respawn restores the record, emits failure and deduplicates failed requests
  ---
  duration_ms: 611.725091
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42653
# machine service listening on 127.0.0.1:41721
# machine service listening on 127.0.0.1:40443
# Subtest: failed relaunches use fatal stop cleanup and plain starts retain readiness behavior
ok 2142 - failed relaunches use fatal stop cleanup and plain starts retain readiness behavior
  ---
  duration_ms: 452.410214
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43661
# machine service listening on 127.0.0.1:39827
# machine service listening on 127.0.0.1:36381
# Subtest: relaunch timeout wins over first-run prompts while recent relaunches and plain starts answer them
ok 2143 - relaunch timeout wins over first-run prompts while recent relaunches and plain starts answer them
  ---
  duration_ms: 437.546765
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39815
# machine service listening on 127.0.0.1:40475
# machine service listening on 127.0.0.1:38439
# machine service listening on 127.0.0.1:34795
# machine service listening on 127.0.0.1:42317
# Subtest: protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
ok 2144 - protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
  ---
  duration_ms: 1162.094132
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41469
# machine service listening on 127.0.0.1:37299
# Subtest: Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
ok 2145 - Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
  ---
  duration_ms: 654.310329
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41941
# machine service listening on 127.0.0.1:37813
# machine service listening on 127.0.0.1:38227
# Subtest: protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
ok 2146 - protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
  ---
  duration_ms: 486.733661
  type: 'test'
  ...
# machine service listening on 127.0.0.1:32869
# machine service listening on 127.0.0.1:40579
# machine service listening on 127.0.0.1:38467
# machine: injected post-respawn disk write error
# Subtest: protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
ok 2147 - protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
  ---
  duration_ms: 603.914231
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44777
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","trace_id":"f62d3cb1-7b33-403b-ae4f-77e7bd7aae3a","bridge_started_at":"2026-12-29T04:12:07.923Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:12:07.949Z","receipt_source":"direct"}
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","delivery_id":"9e88e72c-fb7a-4441-8ee5-8fb2ffbf8285","trace_id":"f62d3cb1-7b33-403b-ae4f-77e7bd7aae3a","bridge_started_at":"2026-12-29T04:12:07.923Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-29T04:12:07.953Z","receipt_source":"raw-spool"}
# Subtest: ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
ok 2148 - ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
  ---
  duration_ms: 354.140187
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37883
# Subtest: protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
ok 2149 - protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
  ---
  duration_ms: 254.26506
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36729
# machine service listening on 127.0.0.1:38181
# machine service listening on 127.0.0.1:45855
# Subtest: restart from durable acceptance before launch and again after durable readiness
ok 2150 - restart from durable acceptance before launch and again after durable readiness
  ---
  duration_ms: 430.507595
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38419
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=6 outcome=failure
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 2151 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 81.650316
  type: 'test'
  ...
# Subtest: resume commands preserve Codex mode and Claude start identity
ok 2152 - resume commands preserve Codex mode and Claude start identity
  ---
  duration_ms: 2.945542
  type: 'test'
  ...
# Subtest: switch rollback preserves switch outcome and discards hooks
ok 2153 - switch rollback preserves switch outcome and discards hooks
  ---
  duration_ms: 13.646564
  type: 'test'
  ...
# Subtest: relaunch readiness reports the matching switch and timeout ends it
ok 2154 - relaunch readiness reports the matching switch and timeout ends it
  ---
  duration_ms: 2.130238
  type: 'test'
  ...
# Subtest: both providers copy the conversation and respawn the existing pane
ok 2155 - both providers copy the conversation and respawn the existing pane
  ---
  duration_ms: 17.523974
  type: 'test'
  ...
# Subtest: nameFrom normalizes titles and truncates at the specified boundary
ok 2156 - nameFrom normalizes titles and truncates at the specified boundary
  ---
  duration_ms: 2.471402
  type: 'test'
  ...
# Subtest: named branch forms match only valid names and their own ID
ok 2157 - named branch forms match only valid names and their own ID
  ---
  duration_ms: 0.413523
  type: 'test'
  ...
# Subtest: identity canonicalizes matching branches and preserves all others
ok 2158 - identity canonicalizes matching branches and preserves all others
  ---
  duration_ms: 0.185256
  type: 'test'
  ...
# Subtest: roundName fits the branch limit and preserves the round suffix
ok 2159 - roundName fits the branch limit and preserves the round suffix
  ---
  duration_ms: 0.58397
  type: 'test'
  ...
# Subtest: squash merge starts from fetched base and reports only subsequent work
ok 2160 - squash merge starts from fetched base and reports only subsequent work
  ---
  duration_ms: 257.004036
  type: 'test'
  ...
# Subtest: the live lead moves to the new branch, not a newer replacement that failed
ok 2161 - the live lead moves to the new branch, not a newer replacement that failed
  ---
  duration_ms: 178.279833
  type: 'test'
  ...
# Subtest: journal faults can be retried without a duplicate save
ok 2162 - journal faults can be retried without a duplicate save
  ---
  duration_ms: 415.372175
  type: 'test'
  ...
# Subtest: unfinished operations reject a different id and unknown heads report the saved commit
ok 2163 - unfinished operations reject a different id and unknown heads report the saved commit
  ---
  duration_ms: 204.349574
  type: 'test'
  ...
# Subtest: preflight refusals leave the checkout on its old branch and can be retried
ok 2164 - preflight refusals leave the checkout on its old branch and can be retried
  ---
  duration_ms: 782.569081
  type: 'test'
  ...
# Subtest: ignored file in the way of the new base is preserved
ok 2165 - ignored file in the way of the new base is preserved
  ---
  duration_ms: 182.31718
  type: 'test'
  ...
# Subtest: two members roll back or recover after checkout failure
ok 2166 - two members roll back or recover after checkout failure
  ---
  duration_ms: 894.806604
  type: 'test'
  ...
# Subtest: release moves an exact assignment and repeated release is safe
ok 2167 - release moves an exact assignment and repeated release is safe
  ---
  duration_ms: 160.66218
  type: 'test'
  ...
# Subtest: retry after rollback still reports the work already saved
ok 2168 - retry after rollback still reports the work already saved
  ---
  duration_ms: 526.921857
  type: 'test'
  ...
# Subtest: a squash merged branch with no later commits leaves nothing behind and ended sessions retain bindings
ok 2169 - a squash merged branch with no later commits leaves nothing behind and ended sessions retain bindings
  ---
  duration_ms: 174.196648
  type: 'test'
  ...
# Subtest: machine assignment is authoritative and survives a crash before release
ok 2170 - machine assignment is authoritative and survives a crash before release
  ---
  duration_ms: 185.417819
  type: 'test'
  ...
# Subtest: no assignment is a successful release even for an unenrolled project
ok 2171 - no assignment is a successful release even for an unenrolled project
  ---
  duration_ms: 162.188788
  type: 'test'
  ...
# Subtest: invalid or mismatched assignment is refused before switching or saving
ok 2172 - invalid or mismatched assignment is refused before switching or saving
  ---
  duration_ms: 390.955111
  type: 'test'
  ...
# Subtest: changed or missing assignment at release stays incomplete until restored
ok 2173 - changed or missing assignment at release stays incomplete until restored
  ---
  duration_ms: 728.960836
  type: 'test'
  ...
# Subtest: a completed release is idempotent but another assignment cannot replace it
ok 2174 - a completed release is idempotent but another assignment cannot replace it
  ---
  duration_ms: 210.911234
  type: 'test'
  ...
# Subtest: each in-progress Git operation refuses before any checkout change
ok 2175 - each in-progress Git operation refuses before any checkout change
  ---
  duration_ms: 552.143309
  type: 'test'
  ...
# Subtest: rollback journal writes can each be interrupted and retried
ok 2176 - rollback journal writes can each be interrupted and retried
  ---
  duration_ms: 1827.300318
  type: 'test'
  ...
# Subtest: release is safe to repeat after session persistence fails
ok 2177 - release is safe to repeat after session persistence fails
  ---
  duration_ms: 175.043202
  type: 'test'
  ...
# Subtest: an unenrolled project still releases its existing assignment
ok 2178 - an unenrolled project still releases its existing assignment
  ---
  duration_ms: 154.927975
  type: 'test'
  ...
# Subtest: ordinary failures refuse and roll back any earlier checkout
ok 2179 - ordinary failures refuse and roll back any earlier checkout
  ---
  duration_ms: 2414.836285
  type: 'test'
  ...
# Subtest: safety save bypasses commit hooks and a failed save keeps work
ok 2180 - safety save bypasses commit hooks and a failed save keeps work
  ---
  duration_ms: 266.426291
  type: 'test'
  ...
# Subtest: changed old or new branch stays incomplete on recovery
ok 2181 - changed old or new branch stays incomplete on recovery
  ---
  duration_ms: 338.370722
  type: 'test'
  ...
# Subtest: document commits and round switches serialize in both orders
ok 2182 - document commits and round switches serialize in both orders
  ---
  duration_ms: 449.28689
  type: 'test'
  ...
# Subtest: a round refused for a running git operation starts once it ends
ok 2183 - a round refused for a running git operation starts once it ends
  ---
  duration_ms: 175.236141
  type: 'test'
  ...
# Subtest: an older lead with no recorded project uses the requested one, whatever the service option names
ok 2184 - an older lead with no recorded project uses the requested one, whatever the service option names
  ---
  duration_ms: 344.99929
  type: 'test'
  ...
# Subtest: a lead that recorded another project, or a checkout of another repository, is refused unchanged
ok 2185 - a lead that recorded another project, or a checkout of another repository, is refused unchanged
  ---
  duration_ms: 226.562952
  type: 'test'
  ...
# Subtest: a native lead limited to one fixed plan is refused, a thread-wide one is not
ok 2186 - a native lead limited to one fixed plan is refused, a thread-wide one is not
  ---
  duration_ms: 183.228045
  type: 'test'
  ...
# Subtest: a staged version that differs from the file is saved on its own first
ok 2187 - a staged version that differs from the file is saved on its own first
  ---
  duration_ms: 317.247632
  type: 'test'
  ...
# Subtest: a second save that fails keeps both versions, and the retry reports both commits
ok 2188 - a second save that fails keeps both versions, and the retry reports both commits
  ---
  duration_ms: 283.06823
  type: 'test'
  ...
# Subtest: a staged deletion is saved before the file recreated in its place
ok 2189 - a staged deletion is saved before the file recreated in its place
  ---
  duration_ms: 200.022338
  type: 'test'
  ...
# Subtest: edits made after a refused or stopped try stay on the old branch
ok 2190 - edits made after a refused or stopped try stay on the old branch
  ---
  duration_ms: 1105.14007
  type: 'test'
  ...
# Subtest: a round with no named base starts from the default the remote has now
ok 2191 - a round with no named base starts from the default the remote has now
  ---
  duration_ms: 201.760223
  type: 'test'
  ...
# Subtest: 1 parsePositiveMs rejects invalid values, floors and caps
ok 2192 - 1 parsePositiveMs rejects invalid values, floors and caps
  ---
  duration_ms: 1.02188
  type: 'test'
  ...
# Subtest: 2 session paths are hashed, private, safe and reset grace
ok 2193 - 2 session paths are hashed, private, safe and reset grace
  ---
  duration_ms: 6.060819
  type: 'test'
  ...
# Subtest: 3 test-run liveness checks nested owners, children, groups and depth
ok 2194 - 3 test-run liveness checks nested owners, children, groups and depth
  ---
  duration_ms: 21.627006
  type: 'test'
  ...
# Subtest: 4 safe removal respects ownership, symlinks, locks and read-only directories
ok 2195 - 4 safe removal respects ownership, symlinks, locks and read-only directories
  ---
  duration_ms: 0.863557
  type: 'test'
  ...
# Subtest: 5 managed grace, live sessions and Claude pruning
ok 2196 - 5 managed grace, live sessions and Claude pruning
  ---
  duration_ms: 84.723272
  type: 'test'
  ...
# Subtest: 6 stray matching, protection, depth and extra roots
ok 2197 - 6 stray matching, protection, depth and extra roots
  ---
  duration_ms: 122.415112
  type: 'test'
  ...
# Subtest: 7 Claude pruning keeps root, recent files, symlinks and deep nonempty directories
ok 2198 - 7 Claude pruning keeps root, recent files, symlinks and deep nonempty directories
  ---
  duration_ms: 1.130319
  type: 'test'
  ...
# Subtest: real runDir owners and tracked child and group probes protect test runs
ok 2199 - real runDir owners and tracked child and group probes protect test runs
  ---
  duration_ms: 56.255379
  type: 'test'
  ...
# Subtest: foreign child blocks its managed ancestors
ok 2200 - foreign child blocks its managed ancestors
  ---
  duration_ms: 0.793893
  type: 'test'
  ...
# Subtest: managed grace observes fresh root and immediate child and live real test run
ok 2201 - managed grace observes fresh root and immediate child and live real test run
  ---
  duration_ms: 1.653462
  type: 'test'
  ...
# Subtest: null tmux query preserves eligible entries in every scope
ok 2202 - null tmux query preserves eligible entries in every scope
  ---
  duration_ms: 0.512153
  type: 'test'
  ...
# Subtest: live session symlink refuses outside Claude tree; managed symlink is unlinked
ok 2203 - live session symlink refuses outside Claude tree; managed symlink is unlinked
  ---
  duration_ms: 0.975692
  type: 'test'
  ...
# Subtest: pruning at depth bound removes empty directory and preserves nonempty directory
ok 2204 - pruning at depth bound removes empty directory and preserves nonempty directory
  ---
  duration_ms: 0.289054
  type: 'test'
  ...
# Subtest: service temp root precedence and connector launch environment
ok 2205 - service temp root precedence and connector launch environment
  ---
  duration_ms: 126.580636
  type: 'test'
  ...
# Subtest: service protects starting sessions beyond grace
ok 2206 - service protects starting sessions beyond grace
  ---
  duration_ms: 86.716186
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b92538ba3a96.slice
# machine service listening on 127.0.0.1:39447
# Subtest: startup sweep seeds grace and periodic timer removes dead directory and closes
ok 2207 - startup sweep seeds grace and periodic timer removes dead directory and closes
  ---
  duration_ms: 163.10183
  type: 'test'
  ...
# Subtest: assigned Codex temp directory supports sandbox writes when usable
ok 2208 - assigned Codex temp directory supports sandbox writes when usable
  ---
  duration_ms: 143.060747
  type: 'test'
  ...
# Subtest: managed custody fence is checked immediately before removal and fails closed
ok 2209 - managed custody fence is checked immediately before removal and fails closed
  ---
  duration_ms: 1.291929
  type: 'test'
  ...
# Subtest: native scratch files survive unverified liveness until confirmed exit
ok 2210 - native scratch files survive unverified liveness until confirmed exit
  ---
  duration_ms: 129.272881
  type: 'test'
  ...
# Subtest: machine runs enforce eligibility, discovery and live keys
ok 2211 - machine runs enforce eligibility, discovery and live keys
  ---
  duration_ms: 305.438147
  type: 'test'
  ...
# Subtest: refusal invalid never runs the tool
ok 2212 - refusal invalid never runs the tool
  ---
  duration_ms: 22.892234
  type: 'test'
  ...
# Subtest: refusal server never runs the tool
ok 2213 - refusal server never runs the tool
  ---
  duration_ms: 15.65065
  type: 'test'
  ...
# Subtest: refusal keyless never runs the tool
ok 2214 - refusal keyless never runs the tool
  ---
  duration_ms: 15.21878
  type: 'test'
  ...
# Subtest: refusal missing never runs the tool
ok 2215 - refusal missing never runs the tool
  ---
  duration_ms: 18.008193
  type: 'test'
  ...
# Subtest: refusal ended never runs the tool
ok 2216 - refusal ended never runs the tool
  ---
  duration_ms: 13.240786
  type: 'test'
  ...
# Subtest: refusal ineligible never runs the tool
ok 2217 - refusal ineligible never runs the tool
  ---
  duration_ms: 13.830848
  type: 'test'
  ...
# Subtest: a corrupt key store returns its read error
ok 2218 - a corrupt key store returns its read error
  ---
  duration_ms: 22.205917
  type: 'test'
  ...
# Subtest: caller PATH finds a bare program
ok 2219 - caller PATH finds a bare program
  ---
  duration_ms: 76.438415
  type: 'test'
  ...
# Subtest: caller environment is passed and stored key overrides caller value
ok 2220 - caller environment is passed and stored key overrides caller value
  ---
  duration_ms: 104.366302
  type: 'test'
  ...
# Subtest: a key set after the session started is used on the next run
ok 2221 - a key set after the session started is used on the next run
  ---
  duration_ms: 100.864833
  type: 'test'
  ...
# Subtest: disconnect kills the running tool process group
ok 2222 - disconnect kills the running tool process group
  ---
  duration_ms: 140.145823
  type: 'test'
  ...
# Subtest: stop kills the running tool process group
ok 2223 - stop kills the running tool process group
  ---
  duration_ms: 140.463452
  type: 'test'
  ...
# Subtest: stop during discovery prevents spawning
ok 2224 - stop during discovery prevents spawning
  ---
  duration_ms: 24.086005
  type: 'test'
  ...
# Subtest: native tool roles run keyed scripts through the machine and shell
ok 2225 - native tool roles run keyed scripts through the machine and shell
  ---
  duration_ms: 769.455553
  type: 'test'
  ...
# Subtest: Done after an interrupted Back with HEAD at the return branch counts as success
ok 2226 - Done after an interrupted Back with HEAD at the return branch counts as success
  ---
  duration_ms: 2198.972526
  type: 'test'
  ...
# Subtest: Forget during an interrupted switch leaves pending, active and the return pin and last
ok 2227 - Forget during an interrupted switch leaves pending, active and the return pin and last
  ---
  duration_ms: 1833.159576
  type: 'test'
  ...
# Subtest: try A then B then back to the original branch
ok 2228 - try A then B then back to the original branch
  ---
  duration_ms: 3834.011861
  type: 'test'
  ...
# Subtest: a thread that removes an ignore rule: file not counted, back succeeds, file intact
ok 2229 - a thread that removes an ignore rule: file not counted, back succeeds, file intact
  ---
  duration_ms: 2753.090562
  type: 'test'
  ...
# Subtest: files appearing after back are listed
ok 2230 - files appearing after back are listed
  ---
  duration_ms: 2726.882695
  type: 'test'
  ...
# Subtest: a file untracked before and after Back is not in appeared
ok 2231 - a file untracked before and after Back is not in appeared
  ---
  duration_ms: 2724.973281
  type: 'test'
  ...
# Subtest: a new file in an originally ignored directory whose rule the thread removed is listed on Back
ok 2232 - a new file in an originally ignored directory whose rule the thread removed is listed on Back
  ---
  duration_ms: 3335.209098
  type: 'test'
  ...
# Subtest: Back refused while pending is set
ok 2233 - Back refused while pending is set
  ---
  duration_ms: 1969.464615
  type: 'test'
  ...
# Subtest: after an interrupted move between threads active is kept
ok 2234 - after an interrupted move between threads active is kept
  ---
  duration_ms: 2020.469453
  type: 'test'
  ...
# Subtest: return branch deleted or checked out elsewhere is refused
ok 2235 - return branch deleted or checked out elsewhere is refused
  ---
  duration_ms: 3972.859433
  type: 'test'
  ...
# Subtest: stale record: Back refused; Dismiss deletes return pin when its branch contains it, else keeps it
ok 2236 - stale record: Back refused; Dismiss deletes return pin when its branch contains it, else keeps it
  ---
  duration_ms: 6479.643322
  type: 'test'
  ...
# Subtest: folder replaced by another clone during a trial: Dismiss keeps entries marked old identity
ok 2237 - folder replaced by another clone during a trial: Dismiss keeps entries marked old identity
  ---
  duration_ms: 1736.261993
  type: 'test'
  ...
# Subtest: stale version on back, dismiss and forget is refused
ok 2238 - stale version on back, dismiss and forget is refused
  ---
  duration_ms: 1188.866496
  type: 'test'
  ...
# Subtest: required smudge filter failing on Back is interrupted, files recorded and no file deleted
ok 2239 - required smudge filter failing on Back is interrupted, files recorded and no file deleted
  ---
  duration_ms: 2508.652899
  type: 'test'
  ...
# Subtest: re-cloning after a completed Back allows Try
ok 2240 - re-cloning after a completed Back allows Try
  ---
  duration_ms: 4105.209074
  type: 'test'
  ...
# Subtest: tracked path colliding with an ignored file on Back is refused with the file intact
ok 2241 - tracked path colliding with an ignored file on Back is refused with the file intact
  ---
  duration_ms: 2610.990236
  type: 'test'
  ...
# Subtest: Try keeps an ignored directory intact when the thread tracks its path as a file
ok 2242 - Try keeps an ignored directory intact when the thread tracks its path as a file
  ---
  duration_ms: 1263.996116
  type: 'test'
  ...
# Subtest: Back keeps an ignored directory intact when the earlier branch tracks its path as a file
ok 2243 - Back keeps an ignored directory intact when the earlier branch tracks its path as a file
  ---
  duration_ms: 2697.514121
  type: 'test'
  ...
# Subtest: folder under state worktrees is refused
ok 2244 - folder under state worktrees is refused
  ---
  duration_ms: 693.32452
  type: 'test'
  ...
# Subtest: real git am in progress is refused
ok 2245 - real git am in progress is refused
  ---
  duration_ms: 1029.08141
  type: 'test'
  ...
# Subtest: a long switch does not delay the same project agent worktree queue
ok 2246 - a long switch does not delay the same project agent worktree queue
  ---
  duration_ms: 1319.877313
  type: 'test'
  ...
# Subtest: two symlink spellings of one folder pressed together are refused
ok 2247 - two symlink spellings of one folder pressed together are refused
  ---
  duration_ms: 1160.370574
  type: 'test'
  ...
# Subtest: index.lock is shown after nothing moved and hidden while a switch runs
ok 2248 - index.lock is shown after nothing moved and hidden while a switch runs
  ---
  duration_ms: 1898.444915
  type: 'test'
  ...
# Subtest: Status for stale, moved, trying-other and mismatch includes the right fields
ok 2249 - Status for stale, moved, trying-other and mismatch includes the right fields
  ---
  duration_ms: 2797.536325
  type: 'test'
  ...
# Subtest: capped file lists retain full files_count and appeared_count
ok 2250 - capped file lists retain full files_count and appeared_count
  ---
  duration_ms: 3625.655153
  type: 'test'
  ...
# Subtest: kept entries show missing and old_identity flags
ok 2251 - kept entries show missing and old_identity flags
  ---
  duration_ms: 430.129451
  type: 'test'
  ...
# Subtest: Status runs no content filter while active
ok 2252 - Status runs no content filter while active
  ---
  duration_ms: 2584.479351
  type: 'test'
  ...
# Subtest: required smudge filter failing on a move between threads records exact interrupted paths
ok 2253 - required smudge filter failing on a move between threads records exact interrupted paths
  ---
  duration_ms: 2861.975412
  type: 'test'
  ...
# Subtest: real git switch unable to unlink warning is interrupted
ok 2254 - real git switch unable to unlink warning is interrupted
  ---
  duration_ms: 1142.324796
  type: 'test'
  ...
# Subtest: commit subject containing unable to unlink gives plain success
ok 2255 - commit subject containing unable to unlink gives plain success
  ---
  duration_ms: 1180.321555
  type: 'test'
  ...
# Subtest: hanging filter subprocess outlives deadline and its whole process group is killed
ok 2256 - hanging filter subprocess outlives deadline and its whole process group is killed
  ---
  duration_ms: 1607.199903
  type: 'test'
  ...
# Subtest: delayed process filter failing after HEAD moved records files across reload
ok 2257 - delayed process filter failing after HEAD moved records files across reload
  ---
  duration_ms: 1670.649985
  type: 'test'
  ...
# Subtest: status says nothing_new until the thread branch has commits the folder lacks
ok 2258 - status says nothing_new until the thread branch has commits the folder lacks
  ---
  duration_ms: 738.881684
  type: 'test'
  ...
# Subtest: detached HEAD is distinguished from a symbolic-ref failure
ok 2259 - detached HEAD is distinguished from a symbolic-ref failure
  ---
  duration_ms: 139.576213
  type: 'test'
  ...
# Subtest: sequencer and resolved worktree directory are refused
ok 2260 - sequencer and resolved worktree directory are refused
  ---
  duration_ms: 311.329493
  type: 'test'
  ...
# Subtest: forget checks folder identity before deleting a pin
ok 2261 - forget checks folder identity before deleting a pin
  ---
  duration_ms: 782.863616
  type: 'test'
  ...
# Subtest: unexpected status exposes the current HEAD
ok 2262 - unexpected status exposes the current HEAD
  ---
  duration_ms: 563.167742
  type: 'test'
  ...
# Subtest: runSwitch journals process identity, signal exit and unlink warning
ok 2263 - runSwitch journals process identity, signal exit and unlink warning
  ---
  duration_ms: 19.916414
  type: 'test'
  ...
# Subtest: active Try backs up changes before updating
ok 2264 - active Try backs up changes before updating
  ---
  duration_ms: 2966.862001
  type: 'test'
  ...
# Subtest: backup HEAD guard refuses a moved copy without clearing
ok 2265 - backup HEAD guard refuses a moved copy without clearing
  ---
  duration_ms: 1333.637483
  type: 'test'
  ...
# Subtest: Back preflight distinguishes branch timeout from absence
ok 2266 - Back preflight distinguishes branch timeout from absence
  ---
  duration_ms: 1879.423318
  type: 'test'
  ...
# Subtest: backup journals and retires clearing around restore and rm
ok 2267 - backup journals and retires clearing around restore and rm
  ---
  duration_ms: 3653.514187
  type: 'test'
  ...
# Subtest: Back preserves half state if its branch disappears after detach
ok 2268 - Back preserves half state if its branch disappears after detach
  ---
  duration_ms: 2523.347754
  type: 'test'
  ...
# Subtest: Back keeps pending when branch attach does not move
ok 2269 - Back keeps pending when branch attach does not move
  ---
  duration_ms: 2705.253375
  type: 'test'
  ...
# Subtest: same HEAD Try updates state without a pending write
ok 2270 - same HEAD Try updates state without a pending write
  ---
  duration_ms: 343.633861
  type: 'test'
  ...
# Subtest: backup refuses unsafe directory entries before pinning
ok 2271 - backup refuses unsafe directory entries before pinning
  ---
  duration_ms: 1294.4193
  type: 'test'
  ...
# Subtest: backup refuses an unmerged index and a symlink parent
ok 2272 - backup refuses an unmerged index and a symlink parent
  ---
  duration_ms: 1296.091386
  type: 'test'
  ...
# Subtest: backup keeps dirty bytes pinned when required restore filter fails
ok 2273 - backup keeps dirty bytes pinned when required restore filter fails
  ---
  duration_ms: 3004.858293
  type: 'test'
  ...
# Subtest: Back leg one hook-created untracked files are reported
ok 2274 - Back leg one hook-created untracked files are reported
  ---
  duration_ms: 2739.595602
  type: 'test'
  ...
# Subtest: Back refuses a branch moving to submodule changes between legs
ok 2275 - Back refuses a branch moving to submodule changes between legs
  ---
  duration_ms: 2566.240768
  type: 'test'
  ...
# Subtest: same HEAD Back updates state without pending write
ok 2276 - same HEAD Back updates state without pending write
  ---
  duration_ms: 1441.302771
  type: 'test'
  ...
# Subtest: Finish completes or undoes a first interrupted Try, backing up dirty files
ok 2277 - Finish completes or undoes a first interrupted Try, backing up dirty files
  ---
  duration_ms: 3705.196492
  type: 'test'
  ...
# Subtest: Finish at Back mid attaches branch and preserves pending on failed attach
ok 2278 - Finish at Back mid attaches branch and preserves pending on failed attach
  ---
  duration_ms: 4862.004774
  type: 'test'
  ...
# Subtest: orphan identity guards and clearing process are non-blocking
ok 2279 - orphan identity guards and clearing process are non-blocking
  ---
  duration_ms: 49.905642
  type: 'test'
  ...
# Subtest: lightweight accepted, stale, busy and unreadable snapshots avoid status; dismiss preserves pin on timeout or low budget
ok 2280 - lightweight accepted, stale, busy and unreadable snapshots avoid status; dismiss preserves pin on timeout or low budget
  ---
  duration_ms: 6516.631026
  type: 'test'
  ...
# Subtest: Finish marks broken filter unrecoverable and retains the pinned backup
ok 2281 - Finish marks broken filter unrecoverable and retains the pinned backup
  ---
  duration_ms: 2739.697622
  type: 'test'
  ...
# Subtest: Finish at deleted Back branch is unrecoverable and dismiss at mid preserves active
ok 2282 - Finish at deleted Back branch is unrecoverable and dismiss at mid preserves active
  ---
  duration_ms: 4225.205351
  type: 'test'
  ...
# Subtest: unreadable and unexpected HEAD refuse Finish and Done
ok 2283 - unreadable and unexpected HEAD refuse Finish and Done
  ---
  duration_ms: 1862.745573
  type: 'test'
  ...
# Subtest: Finish Back mid refuses branch tip with submodule changes
ok 2284 - Finish Back mid refuses branch tip with submodule changes
  ---
  duration_ms: 2342.247843
  type: 'test'
  ...
# Subtest: Finish Back mid reports newly appeared unprotected files on successful attach
ok 2285 - Finish Back mid reports newly appeared unprotected files on successful attach
  ---
  duration_ms: 2458.922412
  type: 'test'
  ...
# Subtest: persisted unlink warning remains half-switched until clean Finish
ok 2286 - persisted unlink warning remains half-switched until clean Finish
  ---
  duration_ms: 1222.175113
  type: 'test'
  ...
# Subtest: clean Finish at Back from or to retains or clears the active trial
ok 2287 - clean Finish at Back from or to retains or clears the active trial
  ---
  duration_ms: 4506.217218
  type: 'test'
  ...
# Subtest: tokenless and mismatched process journals never signal the process
ok 2288 - tokenless and mismatched process journals never signal the process
  ---
  duration_ms: 789.955183
  type: 'test'
  ...
# Subtest: Done refuses a folder check timeout
ok 2289 - Done refuses a folder check timeout
  ---
  duration_ms: 1407.571169
  type: 'test'
  ...
# Subtest: backup preserves non-UTF-8 symlink target bytes
ok 2290 - backup preserves non-UTF-8 symlink target bytes
  ---
  duration_ms: 3351.994708
  type: 'test'
  ...
# Subtest: Finish reuses an identical backup pin instead of creating a duplicate
ok 2291 - Finish reuses an identical backup pin instead of creating a duplicate
  ---
  duration_ms: 3477.921399
  type: 'test'
  ...
# Subtest: Status reports a timed-out target lookup or ancestry check as an error
ok 2292 - Status reports a timed-out target lookup or ancestry check as an error
  ---
  duration_ms: 594.527993
  type: 'test'
  ...
# Subtest: Forget shares one request deadline across identity and ref deletion
ok 2293 - Forget shares one request deadline across identity and ref deletion
  ---
  duration_ms: 3511.720697
  type: 'test'
  ...
# Subtest: Status skips optional ancestry check when request budget is below 500ms
ok 2294 - Status skips optional ancestry check when request budget is below 500ms
  ---
  duration_ms: 21.537472
  type: 'test'
  ...
# Subtest: performBack refuses cleanly if return branch disappears before detaching
ok 2295 - performBack refuses cleanly if return branch disappears before detaching
  ---
  duration_ms: 1364.255179
  type: 'test'
  ...
# Subtest: Finish Back reports newly unignored protected file in appeared
ok 2296 - Finish Back reports newly unignored protected file in appeared
  ---
  duration_ms: 2408.570029
  type: 'test'
  ...
# Subtest: forget clears last.backed_up when deleting the backed-up ref
ok 2297 - forget clears last.backed_up when deleting the backed-up ref
  ---
  duration_ms: 3630.371127
  type: 'test'
  ...
# Subtest: validates all actions and their fields
ok 2298 - validates all actions and their fields
  ---
  duration_ms: 2.494216
  type: 'test'
  ...
# Subtest: record and protected list use the real folder hash and version every write
ok 2299 - record and protected list use the real folder hash and version every write
  ---
  duration_ms: 15.373567
  type: 'test'
  ...
# Subtest: lock is keyed by real folder path and advances its generation
ok 2300 - lock is keyed by real folder path and advances its generation
  ---
  duration_ms: 1.120489
  type: 'test'
  ...
# Subtest: git runner uses a deadline and reports killed
ok 2301 - git runner uses a deadline and reports killed
  ---
  duration_ms: 125.186827
  type: 'test'
  ...
# Subtest: git runner spawn failure resolves and Try refuses without crashing
ok 2302 - git runner spawn failure resolves and Try refuses without crashing
  ---
  duration_ms: 12.648128
  type: 'test'
  ...
# Subtest: outcome table honors removal warnings and signal exits
ok 2303 - outcome table honors removal warnings and signal exits
  ---
  duration_ms: 0.806698
  type: 'test'
  ...
# Subtest: wayPaths uses a plain fallback for Aborting-only stderr
ok 2304 - wayPaths uses a plain fallback for Aborting-only stderr
  ---
  duration_ms: 0.449813
  type: 'test'
  ...
# Subtest: protected filter excludes exact untracked paths only
ok 2305 - protected filter excludes exact untracked paths only
  ---
  duration_ms: 3.743512
  type: 'test'
  ...
# Subtest: folder checks reject service root, worktrees and operations in progress
ok 2306 - folder checks reject service root, worktrees and operations in progress
  ---
  duration_ms: 722.081867
  type: 'test'
  ...
# Subtest: Status on a repo with an LFS filter runs no filter; pending is interrupted after reload
ok 2307 - Status on a repo with an LFS filter runs no filter; pending is interrupted after reload
  ---
  duration_ms: 530.140286
  type: 'test'
  ...
# Subtest: first Try allows a slow ignored-files scan beyond the metadata deadline
ok 2308 - first Try allows a slow ignored-files scan beyond the metadata deadline
  ---
  duration_ms: 1878.467995
  type: 'test'
  ...
# Subtest: metadata timeout in folder check is reported as a timeout
ok 2309 - metadata timeout in folder check is reported as a timeout
  ---
  duration_ms: 764.769269
  type: 'test'
  ...
# Subtest: try from a clean branch acknowledges, switches and remembers the return point
ok 2310 - try from a clean branch acknowledges, switches and remembers the return point
  ---
  duration_ms: 1927.884614
  type: 'test'
  ...
# Subtest: a dirty first Try answers accepted then writes last as refused with the files
ok 2311 - a dirty first Try answers accepted then writes last as refused with the files
  ---
  duration_ms: 774.230269
  type: 'test'
  ...
# Subtest: try A, then B at the same sha updates the record without running git switch
ok 2312 - try A, then B at the same sha updates the record without running git switch
  ---
  duration_ms: 2082.320893
  type: 'test'
  ...
# Subtest: commit made while trying is pinned and listed; stale record refuses Try
ok 2313 - commit made while trying is pinned and listed; stale record refuses Try
  ---
  duration_ms: 3207.696721
  type: 'test'
  ...
# Subtest: Try refused while pending or index.lock exists; index.lock is reported and retained
ok 2314 - Try refused while pending or index.lock exists; index.lock is reported and retained
  ---
  duration_ms: 1549.033421
  type: 'test'
  ...
# Subtest: HEAD.lock refusal is reported as interrupted and leaves HEAD.lock intact
ok 2315 - HEAD.lock refusal is reported as interrupted and leaves HEAD.lock intact
  ---
  duration_ms: 1300.417811
  type: 'test'
  ...
# Subtest: post-checkout hook exiting nonzero or printing error follows its exit code
ok 2316 - post-checkout hook exiting nonzero or printing error follows its exit code
  ---
  duration_ms: 2336.277912
  type: 'test'
  ...
# Subtest: gitlink change with diff.ignoreSubmodules=all is refused
ok 2317 - gitlink change with diff.ignoreSubmodules=all is refused
  ---
  duration_ms: 785.44296
  type: 'test'
  ...
# Subtest: a second write while one runs refuses at once and Status hides index.lock
ok 2318 - a second write while one runs refuses at once and Status hides index.lock
  ---
  duration_ms: 1173.953638
  type: 'test'
  ...
# Subtest: ignored file in the way stays nothing moved with its path listed and file intact
ok 2319 - ignored file in the way stays nothing moved with its path listed and file intact
  ---
  duration_ms: 1159.046174
  type: 'test'
  ...
# Subtest: a pre-switch scan timing out writes refused in last with no pending
ok 2320 - a pre-switch scan timing out writes refused in last with no pending
  ---
  duration_ms: 672.184319
  type: 'test'
  ...
# Subtest: Status lock generation check does not publish interruption across a switch
ok 2321 - Status lock generation check does not publish interruption across a switch
  ---
  duration_ms: 556.835901
  type: 'test'
  ...
# Subtest: tracked and staged rename changes are listed and untouched
ok 2322 - tracked and staged rename changes are listed and untouched
  ---
  duration_ms: 798.395035
  type: 'test'
  ...
# Subtest: POST /v1/try requires the hub secret and validates inputs
ok 2323 - POST /v1/try requires the hub secret and validates inputs
  ---
  duration_ms: 548.451884
  type: 'test'
  ...
# Subtest: required smudge filter failing on a first Try records interruption across reload
ok 2324 - required smudge filter failing on a first Try records interruption across reload
  ---
  duration_ms: 1713.180031
  type: 'test'
  ...
# Subtest: same thread target advances and Status offers newest
ok 2325 - same thread target advances and Status offers newest
  ---
  duration_ms: 2727.324218
  type: 'test'
  ...
# Subtest: metadata calls are asynchronous and Status remains bounded when Git hangs
ok 2326 - metadata calls are asynchronous and Status remains bounded when Git hangs
  ---
  duration_ms: 251.448197
  type: 'test'
  ...
# Subtest: from a detached start and back
ok 2327 - from a detached start and back
  ---
  duration_ms: 2254.945658
  type: 'test'
  ...
# Subtest: Back backs up trial files, including index and symlink bytes
ok 2328 - Back backs up trial files, including index and symlink bytes
  ---
  duration_ms: 4197.056661
  type: 'test'
  ...
# Subtest: Back pins commits made while trying and backs up dirty files
ok 2329 - Back pins commits made while trying and backs up dirty files
  ---
  duration_ms: 3753.185148
  type: 'test'
  ...
# Subtest: back after the return branch advanced
ok 2330 - back after the return branch advanced
  ---
  duration_ms: 2966.370004
  type: 'test'
  ...
# Subtest: Done refused while index.lock exists
ok 2331 - Done refused while index.lock exists
  ---
  duration_ms: 1862.513265
  type: 'test'
  ...
# Subtest: Done after an interrupted Try with HEAD at the target keeps Switch back
ok 2332 - Done after an interrupted Try with HEAD at the target keeps Switch back
  ---
  duration_ms: 1967.652756
  type: 'test'
  ...
# Subtest: Try and status resolve the supplied named branch
ok 2333 - Try and status resolve the supplied named branch
  ---
  duration_ms: 1828.755918
  type: 'test'
  ...
# Subtest: Unity prep detects platforms and caches Windows lookup while fetching
ok 2334 - Unity prep detects platforms and caches Windows lookup while fetching
  ---
  duration_ms: 5.184758
  type: 'test'
  ...
# Subtest: Unity prep reports lookup and fetch failures
ok 2335 - Unity prep reports lookup and fetch failures
  ---
  duration_ms: 1.45422
  type: 'test'
  ...
# Subtest: Unity lookup carries its operation header
ok 2336 - Unity lookup carries its operation header
  ---
  duration_ms: 0.360091
  type: 'test'
  ...
# Subtest: runFetch invokes uvx with the expected arguments and reports the last stderr line
ok 2337 - runFetch invokes uvx with the expected arguments and reports the last stderr line
  ---
  duration_ms: 9.14219
  type: 'test'
  ...
# Subtest: uvx lookup is shared while tool fetch states stay separate
ok 2338 - uvx lookup is shared while tool fetch states stay separate
  ---
  duration_ms: 1.187919
  type: 'test'
  ...
# Subtest: update routes, checks, guards, stale recovery and detached runner
ok 2339 - update routes, checks, guards, stale recovery and detached runner
  ---
  duration_ms: 1101.841521
  type: 'test'
  ...
# Subtest: registered descriptor identity persists across stop and rejects other sessions and replaced files
ok 2340 - registered descriptor identity persists across stop and rejects other sessions and replaced files
  ---
  duration_ms: 8.569112
  type: 'test'
  ...
# Subtest: Windows captures register their exact output and remain available after stop
ok 2341 - Windows captures register their exact output and remain available after stop
  ---
  duration_ms: 1.775978
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45197
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=20 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=18 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=22 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=20 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=17 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: standalone replacement shares only exact registered predecessor captures
ok 2342 - standalone replacement shares only exact registered predecessor captures
  ---
  duration_ms: 621.490666
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34871
# Subtest: project lead copies both kinds from the authorized opened descriptor
ok 2343 - project lead copies both kinds from the authorized opened descriptor
  ---
  duration_ms: 77.947447
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34995
# machine service listening on 127.0.0.1:44965
# Subtest: legacy direct children bind only when saved lifetimes match the starter
ok 2344 - legacy direct children bind only when saved lifetimes match the starter
  ---
  duration_ms: 123.65745
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38513
# machine service listening on 127.0.0.1:41249
# Subtest: uploaded selections resolve and hand off atomically with durable ordered replay (symlink state: false)
ok 2345 - uploaded selections resolve and hand off atomically with durable ordered replay (symlink state: false)
  ---
  duration_ms: 234.608039
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41279
# machine service listening on 127.0.0.1:42529
# Subtest: uploaded selections resolve and hand off atomically with durable ordered replay (symlink state: true)
ok 2346 - uploaded selections resolve and hand off atomically with durable ordered replay (symlink state: true)
  ---
  duration_ms: 231.704208
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39135
# machine service listening on 127.0.0.1:45451
# Subtest: an interrupted publication resumes without duplicate files and an archive fence refuses pending admission
ok 2347 - an interrupted publication resumes without duplicate files and an archive fence refuses pending admission
  ---
  duration_ms: 159.006825
  type: 'test'
  ...
# Subtest: authorizes the opened descriptor within the authenticated scope
ok 2348 - authorizes the opened descriptor within the authenticated scope
  ---
  duration_ms: 9.81889
  type: 'test'
  ...
# Subtest: denies state, credentials, symlink and hardlink aliases; permits exact capture
ok 2349 - denies state, credentials, symlink and hardlink aliases; permits exact capture
  ---
  duration_ms: 6.947911
  type: 'test'
  ...
# Subtest: protects every default and named account and configured credential across callers
ok 2350 - protects every default and named account and configured credential across callers
  ---
  duration_ms: 10.957885
  type: 'test'
  ...
# Subtest: run reads the done code, caps output, and does not leak the token
ok 2351 - run reads the done code, caps output, and does not leak the token
  ---
  duration_ms: 88.956269
  type: 'test'
  ...
# Subtest: wrapper exit without done has null code, and closure is reported
ok 2352 - wrapper exit without done has null code, and closure is reported
  ---
  duration_ms: 84.080153
  type: 'test'
  ...
# Subtest: job remains running until the wrapper closes; timeout terminates it
ok 2353 - job remains running until the wrapper closes; timeout terminates it
  ---
  duration_ms: 743.044328
  type: 'test'
  ...
# Subtest: four started jobs are allowed and stop returns their copy keys
ok 2354 - four started jobs are allowed and stop returns their copy keys
  ---
  duration_ms: 157.702171
  type: 'test'
  ...
# Subtest: windows and shots are restricted to the session and reject minimized windows
ok 2355 - windows and shots are restricted to the session and reject minimized windows
  ---
  duration_ms: 360.019354
  type: 'test'
  ...
# Subtest: shots retain only the newest 50
ok 2356 - shots retain only the newest 50
  ---
  duration_ms: 131.122332
  type: 'test'
  ...
# Subtest: startup kills a matching wrapper first and never kills reused PIDs
ok 2357 - startup kills a matching wrapper first and never kills reused PIDs
  ---
  duration_ms: 61.732073
  type: 'test'
  ...
# Subtest: sweep terminates dead sessions and returns their copy keys
ok 2358 - sweep terminates dead sessions and returns their copy keys
  ---
  duration_ms: 229.227114
  type: 'test'
  ...
# Subtest: Unity discovery matches exact parsed paths, excludes helpers and distinguishes batch and ambiguity
ok 2359 - Unity discovery matches exact parsed paths, excludes helpers and distinguishes batch and ambiguity
  ---
  duration_ms: 174.373707
  type: 'test'
  ...
# Subtest: editor intents reconcile, survive cleanup and quit only matching identities
ok 2360 - editor intents reconcile, survive cleanup and quit only matching identities
  ---
  duration_ms: 499.517055
  type: 'test'
  ...
# Subtest: interrupted intent never claims an external editor and clears only after launcher and editor are absent
ok 2361 - interrupted intent never claims an external editor and clears only after launcher and editor are absent
  ---
  duration_ms: 287.636563
  type: 'test'
  ...
# Subtest: version resolution and starting state use project and mounted editor
ok 2362 - version resolution and starting state use project and mounted editor
  ---
  duration_ms: 1.537721
  type: 'test'
  ...
# Subtest: ordinary operations and startup continue through editor scan failures
ok 2363 - ordinary operations and startup continue through editor scan failures
  ---
  duration_ms: 284.321032
  type: 'test'
  ...
# Subtest: vanished processes and orphaned workers do not confuse discovery
ok 2364 - vanished processes and orphaned workers do not confuse discovery
  ---
  duration_ms: 77.981742
  type: 'test'
  ...
# Subtest: editor wait retries identity failures and records one observed exit with cleanup
ok 2365 - editor wait retries identity failures and records one observed exit with cleanup
  ---
  duration_ms: 197.165468
  type: 'test'
  ...
# Subtest: quit intent survives an uncertain request and prevents a second prompt
ok 2366 - quit intent survives an uncertain request and prevents a second prompt
  ---
  duration_ms: 186.6177
  type: 'test'
  ...
# Subtest: Godot restart keeps ownership and the fresh scan blocks an unrelated editor
ok 2367 - Godot restart keeps ownership and the fresh scan blocks an unrelated editor
  ---
  duration_ms: 1.31331
  type: 'test'
  ...
# Subtest: Godot gone and exit waits keep one return shape when a replacement is adopted
ok 2368 - Godot gone and exit waits keep one return shape when a replacement is adopted
  ---
  duration_ms: 1.094009
  type: 'test'
  ...
# Subtest: a game interrupt allows a later retry while a save prompt remains outstanding
ok 2369 - a game interrupt allows a later retry while a save prompt remains outstanding
  ---
  duration_ms: 1.084391
  type: 'test'
  ...
# Subtest: parses every operation
ok 2370 - parses every operation
  ---
  duration_ms: 2.278722
  type: 'test'
  ...
# Subtest: rejects invalid operations and arguments with 400
ok 2371 - rejects invalid operations and arguments with 400
  ---
  duration_ms: 2.191254
  type: 'test'
  ...
# Subtest: disk cache, thresholds, failures and real repository measurements
ok 2372 - disk cache, thresholds, failures and real repository measurements
  ---
  duration_ms: 65.377619
  type: 'test'
  ...
# Subtest: warning thresholds and no git size warning
ok 2373 - warning thresholds and no git size warning
  ---
  duration_ms: 46.732004
  type: 'test'
  ...
# Subtest: large git storage never produces a warning
ok 2374 - large git storage never produces a warning
  ---
  duration_ms: 6.79087
  type: 'test'
  ...
# Subtest: copy walk doubles typographic quotes without changing them
ok 2375 - copy walk doubles typographic quotes without changing them
  ---
  duration_ms: 6.376545
  type: 'test'
  ...
# Subtest: detects WSL and its mount root
ok 2376 - detects WSL and its mount root
  ---
  duration_ms: 4.238732
  type: 'test'
  ...
# Subtest: repairs interop without leaking token or mutating the input
ok 2377 - repairs interop without leaking token or mutating the input
  ---
  duration_ms: 0.663173
  type: 'test'
  ...
# Subtest: PowerShell startup failure includes interop guidance
ok 2378 - PowerShell startup failure includes interop guidance
  ---
  duration_ms: 6.184316
  type: 'test'
  ...
# Subtest: gitWin translates a Windows path and runs real git in the copy
ok 2379 - gitWin translates a Windows path and runs real git in the copy
  ---
  duration_ms: 60.806258
  type: 'test'
  ...
# Subtest: disabled and missing registrations are not interop
ok 2380 - disabled and missing registrations are not interop
  ---
  duration_ms: 1.079161
  type: 'test'
  ...
# Subtest: failed lookups recover and probes refresh successful paths
ok 2381 - failed lookups recover and probes refresh successful paths
  ---
  duration_ms: 187.653777
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-246c25886259.slice
# Subtest: marked Claude tool is rewritten once, written privately and removed at stop
ok 2382 - marked Claude tool is rewritten once, written privately and removed at stop
  ---
  duration_ms: 146.910373
  type: 'test'
  ...
# Subtest: status route checks only eligible tools without creating forwards
ok 2383 - status route checks only eligible tools without creating forwards
  ---
  duration_ms: 13.630202
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-5590c0b45e95.slice
# machine: session terminal is not ready: overlay
# Subtest: Codex and Antigravity receive private URLs
ok 2384 - Codex and Antigravity receive private URLs
  ---
  duration_ms: 2871.084794
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-3448d6fc04b7.slice
# machine: session terminal is not ready: overlay
# Subtest: interop off withholds marked tool and logs it for every CLI
ok 2385 - interop off withholds marked tool and logs it for every CLI
  ---
  duration_ms: 385.066537
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-46651a7fecb6.slice
# Subtest: off WSL loads original tool and emits no mark warnings
ok 2386 - off WSL loads original tool and emits no mark warnings
  ---
  duration_ms: 202.867236
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-21efb77ed9e4.slice
# wc-excluded-kimi-worker: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# wc-excluded-pi-worker: project tools: project tools aren't supported on Pi yet; this agent runs without them
# Subtest: reviewer, mapper, Kimi and Pi do not request forwards or Claude config
ok 2387 - reviewer, mapper, Kimi and Pi do not request forwards or Claude config
  ---
  duration_ms: 131.681954
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a9483fa1bae3.slice
# Subtest: shared forward survives both stops and concurrent records precede tmux
ok 2388 - shared forward survives both stops and concurrent records precede tmux
  ---
  duration_ms: 152.660556
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-823d5b42c27a.slice
# Subtest: startup restores recorded ports even with interop off and new starts are withheld
ok 2389 - startup restores recorded ports even with interop off and new starts are withheld
  ---
  duration_ms: 80.328594
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-0a859122af4a.slice
# Subtest: startup with no live wheelchair tmux session clears the forward record
ok 2390 - startup with no live wheelchair tmux session clears the forward record
  ---
  duration_ms: 59.74478
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-6c840198bd95.slice
# machine: failed to start PowerShell (spawn /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe ENOENT); WSL_INTEROP=(unset); check that interop is enabled in /etc/wsl.conf, then run wsl --shutdown from Windows and reopen WSL
# machine: failed to start PowerShell (spawn /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe ENOENT); WSL_INTEROP=(unset); check that interop is enabled in /etc/wsl.conf, then run wsl --shutdown from Windows and reopen WSL
# machine: failed to start PowerShell (spawn /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe ENOENT); WSL_INTEROP=(unset); check that interop is enabled in /etc/wsl.conf, then run wsl --shutdown from Windows and reopen WSL
# machine: failed to start PowerShell (spawn /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe ENOENT); WSL_INTEROP=(unset); check that interop is enabled in /etc/wsl.conf, then run wsl --shutdown from Windows and reopen WSL
# machine: failed to start PowerShell (spawn /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe ENOENT); WSL_INTEROP=(unset); check that interop is enabled in /etc/wsl.conf, then run wsl --shutdown from Windows and reopen WSL
# machine: failed to start PowerShell (spawn /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe ENOENT); WSL_INTEROP=(unset); check that interop is enabled in /etc/wsl.conf, then run wsl --shutdown from Windows and reopen WSL
# machine: session terminal is not ready: overlay
# machine: session terminal is not ready: overlay
# wc-proto-off: project tools: tool: couldn't reach Windows (Windows bridge not available); left out of this session
# wc-proto-off: project tools: __proto__: couldn't reach Windows (Windows bridge not available); left out of this session
# machine: failed to start PowerShell (spawn /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe ENOENT); WSL_INTEROP=(unset); check that interop is enabled in /etc/wsl.conf, then run wsl --shutdown from Windows and reopen WSL
# machine: failed to start PowerShell (spawn /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe ENOENT); WSL_INTEROP=(unset); check that interop is enabled in /etc/wsl.conf, then run wsl --shutdown from Windows and reopen WSL
# Subtest: a marked tool named __proto__ next to a wrapped Windows program is rewritten, never left at its Linux URL
ok 2391 - a marked tool named __proto__ next to a wrapped Windows program is rewritten, never left at its Linux URL
  ---
  duration_ms: 611.1776
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-911cd7c807f5.slice
# Subtest: windows status validates input, reports unavailable, thrown and timed-out checks and off WSL
ok 2392 - windows status validates input, reports unavailable, thrown and timed-out checks and off WSL
  ---
  duration_ms: 208.861337
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-994a8acec5a0.slice
# Subtest: project tools read route reports kernel WSL state
ok 2393 - project tools read route reports kernel WSL state
  ---
  duration_ms: 87.936923
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-f9d8a5b3f576.slice
# Subtest: startup retains ports for held native agents and unknown liveness
    # Subtest: live native
    ok 1 - live native
      ---
      duration_ms: 58.223752
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-5a785ae9c393.slice
    # Subtest: starting native
    ok 2 - starting native
      ---
      duration_ms: 54.957686
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-e1be4200df9f.slice
    # Subtest: stopped native
    ok 3 - stopped native
      ---
      duration_ms: 52.302722
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-5c7420f3ea82.slice
    # Subtest: unknown native
    ok 4 - unknown native
      ---
      duration_ms: 53.639457
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-9909a4ec2cca.slice
    # Subtest: unknown tmux
    ok 5 - unknown tmux
      ---
      duration_ms: 53.939332
      type: 'test'
      ...
# machine: screen startup cleanup failed: wcscreen-5df2428d6801.slice
    # Subtest: method absent
    ok 6 - method absent
      ---
      duration_ms: 48.036025
      type: 'test'
      ...
    1..6
ok 2394 - startup retains ports for held native agents and unknown liveness
  ---
  duration_ms: 322.575958
  type: 'test'
  ...
# Subtest: shared forward and serialized concurrent records; retry a failed record
ok 2395 - shared forward and serialized concurrent records; retry a failed record
  ---
  duration_ms: 17.511008
  type: 'test'
  ...
# Subtest: restart restores while unavailable, pipes, marks occupied port stale and replaces record
ok 2396 - restart restores while unavailable, pipes, marks occupied port stale and replaces record
  ---
  duration_ms: 40.264354
  type: 'test'
  ...
# Subtest: restart without wheelchair tmux empties record; missing record is harmless
ok 2397 - restart without wheelchair tmux empties record; missing record is harmless
  ---
  duration_ms: 2.245528
  type: 'test'
  ...
# Subtest: byte pipe preserves Host redirect and streams response pieces
ok 2398 - byte pipe preserves Host redirect and streams response pieces
  ---
  duration_ms: 182.720571
  type: 'test'
  ...
# Subtest: pre-OK client bytes arrive in order and header leftovers are delivered
ok 2399 - pre-OK client bytes arrive in order and header leftovers are delivered
  ---
  duration_ms: 137.80876
  type: 'test'
  ...
# Subtest: refusal closes without bytes, status last clears on next OK
ok 2400 - refusal closes without bytes, status last clears on next OK
  ---
  duration_ms: 77.196214
  type: 'test'
  ...
# Subtest: client FIN and reset before OK kill relay without changing last refusal
ok 2401 - client FIN and reset before OK kill relay without changing last refusal
  ---
  duration_ms: 78.72073
  type: 'test'
  ...
# Subtest: timeout, no header, long header and failed start settle once
ok 2402 - timeout, no header, long header and failed start settle once
  ---
  duration_ms: 925.701786
  type: 'test'
  ...
# Subtest: immediate OK and REFUSED headers beat process close
ok 2403 - immediate OK and REFUSED headers beat process close
  ---
  duration_ms: 68.668622
  type: 'test'
  ...
# Subtest: upload relay failure stays local and later connection succeeds
ok 2404 - upload relay failure stays local and later connection succeeds
  ---
  duration_ms: 91.131832
  type: 'test'
  ...
# Subtest: last server bytes are delivered before close
ok 2405 - last server bytes are delivered before close
  ---
  duration_ms: 36.592979
  type: 'test'
  ...
# Subtest: check uses check mode, reports headers and timeout without records or forwards
ok 2406 - check uses check mode, reports headers and timeout without records or forwards
  ---
  duration_ms: 1073.372145
  type: 'test'
  ...
# Subtest: pre-header buffering pauses a large upload and resumes in order
ok 2407 - pre-header buffering pauses a large upload and resumes in order
  ---
  duration_ms: 201.829894
  type: 'test'
  ...
# Subtest: stalled response applies backpressure while another connection works
ok 2408 - stalled response applies backpressure while another connection works
  ---
  duration_ms: 702.371978
  type: 'test'
  ...
# Subtest: stand-in relay exits on stdin closure
ok 2409 - stand-in relay exits on stdin closure
  ---
  duration_ms: 37.818842
  type: 'test'
  ...
# Subtest: project search, version, ignore and add-on
ok 2410 - project search, version, ignore and add-on
  ---
  duration_ms: 22.966886
  type: 'test'
  ...
# Subtest: editor classification and boundaries
ok 2411 - editor classification and boundaries
  ---
  duration_ms: 1.900727
  type: 'test'
  ...
# Subtest: interactive redirect resolves a pathless editor to the copy root
ok 2412 - interactive redirect resolves a pathless editor to the copy root
  ---
  duration_ms: 0.211817
  type: 'test'
  ...
# Subtest: candidate choice and saved location are freshly checked
ok 2413 - candidate choice and saved location are freshly checked
  ---
  duration_ms: 8.661469
  type: 'test'
  ...
# Subtest: engine selection and gate rules
ok 2414 - engine selection and gate rules
  ---
  duration_ms: 3.557576
  type: 'test'
  ...
# Subtest: scan rejects malformed identities and classifies batches and custom editor names
ok 2415 - scan rejects malformed identities and classifies batches and custom editor names
  ---
  duration_ms: 0.72974
  type: 'test'
  ...
# Subtest: search prefers standard, stable, then patch and preserves search order
ok 2416 - search prefers standard, stable, then patch and preserves search order
  ---
  duration_ms: 1.322798
  type: 'test'
  ...
# Subtest: saved location decisions and API responses agree
ok 2417 - saved location decisions and API responses agree
  ---
  duration_ms: 24.441164
  type: 'test'
  ...
# Subtest: metadata, process names, console redirect, and engine adapters
ok 2418 - metadata, process names, console redirect, and engine adapters
  ---
  duration_ms: 7.896701
  type: 'test'
  ...
# Subtest: deleted tracked projects and git check-ignore failures
ok 2419 - deleted tracked projects and git check-ignore failures
  ---
  duration_ms: 14.915959
  type: 'test'
  ...
# Subtest: saved wrong version
ok 2420 - saved wrong version
  ---
  duration_ms: 4.183868
  type: 'test'
  ...
# Subtest: saved standard build for C\#
ok 2421 - saved standard build for C\#
  ---
  duration_ms: 3.662427
  type: 'test'
  ...
# Subtest: saved executable upgraded in place
ok 2422 - saved executable upgraded in place
  ---
  duration_ms: 4.040372
  type: 'test'
  ...
# Subtest: saved executable missing
ok 2423 - saved executable missing
  ---
  duration_ms: 3.595108
  type: 'test'
  ...
# Subtest: location bodies, saved preference, corrupt state and internal failures
ok 2424 - location bodies, saved preference, corrupt state and internal failures
  ---
  duration_ms: 5.7588
  type: 'test'
  ...
# Subtest: process names and engine discover adapters
ok 2425 - process names and engine discover adapters
  ---
  duration_ms: 1.353998
  type: 'test'
  ...
# Subtest: gates require all inputs and honor only live records for this copy
ok 2426 - gates require all inputs and honor only live records for this copy
  ---
  duration_ms: 0.367725
  type: 'test'
  ...
# Subtest: a project that cannot be determined gives a user error
ok 2427 - a project that cannot be determined gives a user error
  ---
  duration_ms: 2.429983
  type: 'test'
  ...
# Subtest: health detects kernel and interop and never waits
ok 2428 - health detects kernel and interop and never waits
  ---
  duration_ms: 32.845751
  type: 'test'
  ...
# Subtest: Unity project and loaded tool independently enable guidance
ok 2429 - Unity project and loaded tool independently enable guidance
  ---
  duration_ms: 1.263334
  type: 'test'
  ...
# Subtest: startup timeout and sandbox instructions follow role
ok 2430 - startup timeout and sandbox instructions follow role
  ---
  duration_ms: 21.336428
  type: 'test'
  ...
# Subtest: permitted batch guidance uses the installed version or a placeholder
ok 2431 - permitted batch guidance uses the installed version or a placeholder
  ---
  duration_ms: 0.37538
  type: 'test'
  ...
# Subtest: assembled worker and verifier guidance excepts Unity from ordinary app stop and launch rules
ok 2432 - assembled worker and verifier guidance excepts Unity from ordinary app stop and launch rules
  ---
  duration_ms: 0.405659
  type: 'test'
  ...
# Subtest: Godot guidance follows role and leaves other prompts unchanged
ok 2433 - Godot guidance follows role and leaves other prompts unchanged
  ---
  duration_ms: 40.76827
  type: 'test'
  ...
# Subtest: Godot lines are complete and each role gets its own way out
ok 2434 - Godot lines are complete and each role gets its own way out
  ---
  duration_ms: 0.32802
  type: 'test'
  ...
# Subtest: Windows URL eligibility and textual rewrite
ok 2435 - Windows URL eligibility and textual rewrite
  ---
  duration_ms: 1.519666
  type: 'test'
  ...
# Subtest: Windows relay live
ok 2436 - Windows relay live # SKIP skipped: not WSL
  ---
  duration_ms: 0.819623
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-64c9ffa33483.slice
# machine service listening on 127.0.0.1:38763
# machine: screen startup cleanup failed: wcscreen-71e1f4be506c.slice
# machine service listening on 127.0.0.1:41971
# Subtest: route authentication, role restrictions and non-WSL tool filtering
ok 2437 - route authentication, role restrictions and non-WSL tool filtering
  ---
  duration_ms: 709.970886
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-93c76ed115d1.slice
# machine service listening on 127.0.0.1:36517
# Subtest: Windows tools ready before launch, timeout remains bounded, and program environment excludes token
ok 2438 - Windows tools ready before launch, timeout remains bounded, and program environment excludes token
  ---
  duration_ms: 1088.56566
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-70d7f86fd0e7.slice
# machine service listening on 127.0.0.1:41847
# machine: screen teardown failed: wcscreen-70d7f86fd0e7-test.slice
# machine: screen teardown failed: wcscreen-70d7f86fd0e7-test.slice
# Subtest: stop and merge remove copies and archive waits for final reconciliation
ok 2439 - stop and merge remove copies and archive waits for final reconciliation
  ---
  duration_ms: 1078.76778
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-45fc385c6c34.slice
# machine service listening on 127.0.0.1:40119
# Subtest: Codex launch passes bridge environment names to a Windows tool
ok 2440 - Codex launch passes bridge environment names to a Windows tool
  ---
  duration_ms: 424.370814
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-2c24534235cd.slice
# machine service listening on 127.0.0.1:33663
# wc-test-lead-4: project tools: project tools aren't supported on Pi yet; this agent runs without them
# wc-test-lead-5: project tools: project tools aren't supported on Kimi Code yet; this agent runs without them
# Subtest: readying uses the adapter loaded entries
ok 2441 - readying uses the adapter loaded entries
  ---
  duration_ms: 986.543391
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-e7ab61cfe06e.slice
# machine service listening on 127.0.0.1:37899
# wc-test-lead: project tools: windows_0, windows_1, windows_2, windows_3, windows_4, windows_5, windows_6, windows_7, windows_8, windows_9, windows_10, windows_11, windows_12, windows_13, windows_14, windows_15, windows_16, windows_17, windows_18, windows_19: skipped on Codex: .mcp.json is too large to pass on the command line
# Subtest: Codex readying follows the override budget
ok 2442 - Codex readying follows the override budget
  ---
  duration_ms: 318.280121
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-2bb28643e145.slice
# machine service listening on 127.0.0.1:37203
# Subtest: start writes Unity and cached bridge lines after the role prompt
ok 2443 - start writes Unity and cached bridge lines after the role prompt
  ---
  duration_ms: 767.103939
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-312d483d8fa5.slice
# machine service listening on 127.0.0.1:34153
# Subtest: start does not wait for an unresolved bridge probe
ok 2444 - start does not wait for an unresolved bridge probe
  ---
  duration_ms: 149.246143
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-595f76d0bcf6.slice
# machine service listening on 127.0.0.1:34775
# Subtest: concurrent editor and direct start share one launch
ok 2445 - concurrent editor and direct start share one launch
  ---
  duration_ms: 762.463455
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-7c36d77f14c6.slice
# machine service listening on 127.0.0.1:44335
# Subtest: different copies launch different editors
ok 2446 - different copies launch different editors
  ---
  duration_ms: 1009.996826
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-1d7bbf1a4e86.slice
# machine service listening on 127.0.0.1:33463
# Subtest: stop, sweep and restart preserve the editor
ok 2447 - stop, sweep and restart preserve the editor
  ---
  duration_ms: 756.677382
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-4c2760fdf40c.slice
# machine service listening on 127.0.0.1:42071
# Subtest: ten-minute status does not relaunch
ok 2448 - ten-minute status does not relaunch
  ---
  duration_ms: 721.233227
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-c783dccad06c.slice
# machine service listening on 127.0.0.1:46775
# Subtest: close, cancelled save prompt and reuse permit a later explicit close
ok 2449 - close, cancelled save prompt and reuse permit a later explicit close
  ---
  duration_ms: 1106.736903
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a5b444f16099.slice
# machine service listening on 127.0.0.1:44183
# machine: unresolved editor launch intent
# Subtest: unresolved launch intent remains blocked after restart
ok 2450 - unresolved launch intent remains blocked after restart
  ---
  duration_ms: 843.729782
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-4a270fadcb4b.slice
# machine service listening on 127.0.0.1:42205
# Subtest: missing window and refused quit are blocked for close and stop
ok 2451 - missing window and refused quit are blocked for close and stop
  ---
  duration_ms: 1110.845333
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b2eece86f086.slice
# machine service listening on 127.0.0.1:39849
# Subtest: worker handoff requires a synced copy and launches and closes that copy
ok 2452 - worker handoff requires a synced copy and launches and closes that copy
  ---
  duration_ms: 636.702788
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-41eb09999519.slice
# machine service listening on 127.0.0.1:37621
# Subtest: relative project path is guarded and launched as an absolute copy path
ok 2453 - relative project path is guarded and launched as an absolute copy path
  ---
  duration_ms: 599.603748
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b79d7cd0a51e.slice
# machine service listening on 127.0.0.1:43081
# Subtest: editor status polls Unity once
ok 2454 - editor status polls Unity once
  ---
  duration_ms: 685.423525
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-dafc983d1c1f.slice
# machine service listening on 127.0.0.1:37309
# Subtest: external editor and batch job are copy scoped and scan errors stay local
ok 2455 - external editor and batch job are copy scoped and scan errors stay local
  ---
  duration_ms: 1134.109003
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-19aad197cb21.slice
# machine service listening on 127.0.0.1:37733
# Subtest: archive retirement keeps an open Unity checkout and archives files saved on exit
ok 2456 - archive retirement keeps an open Unity checkout and archives files saved on exit
  ---
  duration_ms: 831.947059
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-e4a5fa9eabca.slice
# machine service listening on 127.0.0.1:38391
# Subtest: retirement refuses new launches while active and releases the refusal when kept
ok 2457 - retirement refuses new launches while active and releases the refusal when kept
  ---
  duration_ms: 697.85248
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-552e37b5de00.slice
# machine service listening on 127.0.0.1:39689
# Subtest: stopped verifier retries a save prompt once and retires after Unity exits
ok 2458 - stopped verifier retries a save prompt once and retires after Unity exits
  ---
  duration_ms: 751.513394
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-7b27c462caf6.slice
# machine service listening on 127.0.0.1:37943
# Subtest: an external Unity editor blocks verifier cleanup without a quit request
ok 2459 - an external Unity editor blocks verifier cleanup without a quit request
  ---
  duration_ms: 367.7395
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-958b4083f85a.slice
# machine service listening on 127.0.0.1:44503
# Subtest: non-Unity verifier removal does not scan for Unity
ok 2460 - non-Unity verifier removal does not scan for Unity
  ---
  duration_ms: 327.245907
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d64d373b9c88.slice
# machine service listening on 127.0.0.1:43539
# Subtest: planning cleanup retains its record until a stopped editor exits
ok 2461 - planning cleanup retains its record until a stopped editor exits
  ---
  duration_ms: 732.323305
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-486606b0c98b.slice
# machine service listening on 127.0.0.1:44239
# Subtest: worker removal waits for the editor and retries after exit
ok 2462 - worker removal waits for the editor and retries after exit
  ---
  duration_ms: 760.957422
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-3484133853cb.slice
# machine service listening on 127.0.0.1:34463
# machine: screen teardown failed: wcscreen-3484133853cb-test.slice
# machine: keeping Windows copy /tmp/wc-1000/3fe8d9819aab/wheelchair-test-run-3992632-IBM3yl/win-service-cLISqh/mnt/c/Users/Test/Wheelchair/copies/test/02af1d65fb65: checkout or retirement retained
# machine: screen teardown failed: wcscreen-3484133853cb-test.slice
# Subtest: legacy archive reports a save prompt and archives the final Windows save on retry
ok 2463 - legacy archive reports a save prompt and archives the final Windows save on retry
  ---
  duration_ms: 847.092764
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-fa200825a99a.slice
# machine service listening on 127.0.0.1:39205
# machine: keeping Windows copy /tmp/wc-1000/3fe8d9819aab/wheelchair-test-run-3992632-IBM3yl/win-service-uEsDLB/mnt/c/Users/Test/Wheelchair/copies/test/5f91c6baa9e3: checkout or retirement retained
# Subtest: confirmed archive reports a Unity save prompt and includes the final save on retry
ok 2464 - confirmed archive reports a Unity save prompt and includes the final save on retry
  ---
  duration_ms: 994.789599
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-1fd38697417c.slice
# machine service listening on 127.0.0.1:46561
# machine: keeping Windows copy /tmp/wc-1000/3fe8d9819aab/wheelchair-test-run-3992632-IBM3yl/win-service-DtWPtQ/mnt/c/Users/Test/Wheelchair/copies/test/a0e83d30cf21: checkout or retirement retained
# Subtest: confirmed archive keeps a hand-opened Godot copy and reports Godot attention
ok 2465 - confirmed archive keeps a hand-opened Godot copy and reports Godot attention
  ---
  duration_ms: 521.686466
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-74fdf1d7bc07.slice
# machine service listening on 127.0.0.1:37085
# Subtest: a persisted editor record without an engine is restored as Unity
ok 2466 - a persisted editor record without an engine is restored as Unity
  ---
  duration_ms: 609.509165
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-1e5890e90abd.slice
# machine service listening on 127.0.0.1:39015
# Subtest: comparison verifier retry retires only the copy while evidence is held
ok 2467 - comparison verifier retry retires only the copy while evidence is held
  ---
  duration_ms: 673.017503
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-85390fbd260b.slice
# machine service listening on 127.0.0.1:41673
# machine: screen teardown failed: wcscreen-85390fbd260b-test.slice
# Subtest: legacy archive reports a retained editor on a checkout it did not create
ok 2468 - legacy archive reports a retained editor on a checkout it did not create
  ---
  duration_ms: 604.109234
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-490d7fc8d271.slice
# machine service listening on 127.0.0.1:36629
# machine: keeping Windows copy /tmp/wc-1000/3fe8d9819aab/wheelchair-test-run-3992632-IBM3yl/win-service-P2TaWe/mnt/c/Users/Test/Wheelchair/copies/test/85f0a8aa482d: copy deletion refused
# machine: screen startup cleanup failed: wcscreen-0c399c4bd836.slice
# machine service listening on 127.0.0.1:35815
# machine: copy deletion failed
# Subtest: worker checkout removal records success when copy deletion is refused or throws
ok 2469 - worker checkout removal records success when copy deletion is refused or throws
  ---
  duration_ms: 714.555319
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-9396b9498ac6.slice
# machine service listening on 127.0.0.1:40631
# Subtest: sandboxed preparation requires owner close and reconciles saved edits
ok 2470 - sandboxed preparation requires owner close and reconciles saved edits
  ---
  duration_ms: 1360.932847
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-f3eb196685c1.slice
# machine service listening on 127.0.0.1:33587
# Subtest: sync, relaunch and new commits invalidate merge readiness
ok 2471 - sync, relaunch and new commits invalidate merge readiness
  ---
  duration_ms: 2099.450355
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-e50d5609400d.slice
# machine service listening on 127.0.0.1:41281
# Subtest: replacement worker can prepare its inherited checkout, but a shared lead checkout cannot
ok 2472 - replacement worker can prepare its inherited checkout, but a shared lead checkout cannot
  ---
  duration_ms: 815.84932
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-3074e066b211.slice
# machine service listening on 127.0.0.1:40345
# Subtest: refusing an older worker commit preserves readiness for its tip
ok 2473 - refusing an older worker commit preserves readiness for its tip
  ---
  duration_ms: 849.747046
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-66d39207baf6.slice
# machine service listening on 127.0.0.1:45867
# Subtest: preparation retries a cancelled save prompt and external editors are never asked to quit
ok 2474 - preparation retries a cancelled save prompt and external editors are never asked to quit
  ---
  duration_ms: 654.536309
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-70fed51b9762.slice
# machine service listening on 127.0.0.1:43903
# Subtest: unrelated refs and foreign Unity workers do not gate merges or scan Unity
ok 2475 - unrelated refs and foreign Unity workers do not gate merges or scan Unity
  ---
  duration_ms: 473.989297
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-01ea2514a764.slice
# machine service listening on 127.0.0.1:42883
# Subtest: a non-Unity worker merge does not scan Unity
ok 2476 - a non-Unity worker merge does not scan Unity
  ---
  duration_ms: 375.179498
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-3cd65b4cd4a8.slice
# machine service listening on 127.0.0.1:42469
# Subtest: native merge-worker requires Unity readiness and merges after preparation
ok 2477 - native merge-worker requires Unity readiness and merges after preparation
  ---
  duration_ms: 918.731618
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-09b84435029c.slice
# machine service listening on 127.0.0.1:41323
# Subtest: folder Godot tool selects the editor through the service
ok 2478 - folder Godot tool selects the editor through the service
  ---
  duration_ms: 535.811018
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-ed6959bc5ab2.slice
# machine service listening on 127.0.0.1:43269
# Subtest: Godot location route drives editor selection, clear and changed builds
ok 2479 - Godot location route drives editor selection, clear and changed builds
  ---
  duration_ms: 1813.73723
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-f79aab0b63fe.slice
# machine service listening on 127.0.0.1:32847
# Subtest: nested project start is managed and survives session stop
ok 2480 - nested project start is managed and survives session stop
  ---
  duration_ms: 574.986069
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d3ea2aeb3f9c.slice
# machine service listening on 127.0.0.1:42847
# Subtest: Godot without its tool stays ordinary through service lifecycle
ok 2481 - Godot without its tool stays ordinary through service lifecycle
  ---
  duration_ms: 425.496485
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-b0b43852e217.slice
# machine service listening on 127.0.0.1:42233
# Subtest: removing the tool and launching another session keeps Godot lifecycle ownership
ok 2482 - removing the tool and launching another session keeps Godot lifecycle ownership
  ---
  duration_ms: 985.045504
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-fc211710e360.slice
# machine service listening on 127.0.0.1:42749
# Subtest: retirement waits for the Godot game before requesting editor close
ok 2483 - retirement waits for the Godot game before requesting editor close
  ---
  duration_ms: 830.322299
  type: 'test'
  ...
# Subtest: state is persisted and unresolved paths are reported
ok 2484 - state is persisted and unresolved paths are reported
  ---
  duration_ms: 3.857491
  type: 'test'
  ...
# Subtest: reconcile transfers additions, edits, deletions, renames and independent changes
ok 2485 - reconcile transfers additions, edits, deletions, renames and independent changes
  ---
  duration_ms: 542.902477
  type: 'test'
  ...
# Subtest: text conflicts preserve the Windows version and mask markers until resolved
ok 2486 - text conflicts preserve the Windows version and mask markers until resolved
  ---
  duration_ms: 545.404557
  type: 'test'
  ...
# Subtest: add/add text conflicts hold markers back from Windows until resolved
ok 2487 - add/add text conflicts hold markers back from Windows until resolved
  ---
  duration_ms: 596.722298
  type: 'test'
  ...
# Subtest: binary and modify/delete conflicts choose Linux and save Windows
ok 2488 - binary and modify/delete conflicts choose Linux and save Windows
  ---
  duration_ms: 348.717755
  type: 'test'
  ...
# Subtest: refuses case collisions and leaves external symlinks out
ok 2489 - refuses case collisions and leaves external symlinks out
  ---
  duration_ms: 199.784164
  type: 'test'
  ...
# Subtest: refuses after two changes during apply without losing edits
ok 2490 - refuses after two changes during apply without losing edits
  ---
  duration_ms: 370.411748
  type: 'test'
  ...
# Subtest: interrupted Windows apply is resumed after another Linux edit
ok 2491 - interrupted Windows apply is resumed after another Linux edit
  ---
  duration_ms: 389.273046
  type: 'test'
  ...
# Subtest: raw bytes, executable mode, force-added and newly ignored files
ok 2492 - raw bytes, executable mode, force-added and newly ignored files
  ---
  duration_ms: 407.447134
  type: 'test'
  ...
# Subtest: seeding copies only ignored paths accepted by the new worktree
ok 2493 - seeding copies only ignored paths accepted by the new worktree
  ---
  duration_ms: 249.351456
  type: 'test'
  ...
# Subtest: seeding accepts robocopy success code 1 and reports failure code 8
ok 2494 - seeding accepts robocopy success code 1 and reports failure code 8
  ---
  duration_ms: 370.844347
  type: 'test'
  ...
# Subtest: first and second reconciles preserve seeded ignored files outside both indexes and base
ok 2495 - first and second reconciles preserve seeded ignored files outside both indexes and base
  ---
  duration_ms: 503.653389
  type: 'test'
  ...
# Subtest: seeding collapses a large ignored folder and keeps the command short
ok 2496 - seeding collapses a large ignored folder and keeps the command short
  ---
  duration_ms: 405.795736
  type: 'test'
  ...
# Subtest: deleting unresolved copies saves the Windows snapshot and removes copy refs
ok 2497 - deleting unresolved copies saves the Windows snapshot and removes copy refs
  ---
  duration_ms: 345.392233
  type: 'test'
  ...
# Subtest: concurrent reconciles for the same copy are serialized
ok 2498 - concurrent reconciles for the same copy are serialized
  ---
  duration_ms: 373.000354
  type: 'test'
  ...
# Subtest: interrupted conflict application retains marker masking on the next sync
ok 2499 - interrupted conflict application retains marker masking on the next sync
  ---
  duration_ms: 465.140005
  type: 'test'
  ...
# Subtest: later force-add, repeated tracked deletion, and successive Windows edits sync
ok 2500 - later force-add, repeated tracked deletion, and successive Windows edits sync
  ---
  duration_ms: 677.506389
  type: 'test'
  ...
# Subtest: clean checkout LFS and eol attributes do not transform bridge bytes
ok 2501 - clean checkout LFS and eol attributes do not transform bridge bytes
  ---
  duration_ms: 210.554747
  type: 'test'
  ...
# Subtest: a force-tracked ignored file survives repeated syncs and edits in both directions
ok 2502 - a force-tracked ignored file survives repeated syncs and edits in both directions
  ---
  duration_ms: 1096.710548
  type: 'test'
  ...
# Subtest: stand-in hands held calls to tool, caches paginated list and sets environment
ok 2503 - stand-in hands held calls to tool, caches paginated list and sets environment
  ---
  duration_ms: 146.036992
  type: 'test'
  ...
# Subtest: ready at start pipes messages and returns final exit status with stdin open
ok 2504 - ready at start pipes messages and returns final exit status with stdin open
  ---
  duration_ms: 98.009434
  type: 'test'
  ...
# Subtest: timeouts, cancellation and failed state resolve stand-in calls
ok 2505 - timeouts, cancellation and failed state resolve stand-in calls
  ---
  duration_ms: 291.710586
  type: 'test'
  ...
# Subtest: handoff failure replies and exits with stdin open
ok 2506 - handoff failure replies and exits with stdin open
  ---
  duration_ms: 96.668521
  type: 'test'
  ...
# Subtest: missing executable reports failure, before or after readiness
ok 2507 - missing executable reports failure, before or after readiness
  ---
  duration_ms: 90.28838
  type: 'test'
  ...
# Subtest: handoff timeout covers calls queued during initialization
ok 2508 - handoff timeout covers calls queued during initialization
  ---
  duration_ms: 263.643485
  type: 'test'
  ...
# Subtest: exiting during handoff fails queued requests
ok 2509 - exiting during handoff fails queued requests
  ---
  duration_ms: 93.361856
  type: 'test'
  ...
# Subtest: failed probe does not replace cache and client list is not cached
ok 2510 - failed probe does not replace cache and client list is not cached
  ---
  duration_ms: 207.610058
  type: 'test'
  ...
# Subtest: 3a starts without synthetic messages and signals stop the tool
ok 2511 - 3a starts without synthetic messages and signals stop the tool
  ---
  duration_ms: 190.733147
  type: 'test'
  ...
# Subtest: large final response is flushed with client stdin open
ok 2512 - large final response is flushed with client stdin open
  ---
  duration_ms: 172.497509
  type: 'test'
  ...
# Subtest: stdin close before ready exits without spawning
ok 2513 - stdin close before ready exits without spawning
  ---
  duration_ms: 41.266836
  type: 'test'
  ...
# Subtest: tool signal status is propagated
ok 2514 - tool signal status is propagated
  ---
  duration_ms: 81.070895
  type: 'test'
  ...
# Subtest: held calls fail immediately when readiness changes to failed
ok 2515 - held calls fail immediately when readiness changes to failed
  ---
  duration_ms: 70.214696
  type: 'test'
  ...
# Subtest: handoff suppresses cancelled requests and duplicate initialized notifications
ok 2516 - handoff suppresses cancelled requests and duplicate initialized notifications
  ---
  duration_ms: 1167.217078
  type: 'test'
  ...
# Subtest: missing or empty copy is absent from tool environment
ok 2517 - missing or empty copy is absent from tool environment
  ---
  duration_ms: 169.281028
  type: 'test'
  ...
# Subtest: signals close tool stdin and escalate through TERM and KILL
ok 2518 - signals close tool stdin and escalate through TERM and KILL
  ---
  duration_ms: 235.192177
  type: 'test'
  ...
# Subtest: closed client read end during tool output shuts down without crashing
ok 2519 - closed client read end during tool output shuts down without crashing
  ---
  duration_ms: 98.411846
  type: 'test'
  ...
# Subtest: closed client read end during large final response does not crash
ok 2520 - closed client read end during large final response does not crash
  ---
  duration_ms: 110.267903
  type: 'test'
  ...
# Subtest: tool exiting while receiving input does not crash proxy
ok 2521 - tool exiting while receiving input does not crash proxy
  ---
  duration_ms: 86.491966
  type: 'test'
  ...
# Subtest: command-only entry launches
ok 2522 - command-only entry launches
  ---
  duration_ms: 60.367703
  type: 'test'
  ...
# Subtest: handoff with empty list forwards held call after readiness
ok 2523 - handoff with empty list forwards held call after readiness
  ---
  duration_ms: 148.959529
  type: 'test'
  ...
# Subtest: idle socket reader closure shuts down within the probe and stop budgets
ok 2524 - idle socket reader closure shuts down within the probe and stop budgets
  ---
  duration_ms: 245.396395
  type: 'test'
  ...
# Subtest: OS pipe reader closure is detected and the tool stops within its budget
ok 2525 - OS pipe reader closure is detected and the tool stops within its budget
  ---
  duration_ms: 370.153937
  type: 'test'
  ...
# Subtest: pipe reader check stays disabled if parent has no reader initially
ok 2526 - pipe reader check stays disabled if parent has no reader initially
  ---
  duration_ms: 1096.006078
  type: 'test'
  ...
# Subtest: parent loss ends proxy with held pipes, pending output, and a writing tool
ok 2527 - parent loss ends proxy with held pipes, pending output, and a writing tool
  ---
  duration_ms: 2913.990984
  type: 'test'
  ...
# Subtest: socket probe skips pending stdout writes
ok 2528 - socket probe skips pending stdout writes
  ---
  duration_ms: 1454.66973
  type: 'test'
  ...
# Subtest: probe interval must be a positive integer
ok 2529 - probe interval must be a positive integer
  ---
  duration_ms: 143.075799
  type: 'test'
  ...
# Subtest: without cache holds list until ready or failure
ok 2530 - without cache holds list until ready or failure
  ---
  duration_ms: 375.841637
  type: 'test'
  ...
# Subtest: waitReady resolves and rejects on readiness, timeout and abort
ok 2531 - waitReady resolves and rejects on readiness, timeout and abort
  ---
  duration_ms: 106.596738
  type: 'test'
  ...
# Subtest: existing copy remains waiting until a post-start reconcile completes
ok 2532 - existing copy remains waiting until a post-start reconcile completes
  ---
  duration_ms: 344.931552
  type: 'test'
  ...
# Subtest: failed readying becomes ready after a later successful sync
ok 2533 - failed readying becomes ready after a later successful sync
  ---
  duration_ms: 209.357698
  type: 'test'
  ...
# Subtest: context errors before a readying task write failed
ok 2534 - context errors before a readying task write failed
  ---
  duration_ms: 13.872194
  type: 'test'
  ...
# Subtest: beforeLaunch resolves when the ready directory cannot be created
ok 2535 - beforeLaunch resolves when the ready directory cannot be created
  ---
  duration_ms: 21.977135
  type: 'test'
  ...
# Subtest: stop removes ready file and a late readying result cannot recreate it
ok 2536 - stop removes ready file and a late readying result cannot recreate it
  ---
  duration_ms: 221.359926
  type: 'test'
  ...
# Subtest: stop serializes behind an in-progress temporary ready write and removes it
ok 2537 - stop serializes behind an in-progress temporary ready write and removes it
  ---
  duration_ms: 210.456124
  type: 'test'
  ...
# Subtest: outer launch deadline uses the override and its default
ok 2538 - outer launch deadline uses the override and its default
  ---
  duration_ms: 101.784456
  type: 'test'
  ...
# Subtest: prepareLaunch uses its own deadline override and publishes a late copy
ok 2539 - prepareLaunch uses its own deadline override and publishes a late copy
  ---
  duration_ms: 267.935285
  type: 'test'
  ...
# Subtest: startup registers live native copies and handles unknown native owners
ok 2540 - startup registers live native copies and handles unknown native owners
  ---
  duration_ms: 14.440436
  type: 'test'
  ...
# Subtest: WSL Claude writes wrapped config and waiting before tmux; stop removes both
ok 2541 - WSL Claude writes wrapped config and waiting before tmux; stop removes both
  ---
  duration_ms: 295.246204
  type: 'test'
  ...
# Subtest: tmux failure removes both files and late readying cannot recreate them
ok 2542 - tmux failure removes both files and late readying cannot recreate them
  ---
  duration_ms: 259.997977
  type: 'test'
  ...
# Subtest: cancelled start removes both files and late readying cannot recreate them
ok 2543 - cancelled start removes both files and late readying cannot recreate them
  ---
  duration_ms: 282.595342
  type: 'test'
  ...
# Subtest: folder entries detect symlinked Windows programs and carry proxy options
ok 2544 - folder entries detect symlinked Windows programs and carry proxy options
  ---
  duration_ms: 19.720537
  type: 'test'
  ...
# Subtest: folder servers and scripts receive Windows wiring at service launch
ok 2545 - folder servers and scripts receive Windows wiring at service launch
  ---
  duration_ms: 334.326995
  type: 'test'
  ...
# Subtest: Windows HTTP folder tools forward without WSL interop
ok 2546 - Windows HTTP folder tools forward without WSL interop
  ---
  duration_ms: 49.064135
  type: 'test'
  ...
# Subtest: keyed Windows bridge waits for readiness and forwards environment names
ok 2547 - keyed Windows bridge waits for readiness and forwards environment names
  ---
  duration_ms: 274.962367
  type: 'test'
  ...
# Subtest: keyed folder entries forward Windows variables and omit the tool-list cache
ok 2548 - keyed folder entries forward Windows variables and omit the tool-list cache
  ---
  duration_ms: 21.351095
  type: 'test'
  ...
# Subtest: keyed unwrapped Windows launcher forwards declared names through WSLENV
ok 2549 - keyed unwrapped Windows launcher forwards declared names through WSLENV
  ---
  duration_ms: 131.330062
  type: 'test'
  ...
# Subtest: keyed HTTP folder entry carries the forwarded URL
ok 2550 - keyed HTTP folder entry carries the forwarded URL
  ---
  duration_ms: 0.636211
  type: 'test'
  ...
# Subtest: Godot prepares its copy without a ready-file proxy
ok 2551 - Godot prepares its copy without a ready-file proxy
  ---
  duration_ms: 228.194596
  type: 'test'
  ...
# Subtest: Godot prepares its copy alongside a ready-file proxy
ok 2552 - Godot prepares its copy alongside a ready-file proxy
  ---
  duration_ms: 262.690342
  type: 'test'
  ...
# Subtest: HTTP entries with stray args do not acquire Godot behavior
ok 2553 - HTTP entries with stray args do not acquire Godot behavior
  ---
  duration_ms: 47.072926
  type: 'test'
  ...
# wc-test-worker: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: native Windows launch writes waiting and passes values to CLI and shell before role
ok 2554 - native Windows launch writes waiting and passes values to CLI and shell before role
  ---
  duration_ms: 622.756319
  type: 'test'
  ...
# wc-test-worker: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: native Windows copy finishing after launch timeout publishes ready
ok 2555 - native Windows copy finishing after launch timeout publishes ready
  ---
  duration_ms: 390.571175
  type: 'test'
  ...
# wc-test-worker: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# machine: screen startup cleanup failed: wcscreen-95e7f144516b.slice
# Subtest: native saved Windows runner keeps ready file and ports across machine restart
ok 2556 - native saved Windows runner keeps ready file and ports across machine restart
  ---
  duration_ms: 511.299537
  type: 'test'
  ...
# wc-test-worker: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# machine: screen startup cleanup failed: wcscreen-b66210c5c284.slice
# Subtest: native starting Windows runner keeps ready file and ports across machine restart
ok 2557 - native starting Windows runner keeps ready file and ports across machine restart
  ---
  duration_ms: 488.215796
  type: 'test'
  ...
# Subtest: sweep removes dead files and keeps starting and live files in each directory without agy-tools
ok 2558 - sweep removes dead files and keeps starting and live files in each directory without agy-tools
  ---
  duration_ms: 16.473596
  type: 'test'
  ...
# Subtest: only ordinary settings files do not call tmux or remove anything
ok 2559 - only ordinary settings files do not call tmux or remove anything
  ---
  duration_ms: 4.933195
  type: 'test'
  ...
# Subtest: sweep keeps dead session ready and MCP files younger than 60 seconds
ok 2560 - sweep keeps dead session ready and MCP files younger than 60 seconds
  ---
  duration_ms: 5.321049
  type: 'test'
  ...
# Subtest: native owners hold exact ready names until saved stop, and unknown journals retain files
ok 2561 - native owners hold exact ready names until saved stop, and unknown journals retain files
  ---
  duration_ms: 6.268247
  type: 'test'
  ...
# Subtest: wraps only eligible Windows stdio entries and hashes original invocation
ok 2562 - wraps only eligible Windows stdio entries and hashes original invocation
  ---
  duration_ms: 1.683169
  type: 'test'
  ...
# Subtest: adapters emit replacements and report original classification
ok 2563 - adapters emit replacements and report original classification
  ---
  duration_ms: 5.436712
  type: 'test'
  ...
# Subtest: null withholds entries without warnings and replacement validation and budget still apply
ok 2564 - null withholds entries without warnings and replacement validation and budget still apply
  ---
  duration_ms: 2.513472
  type: 'test'
  ...
# Subtest: Godot guard is not a ready-file proxy for any connector
ok 2565 - Godot guard is not a ready-file proxy for any connector
  ---
  duration_ms: 1.666387
  type: 'test'
  ...
# Subtest: availability, role, session and argument checks are ordered
ok 2566 - availability, role, session and argument checks are ordered
  ---
  duration_ms: 38.569219
  type: 'test'
  ...
# Subtest: session environment applies to tool roles without creating state
ok 2567 - session environment applies to tool roles without creating state
  ---
  duration_ms: 2.235539
  type: 'test'
  ...
# Subtest: run timeout syncs, status syncs an exit and launch environment excludes the token
ok 2568 - run timeout syncs, status syncs an exit and launch environment excludes the token
  ---
  duration_ms: 892.760646
  type: 'test'
  ...
# Subtest: readying times out without blocking launch and does not create copies for ordinary sessions
ok 2569 - readying times out without blocking launch and does not create copies for ordinary sessions
  ---
  duration_ms: 240.425153
  type: 'test'
  ...
# Subtest: worker merge cleanup deletes its copy and stop does not reconcile
ok 2570 - worker merge cleanup deletes its copy and stop does not reconcile
  ---
  duration_ms: 253.058182
  type: 'test'
  ...
# Subtest: verifier stop returns immediately and deletes after its apps stop
ok 2571 - verifier stop returns immediately and deletes after its apps stop
  ---
  duration_ms: 260.979979
  type: 'test'
  ...
# Subtest: failed copies survive ordinary removal and archive, but verifier and merge removal delete them
ok 2572 - failed copies survive ordinary removal and archive, but verifier and merge removal delete them
  ---
  duration_ms: 1008.776353
  type: 'test'
  ...
# Subtest: archive waits for successful final sync then deletes the copy
ok 2573 - archive waits for successful final sync then deletes the copy
  ---
  duration_ms: 341.822235
  type: 'test'
  ...
# Subtest: archive removes the thread folder when the copy went with its worktree first
ok 2574 - archive removes the thread folder when the copy went with its worktree first
  ---
  duration_ms: 323.831077
  type: 'test'
  ...
# Subtest: archive waits once for a final sync and retains a failed copy
ok 2575 - archive waits once for a final sync and retains a failed copy
  ---
  duration_ms: 227.431362
  type: 'test'
  ...
# Subtest: a Windows copy waits for the exact native owner to exit even with no agent pane
ok 2576 - a Windows copy waits for the exact native owner to exit even with no agent pane
  ---
  duration_ms: 313.078035
  type: 'test'
  ...
# Subtest: sweep reconciles a dead lead with no apps
ok 2577 - sweep reconciles a dead lead with no apps
  ---
  duration_ms: 326.45493
  type: 'test'
  ...
# Subtest: sweep marks dead app copies and reconciles a shared thread worktree after a worker registered
ok 2578 - sweep marks dead app copies and reconciles a shared thread worktree after a worker registered
  ---
  duration_ms: 418.29719
  type: 'test'
  ...
# Subtest: tracker close callback marks the copy used
ok 2579 - tracker close callback marks the copy used
  ---
  duration_ms: 191.137579
  type: 'test'
  ...
# Subtest: sessions sharing a worktree share the copy and Windows tool use triggers stop sync
ok 2580 - sessions sharing a worktree share the copy and Windows tool use triggers stop sync
  ---
  duration_ms: 297.537889
  type: 'test'
  ...
# Subtest: archive deletes copies while retaining conflict refs
ok 2581 - archive deletes copies while retaining conflict refs
  ---
  duration_ms: 376.808669
  type: 'test'
  ...
# Subtest: cleanup removes a vanished linked worktree copy without a reconcile
ok 2582 - cleanup removes a vanished linked worktree copy without a reconcile
  ---
  duration_ms: 217.632251
  type: 'test'
  ...
# Subtest: info reports a PowerShell startup failure and environment names are case insensitive
ok 2583 - info reports a PowerShell startup failure and environment names are case insensitive
  ---
  duration_ms: 0.711716
  type: 'test'
  ...
# Subtest: launch and restart mark existing copies used and recover only live copies
ok 2584 - launch and restart mark existing copies used and recover only live copies
  ---
  duration_ms: 4.294028
  type: 'test'
  ...
# Subtest: launch marking causes a final reconcile after readying
ok 2585 - launch marking causes a final reconcile after readying
  ---
  duration_ms: 292.046112
  type: 'test'
  ...
# Subtest: without launch marking, readying does not cause a final reconcile
ok 2586 - without launch marking, readying does not cause a final reconcile
  ---
  duration_ms: 193.825025
  type: 'test'
  ...
# Subtest: restart recovery tracks a live lead and reconciles on stop
ok 2587 - restart recovery tracks a live lead and reconciles on stop
  ---
  duration_ms: 295.231623
  type: 'test'
  ...
# Subtest: editor and interactive start serialize by copy and reuse the same editor
ok 2588 - editor and interactive start serialize by copy and reuse the same editor
  ---
  duration_ms: 49.056842
  type: 'test'
  ...
# Subtest: editor worker handoff accepts only a registered live direct worker
ok 2589 - editor worker handoff accepts only a registered live direct worker
  ---
  duration_ms: 1.446796
  type: 'test'
  ...
# Subtest: a running job releases the copy lock for status and stop
ok 2590 - a running job releases the copy lock for status and stop
  ---
  duration_ms: 394.193974
  type: 'test'
  ...
# Subtest: archive waits for a status lock then performs final sync
ok 2591 - archive waits for a status lock then performs final sync
  ---
  duration_ms: 299.141474
  type: 'test'
  ...
# Subtest: checkout refusal is not recorded as a retirement gate refusal
ok 2592 - checkout refusal is not recorded as a retirement gate refusal
  ---
  duration_ms: 188.816365
  type: 'test'
  ...
# Subtest: native ownership retains a plain copy without preventing checkout removal
ok 2593 - native ownership retains a plain copy without preventing checkout removal
  ---
  duration_ms: 193.879698
  type: 'test'
  ...
# Subtest: Godot gates scan only enabled copies and never request quit while a game runs
ok 2594 - Godot gates scan only enabled copies and never request quit while a game runs
  ---
  duration_ms: 3.478214
  type: 'test'
  ...
# Subtest: Godot gate checks fresh evidence after exit and retains its engine on refusals
ok 2595 - Godot gate checks fresh evidence after exit and retains its engine on refusals
  ---
  duration_ms: 4.28972
  type: 'test'
  ...
# Subtest: nested Godot status and close follow the record while new launches follow engine choice
ok 2596 - nested Godot status and close follow the record while new launches follow engine choice
  ---
  duration_ms: 62.294037
  type: 'test'
  ...
# Subtest: interactive Godot starts redirect to the nested managed editor
ok 2597 - interactive Godot starts redirect to the nested managed editor
  ---
  duration_ms: 632.009317
  type: 'test'
  ...
# Subtest: status without a record chooses the current project, not historical Unity use
ok 2598 - status without a record chooses the current project, not historical Unity use
  ---
  duration_ms: 37.621271
  type: 'test'
  ...
# Subtest: saved custom Godot executable redirects root -e and reports multiple projects
ok 2599 - saved custom Godot executable redirects root -e and reports multiple projects
  ---
  duration_ms: 294.846665
  type: 'test'
  ...
# Subtest: unused engines add no Godot discovery to bridge operations or merge gates
ok 2600 - unused engines add no Godot discovery to bridge operations or merge gates
  ---
  duration_ms: 504.966331
  type: 'test'
  ...
# Subtest: synced but unopened Unity copy does not scan during merge gates
ok 2601 - synced but unopened Unity copy does not scan during merge gates
  ---
  duration_ms: 212.468543
  type: 'test'
  ...
# Subtest: hand-opened Godot blocks preparation, merge and retirement even with a Unity marker
ok 2602 - hand-opened Godot blocks preparation, merge and retirement even with a Unity marker
  ---
  duration_ms: 650.419748
  type: 'test'
  ...
# Subtest: a running Godot record survives tool removal and a new Unity marker
ok 2603 - a running Godot record survives tool removal and a new Unity marker
  ---
  duration_ms: 989.658873
  type: 'test'
  ...
# Subtest: Godot restart during quit wait or gone reply preserves ownership and retries once
ok 2604 - Godot restart during quit wait or gone reply preserves ownership and retries once
  ---
  duration_ms: 1445.244978
  type: 'test'
  ...
# Subtest: an unrelated editor found after a quit stays open and keeps the copy
ok 2605 - an unrelated editor found after a quit stays open and keeps the copy
  ---
  duration_ms: 481.977943
  type: 'test'
  ...
# Subtest: cancelled Godot save prompt is not requested again by retirement but explicit close retries
ok 2606 - cancelled Godot save prompt is not requested again by retirement but explicit close retries
  ---
  duration_ms: 644.70426
  type: 'test'
  ...
# Subtest: running Godot game blocks close, preparation and retirement until it ends
ok 2607 - running Godot game blocks close, preparation and retirement until it ends
  ---
  duration_ms: 651.087044
  type: 'test'
  ...
# Subtest: a game starting right after a close request blocks it, and the next close asks again
ok 2608 - a game starting right after a close request blocks it, and the next close asks again
  ---
  duration_ms: 524.245236
  type: 'test'
  ...
# Subtest: a game starting after Godot quit and a surviving batch each block retirement
ok 2609 - a game starting after Godot quit and a surviving batch each block retirement
  ---
  duration_ms: 1194.525332
  type: 'test'
  ...
# Subtest: failed final sync retains Godot engine on a Godot-only copy
ok 2610 - failed final sync retains Godot engine on a Godot-only copy
  ---
  duration_ms: 263.997594
  type: 'test'
  ...
# Subtest: win stop names a refused Godot quit and user errors have no generic suffix
ok 2611 - win stop names a refused Godot quit and user errors have no generic suffix
  ---
  duration_ms: 611.800237
  type: 'test'
  ...
# Subtest: verifier retirement sweep retries a restarted Godot once but not a cancelled prompt
ok 2612 - verifier retirement sweep retries a restarted Godot once but not a cancelled prompt
  ---
  duration_ms: 1276.683196
  type: 'test'
  ...
# [1970-01-01T00:00:00.000Z] slow-startup: open cold editor
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] editor starting after 0s, pid 42
# [1970-01-01T00:00:05.000Z] editor open and driver answered after 5s
# [1970-01-01T00:00:05.000Z] close requested: {"reason":"Quit requested; finish any save prompt and wait for the editor to exit.","state":"open","owned":true,"pid":42}
# [1970-01-01T00:00:05.000Z] editor exited after 0s
# [1970-01-01T00:00:05.000Z] slow-startup: Library seed handled
# [1970-01-01T00:00:00.000Z] clean-quit: open editor
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] editor starting after 0s, pid 42
# [1970-01-01T00:00:05.000Z] editor open and driver answered after 5s
# [1970-01-01T00:00:05.000Z] open succeeded
# [1970-01-01T00:00:05.000Z] edit succeeded
# [1970-01-01T00:00:05.000Z] save succeeded
# [1970-01-01T00:00:05.000Z] close requested: {"reason":"Quit requested; finish any save prompt and wait for the editor to exit.","state":"open","owned":true,"pid":42}
# [1970-01-01T00:00:05.000Z] editor exited after 0s
# [1970-01-01T00:00:05.000Z] sync succeeded
# [1970-01-01T00:00:05.000Z] saved object WheelchairLive-42 found in checkout
# [1970-01-01T00:00:00.000Z] slow-startup: open cold editor
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] clean-quit: open editor
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] editor starting after 0s, pid 42
# [1970-01-01T00:00:29.000Z] not covered - clean-quit: driver silent; windows: [{"handle":"9","class":"UnityWndClass","title":"Unity","enabled":true}]
# [1970-01-01T00:00:00.000Z] slow-startup: open cold editor
# [1970-01-01T00:00:00.000Z] editor open, owned, pid 42
# [1970-01-01T00:00:19.000Z] editor open and driver answered after 19s
# [1970-01-01T00:00:19.000Z] close requested: {"reason":"Quit requested; finish any save prompt and wait for the editor to exit.","state":"open","owned":true,"pid":42}
# [1970-01-01T00:00:19.000Z] editor exited after 0s
# [1970-01-01T00:00:19.000Z] slow-startup: Library seed handled
# [1970-01-01T00:00:00.000Z] slow-startup: open cold editor
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] editor starting after 0s, pid 42
# [1970-01-01T00:00:05.000Z] editor open and driver answered after 5s
# [1970-01-01T00:00:05.000Z] close requested: {"state":"blocked","reason":"Unity refused the quit request; close the editor or resolve its window and retry."}
# [1970-01-01T00:00:08.000Z] close retry: {"reason":"Quit requested; finish any save prompt and wait for the editor to exit.","state":"open","owned":true,"pid":42}
# [1970-01-01T00:00:09.000Z] editor exited after 4s
# [1970-01-01T00:00:09.000Z] slow-startup: Library seed handled
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] editor starting after 0s, pid 42
# [1970-01-01T00:00:05.000Z] editor open and driver answered after 5s
# [1970-01-01T00:00:05.000Z] reused pid 42 created 123
# [1970-01-01T00:00:05.000Z] lead stopped
# [1970-01-01T00:00:05.000Z] reused pid 42 created 123
# [1970-01-01T00:00:05.000Z] close requested: {"reason":"Quit requested; finish any save prompt and wait for the editor to exit.","state":"open","owned":true,"pid":42}
# [1970-01-01T00:00:05.000Z] editor exited after 0s
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] editor starting after 0s, pid 42
# [1970-01-01T00:00:05.000Z] editor open and driver answered after 5s
# [1970-01-01T00:00:05.000Z] restarting isolated unit
# [1970-01-01T00:00:05.000Z] reused pid 42 created 123
# [1970-01-01T00:00:05.000Z] close requested: {"reason":"Quit requested; finish any save prompt and wait for the editor to exit.","state":"open","owned":true,"pid":42}
# [1970-01-01T00:00:05.000Z] editor exited after 0s
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] editor starting after 0s, pid 42
# [1970-01-01T00:00:05.000Z] editor open and driver answered after 5s
# [1970-01-01T00:00:05.000Z] open dirty=false
# [1970-01-01T00:00:05.000Z] edit dirty=true
# [1970-01-01T00:00:05.000Z] {"reason":"Quit requested; finish any save prompt and wait for the editor to exit.","state":"open","owned":true,"pid":42}
# [1970-01-01T00:00:05.000Z] {"kept":[{"worktree":"/tmp/wc-1000/3fe8d9819aab/wheelchair-test-run-4035943-gWs52f/unity-live-ZW5s1W","reason":"save prompt"}]}
# [1970-01-01T00:00:05.000Z] ping dirty=true
# [1970-01-01T00:00:05.000Z] save dirty=false
# [1970-01-01T00:00:05.000Z] retained editor exited after 0s
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] editor starting after 0s, pid 42
# [1970-01-01T00:00:05.000Z] editor open and driver answered after 5s
# [1970-01-01T00:00:05.000Z] open dirty=false
# [1970-01-01T00:00:05.000Z] edit dirty=true
# [1970-01-01T00:00:05.000Z] {"reason":"Quit requested; finish any save prompt and wait for the editor to exit.","state":"open","owned":true,"pid":42}
# [1970-01-01T00:00:30.000Z] not covered - dirty-quit: save prompt missing: [{"handle":"9","class":"UnityWndClass","title":"Unity","enabled":false}]
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] editor starting after 0s, pid 42
# [1970-01-01T00:00:05.000Z] editor open and driver answered after 5s
# [1970-01-01T00:00:05.000Z] open dirty=false
# [1970-01-01T00:00:05.000Z] edit dirty=true
# [1970-01-01T00:00:05.000Z] {"reason":"Quit requested; finish any save prompt and wait for the editor to exit.","state":"open","owned":true,"pid":42}
# [1970-01-01T00:00:05.000Z] ping dirty=true
# [1970-01-01T00:00:05.000Z] reused pid 42 created 123
# [1970-01-01T00:00:05.000Z] save dirty=false
# [1970-01-01T00:00:05.000Z] close requested: {"reason":"Quit requested; finish any save prompt and wait for the editor to exit.","state":"open","owned":true,"pid":42}
# [1970-01-01T00:00:05.000Z] editor exited after 0s
# [1970-01-01T00:00:00.000Z] worker branch fixture-worker starts at aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
# [1970-01-01T00:00:00.000Z] editor starting, owned, pid 42
# [1970-01-01T00:00:00.000Z] editor starting after 0s, pid 42
# [1970-01-01T00:00:05.000Z] editor open and driver answered after 5s
# [1970-01-01T00:00:05.000Z] open dirty=false
# [1970-01-01T00:00:05.000Z] edit dirty=true
# [1970-01-01T00:00:05.000Z] save dirty=false
# [1970-01-01T00:00:05.000Z] prepare: {"state":"blocked","reason":"editor exiting"}
# [1970-01-01T00:00:07.000Z] prepare: {"state":"dirty","paths":["Assets/Live.unity","Assets/Live.unity.meta"]}
# [1970-01-01T00:00:07.000Z] worker absent after 2s
# [1970-01-01T00:00:07.000Z] Send this back to the worker
# [1970-01-01T00:00:07.000Z] prepare: {"state":"ready","head":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","branch":"fixture-worker"}
# [1970-01-01T00:00:07.000Z] worker absent after 0s
# [1970-01-01T00:00:07.000Z] merged aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa with WorkerLive-42
# [1970-01-01T00:00:07.000Z] worker checkout and copy gone
# Subtest: slow startup uses one editor and seeds after exit
ok 2613 - slow startup uses one editor and seeds after exit
  ---
  duration_ms: 3.675352
  type: 'test'
  ...
# Subtest: clean quit saves and syncs the object
ok 2614 - clean quit saves and syncs the object
  ---
  duration_ms: 1.016931
  type: 'test'
  ...
# Subtest: a duplicate editor fails
ok 2615 - a duplicate editor fails
  ---
  duration_ms: 0.577077
  type: 'test'
  ...
# Subtest: silent driver without a dialog is not covered
ok 2616 - silent driver without a dialog is not covered
  ---
  duration_ms: 0.914124
  type: 'test'
  ...
# Subtest: cancel targets only the silent modified-scene dialog
ok 2617 - cancel targets only the silent modified-scene dialog
  ---
  duration_ms: 0.371102
  type: 'test'
  ...
# Subtest: driver loads after the main window
ok 2618 - driver loads after the main window
  ---
  duration_ms: 1.262602
  type: 'test'
  ...
# Subtest: blocked quit is retried after three seconds
ok 2619 - blocked quit is retried after three seconds
  ---
  duration_ms: 0.952628
  type: 'test'
  ...
# Subtest: second session reuses the same process across lead stop
ok 2620 - second session reuses the same process across lead stop
  ---
  duration_ms: 0.581525
  type: 'test'
  ...
# Subtest: restart preserves ownership and process creation time
ok 2621 - restart preserves ownership and process creation time
  ---
  duration_ms: 0.549494
  type: 'test'
  ...
# Subtest: archive retains both folders without asking again
ok 2622 - archive retains both folders without asking again
  ---
  duration_ms: 1.19838
  type: 'test'
  ...
# Subtest: silent editor with no recognizable save prompt lacks coverage
ok 2623 - silent editor with no recognizable save prompt lacks coverage
  ---
  duration_ms: 1.435053
  type: 'test'
  ...
# Subtest: cancel keeps the modified scene in the same editor
ok 2624 - cancel keeps the modified scene in the same editor
  ---
  duration_ms: 0.569312
  type: 'test'
  ...
# Subtest: worker exit, dirty refusal, commit, preparation, merge and removal
ok 2625 - worker exit, dirty refusal, commit, preparation, merge and removal
  ---
  duration_ms: 1.581194
  type: 'test'
  ...
# Subtest: Godot scenario selection parses one, list and all, and rejects unknown
ok 2626 - Godot scenario selection parses one, list and all, and rejects unknown
  ---
  duration_ms: 0.291048
  type: 'test'
  ...
# Subtest: Godot preflight refuses a running Godot process
ok 2627 - Godot preflight refuses a running Godot process
  ---
  duration_ms: 0.205805
  type: 'test'
  ...
# Subtest: Godot process scan requires an explicit JSON list
ok 2628 - Godot process scan requires an explicit JSON list
  ---
  duration_ms: 0.204232
  type: 'test'
  ...
# Subtest: Godot driver answer waits for complete JSON
ok 2629 - Godot driver answer waits for complete JSON
  ---
  duration_ms: 0.270579
  type: 'test'
  ...
1..2629
# tests 2714
# suites 0
# pass 2710
# fail 1
# cancelled 0
# skipped 3
# todo 0
# duration_ms 328161.510685
```

### `node --test machine/test/screen.test.js (isolated rerun)`

```text
TAP version 13
# Subtest: screen lifecycle and isolation
ok 1 - screen lifecycle and isolation
  ---
  duration_ms: 545.801954
  type: 'test'
  ...
# Subtest: route rejects reviewer, invalid size and unavailable tmux
ok 2 - route rejects reviewer, invalid size and unavailable tmux
  ---
  duration_ms: 40.386942
  type: 'test'
  ...
# Subtest: run rebuilds environment, sandbox and command validation
ok 3 - run rebuilds environment, sandbox and command validation
  ---
  duration_ms: 328.039761
  type: 'test'
  ...
# Subtest: systemd versions and executable option-like commands
ok 4 - systemd versions and executable option-like commands
  ---
  duration_ms: 276.79085
  type: 'test'
  ...
# Subtest: generation reservation and sweep preserve current slice
ok 5 - generation reservation and sweep preserve current slice
  ---
  duration_ms: 244.475824
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-e295ebfc527c-thread.slice
# machine: screen teardown timed out: wcscreen-e295ebfc527c-thread.slice
# Subtest: archive tears down one thread slice and bumps each generation
ok 6 - archive tears down one thread slice and bumps each generation
  ---
  duration_ms: 640.070487
  type: 'test'
  ...
# Subtest: startup clears its own parent and retains counters
ok 7 - startup clears its own parent and retains counters
  ---
  duration_ms: 242.778897
  type: 'test'
  ...
# Subtest: missing tools and unavailable user bus
ok 8 - missing tools and unavailable user bus
  ---
  duration_ms: 56.861698
  type: 'test'
  ...
# Subtest: screenshot numbers survive stop and startup
ok 9 - screenshot numbers survive stop and startup
  ---
  duration_ms: 722.044382
  type: 'test'
  ...
# Subtest: starting generation survives sweep and late registration is fenced
ok 10 - starting generation survives sweep and late registration is fenced
  ---
  duration_ms: 569.316064
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-10f646a56e57-thread.slice
# Subtest: immediate teardown shares its deadline when stop stalls
ok 11 - immediate teardown shares its deadline when stop stalls
  ---
  duration_ms: 282.280962
  type: 'test'
  ...
# Subtest: run focus failure succeeds and a finished app is reported exited
ok 12 - run focus failure succeeds and a finished app is reported exited
  ---
  duration_ms: 320.773218
  type: 'test'
  ...
# Subtest: archive removes screen files and keeps them with an unfinished rebase
ok 13 - archive removes screen files and keeps them with an unfinished rebase
  ---
  duration_ms: 570.217564
  type: 'test'
  ...
# Subtest: archive keeps screen files when uploads cannot be removed
ok 14 - archive keeps screen files when uploads cannot be removed
  ---
  duration_ms: 290.907511
  type: 'test'
  ...
# Subtest: session stop kills the screen before removing a verifier worktree
ok 15 - session stop kills the screen before removing a verifier worktree
  ---
  duration_ms: 283.741904
  type: 'test'
  ...
# Subtest: failed key release locks input until screen stop
ok 16 - failed key release locks input until screen stop
  ---
  duration_ms: 590.961179
  type: 'test'
  ...
# Subtest: tmux disappearance kills the screen and dead Xvfb is treated as absent
ok 17 - tmux disappearance kills the screen and dead Xvfb is treated as absent
  ---
  duration_ms: 432.341299
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-63ebe8f6c8f6.slice
# Subtest: startup bounds stalled systemctl and still clears durable state
ok 18 - startup bounds stalled systemctl and still clears durable state
  ---
  duration_ms: 700.812677
  type: 'test'
  ...
# Subtest: focus failure after a new window opens still returns a successful run
ok 19 - focus failure after a new window opens still returns a successful run
  ---
  duration_ms: 344.291156
  type: 'test'
  ...
# Subtest: graceful screen stop escalates after three seconds
ok 20 - graceful screen stop escalates after three seconds
  ---
  duration_ms: 401.089933
  type: 'test'
  ...
# Subtest: screenTools reports missing tools in TOOLS order
ok 21 - screenTools reports missing tools in TOOLS order
  ---
  duration_ms: 28.593807
  type: 'test'
  ...
# Subtest: screen cap refuses second session, permits reuse and releases on stop
ok 22 - screen cap refuses second session, permits reuse and releases on stop
  ---
  duration_ms: 500.82396
  type: 'test'
  ...
# Subtest: simultaneous starts reserve exactly one screen
ok 23 - simultaneous starts reserve exactly one screen
  ---
  duration_ms: 189.842609
  type: 'test'
  ...
# Subtest: first state write failure releases slot without spawning scope
ok 24 - first state write failure releases slot without spawning scope
  ---
  duration_ms: 223.708701
  type: 'test'
  ...
# machine: write failed
# Subtest: final start write failure still removes cookie and signals slice
ok 25 - final start write failure still removes cookie and signals slice
  ---
  duration_ms: 218.912258
  type: 'test'
  ...
# Subtest: screenshots prune oldest 50 and preserve other files and numbering
ok 26 - screenshots prune oldest 50 and preserve other files and numbering
  ---
  duration_ms: 2833.093526
  type: 'test'
  ...
# machine: prune
# Subtest: pruning errors do not fail shots
ok 27 - pruning errors do not fail shots
  ---
  duration_ms: 246.888439
  type: 'test'
  ...
# Subtest: app pid and pgid are saved and status exposes pid
ok 28 - app pid and pgid are saved and status exposes pid
  ---
  duration_ms: 322.591964
  type: 'test'
  ...
# Subtest: launcher failure uses log reason and failed status ignores active scope
ok 29 - launcher failure uses log reason and failed status ignores active scope
  ---
  duration_ms: 386.523967
  type: 'test'
  ...
# Subtest: launcher signal before hand-over fails
ok 30 - launcher signal before hand-over fails
  ---
  duration_ms: 375.06857
  type: 'test'
  ...
# Subtest: handover timeout kills launcher and stops scope once with fixed reason
ok 31 - handover timeout kills launcher and stops scope once with fixed reason
  ---
  duration_ms: 920.86704
  type: 'test'
  ...
# Subtest: marker mode and app umask preserve service umask
ok 32 - marker mode and app umask preserve service umask
  ---
  duration_ms: 270.459961
  type: 'test'
  ...
# Subtest: missing interpreter and fast failing app after handover succeed
ok 33 - missing interpreter and fast failing app after handover succeed
  ---
  duration_ms: 452.887722
  type: 'test'
  ...
# machine: write failed
# machine: write failed
# machine: write failed
# Subtest: post-spawn and failed state write errors preserve handover outcome
ok 34 - post-spawn and failed state write errors preserve handover outcome
  ---
  duration_ms: 493.375357
  type: 'test'
  ...
# Subtest: asynchronous spawn error retains null process ids
ok 35 - asynchronous spawn error retains null process ids
  ---
  duration_ms: 346.073453
  type: 'test'
  ...
# Subtest: active scope followed by launcher exit without marker fails
ok 36 - active scope followed by launcher exit without marker fails
  ---
  duration_ms: 373.069513
  type: 'test'
  ...
# Subtest: stopping during handover fences failure and stops app scope
ok 37 - stopping during handover fences failure and stops app scope
  ---
  duration_ms: 512.704909
  type: 'test'
  ...
# Subtest: removed failure log falls back and archive does not recreate directory
ok 38 - removed failure log falls back and archive does not recreate directory
  ---
  duration_ms: 517.751471
  type: 'test'
  ...
# Subtest: unreadable failure log uses launcher fallback reason
ok 39 - unreadable failure log uses launcher fallback reason
  ---
  duration_ms: 368.460891
  type: 'test'
  ...
# Subtest: optional window manager detection requires both tools
ok 40 - optional window manager detection requires both tools
  ---
  duration_ms: 27.985399
  type: 'test'
  ...
# Subtest: openbox starts with isolated click-only config and drives windows
ok 41 - openbox starts with isolated click-only config and drives windows
  ---
  duration_ms: 750.57737
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is missing
ok 42 - openbox falls back when config path is missing
  ---
  duration_ms: 458.844569
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is wrong
ok 43 - openbox falls back when config path is wrong
  ---
  duration_ms: 471.898573
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: exited openbox leaves screen running
ok 44 - exited openbox leaves screen running
  ---
  duration_ms: 443.929985
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: stopping session during openbox readiness fences the save
ok 45 - stopping session during openbox readiness fences the save
  ---
  duration_ms: 1838.480264
  type: 'test'
  ...
# Subtest: disabled openbox preserves root listing and direct focus
ok 46 - disabled openbox preserves root listing and direct focus
  ---
  duration_ms: 617.049818
  type: 'test'
  ...
# Subtest: openbox not on PATH keeps today's window handling
ok 47 - openbox not on PATH keeps today's window handling # SKIP openbox installed on host
  ---
  duration_ms: 27.714409
  type: 'test'
  ...
# Subtest: screen launch wraps only sandboxed Codex for every CLI
ok 48 - screen launch wraps only sandboxed Codex for every CLI
  ---
  duration_ms: 957.24492
  type: 'test'
  ...
1..48
# tests 48
# suites 0
# pass 47
# fail 0
# cancelled 0
# skipped 1
# todo 0
# duration_ms 47903.996853
```

### `wc -l machine/service.js machine/lib/service/*.js | sort -n`

```text
    14 machine/lib/service/adapters.js
    17 machine/lib/service/files.js
    19 machine/lib/service/constants.js
    19 machine/lib/service/install.js
    32 machine/lib/service/session-view.js
    39 machine/lib/service/run-command.js
    40 machine/lib/service/values.js
    49 machine/lib/service/http.js
    50 machine/lib/service/routes.js
    50 machine/lib/service/start-options.js
    55 machine/lib/service/submissions.js
    64 machine/lib/service/repositories.js
    85 machine/lib/service/tool-prep-runs.js
    95 machine/lib/service/update.js
   131 machine/lib/service/succession.js
   143 machine/lib/service/git.js
   151 machine/lib/service/compaction.js
   157 machine/lib/service/transcripts.js
   166 machine/lib/service/plan-files.js
   173 machine/lib/service/accounts.js
   175 machine/lib/service/tmux.js
   176 machine/lib/service/state.js
   209 machine/lib/service/status.js
   225 machine/lib/service/verifier-stops.js
   239 machine/lib/service/message-start-records.js
   251 machine/lib/service/cleanup.js
   256 machine/lib/service/archive.js
   267 machine/lib/service/comparison-launch.js
   271 machine/lib/service/launch.js
   273 machine/service.js
   280 machine/lib/service/uploads.js
   282 machine/lib/service/routes-threads.js
   283 machine/lib/service/startup.js
   311 machine/lib/service/turn-activity.js
   315 machine/lib/service/stop.js
   326 machine/lib/service/routes-machine.js
   332 machine/lib/service/switch.js
   337 machine/lib/service/submit-records.js
   347 machine/lib/service/handoff.js
   350 machine/lib/service/follow-updates.js
   354 machine/lib/service/worktrees.js
   371 machine/lib/service/spool.js
   377 machine/lib/service/readiness.js
   394 machine/lib/service/routes-agent.js
   443 machine/lib/service/hooks.js
   445 machine/lib/service/start.js
   578 machine/lib/service/submit.js
 10016 total
```

### `Unassigned method proof (scratch source and output directory)`

```text
275 methods, 44 functions, 45 constants
/tmp/wc-1000/3fe8d9819aab/wheelchair-t1-proof/docs/plans/split-machine-service/split.js:26
  for (const { name } of actual) if (expected.filter(entry => entry.name === name).length !== 1) throw Error(`Unassigned or duplicated ${kind}: ${name}`);
                                                                                                 ^

Error: Unassigned or duplicated method: unassignedHandle
    at checkCoverage (/tmp/wc-1000/3fe8d9819aab/wheelchair-t1-proof/docs/plans/split-machine-service/split.js:26:104)
    at Object.<anonymous> (/tmp/wc-1000/3fe8d9819aab/wheelchair-t1-proof/docs/plans/split-machine-service/split.js:29:1)
    at Module._compile (node:internal/modules/cjs/loader:1781:14)
    at Object..js (node:internal/modules/cjs/loader:1913:10)
    at Module.load (node:internal/modules/cjs/loader:1505:32)
    at Function._load (node:internal/modules/cjs/loader:1309:12)
    at wrapModuleLoad (node:internal/modules/cjs/loader:254:19)
    at Function.executeUserEntryPoint [as runMain] (node:internal/modules/run_main:171:5)
    at node:internal/main/run_main_module:36:49

Node.js v22.23.5
```

### `Missing route anchor proof (scratch source and output directory)`

```text
275 methods, 44 functions, 45 constants
Manifest covers all methods, functions and constants
/tmp/wc-1000/3fe8d9819aab/wheelchair-t1-proof/docs/plans/split-machine-service/split.js:123
  if (routeIndexes[i] < 0 || (i && routeIndexes[i] <= routeIndexes[i - 1])) throw Error(`Missing or out-of-order route anchor: ${manifest.routes[i].anchor}`);
                                                                            ^

Error: Missing or out-of-order route anchor: if (request.method === 'POST' && url.pathname === '/v1/report-logs') {
    at Object.<anonymous> (/tmp/wc-1000/3fe8d9819aab/wheelchair-t1-proof/docs/plans/split-machine-service/split.js:123:83)
    at Module._compile (node:internal/modules/cjs/loader:1781:14)
    at Object..js (node:internal/modules/cjs/loader:1913:10)
    at Module.load (node:internal/modules/cjs/loader:1505:32)
    at Function._load (node:internal/modules/cjs/loader:1309:12)
    at wrapModuleLoad (node:internal/modules/cjs/loader:254:19)
    at Function.executeUserEntryPoint [as runMain] (node:internal/modules/run_main:171:5)
    at node:internal/main/run_main_module:36:49

Node.js v22.23.5
```

The scratch output directory was empty after both refusal proofs.

## CI-pinned lint follow-up

Installed eslint 9.39.5, espree 10.4.0 and globals 17.15.1 outside the repository.

```text
WHEELCHAIR_LINT_MODULES=$TMPDIR/lint/node_modules node test-support/code-checks.js
exit 0
warning: 235 files exceed 500 lines
warning: machine/lib/service/submit.js:1 file has 578 lines (new file; aim for 500)
warning: 260 functions exceed 100 own lines
warning: machine/lib/service/routes-agent.js:53 function routeAgentCards has 132 own lines (new function; aim for 100)
warning: skipped pyflakes: pyflakes is not installed
code checks: passed
```
