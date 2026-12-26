---
slug: starting-branch
date: 2026-12-25
implemented-by: standard (gpt-6.1-terra: T1, T2, T8 and first drafts of T6, T11, T12; Claude sonnet: T3 to T7, T9 to T15, R1 to R21); sub-lead integration on Claude
verified-by:
  - round: 1
    lane: claude opus (FAIL)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 1
    lane: gpt-6.2-sol (FAIL)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 2
    lane: claude opus (BLOCKED, not a pass)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 2
    lane: gpt-6.2-sol (FAIL)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 3
    lane: claude opus (FAIL; an extra check without browser specs, screens, diff or repo law)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 3
    lane: gpt-6.2-sol (FAIL; the complete check)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 4
    lane: claude opus (PASS; an extra check without browser specs, screens, diff or repo law)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 4
    lane: gpt-6.2-sol (FAIL; the complete check)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 5
    lane: claude opus (FAIL; an extra check without browser specs, screens, diff or repo law)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 5
    lane: gpt-6.2-sol (FAIL; the complete check)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 6
    lane: claude opus (FAIL; an extra check without browser specs, screens, diff or repo law)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 6
    lane: gpt-6.2-sol (FAIL; the complete check)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 7
    lane: claude opus (FAIL; an extra check without browser specs, screens, diff or repo law)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 7
    lane: gpt-6.2-sol (no verdict; the complete check, stopped three times by OpenAI's safety filter)
    checks: nothing was checked to a verdict
  - round: 7
    lane: claude opus (FAIL; started only to close the round, never a check of the build)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 8
    lane: claude opus (FAIL; everything its sandbox can do)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 8
    lane: the lead (no gaps; browser specs, screens, diff and repo law; less independent)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 9
    lane: claude opus (FAIL; everything its sandbox can do)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 9
    lane: the lead (no gaps; the diff since round 8, machine tests and three viewer files; less independent)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 10
    lane: claude opus (FAIL; everything its sandbox can do)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 10
    lane: the lead (no gaps; the diff since round 9, machine tests and five viewer files; less independent)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 11
    lane: claude opus (FAIL; everything its sandbox can do)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 11
    lane: the lead (no gaps; the diff since round 10, machine tests and five viewer files; less independent)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 12
    lane: claude opus (FAIL; everything its sandbox can do)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 12
    lane: the lead (no gaps; the diff since round 11, machine tests and six viewer files; less independent)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 13
    lane: claude opus (FAIL; everything its sandbox can do)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 14
    lane: claude opus (FAIL; everything its sandbox can do)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 14
    lane: the lead (no gaps; less independent)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 15
    lane: claude opus (FAIL; limited to R20)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 15
    lane: the lead (no gaps; limited to R20; less independent)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 16
    lane: claude opus (PASS; limited to R21)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 16
    lane: the lead (PASS; limited to R21; less independent)
    checks: gpt-6.1-terra and Claude sonnet workers
---

# Completion Report — Choose the branch threads start from

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 the hub record owns the base; `base_branch` beside `default_branch` | this run | `viewer/app/threads.js:210` (`resolveThreadBases`), `:232` (`saveBaseChoice`), `viewer/app/sessions.js:502` (`adoptLeadReceipt`) | `viewer/test/app-new-thread.test.js:328`, `:366` |
| S1 one resolver: pick, else setting, else none; the fallback table | this run | `viewer/app/threads.js:97` (`baseDefaults`), `:210` | `viewer/test/app-new-thread.test.js:346`, `:396`, `:528` |
| S1 fixed at the first start; later starts send the recorded base; `repository_default` | this run | `viewer/app/sessions.js:502-526`, `machine/service.js:303` (`sentBase`), `machine/lib/multi-repo.js:39` | `viewer/test/app-new-thread.test.js:366`, `machine/test/char-service-branches.test.js:354`, `machine/test/multi-repo-workspace.test.js:410` |
| S1 checkouts cut from the freshly fetched base, reported on every return path | this run | `machine/service.js:1790`, `:1901`, `:1986` (`startDefault`, the present default) | `machine/test/char-service-branches.test.js:333`, `:354`, `:380`, `machine/test/multi-repo-workspace.test.js:410`, `:481`, `:492` |
| S1 finished rounds keep their base; copied bases ignored in follow-ups | this run | `viewer/app/rounds.js:68-76`, `viewer/app/threads.js:210-230` | `viewer/test/app-round-start.test.js:1748`, `viewer/test/app-new-thread.test.js:514`, `:528` |
| S1 new rounds start from the thread's base or another one (`--base`, `wheelchair_round`, saved scope) | this run | `machine/lib/thread-round.js:118-140`, `viewer/app/round-start.js:110-126`, `viewer/app/follow-through-consent.js:88` | `viewer/test/app-round-start.test.js:1523`, `:1553`, `:1606`, `:1665`, `:1697`, `:1715`, `:1736` |
| S1 assistant and project lead `--base` | this run | `viewer/app/assistant-actions.js:117`, `viewer/app/threads.js:1904` (`parseBases`) | `viewer/test/assistant.test.js:1372`, `:1392`, `:1417`, `viewer/test/app-project-lead-parity.test.js:1989` |
| S1 handoff carries a chosen base under a new version only | this run | `viewer/app/handoff.js:161`, `:22-28` | `viewer/test/app-handoff.test.js:1378`, `:1391`, `viewer/test/app-handoff-import.test.js:610`, `:626` |
| S1 restart, account switch, live restart and native agents compare repositories without the base | this run | `machine/lib/native/selection.js`, `documents.js`, `edit.js` (`sameRepositories`), `viewer/app/live-restart.js`, `viewer/app/lead-recovery.js` | `machine/test/native-runner.test.js`, `machine/test/native-providers.test.js`, `viewer/test/app-live-restart.test.js` |
| S2 project setting | this run | `viewer/app/settings.js:84`, `:447`, `viewer/app/routes.js:676`, `viewer/pages/projects.js:894-949` | `viewer/test/app-settings.test.js`, `viewer/test/app-repo-law.spec.js` |
| S3 listing branches | this run | `machine/lib/branches.js:19`, `viewer/app/routes.js:241`, `viewer/pages/branch-picker.js:169`, `:315` | `machine/test/projects-setup.test.js:563`, `:633`, `viewer/test/app-settings.test.js:1256`, `viewer/test/app-new-thread.spec.js` |
| S4 creating a branch | this run | `machine/lib/branches.js:45`, `viewer/pages/branch-picker.js:250-310` | `machine/test/projects-setup.test.js:589`, `viewer/test/app-new-thread.spec.js` |
| S5 a start on a missing or unreachable branch; retry with another; message kept | this run | `machine/lib/branches.js:27-43`, `machine/service.js:1968-1976`, `viewer/app/threads.js:148-207`, `viewer/app/routes.js:1823`, `viewer/pages/thread.js:2540-2580` | `machine/test/char-service-branches.test.js:343`, `machine/test/multi-repo-workspace.test.js:428`, `viewer/test/app-new-thread.test.js:435`, `:537`, `:620`, `viewer/test/app-new-stub.test.js:434`, `viewer/test/app-thread-header-menu.spec.js` |
| S5 503 when a base is set and the machine's status cannot be read | this run | `viewer/app/sessions.js` (`startSession`) | `viewer/test/app-new-thread.test.js:383` |
| S5 rounds refuse a missing base or an out-of-date machine before moving | this run | `machine/lib/thread-round.js:118-134`, `viewer/app/round-start.js:90` | `viewer/test/app-round-start.test.js:1534` |
| S5 running threads: `git fetch` and `git pr` report a missing base | this run | `machine/service.js:7539` | `machine/test/multi-repo-workspace.test.js:444`, `machine/test/char-service-branches.test.js` |
| S6 `--base` on pull requests; another base refused | this run | `machine/service.js:309-322`, `:7557-7560` | `machine/test/multi-repo-workspace.test.js:444`, `machine/test/char-service-branches.test.js` |
| S6 session list and restart context | this run | `viewer/app/threads.js:551` | `viewer/test/wc-cli.test.js:225`, `:236` |
| S6 agent rules | this run | `protocol/app/lead.md:12`, `:114-129`; `sub-lead.md`, `verifier.md`, `mapper.md`, `reviewer.md`, `repo-law.md`, `cards-lead.md` | `viewer/test/protocol-rules.test.js` |
| S7 command, refusals, pending mark, base and pull request (hub half) | this run | `viewer/app/base-switch.js:32`, `:129-155`, `:182`, `:224`, `:277`, `:361`, `:417`, `:438`, `:446`; callers in `round-start.js`, `auto-merge.js`, `sessions.js`, `cards.js`, `handoff.js`, `hub.js`, `archive-confirmed.js`, `wc.js` | `viewer/test/app-base-switch.test.js` (29 tests: real hub, machine and temporary repositories) |
| S7 Git half | this run | `machine/lib/base-switch.js:1178`, `:1221`, `:1414`, `:1536`, `:1637`; files ignored before a change of base `:26-78`, `:114-989`; pending push and pull request refusal `machine/service.js:7475`; last check before a push or a pull request `machine/service.js:7551`, `:8199`, `:8229` | `machine/test/base-switch.test.js` |
| S8 what a switch means for the work | this run | `protocol/app/lead.md:114-129` | `viewer/test/protocol-rules.test.js`; read by the sub-lead |
| S9 New thread, Projects settings, header, saved idea form, failed-start card; drawn arrows | this run | `viewer/pages/branch-picker.{js,css}`, `viewer/pages/new.js:383-422`, `viewer/pages/projects.js:894`, `viewer/pages/thread.js:1772`, `:2540`, icons `viewer/pages/branch-picker.js:23` | `viewer/test/app-new-thread.spec.js`, `app-repo-law.spec.js`, `app-edit-stub.spec.js`, `app-thread-header-menu.spec.js`; the 11 mockups compared with real screenshots |
| Owners: API docs, routers, guide | this run | `viewer/app/API.md`, `machine/API.md`, `viewer/AGENTS.md`, `machine/AGENTS.md`, `docs/guide/` | every guide `Source:` line checked to exist; moved ones remapped from the merge-base |

## Check Once Built

| # | Result | Evidence |
|---|--------|----------|
| C1 | pass | `viewer/test/app-new-thread.test.js:537` (browser start and saved idea) and `:620` (several repositories) through the real hub, machine and Git; the page's side in `viewer/test/app-thread-header-menu.spec.js` |
| C2 | pass | `viewer/test/app-base-switch.test.js:352`. Handoff is asserted in the single-repository test 10 (`:324`), because handoff of a multi-repository thread is refused with or without a switch |
| C3 | pass | `viewer/test/app-base-switch.test.js:386` |
| C4 | pass | `viewer/test/app-round-start.test.js:1565` |

## Deviations from plan

- On phones the header shows "on <branch>" before the project name; the mockup shows it after. The
  line's end is cut off on a phone, so with the mockup's order the branch disappeared. Collin chose "Branch first on phones"
  (source: user, card 17141d9c-fc12-6896-fca6-35a9f575015f). Desktop follows the mockup.
- The branch behind the default option cannot be picked by its own name, though S1 says picking the repository default by
  name is a choice. The approved screens leave it out of the list, and they were kept (source: defaulted). It only matters
  for a saved idea opened after the project setting changes.
- The failed-start card and the saved idea form have no mockup; they use the shared picker.
- Task splits, retries and every choice a worker made are in PLAN.md's Log.

## Routers

- `viewer/AGENTS.md`: names `app/base-switch.js` and `pages/branch-picker.{js,css}`.
- `machine/AGENTS.md`: names `lib/branches.js` and `lib/base-switch.js`.
- `test-support/test-map.json`: entries for those four modules.

## Validation evidence

The picker selects every suite for this change. Before verification the sub-lead ran the four that
cover the changed code on `def4396b7` (later commits change only documents and this plan):

```
$ node test-support/supervised-run.js ... -- node test-support/cached-run.js --suite viewer-node
[cache] viewer-node: 193 passed, 0 failed, 21 cached
$ ... --suite machine
[cache] machine: 85 passed, 0 failed, 54 cached
$ ... --suite test-support
[cache] test-support: 4 passed, 0 failed, 6 cached
$ ... --suite viewer-browser
[cache] viewer-browser: 80 passed, 0 failed, 3 cached
```

Counts are test files. Each file's cached result comes from an earlier run of the same contents.
Values the browser specs fake (branch lists, refusals, a failed start, the header's branch fields) were
traced to what `machine/lib/branches.js`, `machine/service.js` and `viewer/app/sessions.js` send.

### Full run and later checks

One full run after attempt 17 passed, on `547e069ae94d2f47276ed2fa4f7306422c696789`, with nothing beside it and without the test cache
(`WHEELCHAIR_NO_CACHE=1`), so every test ran, all browser specs and Firefox included. Its `summary.txt`:

```
commit 547e069ae94d2f47276ed2fa4f7306422c696789
suite viewer-browser exit 1 seconds 750
suite viewer-node exit 1 seconds 355
suite machine exit 1 seconds 468
suite test-support exit 1 seconds 51
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 37
suite sudo-helper exit 0 seconds 2
suite secret-helper exit 0 seconds 10
```

Tests: browser 2,575 passed, 1 failed, 48 skipped; viewer Node 4,992 of 4,993; machine 2,463 passed, 3 failed, 2 skipped; test-support 129 of 130.
Four suites did not exit 0, for six failed tests. Each fails with the same error on main at `a09eb0b3c`, in a separate checkout, and the test files are the
same there. The failures under load are counted for copies of the one test run at once:

| Test | Error | On main | Here | Why |
|---|---|---|---|---|
| "a result received during inherited input waits for its last turn, not for newer messages", `viewer/test/app-hub-planning-typing.test.js:982` | 409, "lead is still live" | 3 of 120 | 7 of 120 | Probably two processes saving the same thread file at once: the test's own hub and the server. Not proven |
| "removed failure log falls back and archive does not recreate directory", `machine/test/screen.test.js:413` | 422, not 409 | 4 of 120 | 5 of 120 | Not looked into |
| "project tools launch privately and stale Antigravity files are swept", `machine/test/project-tools-service.test.js:13` | `starting`, not `ready` | 5 of 120 | 1 of 120 | Not looked into |
| "comparison treats a missing Mockup as terminal", `viewer/test/app-mockups.spec.js:1597` | 30 s timeout waiting for the new tab | 25 of 150 | 34 of 150 | Not looked into |
| "marker mode and app umask preserve service umask", `machine/test/screen.test.js:367` | ENOENT on the `umask` file | 3 of 3 with a slowed `env` | 3 of 3 with a slowed `env` | The test reads a file without waiting for the program that writes it |
| "cached-run supports external repos …", `test-support/test/test-cache.test.js:423` | 0, not 1 | Every time with `WHEELCHAIR_NO_CACHE=1` | The same | The test inherits that setting from the run; without it, it passes on both |

The umask error did not come up on main by itself: 1,976 runs under several loads gave no error or another one (422), and as many here did the same. It came up on main's
unchanged code and test every time when the `env` program, which starts between the marker and the file, was made 0.3 seconds slower through `PATH`.

Afterwards, at normal speed on `547e069ae`, the files with a failed test all pass: screen 47, the other three Node files 80 together, app-mockups 112 in
Chromium. Neither one-off from before the run came back: `machine/test/service.test.js`, and
`viewer/test/app-comparison-publication-integration.test.js:664` from the lead's half.

## Known gaps / residual risks

The rows of PLAN.md's Accepted Risks; those with round `build` were found while building.

## Remediation rounds

### Remediation 1

Attempt 1 (Claude and GPT) checked `f6291e74e`: FAIL. `REMEDIATION-1.md` has the gaps, the four rare paths
and what was judged not a gap.

| Gap | Fixed at | Test |
|-----|----------|------|
| pr-base-early, archive-pr-base | `machine/lib/base-switch.js` (`beforePush`, `beforeAbort`, `check`), `viewer/app/base-switch.js` (`finish`, `abort`) | `viewer/test/app-base-switch.test.js` 8, 16, 17, 18; `machine/test/base-switch.test.js` "check answers what push and abort would" |
| never-pushed-published | `viewer/app/base-switch.js` (`closeUnpushed`) | `viewer/test/app-base-switch.test.js` 19 |
| push-tags | `machine/lib/base-switch.js` (`push`) | `machine/test/base-switch.test.js` "the push sends only the branch" |
| invalid-name | `machine/lib/base-switch.js` (`prepare`) | `machine/test/base-switch.test.js` "an invalid branch name" |
| setting-lookup | `viewer/app/routes.js` (`GET /branches`), `viewer/pages/branch-picker.js` (`read`) | `viewer/test/app-settings.test.js` "branch routes accept known projects", `viewer/test/app-new-thread.spec.js` offline tests |
| settings-order | `viewer/pages/projects.html` | `viewer/test/app-repo-law.spec.js` "the settings sections come in the mockups' order" |

After the fixes:

```
[cache] viewer-node: 112 passed, 0 failed, 102 cached
[cache] machine: 32 passed, 0 failed, 107 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
app-new-thread, app-repo-law and app-edit-stub specs in Chromium: 62 passed
```

### Remediation 2

Attempt 2 checked `c70594390`. GPT: FAIL. Claude: BLOCKED, not a pass: its sandbox had only the pinned commit,
without git history, `viewer/node_modules` or a browser. `REMEDIATION-2.md` has the gaps, the two rare paths and
what was judged not a gap.

| Gap | Fixed at | Test |
|-----|----------|------|
| create-tags | `machine/lib/branches.js` (`create`) | `machine/test/projects-setup.test.js` "create branches from default and selected source" |
| picker-alignment | `viewer/pages/branch-picker.js` (`renderList`) | `viewer/test/app-new-thread.spec.js` (one mark, names start where it does) |
| settings-footer | `viewer/pages/branch-picker.css` (`.base-branch-default`) | `viewer/test/app-repo-law.spec.js` (hides with the form, returns after Cancel) |
| test-repositories | `machine/test/base-switch.test.js` (`template`), `machine/test/projects-setup.test.js` (`branchRepository`), `viewer/test/helpers/real-machine.js` (`buildTemplate`) | the same files |

The repositories are copied from a template built once per process. Each test still has its own copy, because
these tests push, break and move their remotes. The hub's switch tests keep a real machine and hub each: the
resettable harness (`allowReset`) drives a fake machine, and these tests stop the server, move its remote away
and reopen its state.

After the fixes:

```
app-new-thread, app-repo-law, app-thread-header-menu and app-edit-stub specs in Chromium: 160 passed
base-switch and projects-setup (machine): 52 passed
app-planning-remote-single and app-base-switch (viewer): 46 passed
[cache] viewer-node: 17 passed, 0 failed, 197 cached
[cache] machine: 4 passed, 0 failed, 135 cached
[cache] test-support: 2 passed, 0 failed, 8 cached
```

### How attempts 3 to 7 are split

The GPT verifier checks everything: the whole Spec, every Validation command, Check Once Built, the 11 screens,
the diff and repo law. The Claude verifier is an extra check of the hub, the machine service, switching and C1
to C4 as far as its sandbox can run them. So the browser specs, the screens, the diff and repo law are checked
by one verifier.

### Remediation 3

Attempt 3 checked `b5fe5c308`: FAIL from both verifiers, only on switching. `REMEDIATION-3.md` has the gaps, the
rare path and the one rule the lead asked for. R4 fixed the four gaps, R5 completed the rule and its table.

| Gap | Fixed at | Test |
|-----|----------|------|
| continue-stages-everything | `machine/lib/base-switch.js` (`proceed`, `unstageIgnored`) | `machine/test/base-switch.test.js` "table, --continue"; `viewer/test/app-base-switch.test.js` "a file only the old base ignores is never published" |
| abort-deletes-ignored | `machine/lib/base-switch.js` (`keepingIgnored`, `restore`) | "table, --abort from a conflict", "table, --abort after a clean move", "a change the new base already has" |
| abort-loses-staged | `machine/lib/base-switch.js` (`snapshot`, `restore`) | the same tables, "an abort with unmerged paths" |
| merged-branch-deleted | `viewer/app/base-switch.js` (`finish`) | `viewer/test/app-base-switch.test.js` "a merged pull request whose branch was deleted" |

The table: a file that is staged; staged then changed; staged then deleted; untracked; ignored only by the old
base (alone, in an ignored folder, beside tracked files, staged during the switch); ignored only by the new base
(tracked by the old tip or not); against `--continue`, `--abort` from a conflict and after a move, and
`--finish`. It proves two accepted risks closed, so their rows are gone from PLAN.md: a staged new file deleted
from disk, and a file tracked on the old base and ignored on the new one.

After the fixes:

```
base-switch and thread-round (machine): 73 passed
app-base-switch (viewer): 27 passed
[cache] viewer-node: 110 passed, 0 failed, 104 cached
[cache] machine: 34 passed, 0 failed, 105 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

### Remediation 4

Attempt 4 checked `b0d61c0e7`: PASS from the Claude verifier's extra check, FAIL from the GPT verifier's complete
one. `REMEDIATION-4.md` has the gap and the one judged not a gap.

| Gap | Fixed at | Test |
|-----|----------|------|
| commit-sweeps-ignored | `machine/lib/base-switch.js` (`stage`, `inForce`), called by the commit handler `machine/service.js:7522` | `machine/test/base-switch.test.js` "committing a folder or a pattern after a switch", "a finished switch still keeps", "naming a file that was ignored", "a second switch is not refused", "a second switch that is aborted" |

After the fix (R6, commit `556241523`):

```
[cache] viewer-node: 56 passed, 0 failed, 158 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
[cache] machine: 83 passed, 4 failed, 52 cached
```

The four machine test files that failed (`try`, `screen`, `service`, `pi-turns`) are not changed by this build. They
failed while other threads' full runs loaded the machine (load 24 to 34). Run one file at a time, `try` (36 tests) and
`pi-turns` (13) passed at once; `screen` (47) and `service` (172) failed once more under load and passed on the next
run, when it had fallen to about 8. The full run after the verifiers pass repeats every suite.
`viewer/test/app-base-switch.test.js` run by itself: 27 passed.

### Remediation 5

Attempt 5 checked `aa1edd309`: FAIL from both verifiers. `REMEDIATION-5.md` has the gaps. The first GPT verifier's
session failed without a verdict and was replaced in its slot.

| Gap | Fixed at | Test |
|-----|----------|------|
| staged-folder, and the rare path of a folder commit during conflicts (R8) | `machine/lib/base-switch.js:489` (`stage`), `:732` (`publishRefusal`), `:781` (`pushRefusal`); called at `machine/service.js:7522`, `:7551`, `:8199`, `:8229` | `machine/test/base-switch.test.js` "a listed file staged by hand is taken out", "a folder commit while stopped on conflicts", "check and push refuse commits", "after a finished switch, git push refuses", "both handoff pushes refuse", "nothing is refused for"; `viewer/test/app-base-switch.test.js` "--finish on a tip that adds" |
| The refusal steered to publishing a private file (lead, R9) | `machine/lib/base-switch.js:732`; `protocol/app/lead.md:116` | `machine/test/base-switch.test.js` "a publish refused while the switch is pending", "the refusal names each file"; `viewer/test/protocol-rules.test.js` |
| round-saves-ignored, found by R8's worker (R9) | `machine/lib/base-switch.js:459` (`savingGit`), `machine/lib/thread-round.js:167-186` | `machine/test/base-switch.test.js` "a new round after a finished switch", "a new round with nothing unsaved" |
| stale-default (R7) | `machine/service.js:1986` (`startDefault`), `machine/lib/thread-round.js:138`, `viewer/app/sessions.js:509` | `machine/test/char-service-branches.test.js:380-412`, `machine/test/multi-repo-workspace.test.js:481`, `:492`, `machine/test/thread-round.test.js` "a round with no named base", `viewer/test/app-new-thread.test.js:648` |

A file that was ignored before a switch had been published by three routes, so its rule now has a last check that
reads the commits themselves, however they were made, before `--finish`, `wc.js git push` and the two handoff pushes.
A file committed by its own name passes it: that is a deliberate choice.

After the fixes, whole suites:

```
[cache] machine: 82 passed, 1 failed, 56 cached
[cache] viewer-node: 137 passed, 0 failed, 77 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

The failure is `machine/test/screen.test.js`, which this build does not change; run by itself right after, all 47 of its
tests passed.

### Remediation 6

Attempt 6 checked `5ac6114a1`: FAIL from both verifiers. `REMEDIATION-6.md` has the gaps. Collin chose "Fix the likely
one" (card 3679fcf6-3d28-12c2-54ab-2b5e7d2ccdaf): the first two rows are fixed, and the two cases of a base that later
tracks the path are accepted. The pull request check was added on the lead's decision.

| Gap | Fixed at | Test |
|-----|----------|------|
| round-base-publishes-ignored (R10) | `machine/lib/base-switch.js:172` (`saveIgnored`), called by a switch and at `machine/lib/thread-round.js:216` | `machine/test/base-switch.test.js` "a round start on a named base, or on a new project default", "after a round that changed the base", "a round after a switch and a switch after a round", "only the repository that changes base", "a round refused by a later repository", "after archive", "a round stopped after the list was saved", "a round on the same base", "after a round, no switch is pending"; `viewer/test/app-base-switch.test.js` "a round started on another base" |
| whole-folder-entry (R10) | `machine/lib/base-switch.js:172` | `machine/test/base-switch.test.js` "a folder that only held ignored files" |
| `wc.js git pr` had no such check (R10) | `machine/service.js:7549-7561` | "after a round that changed the base" |

The worker's version let an abort take a file off disk once it was committed by name during the switch. The sub-lead
narrowed it before accepting: only a file the thread's branch already held when the switch began is its own change
(`own`, `machine/lib/base-switch.js`). Test: "an abort leaves a file committed by name during the switch on disk".

After the fixes, whole suites:

```
[cache] machine: 88 passed, 0 failed, 51 cached
[cache] viewer-node: 150 passed, 1 failed, 63 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

The viewer failure was `viewer/test/protocol-rules.test.js`, which still expected the old sentence of `lead.md`. It was updated to
the new one and passes; nothing else changed after these runs but documents.

#### Every place that moves a checkout, commits or publishes

The list is the files ignored before the thread changed base. The sub-lead read these places in the code.

| Place | At | The list |
|-------|----|----------|
| Switch | `machine/lib/base-switch.js:1178-1218`, `:1114`, `:1414`, `:1536`, `:1569-1589` | saved before the move; applied to the snapshot, abort, continue and push |
| Round start on another base, named or the default | `machine/lib/thread-round.js:145`, `:216`, checkout `:221` | saved before the move, added to an earlier one |
| Round rollback | `machine/lib/thread-round.js:112` | back on the old base with the new list still in force; it can hold files back but publishes nothing (Accepted Risks) |
| Start or continue on a published branch; handoff `fast-forward`, `set-branch`, `claim-commit` | `machine/service.js:1865`, `:1871`; `:8108-8117`, `:8119`, `:8072` | not needed: the thread's own branch, a branch name, or its parent's files |
| New worktrees | `machine/service.js:1790-1959` | not needed: fresh checkouts |
| `wc.js git commit` with a folder or pattern | `machine/service.js:7522` | applied |
| Round save | `machine/lib/thread-round.js:167-186` | applied |
| Archive's WIP commit | `machine/service.js:6089`, `:6142`, `:6151`; `machine/lib/base-switch.js:305` (`keepFromArchive`) | applied since R18: a listed file the commit would newly take is copied outside git and left out; the commit is not pushed |
| `wc.js git merge`, `cherry-pick`, `revert`, native worker merge | `machine/service.js:7541-7548`, `machine/lib/native/integration.js:88` | refused before anything happens when they would newly bring in a listed file (`bringing`); while one is stopped, a listed file only one side holds needs that side's contents (`stage`, `standing`); a removed ignore rule is in Accepted Risks |
| Native document and edit commits | `machine/lib/native/documents.js:305-306`, `machine/lib/native/edit.js:108-109` | one named file each; not refused there, but a push after one is (Accepted Risks) |
| Windows copy | `machine/lib/win-sync.js:153-163`, `:333-340` | not applied: private refs, pushed only to the copy on the same machine (Accepted Risks) |
| `wc.js git push`, `wc.js git pr`, both handoff pushes, `--finish` | `machine/service.js:7549-7561`, `:8199`, `:8229`; `machine/lib/base-switch.js:1569-1589` | checked against every unpublished commit |
| Try, the project lead's clone, project tools | `machine/lib/try.js`, `machine/lib/project-lead.js`, `machine/lib/project-tools.js` | not the thread's checkout; Try's backup ref is in Accepted Risks |
| Planning checkout | `machine/service.js:1731` | not needed: a checkout of its own |
| Handoff claim and revoke pushes | `machine/service.js:8074-8098` | not needed: they push only a commit made from its parent's files |
| `create-branch` | `machine/lib/branches.js:59` | not needed: it pushes the source branch's own commit |
| First commit and push of a new project | `machine/lib/projects.js:676`, `:704` | not needed: a new repository, before any thread |

### Attempt 7

Attempt 7 checked `92668ea4d`: FAIL from the Claude verifier's extra check, with one gap (`REMEDIATION-7.md`). The complete
check gave no verdict. OpenAI's safety filter stopped its three GPT sessions (verifier-14, -16 and -17, error
`cyber_policy`), the third with a brief that described the work more plainly and kept the whole scope. A stopped session is
a setup problem, not a gap and not a pass: in attempt 7 nobody finished the browser specs, the screens, the diff or repo law.

One more Claude session (verifier-18) took the empty slot, only so that the round could be closed. It is not a check of the
build. It reported the same gap in four variants; the sub-lead ran all four on `edf42ba4b` and none publishes the file.

### Remediation 7

| Gap | Fixed at | Test |
|-----|----------|------|
| abort-keeps-named (R11) | `machine/lib/base-switch.js` (`saveRecord`, `named_before`; `stage`, `record`), called after the commit in `machine/service.js` (`gitOperation`) | `machine/test/base-switch.test.js` "an abort from a finished move / a conflict stop takes back a name" (next switch and new round), "a naming that commits nothing", "an abort takes back the naming of a file a raw commit held", "a file named in an earlier switch or round stays accepted", "an abort interrupted after each saved step", "check and push refuse commits" |

An abort puts the names back as they were when the switch began. A name is saved only once the branch's tip holds the
file, so a commit a hook rejected gives no permission. The sub-lead's own reproduction of the gap no longer publishes the file.

After the fix, whole suites:

```
[cache] machine: 34 passed, 0 failed, 105 cached
[cache] viewer-node: 16 passed, 1 failed, 197 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

The viewer failure was `viewer/test/app-native-pilot.test.js`: one test reached its 90 second limit. Run by itself right after,
the file passed three times (about 33 seconds each). The full run repeats it.

### Who checks attempt 8

Collin chose "Claude plus me" (card 05dc0dde-97ba-0509-b3c5-e44cfb14a025), because GPT's attempt 7 gave no verdict: OpenAI's
safety filter stopped it. Both check the same commit.

- One Claude verifier: the whole Spec by reading and by hub and machine tests, C1 to C4 as far as they run in its
  sandbox, switching and rounds, the table of checkouts, commits and pushes, and `CONTRIBUTING.md`'s rules for the code it reads.
- The lead: the browser specs, the 11 screens and the drawn header, the full diff against the merge-base, repo law, and the
  Validation commands the sandbox cannot run, with three tests of `machine/test/native-runner.test.js`. The lead planned
  this build and decided its fixes, so this half is less independent than a verifier's.

### Attempt 8

Both halves checked `edf42ba4b`. The Claude verifier said FAIL: one gap and one rare path (`REMEDIATION-8.md`). Its suites passed,
except the three `native-runner` tests its sandbox cannot run.

#### Attempt 8, the lead's half

On `edf42ba4ba3c3d44b62cc9354adda8e3f0be43f6`, in the lead's own clone with no tracked edits: no gaps. It passes, with one limit
on the screens. The lead's report, as written:

Tests run:
- Browser, Chromium: app-new-thread, app-repo-law, app-thread-header-menu, app-edit-stub: 160 passed.
- Machine: native-runner (with the three tests the sandbox can't run), native-providers, base-switch, thread-round, projects-setup: 272 passed. char-service-branches, multi-repo-workspace, planning-sub-lead, service-live-restart: 102 passed.
- Viewer Node: every Validation file, plus app-base-switch, app-live-restart, app-follow-through-consent, app-switch, app-planning-remote-single, app-private-secret-card and app-native-pilot (the earlier timeout): 934 passed.

Screens: I did NOT look at these by eye. The image reader and the image card both refused my captures, so I left it there. Instead I rendered the real pages and the 11 mockups in Chromium at the mockup sizes and compared visible text, order, position, size, colour and sideways scroll. They match, apart from the agreed differences and existing page parts the mockups simplified. For Settings I measured the closed field and the create form, not the open list; that list is the shared picker I measured on New thread. Picker, create-form and New thread select arrows are drawn SVG; the diff adds no text-character arrows. With base dev and default main, the header reads "on dev · project" on a phone and "project · on dev" on desktop. viewer/pages has no diff between 5ac6114a1 and this commit, so attempt 6's GPT check of the 11 screens covers the same page code.

Diff and repo law: I read the non-test code, protocol and guide changes from merge-base 1ce85a268; tests by name list, helper changes and parts of the browser specs, not line by line. No band-aid, named shortcut, duplicate owner or CONTRIBUTING.md breach found.

Not run: the full run, Firefox.

### Remediation 8

| Gap | Fixed at | Test |
|-----|----------|------|
| worker-name-gives-permission (R12) | `machine/lib/base-switch.js` (`stage`): a command outside the checkout that moved adds as git does and records no name | `machine/test/base-switch.test.js` "a worker's commit of a listed file by name gives the thread's own file no permission" (switch pending, finished, round), "a worker's listed file merged into the thread's branch is refused until the thread's own checkout names it", "after a finished switch, git push refuses" |

This was the third leak through the saved names, so `reports/R12.md` lists every place that writes or reads them and who can
reach it. The sub-lead compared it with a search of the code and found nothing missing. New names are made in one place (`record` in
`stage`), behind the check of the checkout. Sessions that share the thread's own checkout (the lead, the sub-lead, a designer,
mapper or reviewer) can still name a file there: they commit that very file. A name stands for a path, so a file shared on
purpose stays shared if it is made private again later.

After the fix, the leak cases of attempts 7 and 8 were run again by the sub-lead on the fixed code: the private file reached
the remote in none. Whole suites:

```
[cache] machine: 34 passed, 0 failed, 105 cached
[cache] viewer-node: 22 passed, 0 failed, 192 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

### Who checks attempt 9

One Claude verifier with the scope of attempt 8, and the lead on the same commit: the diff since `edf42ba4b`, the machine tests,
`app-base-switch`, `app-round-start`, and that `viewer/pages` is unchanged. The lead's half is less independent.

### Attempt 9

Checked commit: `d851f05c8d887551a0078bf83fe28cd4f3ae1d5a`. Result: **FAIL**, on the Claude half. The lead's half is less independent, because the lead wrote the plan.

| Gap | Judged | What happens |
|---|---|---|
| A permission outlives its file: commit a protected file by name, delete it from the branch, write a private file at that path, commit the folder and push. The remote has the private file, and the note does not name it | must-fix | Reproduced by the sub-lead on the same commit with a local bare remote. Fixed by R13 (Remediation 9) |
| Finishing a merge or cherry-pick commits a protected file staged by hand, without a note | rare path | Accepted Risks; the push is refused |

The Claude verifier's tests passed (machine, and the viewer Node files in its scope) except three `native-runner` sandbox tests that cannot run in its environment. It ran no browser specs and compared no screens. Three viewer files outside the Spec's Validation table did not run for it: `app-follow-through-consent`, `app-repo-law` and `app-planning-remote-single`.

#### Attempt 9, the lead's half

> Re: attempt 9, lead's half, on d851f05c8d887551a0078bf83fe28cd4f3ae1d5a (own clone, no tracked edits): no gaps.
>
> - Read: the machine code, test, API.md, lead.md and guide changes since edf42ba4b. The check now sits in stage(), before any name is taken, so neither the in-memory name nor record() can come from another checkout. I also searched every use of `named` in machine/: stage() is the only place that creates one, which agrees with R12's table.
> - Cause and repo law: the fix is where the cause is, the second copy of the check is gone, and there is no shortcut or CONTRIBUTING.md breach.
> - Machine tests: base-switch, thread-round, native-runner, native-providers, projects-setup, char-service-branches, multi-repo-workspace, planning-sub-lead, service-live-restart: 378 passed.
> - Viewer Node: app-base-switch, app-round-start, protocol-rules: 208 passed.
> - viewer/ has no diff since edf42ba4b, so attempt 8's 160 browser tests and screen comparison still cover the same page code. I did not run them again. Attempt 8's limit on the screens still applies: compared by measurement, not by eye.
> - Not run: the full run, Firefox.

### Remediation 9

Collin chose that agents can never publish a protected file (card 28b6dedb-13bf-06f2-748b-ed826301dfc6). No permission is saved
any more, so what Remediations 5 to 8 say about names is history: `named`, `named_before`, `own` and `record` are gone, with their tests.

| Rule | At | Test in `machine/test/base-switch.test.js` |
|---|---|---|
| A commit refuses a new protected file by name and leaves it out of folders, in every checkout | `machine/lib/base-switch.js:489` (`stage`) | "naming a file ignored before the move", "a folder commit leaves out and names", "a listed file HEAD holds is edited and deleted", "a published file that was deleted gives a private file at its path no permission" |
| Merge, cherry-pick, revert and the native worker merge refuse to bring one in | `machine/lib/base-switch.js:885` (`bringing`), `machine/service.js:7541-7548`, `machine/lib/native/integration.js:88` | "a worker merge that would bring in a listed file", "merging the thread's own base", "a cherry-pick that would bring in", "a revert that would bring" |
| A push is refused unless the thread's branch on GitHub, read then, holds the path | `:460` (`publishRefusal`) | "every way of publishing refuses", "an edited or stale copy of the branch", "GitHub is asked only when" |
| What the branch held when a switch began is the thread's change | `ignoredAtStart` | "a published file is edited, pushed and carried through a further switch", "a switch that stops on conflicts keeps a published file" |

The sub-lead read the whole change and ran its own cases on it, with local bare remotes. The leaks of attempts 7, 8 and 9 no longer
publish anything, and neither did a stash entry given to merge, cherry-pick or push, a push to a URL, or `:/.env`. One way
remains and is in Accepted Risks: a raw commit of the file, which the rules forbid, and then `wc.js git fetch . HEAD:refs/remotes/origin/x`,
which writes a false copy of a GitHub branch. Whole suites:

```
[cache] machine: 35 passed, 0 failed, 104 cached
[cache] viewer-node: 22 passed, 0 failed, 192 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

### Who checks attempt 10

One Claude verifier with the scope of attempt 9, told to try every way a protected file could reach the remote through allowed
commands, and the lead on the same commit. The lead's half is less independent.

### Attempt 10

Checked commit: `2056556f5c506f3a644da3685ccf09e326b5458f`. Result: **FAIL**, on the Claude half. The lead's half is less independent.

The thread deletes a file at a protected path, a private file is written there, and a merge or cherry-pick from a side that still has
the old file stops on a conflict. Fixed by R14 and R15 (Remediation 10).

| Gap | At | Reproduced by the sub-lead |
|---|---|---|
| A commit during a merge takes the private file for the other side's | `machine/lib/base-switch.js:111` (`arriving`) looks for the path, not the contents | yes: merging the thread's own base (folder commit and by name) and a worker's branch (by name); the remote has the private file |
| The push check does not notice such a merge | `machine/lib/base-switch.js:187` (`additions`) reports only a path no side of a merge had | yes, by `wc.js git push`; the verifier's `--finish` case did not reproduce in the sub-lead's setup, where the commit was refused |
| A commit during a cherry-pick is refused, but the file stays staged and `--continue` commits it | the same `arriving` | yes; published when the deletion was not pushed yet, refused by the push otherwise |

On that commit, two claims above and in `reports/R13.md` were too strong: that a commit always refuses or leaves out a new protected
file, and that the push refuses one staged by hand while a merge is finished.

The Claude verifier's tests passed except three `native-runner` sandbox tests that cannot run in its environment.

#### Attempt 10, the lead's half

> My half of attempt 10: PASS, no gaps, on commit 2056556f5c506f3a644da3685ccf09e326b5458f (my own clone).
> - Read the whole code, protocol and guide diff since d851f05c8. The saved-permission list is gone. The refusals cover commit by name, merge/cherry-pick/revert, native worker merge, push, pr, handoff and --finish.
> - Machine: base-switch, thread-round, native-runner, native-providers, projects-setup, char-service-branches, multi-repo-workspace, planning-sub-lead, service-live-restart: 381 passed, 0 failed, 0 skipped.
> - Viewer Node: app-base-switch, app-round-start, app-handoff, app-handoff-import, protocol-rules: 332 passed, 0 failed, 0 skipped.
> - viewer/pages and viewer/app are unchanged since edf42ba4b, so my attempt 8 browser run (160 passed, Chromium) and the 11-screen comparison (by measurement, not by eye) still describe this page code. I did not rerun browser specs on this commit, and Firefox has not been run; the full run must cover both.
>
> Forged origin ref row: yes, fine as an accepted risk. It needs a forbidden raw commit plus a deliberately forged ref, which is tampering under realism.md. Record it as round lead-check.

### Separate issue, not part of this build

`wc.js git push --mirror origin` makes the remote match every local ref, as git does, so it deletes branches that exist only there. The
command allowed this before this plan, for any thread. Seen in a run against a local test remote. The lead raises a follow-up with Collin.

### Remediation 10

A path no longer stands in for contents. Collin chose both rules (cards dccaeca7-20cb-4013-ac1f-627a4df8129f and
1f815ca9-3c37-29af-0b69-4b299d23fda5).

| Rule | At | Test in `machine/test/base-switch.test.js` |
|---|---|---|
| While a merge, pick, revert or switch is stopped, a protected file only one side holds needs that side's exact contents and mode; `--continue` checks it too (R14) | `machine/lib/base-switch.js:377` (`stoppedIn`), `:422` (`standing`), `:489` (`stage`), `:1520` (`refusedByContents`) | the tests named in `reports/R14.md` |
| The push check reads what a merge itself adds, for every parent (R14) | `machine/lib/base-switch.js:606` (`additions`) | "a merge over an unpushed deletion", "a raw merge adding private contents" |
| A path GitHub's branch holds is accepted only with GitHub's exact contents and mode, in every commit that adds it (R15) | `machine/lib/base-switch.js:732` (`publishRefusal`) | "the WIP commit of Archive", "an unpushed edit of a published file stops the finish", "a published file carried through a switch unchanged" |
| `git push --mirror` was checked for every ref (R15); replaced by the short list of push forms (R16) | `machine/lib/base-switch.js:781` (`pushRefusal`) | "push --mirror is refused also with no listed file" |
| With nothing stopped, a protected file is an edit only when `HEAD` and the index both hold it (R15) | `machine/lib/base-switch.js:489` (`stage`) | "after a removal staged by merge --squash", "a listed file HEAD holds is edited and deleted after a commit a hook rejected" |

The sub-lead read both changes in full and ran its own leak cases on the result, with local bare remotes: the routes of attempts 7
to 10, the stopped switch, Archive's commit, an abort's backup pushed by name and by `--mirror`, `merge --squash` and `cherry-pick -n`.
None publishes the private file. Two routes still do and are in Accepted Risks: private contents put directly over a file the branch
holds, and a forged `origin` ref. Suites on the final code:

```
[cache] machine: 2 passed, 0 failed, 137 cached
[cache] viewer-node: 3 passed, 0 failed, 211 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

### Who checks attempt 11

The same two halves as attempt 10: one Claude verifier, given the list of every place where a path stood in for contents, and the
lead on the same commit. The lead's half is less independent.

### Attempt 11

Checked commit: `9b7788e549c01d9f892e69f2a14cb380c17631c1`. Result: **FAIL**, on the Claude half. The lead's half is less independent.
Two leaks, both reproduced by the sub-lead and with the lead and Collin; `REMEDIATION-11.md` has the steps. Two rare paths that publish
nothing are in Accepted Risks.

| Gap | At | State |
|---|---|---|
| The backup an abort keeps can be pushed with a private file in it | `machine/lib/base-switch.js:345`, `:771-775` | reproduced; not fixed |
| A shortened push option (`--al`, `--branch`, `--mirr`, `--tag`) skips the check of the other branches or tags it sends | `machine/lib/base-switch.js:434-437` | reproduced; not fixed |

On that commit, Remediation 10 claims too much: an abort's backup is refused only when its commit adds the file, and `--mirror` only when spelled in full.

The verifier's tests passed except three `native-runner` sandbox tests that cannot run in its environment. It doubted two guide
references (`handoffs.md:53`, `projects-and-tools.md:9`); both pointed at the same code before this branch, so this build did not cause them.

#### Attempt 11, the lead's half

> PASS, no must-fix gaps, on 9b7788e549c01d9f892e69f2a14cb380c17631c1 (my own clone).
> - Read the whole base-switch.js, service.js, API.md, lead.md and guide diff since 2056556f5. For the tests I read the names of the new cases, not each body.
> - Machine, same nine files as attempt 10: 403 passed, 0 failed, 0 skipped.
> - Viewer Node, same five files: 332 passed, 0 failed, 0 skipped.
> - viewer/pages and viewer/app are unchanged since edf42ba4b. No browser specs or Firefox on this commit from me.
> - I did not run attack cases of my own beyond the suite. That is the Claude verifier's half.
>
> Accepted Risks row for the unusual stopped states: confirmed.
>
> One rare path from my reading, not run: 'git push origin :' (or '+:') pushes every branch that also exists on the remote, but pushRefusal skips the empty source and reads only HEAD. A leak needs another local branch that is already on GitHub and holds an unpublished commit of a protected file. Record it in Accepted Risks as lead-check, no fix.

The `:` push was in Accepted Risks already (verification-5).

### Remediation 11

While the lead's questions were answered the sub-lead found two more leaks, so there were four. Collin chose to fix all of them
(card 771273f3-41b7-2a2c-921b-aa4ecaf1fda5), task R16. `REMEDIATION-11.md` has the steps of each.

| Leak | Fix | At | Test in `machine/test/base-switch.test.js` |
|---|---|---|---|
| Shortened push options, and any push of another ref | With protected files, a push accepts only `origin`, one refspec from `HEAD` or the checked-out branch, and plain options | `machine/lib/base-switch.js:767-804`, `machine/service.js:7551` | "with files protected, a push of any other form is refused", "a push naming no refspec", "the named push goes through", "`HEAD` is not pushed while git would take it" |
| The backup of an undone switch, pushed or merged back | Private contents are copied to `base-switches/copies/` in the service's state and never put in the backup | `machine/lib/base-switch.js:210-354`, `:1366` (`setAside`), `:1414` (`restore`), `:1490` (`abandon`); text `viewer/app/base-switch.js:154` | "an undone switch copies private contents out of git" and the nine tests after it; `viewer/test/app-base-switch.test.js` "tells the lead which files were copied" |
| A local commit with a private file, such as Archive's, squashed by a later switch | The push check reads the thread's unpublished commits before a switch moves anything | `machine/lib/base-switch.js:1147` (`ownRefusal`), `:1178` (`prepare`), `:1504` (`resume`) | "a switch does not start over", "a resumed switch that has moved nothing is asked again" |

The second check in `--finish` was left out; `REMEDIATION-11.md` says why, and a test pins it.

The sub-lead read the whole change and ran its cases for all four leaks and those of attempts 7 to 10 on it, with local bare remotes.
None publishes the private file, except the two accepted routes: private contents put over a file the branch holds, and a forged
ref (`origin` or `refs/replace`, the second found by the worker).

Suites on the final code:

```
[cache] machine: 97 passed, 2 failed, 40 cached
[cache] viewer-node: 118 passed, 1 failed, 95 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

The machine was under heavy load. The three failed files were run again alone: `screen.test.js` 47 passed and
`app-codex-missed-turn-end.test.js` 16 passed. `service.test.js` first failed a different test than in the suite (the relayed permission
prompt; before it, the branch rename with a hanging remote), then passed all 172. Neither test touches switching; the full run covers them again.

#### Every place in our code that writes disk contents into git

| Writer | Why a protected file there is not published |
|---|---|
| `wc.js git commit` | `stage` leaves it out or refuses it |
| Undone switch (`restore`) | copied outside git instead |
| `--continue` | contents compared with both sides |
| Archive's WIP commit | copied outside git instead, since R18 (attempt 12 found that the commit took it and another thread could publish it) |
| Round start's save | leaves it out, except a conflicted squash or pick (Accepted Risks) |
| Native document and edit commits | one named file; push and a later switch refuse |
| Windows copy, sync conflict | ref under `refs/wheelchair/conflicts` (Accepted Risks, read, not run) |
| Try on this computer | backup ref of Collin's own files (Accepted Risks, read, not run) |
| Handoff | commits nothing from the disk and refuses a dirty checkout |
| Restart recovery | replays the journals; makes no commit of its own |

### Who checks attempt 12

The same two halves: one Claude verifier with this list, asked to read the Windows path in the code, and the lead on the same commit.
The lead's half is less independent.

### Attempt 12

Checked commit: `178a2c7be601a5fe9f4084676d9d0e3ceb1c96a1`. Result: **FAIL**, on the Claude half. The lead's half is less independent.
`REMEDIATION-12.md` has the steps.

| Gap | At | State |
|---|---|---|
| A private file in a local commit, such as Archive's, is published after a cherry-pick or squash merge onto a branch that holds the path | `machine/lib/base-switch.js:568` (`bringRefusal`), `:408` (`additions`) | reproduced, also by three routes the verifier did not name; not fixed |
| A ref written at `refs/remotes/HEAD/HEAD` can be sent in place of `HEAD` | `machine/lib/base-switch.js:518` | published in the verifier's run; the sub-lead's run sent nothing; a forged ref (Accepted Risks) |

Remediation 11 claims too much on that commit: its "none publishes the private file" did not cover a pick or squash merge of Archive's commit.

The verifier's base-switch tests passed (130), and its other tests passed except three `native-runner` sandbox tests that cannot run in its
environment. It read the Windows path in the code and did not run it.

#### Attempt 12, the lead's half

> PASS, no must-fix gaps, on 178a2c7be601a5fe9f4084676d9d0e3ceb1c96a1 (my own clone).
> - Read the whole diff of base-switch.js, service.js, viewer/app/base-switch.js, API.md, lead.md and the guide since 9b7788e54. For the new tests I read the names, not each body.
> - Machine, eleven files (the usual nine plus service.test.js and screen.test.js): 644 passed, 1 skipped (the openbox test, because openbox is installed here), 1 failed. The failure was "Codex command line has session-name notify and inline projects trust": EADDRINUSE, a port collision between tests. That test alone passed 3 of 3, and service.test.js alone passed 172 of 172. Not caused by this change.
> - Viewer Node, six files including app-codex-missed-turn-end: 351 passed, 0 failed.
> - viewer/pages unchanged since edf42ba4b. viewer/app/base-switch.js did change since my browser run, only in texts for the lead. No browser specs or Firefox from me on this commit, and no attack cases of my own beyond the suite.
>
> Confirmed: leaving out the second check in --finish; the refs/HEAD and refs/tags/HEAD refusal; refs/replace as tampering, in the forged ref row (if attempt 12 needs another code change anyway, include the small fix then); the new rows for Try's backup, the Windows conflict copy and the staged version. The Windows row still depends on what the verifier reads.

### Remediation 12

Tasks R17 and R18; `REMEDIATION-12.md` has the gaps, the runs and the table of what passes by path, status, name or thread.

| Gap | Fix | At | Test in `machine/test/base-switch.test.js` |
|---|---|---|---|
| brought-over-held (R17, card 650e912a-493e-ae24-d248-41ae818ca505, commit `d01b76f9f`) | A squash merge, pick or revert is judged by contents and mode, for files the brought commit adds or changes when its own unpublished history added them; a pick or revert takes only listed options | `machine/lib/base-switch.js:606` (`additions`), `:827` (`revisionsIn`), `:885` (`bringing`) | the tests named in `reports/R17.md` |
| remote-head-ref, and replace refs (R17) | The push names the checked-out branch in full; the checks and the command that follows ignore replace refs | `machine/lib/base-switch.js:781` (`pushRefusal`), `:865` (`bringOptions`); `machine/service.js:7551`; `machine/lib/native/integration.js:88` | the same |
| archived-other-thread (R18, card d726ebbe-8cab-fb30-5085-f975464d40d9, commit `262f235f5`) | Archive copies protected files to a private folder outside git before it commits, leaves them out of the commit, and the page and a reopened lead name them | `machine/lib/base-switch.js:305` (`keepFromArchive`), `:291` (`archiveCopies`); `machine/service.js:6089`; `machine/lib/archive-confirmed.js`; `viewer/app/archive-confirmed.js`; `viewer/app/threads.js:579` | the tests named in `reports/R18.md`; `viewer/test/app-archive-confirmed.test.js`, `viewer/test/app-archive-handoff.spec.js:25` |

The sub-lead's own runs, with local bare remotes: the 210 of the table in `REMEDIATION-12.md`, none leaking after R17; 85 further ones after R17, whose
only leaks were accepted ones; and after R18 the archived `.env` from start to finish, in seven forms (another thread on `main` or `dev`, by
pick, merge and squash merge, and the same thread reopened), none leaking.

The browser test R18 brought first failed: it looked for the notice in the chat, and the page shows it in the thread header. The test
was corrected, `viewer/pages` was not changed, and the file passes in Chromium (2 of 2).

Suites, R17 on `d01b76f9f` and then R18 on `262f235f5` (the later commits change only documents):

```
[cache] machine: 99 passed, 0 failed, 40 cached
[cache] viewer-node: 137 passed, 0 failed, 77 cached
[cache] test-support: 3 passed, 0 failed, 7 cached

[cache] machine: 84 passed, 0 failed, 55 cached
[cache] viewer-node: 167 passed, 0 failed, 47 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

### Who checks attempt 13

The same two halves: one Claude verifier with the table of `REMEDIATION-12.md` and the R18 routes, and the lead on the same commit.
The lead's half is less independent.

### Attempt 13

Checked commit: `e047562c68fa42dcf93e7710de5901bf8a33410d`. Result: **FAIL**, on the Claude half. The lead's half is less independent.
`REMEDIATION-13.md` has the steps. All five leaks were reproduced by the sub-lead.

| Gap | At | State |
|---|---|---|
| signed-log | `machine/lib/base-switch.js:501` (`additions`) | not fixed |
| abort-drops-list, abort-new-ignored | `machine/lib/base-switch.js:69` (`inForce`), `:1046` (`restore`) | not fixed |
| merge-option-words, merge-unresolved | `machine/lib/base-switch.js:639` (`revisionsIn`), `:684`, `:701-703` (`bringRefusal`) | not fixed |

So on that commit two rows above claim too much: merges are not always refused before a listed file comes in, and an undone switch can leave
a private file in its `after` commit.

The verifier's base-switch tests passed (152), and its other tests passed except three `native-runner` sandbox tests that cannot run in its
environment. It read the Windows path in the code and did not run it, and did not run the archived-thread routes of R18 itself.

#### Attempt 13, the lead's half

> PASS, no must-fix gaps, on e047562c68fa42dcf93e7710de5901bf8a33410d (my own clone).
> - Read the whole diff since 178a2c7be of machine/lib, machine/service.js and viewer/app, plus the added text in lead.md and the guide. For the new tests I read the names and the browser spec, not each body. I did not re-read API.md.
> - Machine, eleven files (the usual nine, service.test.js, service-confirmed-archive.test.js): 650 passed, 0 failed, 0 skipped.
> - Viewer Node, the usual five plus app-archive-confirmed, app-archive-confirmed-gaps, app-kimi-archive and app-uploads-archive: 421 passed, 0 failed, 0 skipped.
> - viewer/pages unchanged since edf42ba4b. I ran no browser specs on this commit, no Firefox, and no attack cases beyond the suite.

#### The 210 runs again, on the final code

Run by the sub-lead on `e047562c68fa42dcf93e7710de5901bf8a33410d`, with temporary repositories and local bare remotes: six sources, seventeen
ways back onto a branch that holds the path and one that does not, and the direct pushes. 210 of 210 finished, no private file on the remote.
Archive no longer makes a commit with the private file, so its 70 were run a second time with that commit made by hand, as an earlier Archive
did: no leak either. Two lines of the scratch script were adapted for that; the script is not in the branch.

### Remediation 13

Task R19, commit `fa3c42772`; `REMEDIATION-13.md` has the gaps, the causes and the runs.

| Gap | Fix | At | Test in `machine/test/base-switch.test.js` |
|---|---|---|---|
| abort-drops-list, abort-new-ignored | A switch that moved anything and is undone keeps its protection, with the files on disk only the new base ignored added; the refusal and the abort's answer say how to redo the work | `machine/lib/base-switch.js:119` (`inForce`), `:1414` (`restore`); text `viewer/app/base-switch.js:154` | "a file only the new base ignores stays out", "what an undone switch kept at after cannot be brought back", "the way a refused finish advises works", "in a folder the new base ignores", "a switch whose checkout is refused", "an abort stopped at each saved step" |
| signed-log, and the log encodings | The checks read git with the settings that change its output off, from `rev-list` and `diff-tree`, and refuse output of an unexpected shape | `machine/lib/base-switch.js:51` (`READ_SETTINGS`), `:606` (`additions`) | "signed commits with log.showSignature", "settings that change what git prints", "a reader that cannot read git output refuses", "a failing git command in each check" |
| merge-option-words, `merge -F` | A merge takes only listed options in full; `--continue` and the like only alone | `machine/lib/base-switch.js:815` (`WORDS`), `:827` (`revisionsIn`) | "with files protected, a merge takes only listed options" |
| merge-unresolved | A revision that does not resolve is refused, and git runs with what was checked | `machine/lib/base-switch.js:898` (`checkedBring`) | "every revision a merge or pick names must resolve" |
| `mergeOptions` | Switched off for a merge while files are protected | `machine/lib/base-switch.js:865` (`bringOptions`), `machine/service.js:7541-7548`, `machine/lib/native/integration.js:88` | "a plain merge stays a plain merge", "a native worker merge is checked" |

A thread without protected files runs git with the arguments it was given ("a thread without protected files runs git").

The sub-lead read the whole change and found that a file in a folder the new base ignores and the old base tracks files in was still
published after an abort. That is fixed in the same commit, with a test. Six parts were broken once and their tests failed.

The sub-lead's runs on that code, with local bare remotes: the matrix extended to 390 combinations, plain and with four settings, 1,950 runs, no
private text on the remote (146 to 252 of each 390 before R19); Archive's 78 again with a commit made by hand, in the same five forms, none;
75 setting values with five operations each, none; and the routes of attempt 13, none. The scripts are not in the branch.

Suites on `fa3c42772` (the later commits change only documents):

```
[cache] machine: 100 passed, 0 failed, 39 cached
[cache] viewer-node: 175 passed, 1 failed, 38 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

The failed file was `viewer/test/app-follow-through-http.test.js`: one of its 53 tests, which one the log did not keep. It does not touch
switching. Alone it passed 53 of 53 three times, and a second run of the suite passed (2 passed, 0 failed, 212 cached).

### Who checks attempt 14

The same two halves: one Claude verifier, with every route found so far, and the lead on the same commit. The lead's half is less independent.
By Collin's rule (card f522bd83-81d2-2f8d-7e69-b5da9836a86e) this is the last hunt for rare leaks.

### Attempt 14

Checked commit: `1f645741231d371e33c82e3f562122446faaf388`. Result: **FAIL**, on the Claude half. The lead's half is less independent.
`REMEDIATION-14.md` has the steps, the sub-lead's own runs and the controls.

| Gap | At | State |
|---|---|---|
| abort-old-ignored, abort-new-tracked | `machine/lib/base-switch.js:1238` (`restore`) | not fixed on this commit; R20 |
| folder-tracked | `machine/lib/base-switch.js:145` (`readIgnored`) | not fixed on this commit; R20 |
| folder-renamed, new-file | `machine/lib/base-switch.js:106` (`inForce`): the list holds paths, not rules | accepted by Collin (PLAN.md, Accepted Risks) |
| same-base-round | `machine/lib/thread-round.js:145` (`moves`) | accepted (PLAN.md, Accepted Risks); older than this build, run on the comparison commit |
| interrupted-start | `machine/lib/base-switch.js:1310` (`resume`) | accepted (PLAN.md, Accepted Risks) |
| withdrawn, hook, moved-checkout, file-name-bytes | | accepted (PLAN.md, Accepted Risks) |

So on that commit two claims above are too wide: an undone switch can still leave a private file in its `after` commit without naming it, and a
folder the old base ignores as a whole protects only the files present at the move when that base tracks a file in it.

The verifier's base-switch tests passed (173 of 173), and its other tests passed except three `native-runner` sandbox tests that cannot run in its
environment. It read the Windows path and did not run it. The line references in the two tables of writers matched. It did not check browser
specs, the screens, the picker or the full diff.

#### Attempt 14, the lead's half

> PASS, no must-fix gaps, on 1f645741231d371e33c82e3f562122446faaf388 (my own clone).
> - Read the whole diff since e047562c6 of machine/lib, machine/service.js and viewer/app, plus the changed text in lead.md and the threads guide. For the new tests I read the names, not each body. I did not re-read API.md.
> - Machine, eleven files: 671 passed, 0 failed, 0 skipped.
> - Viewer Node, ten files including app-follow-through-http: 475 passed, 0 failed, 0 skipped. Your one failure there did not show up.
> - Merges the rules ask for: I searched protocol/ for wc.js git merge, cherry-pick and revert. The forms I found (origin/<branch>, a worker branch, --ff-only, plain revert, --abort alone) are all on the allowed list. From reading, not run one by one.
> - The refusal and abort texts in viewer/app/base-switch.js say what to do next and match lead.md.
> - viewer/pages unchanged since edf42ba4b. No browser specs or Firefox from me on this commit, and no attack cases beyond the suite.

### Remediation 14

Task R20, commit `86e38415a`; `REMEDIATION-14.md` has the gaps, the causes and the runs. Collin chose to fix these three and to accept
folder-renamed and new-file (card 1e22a5f2-3ee6-ded3-7f3a-dd01a78b5644).

| Gap | Fix | At | Test in `machine/test/base-switch.test.js` |
|---|---|---|---|
| abort-old-ignored (A) | An undone switch asks git what the old tip's rules ignore among what was written during it. Such a file is copied outside git, named, left out of the uncommitted work kept at `after`, protected from then on, and stays on disk | `machine/lib/base-switch.js:1322` (`ignoredBefore`), `:1366` (`setAside`), `:1414` (`restore`); text `viewer/app/base-switch.js:154` | "a new file only the old base ignores stays on disk", "the other work of such a switch comes back", "a private file staged by hand or committed", "the old rules are read by git", "stopped at any saved step or after any command" |
| abort-new-tracked (B) | Other contents at a path the old tip tracks and the new base ignores are copied and named as only in the copy, and are not in the kept work | `machine/lib/base-switch.js:1114` (`snapshot`) | "private contents at a path the old branch tracks", "a path the old branch tracks that the new base does not ignore" |
| folder-tracked (D) | A folder a rule names is listed as a whole, also with tracked files in it or nothing else; the files the old tip tracked there stay ordinary files | `machine/lib/base-switch.js:63-76` (`withExcept`, `listed`, `patterns`), `:184` (`readIgnored`) | "a folder the old base ignores as a whole", "a file the old tip tracks in such a folder", "a folder no rule names", "the folder and its tracked files carry through" |

The sub-lead read the whole change and ran the steps of attempt 14 again: A, B and D publish nothing, and the accepted routes act as before.
Five parts were broken once and their tests failed; the worker's report lists thirteen more.

The sub-lead's runs on that code, with local bare remotes. The matrix has six more sources, two each for A, B and D: 624 combinations, plain and
with signed commits, two log encodings and `mergeOptions`.

| | Runs | Private text on the remote |
|---|---|---|
| The six new sources before R20, plain | 234 | 198 |
| All sixteen after R20, five settings | 3,120 | 0 |
| Archive's two again, with the commit made by hand, five settings | 390 | 0 |

The scripts are not in the branch.

Suites on `eda17747a`, run with nothing beside them (the one later commit before attempt 15 changes only this file):

```
[cache] machine: 100 passed, 0 failed, 39 cached
[cache] viewer-node: 178 passed, 0 failed, 36 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
```

### Who checks attempt 15

Limited to the changed code and A, B and D, as agreed with the lead: one Claude verifier, and the lead on the same commit. The lead's half is
less independent. A leak that does not go through the changed code goes to Accepted Risks. The rest of the build was checked in attempt 14.

### Attempt 15

Checked commit: `fc847745b7c20caf157dfe840191e5256989123e`, limited to the changed code and A, B and D. Result: **FAIL**, on the Claude half.
`REMEDIATION-15.md` has the steps and the cause.

| Gap | At | State |
|---|---|---|
| merged-base-file | `machine/lib/base-switch.js:1282` (`ignoredBefore`), `:1068` (`unstageIgnored`) | not fixed on this commit; R21 |
| own-excludes, too-many-files, newline-name | `machine/lib/base-switch.js:70`, `:1406`, `:26` | too-many-files: not fixed on this commit; R21. The others accepted (PLAN.md, Accepted Risks) |

The verifier's tests all passed: base-switch 188, thread-round 32, service 172, service-confirmed-archive 30, app-base-switch 34, protocol-rules 98. It
broke A, B and D once each and their tests failed. In 200 random aborts of its own nothing private was pushed and no work was lost. It opened
the changed line references and found them right.

#### Attempt 15, the lead's half

> PASS, no must-fix gaps, on fc847745b7c20caf157dfe840191e5256989123e (my own clone).
> - Read the whole diff since 1f6457412 of machine/lib and viewer/app, the changed text in lead.md and the threads guide, and the viewer test changes. For base-switch.test.js I read the removed lines and the names of the new tests, not each body. I did not re-read API.md.
> - Machine, eleven files: 686 passed, 0 failed, 0 skipped.
> - Viewer Node, ten files: 477 passed, 0 failed, 0 skipped.
> - viewer/pages unchanged since edf42ba4b. No browser specs or Firefox from me, and no attack cases beyond the suite.
> - The changed tests match the behaviour Collin chose (A and B), and reports/R20.md lists all of them. None drops a leak check.
> - The row about copying a very large folder file by file: accepted, lead-check.

### Remediation 15

Task R21, commit `ad278c5c1`; `REMEDIATION-15.md` has the gaps and the cause. own-excludes and newline-name are accepted.

| Gap | Fix | At | Test in `machine/test/base-switch.test.js` |
|---|---|---|---|
| merged-base-file | What the new base holds is read from the commits, not only from its tip when the switch began, and leaves the checkout with it. Anything written over such a file and not committed is copied and named as only in the copy | `machine/lib/base-switch.js:1288` (`addedSince`), `:1298` (`newBaseHolds`), `:1322` (`ignoredBefore`), `:1366` (`setAside`), `:1414` (`restore`) | "a file the new base gained and the thread merged leaves", "a file that a merge of another published branch brought", "private text over a merged file", "a file the thread committed where the new base has one", "a private file in the ignored folder", "stopped at any saved step or after any command" |
| too-many-files | Git reads the names from a file or standard input; `git clean` gets by name only what a `!` rule takes in again | `machine/lib/base-switch.js:1067` (`onPaths`), `:1272` (`asIn`), `:1471-1476` | "more files than a command line can name", "names patterns and lists could misread" |

The sub-lead read the whole change and ran the steps of attempts 14 and 15 again: both gaps are closed, A, B and D stay closed, and the accepted
routes act as before. Five parts were broken once and their tests failed; the worker's report lists ten more. base-switch, thread-round and
service-confirmed-archive: 261 pass. app-base-switch and protocol-rules: 132 pass.

#### Random sequences

The lead asked for these. Each is about fourteen random steps on temporary repositories with a local bare remote: switch, merge, commit, abort (a
quarter of them stopped part way and repeated), round, finish, push, bringing the kept work back, private files, and private text over merged files.
After each step the remote was searched for private text and every written text was looked for; after each abort, finish and round the next switch
had to start.

| Batch | Sequences | Private text on the remote | Work lost | Next switch or round refused |
|---|---|---|---|---|
| Plain | 2,200 | 0 | 0 | 0 |
| The kept work brought back and pushed after about 60 of 100 aborts | 2,000 | 5, explained below | 0 | 211, explained below |

- The five: an earlier `merge --squash -X theirs` of the whole kept tip had replaced the thread's own `.gitignore` with the new base's. Neither branch
  ignored the file any more, so it was an ordinary file. The rules read from the old tip showed that in all five. The second thousand counted such
  threads apart and found no other.
- The refusals: that same squash merge brings in the new base's own files in a folder the old base ignores. They stay on disk outside the commit, and
  the next switch or round to that base is refused until they are removed. Nothing is lost or published. In Accepted Risks.

The matrix of Remediation 14 again on this code: 3,120 runs and Archive's 390, no private text on the remote. The scripts are not in the branch.

Suites on `75d40c1ea`, run with nothing beside them (later commits before attempt 16 change only plan files):

```
[cache] machine: 3 passed, 0 failed, 136 cached
[cache] viewer-node: 3 passed, 0 failed, 211 cached
[cache] test-support: 2 passed, 0 failed, 8 cached
```

### Who checks attempt 16

Limited to the changed code, both gaps, and A, B and D, as agreed with the lead: one Claude verifier, and the lead on the same commit. The lead's
half is less independent. The full run follows a pass.

### Attempt 16

Checked commit: `dca9cf5ed3032ebbda0d5429346b2e89942a3034`, limited to the changed code, the two gaps, and A, B and D. Result: **PASS**, both halves.

The first Claude verifier stopped at its account's usage limit without a report; nothing of it counts. A second one, with the same brief and
commit, passed:

- The steps of `REMEDIATION-15.md`: both gaps closed. A, B and D stay closed.
- base-switch 199, thread-round and service-confirmed-archive 62, service 172, protocol-rules 98, app-base-switch 34: all pass. Its sandbox has a
  small `/tmp`: on the first run three of twelve parts of base-switch failed for lack of space, and passed when run again with fewer at once.
- 67 random sequences of its own with 129 aborts: no lost file, no private text in the kept work or on the remote.
- Five parts broken once each: a matching test failed.
- Archive only through its test files.

#### Attempt 16, the lead's half

PASS, no gaps. It read the whole change of `machine/lib/base-switch.js`; of the tests it read the names. Machine, eleven files: 697 pass. Viewer Node (base
switch, round start, handoff, protocol rules, follow-through, archive): 477 pass. No browser specs or Firefox.

The lead asked for no full run on this commit: main is 507 commits ahead and conflicts, so main is merged first, that commit is verified, and the
full run follows on it.

### The merge of main

Merge commit `c1d0b87074b62040041f66ae9b07bf276261119c` brings in `a09eb0b3c5a39acfca4490c840a88ea6c4bf6c13`: 507 commits, pull requests 438 to 444.
The line references in the tables above, outside the attempts, are for the merged files.

| Files | Conflict | Resolved |
|---|---|---|
| `viewer/app/lead-recovery.js` | Each side removed one of two imports | Both are gone; nothing uses them |
| `viewer/app/threads.js` | `restartLead` starts with our refusal while a first start waits for a branch, and with main's check that the press still counts | Both, main's first |
| `viewer/pages/thread.js` | What redraws the box of an ended lead | The fields of both |
| `machine/API.md`, `viewer/app/API.md` | Table rows both sides edited | Both edits in one row |
| `machine/test/native-runner.test.js`, `viewer/test/app-live-restart.test.js`, `viewer/test/assistant.test.js`, `viewer/test/protocol-rules.test.js` | New tests at the same place | All tests of both |
| 17 pages in `docs/guide/` | Mostly line references | Our sections and main's; two passages main removed stay removed; every reference computed again from the side that wrote it |

A script compared every line both sides added or removed in the files changed on both sides, and every file only one side changed: nothing is missing.
Main's changes name no default branch and add no commit, merge or push of its own.

**One thing the two sides broke together, fixed in the merge.** After a retry on a missing branch failed, a refused restart would have posted main's
**Restart lead** card beside the branch card, and no press can answer it. `leadStartFailed` in `viewer/app/quiet.js` now leaves such a thread alone. The
check is in "a browser start on a missing branch keeps the thread and message", `viewer/test/app-new-thread.test.js`; it fails without the fix.

The leak matrix and Archive's runs again on the merge commit: 3,510 runs, no private text on the remote. Random sequences: 600 plain and 400 that
bring the kept work back, all with new seeds: nothing private pushed, no work lost, no unexplained refusal.

Every suite of the full run except smoke, live and `install.sh`, one suite at a time on the merge commit, before any verifier (not a full run):

| Suite | Result, in test files |
|---|---|
| viewer browser, Chromium and Firefox | 80 passed, 0 failed, 3 cached |
| viewer Node | 192 passed, 0 failed, 22 cached |
| machine | First run 86 passed, 1 failed; run again 2 passed, 0 failed, 139 cached |
| test-support | 3 passed, 0 failed, 7 cached |
| sensitivity, codex, install, sudo-helper, secret-helper | Pass |

- The one machine failure was one of the 177 tests in `machine/test/service.test.js`. The log was cut off before its name, so which test it was is
  not known. The file passed on every later run: six alone, four of them under load, and once in the suite.
- Main's test "ordinary accepted delivery clears the helper stall" in `viewer/test/app-quiet.test.js` timed out once under load in a trial copy of the
  merge. It passed three times alone and in the suite.

### Who checks attempt 17

The merge, as agreed with the lead: one fresh Claude verifier, and the lead on the same commit, including the screens. The full run follows a pass.

### Attempt 17

Checked commit: `a6eb6307f7f83494808fdbb2f30e08a398253503`, the merge of main with its records. Result: **PASS**, both halves, no gaps.

The Claude verifier:

- base-switch 199, thread-round 32, service 177, service-confirmed-archive 31, char-service-branches 23, projects-setup 21, app-base-switch 34,
  app-new-thread 29, app-new-stub 21, app-quiet 171, app-round-start 83, app-live-restart 127, app-handoff 77, app-switch 33, assistant 45,
  protocol-rules 101, wc-cli 15, codex 251: all pass. native-runner 106 pass and 3 cannot run in its sandbox; test-support 129 pass and 1 cannot run.
- Four cases where main's stuck and restart handling meets the feature, three of them switches with the real hub, machine service and git: a first
  start that waits for a branch, a lead that ends during a switch stopped on conflicts, one that ends after the work moved, and a helper whose stop
  is not confirmed. All behave as the Spec says.
- Three of four deliberate breaks fail a test. The fourth, main's first `checkGuard` line in `restartLead`, did not fail `app-quiet`, the one file it
  tried; the same function checks the guard again later.
- Not run there: the whole machine and viewer Node suites, sensitivity, sudo-helper and secret-helper. Its install run stopped partway for lack of
  `awk`, after one failed check it did not explain. The sandbox has no git history, so the comparison with main was the lead's.
- Three guide references point at the wrong lines: `docs/guide/pull-requests.md:53`, `docs/guide/cards.md:27`, `docs/guide/machines.md:45`. They
  point at the same text on main at `a09eb0b3c`, so they were wrong before this branch and are left alone.

#### Attempt 17, the lead's half

- Our patch against main has the same added and removed lines after the merge as before, except the one line in `viewer/pages/thread.js` that carries
  the values of both sides. The guide pages were not read line by line.
- Machine, 11 files: 709 pass. Browser, 10 specs, Chromium and Firefox: 531 pass, 23 skipped, 0 failed. Whole viewer Node suite: 4,992 pass, 1 failed.
- The failure: "a dropped ready for an initialized lead releases its queue after the real first completion only",
  `viewer/test/app-comparison-publication-integration.test.js:664`, timed out once. The file is the same on main. It then passed 5 of 5, and 16 of 16
  under load, here and on main, so it is not shown to fail on main.
- 160 screenshots before and after the merge compared by pixels, not by eye: no difference that main's changes explain.
