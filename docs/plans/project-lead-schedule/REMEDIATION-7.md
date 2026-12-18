# Remediation 7 — verification attempt 7

Checked commit: ff23a7c5859a50350bfabac4de24cdc68ff499c4. Verifier: gpt-6.2-sol. Verdict: FAIL, four gaps. It agreed that the sixth full run on e43922bc3 passes under the full-run rule, with Remediation 6, with both disputed judgments in `REMEDIATION-6.md`, and with C1 to C3.

## Gaps, as reported

> GAP: S1 / S8 — A repeat can advance while Change is open without changing its revision. The stale form can then convert it to Once using the elapsed occurrence date and get a 400 instead of the current record and conflict choices. The local probe advanced a weekday run from December 14 to 15, then got `400 time must be in the future` with the original revision. — `viewer/app/project-schedule.js:82`, `:250`, `:259`; `viewer/pages/project-schedule.js:194`

> GAP: S8 / R6 — After a conflict, **Keep as is** or **Keep schedule** returns to the cached original row. Reopening Change shows the old threads and finishes again. The local probe confirmed the new thread in both the form and cancel prompt, then the old title and thread after **Keep schedule**, with zero refresh requests. — `viewer/pages/project-schedule.js:204`, `:387`, `:417`, `:432`

> GAP: S4 — Schedule create and change validate named threads through a separate project-identity check. S4 requires the shared `policy.target` check at both save and use. The run actions call it at use, but the schedule writes do not pass it to the record validator. — `viewer/app/project-lead-actions.js:248`, `:353`, `:380`, `:499`; `viewer/app/project-schedule.js:214`

> GAP: [change-date-time] S8 agreed mockup — The phone Change form shows a numeric date and native calendar and clock icons. The agreed form shows a month-name date and plain fields without those icons. This difference is inside the scheduled-work form. — `built-change-phone.png`, `mockup-scheduled-change-phone-v2.png`, `viewer/pages/project-schedule.js:353`, `:361`

It also noted that COMPLETION.md claimed a router update that was missing: the `thread-work.js` row in `viewer/AGENTS.md` did not name the `project_schedule` bucket. Added.

## Judgment

| Gap | Judgment |
|---|---|
| A run fires while the form is open, then a switch to Once | Rare path, in Accepted Risks. It needs a run to land during one edit and that one change with the date left alone. The Spec says a change to Once sends the date shown and that a one-off in the past is refused, so the message is right, and nothing typed is lost |
| Old list after "Keep as is" or "Keep schedule" | Fixed, R7. Normal use: one change elsewhere is enough |
| Thread check on save | Fixed, R7. The old check gave the same answer, and still runs under the lock. The Spec names the shared one |
| Date and time boxes | Not changed. The lead decided the browser's own pickers stay: they work better on a phone, and the mockup's text stood in for those inputs. Recorded in Accepted Risks |

## Task

### R7: the list is current after leaving the form, and saving uses the shared thread check

1. "Keep as is" and "Keep schedule" reload the list, as "Discard" does.
2. `schedule-create` and `schedule-change` call `policy.target` for every thread they name, before the record's own checks.

Tests, each seen to fail on the old code:

1. `R7 1. saving a schedule refuses a thread in another project, as using one does`, in `viewer/test/app-project-delegation.test.js`
2. `R7 2. leaving the form or the prompt after a change elsewhere shows the schedule as it is now`, in `viewer/test/app-project-schedule.spec.js`

Task id: R7.
