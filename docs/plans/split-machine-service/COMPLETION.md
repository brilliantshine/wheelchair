---
slug: split-machine-service
date: 2026-12-28
implemented-by: standard (gpt-6.1-terra; effort high for T1 and T2, tier default for T3 and T4), sub-lead (claude) for four router rows
verified-by:
  - round: 1
    lane: verifier (claude)
    checks: standard (gpt-6.1-terra)
---

# Completion Report — Split up the program that runs agents on each machine

`machine/service.js` went from 9,374 lines to 273. Its methods are now in 46 files under
`machine/lib/service/` (called `S/` below). Base for every comparison: `6f25a0575`
(full: `6f25a05755ea52d8dfaad79ad7d024495d552aef`). Built code checked at `9cd56a60d` unless a row says otherwise.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 plain modules and method files | this run | `machine/lib/service/*.js` (46 files; largest `S/submit.js`, 578 lines) | `compare.js`; code-checks |
| S1 shared fields table | this run | `machine/AGENTS.md:177` | field search in `reports/T4.md`, repeated by the sub-lead |
| S2 installing methods | this run | `S/install.js:4-18`; one call at `machine/service.js:267` | `machine/test/service-methods.test.js:9-73` (10 tests) |
| S2 constructs not detectable at load | this run | comment `S/install.js:2`; refused by `compare.js` | `compare.js` |
| S3 `handle` loop, 404 and `catch` | this run | `S/routes.js:9-35`; order at `S/routes.js:6` | `compare.js`; S10 row S3 |
| S3 agent gate, body read once | this run | `S/routes.js:36-48`; second use `S/routes-agent.js:288` | `compare.js`; `multi-repo-workspace.test.js` |
| S3 route groups 1-3, 7 | this run | `S/routes-machine.js:23,101,173,269` | `compare.js` |
| S3 route groups 4-6 | this run | `S/routes-threads.js:19,118,231` | `compare.js` |
| S3 route groups 9-13 | this run | `S/routes-agent.js:26,53,193,291,364` | `compare.js` |
| S4 other long functions move whole | this run | for example `S/submit.js`, `S/hooks.js` | `compare.js`; code-checks |
| S5 what stays | this run | `machine/service.js:79` parseArgs, `:91` constructor, `:226` listen, `:267` install, `:269` entrypoint, `:273` five exports | `compare.js`; S10 row S5 |
| S5 ROOT and script paths | this run | `S/constants.js:9`; `S/launch.js:107,249` | `compare.js` |
| S5 one `adapters` map; lazy require left alone | this run | `S/adapters.js:6`; `machine/lib/native/lead.js:579` unchanged | `compare.js` |
| S6 `emitEvent` identity | this run | `S/hooks.js:74`, `S/readiness.js:328`; comment `S/install.js:3` | `service-methods.test.js:73`; `compare.js` |
| S6 no other differences | this run | exact list in `compare.js` | `compare.js` |
| S7 test that compiled `service.js` text | this run | `viewer/test/app-verification-options.test.js:9` | S10 row S7 |
| S7 test map | this run | `test-support/test-map.json:2` | `test-support/test/pick-tests.test.js:169-171` |
| S7 guide references (17) | this run | six pages in `docs/guide/`, by `remap-guide.js` | rerun on the merged tree gave no change; each line opened |
| S7 routers and comments | this run | `machine/AGENTS.md:9-55,177`; `connectors/README.md:347`; `connectors/contract.js:22` | read against each file |
| S8 taking in work from main | this run | `split.js`, `manifest.js` | not needed: `origin/main` was still the base after a fetch |
| S9 tasks | this run | T1 to T4 done | PLAN.md Log |
| S10 validation | this run | below | below |
| S11 proof scripts | this run | `split.js`, `manifest.js`, `compare.js` in this folder | below |

## Deviations from plan

- `S/routes.js:12` creates `planningGitInput` in the context as an explicit `undefined`. Behaviour is the same.
- `routeAgentCards` has 132 own lines; the Spec estimated 131. It is a warning, and the limit is 200.
- The guide's citation of base line 603 was already weak, so it now points at `machine/service.js:98-102`, not the moved line.
- `remap-guide.js` is kept in this folder with the other scripts. The Spec asks for a script but does not name it.
- The first T1 and T2 workers returned no files, and a later T2 worker stopped on a wrong lint version. Fresh workers finished both. `compare.js` was still written without sight of `split.js`.

## Routers

`machine/AGENTS.md`: the `service.js` row now covers only what stays there, each new file has a row, and
a Shared fields section names owners and other writers. `connectors/README.md:347` names `startup.js`.
No other router named the moved code.

## Validation evidence

At `9cd56a60d`, with `WHEELCHAIR_LINT_MODULES` holding eslint 9.39.5, espree 10.4.0 and globals 17.15.1:

```text
$ node docs/plans/split-machine-service/compare.js --base 6f25a05755ea52d8dfaad79ad7d024495d552aef
service comparison passed
(exit 0)

$ node test-support/code-checks.js
warning: machine/lib/service/submit.js:1 file has 578 lines (new file; aim for 500)
warning: machine/lib/service/routes-agent.js:53 function routeAgentCards has 132 own lines (new function; aim for 100)
warning: skipped pyflakes: pyflakes is not installed
code checks: passed
```

`--require-all` was not used because pyflakes is not installed here. This change has no Python.

S10 rows S2, S3, S5 and S7, all nine test files in one run at `f2f84fcdc` (only docs, routers and one
comment changed after it):

```text
# tests 261
# pass 261
# fail 0
# skipped 0
```

`compare.js` against breakages the sub-lead made on copies of the real tree: a changed token, a newline
after `return`, swapped routes, the agent gate moved late, a changed import, a file left out of the
install list and a removed export. Each exited 1 for the right reason; an untouched copy exited 0.

T1 at `7e638b1a2`: rerunning `split.js` changed nothing, and `bash machine/test/run.sh` gave 2,711
passed, 0 failed, 3 skipped.

### Check Once Built

Run by the sub-lead at `f2f84fcdc`, on isolated copies, ports, state folders and temp roots.

| # | Result | Evidence |
|---|--------|----------|
| C1 | pass | One terminal and one native agent started; service process stopped and started again on the same state folder; both picked up as ready, both messaged, both stopped |
| C2 | pass | Unknown `/v1/update/` path: 404 with the hub secret, 401 without. A stored upload of 3 MB streamed whole in one 200 response |
| C3 | pass | Below |

```text
old service runs 6f25a05755ea52d8dfaad79ad7d024495d552aef
check: update_available f2f84fcdc7afa81954ac1a63ed8e94fa4e068e43
apply: 202 updating
updater: succeeded f2f84fcdc7afa81954ac1a63ed8e94fa4e068e43
installer asked the stand-in to restart wheelchair-machine.service
new service runs f2f84fcdc7afa81954ac1a63ed8e94fa4e068e43
C3 PASS
```

### Full run and later checks

Verification attempt 1 passed on `6c31ea693` with no gaps, including C1 to C3 and the deliberate breakages.

Full run, `bash test-support/full-run.sh`, unedited `summary.txt`:

```text
commit 6c31ea6937958837b431828665ccbe4919bb2aca
suite viewer-browser exit 0 seconds 92
suite viewer-node exit 0 seconds 14
suite machine exit 0 seconds 1
suite test-support exit 0 seconds 58
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 1
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 28
```

No failures. The runner uses its file-level cache by default: a test file whose inputs are unchanged since
it last passed is counted from the cache, which is why the times are short. Its own counts:

```text
[cache] codex: cached pass (17.4s saved)
[cache] install: cached pass (39.2s saved)
[cache] machine: 141/143 cached (1 via executed-code match) (~1363.8s CPU saved), 2 to run
[cache] machine: 2 passed, 0 failed, 141 cached
[cache] secret-helper: cached pass (10.5s saved)
[cache] sensitivity: cached pass (3.0s saved)
[cache] sudo-helper: cached pass (2.1s saved)
[cache] test-support: 10/12 cached (~66.1s CPU saved), 2 to run
[cache] test-support: 2 passed, 0 failed, 10 cached
[cache] viewer-browser: 82/83 cached (~3245.8s CPU saved), 1 to run
[cache] viewer-browser: 1 passed, 0 failed, 82 cached
[cache] viewer-node: 213/215 cached (~1582.3s CPU saved), 2 to run
[cache] viewer-node: 2 passed, 0 failed, 213 cached
```

Focused checks on later commits: None. Only plan files change after `6c31ea693`.

## Known gaps / residual risks

- Any method file can still call any other through `this` (D3, D8). `runSubmit` and `hook` stay whole (D9).
- `machine/test/screen.test.js` failed once under load in T1's worker run (openbox readiness). It passed alone and in every later run.
- `docs/guide/threads.md:206` cites the idle sample that came from base lines 3803-3808. It supported its sentence only weakly before the split too.
- Comments outside this plan's files still say `machine/service.js` for code that moved: `docs/proposals/native-agent-runtime/plan.md:104`, `viewer/test/helpers/pi-editor.js:52`, `viewer/test/pages-r3.test.js:17`, `viewer/test/app-thread-header-menu.spec.js:1193`, `machine/test/project-lead-delegation.test.js:801,849,1011`, and `viewer/app/sessions.js:472`, which the Spec leaves on purpose.

## Remediation rounds

None.
