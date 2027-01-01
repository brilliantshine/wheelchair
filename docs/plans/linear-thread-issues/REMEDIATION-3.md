# Remediation 3

Verification attempt 3 checked `ff7ad567bb9b8739323882aa6186915978c3b36c`. The Claude verifier reported three gaps and the GPT verifier eight. Every gap in REMEDIATION-1 and REMEDIATION-2 is closed as it was reported. Gap 1 below is the same kind of fault as attempt 1's gap 3 and attempt 2's gap 1, so it went to the lead before any third fix.

## The gap that survived two fix attempts

1. GAP: Spec §6, key moments. A key-moment comment reaches Linear when it is not true.
   - Claude: "A 'The pull request is ready for review.' comment is posted when the work is not ready, including for a pull request that is already merged or a thread that is already archived. — `viewer/app/linear-updates/index.js:371-382`". Seen without an outage when an issue is linked after work resumed (done then a fix started; merged then reopened), and after an outage or the switch being off (done then archived, done then retracted, done then a fix, merged then reopened).
   - GPT: "An unsent merge comment survives reopening while signed out. On reconnect, fake Linear received 'The pull request was merged' alongside the current **Building** status. When a second PR merged before reconnect, the unsent row instead became 'The pull request is ready for review' for the already-merged PR. The pass marks `told.merged` at reservation and only discards obsolete Blocked moments. — `index.js:368`"

## Gaps to fix

2. GAP: Spec §5 — Unlinking can leave the issue eligible for updates. When round two starts with the switch off, the displayed link can still belong to round one. Unlink uses the current round number, so round one keeps its issue and receives **Merged**, a merge comment, and Done when the switch is turned back on. — `viewer/app/linear-board/actions.js:64` (GPT)
3. GAP: Spec §6 and T9 — A missed early pass can leave a terminal issue permanently stale until another event forces a visit. An `issue` card saved a corrected summary for a merged run; after one plan-status read failure, three periodic passes skipped the run because the old comment still began with **Merged**. — `viewer/app/linear-updates/index.js:125`, `index.js:132` (GPT)
4. GAP: owner — Spec §§3 and 6 assign step selection from the saved thread and plan status to `steps.js`. `index.js` still selects the stage resolver, handles frozen rounds, and derives the package step inputs. — `viewer/app/linear-updates/index.js:19`, `steps.js:3` (GPT)
5. GAP: Spec §9 and T9 — The guide's "What changes reach Linear?" answer says linking sends nothing. The linking answer describes the status comment an in-scope linked thread can begin posting. — `docs/guide/linear.md:85`, `:67` (GPT)
6. GAP: repo law CONTRIBUTING.md:123 — The new browser test asserts horizontal overflow at Playwright's desktop viewport. The repo requires this assertion at phone width. — `viewer/test/project-linear.spec.js:724` (GPT)

## Rare paths

- Turning the switch off while an earlier edit to the same issue is still sending, with a merge in between, can still move the issue to Done (GPT, Spec §4). It needs a slow or unreachable Linear, a merge and the switch turned off together.
- A ready comment can be lost after a sign-out, a pull request, and a blocker raised and cleared, all before signing in (Claude, marked rare).
- An old blocked comment can go out when the switch comes back on, after a sign-out, a blocker, the switch off and a merge (Claude, marked rare). The new Spec 6 rule closes this one, because the step is then Merged. It does not cover a blocker the lead clears while the switch is off: the card stores nothing then, so the thread still counts as blocked until the lead sends the card again. That is in Accepted Risks.

## Not a gap

- **`bash machine/test/run.sh` exited 1, one failure in each run, in different tests.**
  - "an unconfirmed first message never sends what someone typed while it was pending": the Claude verifier measured 11 of 48 failures on the comparison commit and 10 of 48 here, same error.
  - "the shared refresh deadline kills a stalled git fetch and launch completes" (`ENOENT` on `git-pid`): a race in the test, already on main. The test limits the refresh to 0.4 s and expects its fake git to have written its process id by then. When the machine is slow the limit ends it first. Proof: on the comparison commit, a 0.5 s pause before the fake git writes its id gives the same error every time. It did not fail in 144 loaded runs of either commit without the pause. This branch changes neither the test nor the code it covers.
