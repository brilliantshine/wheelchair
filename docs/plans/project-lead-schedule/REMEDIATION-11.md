# Remediation 11 — verification attempt 11

Checked commit: 8340609658b238de0515d0a4bb064dbb36379c64. Verifier: wc-f26576802262-verifier-11. Verdict: FAIL, three gaps. It agreed that the tenth full run on 4b259cac2 passes under the full-run rule, with the orders R10 tests, with the four mockups, and with C1 to C3.

## Gaps, as reported

> GAP: S4–S5 / R10 — Normal use. Let a repeat start a handoff, ask the lead to remove the thread from the repeat, then press **Stop** on the still-active handoff. Put the thread back later without `resume` or chat `delegate`. The Stop handler marks current rows and unsettled runs, so it misses the absent thread even though the handoff still belongs to that schedule. My in-memory probe used the UI Stop handler and got a `stopped` receipt, then a restored row with `stopped_at: null` and an admitted target on the next run. [UI route](viewer/app/routes.js:1677) · [Stop marks](viewer/app/project-schedule.js:147) · [Scope](viewer/app/project-follow-delivery.js:347)

> GAP: S8 — Normal use. Open **Change** on a custom Tuesday/Thursday repeat, select **Every day**, then reselect **Tuesday, Thursday** and save. The dropdown shows the custom choice, but its handler keeps the daily value. I ran the actual page handlers in memory and captured a PATCH with `days: [0,1,2,3,4,5,6]`. The schedule runs every day. [Repeat selector](viewer/pages/project-schedule.js:331)

> GAP: S7–S8 / D6 / R10 — Normal use when a schedule uses a valid IANA alias. A lead can save `US/Pacific` and Collin can view the run on a device reporting `America/Los_Angeles`. Both identifiers resolve to the same zone, but the page compares the raw strings. My local probe returned “Pacific Time” for that same-zone run. R10 2 covers identical identifiers and genuinely different zones. [Zone validation](viewer/app/project-schedule.js:220) · [Zone comparison](viewer/pages/project-schedule.js:90) · [Run rendering](viewer/pages/nav.js:37)

## Judgment

| Gap | Judgment |
|---|---|
| A Stop pressed while the thread is out of the schedule is lost | Must fix, but not by a third patch. R9 and R10 each fixed one order of these steps. The Spec keeps the Stop on the thread's row in each schedule, so it is lost whenever that row is missing. This is a defect in the plan, and the question is with the lead |
| Reselecting a custom repeat saves "Every day" | Must fix. The form shows one thing and saves another |
| Two names for the same time zone are treated as different | Fix. The outcome is small: an unneeded zone name |

Nothing is fixed yet. All three wait for the lead's answer on the first.
