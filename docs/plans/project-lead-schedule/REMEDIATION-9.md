# Remediation 9 — verification attempt 9

Checked commit: 2cf2b43e4fda32afb0d0dbfc09c7869754abad6c. Verifier: gpt-6.2-sol. Verdict: FAIL, three gaps. It agreed that the eighth full run on 0b2c7a8c6 passes under the full-run rule, with Remediation 8, with the four mockups, and with C1 to C3.

## Gaps, as reported

> GAP: S4–S5 — Removing a stopped thread from the schedule reauthorizes it for the run already underway. The run retains its original named threads, but its Stop exclusion comes only from rows still present in the edited schedule. A local probe applied Stop, removed the row through `schedule.change`, and observed the thread move from `stoppedTargets` to `namedTargets` without renewed agreement. The run can again authorize `delegate` or `open-stub` for that thread. — `viewer/app/project-follow-delivery.js:347–355`, `viewer/app/project-lead-actions.js:300–305`, `viewer/app/project-schedule.js:147–150,258–275`

> GAP: S7–S8 / R8 — Pruning an ended schedule changes the displayed time of its retained run to the hub’s zone. Run lines read the zone from the schedule, so editing that zone also changes older lines. A local probe rendered the same retained New York run at 12:00 PM before pruning and 9:00 AM afterward on a Los Angeles hub. — `viewer/app/project-schedule.js:74–78,111–129,162–169`

> GAP: S6 — `schedule-change` strips a client-supplied `stopped_at` before unknown-key validation, and a `null` thread row throws an unclassified `TypeError` before validation. A local probe got HTTP-status 400 from create for `stopped_at`, a successful change for the same field, and a `TypeError` for the null row. — `viewer/app/project-schedule.js:224–229,257–263`

## Judgment

| Gap | Judgment |
|---|---|
| A removed thread loses its Stop during a run | Fixed, R9. Hard to reach: only chat can edit a schedule's threads, and the run holds that turn. But it widens what a run may do, so it is fixed however rare |
| Run lines change their time zone | Fixed, R9. R8 made it happen without an edit |
| `schedule-change` accepts bad thread rows | Fixed, R9. The Spec refuses unknown keys |

## Task

### R9: Stop holds for the whole run, lines keep their zone, and change refuses what create refuses

1. Stop also marks the thread on a run in progress, and the run's scope reads both marks. `delegate` in chat and `resume` clear both.
2. A run saves its schedule's `zone` when it is reserved, and its lines use that. This is one field more than the record in S1.
3. `schedule-change` no longer removes `stopped_at` from the input, so validation refuses it and a `null` row with 400.

Tests, each seen to fail on the old code:

1. `R9 1. a Stop during a run holds after the thread leaves the schedule, until Collin agrees again`, in `viewer/test/app-project-delegation.test.js`
2. `R9 2. a run line keeps its own time zone when the schedule changes zone or is removed`, in `viewer/test/app-project-schedule.test.js`
3. `R9 3. create and change refuse the same bad thread rows`, in `viewer/test/app-project-schedule.test.js`

Task id: R9.
