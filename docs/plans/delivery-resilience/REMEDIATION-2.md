# Verification 2 remediation

Checked commit `f540d559c9a6f5693c0aa74c9171b09e0c1d4fda`. Comparison commit `90c8beafbaec339d408874c2dde23b67ce53844a`. Claude Opus 5.5 reported FAIL under receipt `f245530a-eec4-40cb-9275-e6570ae83b0c`. GPT-6.2 Sol produced FAIL twice in its session. The lead confirmed that a Codex startup binding check blocked the GPT report intake. Round `26923c2d-544f-42f9-8845-144e831d15b0` has one admitted report and remains uncheckpointed. The lead authorized a fresh Full round in message `8dec8159-9031-43ed-a0ce-984f446fe346`. Both verifiers’ evidence is preserved. The four GPT findings below come from its compact terminal report.

## Findings

### Claude Opus 5.5

GAP: Focused validation, Spec command 1 (`bash machine/test/run.sh machine/test/service.test.js … comparison-runtime.test.js`) — The command exited 1 with `# tests 279 # pass 278 # fail 1`. COMPLETION.md says 279/279. The failing test is `not ok 197 - retire while starting and delayed launch after retirement` at `machine/test/service.test.js:3271`: expected `'starting'`, got `'retired'`. It is intermittent. Counting the Spec run, it failed 2 of 34 runs on this branch and 0 of 28 runs at 90c8beafb, with the same error both times on the branch (logs `retire-br-1.log`, `spec1.log`). The test and the retire/start code it exercises (`machine/service.js:1923-1956`, `:3960-3985`) are not changed in the diff from 90c8beafb, so it may be an existing race that shows up under load rather than a regression. Because a Spec command failed, I am reporting it rather than calling it rare.

GAP: Picker-selected viewer files, `viewer/test/project-lead.test.js` — `machine session polling resolves a waiter after the submitted lead dies` (`viewer/test/project-lead.test.js:1559`) fails with `status: 'timed_out'` where `'unavailable'` is expected. It failed once in the picker run and 2 of 3 isolated runs on this branch, and passed 3 of 3 at 90c8beafb. A probe on a scratch copy of HEAD called `pollDead` again after the first poll and got `{"status":"unavailable"}` within 41–77 ms, 5 of 5 times. So the product still resolves the waiter on the next roster poll. The test calls `pollDead` once, before the now-asynchronous submit settles. This is the same kind of fixture wait that R6 fixed in nearby tests, but this test was missed.

GAP: Picker-selected machine files, `machine/test/commands.test.js` — `timeout before cancel wins and rejects cancellation` (`machine/test/commands.test.js:335`) failed once in the picker's machine run with `TypeError: Cannot read properties of undefined (reading 'snapshot')`. It then passed 13 of 13 isolated runs on this branch and 13 of 13 at 90c8beafb. Neither the test nor `machine/commands.js` changed on the branch. It looks like a flake under load, but under the comparison rule it does not count as already on main.

### GPT-6.2 Sol session transcript

GAP: Spec 2 / R1, initialized lead recovery — A retired launch’s completion can end the current launch’s initial turn if it arrives before roster recovery. The genuine completion then receives an acknowledgment without recording the startup proof, and the first user message stays queued. The real machine/hub control delivered the message when the retired completion was omitted. Intake fence · Failing probe · Passing control

GAP: Spec 4 / R2, launch admission deadline — When the lock releases after the deadline and before the timer callback runs, the hub still admits the expired sole waiter. The probe invoked the launch callback once, 83 ms after the deadline, and returned success. Admission guard · Probe

GAP: Spec 2, idle-backstop regression check — The existing test sees two queued entries after the first machine submit and expects one. It failed in the picker run and the focused rerun, and passed on the comparison commit. An isolated probe waiting for persisted settlement confirmed one submit and one remaining entry. Assertion · Probe

GAP: Spec 2, project-lead polling regression check — The existing test gets timed_out instead of unavailable when the roster poll skips a thread whose consultation submit still holds its lock. It failed in the picker run and the focused rerun, and passed on the comparison commit. Waiting for lock release before polling restored the expected result in isolation. Assertion · Probe

Both verifiers reported the consultation test. It has one remediation task.

## Repairs

| Task | Required change | Validation |
|---|---|---|
| R1 | Reject an explicitly stale launch before it can mutate the current initialized turn, including when roster readiness is still unavailable. Persist the ignored delivery identity so a replay cannot mutate the current launch. | Actual machine/hub test drops ready and supplies an older completion both before and after roster recovery. The current launch's first hook is accepted once and releases exactly one queued input. The focused unit covers stale and exact completion before roster with an initially unready session. |
| R2 | Recheck the absolute caller deadline under the admission lock even when the timer callback has yet to run. Apply the same deadline to the reply. | The held-lock test advances the clock before releasing the lock and asserts zero launch calls and exactly one queue-deadline diagnostic. The sole waiter timer test and exact delayed/replayed launch tests passed. |
| R3 | Await the persisted one-entry queue after the idle-backstop worker receives the first submit. | The replayed idle test confirms one submit and one remaining entry while preserving hold and dismissal behavior. |
| R4 | Synchronize the consultation test with completion of its first submit under the thread lock before one explicit roster poll. | The polling test observes the persisted empty queue, removes the lead from the machine roster, and gets the expected unavailable outcome. The separate consultation deadline fixtures retain their original budgets. |
| R5 | Hold the retirement test at the actual preparation entry, so the retirement arrives while the launch is in preparation. Give the separate 502 test enough time to observe a retry. | Focused machine Spec passed 279 checks. The production deadline keeps its dedicated tests. |
| R6 | Give the cancellation ordering fixtures enough time to start the command and observe the signal while the process is active. | Both cancellation regression checks passed. The product timeout behavior and result assertions are exercised with the same real subprocesses. |

The repaired isolated tree passed 132 focused viewer and 279 focused machine tests. The real two-thread E2E recorded 99 retry timer ticks after thread A's lock acquisition. The dropped-ready path delivered B's first exact input before A released. The distinct failure/replay fixture delivered all three A inputs once and in order and retained the exact attachment path and bytes. Two previously disputed adjacent cases passed in their focused run, with their fixture assertions synchronized to durable settlement. Chromium isolated reruns for new-thread navigation and anchored-history included three passing cases on each commit. The independent comparison verifier also reproduced the anchored-history failure with the same missing latest card on both commits. The baseline connector-name guard flags the same two provider-name comparisons in settings at both commits.
