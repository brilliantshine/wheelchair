---
slug: lint-and-size-limits
status: ready-for-review
created: 2026-12-28
---

# Linting and file size limits

**Idea:** `IDEA.md`. Read it first. **Map:** `MAP.md`.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Page scripts share names across files through script order | How the linter learns each page's shared names without hiding real misspellings | yes | Settled: a trial with browser-only names found no false reports in page scripts; pages share names through `window` |
| W2 | Page-wide wrapper functions | Whether a wrapper that holds a whole file counts as a long function | yes | Settled by D7 |
| W3 | Inline script in `viewer/index.html`, not covered by a file-extension scan | Lint it or leave it out | yes | Deferred |
| W4 | A pull request opened before this lands can merge later and push main over a recorded size | Later pull requests must not fail for growth they did not cause | yes | Settled by D9 |
| W5 | The picker skips map entries for changed test files | How the new checks get selected for changed tests | yes | Settled by D10 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Two-part mode | Three splits wait on this; hardening can follow | user |
| D2 | ESLint, bug-catching rules only, as a dev dependency beside Playwright in `viewer/package.json` | Standard tool; the installer and agent worktrees already handle that folder; not a runtime dependency | defaulted |
| D3 | pyflakes for Python and ShellCheck for shell, required in the Linux pull request check | Only bug-level findings; few files, few findings today | defaulted |
| D4 | Fix undefined names everywhere and unused names in app code; record unused names in tests | 474 unused names today, 262 of them in tests, where cleanup has little value | defaulted |
| D5 | File size limits cover JavaScript, Python, shell, CSS and HTML, not Markdown or data | These are the files agents edit as code | defaulted |
| D6 | A frozen file may not grow. Agents put new code elsewhere or move code out; raising a recorded limit needs the user's approval | Keeps the limit real without blocking an urgent fix | user |
| D7 | Function length counts own lines only: nested multi-line functions count for themselves, not for the function around them | Page wrappers and modules built as one outer function would otherwise fail for holding a whole file, and the splits will use that pattern | defaulted |
| D8 | Functions warn over 100 own lines and fail over 200; today's longer ones are frozen | Nearly all functions already fit | user |
| D9 | An item may be as large as its record or its size on main, whichever is larger | A pull request opened earlier can merge late and push main past a record; the next one must not pay for it | defaulted |
| D10 | The check is its own suite, chosen for any changed code file and never cached | Changed tests skip the picker's map, and the answer depends on main | defaulted |
| D11 | Splits and renames may move recorded lines to new entries without asking; raising an entry needs an `approved` reason | The three later splits must not need approval for every moved function | defaulted |
| D12 | A missing tool is skipped with a warning locally and fails in the pull request check | Machines get ESLint only after their next update; Python and shell tools are not part of the installer | defaulted |
| D13 | MAP.md's Not checked items: inline scripts are deferred; the Python and shell function limit is deferred; exempt folders are named in S2; the rest do not affect the design | Final check before review | defaulted |

## Spec

### S1. One command

`node test-support/code-checks.js [--require-all] [--base <ref>] [--update]` runs every check
below on the checkout, prints all findings, and exits 1 if any check fails, 0 otherwise.

- It runs, in order: file sizes, function lengths, ESLint, pyflakes, ShellCheck. A failure in
  one does not stop the others.
- Findings print as `<file>:<line> <message>`. Warnings start `warning:` and never change the
  exit code. The last line is `code checks: passed` or `code checks: failed (<names>)`.
- **Missing tools.** ESLint, `globals` and `espree` load from `viewer/node_modules`, or from the
  folder in `WHEELCHAIR_LINT_MODULES` when set. `pyflakes` (else `python3 -m pyflakes`) and
  `shellcheck` come from `PATH`. When a tool is missing, print
  `warning: skipped <check>: <tool> is not installed` and carry on; with `--require-all` that is
  a failure. File sizes need no tool and always run; function lengths need `espree`.
- Node built-ins only, apart from those three modules. Works on Node 20 and later.

### S2. Which files

`test-support/code-scope.js` is the only list of what is checked. It reads `git ls-files` and
uses working-tree contents (skipping tracked files deleted from the tree).

- Kinds: `.js`/`.mjs`/`.cjs` (js), `.py` (python), `.sh` (shell), `.css`, `.html`; an
  extensionless file whose first line is a Python, sh or bash shebang counts as that kind.
- Exempt: `viewer/vendor/`, `docs/`, any `fixtures/` directory. Markdown, JSON and other data are
  not a listed kind, so generated `connectors/registry.json` and lockfiles are out.
- It also exports whether a file is a test: under `test/`, `tests/` or `test-support/`, or
  named `*.test.js` or `*.spec.js`.

### S3. Size rules

Owned by `test-support/code-size.js`. App and test files follow the same rules.

- **Files** (all kinds): lines are newline characters, plus one for an unterminated last line.
  Over 500 warns; over 1,000 fails unless allowed. Exactly 500 or 1,000 is within the limit.
- **Functions** (js only): own lines = the function's first to last line, inclusive, minus the
  full line span of each function nested directly inside it that spans more than one line. A
  nested function's own nested functions are subtracted from it, not again from the outer one.
  Over 100 warns; over 200 fails unless allowed. Methods, arrows, callbacks and immediately
  called wrappers all count. A file that does not parse fails, naming the file.
- **Function names** for the record: the function's own name, else the variable, property or
  method it is assigned to, else `<callee>(<first string argument>)` for a callback such as
  `test('...')`, else `anonymous`; prefixed with the names of its enclosing functions joined by
  ` > `. A repeated name in one file gets ` #2`, ` #3` in source order.
- Files already over 500 lines warn on every run. To keep output readable, print those and
  long-function warnings as one summary line each unless the item changed against the base
  (S4), in which case it prints in full.

**The record** is `test-support/size-limits.json`:
`{"files": {"<path>": <entry>}, "functions": {"<path>::<name>": <entry>}}`, keys sorted, one
entry per line. An entry is a line count, or `{"lines": n, "approved": "<reason>"}`.

- An item over the failing limit is allowed up to the larger of its recorded size and its size
  at the base (S4). Beyond that it fails, naming its size, its limit and that code should go in
  another file or function, or be moved out first.
- An item allowed only by its base size prints a warning that main outgrew the record.
- An item smaller than its record prints a warning to run `--update`; it does not fail, so two
  changes that shrink the same file never break each other.

**Changing the record.** When the base has a record, compare it with the working one:

- Raising an entry above both its base record and its size at the base fails unless it carries a
  non-empty `approved` reason that is new or changed in this change.
- A new entry passes without `approved` when the change frees at least as many recorded lines of
  the same kind (files or functions) as all its new unapproved entries add. Freed lines are
  those of entries lowered or removed. This is how a split or rename moves an existing giant.
  A new entry no larger than the item's size at the base also passes.
- Otherwise a new entry needs `approved`.

`--update` rewrites the record: it lowers entries to current sizes, drops entries now within
the limit or gone, raises an entry only as far as its size at the base, and adds new entries only
as the rules above allow without approval. It keeps an existing `approved` reason. It never
writes `approved`; whatever still needs approval is printed and still fails. When the base has no
record (this pull request), it records every item over the limit at its current size.

### S4. The base to compare with

The base is the commit named by `--base`; else, when `GITHUB_ACTIONS` is `true`, `HEAD^1`; else
the merge-base of `HEAD` with `origin/main`, or with `main` when `origin/main` is absent. In CI a
pull request is checked out as a merge commit, so `HEAD^1` is current main, and a push to main
compares with main before it. When no base resolves, print a warning and use the record alone.
Base contents come from git. Growth that is already on main therefore never fails the next pull
request.

### S5. ESLint

`eslint.config.js` at the repository root is the only place rules and known names live.
`code-checks.js` runs ESLint's own command with it. Rules, all errors, no style rules:

`no-undef`, `no-unused-vars`, `no-unreachable`, `no-const-assign`, `no-class-assign`,
`no-func-assign`, `no-import-assign`, `no-ex-assign`, `no-global-assign`, `no-redeclare`,
`no-dupe-keys`, `no-dupe-args`, `no-dupe-class-members`, `no-dupe-else-if`, `no-duplicate-case`,
`no-self-assign`, `no-self-compare`, `no-unsafe-finally`, `no-unsafe-negation`,
`no-unsafe-optional-chaining`, `no-compare-neg-zero`, `no-cond-assign`, `no-invalid-regexp`,
`no-obj-calls`, `no-setter-return`, `getter-return`, `no-sparse-arrays`,
`no-this-before-super`, `constructor-super`, `use-isnan`, `valid-typeof`,
`no-async-promise-executor`, `no-fallthrough`, `no-unused-labels`, `no-shadow-restricted-names`,
`no-unexpected-multiline`, `no-loss-of-precision`, `no-useless-catch`.

`no-unused-vars` ignores function arguments, caught errors, rest siblings and names starting `_`.

Known names per area (a script page must not know Node's names, so a slip is caught):

| Files | Parsed as | Known names |
|---|---|---|
| Node code (default) | CommonJS | Node |
| `viewer/pages/**`, browser scripts directly under `viewer/`, `secret-helper/web/**`, `sudo-helper/static/**` | script | browser, plus `module` and `require` for files that also load in Node |
| `viewer/test/**` | CommonJS | Node, browser, `WCProjectLeadDraft` |
| `connectors/pi/extension.js`, `connectors/pi/guard.js`, `*.mjs` | module | Node; the first also knows its two filled-in placeholders `HOOK_PATH` and `SESSION_NAME` |

A page name another script provides is used through `window` today; keep it that way rather than
adding names to the config.

ESLint gets its ignore list from `code-scope.js`. Inline scripts in HTML are not linted (Deferred).

**Recorded findings** use ESLint's own suppressions file, `test-support/lint-suppressions.json`,
which counts findings per file and rule and fails when a file gains one. Only `no-unused-vars` in
test files may be recorded. Pass `--pass-on-unpruned-suppressions` in normal runs. `--update`
prunes it, and adds to it only when the base has no such file. `code-checks.js` fails if it
holds another rule or an app file.

### S6. Python and shell

- `pyflakes` over the python files; any finding fails.
- `shellcheck -S warning` over the shell files; any finding fails.

### S7. Today's findings

A trial on 2026-12-28 found, with these rules: 53 unused names in app code, 225 in tests, 5
`no-unsafe-finally`, one duplicate key, one real undefined name, 2 pyflakes and 7 ShellCheck
findings.

- Remove unused names in app code when the value has no side effect; when the right-hand side does
  something, keep the call and drop only the name. If a name looks like a forgotten use, that is
  a possible bug: report it in the task report instead of guessing.
- `viewer/app/wc.js:500` has `ok: false` twice. The second one wins over `...failure`; keep that
  outcome and remove the first.
- `viewer/test/app-chat.test.js:952` uses `currentBoard`, which does not exist. Give the stub a
  value the test means, and keep its assertions.
- `no-unsafe-finally`: check each. Keep intentional behaviour with a one-line disable that says
  why; otherwise restructure without changing what is thrown.
- pyflakes: remove `codecs` from `secret-helper/broker_security.py` and `grp` from
  `sudo-helper/helper.py`. Neither changes behaviour, so installed helpers need no reinstall.
- ShellCheck: fix real ones; for names filled in at run time (`install.sh`) add a directive with
  the reason.
- Unused names in tests are recorded, not fixed.
- No behaviour changes anywhere in this item.

### S8. Where it runs

- **Pull requests:** a new `code-checks` job in `.github/workflows/ci.yml` on `ubuntu-latest`:
  checkout with `fetch-depth: 2`, Node 20, `npm ci --ignore-scripts` in `viewer`, pyflakes pinned
  to one version through `pipx`, the runner's own ShellCheck, then
  `node test-support/code-checks.js --require-all`. The other jobs and the portable list are
  unchanged.
- **Picker:** a tenth suite, `code-checks`, with a 300-second limit, run directly under
  `supervised-run.js` and never through `cached-run.js`, because its answer depends on the base.
  In a normal (non-reuse) query it is selected for any changed path, including deleted ones,
  changed tests and both ends of a rename, that `code-scope.js` counts as code by path, or that
  is `eslint.config.js`, `test-support/size-limits.json`, `test-support/lint-suppressions.json`,
  `viewer/package.json` or `viewer/package-lock.json`. An extensionless path is judged by its
  contents at the head. Selecting it never counts as covering a file, so every existing choice
  stays the same. `--full` includes it. `--reuse` is unchanged: only prose qualifies there.
- **Full run:** `full-run.sh` runs it as a tenth suite, directly, and lists it in `summary.txt`.

### S9. Dependencies

`eslint` 9.39.5, `globals` 17.15.1 and `espree` (the version that ESLint uses) become exact
`devDependencies` in `viewer/package.json`, with the lockfile updated. No runtime dependency, root
`package.json` or build step. Until a machine updates, its checkout lacks them, and S1's skip
applies.

**While building:** a worktree's `viewer/node_modules` is a link to the user's own clone. Never run
`npm install` or `npm ci` in a worktree's `viewer/`; it would change or wipe the clone's packages.
Update the lockfile in a scratch copy of the two package files (`npm install
--package-lock-only`), install the tools in a scratch folder, and point
`WHEELCHAIR_LINT_MODULES` at its `node_modules`. `pyflakes` goes in a scratch virtual environment.

### S10. Written rules

- `CONTRIBUTING.md` gets a section "Code size and linting": the command, the limits, how own lines
  are counted, what is exempt, how to record a shrink or a split (`--update`), that new code goes
  in another file when one is frozen, and that **raising a limit needs the user's approval: a
  worker asks its lead, the lead asks the user, and the reason goes in `approved`**. It also says
  to remove unused names instead of recording new ones. Its Validation and CI text names the new
  check.
- Root `AGENTS.md`: the Verification list, the `test-support/` row, the `ci.yml` row, and a row
  for `eslint.config.js`. Update `viewer/AGENTS.md` only if its dependency text becomes untrue.

### S11. Landing

Sizes are recorded last. After merging current main and before the final check, the builder runs
`--update` again, so the record matches what will land. The same holds if main moves while the
pull request waits: a merge that grew a frozen file is refreshed with `--update`.

### Owners

- Which files are checked, and what is a test: `test-support/code-scope.js`; used by
  `code-size.js`, `code-checks.js`, `eslint.config.js` and `pick-tests.js`.
- Size limits and record rules: `test-support/code-size.js`; called by `code-checks.js`.
- Recorded sizes: `test-support/size-limits.json`; written by `--update` and by hand for `approved`.
- Lint rules and known names: `eslint.config.js`; read by ESLint.
- Recorded lint findings: `test-support/lint-suppressions.json`; written by `--update`.
- When the suite is selected: `test-support/pick-tests.js`.

### Not in scope

Splitting any file, style rules, editing protocol role files, and any change to app behaviour.

### Validation

New files `test-support/test/code-size.test.js` and `test-support/test/code-checks.test.js` use
small temporary git repositories. Existing `pick-tests.test.js` and `full-run.test.js` are extended.

| Covers | Command | Must show |
|---|---|---|
| S2, S3, S4 | `node --test test-support/test/code-size.test.js` | limits at 500/501 and 1,000/1,001; own-line counting with nested, one-line and wrapper functions; frozen item same, smaller, larger; growth already on the base does not fail; raise with and without `approved`; a split funded by freed lines and one that is not; rename; `--update` never raises past the base; first recording; no base |
| S1, S5, S6 | `node --test test-support/test/code-checks.test.js` | skip against `--require-all` for each missing tool; one failure does not stop the rest; suppressions file with another rule or an app file fails. Cases needing real ESLint skip when it is absent |
| S8 | `node --test test-support/test/pick-tests.test.js test-support/test/full-run.test.js` | selection for a changed app file, test, stylesheet, deleted file, extensionless script and record file; none for prose; ten suites; earlier selections unchanged |
| S5, S6, S7 | `node test-support/code-checks.js --require-all` with the scratch tools | passes on the branch |
| S5 | the same command after adding, in a scratch copy, a misspelled name to a Node file and to a page script | fails naming file and line for both |
| S7 | the picker's commands for the branch | pass |
| S8 | the pull request's `code-checks` job | passes |

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| F1 | Lint the script written inside `viewer/index.html` | One file; the size limit already covers it | planning | Needs a small extractor so ESLint reports the right line |
| F2 | Lint and size-check test fixtures | Mostly captured data; a few are fake command-line tools | planning | `machine/test/fixtures`, `viewer/test/fixtures`; separate the code from the data first |
| F3 | Limit long functions in Python and shell | 17 Python and 38 shell files, one over 1,000 lines | planning | Python can use its own `ast` module; shell has no easy parser |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-28

**Input:** `25e8995e263b08cdd67d46b7055f29fed2fd9082`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

## Prior Work

None.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-28: first look at other threads: no live thread overlaps. PR 437 is open and should be
  checked for growth of recorded files when sizes are recorded.
