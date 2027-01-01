# Remediation 1

Verification attempt 1 checked `1d0c5928f0d411f34da546ad219a31bc6da7242f`. The GPT verifier reported FAIL with the seven gaps below; the Gemini verifier reported PASS with none. I checked each gap against the code: 1 to 6 are real, and 7 is about a commit message.

## Gaps, as reported

1. GAP: Spec §5 — Unlinking before the first updates pass leaves the run eligible for automatic creation. The next `issue` card returned `saved` and fake Linear received a new `CreateIssue` request. `unlink` only sets the mark when a run record already exists. — `viewer/app/linear-board/actions.js:65`
2. GAP: Spec §6 — A handed-off thread still posted a Blocked comment after reconnect. The comment had never entered the write queue before the handoff. The pass hands over saved rows before checking the thread's scope. — `viewer/app/linear-updates/index.js:109`, `viewer/app/linear-updates/outbox.js:26`
3. GAP: Spec §6 — If a blocker is raised and cleared while signed out, Linear briefly shows a stale Blocked status on reconnect. Fake Linear received two edits, first **Blocked** and then **Building**, even though **Building** was already current and the **Blocked** edit had never entered the queue. — `viewer/app/linear-updates/index.js:226`
4. GAP: Spec §§6–7 — Work that merges and reopens while signed out can leave its Linear issue in Done. After reconnect, fake Linear showed a **Building** comment on an issue the queued finish had just moved to Done. The reopen path only handles a finish that the run has already recorded. — `viewer/app/linear-updates/index.js:292`
5. GAP: Spec §6 — Ordinary threads use the package-member stage resolver. With a completed post-verification on a newer head, the ordinary thread resolver returned `done` and Linear reported **Building**. The spec maps `done` to **Pull request ready**. — `viewer/app/linear-updates/index.js:35`
6. GAP: shortcut 1 — Linear updates duplicate the package closing-card selection rule to read `abandoned`. The rule already lives in `packages.hasClosing`. — `viewer/app/linear-updates/index.js:27`, `viewer/app/packages.js:20`
7. GAP: cause — The archived-thread fixture fix omitted the required `Cause:` section from commit `369aa2a41`. The cause is recorded in the task report. — `docs/plans/linear-thread-issues/reports/T13.md:81`

## Tasks

Gaps 1 to 6 touch the same files, so one worker (T14) fixes them in order, one commit each. Gap 7 is settled by the commit that adds this file, whose message records the missing cause; merged history is not rewritten.

1. **Unlink sticks at any time.** When an in-scope thread has no run record yet, `unlink` creates it and marks it `unlinked` in the same store change. A saved idea not yet opened has no run and gets no mark.
2. **A handed-off thread sends nothing that has not entered the write queue.** Rows owned by a run or part whose thread is handed off are dropped before they are handed over.
3. **An unsent status that is no longer true is dropped.** When the wanted body equals the last one sent, a status row not yet handed over is removed. A row already handed over still goes out, then is corrected.
4. **A reopened run undoes a queued finish.** A finish that is only waiting is removed when its run is no longer merged or finished. One already being sent is recorded on the run when it settles, so the existing reopen step moves the issue back.
5. **Ordinary threads use the ordinary stage.** `memberStage` is for package members only; every other thread uses the `key` from `resolveThreadStatus`.
6. **One closing-card rule.** `packages.js` owns and exports the function that finds the closing card; `hasClosing` and `linear-updates/index.js` both use it.
