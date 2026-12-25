---
slug: starting-branch
date: 2026-12-25
implemented-by: standard (gpt-6.1-terra: T1, T2, T8 and first drafts of T6, T11, T12; Claude sonnet: T3 to T7, T9 to T15); sub-lead integration on Claude
verified-by:
  - round: 1
    lane: claude opus (FAIL)
    checks: gpt-6.1-terra and Claude sonnet workers
  - round: 1
    lane: gpt-6.2-sol (FAIL)
    checks: gpt-6.1-terra and Claude sonnet workers
---

# Completion Report — Choose the branch threads start from

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 the hub record owns the base; `base_branch` beside `default_branch` | this run | `viewer/app/threads.js:210` (`resolveThreadBases`), `:232` (`saveBaseChoice`), `viewer/app/sessions.js:491` (`adoptLeadReceipt`) | `viewer/test/app-new-thread.test.js:328`, `:366` |
| S1 one resolver: pick, else setting, else none; the fallback table | this run | `viewer/app/threads.js:97` (`baseDefaults`), `:210` | `viewer/test/app-new-thread.test.js:346`, `:396`, `:524` |
| S1 fixed at the first start; later starts send the recorded base; `repository_default` | this run | `viewer/app/sessions.js:491-516`, `machine/service.js:303` (`sentBase`), `machine/lib/multi-repo.js:39` | `viewer/test/app-new-thread.test.js:366`, `machine/test/char-service-branches.test.js:354`, `machine/test/multi-repo-workspace.test.js:410` |
| S1 checkouts cut from the freshly fetched base, reported on every return path | this run | `machine/service.js:1774`, `:1885`, `:1957` | `machine/test/char-service-branches.test.js:333`, `:354`, `machine/test/multi-repo-workspace.test.js:410` |
| S1 finished rounds keep their base; copied bases ignored in follow-ups | this run | `viewer/app/rounds.js:68-76`, `viewer/app/threads.js:210-230` | `viewer/test/app-round-start.test.js:1748`, `viewer/test/app-new-thread.test.js:510`, `:524` |
| S1 new rounds start from the thread's base or another one (`--base`, `wheelchair_round`, saved scope) | this run | `machine/lib/thread-round.js:118-140`, `viewer/app/round-start.js:110-126`, `viewer/app/follow-through-consent.js:88` | `viewer/test/app-round-start.test.js:1523`, `:1553`, `:1606`, `:1665`, `:1697`, `:1715`, `:1736` |
| S1 assistant and project lead `--base` | this run | `viewer/app/assistant-actions.js:117`, `viewer/app/threads.js:1871` (`parseBases`) | `viewer/test/assistant.test.js:1372`, `:1392`, `:1417`, `viewer/test/app-project-lead-parity.test.js:1989` |
| S1 handoff carries a chosen base under a new version only | this run | `viewer/app/handoff.js:161`, `:22-28` | `viewer/test/app-handoff.test.js:1374`, `:1387`, `viewer/test/app-handoff-import.test.js:610`, `:626` |
| S1 restart, account switch, live restart and native agents compare repositories without the base | this run | `machine/lib/native/selection.js`, `documents.js`, `edit.js` (`sameRepositories`), `viewer/app/live-restart.js`, `viewer/app/lead-recovery.js` | `machine/test/native-runner.test.js`, `machine/test/native-providers.test.js`, `viewer/test/app-live-restart.test.js` |
| S2 project setting | this run | `viewer/app/settings.js:84`, `:447`, `viewer/app/routes.js:676`, `viewer/pages/projects.js:894-949` | `viewer/test/app-settings.test.js`, `viewer/test/app-repo-law.spec.js` |
| S3 listing branches | this run | `machine/lib/branches.js:19`, `viewer/app/routes.js:241`, `viewer/pages/branch-picker.js:169`, `:312` | `machine/test/projects-setup.test.js:537`, `:640`, `viewer/test/app-settings.test.js:1256`, `viewer/test/app-new-thread.spec.js` |
| S4 creating a branch | this run | `machine/lib/branches.js:45`, `viewer/pages/branch-picker.js:247-307` | `machine/test/projects-setup.test.js:581`, `viewer/test/app-new-thread.spec.js` |
| S5 a start on a missing or unreachable branch; retry with another; message kept | this run | `machine/lib/branches.js:27-43`, `machine/service.js:1953-1959`, `viewer/app/threads.js:148-207`, `viewer/app/routes.js:1822`, `viewer/pages/thread.js:2540-2580` | `machine/test/char-service-branches.test.js:343`, `machine/test/multi-repo-workspace.test.js:428`, `viewer/test/app-new-thread.test.js:435`, `:533`, `:616`, `viewer/test/app-new-stub.test.js:434`, `viewer/test/app-thread-header-menu.spec.js` |
| S5 503 when a base is set and the machine's status cannot be read | this run | `viewer/app/sessions.js` (`startSession`) | `viewer/test/app-new-thread.test.js:383` |
| S5 rounds refuse a missing base or an out-of-date machine before moving | this run | `machine/lib/thread-round.js:118-134`, `viewer/app/round-start.js:90` | `viewer/test/app-round-start.test.js:1534` |
| S5 running threads: `git fetch` and `git pr` report a missing base | this run | `machine/service.js:7428` | `machine/test/multi-repo-workspace.test.js:444`, `machine/test/char-service-branches.test.js` |
| S6 `--base` on pull requests; another base refused | this run | `machine/service.js:309-322`, `:7428` | `machine/test/multi-repo-workspace.test.js:444`, `machine/test/char-service-branches.test.js` |
| S6 session list and restart context | this run | `viewer/app/threads.js:551` | `viewer/test/wc-cli.test.js:225`, `:236` |
| S6 agent rules | this run | `protocol/app/lead.md:12`, `:114-129`; `sub-lead.md`, `verifier.md`, `mapper.md`, `reviewer.md`, `repo-law.md`, `cards-lead.md` | `viewer/test/protocol-rules.test.js` |
| S7 command, refusals, pending mark, base and pull request (hub half) | this run | `viewer/app/base-switch.js:32`, `:129-155`, `:177`, `:219`, `:272`, `:352`, `:408`, `:429`, `:437`; callers in `round-start.js`, `auto-merge.js`, `sessions.js`, `cards.js`, `handoff.js`, `hub.js`, `archive-confirmed.js`, `wc.js` | `viewer/test/app-base-switch.test.js` (23 tests: real hub, machine and temporary repositories) |
| S7 Git half | this run | `machine/lib/base-switch.js:156`, `:198`, `:247`, `:298`, `:392`; pending push and pull request refusal `machine/service.js:7367` | `machine/test/base-switch.test.js` |
| S8 what a switch means for the work | this run | `protocol/app/lead.md:114-129` | `viewer/test/protocol-rules.test.js`; read by the sub-lead |
| S9 New thread, Projects settings, header, saved idea form, failed-start card; drawn arrows | this run | `viewer/pages/branch-picker.{js,css}`, `viewer/pages/new.js:383-422`, `viewer/pages/projects.js:894`, `viewer/pages/thread.js:1772`, `:2540`, icons `viewer/pages/branch-picker.js:23` | `viewer/test/app-new-thread.spec.js`, `app-repo-law.spec.js`, `app-edit-stub.spec.js`, `app-thread-header-menu.spec.js`; the 11 mockups compared with real screenshots |
| Owners: API docs, routers, guide | this run | `viewer/app/API.md`, `machine/API.md`, `viewer/AGENTS.md`, `machine/AGENTS.md`, `docs/guide/` | every guide `Source:` line checked to exist; moved ones remapped from the merge-base |

## Check Once Built

| # | Result | Evidence |
|---|--------|----------|
| C1 | pass | `viewer/test/app-new-thread.test.js:533` (browser start and saved idea) and `:616` (several repositories) through the real hub, machine and Git; the page's side in `viewer/test/app-thread-header-menu.spec.js` |
| C2 | pass | `viewer/test/app-base-switch.test.js:351`. Handoff is asserted in the single-repository test 10 (`:323`), because handoff of a multi-repository thread is refused with or without a switch |
| C3 | pass | `viewer/test/app-base-switch.test.js:385` |
| C4 | pass | `viewer/test/app-round-start.test.js:1565` |

## Deviations from plan

- On phones the header shows "on <branch>" before the project name; the mockup shows it after. The
  line's end is cut off on a phone, so with the mockup's order the branch disappeared. The lead has asked Collin.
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

Not run yet: it follows a verifier pass.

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
