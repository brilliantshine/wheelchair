---
slug: thread-rounds
date: 2026-12-25
implemented-by: standard workers (gpt-6.1-terra) and the sub-lead (claude)
verified-by: []
---

# Completion Report — Keep going in the same thread after its work is done

All rows are from this run; the plan had no pre-existing work. Paths are relative to the repository root.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 state and boundary | this run | `viewer/app/rounds.js:3-98` | `viewer/test/app-rounds.test.js` |
| S2 Done, merged, status, lists, agents | this run | `viewer/app/cards.js:138`, `viewer/app/completion-merges.js:15-25`, `viewer/app/status.js:10-75`, `viewer/app/views.js:56-60` | S1, S2, S8 command |
| S2 approvals, planning, succession, delegation, follow | this run | `viewer/app/planning.js:35-200`, `viewer/app/succession.js:150-382`, `viewer/app/project-delegation.js:93` | S2 approvals command |
| S2 Handoff | this run | `viewer/app/handoff.js:314-374` | S7, S9 command |
| S2 Check from a finished round | this run | `viewer/app/follow-through-consent.js`, `viewer/app/chat.js` | `app-follow-through-consent.test.js`, `app-round-start.test.js` |
| S2 Auto-merge | this run | `viewer/app/auto-merge.js:11-41` | `app-auto-merge.test.js` |
| S2 Mockups and comparisons | this run | `viewer/app/gallery.js:85,165`, `viewer/app/gallery-approval.js:46,129` | `app-gallery.test.js`, `app-comparison-*.test.js`, `app-round-start.test.js` (a round 1 mockup question in round 2) |
| S3 allowed and refused | this run | `viewer/app/round-start.js:19-110` | `app-round-start.test.js` |
| S3 order, finishing save, outcomes, replay | this run | `viewer/app/round-start.js:91-240`, `viewer/app/routes.js:1177`, `viewer/app/wc.js:424` | `app-round-start.test.js`, C1 |
| S3 fences while pending | this run | `viewer/app/sessions.js:1042`, `viewer/app/threads.js:801,1174,1199`, `viewer/app/cards.js:311`, `viewer/app/handoff.js:362`, `viewer/app/archive-confirmed.js:348`, `machine/service.js:2322,2446,7315,7334` | `app-round-start.test.js`, `app-archive-confirmed.test.js`, `machine/test/char-service-branches.test.js` |
| S3 machine move, journal, recovery | this run | `machine/lib/thread-round.js`, `machine/service.js:8426`, `machine/lib/thread-branch.js` | `machine/test/thread-round.test.js`, `machine/test/thread-branch.test.js` |
| S4 plan assignment and running leads | this run | `machine/lib/native/documents.js:88-104`, `machine/lib/native/tools.js:178,296`, `machine/lib/native/lead.js:486`, `viewer/app/round-start.js:57-62` | `machine/test/native-runner.test.js`, C2 |
| S5 consent action and scope | this run | `viewer/app/follow-through-consent.js:87,495` | `app-follow-through-consent.test.js` |
| S5 Keep going here | this run | `viewer/app/round-start.js:324-341`, `viewer/pages/thread.js:5771` | `app-round-start.test.js`, `app-merged.spec.js` |
| S5b saved next round | this run | `viewer/app/round-start.js:348-439`, `viewer/app/hub.js:200`, `viewer/pages/thread.js:5417` | `app-round-start.test.js`, `app-merged.spec.js`, C3 |
| S5c saved list | this run | `viewer/app/cards.js:814`, `viewer/app/round-start.js:243-320`, `viewer/pages/thread.js:6328` | `app-round-start.test.js`, `app-merged.spec.js`, C4 |
| Archive wording | this run | `viewer/app/archive-confirmed.js:118` | `app-archive-confirmed.test.js` |
| S6 recommendation | this run | `protocol/app/lead.md:70-104` | `protocol-rules.test.js` |
| S7 divider, header, lists, pins, Files | this run | `viewer/pages/thread.js:1772,2216,2273,5393`, `viewer/pages/threads.js:133`, `viewer/pages/projects.js:352`, `viewer/pages/doc.js:13-91`, `viewer/app/documents.js:61-160`, `viewer/app/chat.js:730` | `app-threads.spec.js`, `app-doc.spec.js`, `app-documents.test.js` |
| S8 follow-ups by round | this run | `viewer/app/threads.js:200,1631` | `app-round-start.test.js` (C4), `app-merged.test.js` |
| S9 special threads | this run | `viewer/app/round-start.js:12-17`, `viewer/app/handoff.js:362-368`, `machine/lib/thread-round.js` (every member together) | `app-round-start.test.js`, `thread-round.test.js`, `app-handoff.test.js` |
| S10 rules and guide | this run | `protocol/app/lead.md:70-104`, `protocol/app/cards.md:287-289`, `protocol/app/cards-lead.md:55-62,291-301`, `docs/guide/threads.md:276-280` | `protocol-rules.test.js`; every guide citation remapped by script and checked to be inside its file |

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

Not run yet. It runs after the verifiers pass.

## Known gaps / residual risks

The two rows in the plan's Accepted Risks.

## Remediation rounds

None.
