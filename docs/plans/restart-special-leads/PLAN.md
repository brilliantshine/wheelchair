---
slug: restart-special-leads
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-18
---

# Restart the personal assistant and project leads

**Idea:** `IDEA.md` (mode: two-part). **Map:** `MAP.md`.

## Open Questions

### Q1: How should a running assistant or project lead be swapped out?
- **Context:** Normal threads use the live-restart handoff (`viewer/app/live-restart.js`): it
  stops the old lead, reserves a replacement, moves queued messages, then launches or adopts.
  Special threads are excluded from it (`live-restart.js:88, :132, :1126, :1868`). They have
  their own stopped-lead restart (`viewer/app/threads.js:467, :541, :744`) with special
  context, queue filtering and card handling, plus project-lead follow recovery, schedules and
  delegations (`project-follow-recovery.js`, `project-schedule.js`, `project-delegation.js`).
- **Options:** (a) open the live-restart handoff to special threads with special-specific
  admission and handoff rules; (b) a smaller "stop, then run the existing stopped-lead
  restart" path for special threads; (c) other.
- **Recommendation:** pending a design comparison (planning assignment).

### Q2: Where does the Restart option appear?
- **Context:** Normal live restart is on the Agents screen (`viewer/pages/agents.js:564`).
  Collin talks to the assistant and project leads in the shared chat popup
  (`viewer/pages/assistant-popup.js`), which only shows Restart once the lead has stopped
  (`assistant-popup.js:1162`). Project leads also have a thread page
  (`viewer/pages/thread.js:1267`).
- **Options:** Agents screen only; chat popup and Agents screen; everywhere they can be opened.
- **Recommendation:** chat popup and Agents screen.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Open question/needs cards from the old lead | Ordinary special restart retracts them (`threads.js:541`); live restart may need to keep them so Collin's pending decisions survive | no | |
| W2 | Restart during project-lead follow recovery, a scheduled run or a delegation | Must not lose or duplicate follow updates or leave runs half-settled | no | |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode is two-part | Collin picked it on the mode card | user |

## Spec

(Not yet written.)

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

(None yet.)
