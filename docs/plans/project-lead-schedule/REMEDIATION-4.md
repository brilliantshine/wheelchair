# Remediation 4 — verification attempt 5

Checked commit: 1bf91aee08e13b2b6819acde5221f13c16b85bcd. Verifier: gpt-6.2-sol. Verdict: FAIL, three gaps. It agreed that the full run on db3d0d445 passes under the full-run rule, and with two of the three judgments in `REMEDIATION-3.md` (asides, and finishing a handoff with an open question).

## Gaps, as reported

> GAP: S8 / R3 — The Change form names a non-hub zone twice. The body sentence and the Time field both name it. R3 2 checks the header and sentence only. — `viewer/pages/project-schedule.js:268–275,353–355`, `viewer/test/app-project-schedule.spec.js:541–549`

> GAP: S1 / S8 — Saving over an edit conflict can undo a concurrent change to a field Collin never edited. A wording-only edit sent the original `09:00` after a conflict supplied the current `10:00`. — `viewer/pages/project-schedule.js:175–183,284–287`

> GAP: [phone-header] S8 agreed mockups — All three phone captures reverse the conversation switch, include an extra **Open thread** link, and replace the one-line project subtitle with two lines, shifting the schedule controls down. The shared chrome predates the feature and the agreed mockups still specify these three screens. — `viewer/pages/assistant-popup.js:80–94,442–450`, `PLAN.md:51,217–224`, and the three phone capture pairs above.

## Judgment

| Gap | Judgment |
|---|---|
| Zone named twice | Fixed, R4. The sentence at the top of the form names the zone; the Time box no longer does |
| Saving over a conflict | Fixed, R4. Normal use: the project lead can change a schedule while its form is open |
| Phone pop-up header | Not changed. The header is the same on the comparison commit. The lead decided it stays, and that the mockups bind only the scheduled-work parts. Recorded in Accepted Risks |

## Task

### R4: an edit conflict keeps the other change, and the form names the zone once

1. On a conflict, each field the user left alone takes the newer value and shows it in the form. Fields they changed keep what they typed. "Save over it" sends only the fields that still differ from the newer record.
2. "Save changes" still cannot save over a conflict, however many changes arrive.
3. Only the sentence at the top of the form names the zone.

Tests, in `viewer/test/app-project-schedule.spec.js`, each seen to fail on the old code:

1. `R4 1. saving over a conflict keeps the other change to every field left alone`
2. `R4 2. saving over a conflict sends a field changed on both sides`
3. `mixed zones label the other schedule and its form without overflow on phone`, changed to require the zone name exactly once in the form.

Task id: R4.
