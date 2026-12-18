# Remediation 8 — verification attempt 8

Checked commit: 8e8314c06b1eea13fd167c13be4cd582873f2351. Verifier: gpt-6.2-sol. Verdict: FAIL, two gaps. It agreed that the seventh full run on bc1e0340f passes under the full-run rule, with the rest of Remediation 7 and its rare-path judgment, with the four mockups, and with C1 to C3.

## Gaps, as reported

> GAP: S1 — Ended schedules can remain stored indefinitely on an idle project. Pruning runs only on create or settlement, and the timer excludes leads with only ended work. A local tick left a 77-day-old cancelled record stored. — `viewer/app/project-schedule.js:109,135,157,240`, `viewer/app/thread-work.js:77`

> GAP: S4 / R7 — `schedule-change` checks IDs supplied in `threads` but skips IDs supplied through `resume`. A resume-only chat edit can clear a saved Stop mark without calling `policy.target` for the thread it names. The run still checks project scope at use. R7 1 exercises only `threads`. — `viewer/app/project-lead-actions.js:357`, `viewer/app/project-schedule.js:251–258`, `viewer/test/app-project-delegation.test.js:2095`

## Judgment

| Gap | Judgment |
|---|---|
| Ended schedules stay on an idle project | Fixed, R8. Normal use: cancelling the last schedule is enough. Nothing on screen shows it, but the Spec says 30 days |
| `resume` skips the shared thread check | Fixed, R8. The second fix for this Spec line: R7 covered `threads` only. The saved row had already passed the check, and a run checks again at use |

## Task

### R8: ended schedules go after 30 days by themselves, and `resume` is checked like `threads`

1. The `project_schedule` bucket also holds leads with an ended schedule, and the timer removes those past 30 days.
2. `schedule-change` calls `policy.target` for every thread in `resume` as well as `threads`. No other field of a schedule names a thread.

Tests, each seen to fail on the old code:

1. `R8 1. the timer removes an ended schedule after 30 days in a project where nothing else happens`, in `viewer/test/app-project-schedule-delivery.test.js`
2. `R8 2. agreeing to drive a stopped thread again checks that thread, even when nothing else is sent`, in `viewer/test/app-project-delegation.test.js`

Test 14 in `viewer/test/app-project-schedule.test.js` also checks the bucket with an ended schedule.

Task id: R8.
