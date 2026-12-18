# Remediation 10 — verification attempt 10

Checked commit: f48135fb514e1649940c1dd31ec2dc838c4a489c. Verifier: gpt-6.2-sol. Verdict: FAIL, three gaps. It agreed that the ninth full run on a5e02109f passes under the full-run rule, with the main points of Remediation 9, with the four mockups, and with C1 to C3.

## Gaps, as reported

The verifier's worktree path is cut from its links.

> GAP: S4–S5 / R9 — A later repeat can drive a stopped thread without renewed agreement. After a run settles, Collin can ask the lead to temporarily remove the stopped thread and later restore the row while leaving the Stop in force. Both are ordinary chat `schedule-change` actions. The second save copies `stopped_at` only from the immediately previous rows, so the next reservation captures a null mark. My in-memory probe observed the next run admit that target without `resume` or chat `delegate`. No race or internal-only action is required for the user path. [Thread validation and mark preservation](viewer/app/project-schedule.js:226) · [Run scope](viewer/app/project-follow-delivery.js:347)

> GAP: S7 / D6 — A run line gives the schedule’s clock time without naming its zone for a viewer in another zone. Normal use: open project chat while traveling, or read a run from a schedule set to a different zone. The hub formats `Today at …` in the saved zone but sends the browser neither a zone field nor a zone label, so the browser cannot show the distinction. R9 2 proves the clock stays stable and asserts the same unlabeled text. [Run-line construction](viewer/app/project-schedule.js:111) · [Chat rendering](viewer/pages/nav.js:21)

> GAP: S7 — Rare path: a limit continuation can publish a hidden Board-placement reply. After a non-quiet scheduled run is interrupted and its report finishes, Collin can save an idea from the Board without writing in project chat. If the resulting placement turn also hits a usage limit, its `Continue.` inherits public visibility from the earlier run. Placement leaves that run ID on the ended-turn record, and the enqueue check uses it without identifying which turn the continuation belongs to. `COMPLETION.md` records this residual risk. The path uses existing Board and quota actions and requires a second interruption before the ended-run marker is cleared. [Visibility check](viewer/app/sessions.js:1451) · [Placement marker](viewer/app/project-follow-delivery.js:384)

## Judgment

| Gap | Judgment |
|---|---|
| A stopped thread put back later has lost its Stop | Fixed, R10. Two ordinary edits reach it, and it widens what a run may do |
| A run line does not name its time zone | Fixed, R10. D6 asks for the name when the viewing device is in another zone |
| A Board-placement reply can show after a second usage limit | Rare path, now in Accepted Risks: it needs two usage limits, with the second in a placement turn before Collin writes again |

This is the second fix near the Stop mark. R9 covered the run in progress; this one covers later runs.

## Task

### R10: a Stop outlives the thread's row, and run lines name their zone

1. When `schedule-change` takes a stopped thread out, the schedule remembers its Stop in `removed_stops`. Putting the thread back restores the mark. `resume` and `delegate` in chat clear it.
2. Each "ran" line carries its run's `zone`. The browser adds the zone's name at the end of the line, as in "· Pacific Time", only when the device is in another zone.

Tests, each seen to fail on the old code:

1. `R10 1. a stopped thread taken out of a schedule and put back later is still stopped`, in `viewer/test/app-project-delegation.test.js`
2. `R10 2. a run line names its time zone`, in `viewer/test/app-project-schedule.spec.js`. Its partner, `leaves out the local time zone`, passes on both, as it should.

Task id: R10.
