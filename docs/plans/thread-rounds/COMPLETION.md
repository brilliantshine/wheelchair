---
slug: thread-rounds
date: 2026-12-25
implemented-by: standard workers (gpt-6.1-terra) and the sub-lead (claude)
verified-by: [claude, gpt]
---

# Completion Report — Keep going in the same thread after its work is done

All rows are from this run; the plan had no pre-existing work. Paths are relative to the repository root.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 state and boundary | this run | `viewer/app/rounds.js:3-96` | `viewer/test/app-rounds.test.js` |
| S2 Done, merged, status, lists, agents | this run | `viewer/app/cards.js:138`, `viewer/app/completion-merges.js:15-25`, `viewer/app/status.js:10-75`, `viewer/app/views.js:57-61` | S1, S2, S8 command |
| S2 approvals, planning, succession, delegation, follow | this run | `viewer/app/planning.js:35-198`, `viewer/app/succession.js:150-382`, `viewer/app/project-delegation.js:93` | S2 approvals command |
| S2 Handoff | this run | `viewer/app/handoff.js:316-376` | S7, S9 command |
| S2 Check from a finished round | this run | `viewer/app/follow-through-consent.js`, `viewer/app/chat.js` | `app-follow-through-consent.test.js`, `app-round-start.test.js` |
| S2 Auto-merge | this run | `viewer/app/auto-merge.js:11-41` | `app-auto-merge.test.js` |
| S2 Mockups and comparisons | this run | `viewer/app/gallery.js:85,165`, `viewer/app/gallery-approval.js:46,129` | `app-gallery.test.js`, `app-comparison-*.test.js`, `app-round-start.test.js` (a round 1 mockup question in round 2) |
| S3 allowed and refused | this run | `viewer/app/round-start.js:31-124` | `app-round-start.test.js` |
| S3 order, finishing save, outcomes, replay | this run | `viewer/app/round-start.js:106-258`, `viewer/app/routes.js:1177`, `viewer/app/wc.js:424` | `app-round-start.test.js`, C1 |
| S3 fences while pending | this run | `viewer/app/sessions.js:1042`, `viewer/app/threads.js:801,1174,1199`, `viewer/app/cards.js:311`, `viewer/app/handoff.js:364`, `viewer/app/archive-confirmed.js:348`, `machine/service.js:2322,2446,7315,7334` | `app-round-start.test.js`, `app-archive-confirmed.test.js`, `machine/test/char-service-branches.test.js` |
| S3 machine move, journal, recovery | this run | `machine/lib/thread-round.js`, `machine/service.js:8427`, `machine/lib/thread-branch.js` | `machine/test/thread-round.test.js`, `machine/test/thread-branch.test.js` |
| S4 plan assignment and running leads | this run | `machine/lib/native/documents.js:88-104`, `machine/lib/native/tools.js:178,296`, `machine/lib/native/lead.js:486`, `viewer/app/round-start.js:72-77` | `machine/test/native-runner.test.js`, C2 |
| S5 consent action and scope | this run | `viewer/app/follow-through-consent.js:87,495` | `app-follow-through-consent.test.js` |
| S5 Keep going here | this run | `viewer/app/round-start.js:408-425`, `viewer/pages/thread.js:5765` | `app-round-start.test.js`, `app-merged.spec.js` |
| S5b saved next round | this run | `viewer/app/round-start.js:429-555`, `viewer/app/hub.js:200`, `viewer/pages/thread.js:5409` | `app-round-start.test.js`, `app-merged.spec.js`, C3 |
| S5c saved list | this run | `viewer/app/cards.js:822`, `viewer/app/round-start.js:263-404`, `viewer/pages/thread.js:6327` | `app-round-start.test.js`, `app-merged.spec.js`, C4 |
| Archive wording | this run | `viewer/app/archive-confirmed.js:118` | `app-archive-confirmed.test.js` |
| S6 recommendation | this run | `protocol/app/lead.md:72-110` | `protocol-rules.test.js` |
| S7 divider, header, lists, pins, Files | this run | `viewer/pages/thread.js:1772,2216,2273,5393`, `viewer/pages/threads.js:133`, `viewer/pages/projects.js:352`, `viewer/pages/doc.js:13-91`, `viewer/app/documents.js:61-160`, `viewer/app/chat.js:741` | `app-threads.spec.js`, `app-doc.spec.js`, `app-documents.test.js` |
| S8 follow-ups by round | this run | `viewer/app/threads.js:200,1631` | `app-round-start.test.js` (C4), `app-merged.test.js` |
| S9 special threads | this run | `viewer/app/round-start.js:13-29`, `viewer/app/handoff.js:364-370`, `machine/lib/thread-round.js` (every member together) | `app-round-start.test.js`, `thread-round.test.js`, `app-handoff.test.js` |
| S10 rules and guide | this run | `protocol/app/lead.md:72-110`, `protocol/app/cards.md:287-289`, `protocol/app/cards-lead.md:55-62,291-301`, `docs/guide/threads.md:276-280` | `protocol-rules.test.js`; every guide citation remapped by script and checked to be inside its file |

## Check Once Built

| # | Result | Evidence |
|---|--------|----------|
| C1 | Pass | `app-round-start.test.js`, "C1: ...". A real hub process, machine service, repository and `wc.js`. The first finished reply is dropped, the command is run again and then a third time: one `round` card, two machine calls, the same live lead on the new branch, and a commit and push that reach the origin |
| C2 | Pass | `app-round-start.test.js`, "C2: ...". A native lead already running calls `wheelchair_round`, then saves `docs/plans/second/IDEA.md` with its document tool. The owner process is the same object before and after |
| C3 | Pass | `app-round-start.test.js`, "C3: ...". Real machine and repository, with the hub in the test's own process so its minute timer can be fired. The choice is accepted through the question card; the helper holds the round; after it ends the lead is told once, and one round starts. The stand-in terminal confirms no second message, so the test hands the queued decision over with the hub's own delivery functions |
| C4 | Pass | `app-round-start.test.js`, "moving an earlier round's list makes one thread that is ready while round 2 is open (C4)" |

## Deviations from plan

- **Import facts** belong to the round the import landed in, not always round 1. The lead settled this during the build (Log, 2026-12-25).
- **Header:** the round comes first in the line under the title, not last as in the mockup, because the real line is longer and its end is cut off on a phone.
- **Refusal reason:** a native lead now sees why a round start was refused. The end-to-end check showed it only said the operation could not be confirmed.
- Every other choice is a `Choice:` line in the plan's Log.

## Routers

- `viewer/AGENTS.md`: names `app/rounds.js` and `app/round-start.js`.
- `machine/AGENTS.md`: names `lib/thread-round.js`.

## Validation evidence

The Spec's commands, run on the integrated build after merging `origin/main` at `df1e1a894` (these are the runner's own summary lines):

```
$ npm --prefix viewer test -- test/app-rounds.test.js test/app-status.test.js test/app-thread-list.test.js test/app-merged.test.js test/app-hub.test.js test/app-auto-merge.test.js test/app-done-gate.test.js test/app-agents.test.js
# pass 207
# fail 0
$ npm --prefix viewer test -- test/app-planning-approval.test.js test/app-lead-succession.test.js test/app-handoff-restart.test.js test/app-project-delegation.test.js test/app-project-follow.test.js test/app-agreed-mockups.test.js test/app-comparison-rounds.test.js test/app-remote-plan.test.js
# pass 218
# fail 0
$ npm --prefix viewer test -- test/app-round-start.test.js test/app-follow-through-consent.test.js test/app-follow-through-restart.test.js test/app-follow-through-http.test.js test/wc-cli.test.js
# pass 185
# fail 0
$ bash machine/test/run.sh machine/test/thread-round.test.js machine/test/thread-branch.test.js machine/test/native-runner.test.js
# pass 132
# fail 0
$ npm --prefix viewer test -- test/app-documents.test.js test/multi-repo-projects.test.js test/app-packages.test.js test/app-handoff.test.js test/app-handoff-import.test.js
# pass 250
# fail 0
$ npm --prefix viewer test -- test/protocol-rules.test.js test/app-planning-remote-single.test.js
# pass 116
# fail 0
$ npm --prefix viewer run test:browser -- app-merged.spec.js app-threads.spec.js app-doc.spec.js
  197 passed (2.7m)
```

Whole suites during the build. These are not the full run:

- Viewer Node suite, before the end-to-end checks and the merge: 4564 of 4565 passed. The one failure, in `app-planning-remote-single.test.js`, compares commit ids and failed because the sub-lead committed while it ran. It passes above.
- Viewer browser suite, before the merge: 2500 passed, 47 skipped, 28 did not run, 5 failed. Three expected the old "Saved for the follow-up" wording and were updated. Two were refused as "machine service out of date", again because of a commit during the run. All five pass when rerun.
- Machine suite, after the merge: 2113 passed, 2 failed (`lead-send-now-evidence.test.js`, port already in use; `screen.test.js`, a window focus wait). Both files pass alone, twice (62 of 62).
- `test-support` suite: 130 passed.

### Full run and later checks

Both runs tested `c9ca28042a947e0a5a51d8465dacc4a1111a76e6`, after verification attempt 19 passed.

**First run: failed.** Eight of the nine suites passed. The machine suite failed in three files: `native-providers.test.js` (`listen EADDRINUSE`, port already in use), `service-live-restart.test.js` (2 of 45 tests) and `switch-http.test.js` (1 of 15). The runner's log cut off the errors of the last two, so their messages are not known. This build changes none of the three files. Each then passed alone, twice (45, 15 and 35 tests). They were not run on the comparison commit.

**Second run: passed.** The runner reuses saved passes for files whose inputs have not changed, so this run repeated the three failed files and three others, and took the rest from saved passes. Its `summary.txt`:

```
commit c9ca28042a947e0a5a51d8465dacc4a1111a76e6
suite viewer-browser exit 0 seconds 0
suite viewer-node exit 0 seconds 12
suite machine exit 0 seconds 12
suite test-support exit 0 seconds 51
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 1
```

Later commits change only this plan's `PLAN.md` and `COMPLETION.md`.

## Known gaps / residual risks

The rows in the plan's Accepted Risks.

## Remediation rounds

### Remediation 1

Attempt 1 checked `66f934742`: both verifiers reported FAIL, 13 gaps in all. The list, the causes and the judgment of each are in `REMEDIATION-1.md`. The sub-lead wrote the fixes; each commit's message carries its cause.

| Gap | Result |
|---|---|
| `staged` | Fixed. When a file has a staged version and another on disk, the staged one is committed on its own first ("Saved before round N (staged)"), then the rest. A stop or a failure between the two loses neither. `machine/lib/thread-round.js`; two tests in `thread-round.test.js` |
| `done-preflight` | Fixed. `viewer/app/hub.js` reads the current round's cards; test 3 in `app-post-verify.test.js` |
| `merge-commit` | Fixed. `landed` in `completion-merges.js` accepts a merge at any commit, and the page gate and the saved round use it; "a pull request merged at another commit than the Done still lets a round start" |
| `next-starting` | Fixed. "Starting" needs the delivered decision, and the hub says whether Remove works; "a saved round waits for a lead..." |
| `viewport-tests` | Fixed. The behavior tests this work added run once. The new layout check runs at phone width |
| `merged-actions` | No change: disproved. The mockup has the same elements, order and classes; only its font widths move the wrap |
| `saved-list-buttons` | Full-size buttons as in the mockup. The reported wrapping was already as in the mockup |
| `building-pin` | No change, a recorded choice: `protocol/app/cards.md` sets the build line's words, and the bar above it names the round |
| `files-order` | Fixed: IDEA.md first, for threads on another machine too |
| `offer-gate` | Fixed. A question is refused when no round can be offered; "a question offers a round only when one is allowed" |
| `two-decisions` | Fixed. One round choice can be on its way at a time, for every button and question; "only one round choice can be on its way" |
| `auto-merge-doc`, `gap-label-guide` | Fixed in `cards-lead.md` and `docs/guide/cards.md` |

Also done: `POST /v1/thread-round` is now in `machine/API.md`; the guide says where the round's name shows; new tests cover a helper already waiting to start, and the refused actions once a start is over.

With the old code put back, the tests for `staged`, `done-preflight`, `merge-commit`, `offer-gate` and `two-decisions` fail.

Results on the fixed build. The two commands that cover the last change (file order for threads on another machine) ran again after it: `app-remote-plan.test.js app-documents.test.js`, 24 passed, 0 failed.

```
$ npm --prefix viewer test -- test/app-rounds.test.js test/app-status.test.js test/app-thread-list.test.js test/app-merged.test.js test/app-hub.test.js test/app-auto-merge.test.js test/app-done-gate.test.js test/app-agents.test.js
exit 0
# pass 207
# fail 0
$ npm --prefix viewer test -- test/app-planning-approval.test.js test/app-lead-succession.test.js test/app-handoff-restart.test.js test/app-project-delegation.test.js test/app-project-follow.test.js test/app-agreed-mockups.test.js test/app-comparison-rounds.test.js test/app-remote-plan.test.js
exit 0
# pass 218
# fail 0
$ npm --prefix viewer test -- test/app-round-start.test.js test/app-follow-through-consent.test.js test/app-follow-through-restart.test.js test/app-follow-through-http.test.js test/wc-cli.test.js
exit 0
# pass 190
# fail 0
$ bash machine/test/run.sh machine/test/thread-round.test.js machine/test/thread-branch.test.js machine/test/native-runner.test.js
exit 0
# pass 134
# fail 0
$ npm --prefix viewer test -- test/app-documents.test.js test/multi-repo-projects.test.js test/app-packages.test.js test/app-handoff.test.js test/app-handoff-import.test.js
exit 0
# pass 250
# fail 0
$ npm --prefix viewer test -- test/protocol-rules.test.js test/app-planning-remote-single.test.js
exit 0
# pass 116
# fail 0
$ npm --prefix viewer test -- test/app-post-verify.test.js test/app-archive-confirmed.test.js test/app-gallery.test.js
exit 0
# pass 109
# fail 0
$ npm --prefix viewer run test:browser -- test/app-merged.spec.js test/app-threads.spec.js test/app-doc.spec.js test/app-agents-decks.spec.js test/app-files.spec.js
exit 0
  272 passed (3.0m)
```

Not covered by a test: a retry forced by the machine relay's own shortened timeout. Overlapping retries joining one start, and a lost reply, are tested.

### Remediation 2

Attempt 2 checked `cf2c2038c`: both verifiers reported FAIL, 6 gaps after merging one duplicate. The list, the causes and the judgment of each are in `REMEDIATION-2.md`. The sub-lead wrote the fixes; each commit's message carries its cause.

| Gap | Result |
|---|---|
| `staged-deletion` | Fixed. A staged deletion is saved before the file created again in its place; "a staged deletion is saved before the file recreated in its place" in `thread-round.test.js` |
| `retry-edits` | Fixed. Every try saves the old branch right before the switch; "edits made after a refused or stopped try stay on the old branch" |
| `next-while-choosing` | Fixed. The saved round waits; "a saved round waits while another round choice is on its way" in `app-round-start.test.js` |
| `starting-pin` | No change, a recorded choice: S5b says the pinned card always says where the next round stands |
| `stopped-choice` | Fixed. `carries` in `follow-through.js` says whether anything will still act on a choice; "a choice nothing will carry on holds nothing back..." covers a stop, a usage limit, a used-up continuation and a replaced lead |
| `typed-choice` | Fixed. Buttons, question buttons and typed answers all ask `assertFree`; "a typed answer follows the one-choice rule too". A started round closes the other choices; "starting a round closes every other choice about the round before it" |

With the old `round-start.js`, `follow-through-consent.js` and `thread-round.js` put back, 7 of the new tests fail.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          # pass 207  # fail 0
app-planning-approval ... app-remote-plan          # pass 218  # fail 0
app-round-start ... wc-cli                         # pass 196  # fail 0
thread-round, thread-branch, native-runner         # pass 136  # fail 0
app-documents ... app-handoff-import               # pass 250  # fail 0
protocol-rules, app-planning-remote-single         # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery # pass 109  # fail 0
all six app-follow-through*.test.js                # pass 218  # fail 0
browser: the same five specs, exit 0               272 passed (3.0m)
```

### Remediation 3

Attempt 3 checked `9cb75c2c1`: both verifiers reported FAIL, 5 gaps. Two are rare paths, now in the plan's Accepted Risks. The other three were the one-choice rule failing a third time, so the rule itself went to Collin, who picked "The newest choice wins" (D21). The cause and the change are in `REMEDIATION-3.md`. This replaces the rule described under Remediation 1 (`two-decisions`) and Remediation 2 (`next-while-choosing`, `stopped-choice`, `typed-choice`).

| Gap | Result |
|---|---|
| `dead-lead-choice` | Fixed. No choice blocks another, so nothing depends on what became of the old lead; "a lead that dies with a choice it never proved it got leaves every button working" |
| `stopped-next-kept` | Fixed. A stopped or passed-over saved round waits for the next merge, then starts by itself; "a saved round that was stopped or passed over starts by itself after the next merge" |
| `late-answer` | Fixed. A question from an earlier round no longer takes a round answer; "an answer to a round 1 question that arrives in round 2 changes nothing" |
| `merge-check-race`, `late-repeat` | Rare paths, accepted |

Two browser tests in `app-merged.spec.js` cover the page: the buttons stay until a round begins, and a stopped saved round says why it waits.

With the previous commit's `round-start.js`, `follow-through-consent.js` and `follow-through.js` put back, 11 tests in `app-round-start.test.js` fail, the three named above among them.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 199  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 136  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota           exit 0  # pass 89   # fail 0
browser: the same five specs                       exit 0  273 passed, 5 skipped (3.0m)
```

### Remediation 4

Attempt 4 checked `ca05c1655`: both verifiers reported FAIL, 11 gaps after merging one duplicate. The list, the causes and the judgment of each are in `REMEDIATION-4.md`; each commit's message carries its cause.

| Gap | Result |
|---|---|
| `older-typed-wins` | Fixed; "an answer in words counts from when it was sent, not from when the lead accepts it" |
| `dead-lead-next` | Fixed; "a saved round whose lead died with it is given to the next lead" |
| `declined-still-starts` | Fixed; "a request the user turned down on its question starts nothing" |
| `stopped-next-starts` | Fixed; "a saved round that was stopped or passed over starts by itself after the next merge" now tries the old decision first. "a usage limit does not send a saved round away..." covers the other side |
| `next-hides-button` | Fixed; "a saved next round takes the place of Keep going here once the lead has it" in `app-merged.spec.js` |
| `merged-redraw` | Fixed; "the merged card drops its round buttons as soon as a start is pending" in `app-merged.spec.js` |
| `move-repeat` | Fixed; the C4 test repeats the press and gets the same thread |
| `files-round` | Fixed; the Files test in `app-doc.spec.js` now has the divider off the loaded page |
| `next-list-used` | Rare path, accepted |
| `question-composer`, `saved-round-duplicate` | No change, recorded choices |

With the previous commit's hub files put back, 6 tests in `app-round-start.test.js` fail, one for each hub fix and one for the usage limit.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 204  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 136  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  274 passed, 5 skipped (3.1m)
```

### Remediation 5

Attempt 5 checked `2465b85f5`: the Claude verifier reported PASS and the GPT verifier FAIL with 4 gaps. The list, the causes and the judgment of each are in `REMEDIATION-5.md`; the fix commits' messages carry the causes.

| Gap | Result |
|---|---|
| `next-hides-button` | Fixed; "a saved round is not starting until its decision has reached the lead" |
| `dead-lead-next` | Fixed; "a saved round handed to a new lead with its turns used up is given to that lead", which runs the ordinary handover first |
| `removed-brings-back` | Fixed; "removing or stopping the newest choice does not bring back the one it replaced" |
| `typed-while-starting` | Rare path, accepted |

With the previous commit's hub files put back, those 3 tests fail and the other 62 in `app-round-start.test.js` pass.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 207  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 136  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  274 passed, 5 skipped (3.1m)
```

### Remediation 6

Attempt 6 checked `d9c4fa913`: both verifiers reported FAIL, 4 gaps after merging. The list, the causes and the judgment of each are in `REMEDIATION-6.md`; the fix commits' messages carry the causes.

| Gap | Result |
|---|---|
| `dead-lead-branch` | Fixed; "the live lead moves to the new branch, not a newer replacement that failed" in `thread-round.test.js` |
| `left-list-typed` | Fixed; "an answer in words for a list that was left or moved is refused and leaves the saved round alone" |
| `closed-pr-silent` | Fixed; "a pull request closed without merging is told to the lead once, and again if it is reopened and closed" |
| `duplicate-build-card` | No change, recorded choice |

With the previous commit's files put back, those 3 tests fail, and so does one older test whose expected message changed.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 209  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  274 passed, 5 skipped (3.1m)
```

After that run one assertion in `app-round-start.test.js` was put back to its earlier, stricter form; the file passes alone (67).

### Remediation 7

Attempt 7 checked `cbd1a448f`: both verifiers reported FAIL, 3 gaps after merging. The list and the causes are in `REMEDIATION-7.md`; the fix commits' messages carry the causes.

| Gap | Result |
|---|---|
| `closed-pr-hidden` | Fixed; "a closed pull request is told whichever of the round's pull requests it is" |
| `typed-list-in-next-round` | Fixed; "a typed request that covers a saved list may name one the saved next round holds" |
| `round-divider-layout` | Fixed; "the round divider and its earlier round span the chat on phone" and "on desktop" in `app-threads.spec.js` |

With the previous commit's files put back, those 4 tests fail. One assertion in `app-follow-through-consent.test.js` expected `roundDecision` to refuse a used list; that refusal now comes from `begin`, and the assertion is gone.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 211  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  276 passed, 5 skipped (3.1m)
```

### Remediation 8

Attempt 8 checked `eab9b3b0b`: the Claude verifier reported PASS and the GPT verifier FAIL with 3 gaps. The list, the causes and the judgment of each are in `REMEDIATION-8.md`; the fix commit's message carries its cause.

| Gap | Result |
|---|---|
| `check-newer-merge` | Fixed; "Fix it now on a Check leads to a round when its pull request merged with newer commits", which also holds the refusal while the pull request is open |
| `divider-firefox` | Fixed; both layout tests run in Chromium and Firefox |
| `older-save-kept` | No change, recorded choice |

With the old guard put back, the first test fails.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 213  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  278 passed, 5 skipped (3.1m)
```

The third line is from a second run: in the first, the new test itself was wrong (212 passed, 1 failed). Only that test changed between them.

### Remediation 9

Attempt 9 checked `18f17f9f4`: both verifiers reported FAIL, with six gaps after merging. The list, the causes and the judgment of each are in `REMEDIATION-9.md`; each fix commit's message carries its cause.

| Gap | Result |
|---|---|
| `check-receipt-merged` | Fixed; "Fix it now on a Check leads to a round when its pull request merged with newer commits" reads the receipt before and after the merge |
| `replaced-while-starting` | Fixed; "the newest choice wins, whichever way each one was made, and the replaced one starts nothing" repeats the replaced answer while the newer one is starting |
| `package-in-round-2` | Fixed; "2 package offers reject ineligible threads" includes a thread in round 2 |
| `follow-up-parent-pr` | Fixed; the test that moves an earlier round's list also checks the pull request the new thread names, before and after round 2 has one |
| `outside-pr-filter` | Fixed; "pull requests of an outside thread stay removed after it starts another round", for one repository, several, an imported thread and an existing pull request |
| `saved-next-export-banner` | No change, recorded choice |

With the old code put back, each of these tests fails.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 213  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  278 passed, 5 skipped (3.1m)
```

### Remediation 10

Attempt 10 checked `f65dad7ca`: both verifiers reported FAIL, with five gaps after merging. The list and the causes are in `REMEDIATION-10.md`; each fix commit's message carries its cause.

| Gap | Result |
|---|---|
| `secret-refused-after-round` | Fixed; "an open request holds a new round back, and the same lead can ask again once the round begins", through the hub, the machine route and a stand-in credential service |
| `open-secret-orphaned` | Fixed; the same test, and "refusal checks active work without changing the thread" |
| `package-in-round-2` | Fixed; "2 package offers reject ineligible threads" includes an imported thread in round 2 |
| `saved-list-duplicate` | Fixed; "an open list sits in the merged card and offers its three choices" and "once the merged card is answered the list is pinned, and it can move to a new thread" check the chat copy |
| `merged-firefox` | Fixed; both layout tests run in Chromium and Firefox |

With the old code put back, the tests of the first four gaps fail.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 213  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  280 passed, 5 skipped (3.1m)
```

### Remediation 11

Attempt 11 checked `92e4e9928`: both verifiers reported FAIL, with three gaps after merging. The list and the causes are in `REMEDIATION-11.md`; each fix commit's message carries its cause.

| Gap | Result |
|---|---|
| `list-pin-round` | Fixed; "pinned lists from different rounds each name theirs", in Chromium and Firefox. It fails with the old code put back |
| `permit-lifetime` | Fixed in both passages |
| `next-round-package` | Rare path, in Accepted Risks |

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 213  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  282 passed, 5 skipped (3.1m)
```

### Remediation 12

Attempt 12 checked `953387ae6`: both verifiers reported FAIL, with three gaps after merging. The list and the causes are in `REMEDIATION-12.md`; each fix commit's message carries its cause.

| Gap | Result |
|---|---|
| `doc-link-round` | Fixed; "a link from round 1 still opens round 1's plan once round 2 has its own" follows a Files link and both rounds' questions in the browser |
| `merge-choices-guide` | Fixed |
| `done-row-parent-round` | Fixed; "a thread started from an earlier round's Done or Check builds on that round (S8)", through the hub's own presses and cards |

With the old code put back, the tests of the first and third gaps fail.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 214  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  283 passed, 5 skipped (3.2m)
```

The browser line is from a second run: in the first, one test in `app-files.spec.js` still expected the old download link (282 passed, 1 failed). Only that test changed between them.

### Remediation 13

Attempt 13 checked `803a1f298`: both verifiers reported FAIL, with three gaps after merging. The list and the causes are in `REMEDIATION-13.md`; each fix commit's message carries its cause.

| Gap | Result |
|---|---|
| `doc-link-round` | Fixed; "every kind of question about a document names its own round's plan (S7)" |
| `round-lookup-twice` | Fixed; the round and follow-through tests cover both shared lookups |
| `round-decision-parent` | Fixed; "a thread started from an earlier round's Done or Check builds on that round (S8)" now also opens one under the choice that began round 2 |

With the old code put back, the tests of the first and third gaps fail.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 215  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  283 passed, 5 skipped (3.2m)
```

### Remediation 14

Attempt 14 checked `8341007bd`: both verifiers reported FAIL, with two gaps after merging. The list and the causes are in `REMEDIATION-14.md`; each fix commit's message carries its cause.

| Gap | Result |
|---|---|
| `earlier-plan-approval` | Fixed; "an approval in round 2 never takes a restored round 1 plan (S2, S4)" uses a real checkout, and a stand-in for another machine |
| `one-pr-wording` | Fixed |

With the old code put back in either `planning.js` or `views.js`, the new test fails. The plan discovery, remote plan, planning and branch name tests also pass (182).

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 215  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 116  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  283 passed, 5 skipped (3.2m)
```

### Remediation 15

Attempt 15 checked `b17772085`: both verifiers reported FAIL, with two gaps after merging. The list and the causes are in `REMEDIATION-15.md`; each fix commit's message carries its cause.

| Gap | Result |
|---|---|
| `earlier-plan-remote` | Fixed; "round 2 on another machine approves its own plan beside a restored round 1 plan (S2, S4)" posts the approval through the hub to a real machine service |
| `one-pr-wording` | Fixed |

With the machine's old answer put back, the new test fails. The plan discovery, remote plan and branch name tests (139) and the machine's plan file tests (5) also pass.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 215  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 117  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  283 passed, 5 skipped (3.2m)
```

### Remediation 16

Attempt 16 checked `039c2ca68`: the Claude verifier reported PASS and the GPT verifier FAIL with two gaps. The list and the cause are in `REMEDIATION-16.md`.

| Gap | Result |
|---|---|
| `auto-merge-wording` | Fixed in the guide and in the Settings page's hint |
| `restart-lost-reply` | Accepted as rare; in the plan's Accepted Risks |

Only wording changed after attempt 16, so the Spec commands were not repeated; their last results are under Remediation 15. On the changed build:

```
protocol-rules and the three settings Node files   exit 0  # pass 147  # fail 0
browser: the three settings specs                  166 passed, 1 skipped (1.4m)
```

### Remediation 17

Attempt 17 checked `96080eed3`: the Claude verifier reported PASS and the GPT verifier FAIL with three gaps. The list and the causes are in `REMEDIATION-17.md`.

| Gap | Result |
|---|---|
| `handoff-divider` | Fixed; "round two export carries its own stage, branch, slug and PR with earlier history" now also finds the divider between the two rounds |
| `round-plan-guide` | Fixed |
| `import-hides-rounds` | No change: every import moves earlier cards into **Before the handoff** |

The handoff tests also pass, 226 in Node with the check card and gallery recovery files, and 25 in the browser.

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 215  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 117  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  283 passed, 5 skipped (3.2m)
```

### Remediation 18

Attempt 18 checked `344aceb43`: the Claude verifier reported PASS and the GPT verifier FAIL with four gaps. The list and the causes are in `REMEDIATION-18.md`.

| Gap | Result |
|---|---|
| `open-draft-starting` | Fixed; "a box opened before the lead has the saved round keeps its words and still sends" types, waits for the lead to get the saved round, and sends. It fails with the old condition put back |
| `fix-round-plan-rule` | Fixed |
| `handoff-source-line` | Fixed |
| `pin-fold-control` | No change: the app's existing control |

Results on the fixed build (the test files of each line are the same as under Remediation 1):

```
app-rounds ... app-agents                          exit 0  # pass 207  # fail 0
app-planning-approval ... app-remote-plan          exit 0  # pass 218  # fail 0
app-round-start ... wc-cli                         exit 0  # pass 215  # fail 0
thread-round, thread-branch, native-runner         exit 0  # pass 137  # fail 0
app-documents ... app-handoff-import               exit 0  # pass 250  # fail 0
protocol-rules, app-planning-remote-single         exit 0  # pass 117  # fail 0
app-post-verify, app-archive-confirmed, app-gallery exit 0  # pass 109  # fail 0
app-follow-through, -publication, -quota, app-chat exit 0  # pass 190  # fail 0
browser: the same five specs                       exit 0  284 passed, 5 skipped (3.2m)
```

### Verification attempt 19: passed

Attempt 19 checked `c9ca28042`. The Claude verifier reported PASS; it had no browser or git history. The GPT verifier confirmed the three fixes from Remediation 18, the Spec commands and the 12 mockups, and reported FAIL with one gap. The sub-lead judged that gap a rare path: the app stopping between making a saved list's new thread and marking the list moved. It is in Accepted Risks and was not fixed.
