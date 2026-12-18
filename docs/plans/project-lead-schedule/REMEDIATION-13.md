# Remediation 13 — verification attempt 13

Checked commit: b0c4bce66b6ad6b9fd72253b935ad156c182c30a. Verifier: wc-f26576802262-verifier-14. Verdict: FAIL, one gap. It agreed with the following:
- the thirteenth full run, on 0bf83634b, with its three failures confirmed on main;
- the R12 fixes, including the judgment that the thread-list route never shows `_project_stopped_threads`;
- D22;
- C1 to C3;
- the four mockups.

## Gap, as reported

> GAP: S4 / S7 — A run can post a visible question card after `schedule-quiet` succeeds. The agent reaches this through the ordinary `card.js question` command before its scheduled turn ends. The sequence needs no race, caller-supplied proof, or direct internal call. The machine forwards the card with the active submit ID, and hub card admission checks delegated mode without checking `run.quiet`. An in-memory probe with that active run state returned `accepted question stored 1`. The existing quiet test exercises the project-lead action dispatcher, which has its own quiet check. [Machine relay](machine/service.js:8109) · [Hub card admission](viewer/app/cards.js:317) · [Action check](viewer/app/project-lead-actions.js:301) · [Quiet test](viewer/test/app-project-delegation.test.js:2056)

## Judgment

Must fix. S4 says that once a run uses `schedule-quiet`, every other state-changing action is refused. A visible question card from a quiet run breaks that, and it breaks the quiet promise in S7. An agent can do this in an ordinary turn. This is the first time the gap has been reported.

## Task

### R13: a quiet run posts no card

Hub card admission refuses every card from a scheduled run that has gone quiet. It returns 403 `follow update turns are read-only`, the same answer the action dispatcher gives (`viewer/app/cards.js`).

Test, seen to fail on the old code: `R13 1`, inside test 12 in `viewer/test/app-project-delegation.test.js`. Before quiet, a question card from the run is admitted. After quiet, the same card is refused with 403, and the thread's question count does not change.

Task id: R13.
