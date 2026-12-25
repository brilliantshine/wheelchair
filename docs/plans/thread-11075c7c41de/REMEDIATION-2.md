# Remediation 2 — verification attempt 2 (FAIL)

Verifier: wc-11075c7c41de-verifier-2 (gpt-6.2-sol), round 3b2c04aa-af77-4bc2-af18-28e5d8d87659, commit df90d324e4d31ea55ac64583f86f3222b0abbfb0. It confirmed all Remediation 1 gaps 1-3, 6 and 7 closed; gaps 4 and 5 were closed for their reported aspect, and new aspects appear below. No gap judged a rare path.

## Gap list (verbatim)

GAP: Check once built #1 — A stale compact cache entry hides a fresh plain entry. The isolated probe warmed the compact page, added a transcript message, and refreshed the plain page. The plain entry passed the existing freshness check, but the overview returned `unavailable: stale` with no messages. Cache selection stops at the first entry before checking it. viewer/app/project-lead-overview.js:71

GAP: Busy thread detail reads — The native overview silently drops peer history. An isolated same-project fixture returned one `peer_log` entry through the ordinary thread read and neither peer history nor an omission marker through the overview. The Spec requires omissions to be marked. viewer/app/project-lead-overview.js:181

GAP: Busy thread detail documentation — The native `thread` tool description still directs the lead to the page URL “for full detail.” The page can omit eligible pre-import messages, as the corrected guide and overview payload explain. machine/lib/native/special.js:55

GAP: Existing project actions recovery handoff — `COMPLETION.md` tells users to restart an already-running project lead from its thread. The thread page offers **Restart lead** for stopped leads. The supported live controls are **Restart** in the project-lead chat popup or **Restart lead** in Agents, followed by **Confirm restart**. docs/plans/thread-11075c7c41de/COMPLETION.md:100 · docs/guide/agents-and-models.md:13

Also noted (not a GAP line): COMPLETION.md :90 and :109 described the pre-Remediation-1 validation; corrected by the sub-lead in 2ce56401d.

## Tasks

| Task | Gaps | Owner | Boundary |
|------|------|-------|----------|
| R2a | 1, 2 | worker (claude) | `viewer/app/project-lead-overview.js`, `viewer/test/app-project-lead-parity.test.js` |
| — | 3 | sub-lead (one-line wording) | `machine/lib/native/special.js:55` and its assertion at `machine/test/project-lead-delegation.test.js:906` — bae7b89d1, cc6ce4adc |
| — | 4 | sub-lead (plan document) | `docs/plans/thread-11075c7c41de/COMPLETION.md` — 2ce56401d |

### R2a decisions
- Cache selection tries the four exact keys in order and uses the first entry whose in-memory proof passes (expiry, snapshot identity, `isDynamicProofCurrent`) and whose body decodes. Only when none qualifies does it report `unavailable` with the most informative reason (`stale` if any entry existed, else `not-loaded`; `timed-out` if a proof timed out and none passed). Still no scan beyond the four keys.
- The overview carries `peer_log` from the cleaned summary row: the most recent 10 entries, each with its existing fields and `text` clipped to 500 code points, with `omitted.peer_log` counting dropped entries and `clipped` naming `peer_log.text`. The byte guard drops `peer_log` entries (oldest first) after `queued` and before non-waiting cards.
