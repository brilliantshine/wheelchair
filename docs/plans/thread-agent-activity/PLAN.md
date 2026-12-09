---
slug: thread-agent-activity
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-09
---

# See helper agents working from the thread

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows. Source map: `MAP.md`.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode is two-part. | Collin picked it on the mode card. | user |
| 2 | "Stuck" uses signals the app already has (quiet-agent detection, a session that died, a start still waiting for an account); no new timeout is invented. | IDEA.md constraint: no new reporting duties; quiet detection already escalates at 10 minutes. | defaulted |
| 3 | Tapping an agent in the view opens the Agents screen focused on that agent. | Named in IDEA.md "What good looks like". | defaulted |
| 4 | The data comes from the same projection as the Agents screen (`viewer/app/agents.js`), reused, not re-derived on the thread page. | MAP.md: the thread's compact chat lacks derived states, titles and activity; duplicating that logic would drift. | defaulted |
| 5 | The view includes every managed agent in the thread (lead's helpers, the sub-lead and each worker); internal in-process helpers are left out. | Collin picked "All real agents"; internal helpers often report no status. | user |
| 6 | Placement A: a strip just above the composer, collapsed to a count plus the latest step, tap to expand the list of agents. | Collin picked A on the placement card. | user |
| 7 | Overlap with cedee46aa532: moot. That thread tidies the header controls; placement A leaves the header and lead spinner untouched, so nothing shared remains. Shared work: thread header; that thread was doing it then. | Decision 6 moved this feature out of the header. | defaulted |
| 8 | No finished state: each agent leaves the strip as soon as its session finishes, and the strip disappears when none are left. A stuck agent stays (it has not finished). | Collin, in chat: if helpers aren't working and work remains, the lead is on it and its spinner shows, so nothing should linger after a session ends. | user |
| 9 | Mockups agreed: strip A working and stuck, phone 390x844 and desktop 1280x800 (four files under Mockups). The A finished, B and C mockups are not targets. | Collin pressed Agree them; finished state dropped by decision 8. | user |

## Spec

(Grows as decisions land.)

### Who is shown

Every managed session in this thread except the lead itself: mapper, designer, reviewers, verifiers, researchers, the sub-lead and its workers. Internal (in-process, terminal-less) subagents are not shown. Data comes from the Agents screen's projection (`viewer/app/agents.js`), so titles and states match that screen.

### Placement

A strip pinned just above the composer on the thread page (phone and desktop). Collapsed: a count of busy agents and the latest step text. Tapped: expands to one row per agent (title, state, current step); each row opens that agent on the Agents screen. The header and the lead's working spinner are unchanged. When an agent's session finishes (result delivered, stopped or ended) its row is removed at once; with no rows left the strip is not shown at all. No "finished" line, no lingering rows. Exact look: see Mockups.

### Mockups

| Path | Screen / state | Size |
|---|---|---|
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-working-phone.html | Thread, two agents working | 390x844 |
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-working-desktop.html | Thread, two agents working | 1280x800 |
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-stuck-phone.html | Thread, one working, one may be stuck (expanded) | 390x844 |
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-stuck-desktop.html | Thread, one working, one may be stuck | 1280x800 |

The other mockup files in `artifacts/` (A finished, B, C) are not targets.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
