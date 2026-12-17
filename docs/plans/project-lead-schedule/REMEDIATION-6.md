# Remediation 6 — verification attempt 6

Checked commit: 71cc5b2c154187b569a69e8d2c0465abd2d639a2. Verifier: gpt-6.2-sol. Verdict: FAIL, three gaps. It agreed that the fifth full run on a8ae0d1b4 passes under the full-run rule, with Remediation 5, and with C1 to C3.

## Gaps, as reported

> GAP: S1 / S8 / R4 — A second conflict can erase a field Collin edited. The probe changed `09:00` to `08:30`, received a first conflict already at `08:30`, then received a second at `10:00`. Updating `edit.base` on the first conflict made the draft look untouched on the second. The form showed `10:00`, and **Save over it** sent only the revision. — `viewer/pages/project-schedule.js:172–195`

> GAP: S8 / R4 — The Change form names a non-hub zone twice when a conflict is open. The probe counted “Eastern Time” in both the form sentence and the conflict’s current-value summary. — `viewer/pages/project-schedule.js:77,280–294`

> GAP: S8 / R4 — The Change form continues to display the original threads and finishes after a conflict that changes them. `followConflict` updates `edit.base`, but the read-only rows still render from `edit.row`, so Collin cannot see the current handoff targets before choosing **Save over it**. — `viewer/pages/project-schedule.js:180,289–299,367–378`

## Judgment

| Gap | Judgment |
|---|---|
| A second conflict erases an edit | Rare path, in Accepted Risks. It needs the other change to land on exactly the value Collin typed, and then a further change while the same form is open. The form shows the new value before they save |
| Zone named in the conflict box | Not a gap. The box quotes the changed record, as the Spec's "with the new values" asks, and the zone can be what changed. No Spec line limits the zone to one mention. R3 and R4 removed repeats from the form itself, which still names it once |
| Old threads and finishes shown | Fixed, R6. Normal use: the project lead can change a schedule's threads while its form is open |

## Task

### R6: after a conflict, the form shows the current threads and handoffs

The read-only thread rows, and the prompt opened by the form's "Cancel schedule", use the newest record the form has. The prompt already asked again when its list was out of date; now it starts with the right one.

Test, in `viewer/test/app-project-schedule.spec.js`: `R6 1. a conflict shows the threads and handoffs as they are now`. It fails with either half of the fix removed.

Task id: R6.
