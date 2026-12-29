---
slug: lint-and-size-limits
date: 2026-12-28
implemented-by: standard (gpt-6.1-terra) for T1 to T4, T6 and T7; light (gpt-6-luna) for T5; sub-lead claude
verified-by:
  - round: 1
    lane: verifier (claude)
    checks: standard and light workers (gpt)
---

# Completion Report — Linting and file size limits

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 one command, order, exit codes, messages | this run | `test-support/code-checks.js:131-157` | `test-support/test/code-checks.test.js` |
| S1 missing tools and `--require-all` | this run | `test-support/code-checks.js:19-22`, `:42-46`, `:85-88`, `:106-117`, `:122-125` | same file, "missing tools skip and require-all fails"; C1 |
| S2 kinds, exemptions, tests, untracked files | this run | `test-support/code-scope.js:5-33`, `test-support/code-checks.js:143` | `test-support/test/code-size.test.js` 16 and 17; "no base and named untracked files warn" |
| S3 file limits | this run | `test-support/code-size.js:66`, `:78-96` | `code-size.test.js` 1, 4, 6, 9, 13; C2 |
| S3 own lines and names of functions | this run | `test-support/code-size.js:98-138` | `code-size.test.js` 2, 3, 19 |
| S3 same-name, renamed and moved functions | this run | `test-support/code-size.js:139-169`, `:173-221` | `code-size.test.js` 5, 10, 11, 12 and the unnumbered rename and move cases |
| S3 approved increases | this run | `test-support/code-size.js:39-64`, `:67-77`; `test-support/size-approvals.json` (empty) | `code-size.test.js` 14, 15 |
| S4 base | this run | `test-support/code-size.js:7-22`, `test-support/code-checks.js:144-147` | `code-size.test.js` 7, 8; "no base means approvals are inactive" |
| S5 rules, known names, ignore list | this run | `eslint.config.js:1-14` | `code-checks.test.js` "real ESLint respects area globals and unused options"; misspelled-name check below |
| S5 recorded findings | this run | `test-support/lint-suppressions.json`, `test-support/code-checks.js:47-84` | `code-checks.test.js` "suppression policy enforces test paths, rules, and base counts" |
| S6 pyflakes and ShellCheck | this run | `test-support/code-checks.js:106-130` | `code-checks.test.js` pyflakes and shellcheck cases; `--require-all` below |
| S7 unused names in app code | this run | one row per name in `reports/T3.md`, App-code removals | `--require-all` below; the picker's suites |
| S7 `ok` given twice | this run | `viewer/app/wc.js:500` | `viewer/test/wc-cli.test.js` |
| S7 `currentBoard` | this run | `viewer/test/app-chat.test.js:952` | that test file |
| S7 `no-unsafe-finally` (five kept, with reasons) | this run | `machine/lib/upload-scope.js:34`, `machine/lib/verifier-recovery-custody.js:22`, `viewer/server.js:1927`, `test-support/smoke/native-providers-live.js:200`, `viewer/test/app-archive-confirmed-gaps.test.js:240` | `--require-all` below |
| S7 pyflakes and ShellCheck findings | this run | `secret-helper/broker_security.py`, `sudo-helper/helper.py` (imports removed); `install.sh:82`, `:189`, `:433`, `install/guard.sh:1`, `machine/sensitivity/set.sh`, `machine/test/aside-probe.sh` | `--require-all` below |
| S8 pull request job | this run | `.github/workflows/ci.yml:11-24` | runs only on the pull request; not run yet |
| S8 picker | this run | `test-support/pick-tests.js:24`, `:123`, `:134-141` | `test-support/test/pick-tests.test.js`; C2 |
| S8 full run | this run | `test-support/full-run.sh:102`, `:178` | `test-support/test/full-run.test.js`; C1, C2 |
| S9 exact dev dependencies | this run | `viewer/package.json:12-14`, `viewer/package-lock.json` | package files equal a scratch `npm install --package-lock-only` update |
| S10 written rules | this run | `CONTRIBUTING.md:71`, `:79-85`, `:97`, `:124`; `AGENTS.md:27-28`, `:41`, `:57`; `viewer/AGENTS.md:159` | `viewer/test/protocol-rules.test.js` |

## Deviations from plan

- `S3` and `D16` were amended by the lead during the build: naming a frozen unnamed function keeps
  its allowance even when the file has other unnamed functions. The code follows the amended text.
- `S7`'s bullet for `viewer/app/wc.js:500` was amended to keep the key order too.
- Three values that could have been forgotten uses were judged dead code by the lead and removed:
  `machine/lib/win-sync.js:323`, `viewer/app/project-follow.js:452` and `draftFilesLoaded` in
  `viewer/pages/thread.js` (line numbers at the starting commit). The first removes one unused git
  commit object that nothing referred to.
- `docs/guide/` source line references were updated because removals moved the cited lines
  (`CONTRIBUTING.md`, Editing conventions). See `reports/T5.md`.
- Every choice the workers made is in the plan's Log.

## Routers

- Root `AGENTS.md`: the `test-support/` and `ci.yml` rows, a new `eslint.config.js` row and the
  Verification list now name the check.
- `viewer/AGENTS.md`: the `package.json` row now mentions the lint tools.

## Validation evidence

Tools: eslint 9.39.5, globals 17.15.1, espree 10.4.0, pyflakes 4.1.0, ShellCheck 0.10.0, installed
in a scratch folder.

**`node test-support/code-checks.js --require-all`, integrated build at 052e0b2ca:**

```
warning: 235 files exceed 500 lines
warning: install.sh:1 file has 592 lines (previously 589; aim for 500)
warning: viewer/test/app-archive-confirmed-gaps.test.js:1 file has 728 lines (previously 727; aim for 500)
warning: 260 functions exceed 100 own lines
warning: test-support/smoke/native-providers-live.js:50 function exercise has 113 own lines (previously 112; aim for 100)
code checks: passed
exit 0
```

**The same command in a scratch clone with one misspelled name in a Node file and one in a page script:**

```
machine/lib/win-env.js:4 'requrie' is not defined. (no-undef)
viewer/pages/thread.js:23 'documnet' is not defined. (no-undef)
code checks: failed (ESLint)
exit 1
```

**Guide references.** A sub-lead script, separate from the worker's, compares every line number the
guide cites in a changed file with the text of that line at the merge-base: `numbers in changed
files 589 moved 442 to check 0`. It had found two references in `docs/guide/threads.md` the worker's
script skipped; commit f22171b0c corrects them.

**Test files.** `node --test test-support/test/code-size.test.js test-support/test/code-checks.test.js
test-support/test/pick-tests.test.js test-support/test/full-run.test.js
viewer/test/protocol-rules.test.js`: 199 pass, 0 fail (sub-lead, after T7, and again after T5).

**C1** (scratch clone at 869dd77ba, the other suites stubbed, no espree, eslint or pyflakes): passed.

```
suite test-support exit 0 seconds 3
suite code-checks exit 0 seconds 4
warning: 235 files exceed 500 lines
...
warning: skipped function lengths: espree is not installed
warning: skipped ESLint: eslint is not installed
warning: skipped pyflakes: pyflakes is not installed
code checks: passed
# pass 26
# fail 0
# skipped 26
```

The `test-support` suite there ran `code-size.test.js` and `code-checks.test.js`, the two files that
use espree and ESLint.

**C2** (same clone, plus a committed 1,001-line `machine/scratch-big.js`): passed.

```
picker: node test-support/supervised-run.js --timeout-ms 300000 --label code-checks -- node test-support/code-checks.js
machine/scratch-big.js:1 file machine/scratch-big.js has 1001 lines; it may have at most 1000; put new code in another file, or move code out first
code checks: failed (file sizes)
exit 1
```

Full run in the same clone: exit 1, and `summary.txt` has `suite code-checks exit 1 seconds 5`.

**Picker's commands for the branch.** The branch touches every area, so the picker prints all ten
suites. On T3's code the worker ran nine of them and three browser specs, all passing
(`reports/T3.md`, Validation). The whole browser suite then passed on the
final code in the full run below.

### Full run and later checks

- Full run on the verified commit, no failures (unchanged test files come from the runner's cache,
  its default):

```
commit 47fda9897a52dee487dfec6fd91f37484253203a
suite viewer-browser exit 0 seconds 639
suite viewer-node exit 0 seconds 21
suite machine exit 0 seconds 1
suite test-support exit 0 seconds 67
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 1
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 35
```

Focused checks on later commits: None. Later commits change only this plan's own files.

### Verification

Attempt 1 at 47fda9897: PASS, no gaps, no rare paths. C1 and C2 were repeated by the verifier and
pass. It read every app-code removal against the comparison commit d579b577e.

## Known gaps / residual risks

- The `code-checks` pull request job has not run on GitHub yet.
- Two pull requests that both grow the same frozen file can pass and merge close together (plan,
  Accepted Risks).
- Until a machine updates, its checkout lacks the lint packages, so a local run skips those checks
  with a warning. The pull request job still enforces them.

## Remediation rounds

None.
