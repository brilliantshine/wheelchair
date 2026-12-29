---
slug: lint-and-size-limits
status: verifying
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
| W4 | A pull request opened before this lands can merge later and push main over a recorded size | Later pull requests must not fail for growth they did not cause | yes | Settled by D14 |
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
| D14 | Compare with main instead of keeping a list of recorded sizes; only approved increases are written down. Supersedes D9 and D11 | The limit falls by itself when a file shrinks, and nothing can go stale | idea-change (card 08f78345-4d3f-20d0-7d9f-e03970251549) |
| D15 | A new file over 1,000 lines always needs approval, even in a split; a moved function may stay as long as it was | Review showed a split could otherwise make several new giants | review-round-1 |
| D16 | Naming a frozen unnamed function keeps its allowance even when the file has other unnamed functions | Nearly every page file has unnamed callbacks, and the later splits will name their wrappers | defaulted |

## Spec

### S1. One command

`node test-support/code-checks.js [--require-all] [--base <ref>]` runs every check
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
uses working-tree contents, skipping tracked files deleted from the tree. New files git does not
track yet are not checked; when there are any of a listed kind, one warning says to commit them
first.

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
- Existing items over a warning limit print as one count per check. Items this change adds or
  makes longer print in full.

**Main is the record.** There is no list of sizes. An item over a failing limit is judged against
the base (S4):

- **Unchanged file:** nothing in it can fail.
- **File over 1,000 lines:** passes when it is no longer than the same path at the base, or, for a
  rename git detects (`-M`), than the old path. Otherwise it fails.
- **Functions over 200 own lines:** a function's name is its own name, else the variable, property
  or method it is assigned to, else the name of the function it is passed to, else `anonymous`.
  Within a file (following a detected rename), take each name's functions as a list of own-line
  counts, longest first, in the base and now. The first now may not exceed the first at the base,
  the second the second, and so on. Position in the file does not matter.
- **Renamed functions:** one that fails the rule above still passes when it matches, one to one, a
  function at least as long at the base in the same file, whose name that file no longer has. This
  covers giving an unnamed wrapper a name. An old function without its own or assigned name
  (`anonymous`, or named after the function it is passed to) qualifies even though the file still
  has other unnamed functions, as long as no current function over 200 own lines is already matched
  to it.
- **Moved functions:** it also passes when it matches, one to one, a function of the same name in
  another changed file, at least as long at the base, which that file no longer has. Only a
  function's own or assigned name counts here, never `anonymous` or the name of the function it is
  passed to, so one `test(...)` callback cannot stand in for another. This is how a split moves an existing giant function.
  A new file over 1,000 lines gets no such allowance.
- A failure names the item, its size, what it may be, and that code should go in another file or
  function, or be moved out first.

**Approved increases** live in `test-support/size-approvals.json`:
`{"files": {"<path>": {"lines": n, "reason": "<text>"}}, "functions": {"<path>::<name>": {...}}}`,
starting empty. An entry lets the item reach `lines`, but only when its `reason` is non-empty and
new or different from the base; after it lands, main holds the new size and the entry does nothing.
Changing `lines` alone has no effect. A function entry covers every function of that name in that
file, each up to `lines`. Every entry
in effect prints a warning, so an increase is never silent.

### S4. The base to compare with

The base is the commit named by `--base`; else, when `GITHUB_ACTIONS` is `true`, `HEAD^1`; else
the merge-base of `HEAD` with `origin/main`, or with `main` when `origin/main` is absent. In CI a
pull request is checked out as a merge commit, so `HEAD^1` is current main, and a push to main
compares with main before it. Growth already on main therefore never fails a later pull request,
and a branch behind main is judged on the merged result. Base contents come from git; the current
side is the working tree.

When no base resolves, the comparisons are skipped with a warning, and fail with `--require-all`.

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
which counts findings per file and rule and fails when a file goes over its count. Runs pass
`--pass-on-unpruned-suppressions`. `code-checks.js` also fails when the file holds a rule other than
`no-unused-vars`, an app file, or, when the base has this file, a new path or a higher count than
the base. A renamed or split test file has its unused names removed instead.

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
- `viewer/app/wc.js:500` has `ok: false` twice. The second one wins over `...failure`. Keep that
  outcome and the key order, without a repeated key.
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
  is `eslint.config.js`, `test-support/size-approvals.json`, `test-support/lint-suppressions.json`,
  `viewer/package.json` or `viewer/package-lock.json`. An extensionless path is judged by its
  contents at the head, or at the base when the head lacks it. Selecting it does not count as
  covering a file, except `eslint.config.js`, which selects only `code-checks` and `test-support`.
  The fallback for an unknown file keeps choosing the nine existing suites and does not add this
  one, so every other choice stays the same. `--full` includes it. `--reuse` is unchanged: only prose qualifies there.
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
  are counted, what is exempt, that sizes are compared with main, that new code goes in another file
  when one is frozen, and that **raising a limit needs the user's approval: a
  worker asks its lead, the lead asks the user, and the size and reason go in
  `size-approvals.json`**. It also says
  to remove unused names instead of recording new ones. Its Validation and CI text names the new
  check. The Test hygiene rule to extend existing test files gains one exception: when that file is
  frozen, add a test file named for the behaviour it covers. Names after rounds, gaps or fixes stay
  banned.
- Root `AGENTS.md`: the Verification list, the `test-support/` row, the `ci.yml` row, and a row
  for `eslint.config.js`. Update `viewer/AGENTS.md` only if its dependency text becomes untrue.

### Owners

- Which files are checked, and what is a test: `test-support/code-scope.js`; used by
  `code-size.js`, `code-checks.js`, `eslint.config.js` and `pick-tests.js`.
- Size limits and comparison rules: `test-support/code-size.js`; called by `code-checks.js`.
- Approved increases: `test-support/size-approvals.json`; edited by hand after the user agrees.
- Lint rules and known names: `eslint.config.js`; read by ESLint.
- Recorded lint findings: `test-support/lint-suppressions.json`; written by ESLint's
  `--suppress-rule` once here and `--prune-suppressions` later.
- When the suite is selected: `test-support/pick-tests.js`.

### Not in scope

Splitting any file, style rules, editing protocol role files, and any change to app behaviour.

### Flow

```mermaid
flowchart TD
  A[Changed code file] --> B[code-checks.js]
  B --> C[ESLint, pyflakes, ShellCheck]
  B --> D{Over the failing limit?}
  D -->|no| P[Pass]
  D -->|yes| E{No longer than on main,<br/>or moved from there?}
  E -->|yes| P
  E -->|no| F{New approval with a reason?}
  F -->|yes| W[Pass with a warning]
  F -->|no| X[Fail: move code out or ask]
  C -->|clean or already recorded| P
  C -->|new finding| X2[Fail with file and line]
```

### Validation

New files `test-support/test/code-size.test.js` and `test-support/test/code-checks.test.js` use
small temporary git repositories. Existing `pick-tests.test.js` and `full-run.test.js` are extended.

| Covers | Command | Must show |
|---|---|---|
| S2, S3, S4 | `node --test test-support/test/code-size.test.js` | limits at 500/501 and 1,000/1,001; own-line counting with nested, one-line and wrapper functions; frozen file and function same, smaller, larger; growth already on the base does not fail; a merge larger than current main does; file rename; a small same-named function added before a frozen one, and two reordered; a moved function, one copied while the original stays, and an unrelated `test(...)` callback; an unnamed function given a name; a new file over 1,000 beside a shrunk giant fails; approval new, unchanged, without a reason, and with only `lines` changed; approval for the second of two same-named functions; an untracked file warns and is not checked; no base; no `espree`: file sizes still checked and function cases skipped |
| S1, S5, S6 | `node --test test-support/test/code-checks.test.js` | skip against `--require-all` for each missing tool; one failure does not stop the rest; a suppressions file with another rule, an app file, a new path or a raised count fails. Cases needing real ESLint skip when it is absent |
| S8 | `node --test test-support/test/pick-tests.test.js test-support/test/full-run.test.js` | selection for a changed app file, test, stylesheet, deleted file, extensionless script, deleted extensionless script and approvals file; `eslint.config.js` alone; none for prose or an unmapped non-code file; ten suites in `--full`; earlier selections unchanged |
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
| Two pull requests that both grow the same frozen file can each pass and merge close together, leaving it longer than either check saw | The worst outcome is a slightly longer file; later pull requests are held to the new size, and making every pull request re-run against the newest main would slow all merges | review-round-2 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | With `espree` absent, `full-run.sh`'s `code-checks` and `test-support` suites still run: file sizes are checked, the function check reports its skip, and the function tests skip instead of failing | 1 |
| C2 | Commit a 1,001-line scratch file, run the command the picker prints and the full run with other suites stubbed: both exit nonzero, the first names the file, and `summary.txt` has a failed `code-checks` row | 1 |

## Review Rounds

### Round 1 — 2026-12-28

**Input:** `25e8995e263b08cdd67d46b7055f29fed2fd9082`. **Outcome:** unclean.

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Freed lines let unrelated new giants in | upheld | Budget rule removed; D14, D15 |
| intent | major | Test hygiene law says to extend test files that are now frozen | upheld | S10 amends that rule |
| intent | minor | A split that forgets `--update` leaves the old limit | upheld | No record to forget; D14 |
| intent | minor | `eslint.config.js` alone selects all suites | upheld | S8 |
| mechanics | blocking | A split can spend lines it never removed | upheld | Same as the first; D14, D15 |
| mechanics | blocking | Source-order names move an allowance to the wrong function | upheld | S3 compares sizes per name, longest first |
| mechanics | blocking | Suppression counts can be raised by hand | upheld | S5 compares counts with the base |
| mechanics | major | Concurrent shrinks undo the limit | upheld | Judged against current main; S4 |
| mechanics | major | Update has no recovery if the new packages fail to install | declined | `install.sh:183` already runs `npm install` on every update, the failure is recorded and shown (`machine/update-runner.js:88-97`), and running the update again repeats it. This adds packages to an existing step and no new failure path |
| mechanics | minor | A deleted extensionless script has no head contents | upheld | S8 uses the base |
| mechanics | minor | The catch-all would add `code-checks` to unrelated files | upheld | S8 |
| mechanics | minor | Missing `espree` in the normal full run | check-once-built | C1 |
| mechanics | minor | Prove a real failure reaches the picker command and full run | check-once-built | C2 |

### Round 2 — 2026-12-28

**Input:** `986433c954f964642592755a2bf89cdd720a0aff`. **Outcome:** clean.

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1** (`git diff 25e8995e2 986433c954f964642592755a2bf89cdd720a0aff -- docs/plans/lint-and-size-limits`):

- S3, S4: sizes are compared with main; no recorded list and no `--update`; new rules for renames,
  same-named functions, moved functions and approved increases. S11 removed.
- S2: new untracked files are included.
- S5: suppression counts are compared with the base.
- S8: deleted extensionless files, `eslint.config.js`, and the unknown-file fallback.
- S10: exception to the test-file rule. Owners and Validation follow. IDEA.md wording (D14).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Approval cannot cover the second of two same-named functions | upheld | S3: an entry covers every function of that name |
| intent | minor | Renaming a long function needs approval | upheld | S3: Renamed functions |
| intent | minor | Untracked files break rename detection | upheld | S2: tracked files only |
| mechanics | blocking | One `test(...)` callback can stand in for another in a different file | downgraded (minor) | An equally long one had to disappear, so nothing grows overall. S3 now excludes callback names |
| mechanics | blocking | Changing `lines` alone reactivates an old approval | downgraded (minor) | A script cannot prove the user agreed either way; the change shows in the diff and prints a warning. S3 now needs a new reason |
| mechanics | major | Approval cannot cover the second same-named function | downgraded (minor) | No file has two such functions today, and the check fails safe. Same fix as the first row |
| mechanics | major | Main can move between the check and the merge | accepted-risk | Accepted Risks |
| mechanics | minor | Untracked scratch files affect the full run | upheld | S2: tracked files only |

## Prior Work

None.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Choose which files are checked and check file and function sizes against main | `test-support/code-scope.js`, `test-support/code-size.js`, `test-support/size-approvals.json`, `test-support/test/code-size.test.js` | standard, effort high (gpt-6.1-terra) | wc-b8bb98c428a2-worker-2 | `node --test test-support/test/code-size.test.js` | done |
| T2 | The one check command, the ESLint rules and the pinned linter packages | `test-support/code-checks.js`, `eslint.config.js`, `viewer/package.json`, `viewer/package-lock.json`, `test-support/test/code-checks.test.js` | standard, effort high (gpt-6.1-terra) | wc-b8bb98c428a2-worker-7 | `node --test test-support/test/code-checks.test.js` | done |
| T3 | Clean up what the linters find today and record unused names in tests (tricky) | Files with S7 findings, `test-support/lint-suppressions.json` | standard, effort high (gpt-6.1-terra) | wc-b8bb98c428a2-worker-10 | `node test-support/code-checks.js --require-all`; the picker's commands | done |
| T4 | Run the check from the test picker, the full run and pull requests, and write the rules down | `test-support/pick-tests.js`, `test-support/full-run.sh`, `test-support/test/pick-tests.test.js`, `test-support/test/full-run.test.js`, `.github/workflows/ci.yml`, `CONTRIBUTING.md`, `AGENTS.md`, `viewer/AGENTS.md` | standard (gpt-6.1-terra) | wc-b8bb98c428a2-worker-4 | `node --test test-support/test/pick-tests.test.js test-support/test/full-run.test.js viewer/test/protocol-rules.test.js` | done |
| T5 | Point the user guide's source references at the lines that moved | `docs/guide/` | light (gpt-6-luna) | wc-b8bb98c428a2-worker-11 | remap script reports every moved reference | done |
| T6 | Let a long unnamed wrapper be given a name, and make size messages clearer | `test-support/code-size.js`, `test-support/test/code-size.test.js` | standard, effort high (gpt-6.1-terra) | wc-b8bb98c428a2-worker-6 | `node --test test-support/test/code-size.test.js` | done |
| T7 | Make the check's messages and the written rules clearer | `test-support/code-checks.js`, `test-support/code-size.js`, `test-support/pick-tests.js` and their tests, `test-support/test/full-run.test.js`, `CONTRIBUTING.md` | standard (gpt-6.1-terra) | wc-b8bb98c428a2-worker-9 | `node --test` on the four test-support files and `viewer/test/protocol-rules.test.js` | done |

## Log

- 2026-12-28: looks at other threads before planning and before review: no live thread overlaps.
- 2026-12-28: Ready check: machine service and hub answer, Claude, Codex, gh and npm present, Codex preflight passed.
- 2026-12-28: Build accepted: approval 9ce1c712-0db1-ad28-5995-f7f9ca5272c2
- 2026-12-28: Build started. Order: T1, then T2 and T4 together, then T3, then T5. C1 and C2 are sub-lead-owned, run on the integrated build.
- 2026-12-28: T1 attempt 1 (wc-b8bb98c428a2-worker, band: bigger-scout) sent back: a top-level `return` does not parse, the parse failure can name the wrong line, git failures read as "not on main", and eight deliberate breaks pass the tests. Second attempt on a rewritten brief, starting from its files; step: effort raised to high.
- 2026-12-28: T1 accepted (band: bigger-scout): 5d3d23af4, 28 tests rerun by the sub-lead (28 pass with espree; 13 pass and 15 skip without), checkout scan without failures. The worker reported blocked because an extra test refactor failed twice; that refactor was discarded. Leftovers go to T6.
- 2026-12-28: Choice: T1, code-size.js: a base JavaScript file that does not parse contributes no comparable functions.
- 2026-12-28: Choice: T1, code-size.js: candidates are matched largest first, renames before moves, each to the first old function that fits.
- 2026-12-28: Choice: T1, code-size.js: a file renamed from an exempt folder is judged as new for its functions.
- 2026-12-28: Choice: T1, code-size.js: functions passed to a constructor take the constructor's name.
- 2026-12-28: Choice: T1, code-scope.js: folder names decide `isTest` and the `fixtures` exemption, not a file's own name; symlinks are skipped.
- 2026-12-28: Choice: T1, code-size.test.js: one small repository per test, not a shared one; the whole file takes about a second.
- 2026-12-28: T6 attempt 1 (worker-5) stopped with one failing test: a renamed function used up the old function a moved one needed. Second attempt from its patch with the cause named; step: effort raised to high.
- 2026-12-28: T2 attempt 1 (worker-3) stopped on two mistakes in its own test fixtures, with part of the tests missing. Second attempt from its files, told what the tools print and which command is the gate; step: effort raised to high.
- 2026-12-28: T4 accepted (band: bigger-scout): picker, full-run and protocol-rules tests rerun by the sub-lead and pass. Small leftovers go to T7.
- 2026-12-28: Choice: T4, pick-tests.js: `code-checks` is kept out of the nine-suite list the fallback uses, and `staleEntries` rejects it as a map target.
- 2026-12-28: Choice: T4, full-run.sh: `code-checks` runs last in the sequential group, beside the browser suite.
- 2026-12-28: Choice: T4, ci.yml: the new job has a ten-minute timeout.
- 2026-12-28: Choice: T4, full-run.test.js: the command shim labels cache calls, so both cache modes are tested.
- 2026-12-28: T6 accepted (band: scout): 35 tests pass with espree, 14 pass and 21 skip without.
- 2026-12-28: Choice: T6, code-size.js: moves are matched before renames, and each new function takes the smallest old one that is long enough, across all changed files.
- 2026-12-28: Choice: T6, code-size.js: renamed and moved functions of 101 to 200 own lines are matched too, so they give no warning.
- 2026-12-28: Choice: T6, code-size.js: excused functions still count in the total of functions over 100 lines.
- 2026-12-28: T2 accepted (band: self): 14 tests pass with the tools, 12 pass and 2 skip without; the package files equal the scratch lockfile update.
- 2026-12-28: Choice: T2, code-checks.js: bad suppression JSON or counts fail the check while later checks still run.
- 2026-12-28: Choice: T2, code-checks.js: up to five untracked files are named, then a count.
- 2026-12-28: Choice: T2, eslint.config.js: reports about unused disable comments are off, because `viewer/pages/md.js` has one for a rule we do not run.
- 2026-12-28: Choice: T2, eslint.config.js: `viewer/doc.js` is the only browser script directly under `viewer/`.
- 2026-12-28: Choice: T2, code-size.js: `readAtBase` is exported and shared, instead of a second reader.
- 2026-12-28: T7 accepted (band: scout): the four test-support files and the protocol rules rerun by the sub-lead, 199 tests pass.
- 2026-12-28: Choice: T7, code-size.js: an approvals file without its `files` or `functions` section is invalid; an invalid file counts as empty for the comparison and fails the check.
- 2026-12-28: Choice: T7, pick-tests.js: the larger read buffer applies to every git call in the picker.
- 2026-12-28: Lead amended S7: `viewer/app/wc.js:500` keeps its key order too, because `wc-cli.test.js` checks the printed JSON.
- 2026-12-28: Lead read T3's three possible bugs and approved removing them as dead code: `machine/lib/win-sync.js:323` (unused commit object), `viewer/app/project-follow.js:452` (use removed on purpose in dab874337), `draftFilesLoaded` in `viewer/pages/thread.js` (replaced by the `draftReady` check in b36c8bc37).
- 2026-12-28: T3 attempt 1 (worker-8, band: self) sent back: the check passes, but about a dozen unused values were left as bare statements that do nothing (`state.read;`, `require('node:path');`), against S7. Second attempt from its patch with each one named; step: effort raised to high.
- 2026-12-28: Lead confirmed the unused lines at `machine/lib/try.js:22` (replaced in b12705bc1) and `viewer/app/settings.js:882` (never used since 1a21f7341) are dead code and may go.
- 2026-12-28: T3 accepted (band: self): `code-checks.js --require-all` passes on the branch; whole diff read by the sub-lead.
- 2026-12-28: Choice: T3, app-chat.test.js: the `boards` stub reads the fixture's board file, so later writes in the test count.
- 2026-12-28: Choice: T3, machine/service.js, viewer/app/lead-input.js, viewer/app/live-restart.js: unused imports of our own modules are removed whole, after checking that they only define things and that each entry module still loads without a circular-import warning.
- 2026-12-28: Choice: T3, machine/lib/win.js and viewer/app/comparison-recovery.js: calls whose result was unused stay, because they can throw or change state.
- 2026-12-28: Choice: T3, five `no-unsafe-finally` cases kept with a one-line reason; none restructured.
- 2026-12-28: T5 accepted (band: scout): the sub-lead's own comparison of every cited line with its base text found two references in `docs/guide/threads.md` the worker's script had skipped; the sub-lead corrected both numbers after the merge.
- 2026-12-28: Choice: T5, docs/guide: two ranges in `viewer/pages/thread.js` stay broad after an unused line inside them was removed.
- 2026-12-28: C1 and C2 pass on the integrated build, and a misspelled name in a Node file and in a page script is reported with file and line (COMPLETION.md).
- 2026-12-28: Verification attempt 1 passed at 47fda9897 with no gaps; the full run on that commit passed all ten suites.
